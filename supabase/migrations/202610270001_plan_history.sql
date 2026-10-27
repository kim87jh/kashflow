-- 1. One kind for recurring outflows: 구독 is folded into 정기 지출.
update public.schedules set kind='expense' where kind='subscription';
update public.schedule_revisions set kind='expense' where kind='subscription';
update public.schedule_occurrences set kind='expense' where kind='subscription';

-- 2. Plan change history: kept even when later plans replace the revisions it came from.
create table public.schedule_plan_changes(
 id uuid primary key default gen_random_uuid(),user_id uuid not null references public.profiles(id) on delete cascade,"scheduleId" uuid not null,
 "changedOn" date not null,
 "fromInterval" text,"fromAmount" public.krw,"fromCurrency" text,"fromForeignAmount" text,
 "chargeAmount" public.krw,"chargeCurrency" text,"chargeForeignAmount" text,
 "toInterval" text not null,"toAmount" public.krw not null,"toCurrency" text,"toForeignAmount" text,"toFirstOn" date not null,
 created_at timestamptz not null default now(),
 foreign key("scheduleId",user_id) references public.schedules(id,user_id) on delete cascade
);
alter table public.schedule_plan_changes enable row level security;
create policy own_rows on public.schedule_plan_changes for select to authenticated using(user_id=auth.uid());
revoke all on public.schedule_plan_changes from public,anon,authenticated;
grant select on public.schedule_plan_changes to authenticated;
alter publication supabase_realtime add table public.schedule_plan_changes;
alter table public.schedule_plan_changes replica identity full;

-- Changes recorded before this table existed: a one-time charge followed the next day by a new plan.
insert into public.schedule_plan_changes(user_id,"scheduleId","changedOn","fromInterval","fromAmount","fromCurrency","fromForeignAmount","chargeAmount","chargeCurrency","chargeForeignAmount","toInterval","toAmount","toCurrency","toForeignAmount","toFirstOn",created_at)
select c.user_id,c."scheduleId",c."effectiveFrom",f.interval,f.amount,f.currency,f."foreignAmount",c.amount,c.currency,c."foreignAmount",n.interval,n.amount,n.currency,n."foreignAmount",n."firstOn",c.created_at
from public.schedule_revisions c
join public.schedule_revisions n on n.user_id=c.user_id and n."scheduleId"=c."scheduleId" and n."effectiveFrom"=c."effectiveFrom"+1 and n.created_at=c.created_at and n.interval<>'once'
left join lateral(select * from public.schedule_revisions p where p.user_id=c.user_id and p."scheduleId"=c."scheduleId" and p.interval<>'once' and p."effectiveFrom"<=c."effectiveFrom" and p.created_at<c.created_at order by p."effectiveFrom" desc,p.created_at desc limit 1) f on true
where c.interval='once' and c.kind='expense';

-- 3. change_schedule_plan also writes the history row.
create or replace function public.change_schedule_plan(p_schedule_id uuid,p_change jsonb,p_key uuid,p_expected_version bigint) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();s public.schedules;last public.schedule_revisions;changed date:=(p_change->>'changedOn')::date;nxt jsonb:=p_change->'next';charge jsonb:=p_change->'charge';fp text;cached public.mutation_requests;result jsonb;has_charge boolean;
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
 select * into last from public.schedule_revisions where user_id=uid and "scheduleId"=s.id and "effectiveFrom"<=changed and interval<>'once' order by "effectiveFrom" desc,created_at desc limit 1;
 if last.id is null then select * into last from public.schedule_revisions where user_id=uid and "scheduleId"=s.id order by "effectiveFrom",created_at limit 1;end if;
 if last.id is null or last.kind<>'subscription' and last.kind<>'expense' then raise exception 'INVALID_PLAN_CHANGE';end if;
 has_charge:=charge is not null and charge<>'null'::jsonb;
 insert into public.schedule_plan_changes(user_id,"scheduleId","changedOn","fromInterval","fromAmount","fromCurrency","fromForeignAmount","chargeAmount","chargeCurrency","chargeForeignAmount","toInterval","toAmount","toCurrency","toForeignAmount","toFirstOn")
  values(uid,s.id,changed,last.interval,last.amount,last.currency,last."foreignAmount",
   case when has_charge then charge->>'amount' end,case when has_charge then charge->>'currency' end,case when has_charge then charge->>'foreignAmount' end,
   nxt->>'interval',nxt->>'amount',nxt->>'currency',nxt->>'foreignAmount',(nxt->>'firstOn')::date);
 -- The new plan replaces anything planned after the change date.
 delete from public.schedule_revisions where user_id=uid and "scheduleId"=s.id and "effectiveFrom">changed;
 delete from public.schedule_exceptions x where x.user_id=uid and x."scheduleId"=s.id and x."originalOn">=changed;
 if has_charge then
  insert into public.schedule_revisions(user_id,"scheduleId","effectiveFrom","firstOn",interval,amount,status,kind,"accountId","toAccountId","categoryId","paymentMethodId",currency,"foreignAmount","fxRate","fxRateOn")
   values(uid,s.id,changed,changed,'once',charge->>'amount','active',last.kind,last."accountId",last."toAccountId",last."categoryId",last."paymentMethodId",charge->>'currency',charge->>'foreignAmount',charge->>'fxRate',(charge->>'fxRateOn')::date);
 end if;
 insert into public.schedule_revisions(user_id,"scheduleId","effectiveFrom","firstOn",interval,amount,status,kind,"accountId","toAccountId","categoryId","paymentMethodId",currency,"foreignAmount","fxRate","fxRateOn")
  values(uid,s.id,case when has_charge then changed+1 else changed end,(nxt->>'firstOn')::date,nxt->>'interval',nxt->>'amount','active',last.kind,last."accountId",last."toAccountId",last."categoryId",last."paymentMethodId",nxt->>'currency',nxt->>'foreignAmount',nxt->>'fxRate',(nxt->>'fxRateOn')::date);
 update public.schedules t set version=t.version+1,updated_at=now() where t.id=s.id returning to_jsonb(t)-'user_id'-'created_at'-'updated_at' into result;
 insert into public.mutation_requests values(uid,p_key,fp,result);
 return result;
end $$;
revoke all on function public.change_schedule_plan(uuid,jsonb,uuid,bigint) from public,anon;
grant execute on function public.change_schedule_plan(uuid,jsonb,uuid,bigint) to authenticated;

-- 4. Workspace payload: each schedule carries its plan change history.
alter function public.get_kashflow_data() rename to _pre_plan_history_data;
revoke all on function public._pre_plan_history_data() from public,anon,authenticated;
create function public.get_kashflow_data() returns jsonb language sql stable security definer set search_path='' as $$
 select data||jsonb_build_object('schedules',coalesce((select jsonb_agg(s.value||jsonb_build_object('planChanges',coalesce((select jsonb_agg(to_jsonb(c)-'user_id'-'scheduleId'-'created_at' order by c."changedOn",c.created_at) from public.schedule_plan_changes c where c.user_id=auth.uid() and c."scheduleId"=(s.value->>'id')::uuid),'[]'::jsonb))) from jsonb_array_elements(data->'schedules') s(value)),'[]'::jsonb))
 from(select public._pre_plan_history_data() data) owned
$$;
revoke all on function public.get_kashflow_data() from public,anon;
grant execute on function public.get_kashflow_data() to authenticated;
