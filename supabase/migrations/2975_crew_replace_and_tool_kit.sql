-- 2975_crew_replace_and_tool_kit.sql — #3101: re-placing a crew, and a standard tool kit per organisation.
-- Both functions are security invoker: they write through the existing grants and policies (work_order_crews and
-- crew_tool_lines), so no right widens. The kit table copies the crew-master write rule (crew_can_manage).
-- Proven by supabase/tests/2975_crew_replace_and_tool_kit.test.sql. Reversal: rollback/2975_crew_replace_and_tool_kit_down.sql

-- ── re-place a crew: end its open-ended placement elsewhere and place it here, in one call ───────────────────────────
-- p_end_open false = the plain insert (the overlap rule refuses a clash). true = first end every open-ended placement of the
-- crew on another work order the day before p_from. A placement starting on or after p_from is not touched: the overlap rule refuses it.
create function public.roster_crew_replacing(p_work_order uuid, p_crew uuid, p_from date, p_to date, p_end_open boolean)
  returns uuid language plpgsql security invoker set search_path = public, pg_temp as $$
declare v_id uuid;
begin
  if p_end_open then
    update public.work_order_crews r set valid_to = p_from - 1
     where r.crew_id = p_crew and r.work_order_id <> p_work_order and r.valid_to is null and r.valid_from < p_from;
  end if;
  insert into public.work_order_crews (work_order_id, crew_id, valid_from, valid_to)
  values (p_work_order, p_crew, p_from, p_to) returning id into v_id;
  return v_id;
end $$;
revoke all on function public.roster_crew_replacing(uuid, uuid, date, date, boolean) from public, anon;
grant execute on function public.roster_crew_replacing(uuid, uuid, date, date, boolean) to authenticated;

-- ── the standard kit: one list per organisation ───────────────────────────────────────────────────────────────────────
create table public.org_tool_kit_items (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null default coalesce(public.auth_org_id(), '00000000-0000-0000-0000-000000000001')
                references public.organizations(id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 120),
  code        text check (code is null or char_length(btrim(code)) between 1 and 40),
  qty         integer not null check (qty >= 1),
  created_at  timestamptz not null default now(),
  archived_at timestamptz
);
create unique index org_tool_kit_items_name_live on public.org_tool_kit_items (org_id, lower(btrim(name))) where archived_at is null;
create trigger org_tool_kit_items_stamp_org_id before insert on public.org_tool_kit_items
  for each row execute function public.stamp_org_id();

alter table public.org_tool_kit_items enable row level security;
alter table public.org_tool_kit_items force row level security;
create policy org_tool_kit_items_select on public.org_tool_kit_items for select
  using (org_id = (select public.auth_org_id()) and (select public.is_active_member()));
create policy org_tool_kit_items_insert on public.org_tool_kit_items for insert
  with check (org_id = (select public.auth_org_id()) and (select public.is_active_member()) and (select public.crew_can_manage()));
create policy org_tool_kit_items_update on public.org_tool_kit_items for update
  using (org_id = (select public.auth_org_id()) and (select public.is_active_member()) and (select public.crew_can_manage()))
  with check (org_id = (select public.auth_org_id()) and (select public.is_active_member()));

-- A field (light) account reads and writes nothing here, like every other org table (2711 sweep).
create policy light_account_deny_select on public.org_tool_kit_items as restrictive for select to authenticated
  using ((select public.actor_is_light()) is not true);
create policy light_account_deny_insert on public.org_tool_kit_items as restrictive for insert to authenticated
  with check ((select public.actor_is_light()) is not true);
create policy light_account_deny_update on public.org_tool_kit_items as restrictive for update to authenticated
  using ((select public.actor_is_light()) is not true) with check ((select public.actor_is_light()) is not true);
revoke all on public.org_tool_kit_items from public, anon, authenticated;
grant select on public.org_tool_kit_items to authenticated;
grant insert (id, name, code, qty) on public.org_tool_kit_items to authenticated;
grant update (name, code, qty, archived_at) on public.org_tool_kit_items to authenticated;
grant all on public.org_tool_kit_items to service_role;

-- Add the kit to a crew's register. A tool the crew already holds by name (live, no serial) is skipped, so a second
-- apply adds nothing. Returns how many lines were added. The insert runs under the caller's crew_tool_lines policy.
create function public.apply_tool_kit(p_crew uuid) returns integer
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare v_n integer;
begin
  insert into public.crew_tool_lines (crew_id, name, code, held_qty)
  select p_crew, k.name, k.code, k.qty
    from public.org_tool_kit_items k
   where k.archived_at is null
     and not exists (select 1 from public.crew_tool_lines l
                      where l.crew_id = p_crew and l.archived_at is null and l.serial is null
                        and lower(btrim(l.name)) = lower(btrim(k.name)));
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function public.apply_tool_kit(uuid) from public, anon;
grant execute on function public.apply_tool_kit(uuid) to authenticated;
