create domain public.krw as text check(value ~ '^(0|[1-9][0-9]*)$' and value::numeric<=9223372036854775807);
create table public.cash_accounts(
 id uuid primary key default gen_random_uuid(),user_id uuid not null references public.profiles(id) on delete cascade,
 name text not null check(length(trim(name)) between 1 and 80),kind text not null check(kind in('cash','bank')),
 "openingBalance" public.krw not null,"openedOn" date not null,"debitLabel" text,archived boolean not null default false,
 version bigint not null default 1,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),unique(id,user_id)
);
create table public.categories(
 id uuid primary key default gen_random_uuid(),user_id uuid not null references public.profiles(id) on delete cascade,
 name text not null check(length(trim(name)) between 1 and 40),kind text not null check(kind in('income','expense')),
 favorite boolean not null default false,archived boolean not null default false,version bigint not null default 1,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),unique(id,user_id)
);
create table public.transactions(
 id uuid primary key default gen_random_uuid(),user_id uuid not null references public.profiles(id) on delete cascade,
 kind text not null check(kind in('income','expense','refund','transfer','debt_payment','investment_in','investment_out')),
 amount public.krw not null check(amount::numeric>0),"occurredOn" date not null,"accountId" uuid not null,"toAccountId" uuid,"categoryId" uuid,memo text check(length(memo)<=1000),"refundOfId" uuid,"refundReason" text check(length("refundReason")<=500),occurrence jsonb,
 version bigint not null default 1,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),unique(id,user_id),
 foreign key("accountId",user_id) references public.cash_accounts(id,user_id),
 foreign key("toAccountId",user_id) references public.cash_accounts(id,user_id),
 foreign key("categoryId",user_id) references public.categories(id,user_id),
 foreign key("refundOfId",user_id) references public.transactions(id,user_id) on delete set null ("refundOfId"),
 check(kind<>'transfer' or ("toAccountId" is not null and "toAccountId"<>"accountId")),
 check(kind not in('income','expense','refund','debt_payment') or "categoryId" is not null),
 check(occurrence is null or (occurrence->>'source' in('schedule','debt') and occurrence->>'sourceId' is not null and occurrence->>'scheduledOn' is not null))
);
create unique index one_actual_per_occurrence on public.transactions(user_id,(occurrence->>'source'),(occurrence->>'sourceId'),(occurrence->>'scheduledOn')) where occurrence is not null;
create index transaction_owner_date on public.transactions(user_id,"occurredOn");
create table public.mutation_requests(user_id uuid not null references public.profiles(id) on delete cascade,key uuid not null,fingerprint text not null,result jsonb not null,primary key(user_id,key));
create table public.entity_registry(name text primary key,relation regclass not null,allow_delete boolean not null default false);
insert into public.entity_registry values('cash_accounts','public.cash_accounts',false),('categories','public.categories',false),('transactions','public.transactions',true);
revoke all on public.entity_registry,public.mutation_requests from public,anon,authenticated;
do $$ declare t text; begin
 foreach t in array array['cash_accounts','categories','transactions','mutation_requests'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('create policy own_rows on public.%I for select to authenticated using (user_id=auth.uid())',t);
 execute format('revoke all on public.%I from anon,authenticated',t);
 if t<>'mutation_requests' then execute format('grant select on public.%I to authenticated',t);end if;
 end loop;
end $$;

create function public._save_record(p_entity text,p_input jsonb,p_key uuid,p_expected_version bigint default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();tbl regclass;rowid uuid:=coalesce((p_input->>'id')::uuid,gen_random_uuid());old jsonb;payload jsonb;result jsonb;fp text;cached public.mutation_requests;assignments text;
begin
 if uid is null then raise exception 'UNAUTHENTICATED' using errcode='42501';end if;
 if p_key is null then raise exception 'INVALID_REQUEST_KEY';end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 fp:=encode(extensions.digest(p_entity||p_input::text||coalesce(p_expected_version::text,''),'sha256'),'hex');
 select * into cached from public.mutation_requests where user_id=uid and key=p_key;
 if found then if cached.fingerprint<>fp then raise exception 'CONFLICT_REQUEST_KEY';end if;return cached.result;end if;
 select relation into tbl from public.entity_registry where name=p_entity;
 if tbl is null then raise exception 'INVALID_ENTITY';end if;
 execute format('select to_jsonb(t) from %s t where id=$1 for update',tbl) into old using rowid;
 if old is not null and old->>'user_id'<>uid::text then raise exception 'NOT_FOUND' using errcode='42501';end if;
 if old is not null and (p_expected_version is null or p_expected_version<>(old->>'version')::bigint) then raise exception 'CONFLICT_VERSION';end if;
 if old is null and p_expected_version is not null then raise exception 'NOT_FOUND';end if;
 payload:=p_input||jsonb_build_object('id',rowid,'user_id',uid,'version',coalesce((old->>'version')::bigint,0)+1,'created_at',coalesce(old->>'created_at',now()::text),'updated_at',now());
 select string_agg(format('%1$I=excluded.%1$I',attname),',') into assignments from pg_attribute where attrelid=tbl and attnum>0 and not attisdropped and attname not in('id','user_id','created_at');
 execute format('insert into %1$s as target select (jsonb_populate_record(null::%1$s,$1)).* on conflict(id) do update set %2$s returning to_jsonb(target)',tbl,assignments) into result using payload;
 result:=result-'user_id'-'created_at'-'updated_at';
 insert into public.mutation_requests values(uid,p_key,fp,result);
 return result;
end $$;
revoke all on function public._save_record(text,jsonb,uuid,bigint) from public,anon,authenticated;
create function public.save_entity(p_entity text,p_input jsonb,p_key uuid,p_expected_version bigint default null) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if p_entity='transactions' then raise exception 'USE_TRANSACTION_COMMAND';end if;
 return public._save_record(p_entity,p_input,p_key,p_expected_version);
end $$;
create function public.save_transaction(p_input jsonb,p_key uuid,p_expected_version bigint default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();original public.transactions;refunded numeric;category_kind text;local_today date;
begin
 if uid is null then raise exception 'UNAUTHENTICATED' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 select (now() at time zone timezone)::date into local_today from public.profiles where id=uid;
 if (p_input->>'occurredOn')::date>local_today then raise exception 'FUTURE_DATE';end if;
 if p_input->>'kind'='debt_payment' then raise exception 'USE_DEBT_PAYMENT_COMMAND';end if;
 if p_input->'occurrence' is not null and p_input->'occurrence'<>'null'::jsonb then raise exception 'USE_SETTLEMENT_COMMAND';end if;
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
 return public._save_record('transactions',p_input,p_key,p_expected_version);
end $$;
create function public.delete_entity(p_entity text,p_id uuid,p_key uuid,p_expected_version bigint) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();tbl regclass;old jsonb;fp text;cached public.mutation_requests;result jsonb:=jsonb_build_object('deleted',true);
begin
 if uid is null then raise exception 'UNAUTHENTICATED' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 fp:='delete:'||p_entity||':'||p_id::text||':'||p_expected_version::text;
 select * into cached from public.mutation_requests where user_id=uid and key=p_key;
 if found then if cached.fingerprint<>fp then raise exception 'CONFLICT_REQUEST_KEY';end if;return cached.result;end if;
 select relation into tbl from public.entity_registry where name=p_entity and allow_delete;
 if tbl is null then raise exception 'ARCHIVE_REQUIRED';end if;
 execute format('select to_jsonb(t) from %s t where id=$1 for update',tbl) into old using p_id;
 if old is null or old->>'user_id'<>uid::text then raise exception 'NOT_FOUND';end if;
 if p_expected_version is null or p_expected_version<>(old->>'version')::bigint then raise exception 'CONFLICT_VERSION';end if;
 execute format('delete from %s where id=$1',tbl) using p_id;
 insert into public.mutation_requests values(uid,p_key,fp,result);return result;
end $$;
create function public.get_kashflow_data() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object(
 'accounts',coalesce((select jsonb_agg(to_jsonb(t)-'user_id'-'created_at'-'updated_at' order by created_at) from public.cash_accounts t where user_id=auth.uid()),'[]'::jsonb),
 'categories',coalesce((select jsonb_agg(to_jsonb(t)-'user_id'-'created_at'-'updated_at' order by created_at) from public.categories t where user_id=auth.uid()),'[]'::jsonb),
 'transactions',coalesce((select jsonb_agg(to_jsonb(t)-'user_id'-'created_at'-'updated_at' order by "occurredOn" desc,created_at desc) from public.transactions t where user_id=auth.uid()),'[]'::jsonb))
$$;
revoke all on function public.save_entity(text,jsonb,uuid,bigint),public.save_transaction(jsonb,uuid,bigint),public.delete_entity(text,uuid,uuid,bigint),public.get_kashflow_data() from public,anon;
grant execute on function public.save_entity(text,jsonb,uuid,bigint),public.save_transaction(jsonb,uuid,bigint),public.delete_entity(text,uuid,uuid,bigint),public.get_kashflow_data() to authenticated;
create publication supabase_realtime;
alter publication supabase_realtime add table public.cash_accounts,public.categories,public.transactions;
alter table public.transactions replica identity full;
