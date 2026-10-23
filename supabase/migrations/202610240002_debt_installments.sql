-- Repayments are no longer recorded as transactions: the real money already shows up in 지출
-- (card bill or bank transfer). Past installments count as paid at their calculated amount;
-- only differences are stored per due date: {"YYYY-MM-DD": {"amount": "...", "paid": false}}.
alter table public.debts add column installments jsonb not null default '{}'::jsonb
 check(jsonb_typeof(installments)='object');

-- Keep what recorded repayments said: the amount paid for each installment...
update public.debts d set installments=coalesce((
 select jsonb_object_agg(p."scheduledOn"::text,jsonb_build_object('amount',(p.principal::numeric+p.interest::numeric+p.fee::numeric)::text))
 from public.debt_payments p where p."debtId"=d.id and p.user_id=d.user_id and p.kind='regular'),'{}'::jsonb);

-- ...and which past installments had no repayment (they stay unpaid).
update public.debts d set installments=d.installments||coalesce((
 select jsonb_object_agg(x.due::text,jsonb_build_object('paid',false))
 from public.profiles pr
 cross join lateral(select t."payDay" from public.debt_terms t where t."debtId"=d.id and t.user_id=d.user_id order by t."effectiveFrom",t.created_at limit 1) t
 cross join lateral(
  select (m+(least(t."payDay",extract(day from m+interval '1 month - 1 day')::int)-1)*interval '1 day')::date due
  from generate_series(date_trunc('month',d."basisOn"),date_trunc('month',(now() at time zone pr.timezone)::date),interval '1 month') m
 ) x
 where pr.id=d.user_id and x.due>=d."basisOn" and x.due>=coalesce(d."firstDueOn",d."basisOn") and x.due<=(now() at time zone pr.timezone)::date
  and not exists(select 1 from public.debt_payments p where p."debtId"=d.id and p.user_id=d.user_id and p.kind='regular' and p."scheduledOn"=x.due)
 ),'{}'::jsonb);

-- Remove the recorded repayment transactions (their debt_payments rows go with them).
delete from public.transactions t
 where exists(select 1 from public.debt_payments p where p."transactionId"=t.id and p.user_id=t.user_id);
