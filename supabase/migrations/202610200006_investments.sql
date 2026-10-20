create domain public.holding_quantity as text check(value ~ '^(0|[1-9][0-9]{0,19})([.][0-9]{1,18})?$');
create domain public.asset_price as text check(value ~ '^(0|[1-9][0-9]{0,25})([.][0-9]{1,12})?$');
create table public.investment_accounts(
 id uuid primary key default gen_random_uuid(),user_id uuid not null references public.profiles(id) on delete cascade,name text not null check(length(trim(name)) between 1 and 1000),kind text not null check(kind in('brokerage','exchange')),archived boolean not null default false,
 version bigint not null default 1,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),unique(id,user_id)
);
create table public.instruments(
 id uuid primary key default gen_random_uuid(),"assetClass" text not null check("assetClass" in('kr_stock','us_stock','crypto')),exchange text not null,code text not null,"providerId" text not null,name text not null check(length(trim(name)) between 1 and 120),currency text not null check(currency in('KRW','USD')),"newsAliases" text[] not null default '{}',created_at timestamptz not null default now(),
 unique("assetClass",exchange,code,"providerId",currency),check(cardinality("newsAliases")<=20),
 check(("assetClass"='kr_stock' and exchange in('KOSPI','KOSDAQ') and code ~ '^[0-9]{6}$' and "providerId"=code and currency='KRW') or ("assetClass"='us_stock' and exchange in('NASDAQ','NYSE','AMEX') and code ~ '^[A-Z0-9][A-Z0-9./-]{0,19}$' and "providerId" ~ '^[A-Z0-9][A-Z0-9./-]{0,19}$' and currency='USD') or ("assetClass"='crypto' and exchange='COINGECKO' and length(code) between 1 and 30 and "providerId" ~ '^[a-z0-9][a-z0-9-]{0,99}$'))
);
create table public.holdings(
 id uuid primary key default gen_random_uuid(),user_id uuid not null references public.profiles(id) on delete cascade,"accountId" uuid not null,"instrumentId" uuid not null references public.instruments(id),quantity public.holding_quantity not null,"averageCost" public.asset_price not null,label text check(length(label)<=120),
 version bigint not null default 1,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),foreign key("accountId",user_id) references public.investment_accounts(id,user_id),unique(user_id,"accountId","instrumentId")
);
insert into public.entity_registry values('investment_accounts','public.investment_accounts',false),('holdings','public.holdings',false);
do $$ declare t text;begin foreach t in array array['investment_accounts','holdings'] loop
 execute format('alter table public.%I enable row level security',t);execute format('create policy own_rows on public.%I for select to authenticated using(user_id=auth.uid())',t);execute format('revoke all on public.%I from anon,authenticated',t);execute format('grant select on public.%I to authenticated',t);execute format('alter publication supabase_realtime add table public.%I',t);execute format('alter table public.%I replica identity full',t);end loop;end $$;
alter table public.instruments enable row level security;
create policy shared_instruments on public.instruments for select to authenticated using(true);
revoke all on public.instruments from public,anon,authenticated;
grant select on public.instruments to authenticated;
create function public.register_instrument(p_input jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare asset public.instruments;class text:=p_input->>'assetClass';venue text:=upper(trim(p_input->>'exchange'));symbol text:=upper(trim(p_input->>'code'));provider_id text;aliases text[];
begin
 if auth.uid() is null then raise exception 'UNAUTHENTICATED' using errcode='42501';end if;
 provider_id:=case when class='crypto' then lower(trim(p_input->>'providerId')) else upper(trim(p_input->>'providerId')) end;
 select coalesce(array_agg(value),'{}'::text[]) into aliases from jsonb_array_elements_text(coalesce(p_input->'newsAliases','[]'::jsonb));
 if cardinality(aliases)>20 or exists(select 1 from unnest(aliases) a where length(trim(a)) not between 1 and 120) then raise exception 'INVALID_ALIASES';end if;
 insert into public.instruments("assetClass",exchange,code,"providerId",name,currency,"newsAliases") values(class,venue,symbol,provider_id,trim(p_input->>'name'),p_input->>'currency',aliases) on conflict("assetClass",exchange,code,"providerId",currency) do nothing;
 select * into asset from public.instruments where "assetClass"=class and exchange=venue and code=symbol and "providerId"=provider_id and currency=p_input->>'currency';
 return to_jsonb(asset)-'created_at';
end $$;
create function public.save_investment_account(p_input jsonb,p_key uuid,p_expected_version bigint default null) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'UNAUTHENTICATED' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));
 perform 1 from public.investment_accounts where id=(p_input->>'id')::uuid and user_id=auth.uid() for update;
 return public._save_record('investment_accounts',p_input,p_key,p_expected_version);
end $$;
create function public.save_holding(p_input jsonb,p_key uuid,p_expected_version bigint default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();old public.holdings;target public.investment_accounts;
begin
 if uid is null then raise exception 'UNAUTHENTICATED' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 if exists(select 1 from public.mutation_requests where user_id=uid and key=p_key) then return public._save_record('holdings',p_input,p_key,p_expected_version);end if;
 select * into old from public.holdings where id=(p_input->>'id')::uuid;
 if old.id is not null and old.user_id<>uid then raise exception 'NOT_FOUND' using errcode='42501';end if;
 -- UID advisory precedes all account row locks, including snapshot writes.
 perform 1 from public.investment_accounts where user_id=uid and id in((p_input->>'accountId')::uuid,old."accountId") order by id for update;
 select * into target from public.investment_accounts where user_id=uid and id=(p_input->>'accountId')::uuid;
 if not found or (target.archived and (old.id is null or old."accountId"<>target.id)) then raise exception 'INVALID_ACCOUNT' using errcode='42501';end if;
 return public._save_record('holdings',p_input,p_key,p_expected_version);
end $$;
create function public.delete_holding(p_id uuid,p_key uuid,p_expected_version bigint) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();old public.holdings;fp text:='delete-holding:'||p_id::text||':'||p_expected_version::text;cached public.mutation_requests;result jsonb:=jsonb_build_object('deleted',true);
begin
 if uid is null then raise exception 'UNAUTHENTICATED' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 select * into cached from public.mutation_requests where user_id=uid and key=p_key;
 if found then if cached.fingerprint<>fp then raise exception 'CONFLICT_REQUEST_KEY';end if;return cached.result;end if;
 select * into old from public.holdings where id=p_id and user_id=uid;
 if not found then raise exception 'NOT_FOUND' using errcode='42501';end if;
 perform 1 from public.investment_accounts where user_id=uid and id=old."accountId" for update;
 if p_expected_version is null or p_expected_version<>old.version then raise exception 'CONFLICT_VERSION';end if;
 delete from public.holdings where id=p_id and user_id=uid;
 insert into public.mutation_requests values(uid,p_key,fp,result);return result;
end $$;
create function public._holding_fingerprint(p_user_id uuid,p_account_id uuid) returns text language sql stable security definer set search_path='' as $$
 select encode(extensions.digest(coalesce(string_agg(id::text||':'||version::text,',' order by id),''),'sha256'),'hex') from public.holdings where user_id=p_user_id and "accountId"=p_account_id
$$;
create function public.holding_fingerprint(p_account_id uuid) returns text language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from public.investment_accounts where id=p_account_id and user_id=auth.uid()) then raise exception 'NOT_FOUND' using errcode='42501';end if;
 return public._holding_fingerprint(auth.uid(),p_account_id);
end $$;
revoke all on function public._holding_fingerprint(uuid,uuid) from public,anon,authenticated;
revoke all on function public.register_instrument(jsonb),public.save_investment_account(jsonb,uuid,bigint),public.save_holding(jsonb,uuid,bigint),public.delete_holding(uuid,uuid,bigint),public.holding_fingerprint(uuid) from public,anon;
grant execute on function public.register_instrument(jsonb),public.save_investment_account(jsonb,uuid,bigint),public.save_holding(jsonb,uuid,bigint),public.delete_holding(uuid,uuid,bigint),public.holding_fingerprint(uuid) to authenticated;
alter function public.get_kashflow_data() rename to _debt_data;
revoke all on function public._debt_data() from public,anon,authenticated;
create function public.get_kashflow_data() returns jsonb language sql stable security definer set search_path='' as $$
 select public._debt_data()||jsonb_build_object(
 'investmentAccounts',coalesce((select jsonb_agg(to_jsonb(a)-'user_id'-'created_at'-'updated_at' order by created_at) from public.investment_accounts a where user_id=auth.uid()),'[]'::jsonb),
 'holdings',coalesce((select jsonb_agg(to_jsonb(h)-'user_id'-'created_at'-'updated_at' order by created_at) from public.holdings h where user_id=auth.uid()),'[]'::jsonb),
 'instruments',coalesce((select jsonb_agg(to_jsonb(i)-'created_at') from public.instruments i where exists(select 1 from public.holdings h where h."instrumentId"=i.id and h.user_id=auth.uid())),'[]'::jsonb))
$$;
revoke all on function public.get_kashflow_data() from public,anon;
grant execute on function public.get_kashflow_data() to authenticated;
