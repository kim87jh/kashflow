-- Card payments for schedules and debts, foreign-currency amounts, subscription plan changes.

-- 1. Foreign currency: the stored amount stays in KRW; the original currency is kept alongside.
alter table public.transactions
 add column currency text check(currency in('USD','JPY','EUR')),
 add column "foreignAmount" text check("foreignAmount" ~ '^(0|[1-9][0-9]{0,11})(\.[0-9]{1,2})?$' and "foreignAmount"::numeric>0),
 add column "fxRate" text check("fxRate" ~ '^[0-9]{1,8}(\.[0-9]{1,8})?$' and "fxRate"::numeric>0),
 add column "fxRateOn" date,
 add constraint transactions_currency_pair check((currency is null)=("foreignAmount" is null) and (currency is not null or ("fxRate" is null and "fxRateOn" is null)));
alter table public.schedule_revisions
 add column "paymentMethodId" uuid,
 add column currency text check(currency in('USD','JPY','EUR')),
 add column "foreignAmount" text check("foreignAmount" ~ '^(0|[1-9][0-9]{0,11})(\.[0-9]{1,2})?$' and "foreignAmount"::numeric>0),
 add column "fxRate" text check("fxRate" ~ '^[0-9]{1,8}(\.[0-9]{1,8})?$' and "fxRate"::numeric>0),
 add column "fxRateOn" date,
 add constraint schedule_revisions_currency_pair check((currency is null)=("foreignAmount" is null) and (currency is not null or ("fxRate" is null and "fxRateOn" is null))),
 add foreign key("paymentMethodId",user_id) references public.payment_methods(id,user_id);

-- 2. Schedules and debts can be paid with a card. A card's bank account is where the money leaves.
alter table public.schedules add column "paymentMethodId" uuid,add foreign key("paymentMethodId",user_id) references public.payment_methods(id,user_id);
alter table public.schedule_occurrences add column "paymentMethodId" uuid,add foreign key("paymentMethodId",user_id) references public.payment_methods(id,user_id);
alter table public.debts add column "paymentMethodId" uuid,add column "firstDueOn" date,
 add foreign key("paymentMethodId",user_id) references public.payment_methods(id,user_id),
 add check("firstDueOn" is null or "firstDueOn">="basisOn");

create function public._check_payment_method(p_method uuid,p_account uuid,p_previous uuid,p_kinds text[]) returns void language plpgsql stable security definer set search_path='' as $$
declare m public.payment_methods;
begin
 if p_method is null then return;end if;
 select * into m from public.payment_methods where id=p_method and user_id=auth.uid();
 if m.id is null or (m.archived and m.id is distinct from p_previous) or not(m.kind=any(p_kinds)) or m."accountId"<>p_account then raise exception 'INVALID_PAYMENT_METHOD' using errcode='42501';end if;
end $$;
revoke all on function public._check_payment_method(uuid,uuid,uuid,text[]) from public,anon,authenticated;

-- Transactions: debt payments may carry the card they were billed to.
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
   or p_input->>'kind' not in('expense','refund','debt_payment') or method."accountId"<>(p_input->>'accountId')::uuid then raise exception 'INVALID_PAYMENT_METHOD' using errcode='42501';end if;
 end if;
 if p_input->>'currency' is not null and p_input->>'kind' not in('expense','refund','income') then raise exception 'INVALID_CURRENCY';end if;
 if p_input->>'kind'='refund' and p_input->>'refundOfId' is not null then
 select * into original from public.transactions where id=(p_input->>'refundOfId')::uuid and user_id=uid and kind='expense';
 if not found or original."categoryId"::text<>p_input->>'categoryId' then raise exception 'INVALID_REFUND';end if;
 select coalesce(sum(amount::numeric),0) into refunded from public.transactions where "refundOfId"=original.id and user_id=uid and id<>coalesce((p_input->>'id')::uuid,'00000000-0000-0000-0000-000000000000'::uuid);
 if refunded+(p_input->>'amount')::numeric>original.amount::numeric and nullif(trim(p_input->>'refundReason'),'') is null then raise exception 'REFUND_REASON_REQUIRED';end if;
 end if;
 return;
end $$;

-- 3. Schedules: payment method and currency live on each revision.
create or replace function public.save_schedule(p_schedule jsonb,p_revision jsonb,p_exceptions jsonb,p_key uuid,p_expected_version bigint default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();payload jsonb:=p_schedule||jsonb_build_object('_revision',p_revision,'_exceptions',p_exceptions);result jsonb;had_receipt boolean;sid uuid;e jsonb;local_today date;old public.schedules;
begin
 if uid is null then raise exception 'UNAUTHENTICATED' using errcode='42501';end if;
 if (p_revision is null or p_revision='null'::jsonb) and p_schedule->>'id' is null then raise exception 'REVISION_REQUIRED';end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 select exists(select 1 from public.mutation_requests where user_id=uid and key=p_key) into had_receipt;
 if had_receipt then return public._save_record('schedules',payload,p_key,p_expected_version);end if;
 select (now() at time zone timezone)::date into local_today from public.profiles where id=uid;
 if p_schedule->>'id' is not null and (p_revision->>'effectiveFrom')::date<local_today then raise exception 'PAST_REVISION_LOCKED';end if;
 select * into old from public.schedules where id=(p_schedule->>'id')::uuid and user_id=uid;
 if not exists(select 1 from public.cash_accounts where id=(p_schedule->>'accountId')::uuid and user_id=uid and (not archived or id=old."accountId")) then raise exception 'INVALID_ACCOUNT' using errcode='42501';end if;
 if p_schedule->>'categoryId' is not null and not exists(select 1 from public.categories where id=(p_schedule->>'categoryId')::uuid and user_id=uid and kind=(case when p_schedule->>'kind'='income' then 'income' else 'expense' end) and (not archived or id=old."categoryId")) then raise exception 'INVALID_CATEGORY' using errcode='42501';end if;
 if p_schedule->>'paymentMethodId' is not null and p_schedule->>'kind' not in('subscription','expense') then raise exception 'INVALID_PAYMENT_METHOD' using errcode='42501';end if;
 perform public._check_payment_method((p_schedule->>'paymentMethodId')::uuid,(p_schedule->>'accountId')::uuid,old."paymentMethodId",array['check','credit']);
 if p_revision is not null and p_revision<>'null'::jsonb and p_revision->>'currency' is not null and p_schedule->>'kind' not in('subscription','expense','income','refund') then raise exception 'INVALID_CURRENCY';end if;
 result:=public._save_record('schedules',payload,p_key,p_expected_version);sid:=(result->>'id')::uuid;
 if p_revision is not null and p_revision<>'null'::jsonb then
 insert into public.schedule_revisions(user_id,"scheduleId","effectiveFrom","firstOn",interval,amount,status,kind,"accountId","toAccountId","categoryId","paymentMethodId",currency,"foreignAmount","fxRate","fxRateOn")
  values(uid,sid,(p_revision->>'effectiveFrom')::date,(p_revision->>'firstOn')::date,p_revision->>'interval',p_revision->>'amount',p_revision->>'status',p_schedule->>'kind',(p_schedule->>'accountId')::uuid,(p_schedule->>'toAccountId')::uuid,(p_schedule->>'categoryId')::uuid,
   (p_schedule->>'paymentMethodId')::uuid,p_revision->>'currency',p_revision->>'foreignAmount',p_revision->>'fxRate',(p_revision->>'fxRateOn')::date);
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
 insert into public.schedule_occurrences(user_id,"scheduleId","scheduledOn","dueOn",amount,kind,"accountId","toAccountId","categoryId","paymentMethodId") values(uid,s.id,(p_ref->>'scheduledOn')::date,coalesce((select "overrideOn" from public.schedule_exceptions where user_id=uid and "scheduleId"=s.id and "originalOn"=(p_ref->>'scheduledOn')::date),(p_ref->>'scheduledOn')::date),conditions.amount,conditions.kind,conditions."accountId",conditions."toAccountId",conditions."categoryId",conditions."paymentMethodId");
 end if;
 return public._save_record('transactions',entry,p_key,p_expected_version);
end $$;

-- 4. Plan change: an optional one-time prorated charge on the change date, then the new plan
--    from its own first billing date. Allowed in the past as long as nothing after it is paid.
create function public.change_schedule_plan(p_schedule_id uuid,p_change jsonb,p_key uuid,p_expected_version bigint) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();s public.schedules;last public.schedule_revisions;changed date:=(p_change->>'changedOn')::date;nxt jsonb:=p_change->'next';charge jsonb:=p_change->'charge';fp text;cached public.mutation_requests;result jsonb;
begin
 if uid is null then raise exception 'UNAUTHENTICATED' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 fp:=encode(extensions.digest('plan:'||p_schedule_id::text||p_change::text||coalesce(p_expected_version::text,''),'sha256'),'hex');
 select * into cached from public.mutation_requests where user_id=uid and key=p_key;
 if found then if cached.fingerprint<>fp then raise exception 'CONFLICT_REQUEST_KEY';end if;return cached.result;end if;
 select * into s from public.schedules where id=p_schedule_id and user_id=uid for update;
 if not found then raise exception 'NOT_FOUND' using errcode='42501';end if;
 if p_expected_version is null or s.version<>p_expected_version then raise exception 'CONFLICT_VERSION';end if;
 if changed is null or nxt is null or nxt->>'interval' not in('month','year') or (nxt->>'firstOn')::date<=changed or (nxt->>'amount')::numeric<=0 then raise exception 'INVALID_PLAN_CHANGE';end if;
 if exists(select 1 from public.transactions t where t.user_id=uid and t.occurrence->>'source'='schedule' and t.occurrence->>'sourceId'=s.id::text and (t.occurrence->>'scheduledOn')::date>=changed) then raise exception 'PLAN_CHANGE_AFTER_PAYMENT';end if;
 select * into last from public.schedule_revisions where user_id=uid and "scheduleId"=s.id and "effectiveFrom"<=changed order by "effectiveFrom" desc,created_at desc limit 1;
 if last.id is null then select * into last from public.schedule_revisions where user_id=uid and "scheduleId"=s.id order by "effectiveFrom",created_at limit 1;end if;
 if last.id is null or last.kind<>'subscription' and last.kind<>'expense' then raise exception 'INVALID_PLAN_CHANGE';end if;
 -- The new plan replaces anything planned after the change date.
 delete from public.schedule_revisions where user_id=uid and "scheduleId"=s.id and "effectiveFrom">changed;
 delete from public.schedule_exceptions x where x.user_id=uid and x."scheduleId"=s.id and x."originalOn">=changed;
 if charge is not null and charge<>'null'::jsonb then
  insert into public.schedule_revisions(user_id,"scheduleId","effectiveFrom","firstOn",interval,amount,status,kind,"accountId","toAccountId","categoryId","paymentMethodId",currency,"foreignAmount","fxRate","fxRateOn")
   values(uid,s.id,changed,changed,'once',charge->>'amount','active',last.kind,last."accountId",last."toAccountId",last."categoryId",last."paymentMethodId",charge->>'currency',charge->>'foreignAmount',charge->>'fxRate',(charge->>'fxRateOn')::date);
 end if;
 insert into public.schedule_revisions(user_id,"scheduleId","effectiveFrom","firstOn",interval,amount,status,kind,"accountId","toAccountId","categoryId","paymentMethodId",currency,"foreignAmount","fxRate","fxRateOn")
  values(uid,s.id,case when charge is not null and charge<>'null'::jsonb then changed+1 else changed end,(nxt->>'firstOn')::date,nxt->>'interval',nxt->>'amount','active',last.kind,last."accountId",last."toAccountId",last."categoryId",last."paymentMethodId",nxt->>'currency',nxt->>'foreignAmount',nxt->>'fxRate',(nxt->>'fxRateOn')::date);
 update public.schedules t set version=t.version+1,updated_at=now() where t.id=s.id returning to_jsonb(t)-'user_id'-'created_at'-'updated_at' into result;
 insert into public.mutation_requests values(uid,p_key,fp,result);
 return result;
end $$;
revoke all on function public.change_schedule_plan(uuid,jsonb,uuid,bigint) from public,anon;
grant execute on function public.change_schedule_plan(uuid,jsonb,uuid,bigint) to authenticated;

-- 5. Debts: a credit card installment is billed to the card and leaves the card's account.
create or replace function public.save_debt(p_debt jsonb,p_terms jsonb,p_key uuid,p_expected_version bigint default null) returns jsonb language plpgsql security definer set search_path='' as $$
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
 perform public._check_payment_method((p_debt->>'paymentMethodId')::uuid,(p_debt->>'accountId')::uuid,old."paymentMethodId",array['credit']);
 result:=public._save_record('debts',payload,p_key,p_expected_version);
 insert into public.debt_terms(user_id,"debtId","effectiveFrom","annualRatePct","monthlyPayment","payDay") values(uid,(result->>'id')::uuid,(p_terms->>'effectiveFrom')::date,p_terms->>'annualRatePct',p_terms->>'monthlyPayment',(p_terms->>'payDay')::int);
 return result;
end $$;

create or replace function public.save_debt_payment(p_debt_id uuid,p_payment jsonb,p_key uuid,p_expected_version bigint default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();pid uuid:=coalesce((p_payment->>'id')::uuid,public._command_uuid('debt-payment:'||uid::text||':'||p_key::text));tid uuid;old public.debt_payments;loan public.debts;payload jsonb;entry jsonb;ref jsonb;amount numeric;others numeric;local_today date;result jsonb;method uuid;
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
 -- A card that was archived later is still recorded on payments it already billed.
 select id into method from public.payment_methods where id=loan."paymentMethodId" and user_id=uid and (not archived or id=(select "paymentMethodId" from public.transactions where id=tid));
 entry:=jsonb_build_object('id',tid,'kind','debt_payment','amount',amount::text,'occurredOn',(p_payment->>'paidOn')::date,'accountId',loan."accountId",'toAccountId',null,'categoryId',loan."categoryId",'memo',loan.name,'refundOfId',null,'refundReason',null,'occurrence',ref,'paymentMethodId',method);
 perform public._validate_transaction(entry,true);
 perform public._save_record('transactions',entry,public._command_uuid('debt-entry-request:'||uid::text||':'||p_key::text),p_expected_version);
 result:=public._save_record('debt_payments',payload,p_key,p_expected_version);
 return result;
end $$;
