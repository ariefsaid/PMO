-- 2825_role_setting_defaults.sql — working defaults for WHO ACTS (RR-3, owner ruling 28 Nov 2026).
-- Spec docs/specs/role-setting-defaults.spec.md (FR-RSD-003, 006, 007, 008). Proven by
-- supabase/tests/2825_role_setting_defaults.test.sql. Rollback: rollback/2825_role_setting_defaults_down.sql
--
-- Owner ruling (revised): only WHO-ACTS defaults ship for every organisation. A process's CONTENT — which checks,
-- which close-out items, which request-chain steps, which billing template — is organisation data, never seeded:
-- it reaches an organisation explicitly through docs/private/build-1215/RR-3-apply-org.sql (sample org) or its own
-- Admin. Existing organisations' behaviour changes only where a who-acts default fills an empty setting:
--   FR-RSD-003 report validators      a default branch beside organizations.daily_report_validate_roles (2290)
--   FR-RSD-006 keeper fallback        a branch in stock_assert_keeper (0413/1322) — per warehouse, no override audit
--   FR-RSD-007 crew fallback          a branch in report_crew_tool's guard and the two photo gates (1159/2041)
--   FR-RSD-008 PCM scheduled reports  already shipped default-on (2580); re-verified, nothing to change.
--   FR-RSD-001/002/004/005            content — NOT in this migration (apply-org script; owner-role keys on an
--                                     existing step/item keep their shipped who-acts fallbacks when unset).
--
-- Job-role semantics: holds_job_role (1840) fills a role by held key, or by the role's base access level for a person
-- holding no key — so the defaults are live in organisations that never turned built-in roles on, and exact once keys
-- are assigned.
--
-- Restated bodies, each from its latest definition at head: actor_has_role_capability (2290), stock_transfer_actor_ok (1308), dsr_validation_queue
-- (2441), get_dsr_validation_route (2290), stock_assert_keeper (1322), report_crew_tool (2041),
-- crew_tool_is_reporter (2041), crew_tool_can_report (2041) — each guard line it carried stays.
-- drops: actor_has_role_capability(text) | "and public.org_built_in_roles_enabled(public.auth_org_id())" | the enabled gate moves into dsr_fills_validate_role: an Admin-set list implies it (the column guard), and the working default must not require it
-- drops: actor_has_role_capability(text) | "and public.actor_built_in_role() = any (o.daily_report_validate_roles)" | replaced by dsr_fills_validate_role(o.id, auth.uid()), which keeps the key-only rule for an Admin list and adds the working default
-- drops: crew_tool_can_report(uuid) | "and (public.crew_tool_may_manage(c.id) or c.field_controller_id = auth.uid())), false)" | split to add the 2825 default arm: a crew naming no field controller is reported on by a member filling site_supervisor
-- drops: crew_tool_is_reporter() | "or exists (" | reformatted; the arm itself stays (the 2041 three-arm body is restated verbatim, the default arm appended)
-- drops: crew_tool_is_reporter() | "select 1 from public.crews c where c.org_id = public.auth_org_id() and c.field_controller_id = auth.uid())), false)" | reformatted; the arm itself stays, the 2825 default arm appended after it
-- drops: dsr_validation_queue() | "or (public.org_built_in_roles_enabled(d.org_id)" | replaced by public.dsr_fills_validate_role(d.org_id, pr.id): the Admin list keeps its key-only rule, the working default is added beside it
-- drops: dsr_validation_queue() | "and exists (select 1 from public.organizations o" | same replacement as above
-- drops: dsr_validation_queue() | "and pr.built_in_role = any (o.daily_report_validate_roles)))))" | same replacement as above
-- drops: get_dsr_validation_route(uuid) | "select coalesce(array_agg(distinct pr.built_in_role order by pr.built_in_role), '{}'::text[])" | the route now names the EFFECTIVE validator keys (the Admin's list, else the default) whose holders exist
-- drops: get_dsr_validation_route(uuid) | "join public.profiles pr" | same replacement as above
-- drops: get_dsr_validation_route(uuid) | "on pr.org_id = o.id" | same replacement as above
-- drops: get_dsr_validation_route(uuid) | "and pr.built_in_role = any (o.daily_report_validate_roles)" | same replacement as above
-- drops: get_dsr_validation_route(uuid) | "and o.built_in_roles_enabled is true;" | the enabled gate moves into the effective-keys helper: an Admin-set list implies it, and the working default must not require it
-- drops: dsr_validation_queue() | "where d.org_id = public.auth_org_id() and d.status = 'submitted' and d.archived_at is null" | the where gains the author exclusion: nobody queues their own submitted report to validate (RR-3 re-check)
-- drops: dsr_validation_queue() | "where o.id = d.org_id" | folded into dsr_fills_validate_role: the assigned-validators arm answers per profile and organisation
-- drops: report_crew_tool(uuid,uuid,text,integer,text,jsonb) | "if not (public.crew_tool_may_manage(v_crew.id) or v_crew.field_controller_id = v_uid) then" | split to add the 2825 default arm (site supervisor for a crew naming no controller); every shipped arm stays first
-- drops: stock_transfer_actor_ok(public.stock_transfers,text) | "where k.org_id = p_t.org_id and k.user_id = auth.uid() and k.warehouse_id = p_t.to_warehouse_id))), false)" | split to add the 2817 receive arm: a destination that names no keeper is received by a member filling storekeeper (the sender still hits stock_assert_not_self_receive)
-- drops: report_crew_tool(uuid,uuid,text,integer,text,jsonb) | "raise exception 'CTR_NOT_ALLOWED: only the crew''s field controller, a crew manager or the keeper of its site store reports a tool' using errcode = '42501';" | the refusal now names the site supervisor too (2041's precedent of naming the new holders)

-- ── §1 daily-report validators: the working default beside the Admin's list (FR-RSD-003) ─────────────────────
-- The effective validator role keys: what the Admin set, else the default — the control manager and the quantity
-- surveyor. While nothing is set the default is judged by holds_job_role (held key, or no key and the base level);
-- an Admin-set list keeps 2290's key-only rule (its column guard guarantees it implies built-in roles on).

create function public.dsr_fills_validate_role(p_org uuid, p_profile uuid) returns boolean
  language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select exists (
    select 1
      from public.organizations o
     where o.id = p_org
       and case
             when cardinality(o.daily_report_validate_roles) > 0 then
               exists (select 1 from public.profiles pr
                        where pr.id = p_profile
                          and pr.built_in_role = any (o.daily_report_validate_roles))
             else public.holds_job_role(p_profile, 'quantity_surveyor')
                  or public.holds_job_role(p_profile, 'project_control_manager')    -- mut:rsd_dsr_default_includes
           end)
$$;
revoke all on function public.dsr_fills_validate_role(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.dsr_fills_validate_role(uuid, uuid) to service_role;

create or replace function public.actor_has_role_capability(p_capability text) returns boolean
  language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select (
    p_capability = 'daily_report_validate'
    and exists (
      select 1
        from public.organizations o
       where o.id = public.auth_org_id()
         and public.dsr_fills_validate_role(o.id, auth.uid())  -- mut:dsr_validate_org_role
    )
  ) or coalesce(public.role_has_capability(public.actor_built_in_role(), p_capability), false)
$$;

create or replace function public.dsr_validation_queue()
returns table (report_id uuid, project_id uuid, work_order_id uuid, work_order_label text, work_date date, author_id uuid,
               author_name text, submitted_at timestamptz, total_revenue numeric, unrated_lines integer, age_days integer,
               waiting_for_validator boolean)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.dsr_require_member();
  return query
  select d.id, d.project_id, d.work_order_id, coalesce(w.wo_number || ' · ', '') || w.title, d.work_date, d.author_id,
         a.full_name, d.submitted_at,
         case
           when public.dsr_may_see_revenue(d.project_id) then -- mut:dsr_queue_revenue_mask
             coalesce((select sum(public.dsr_line_amount(l.quantity, v.rate)) from public.dsr_progress_lines l
                       left join lateral public.dsr_line_rate(l.work_order_line_id, l.sub_stage, d.variant_id, d.work_date, d.area_id) v on true
                       where l.report_id = d.id), 0)
           else null::numeric
         end,
         (select count(*)::integer from public.dsr_progress_lines l
           where l.report_id = d.id and not exists (select 1 from public.dsr_line_rate(l.work_order_line_id, l.sub_stage, d.variant_id, d.work_date, d.area_id))),
         greatest(0, (public.equipment_org_today(d.org_id) - d.work_date) - 1),
         not exists (select 1 from public.profiles pr join public.projects p on p.id = d.project_id
                      where pr.org_id = d.org_id and pr.status = 'active' and pr.id <> d.author_id
                        and not public.is_light_role_key(pr.built_in_role)
                        and (pr.role in ('Admin','Finance')
                             or (pr.role = 'Project Manager' and p.project_manager_id = pr.id)
                             or public.dsr_fills_validate_role(d.org_id, pr.id)))  -- mut:dsr_validate_org_role
    from public.daily_site_reports d
    join public.work_orders w on w.id = d.work_order_id
    left join public.profiles a on a.id = d.author_id
   where d.org_id = public.auth_org_id() and d.status = 'submitted' and d.archived_at is null
     and d.author_id is distinct from auth.uid()                                          -- mut:rsd_queue_author
     and public.dsr_may_validate(d.project_id)
   order by d.submitted_at, d.id
   limit 500;
end $$;

create or replace function public.get_dsr_validation_route(p_report_id uuid)
  returns jsonb
  language plpgsql
  stable
  security invoker
  set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_uid            uuid := auth.uid();
  v_org            uuid;
  v_author         uuid;
  v_status         text;
  v_project        uuid;
  v_pm             uuid;
  v_pm_found       boolean := false;
  v_pm_name        text;
  v_pm_role        public.user_role;
  v_pm_active      boolean := false;
  v_pm_light       boolean := true;
  v_finance_admin  boolean;
  v_validate_roles text[];
begin
  if v_uid is null or not coalesce(public.is_active_member(), false) then
    raise exception 'your account is not an active member of this organisation, so it cannot read a validation route'
      using errcode = '42501';
  end if;

  select r.org_id, r.author_id, r.status, r.project_id
    into v_org, v_author, v_status, v_project
    from public.daily_site_reports r
   where r.id = p_report_id;

  if v_org is null or v_status is distinct from 'submitted' then
    return jsonb_build_object('approvers', '[]'::jsonb, 'route_kind', 'unavailable');
  end if;

  select p.project_manager_id into v_pm
    from public.projects p
   where p.id = v_project and p.org_id = v_org;
  if not found then
    return jsonb_build_object('approvers', '[]'::jsonb, 'route_kind', 'unavailable');
  end if;

  if v_pm is not null then
    select pr.full_name, pr.role, (pr.status = 'active'), public.is_light_role_key(pr.built_in_role)
      into v_pm_name, v_pm_role, v_pm_active, v_pm_light
      from public.profiles pr
     where pr.id = v_pm and pr.org_id = v_org;
    v_pm_found := found;
  end if;

  -- 2825: the effective validator keys (the Admin's list, else the default), naming only keys an eligible active
  -- member fills — the Admin's list by the held key, the default by held key or base level. Inlined because this
  -- function is security invoker: holds_job_role and the two definer helpers are not executable by the caller (1840).
  select coalesce(array_agg(distinct k order by k), '{}'::text[])
    into v_validate_roles
    from public.organizations o
    cross join lateral unnest(case when cardinality(o.daily_report_validate_roles) > 0
                                   then o.daily_report_validate_roles
                                   else array['project_control_manager', 'quantity_surveyor']::text[] end) k  -- mut:rsd_dsr_default_keys
   where o.id = v_org
     and exists (
       select 1
         from public.profiles pr
        where pr.org_id = v_org
          and pr.status = 'active'
          and pr.id <> v_author
          and not public.is_light_role_key(pr.built_in_role)
          and ((cardinality(o.daily_report_validate_roles) > 0 and pr.built_in_role = k)
               or (cardinality(o.daily_report_validate_roles) = 0
                   and (pr.built_in_role = k
                        or (pr.built_in_role is null and pr.role = public.built_in_role_base(k))))));  -- mut:dsr_route_validate_roles

  if v_pm_found
     and v_pm_role = 'Project Manager'
     and v_pm_active
     and not v_pm_light
     and v_pm is distinct from v_author
     and btrim(coalesce(v_pm_name, '')) <> '' then
    return jsonb_build_object(
      'approvers', jsonb_build_array(
        jsonb_build_object('id', v_pm, 'name', v_pm_name, 'role', v_pm_role::text)),
      'route_kind', 'project_manager')
      || case when cardinality(v_validate_roles) > 0
              then jsonb_build_object('validate_roles', to_jsonb(v_validate_roles))
              else '{}'::jsonb end;
  end if;

  select exists (
    select 1
      from public.profiles pr
     where pr.org_id = v_org
       and pr.status = 'active'
       and pr.role in ('Admin', 'Finance')
       and not public.is_light_role_key(pr.built_in_role)
       and pr.id <> v_author)
    into v_finance_admin;

  return jsonb_build_object(
    'approvers', '[]'::jsonb,
    'route_kind', case
      when v_finance_admin then 'finance_admin'
      when cardinality(v_validate_roles) > 0 then 'job_roles'
      else 'nobody'
    end)
    || case when cardinality(v_validate_roles) > 0
            then jsonb_build_object('validate_roles', to_jsonb(v_validate_roles))
            else '{}'::jsonb end;
end $$;

revoke all on function public.get_dsr_validation_route(uuid) from public, anon;
grant execute on function public.get_dsr_validation_route(uuid) to authenticated;

-- ── §2 the keeper fallback: a warehouse that names no keeper is kept by its storekeepers (FR-RSD-006) ─────────
-- Who keeps a keeperless warehouse by default. A storekeeper key holder keeps any keeperless warehouse of the
-- organisation. A member filling storekeeper by level only (an Engineer holding no key) keeps only the site location
-- of a work order they work on (responsible person or crew, actor_engineer_work_orders 2822) — never the central store,
-- never another work order's or project's site. Light accounts get no level default. Internal: the keeper guard and the
-- transfer receive gate ask it; the client reads its own list through stock_my_default_kept_warehouses.
create function public.stock_default_keeper(p_org uuid, p_warehouse uuid, p_uid uuid) returns boolean
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if p_org is null or p_warehouse is null or p_uid is null then return false; end if;
  if exists (select 1 from public.stock_warehouse_keepers k
              where k.org_id = p_org and k.warehouse_id = p_warehouse) then return false; end if;          -- mut:rsd_keeper_scoped
  if not exists (select 1 from public.stock_warehouses w where w.id = p_warehouse and w.org_id = p_org) then return false; end if;
  if not public.holds_job_role(p_uid, 'storekeeper') then return false; end if;
  if exists (select 1 from public.profiles p where p.id = p_uid and p.built_in_role = 'storekeeper') then return true; end if;
  -- the level default: only for the caller (the work-order scope reads auth.uid()), never a light account
  if p_uid is distinct from auth.uid() or public.actor_is_light() then return false; end if;
  return exists (select 1 from public.work_orders wo
                  where wo.org_id = p_org and wo.site_warehouse_id = p_warehouse
                    and wo.id in (select public.actor_engineer_work_orders()));                          -- mut:rsd_keeper_wo_scope
end $$;
revoke all on function public.stock_default_keeper(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.stock_default_keeper(uuid, uuid, uuid) to service_role;

-- The warehouses the signed-in member keeps by default — the screens' mirror of the rule above (useMyStockLocations).
-- It returns only the caller's own ids.
create function public.stock_my_default_kept_warehouses() returns uuid[]
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(array_agg(w.id), '{}') from public.stock_warehouses w
   where w.org_id = public.auth_org_id() and w.archived_at is null
     and public.stock_default_keeper(w.org_id, w.id, auth.uid())
$$;
revoke all on function public.stock_my_default_kept_warehouses() from public, anon;
grant execute on function public.stock_my_default_kept_warehouses() to authenticated, service_role;

create or replace function public.stock_assert_keeper(p_org uuid, p_warehouse uuid, p_uid uuid) returns boolean
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_keeper boolean; v_admin boolean;
begin
  if coalesce(current_setting('pmo.dsr_stock_post', true), '') = 'on' then return false; end if;   -- 2676 the validator's authority (dsr_may_validate) is the control; set only inside dsr_post_stock / dsr_reverse_stock
  v_keeper := exists (select 1 from public.stock_warehouse_keepers k
                       where k.org_id = p_org and k.warehouse_id = p_warehouse and k.user_id = p_uid);   -- mut:keeper
  if v_keeper then return false; end if;
  -- 2825 RR-3: no keeper named for THIS warehouse — the default keeper keeps it for this action (stock_default_keeper,
  -- above). It is the keeper right, not the Admin override: returning false records no override audit, and a
  -- warehouse that names any keeper keeps today's named-only rule.
  if public.stock_default_keeper(p_org, p_warehouse, p_uid) then return false; end if;                 -- mut:rsd_keeper_default
  v_admin := coalesce(public.role_rank(public.auth_role()) >= 50, false);                               -- mut:keeper_admin
  if v_admin then return true; end if;
  raise exception 'STK_NOT_KEEPER: you do not keep this warehouse' using errcode = 'P0001';
end $$;

create or replace function public.stock_transfer_actor_ok(p_t public.stock_transfers, p_side text) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
         coalesce(public.role_rank(public.auth_role()) >= 50, false)
      or (p_side in ('send', 'any') and (p_t.sent_by = auth.uid() or exists (select 1 from public.stock_warehouse_keepers k
            where k.org_id = p_t.org_id and k.user_id = auth.uid() and k.warehouse_id = p_t.from_warehouse_id)))
      or (p_side in ('receive', 'any') and (coalesce(p_t.to_user_id = auth.uid(), false) or exists (select 1 from public.stock_warehouse_keepers k
            where k.org_id = p_t.org_id and k.user_id = auth.uid() and k.warehouse_id = p_t.to_warehouse_id)
          or public.stock_default_keeper(p_t.org_id, p_t.to_warehouse_id, auth.uid()))), false) $$;      -- mut:rsd_transfer_receive
revoke all on function public.stock_transfer_actor_ok(public.stock_transfers, text) from public, anon, authenticated, service_role;


-- ── §3 the crew field-controller fallback: a crew naming no controller is looked after by a site supervisor ────
-- (FR-RSD-007; the chart's tool-damage report. The report RPC is restated from 2041 and the two photo gates from
-- their latest bodies — a damaged report cannot be made without them. Every later rule in each body is unchanged.)

create or replace function public.crew_tool_is_reporter() returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.is_active_member() and (public.crew_can_manage()
    or exists (select 1 from public.crews s where s.org_id = public.auth_org_id() and public.crew_tool_may_manage(s.id))
    or exists (
    select 1 from public.crews c where c.org_id = public.auth_org_id() and c.field_controller_id = auth.uid())
    or (exists (
    select 1 from public.crews c2 where c2.org_id = public.auth_org_id() and c2.field_controller_id is null)   -- mut:rsd_tool_default
    and public.holds_job_role(auth.uid(), 'site_supervisor'))), false)
$$;
revoke all on function public.crew_tool_is_reporter() from public, anon;
grant execute on function public.crew_tool_is_reporter() to authenticated;

create or replace function public.crew_tool_can_report(p_line uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.is_active_member() and exists (
    select 1 from public.crew_tool_lines l join public.crews c on c.id = l.crew_id
     where l.id = p_line and l.org_id = public.auth_org_id()
       and coalesce((public.crew_tool_may_manage(c.id) or c.field_controller_id = auth.uid()
            or (c.field_controller_id is null and public.holds_job_role(auth.uid(), 'site_supervisor'))), false)))  -- mut:rsd_tool_default, mut:rsd_tool_named
$$;
create or replace function public.report_crew_tool(p_id uuid, p_line uuid, p_kind text, p_qty integer, p_note text, p_photos jsonb)
 returns uuid
 language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_org uuid := public.auth_org_id(); v_uid uuid := auth.uid();
  v_line public.crew_tool_lines; v_crew public.crews;
  v_open integer; v_usable integer; v_today date; v_due date; v_days integer; v_coord uuid;
  v_project uuid; v_task uuid; v_msg record; v_photo jsonb; v_path text; v_n integer := 0; v_rcpt uuid; v_loc text;
begin
  perform public.assert_not_light();
  if v_org is null or v_uid is null or not public.is_active_member() then
    raise exception 'active organization required' using errcode = '42501';
  end if;
  if p_id is null or p_line is null or p_kind not in ('damaged', 'lost') or p_qty is null or p_qty < 1
     or (p_note is not null and char_length(p_note) > 500) or (p_photos is not null and jsonb_typeof(p_photos) <> 'array') then
    raise exception 'invalid tool report' using errcode = '22023';
  end if;

  -- FR-CTR-009: a retry returns the report it already made.
  if exists (select 1 from public.crew_tool_reports r where r.id = p_id and r.org_id = v_org) then return p_id; end if;
  if exists (select 1 from public.crew_tool_reports r where r.id = p_id) then
    raise exception 'report id already used' using errcode = '23505';
  end if;

  -- FR-CTR-007: the line row lock serialises concurrent reports on it.
  select * into v_line from public.crew_tool_lines l where l.id = p_line and l.org_id = v_org for update;
  if v_line.id is null then raise exception 'tool line not found' using errcode = 'P0002'; end if;
  select * into v_crew from public.crews c where c.id = v_line.crew_id;
  -- 2825 RR-3: a crew that names no field controller is looked after by a site supervisor — any member filling
  -- site_supervisor (held key, or no key and the Engineer level, 1840) reports for it.
  -- coalesce: make the crew tool check null-safe — the refusal must be a plain false when any arm is unknown.
  if not coalesce((public.crew_tool_may_manage(v_crew.id) or v_crew.field_controller_id = v_uid
          or (v_crew.field_controller_id is null and public.holds_job_role(v_uid, 'site_supervisor'))), false) then  -- mut:rsd_tool_default, mut:rsd_tool_named
    raise exception 'CTR_NOT_ALLOWED: only the crew''s field controller or site supervisor, a crew manager or the keeper of its site store reports a tool' using errcode = '42501';
  end if;
  if v_line.archived_at is not null then
    raise exception 'CTR_LINE_ARCHIVED: this tool line is archived' using errcode = '23514';
  end if;

  -- FR-CTR-006 / OD-CTR-3: a damaged report carries at least one photo; every path is the caller's own report's.
  for v_photo in select * from jsonb_array_elements(coalesce(p_photos, '[]'::jsonb)) loop
    v_path := v_photo->>'path';
    if v_path is null or array_length(string_to_array(v_path, '/'), 1) <> 4
       or split_part(v_path, '/', 1) <> v_org::text or split_part(v_path, '/', 2) <> p_id::text
       or not public.crew_tool_photo_stored(v_path) then
      raise exception 'CTR_PHOTO: a photo path is not an uploaded file of this report' using errcode = '23514';
    end if;
    v_n := v_n + 1;
  end loop;
  if p_kind = 'damaged' and v_n = 0 then
    raise exception 'CTR_PHOTO_REQUIRED: add a photo of the damaged tool' using errcode = '23514';
  end if;

  select coalesce(sum(r.qty), 0) into v_open from public.crew_tool_reports r where r.line_id = v_line.id and r.status = 'open';
  v_usable := greatest(v_line.held_qty - v_open, 0);
  if p_qty > v_usable then
    raise exception 'CTR_QTY_EXCEEDS_USABLE: only % usable', v_usable using errcode = '23514', detail = v_usable::text;
  end if;

  select s.coordinator_id, s.task_due_days into v_coord, v_days from public.org_crew_tool_settings s where s.org_id = v_org;
  v_days := coalesce(v_days, 3);
  -- an ex-coordinator who left or was disabled means no coordinator
  if v_coord is not null and not (public.is_active_member(v_coord)
       and exists (select 1 from public.profiles p where p.id = v_coord and p.org_id = v_org)) then v_coord := null; end if;
  v_today := public.native_org_today(v_org);
  v_due := v_today + v_days;

  -- OQ-CTR-2: the rostered project, when exactly one work order roster covers the day (the exclusion constraint of 1035 allows one).
  select wo.project_id into v_project
    from public.work_order_crews r join public.work_orders wo on wo.id = r.work_order_id
   where r.crew_id = v_crew.id and wo.org_id = v_org
     and v_today between r.valid_from and coalesce(r.valid_to, 'infinity'::date)
   limit 1;
  if v_project is not null and public.task_domain_externally_owned(v_project) then v_project := null; end if;

  perform set_config('pmo.crew_tool_rpc', 'on', true);
  insert into public.crew_tool_reports (id, org_id, line_id, kind, qty, note, reported_by, reported_on, due_on)
  values (p_id, v_org, v_line.id, p_kind, p_qty, nullif(btrim(coalesce(p_note, '')), ''), v_uid, v_today, v_due);

  select m.task_name into v_msg from public.crew_tool_message(
    public.crew_tool_org_locale(v_org), p_kind, v_line.name, p_qty, v_crew.name, v_due) m;
  insert into public.tasks (org_id, project_id, name, description, assignee_id, end_date, crew_tool_report_id)
  values (v_org, v_project, left(v_msg.task_name, 200),
          nullif(btrim(coalesce(p_note, '')), ''), v_coord, v_due, p_id)
  returning id into v_task;
  update public.crew_tool_reports set task_id = v_task where id = p_id;

  for v_photo in select * from jsonb_array_elements(coalesce(p_photos, '[]'::jsonb)) loop
    insert into public.crew_tool_report_files (org_id, report_id, title, file_path, uploaded_by_id)
    values (v_org, p_id, left(nullif(btrim(coalesce(v_photo->>'title', '')), ''), 200), v_photo->>'path', v_uid);
  end loop;

  -- FR-CTR-012/013: the coordinator is told; with none set, everyone who can write the equipment register is.
  for v_rcpt in
    select x from (
      select v_coord as x where v_coord is not null
      union all
      select p.id from public.profiles p
       where v_coord is null and p.org_id = v_org and p.status = 'active' and p.role in ('Admin', 'Project Manager')) s
  loop
    v_loc := public.crew_tool_locale(v_rcpt);
    select m.title, m.body into v_msg from public.crew_tool_message(v_loc, p_kind, v_line.name, p_qty, v_crew.name, v_due) m;
    perform public.notify_workflow_user(v_org, v_rcpt, v_msg.title, v_msg.body, 'info', 'task', v_task, v_line.name);
  end loop;

  perform public.log_audit('crew_tool.report', v_org, v_uid, p_id,
    jsonb_build_object('line_id', v_line.id, 'kind', p_kind, 'qty', p_qty, 'task_id', v_task));
  perform set_config('pmo.crew_tool_rpc', 'off', true);
  return p_id;
end $$;
