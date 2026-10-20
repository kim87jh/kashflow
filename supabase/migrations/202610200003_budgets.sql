create table public.budget_rules(
 id uuid primary key default gen_random_uuid(),user_id uuid not null references public.profiles(id) on delete cascade,
 "categoryId" uuid not null,cap public.krw,"effectiveMonth" text not null check("effectiveMonth" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
 scope text not null check(scope in('month','default')),version bigint not null default 1,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 foreign key("categoryId",user_id) references public.categories(id,user_id),unique(user_id,"categoryId","effectiveMonth",scope)
);
alter table public.budget_rules enable row level security;
create policy own_rows on public.budget_rules for select to authenticated using(user_id=auth.uid());
revoke all on public.budget_rules from anon,authenticated;
grant select on public.budget_rules to authenticated;
insert into public.entity_registry values('budget_rules','public.budget_rules',true);
alter publication supabase_realtime add table public.budget_rules;
alter table public.budget_rules replica identity full;
alter function public.get_kashflow_data() rename to _ledger_data;
revoke all on function public._ledger_data() from public,anon,authenticated;
create function public.get_kashflow_data() returns jsonb language sql stable security definer set search_path='' as $$
 select public._ledger_data()||jsonb_build_object('budgets',coalesce((select jsonb_agg(to_jsonb(t)-'user_id'-'created_at'-'updated_at') from public.budget_rules t where user_id=auth.uid()),'[]'::jsonb))
$$;
revoke all on function public.get_kashflow_data() from public,anon;
grant execute on function public.get_kashflow_data() to authenticated;
