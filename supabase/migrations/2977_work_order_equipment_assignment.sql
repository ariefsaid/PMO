-- 2977_work_order_equipment_assignment.sql — #3097 (first part): a machine is put ON a work order as a record, and the
-- unit carries the client's own system reference and the state of the client's pass approval.
--
-- Before this, a work order's equipment existed only as a plan figure (equipment_hours, 0997) and as usage entries on a
-- day (0447): there was no record saying "this machine is on this order". This adds that record (one row per machine and
-- work order, archived rather than deleted) and the two client fields on the unit itself, which are the same for every
-- order the machine serves.
--
-- Rights: the read is the equipment audience's existing one (every active member reads the reference, 0447), and the
-- writes mirror the unit's existing edit right (Admin and Project Manager, equipment_assets_update). No role gains a
-- right it did not hold, and no existing policy or grant changes.
--
-- Out of scope here (ticket #3097, later parts): the printable downtime record for the rental vendor, and the vendor's
-- service report.
-- Reversal: rollback/2977_work_order_equipment_assignment_down.sql. Proven by
-- supabase/tests/2977_work_order_equipment.test.sql.

-- ── the unit's two client facts (readable with the rest of the reference; written by the roles that edit the unit) ──
alter table public.equipment_assets
  add column client_ref text
    check (client_ref is null or char_length(btrim(client_ref)) between 1 and 120),
  add column client_pass_status text not null default 'not_required'
    check (client_pass_status in ('not_required', 'pending', 'approved', 'rejected'));

comment on column public.equipment_assets.client_ref is
  'The client''s own reference for this machine in their system (a gate pass or plant register number). Free text.';
comment on column public.equipment_assets.client_pass_status is
  'Where the client''s site pass for this machine stands: not required, pending, approved or rejected.';

-- The unit's client facts ride its existing column-grant + policy pair: same roles, same rows.
grant insert (client_ref, client_pass_status) on public.equipment_assets to authenticated;
grant update (client_ref, client_pass_status) on public.equipment_assets to authenticated;

-- ── the assignment record ─────────────────────────────────────────────────────────────────────────────────────────
create table public.work_order_equipment (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null default coalesce(public.auth_org_id(), '00000000-0000-0000-0000-000000000001')
                  references public.organizations(id) on delete cascade,
  work_order_id uuid not null references public.work_orders(id) on delete restrict,
  asset_id      uuid not null references public.equipment_assets(id) on delete restrict,
  assigned_by   uuid references public.profiles(id) default auth.uid(),
  assigned_at   timestamptz not null default now(),
  archived_at   timestamptz
);
comment on table public.work_order_equipment is
  'A machine put on a work order (#3097): one live row per (work order, machine). Archived, never deleted, so the '
  'history of which order a machine served survives.';

-- A machine is on an order once; taking it off archives the row, and it may then come back.
create unique index work_order_equipment_one_live on public.work_order_equipment (work_order_id, asset_id)
  where archived_at is null;
create index work_order_equipment_asset on public.work_order_equipment (asset_id);
create index work_order_equipment_org on public.work_order_equipment (org_id);

create trigger work_order_equipment_stamp_org_id before insert on public.work_order_equipment
  for each row execute function public.stamp_org_id();

-- Both parents must sit in the row's own organisation (the 0193 project guard idiom), and a cancelled order takes no
-- machine. Invoker on purpose: both reads are the caller's own, under their RLS, so the guard adds no right to see
-- another organisation's row. The name sorts after the stamp so org_id is settled first.
create function public.check_work_order_equipment() returns trigger
  language plpgsql set search_path = public, pg_temp as $$
declare
  v_org uuid; v_status public.work_order_status; v_asset_org uuid;
begin
  select w.org_id, w.status into v_org, v_status from public.work_orders w where w.id = new.work_order_id;
  if v_org is null or v_org is distinct from new.org_id then
    raise exception 'the work order must be in the assignment''s own organisation' using errcode = '23514';
  end if;
  select a.org_id into v_asset_org from public.equipment_assets a where a.id = new.asset_id;
  if v_asset_org is null or v_asset_org is distinct from new.org_id then
    raise exception 'the machine must be in the assignment''s own organisation' using errcode = '23514';
  end if;
  if v_status = 'Cancelled' and new.archived_at is null then
    raise exception 'a cancelled work order takes no machine' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function public.check_work_order_equipment() from public, anon, authenticated;
create trigger work_order_equipment_yy_check before insert or update of archived_at on public.work_order_equipment
  for each row execute function public.check_work_order_equipment();

-- ── RLS and grants: the equipment read audience; the unit's existing edit roles ────────────────────────────────
alter table public.work_order_equipment enable row level security;
alter table public.work_order_equipment force row level security;

create policy work_order_equipment_select on public.work_order_equipment for select
  using (org_id = (select public.auth_org_id()) and (select public.is_active_member()));
create policy work_order_equipment_insert on public.work_order_equipment for insert
  with check (org_id = (select public.auth_org_id()) and (select public.is_active_member())
              and (select public.auth_role()) in ('Admin', 'Project Manager'));
create policy work_order_equipment_update on public.work_order_equipment for update
  using (org_id = (select public.auth_org_id()) and (select public.is_active_member())
         and (select public.auth_role()) in ('Admin', 'Project Manager'))
  with check (org_id = (select public.auth_org_id()));
create policy work_order_equipment_delete on public.work_order_equipment for delete
  using (org_id = (select public.auth_org_id()) and (select public.is_active_member()) and (select public.auth_role()) = 'Admin');

-- A field (light) account reads and writes nothing here, like every other org table (2711 sweep).
create policy light_account_deny_select on public.work_order_equipment as restrictive for select to authenticated
  using ((select public.actor_is_light()) is not true);
create policy light_account_deny_insert on public.work_order_equipment as restrictive for insert to authenticated
  with check ((select public.actor_is_light()) is not true);
create policy light_account_deny_update on public.work_order_equipment as restrictive for update to authenticated
  using ((select public.actor_is_light()) is not true) with check ((select public.actor_is_light()) is not true);

revoke all on public.work_order_equipment from public, anon, authenticated;
grant select, delete on public.work_order_equipment to authenticated;
grant insert (work_order_id, asset_id) on public.work_order_equipment to authenticated;
grant update (archived_at) on public.work_order_equipment to authenticated;
grant all on public.work_order_equipment to service_role;
