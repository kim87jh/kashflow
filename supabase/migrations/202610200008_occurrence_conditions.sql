-- Effective conditions belong to revisions. Settled conditions remain immutable.
alter table public.schedule_revisions add column kind text,add column "accountId" uuid,add column "toAccountId" uuid,add column "categoryId" uuid;
update public.schedule_revisions r set kind=s.kind,"accountId"=s."accountId","toAccountId"=s."toAccountId","categoryId"=s."categoryId" from public.schedules s where r."scheduleId"=s.id and r.user_id=s.user_id;
alter table public.schedule_revisions alter column kind set not null,alter column "accountId" set not null,
 add check(kind in('subscription','expense','income','refund','transfer','investment_in','investment_out')),
 add foreign key("accountId",user_id) references public.cash_accounts(id,user_id),
 add foreign key("toAccountId",user_id) references public.cash_accounts(id,user_id),
 add foreign key("categoryId",user_id) references public.categories(id,user_id);
create table public.schedule_occurrences(
 user_id uuid not null references public.profiles(id) on delete cascade,"scheduleId" uuid not null,"scheduledOn" date not null,"dueOn" date not null,amount public.krw not null check(amount::numeric>0),kind text not null check(kind in('subscription','expense','income','refund','transfer','investment_in','investment_out')),"accountId" uuid not null,"toAccountId" uuid,"categoryId" uuid,
 primary key(user_id,"scheduleId","scheduledOn"),foreign key("scheduleId",user_id) references public.schedules(id,user_id) on delete cascade,foreign key("accountId",user_id) references public.cash_accounts(id,user_id),foreign key("toAccountId",user_id) references public.cash_accounts(id,user_id),foreign key("categoryId",user_id) references public.categories(id,user_id)
);
alter table public.schedule_occurrences enable row level security;
create policy own_occurrences on public.schedule_occurrences for select to authenticated using(user_id=auth.uid());
revoke all on public.schedule_occurrences from public,anon,authenticated;
grant select on public.schedule_occurrences to authenticated;
-- Legacy payments lack captured planned conditions: retain their actual conditions.
insert into public.schedule_occurrences(user_id,"scheduleId","scheduledOn","dueOn",amount,kind,"accountId","toAccountId","categoryId")
 select t.user_id,s.id,(t.occurrence->>'scheduledOn')::date,coalesce(x."overrideOn",(t.occurrence->>'scheduledOn')::date),t.amount,case when s.kind='subscription' and t.kind='expense' then 'subscription' else t.kind end,t."accountId",t."toAccountId",t."categoryId" from public.transactions t join public.schedules s on s.id=(t.occurrence->>'sourceId')::uuid and s.user_id=t.user_id left join public.schedule_exceptions x on x.user_id=t.user_id and x."scheduleId"=s.id and x."originalOn"=(t.occurrence->>'scheduledOn')::date where t.occurrence->>'source'='schedule';
create or replace function public.save_schedule(p_schedule jsonb,p_revision jsonb,p_exceptions jsonb,p_key uuid,p_expected_version bigint default null) returns jsonb language plpgsql security definer set search_path='' as $$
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
 insert into public.schedule_revisions(user_id,"scheduleId","effectiveFrom","firstOn",interval,amount,status,kind,"accountId","toAccountId","categoryId") values(uid,sid,(p_revision->>'effectiveFrom')::date,(p_revision->>'firstOn')::date,p_revision->>'interval',p_revision->>'amount',p_revision->>'status',p_schedule->>'kind',(p_schedule->>'accountId')::uuid,(p_schedule->>'toAccountId')::uuid,(p_schedule->>'categoryId')::uuid);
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

alter function public._is_schedule_occurrence(uuid,date) rename to _is_unfrozen_schedule_occurrence;
create function public._is_schedule_occurrence(p_id uuid,p_on date) returns boolean language plpgsql stable security definer set search_path='' as $$
begin
 if exists(select 1 from public.schedule_occurrences where user_id=auth.uid() and "scheduleId"=p_id and "scheduledOn"=p_on) then return not exists(select 1 from public.schedule_exceptions where user_id=auth.uid() and "scheduleId"=p_id and "originalOn"=p_on and skip);end if;
 return public._is_unfrozen_schedule_occurrence(p_id,p_on);
end $$;
revoke all on function public._is_schedule_occurrence(uuid,date) from public,anon,authenticated;
create or replace function public.settle_schedule(p_ref jsonb,p_entry jsonb,p_key uuid,p_expected_version bigint default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();s public.schedules;entry jsonb;previous_ref jsonb;conditions public.schedule_revisions;frozen public.schedule_occurrences;expected_kind text;
begin
 if uid is null then raise exception 'UNAUTHENTICATED' using errcode='42501';end if;
 if coalesce(p_ref->>'source','')<>'schedule' or p_ref->>'sourceId' is null or p_ref->>'scheduledOn' is null then raise exception 'INVALID_OCCURRENCE';end if;
 p_ref:=jsonb_build_object('source','schedule','sourceId',(p_ref->>'sourceId')::uuid,'scheduledOn',(p_ref->>'scheduledOn')::date);
 entry:=p_entry||jsonb_build_object('occurrence',p_ref);
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 if exists(select 1 from public.mutation_requests where user_id=uid and key=p_key) then return public._save_record('transactions',entry,p_key,p_expected_version);end if;
 select * into s from public.schedules where id=(p_ref->>'sourceId')::uuid and user_id=uid;
 if not found or p_ref->>'source'<>'schedule' or not public._is_schedule_occurrence(s.id,(p_ref->>'scheduledOn')::date) then raise exception 'INVALID_OCCURRENCE';end if;
 select * into frozen from public.schedule_occurrences where user_id=uid and "scheduleId"=s.id and "scheduledOn"=(p_ref->>'scheduledOn')::date;
 select * into conditions from public.schedule_revisions where user_id=uid and "scheduleId"=s.id and "effectiveFrom"<=(p_ref->>'scheduledOn')::date order by "effectiveFrom" desc,created_at desc limit 1;
 expected_kind:=coalesce(frozen.kind,conditions.kind);
 if entry->>'kind'<>(case when expected_kind='subscription' then 'expense' else expected_kind end) then raise exception 'INVALID_PAYMENT_KIND';end if;
 if entry->>'id' is not null then
  select occurrence into previous_ref from public.transactions where id=(entry->>'id')::uuid and user_id=uid;
  if previous_ref is not null and previous_ref<>p_ref then raise exception 'ALREADY_LINKED';end if;
 end if;
 perform public._validate_transaction(entry);
 if frozen."scheduleId" is null then
 insert into public.schedule_occurrences(user_id,"scheduleId","scheduledOn","dueOn",amount,kind,"accountId","toAccountId","categoryId") values(uid,s.id,(p_ref->>'scheduledOn')::date,coalesce((select "overrideOn" from public.schedule_exceptions where user_id=uid and "scheduleId"=s.id and "originalOn"=(p_ref->>'scheduledOn')::date),(p_ref->>'scheduledOn')::date),conditions.amount,conditions.kind,conditions."accountId",conditions."toAccountId",conditions."categoryId");
 end if;
 return public._save_record('transactions',entry,p_key,p_expected_version);
end $$;

alter function public.get_kashflow_data() rename to _pre_occurrence_data;
revoke all on function public._pre_occurrence_data() from public,anon,authenticated;
create function public.get_kashflow_data() returns jsonb language sql stable security definer set search_path='' as $$
 select data||jsonb_build_object('schedules',coalesce((select jsonb_agg(s.value||jsonb_build_object('occurrences',coalesce((select jsonb_agg(to_jsonb(o)-'user_id'-'scheduleId' order by o."scheduledOn") from public.schedule_occurrences o where o.user_id=auth.uid() and o."scheduleId"=(s.value->>'id')::uuid),'[]'::jsonb))) from jsonb_array_elements(data->'schedules') s(value)),'[]'::jsonb)) from(select public._pre_occurrence_data() data) owned
$$;
revoke all on function public.get_kashflow_data() from public,anon;
grant execute on function public.get_kashflow_data() to authenticated;
