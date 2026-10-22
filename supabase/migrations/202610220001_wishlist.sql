-- Wishlist: items the user plans to buy, with purchased/cancelled states.
create table public.wishlist_items(
 id uuid primary key default gen_random_uuid(),user_id uuid not null references public.profiles(id) on delete cascade,
 name text not null check(length(trim(name)) between 1 and 200),
 category text check(category is null or length(trim(category)) between 1 and 40),
 price public.krw,
 "releaseOn" date,
 url text check(url is null or (length(url)<=2000 and url ~ '^https?://')),
 "imageUrl" text check("imageUrl" is null or (length("imageUrl")<=2000 and "imageUrl" ~ '^https?://')),
 note text check(length(note)<=1000),
 status text not null default 'planned' check(status in('planned','purchased','cancelled')),
 "cancelReason" text check(length("cancelReason")<=500),
 "statusChangedAt" timestamptz not null default now(),
 version bigint not null default 1,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),unique(id,user_id),
 check(status<>'cancelled' or length(trim(coalesce("cancelReason",'')))>0)
);
create index wishlist_owner_status on public.wishlist_items(user_id,status);
insert into public.entity_registry values('wishlist_items','public.wishlist_items',true);
alter table public.wishlist_items enable row level security;
create policy own_rows on public.wishlist_items for select to authenticated using(user_id=auth.uid());
revoke all on public.wishlist_items from public,anon,authenticated;
grant select on public.wishlist_items to authenticated;
alter publication supabase_realtime add table public.wishlist_items;
alter table public.wishlist_items replica identity full;

-- Status time is server-owned so retried requests keep identical fingerprints.
create function public._wishlist_status() returns trigger language plpgsql set search_path='' as $$
begin
 if new.status<>'cancelled' then new."cancelReason":=null;end if;
 if tg_op='INSERT' or new.status is distinct from old.status then new."statusChangedAt":=now();
 else new."statusChangedAt":=old."statusChangedAt";end if;
 return new;
end $$;
revoke all on function public._wishlist_status() from public,anon,authenticated;
create trigger wishlist_status before insert or update on public.wishlist_items for each row execute function public._wishlist_status();

create function public.save_wishlist_item(p_input jsonb,p_key uuid,p_expected_version bigint default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();input jsonb:=p_input-'statusChangedAt';
begin
 if uid is null then raise exception 'UNAUTHENTICATED' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 if exists(select 1 from public.mutation_requests where user_id=uid and key=p_key) then return public._save_record('wishlist_items',input,p_key,p_expected_version);end if;
 if input->>'status'='cancelled' and length(trim(coalesce(input->>'cancelReason','')))=0 then raise exception 'CANCEL_REASON_REQUIRED';end if;
 return public._save_record('wishlist_items',input,p_key,p_expected_version);
end $$;
create function public.get_wishlist() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce((select jsonb_agg(to_jsonb(w)-'user_id'-'created_at'-'updated_at' order by w.created_at desc) from public.wishlist_items w where w.user_id=auth.uid()),'[]'::jsonb)
$$;
revoke all on function public.save_wishlist_item(jsonb,uuid,bigint),public.get_wishlist() from public,anon;
grant execute on function public.save_wishlist_item(jsonb,uuid,bigint),public.get_wishlist() to authenticated;
