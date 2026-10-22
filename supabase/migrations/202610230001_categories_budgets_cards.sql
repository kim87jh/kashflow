-- Essential categories, safe category deletion, percent budgets and payment methods (cash/check/credit).

-- 1. Categories: essential flag; deletion keeps history (archived) and must be resolved before new ones.
alter table public.categories add column essential boolean not null default false;

create function public.save_category(p_input jsonb,p_key uuid,p_expected_version bigint default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();old public.categories;cid uuid:=(p_input->>'id')::uuid;pending_name text;
begin
 if uid is null then raise exception 'UNAUTHENTICATED' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 if exists(select 1 from public.mutation_requests where user_id=uid and key=p_key) then return public._save_record('categories',p_input,p_key,p_expected_version);end if;
 if cid is not null then select * into old from public.categories where id=cid and user_id=uid;end if;
 if old.id is null then
  -- A deleted category that still labels records must be renamed back before a new one is created.
  select c.name into pending_name from public.categories c where c.user_id=uid and c.archived and c.kind=p_input->>'kind'
   and exists(select 1 from public.transactions t where t.user_id=uid and t."categoryId"=c.id) limit 1;
  if pending_name is not null then raise exception 'RESTORE_DELETED_CATEGORY_FIRST';end if;
 else
  if old.kind<>p_input->>'kind' and exists(select 1 from public.transactions t where t.user_id=uid and t."categoryId"=cid) then raise exception 'CATEGORY_KIND_LOCKED';end if;
  if coalesce((p_input->>'archived')::boolean,false) and not old.archived then
   if exists(select 1 from public.debts d where d.user_id=uid and d."categoryId"=cid)
    or exists(select 1 from public.schedules s where s.user_id=uid and coalesce((select r."categoryId" from public.schedule_revisions r where r.user_id=uid and r."scheduleId"=s.id order by r."effectiveFrom" desc,r.created_at desc limit 1),s."categoryId")=cid
     and (select r.status from public.schedule_revisions r where r.user_id=uid and r."scheduleId"=s.id order by r."effectiveFrom" desc,r.created_at desc limit 1)='active')
   then raise exception 'CATEGORY_IN_USE';end if;
  end if;
 end if;
 return public._save_record('categories',p_input,p_key,p_expected_version);
end $$;

-- 2. Budgets: a limit is either an amount or a percent of the month's income.
alter table public.budget_rules add column "capPercent" text
 check("capPercent" is null or ("capPercent" ~ '^(0|[1-9][0-9]{0,2})(\.[0-9]{1,2})?$' and "capPercent"::numeric>0 and "capPercent"::numeric<=100)),
 add check(cap is null or "capPercent" is null);

-- 3. Payment methods: cash, check (debit) card, credit card billed on its pay day.
create table public.payment_methods(
 id uuid primary key default gen_random_uuid(),user_id uuid not null references public.profiles(id) on delete cascade,
 name text not null check(length(trim(name)) between 1 and 40),kind text not null check(kind in('cash','check','credit')),
 "accountId" uuid not null,"closingDay" int check("closingDay" between 1 and 31),"payDay" int check("payDay" between 1 and 31),
 archived boolean not null default false,version bigint not null default 1,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 unique(id,user_id),foreign key("accountId",user_id) references public.cash_accounts(id,user_id),
 check(kind<>'credit' or ("closingDay" is not null and "payDay" is not null)),check(kind='credit' or ("closingDay" is null and "payDay" is null))
);
insert into public.entity_registry values('payment_methods','public.payment_methods',false);
alter table public.payment_methods enable row level security;
create policy own_rows on public.payment_methods for select to authenticated using(user_id=auth.uid());
revoke all on public.payment_methods from public,anon,authenticated;
grant select on public.payment_methods to authenticated;
alter publication supabase_realtime add table public.payment_methods;
alter table public.payment_methods replica identity full;
alter table public.transactions add column "paymentMethodId" uuid,add foreign key("paymentMethodId",user_id) references public.payment_methods(id,user_id);

create or replace function public.save_entity(p_entity text,p_input jsonb,p_key uuid,p_expected_version bigint default null) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if p_entity not in('cash_accounts','budget_rules','payment_methods') then raise exception 'USE_VALIDATED_COMMAND';end if;
 return public._save_record(p_entity,p_input,p_key,p_expected_version);
end $$;

-- 4. Transactions keep an archived category/account/method they already had; new links must be active.
create or replace function public._validate_transaction(p_input jsonb,p_allow_debt boolean default false) returns void language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();original public.transactions;existing public.transactions;refunded numeric;category_kind text;category_archived boolean;local_today date;method public.payment_methods;
begin
 if uid is null then raise exception 'UNAUTHENTICATED' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 select (now() at time zone timezone)::date into local_today from public.profiles where id=uid;
 if (p_input->>'occurredOn')::date>local_today then raise exception 'FUTURE_DATE';end if;
 if p_input->>'kind'='debt_payment' and not p_allow_debt then raise exception 'USE_DEBT_PAYMENT_COMMAND';end if;
 if not p_allow_debt and exists(select 1 from public.transactions t where t.id=(p_input->>'id')::uuid and t.user_id=uid and (t.kind='debt_payment' or exists(select 1 from public.debt_payments p where p."transactionId"=t.id and p.user_id=uid))) then raise exception 'USE_DEBT_PAYMENT_COMMAND';end if;
 select * into existing from public.transactions where id=(p_input->>'id')::uuid and user_id=uid;
 if not exists(select 1 from public.cash_accounts where id=(p_input->>'accountId')::uuid and user_id=uid and (not archived or id=existing."accountId")) then raise exception 'INVALID_ACCOUNT' using errcode='42501';end if;
 if p_input->>'kind'='transfer' and not exists(select 1 from public.cash_accounts where id=(p_input->>'toAccountId')::uuid and user_id=uid and (not archived or id=existing."toAccountId")) then raise exception 'INVALID_ACCOUNT' using errcode='42501';end if;
 if p_input->>'categoryId' is not null then
 select kind,archived into category_kind,category_archived from public.categories where id=(p_input->>'categoryId')::uuid and user_id=uid;
 if category_kind is null or category_kind<>(case when p_input->>'kind'='income' then 'income' else 'expense' end)
  or (category_archived and (p_input->>'categoryId')::uuid is distinct from existing."categoryId") then raise exception 'INVALID_CATEGORY' using errcode='42501';end if;
 end if;
 if p_input->>'paymentMethodId' is not null then
  select * into method from public.payment_methods where id=(p_input->>'paymentMethodId')::uuid and user_id=uid;
  if method.id is null or (method.archived and method.id is distinct from existing."paymentMethodId")
   or p_input->>'kind' not in('expense','refund') or method."accountId"<>(p_input->>'accountId')::uuid then raise exception 'INVALID_PAYMENT_METHOD' using errcode='42501';end if;
 end if;
 if p_input->>'kind'='refund' and p_input->>'refundOfId' is not null then
 select * into original from public.transactions where id=(p_input->>'refundOfId')::uuid and user_id=uid and kind='expense';
 if not found or original."categoryId"::text<>p_input->>'categoryId' then raise exception 'INVALID_REFUND';end if;
 select coalesce(sum(amount::numeric),0) into refunded from public.transactions where "refundOfId"=original.id and user_id=uid and id<>coalesce((p_input->>'id')::uuid,'00000000-0000-0000-0000-000000000000'::uuid);
 if refunded+(p_input->>'amount')::numeric>original.amount::numeric and nullif(trim(p_input->>'refundReason'),'') is null then raise exception 'REFUND_REASON_REQUIRED';end if;
 end if;
 return;
end $$;

-- 5. Workspace payload includes payment methods.
alter function public.get_kashflow_data() rename to _pre_payment_data;
revoke all on function public._pre_payment_data() from public,anon,authenticated;
create function public.get_kashflow_data() returns jsonb language sql stable security definer set search_path='' as $$
 select public._pre_payment_data()||jsonb_build_object('paymentMethods',coalesce((select jsonb_agg(to_jsonb(m)-'user_id'-'created_at'-'updated_at' order by m.created_at) from public.payment_methods m where m.user_id=auth.uid()),'[]'::jsonb))
$$;
revoke all on function public.save_category(jsonb,uuid,bigint),public.get_kashflow_data() from public,anon;
grant execute on function public.save_category(jsonb,uuid,bigint),public.get_kashflow_data() to authenticated;
