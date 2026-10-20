create schema if not exists kashflow_private;
revoke all on schema kashflow_private from public,anon,authenticated;
create table kashflow_private.snapshot_key(id boolean primary key default true check(id),secret text not null check(length(secret)>=64));
revoke all on kashflow_private.snapshot_key from public,anon,authenticated;
create table public.valuation_snapshots(
 id uuid primary key default gen_random_uuid(),user_id uuid not null references public.profiles(id) on delete cascade,"accountId" uuid not null,date date not null,"totalKrw" text not null check("totalKrw" ~ '^(0|[1-9][0-9]{0,99})$'),fingerprint text not null,"marketFetchedAt" timestamptz not null,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),foreign key("accountId",user_id) references public.investment_accounts(id,user_id),unique(user_id,"accountId",date)
);
alter table public.valuation_snapshots enable row level security;
create policy own_snapshots on public.valuation_snapshots for select to authenticated using(user_id=auth.uid());
revoke all on public.valuation_snapshots from public,anon,authenticated;
grant select on public.valuation_snapshots to authenticated;
create function public.save_valuation_snapshot(p_payload text,p_signature text) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();key text;payload jsonb;account_id uuid;local_date date;zone text;market_at timestamptz;generated timestamptz;actual_fp text;updated integer;
begin
 if uid is null then raise exception 'UNAUTHENTICATED' using errcode='42501';end if;
 select secret into key from kashflow_private.snapshot_key where id;
 if key is null or p_signature is null or p_signature !~ '^[0-9a-f]{64}$' or p_signature<>encode(extensions.hmac(convert_to(p_payload,'UTF8'),convert_to(key,'UTF8'),'sha256'),'hex') then raise exception 'INVALID_SIGNATURE' using errcode='42501';end if;
 payload:=p_payload::jsonb;account_id:=(payload->>'accountId')::uuid;
 if (payload->>'owner')::uuid<>uid then raise exception 'INVALID_OWNER' using errcode='42501';end if;
 select timezone into zone from public.profiles where id=uid;
 local_date:=(now() at time zone coalesce(zone,'Asia/Seoul'))::date;generated:=(payload->>'generatedAt')::timestamptz;market_at:=(payload->>'marketFetchedAt')::timestamptz;
 if (payload->>'date')::date<>local_date or generated is null or generated<now()-interval '5 minutes' or generated>now()+interval '30 seconds' or market_at is null or market_at<now()-interval '5 minutes' or market_at>now()+interval '30 seconds' or payload->>'complete' is distinct from 'true' or payload->>'totalKrw' is null then raise exception 'INVALID_EVALUATION';end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 perform 1 from public.investment_accounts where id=account_id and user_id=uid for update;
 if not found then raise exception 'NOT_FOUND' using errcode='42501';end if;
 actual_fp:=public._holding_fingerprint(uid,account_id);
 if actual_fp is distinct from payload->>'fingerprint' then return jsonb_build_object('status','conflict','date',local_date);end if;
 insert into public.valuation_snapshots(user_id,"accountId",date,"totalKrw",fingerprint,"marketFetchedAt") values(uid,account_id,local_date,payload->>'totalKrw',actual_fp,market_at)
 on conflict(user_id,"accountId",date) do update set "totalKrw"=excluded."totalKrw",fingerprint=excluded.fingerprint,"marketFetchedAt"=excluded."marketFetchedAt",updated_at=now() where public.valuation_snapshots."marketFetchedAt"<=excluded."marketFetchedAt";
 get diagnostics updated=row_count;
 return jsonb_build_object('status',case when updated=0 then 'conflict' else 'saved' end,'date',local_date);
end $$;
revoke all on function public.save_valuation_snapshot(text,text) from public,anon;
grant execute on function public.save_valuation_snapshot(text,text) to authenticated;
