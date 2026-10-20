create table public.debts(
 id uuid primary key default gen_random_uuid(),user_id uuid not null references public.profiles(id) on delete cascade,
 name text not null check(length(trim(name)) between 1 and 1000),principal public.krw not null,"originalPrincipal" public.krw,"basisOn" date not null,"accountId" uuid not null,"categoryId" uuid not null,
 version bigint not null default 1,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),unique(id,user_id),
 foreign key("accountId",user_id) references public.cash_accounts(id,user_id),foreign key("categoryId",user_id) references public.categories(id,user_id)
);
create table public.debt_terms(
 id uuid primary key default gen_random_uuid(),user_id uuid not null references public.profiles(id) on delete cascade,"debtId" uuid not null,
 "effectiveFrom" date not null,"annualRatePct" text not null check("annualRatePct" ~ '^(0|[1-9][0-9]*)(\.[0-9]{1,8})?$' and "annualRatePct"::numeric<=1000),"monthlyPayment" public.krw not null check("monthlyPayment"::numeric>0),"payDay" int not null check("payDay" between 1 and 31),
 version bigint not null default 1,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),foreign key("debtId",user_id) references public.debts(id,user_id) on delete cascade
);
create table public.debt_payments(
 id uuid primary key default gen_random_uuid(),user_id uuid not null references public.profiles(id) on delete cascade,"debtId" uuid not null,"transactionId" uuid not null unique,
 "paidOn" date not null,principal public.krw not null,interest public.krw not null,fee public.krw not null,kind text not null check(kind in('regular','extra')),"scheduledOn" date,
 version bigint not null default 1,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 foreign key("debtId",user_id) references public.debts(id,user_id) on delete cascade,foreign key("transactionId",user_id) references public.transactions(id,user_id) on delete cascade,
 check((kind='regular' and "scheduledOn" is not null) or(kind='extra' and "scheduledOn" is null and principal::numeric>0 and interest::numeric=0)),check(principal::numeric+interest::numeric+fee::numeric>0)
);
insert into public.entity_registry values('debts','public.debts',false),('debt_payments','public.debt_payments',false);
do $$ declare t text;begin foreach t in array array['debts','debt_terms','debt_payments'] loop
 execute format('alter table public.%I enable row level security',t);execute format('create policy own_rows on public.%I for select to authenticated using(user_id=auth.uid())',t);
 execute format('revoke all on public.%I from anon,authenticated',t);execute format('grant select on public.%I to authenticated',t);execute format('alter publication supabase_realtime add table public.%I',t);execute format('alter table public.%I replica identity full',t);end loop;end $$;
create function public._command_uuid(p_name text) returns uuid language sql immutable set search_path='' as $$
 select (substr(h,1,8)||'-'||substr(h,9,4)||'-5'||substr(h,14,3)||'-a'||substr(h,18,3)||'-'||substr(h,21,12))::uuid from(select md5(p_name) h) s
$$;
create function public.save_debt(p_debt jsonb,p_terms jsonb,p_key uuid,p_expected_version bigint default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();payload jsonb:=p_debt||jsonb_build_object('_terms',p_terms);old public.debts;result jsonb;local_today date;
begin
 if uid is null then raise exception 'UNAUTHENTICATED' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 if exists(select 1 from public.mutation_requests where user_id=uid and key=p_key) then return public._save_record('debts',payload,p_key,p_expected_version);end if;
 select * into old from public.debts where id=(p_debt->>'id')::uuid and user_id=uid;
 select (now() at time zone timezone)::date into local_today from public.profiles where id=uid;
 if old.id is not null then
  if (p_terms->>'effectiveFrom')::date<local_today then raise exception 'PAST_REVISION_LOCKED';end if;
  if (old.principal::text<>p_debt->>'principal' or old."basisOn"<>(p_debt->>'basisOn')::date) and exists(select 1 from public.debt_payments where "debtId"=old.id and user_id=uid) then raise exception 'DEBT_BASIS_LOCKED';end if;
 elsif (p_terms->>'effectiveFrom')::date>(p_debt->>'basisOn')::date then raise exception 'INITIAL_TERMS_REQUIRED';end if;
 if not exists(select 1 from public.cash_accounts where id=(p_debt->>'accountId')::uuid and user_id=uid and (not archived or id=old."accountId")) then raise exception 'INVALID_ACCOUNT' using errcode='42501';end if;
 if not exists(select 1 from public.categories where id=(p_debt->>'categoryId')::uuid and user_id=uid and kind='expense' and (not archived or id=old."categoryId")) then raise exception 'INVALID_CATEGORY' using errcode='42501';end if;
 result:=public._save_record('debts',payload,p_key,p_expected_version);
 insert into public.debt_terms(user_id,"debtId","effectiveFrom","annualRatePct","monthlyPayment","payDay") values(uid,(result->>'id')::uuid,(p_terms->>'effectiveFrom')::date,p_terms->>'annualRatePct',p_terms->>'monthlyPayment',(p_terms->>'payDay')::int);
 return result;
end $$;
create function public._is_debt_occurrence(p_id uuid,p_on date) returns boolean language plpgsql stable security definer set search_path='' as $$
declare terms public.debt_terms;day int;
begin
 select * into terms from public.debt_terms where "debtId"=p_id and user_id=auth.uid() and "effectiveFrom"<=p_on order by "effectiveFrom" desc,created_at desc limit 1;
 if not found then select * into terms from public.debt_terms where "debtId"=p_id and user_id=auth.uid() order by "effectiveFrom",created_at limit 1;end if;
 if terms.id is null then return false;end if;
 day:=least(terms."payDay",extract(day from(date_trunc('month',p_on)+interval '1 month - 1 day'))::int);
 return extract(day from p_on)=day;
end $$;
create function public.save_debt_payment(p_debt_id uuid,p_payment jsonb,p_key uuid,p_expected_version bigint default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();pid uuid:=coalesce((p_payment->>'id')::uuid,public._command_uuid('debt-payment:'||uid::text||':'||p_key::text));tid uuid;old public.debt_payments;loan public.debts;payload jsonb;entry jsonb;ref jsonb;amount numeric;others numeric;local_today date;result jsonb;
begin
 if uid is null then raise exception 'UNAUTHENTICATED' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 tid:=public._command_uuid('debt-transaction:'||pid::text);
 payload:=p_payment||jsonb_build_object('id',pid,'debtId',p_debt_id,'transactionId',tid);
 if exists(select 1 from public.mutation_requests where user_id=uid and key=p_key) then return public._save_record('debt_payments',payload,p_key,p_expected_version);end if;
 select * into loan from public.debts where id=p_debt_id and user_id=uid for update;
 if not found then raise exception 'NOT_FOUND' using errcode='42501';end if;
 select * into old from public.debt_payments where id=pid;
 if old.id is not null then
  if old.user_id<>uid or old."debtId"<>p_debt_id then raise exception 'NOT_FOUND' using errcode='42501';end if;
  if p_expected_version is null or p_expected_version<>old.version then raise exception 'CONFLICT_VERSION';end if;
 elsif p_expected_version is not null then raise exception 'NOT_FOUND';end if;
 select (now() at time zone timezone)::date into local_today from public.profiles where id=uid;
 if (p_payment->>'paidOn')::date>local_today then raise exception 'FUTURE_DATE';end if;
 if (p_payment->>'principal')::numeric<0 or (p_payment->>'interest')::numeric<0 or (p_payment->>'fee')::numeric<0 then raise exception 'INVALID_PAYMENT';end if;
 amount:=(p_payment->>'principal')::numeric+(p_payment->>'interest')::numeric+(p_payment->>'fee')::numeric;
 if amount is null or amount<=0 then raise exception 'INVALID_PAYMENT';end if;
 select coalesce(sum(principal::numeric),0) into others from public.debt_payments where "debtId"=p_debt_id and user_id=uid and "paidOn">=loan."basisOn" and id<>pid;
 if (p_payment->>'paidOn')::date>=loan."basisOn" and (p_payment->>'principal')::numeric>loan.principal::numeric-others then raise exception 'OVERPAYMENT';end if;
 if p_payment->>'kind'='regular' then
  if p_payment->>'scheduledOn' is null or not public._is_debt_occurrence(p_debt_id,(p_payment->>'scheduledOn')::date) then raise exception 'INVALID_OCCURRENCE';end if;
  ref:=jsonb_build_object('source','debt','sourceId',p_debt_id,'scheduledOn',(p_payment->>'scheduledOn')::date);
 elsif p_payment->>'kind'='extra' then
  if p_payment->>'scheduledOn' is not null or (p_payment->>'principal')::numeric<=0 or (p_payment->>'interest')::numeric<>0 then raise exception 'INVALID_EXTRA_PAYMENT';end if;
 else raise exception 'INVALID_PAYMENT';end if;
 entry:=jsonb_build_object('id',tid,'kind','debt_payment','amount',amount::text,'occurredOn',(p_payment->>'paidOn')::date,'accountId',loan."accountId",'toAccountId',null,'categoryId',loan."categoryId",'memo',loan.name,'refundOfId',null,'refundReason',null,'occurrence',ref);
 perform public._validate_transaction(entry,true);
 perform public._save_record('transactions',entry,public._command_uuid('debt-entry-request:'||uid::text||':'||p_key::text),p_expected_version);
 result:=public._save_record('debt_payments',payload,p_key,p_expected_version);
 return result;
end $$;
create function public._touch_debt() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update public.debts set version=version+1,updated_at=now() where id=(case when tg_op='DELETE' then old."debtId" else new."debtId" end);
 return null;
end $$;
create trigger touch_debt_after_payment after insert or update or delete on public.debt_payments for each row execute function public._touch_debt();
revoke all on function public._command_uuid(text),public._is_debt_occurrence(uuid,date),public._touch_debt() from public,anon,authenticated;
revoke all on function public.save_debt(jsonb,jsonb,uuid,bigint),public.save_debt_payment(uuid,jsonb,uuid,bigint) from public,anon;
grant execute on function public.save_debt(jsonb,jsonb,uuid,bigint),public.save_debt_payment(uuid,jsonb,uuid,bigint) to authenticated;
alter function public.get_kashflow_data() rename to _schedule_data;
revoke all on function public._schedule_data() from public,anon,authenticated;
create function public.get_kashflow_data() returns jsonb language sql stable security definer set search_path='' as $$
 select public._schedule_data()||jsonb_build_object('debts',coalesce((select jsonb_agg((to_jsonb(d)-'user_id'-'created_at'-'updated_at')||jsonb_build_object(
 'terms',coalesce((select jsonb_agg(to_jsonb(t)-'id'-'user_id'-'debtId'-'version'-'created_at'-'updated_at' order by "effectiveFrom",created_at) from public.debt_terms t where t."debtId"=d.id and t.user_id=auth.uid()),'[]'::jsonb),
 'payments',coalesce((select jsonb_agg(to_jsonb(p)-'user_id'-'created_at'-'updated_at' order by "paidOn",created_at) from public.debt_payments p where p."debtId"=d.id and p.user_id=auth.uid()),'[]'::jsonb))) from public.debts d where d.user_id=auth.uid()),'[]'::jsonb))
$$;
revoke all on function public.get_kashflow_data() from public,anon;
grant execute on function public.get_kashflow_data() to authenticated;

create or replace function public._validate_transaction(p_input jsonb,p_allow_debt boolean default false) returns void language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();original public.transactions;refunded numeric;category_kind text;local_today date;
begin
 if uid is null then raise exception 'UNAUTHENTICATED' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 select (now() at time zone timezone)::date into local_today from public.profiles where id=uid;
 if (p_input->>'occurredOn')::date>local_today then raise exception 'FUTURE_DATE';end if;
 if p_input->>'kind'='debt_payment' and not p_allow_debt then raise exception 'USE_DEBT_PAYMENT_COMMAND';end if;
 if not p_allow_debt and exists(select 1 from public.transactions t where t.id=(p_input->>'id')::uuid and t.user_id=uid and (t.kind='debt_payment' or exists(select 1 from public.debt_payments p where p."transactionId"=t.id and p.user_id=uid))) then raise exception 'USE_DEBT_PAYMENT_COMMAND';end if;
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
create function public.delete_debt(p_id uuid,p_key uuid,p_expected_version bigint) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();loan public.debts;fp text:='delete-debt:'||p_id::text||':'||p_expected_version::text;cached public.mutation_requests;result jsonb:=jsonb_build_object('deleted',true);
begin
 if uid is null then raise exception 'UNAUTHENTICATED' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 select * into cached from public.mutation_requests where user_id=uid and key=p_key;
 if found then if cached.fingerprint<>fp then raise exception 'CONFLICT_REQUEST_KEY';end if;return cached.result;end if;
 select * into loan from public.debts where id=p_id and user_id=uid for update;
 if not found then raise exception 'NOT_FOUND' using errcode='42501';end if;
 if p_expected_version is null or loan.version<>p_expected_version then raise exception 'CONFLICT_VERSION';end if;
 if exists(select 1 from public.debt_payments where "debtId"=p_id and user_id=uid) then raise exception 'DEBT_HAS_PAYMENTS';end if;
 delete from public.debts where id=p_id and user_id=uid;
 insert into public.mutation_requests values(uid,p_key,fp,result);return result;
end $$;
revoke all on function public.delete_debt(uuid,uuid,bigint) from public,anon;
grant execute on function public.delete_debt(uuid,uuid,bigint) to authenticated;
