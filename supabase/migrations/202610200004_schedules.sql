create table public.schedules(
 id uuid primary key default gen_random_uuid(),user_id uuid not null references public.profiles(id) on delete cascade,
 name text not null check(length(trim(name)) between 1 and 1000),kind text not null check(kind in('subscription','expense','income','refund','transfer','investment_in','investment_out')),
 "accountId" uuid not null,"toAccountId" uuid,"categoryId" uuid,
 version bigint not null default 1,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),unique(id,user_id),
 foreign key("accountId",user_id) references public.cash_accounts(id,user_id),foreign key("toAccountId",user_id) references public.cash_accounts(id,user_id),foreign key("categoryId",user_id) references public.categories(id,user_id),
 check(kind<>'transfer' or ("toAccountId" is not null and "toAccountId"<>"accountId")),check(kind not in('subscription','expense','income','refund') or "categoryId" is not null)
);
create table public.schedule_revisions(
 id uuid primary key default gen_random_uuid(),user_id uuid not null references public.profiles(id) on delete cascade,"scheduleId" uuid not null,
 "effectiveFrom" date not null,"firstOn" date not null,interval text not null check(interval in('once','month','year')),amount public.krw not null check(amount::numeric>0),status text not null check(status in('active','paused','cancelled')),
 version bigint not null default 1,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),foreign key("scheduleId",user_id) references public.schedules(id,user_id) on delete cascade
);
create table public.schedule_exceptions(
 id uuid primary key default gen_random_uuid(),user_id uuid not null references public.profiles(id) on delete cascade,"scheduleId" uuid not null,
 "originalOn" date not null,"overrideOn" date,skip boolean not null default false,version bigint not null default 1,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),foreign key("scheduleId",user_id) references public.schedules(id,user_id) on delete cascade,unique(user_id,"scheduleId","originalOn")
);
insert into public.entity_registry values('schedules','public.schedules',false);
do $$ declare t text;begin foreach t in array array['schedules','schedule_revisions','schedule_exceptions'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('create policy own_rows on public.%I for select to authenticated using(user_id=auth.uid())',t);
 execute format('revoke all on public.%I from anon,authenticated',t);execute format('grant select on public.%I to authenticated',t);
 execute format('alter publication supabase_realtime add table public.%I',t);end loop;end $$;
create or replace function public.save_entity(p_entity text,p_input jsonb,p_key uuid,p_expected_version bigint default null) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if p_entity not in('cash_accounts','categories','budget_rules') then raise exception 'USE_VALIDATED_COMMAND';end if;
 return public._save_record(p_entity,p_input,p_key,p_expected_version);
end $$;
create function public.save_schedule(p_schedule jsonb,p_revision jsonb,p_exceptions jsonb,p_key uuid,p_expected_version bigint default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();payload jsonb:=p_schedule||jsonb_build_object('_revision',p_revision,'_exceptions',p_exceptions);result jsonb;had_receipt boolean;sid uuid;e jsonb;local_today date;
begin
 if uid is null then raise exception 'UNAUTHENTICATED' using errcode='42501';end if;
 if (p_revision is null or p_revision='null'::jsonb) and p_schedule->>'id' is null then raise exception 'REVISION_REQUIRED';end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 select exists(select 1 from public.mutation_requests where user_id=uid and key=p_key) into had_receipt;
 if had_receipt then return public._save_record('schedules',payload,p_key,p_expected_version);end if;
 select (now() at time zone timezone)::date into local_today from public.profiles where id=uid;
 if p_schedule->>'id' is not null and (p_revision->>'effectiveFrom')::date<local_today then raise exception 'PAST_REVISION_LOCKED';end if;
 if not exists(select 1 from public.cash_accounts where id=(p_schedule->>'accountId')::uuid and user_id=uid and not archived) then raise exception 'INVALID_ACCOUNT' using errcode='42501';end if;
 if p_schedule->>'categoryId' is not null and not exists(select 1 from public.categories where id=(p_schedule->>'categoryId')::uuid and user_id=uid and kind=(case when p_schedule->>'kind'='income' then 'income' else 'expense' end) and not archived) then raise exception 'INVALID_CATEGORY' using errcode='42501';end if;
 result:=public._save_record('schedules',payload,p_key,p_expected_version);sid:=(result->>'id')::uuid;
 if p_revision is not null and p_revision<>'null'::jsonb then
 insert into public.schedule_revisions(user_id,"scheduleId","effectiveFrom","firstOn",interval,amount,status) values(uid,sid,(p_revision->>'effectiveFrom')::date,(p_revision->>'firstOn')::date,p_revision->>'interval',p_revision->>'amount',p_revision->>'status');
 end if;
 -- Paid exceptions remain immutable; revisions only change pending obligations.
 delete from public.schedule_exceptions x where x.user_id=uid and x."scheduleId"=sid and not exists(select 1 from public.transactions t where t.user_id=uid and t.occurrence=jsonb_build_object('source','schedule','sourceId',sid,'scheduledOn',x."originalOn"));
 for e in select value from jsonb_array_elements(p_exceptions) loop
  if not exists(select 1 from public.transactions where user_id=uid and occurrence=jsonb_build_object('source','schedule','sourceId',sid,'scheduledOn',e->>'originalOn')) then
   insert into public.schedule_exceptions(user_id,"scheduleId","originalOn","overrideOn",skip) values(uid,sid,(e->>'originalOn')::date,(e->>'overrideOn')::date,(e->>'skip')::boolean);
  end if;
 end loop;
 return result;
end $$;
create function public._is_schedule_occurrence(p_id uuid,p_on date) returns boolean language plpgsql stable security definer set search_path='' as $$
declare revision public.schedule_revisions;expected date;
begin
 select r.* into revision from public.schedule_revisions r where r."scheduleId"=p_id and r.user_id=auth.uid() and r."effectiveFrom"<=p_on order by r."effectiveFrom" desc,r.created_at desc limit 1;
 if not found or revision.status<>'active' or p_on<revision."firstOn" then return false;end if;
 if revision.interval='once' then expected:=revision."firstOn";
 else
  if revision.interval='year' and extract(month from revision."firstOn")<>extract(month from p_on) then return false;end if;
  expected:=make_date(extract(year from p_on)::int,extract(month from p_on)::int,least(extract(day from revision."firstOn")::int,extract(day from (date_trunc('month',p_on)+interval '1 month - 1 day'))::int));
 end if;
 return expected=p_on and not exists(select 1 from public.schedule_exceptions where user_id=auth.uid() and "scheduleId"=p_id and "originalOn"=p_on and skip);
end $$;

create function public._validate_transaction(p_input jsonb,p_allow_debt boolean default false) returns void language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();original public.transactions;refunded numeric;category_kind text;local_today date;
begin
 if uid is null then raise exception 'UNAUTHENTICATED' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 select (now() at time zone timezone)::date into local_today from public.profiles where id=uid;
 if (p_input->>'occurredOn')::date>local_today then raise exception 'FUTURE_DATE';end if;
 if p_input->>'kind'='debt_payment' and not p_allow_debt then raise exception 'USE_DEBT_PAYMENT_COMMAND';end if;
 if not exists(select 1 from public.cash_accounts where id=(p_input->>'accountId')::uuid and user_id=uid and not archived) then raise exception 'INVALID_ACCOUNT' using errcode='42501';end if;
 if p_input->>'kind'='transfer' and not exists(select 1 from public.cash_accounts where id=(p_input->>'toAccountId')::uuid and user_id=uid and not archived) then raise exception 'INVALID_ACCOUNT' using errcode='42501';end if;
 if p_input->>'categoryId' is not null then
 select kind into category_kind from public.categories where id=(p_input->>'categoryId')::uuid and user_id=uid and not archived;
 if category_kind is null or category_kind<>(case when p_input->>'kind'='income' then 'income' else 'expense' end) then raise exception 'INVALID_CATEGORY' using errcode='42501';end if;
 end if;
 if p_input->>'kind'='refund' and p_input->>'refundOfId' is not null then
 select * into original from public.transactions where id=(p_input->>'refundOfId')::uuid and user_id=uid and kind='expense';
 if not found or original."categoryId"::text<>p_input->>'categoryId' then raise exception 'INVALID_REFUND';end if;
 select coalesce(sum(amount::numeric),0) into refunded from public.transactions where "refundOfId"=original.id and user_id=uid and id<>coalesce((p_input->>'id')::uuid,'00000000-0000-0000-0000-000000000000'::uuid);
 if refunded+(p_input->>'amount')::numeric>original.amount::numeric and nullif(trim(p_input->>'refundReason'),'') is null then raise exception 'REFUND_REASON_REQUIRED';end if;
 end if;
 return;
end $$;
create or replace function public.save_transaction(p_input jsonb,p_key uuid,p_expected_version bigint default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare previous_ref jsonb;previous_kind text;
begin
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));
 if exists(select 1 from public.mutation_requests where user_id=auth.uid() and key=p_key) then return public._save_record('transactions',p_input,p_key,p_expected_version);end if;
 perform public._validate_transaction(p_input);
 if p_input->'occurrence' is not null and p_input->'occurrence'<>'null'::jsonb then
  select occurrence,kind into previous_ref,previous_kind from public.transactions where user_id=auth.uid() and id=(p_input->>'id')::uuid;
  if previous_ref is distinct from p_input->'occurrence' then raise exception 'USE_SETTLEMENT_COMMAND';end if;
  if previous_kind is distinct from p_input->>'kind' then raise exception 'INVALID_PAYMENT_KIND';end if;
 end if;
 return public._save_record('transactions',p_input,p_key,p_expected_version);
end $$;
create function public.settle_schedule(p_ref jsonb,p_entry jsonb,p_key uuid,p_expected_version bigint default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();s public.schedules;entry jsonb;previous_ref jsonb;
begin
 if uid is null then raise exception 'UNAUTHENTICATED' using errcode='42501';end if;
 if coalesce(p_ref->>'source','')<>'schedule' or p_ref->>'sourceId' is null or p_ref->>'scheduledOn' is null then raise exception 'INVALID_OCCURRENCE';end if;
 p_ref:=jsonb_build_object('source','schedule','sourceId',(p_ref->>'sourceId')::uuid,'scheduledOn',(p_ref->>'scheduledOn')::date);
 entry:=p_entry||jsonb_build_object('occurrence',p_ref);
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 if exists(select 1 from public.mutation_requests where user_id=uid and key=p_key) then return public._save_record('transactions',entry,p_key,p_expected_version);end if;
 select * into s from public.schedules where id=(p_ref->>'sourceId')::uuid and user_id=uid;
 if not found or p_ref->>'source'<>'schedule' or not public._is_schedule_occurrence(s.id,(p_ref->>'scheduledOn')::date) then raise exception 'INVALID_OCCURRENCE';end if;
 if entry->>'kind'<>(case when s.kind='subscription' then 'expense' else s.kind end) then raise exception 'INVALID_PAYMENT_KIND';end if;
 if entry->>'id' is not null then
  select occurrence into previous_ref from public.transactions where id=(entry->>'id')::uuid and user_id=uid;
  if previous_ref is not null and previous_ref<>p_ref then raise exception 'ALREADY_LINKED';end if;
 end if;
 perform public._validate_transaction(entry);
 return public._save_record('transactions',entry,p_key,p_expected_version);
end $$;
revoke all on function public._validate_transaction(jsonb,boolean),public._is_schedule_occurrence(uuid,date) from public,anon,authenticated;
revoke all on function public.save_schedule(jsonb,jsonb,jsonb,uuid,bigint),public.settle_schedule(jsonb,jsonb,uuid,bigint) from public,anon;
grant execute on function public.save_schedule(jsonb,jsonb,jsonb,uuid,bigint),public.settle_schedule(jsonb,jsonb,uuid,bigint) to authenticated;
alter function public.get_kashflow_data() rename to _budget_data;
revoke all on function public._budget_data() from public,anon,authenticated;
create function public.get_kashflow_data() returns jsonb language sql stable security definer set search_path='' as $$
 select public._budget_data()||jsonb_build_object('schedules',coalesce((select jsonb_agg((to_jsonb(s)-'user_id'-'created_at'-'updated_at')||jsonb_build_object(
 'revisions',coalesce((select jsonb_agg(to_jsonb(r)-'id'-'user_id'-'created_at'-'updated_at'-'version'-'scheduleId' order by r."effectiveFrom",r.created_at) from public.schedule_revisions r where r."scheduleId"=s.id and r.user_id=auth.uid()),'[]'::jsonb),
 'exceptions',coalesce((select jsonb_agg(to_jsonb(x)-'id'-'user_id'-'created_at'-'updated_at'-'version'-'scheduleId') from public.schedule_exceptions x where x."scheduleId"=s.id and x.user_id=auth.uid()),'[]'::jsonb))) from public.schedules s where s.user_id=auth.uid()),'[]'::jsonb))
$$;
revoke all on function public.get_kashflow_data() from public,anon;
grant execute on function public.get_kashflow_data() to authenticated;
