-- Optional: keeps the Planner's macrocycle (events and training blocks) in the
-- athlete's account instead of only in the browser. One row per athlete.
-- Not applied automatically. Until it is run, the dashboard saves the plan in
-- browser storage and nothing else changes. Safe to run more than once.

create table if not exists public.macrocycle_plans (
  user_id uuid primary key references auth.users (id) on delete cascade,
  plan jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.macrocycle_plans enable row level security;

drop policy if exists "macrocycle_plans_select_own" on public.macrocycle_plans;
create policy "macrocycle_plans_select_own" on public.macrocycle_plans
  for select to authenticated using (auth.uid() = user_id);

drop policy if exists "macrocycle_plans_insert_own" on public.macrocycle_plans;
create policy "macrocycle_plans_insert_own" on public.macrocycle_plans
  for insert to authenticated with check (auth.uid() = user_id);

drop policy if exists "macrocycle_plans_update_own" on public.macrocycle_plans;
create policy "macrocycle_plans_update_own" on public.macrocycle_plans
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "macrocycle_plans_delete_own" on public.macrocycle_plans;
create policy "macrocycle_plans_delete_own" on public.macrocycle_plans
  for delete to authenticated using (auth.uid() = user_id);

-- A new table in the public schema is given references, trigger and truncate
-- for these roles by the project's default privileges. The dashboard needs
-- none of them, and the project's other tables do not have them.
revoke references, trigger, truncate on public.macrocycle_plans from anon, authenticated;

grant select, insert, update, delete on public.macrocycle_plans to authenticated;
