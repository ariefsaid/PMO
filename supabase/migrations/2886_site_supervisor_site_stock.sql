-- 2886_site_supervisor_site_stock.sql: the site supervisor files on their own work orders' sites; the keeper posts. Access levels are unchanged.
--   §1 daily-report validators: while the Admin set no validator list, a holder of the site_supervisor key validates, returns
--      and corrects daily reports on the work orders they supervise today (responsible person, or field controller of a crew
--      rostered on it), never another work order's and never their own (dsr_supervisor_validates_wo). The route names the key.
--   §2 site stock, receive: the supervisor counts a sent transfer to the site location of a work order they supervise. Where
--      that location has a keeper (a named keeper, or either keeper by default of 2825) or the sender
--      named a receiver, the count is recorded (stock_transfer_site_counts) and nothing posts: the keeper or the named
--      receiver receives. Only where the location has no keeper at all and no receiver is named does the supervisor's count post.
--   §3 site stock, send: out of a site that has a keeper, the keeper sends; the supervisor sends only from the site location of a
--      work order they supervise that has no keeper, only to a location that has a keeper; a named receiver must be that keeper. A sender who keeps neither end never settles a
--      shortfall on their own send (resolve_stock_transfer_shortfall).
-- Every grant is held-only (the site_supervisor key itself); organisation isolation, active membership and the light-account refusal hold.
-- Restated from the latest bodies: get_dsr_validation_route (2825), daily_report_may_decide (2765), dsr_return (1041 as 1209
-- guarded it), dsr_correct (1325), dsr_validation_queue (2825), my_waiting_decisions (2795), transfer_receipt_may_decide (2765),
-- receive_stock_transfer (2765), send_stock_transfer (1591, search path as 2690 set it), resolve_stock_transfer_shortfall (1308).
-- Rollback: rollback/2886_site_supervisor_site_stock_down.sql
-- drops: get_dsr_validation_route(uuid) | "else array['project_control_manager', 'quantity_surveyor']::text[] end) k" | the default keys gain site_supervisor
-- drops: get_dsr_validation_route(uuid) | "or (pr.built_in_role is null and pr.role = public.built_in_role_base(k))))));" | the base-level match excludes site_supervisor: only its key holders count
-- drops: daily_report_may_decide(uuid) | "and public.dsr_may_validate(d.project_id)" | also admits the supervisor of the report's work order
-- drops: dsr_return(uuid,text) | "if r.author_id = auth.uid() or not public.dsr_may_validate(r.project_id) then" | also admits the supervisor of the report's work order
-- drops: dsr_correct(uuid,text) | "if not public.dsr_may_validate(r.project_id) then raise exception 'you cannot correct this report' using errcode = '42501'; end if;" | also admits the supervisor of the report's work order
-- drops: dsr_validation_queue() | "and public.dsr_may_validate(d.project_id)" | also lists the reports of the work orders the caller supervises
-- drops: dsr_validation_queue() | "or public.dsr_fills_validate_role(d.org_id, pr.id)))" | a supervisor of the work order also counts as a validator
-- drops: my_waiting_decisions() | "select g.project_id, g.is_author" | the representative row is per work order too
-- drops: my_waiting_decisions() | "from (select distinct on (d.project_id, (d.author_id is not distinct from v_uid))" | the representative row is per work order too
-- drops: my_waiting_decisions() | "d.project_id, (d.author_id is not distinct from v_uid) as is_author, d.id" | the representative row is per work order too
-- drops: my_waiting_decisions() | "order by d.project_id, (d.author_id is not distinct from v_uid), d.id) g" | the representative row is per work order too
-- drops: my_waiting_decisions() | "join dr_ok on dr_ok.project_id = d.project_id and dr_ok.is_author = (d.author_id is not distinct from v_uid)" | the representative row is per work order too
-- drops: transfer_receipt_may_decide(uuid) | "and public.stock_transfer_actor_ok(t, 'receive')" | also the supervisor of the destination site, until they recorded their count
-- drops: send_stock_transfer(jsonb,jsonb,uuid,uuid) | "v_override := public.stock_assert_keeper(v_org, v_from, v_uid);" | the supervisor of the source site sends without the keeper test, only to a kept location and its keeper
-- drops: send_stock_transfer(jsonb,jsonb,uuid,uuid) | "v_dproj uuid; v_dkind text; v_wo_org uuid; v_wo_project uuid; v_wo_status public.work_order_status;" | declares v_sup too
-- drops: resolve_stock_transfer_shortfall(uuid,text,text) | "if not public.stock_transfer_actor_ok(t, 'any') then" | being the sender alone no longer settles a shortfall: a keeper of either end, the receiver or an Admin does

-- ── §1 daily-report validators ──────────────────────────────────────────────────────────────────────────────────────────────
-- Does this member validate this work order's reports as its site supervisor? Only while the Admin set no validator list; the
-- held key only (a member with no key gains nothing); the same supervision as supervisor_task_issue_work_orders (2725: the
-- responsible person, or the field controller of a crew rostered on it, today inside its dates), asked per member so the queue
-- can also say whether anyone else validates. The author test stays with each caller. Internal.
create function public.dsr_supervisor_validates_wo(p_org uuid, p_profile uuid, p_wo uuid) returns boolean
  language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select coalesce(exists (
    select 1
      from public.organizations o
      join public.profiles pr on pr.id = p_profile and pr.org_id = o.id
      join public.work_orders w on w.id = p_wo and w.org_id = o.id
      cross join lateral (select public.native_org_today(o.id) as today) d
     where o.id = p_org
       and coalesce(cardinality(o.daily_report_validate_roles), 0) = 0                              -- mut:ss_dsr_default_only
       and pr.status = 'active' and pr.built_in_role = 'site_supervisor'                             -- the held key only
       and w.status <> 'Cancelled'
       and d.today between coalesce(w.start_date, '-infinity'::date) and coalesce(w.end_date, 'infinity'::date)
       and (w.responsible_person_id = pr.id                                                          -- mut:ss_dsr_wo_scope
            or exists (select 1 from public.work_order_crews r join public.crews c on c.id = r.crew_id and c.org_id = r.org_id
                        where r.work_order_id = w.id and r.org_id = w.org_id and c.field_controller_id = pr.id
                          and d.today between r.valid_from and coalesce(r.valid_to, 'infinity'::date)))), false)
$$;
revoke all on function public.dsr_supervisor_validates_wo(uuid, uuid, uuid) from public, anon, authenticated, service_role;

create or replace function public.daily_report_may_decide(p_record uuid) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select exists (
    select from public.daily_site_reports d
     where d.id = p_record and d.org_id = public.auth_org_id()
       and d.author_id is distinct from auth.uid()
       and (public.dsr_may_validate(d.project_id)
            or public.dsr_supervisor_validates_wo(d.org_id, auth.uid(), d.work_order_id))            -- mut:ss_dsr_default
  );
$$;
revoke all on function public.daily_report_may_decide(uuid) from public, anon, authenticated, service_role;

create or replace function public.dsr_return(p_report uuid, p_reason text) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid; r public.daily_site_reports; v_reason text := btrim(coalesce(p_reason, ''));
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.dsr_require_member();
  if char_length(v_reason) not between 1 and 500 then raise exception 'a reason is required to return a report' using errcode = '22023'; end if;
  select * into r from public.daily_site_reports where id = p_report and org_id = v_org for update;
  if r.id is null then raise exception 'report not found' using errcode = 'P0002'; end if;
  if r.status <> 'submitted' then raise exception 'only a submitted report can be returned' using errcode = '42501'; end if;
  if r.author_id = auth.uid() or not (public.dsr_may_validate(r.project_id)
                                      or public.dsr_supervisor_validates_wo(v_org, auth.uid(), r.work_order_id)) then   -- mut:ss_dsr_return
    raise exception 'you cannot return this report' using errcode = '42501';
  end if;
  update public.daily_site_reports set status = 'returned', returned_reason = v_reason, updated_at = now() where id = r.id;
  perform public.dsr_log(r.id, v_org, 'returned', v_reason);
end $$;

create or replace function public.dsr_correct(p_report uuid, p_reason text) returns uuid
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid; r public.daily_site_reports; n public.daily_site_reports; v_reason text := btrim(coalesce(p_reason, ''));
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.dsr_require_member();
  if char_length(v_reason) not between 1 and 500 then raise exception 'a reason is required to correct a report' using errcode = '22023'; end if;
  select * into r from public.daily_site_reports where id = p_report and org_id = v_org for update;
  if r.id is null then raise exception 'report not found' using errcode = 'P0002'; end if;
  if r.status <> 'validated' or r.superseded_at is not null then
    raise exception 'only the current validated report can be corrected' using errcode = '42501';
  end if;
  if not (public.dsr_may_validate(r.project_id) or public.dsr_supervisor_validates_wo(v_org, auth.uid(), r.work_order_id)) then   -- mut:ss_dsr_correct
    raise exception 'you cannot correct this report' using errcode = '42501'; end if;
  if exists (select 1 from public.daily_site_reports d where d.supersedes_id = r.id) then
    raise exception 'a correction of this report already exists' using errcode = '23505';
  end if;
  insert into public.daily_site_reports (org_id, project_id, work_order_id, work_date, version, supersedes_id, correction_reason,
         author_id, area_id, crew_id, person_id, variant_id, start_time, end_time, weather_id, weather_note, note)
  values (v_org, r.project_id, r.work_order_id, r.work_date, r.version + 1, r.id, v_reason,
         auth.uid(), r.area_id, r.crew_id, r.person_id, r.variant_id, r.start_time, r.end_time, r.weather_id, r.weather_note, r.note)
  returning * into n;
  insert into public.dsr_progress_lines (org_id, report_id, position, work_order_line_id, section_id, sub_stage, quantity, unit, crew_id)   -- 1184: crew carried, 1171: section carried
    select org_id, n.id, position, work_order_line_id, section_id, sub_stage, quantity, unit, crew_id from public.dsr_progress_lines where report_id = r.id;
  insert into public.dsr_idle_periods (org_id, report_id, position, minutes, reason_id)
    select org_id, n.id, position, minutes, reason_id from public.dsr_idle_periods where report_id = r.id;
  insert into public.dsr_consumables (org_id, report_id, position, stock_item_id, quantity, unit, work_order_line_id)   -- 2676 carried
    select org_id, n.id, position, stock_item_id, quantity, unit, work_order_line_id from public.dsr_consumables where report_id = r.id;   -- 2676 carried
  insert into public.dsr_photos (org_id, report_id, kind, file_path, uploaded_by_id)
    select org_id, n.id, kind, file_path, uploaded_by_id from public.dsr_photos where report_id = r.id;
  perform public.dsr_log(n.id, v_org, 'corrected', v_reason);
  return n.id;
end $$;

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
                             or public.dsr_fills_validate_role(d.org_id, pr.id)  -- mut:dsr_validate_org_role
                             or (pr.built_in_role = 'site_supervisor' and public.dsr_supervisor_validates_wo(d.org_id, pr.id, d.work_order_id))))
    from public.daily_site_reports d
    join public.work_orders w on w.id = d.work_order_id
    left join public.profiles a on a.id = d.author_id
   where d.org_id = public.auth_org_id() and d.status = 'submitted' and d.archived_at is null
     and d.author_id is distinct from auth.uid()                                          -- mut:rsd_queue_author
     and (public.dsr_may_validate(d.project_id)
          or public.dsr_supervisor_validates_wo(d.org_id, auth.uid(), d.work_order_id))   -- mut:ss_dsr_queue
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
                                   else array['project_control_manager', 'quantity_surveyor', 'site_supervisor']::text[] end) k  -- mut:rsd_dsr_default_keys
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
                        or (pr.built_in_role is null and k <> 'site_supervisor' and pr.role = public.built_in_role_base(k))))));  -- mut:dsr_route_validate_roles, mut:ss_route_held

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

-- ── §2 site stock: the supervisor files, the keeper posts ───────────────────────────────────────────────────────────────────
-- Is this location the site location of a work order the signed-in site supervisor supervises today? Internal: the receive
-- and send gates ask it. A light account or an inactive member is answered false before any read; the held key is tested by
-- supervisor_task_issue_work_orders (2725).
create function public.stock_supervises_site(p_warehouse uuid) returns boolean
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if p_warehouse is null or auth.uid() is null or public.actor_is_light() or not coalesce(public.is_active_member(), false) then
    return false; end if;
  return exists (select 1 from public.work_orders w
                  where w.org_id = public.auth_org_id() and w.site_warehouse_id = p_warehouse and w.status <> 'Cancelled'
                    and w.id in (select public.supervisor_task_issue_work_orders()));  -- mut:ss_scope (it holds the site_supervisor key test, 2725)
end $$;
revoke all on function public.stock_supervises_site(uuid) from public, anon, authenticated, service_role;

-- Does this location have a keeper? A keeper named for it, or (none named) one of the two keepers by default of 2825
-- (stock_default_keeper): an active holder of the storekeeper key, who keeps every location with no named keeper, or an active
-- member with no key at the storekeeper's level who works on a work order whose site this is (its responsible person, or in a
-- crew rostered on it today, as actor_engineer_work_orders 2822 asks it of the caller). Internal.
create function public.stock_location_has_keeper(p_org uuid, p_warehouse uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(exists (select 1 from public.stock_warehouses w where w.id = p_warehouse and w.org_id = p_org)
     and (exists (select 1 from public.stock_warehouse_keepers k where k.org_id = p_org and k.warehouse_id = p_warehouse)
          or exists (select 1 from public.profiles p
                      where p.org_id = p_org and p.status = 'active' and p.built_in_role = 'storekeeper'
                        and public.holds_job_role(p.id, 'storekeeper'))
          or exists (select 1 from public.work_orders wo
                       join public.profiles p on p.org_id = wo.org_id and p.status = 'active' and p.built_in_role is null
                                             and p.role = public.built_in_role_base('storekeeper')
                      where wo.org_id = p_org and wo.site_warehouse_id = p_warehouse                       -- mut:ss_keeper_level
                        and (wo.responsible_person_id = p.id
                             or exists (select 1 from public.work_order_crews c
                                          join public.crew_members m on m.crew_id = c.crew_id and m.org_id = c.org_id
                                          join public.people pe on pe.id = m.worker_id and pe.org_id = m.org_id
                                         where c.work_order_id = wo.id and pe.profile_id = p.id and pe.archived_at is null
                                           and c.valid_from <= public.native_org_today(wo.org_id)
                                           and (c.valid_to is null or c.valid_to >= public.native_org_today(wo.org_id))
                                           and m.valid_from <= public.native_org_today(wo.org_id)
                                           and (m.valid_to is null or m.valid_to >= public.native_org_today(wo.org_id)))))), false)
$$;
revoke all on function public.stock_location_has_keeper(uuid, uuid) from public, anon, authenticated, service_role;

-- The organisation's locations that have a keeper (the rule above): the send screen hides a kept source from a site supervisor
-- (its keeper sends) and a destination with no keeper (nobody would receive it). It names locations only, never people.
create function public.stock_kept_locations() returns uuid[]
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  if not coalesce(public.is_active_member(), false) then return '{}'; end if;
  return (select coalesce(array_agg(w.id order by w.id), '{}') from public.stock_warehouses w
           where w.org_id = public.auth_org_id() and w.archived_at is null and w.kind <> 'transit'
             and public.stock_location_has_keeper(w.org_id, w.id));
end $$;
revoke all on function public.stock_kept_locations() from public, anon;
grant execute on function public.stock_kept_locations() to authenticated;

-- The site locations the signed-in member supervises (the send screen's source list). It returns only the caller's own ids.
create function public.stock_my_supervised_sites() returns uuid[]
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  return (select coalesce(array_agg(w.id), '{}') from public.stock_warehouses w
           where w.org_id = public.auth_org_id() and w.archived_at is null and public.stock_supervises_site(w.id));
end $$;
revoke all on function public.stock_my_supervised_sites() from public, anon;
grant execute on function public.stock_my_supervised_sites() to authenticated;

-- The supervisor's count of a delivery that a keeper or a named receiver posts: what was counted and accepted per line, kept
-- apart from the transfer's lines (those hold the posted count only). The keeper sees it when they receive. Written only by
-- receive_stock_transfer; one count per supervisor and transfer.
create table public.stock_transfer_site_counts (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id),
  transfer_id uuid not null references public.stock_transfers(id),
  counted_by  uuid not null references public.profiles(id),
  counted_at  timestamptz not null default now(),
  counts      jsonb not null check (jsonb_typeof(counts) = 'array' and jsonb_array_length(counts) > 0),
  constraint stock_transfer_site_counts_once unique (transfer_id, counted_by)
);
alter table public.stock_transfer_site_counts enable row level security;
alter table public.stock_transfer_site_counts force row level security;
create policy stock_transfer_site_counts_select on public.stock_transfer_site_counts for select
  using (org_id = (select public.auth_org_id()) and (select public.is_active_member()));
-- a field account sees only the counts of a delivery addressed to it, as for the transfer's lines (1480)
create policy light_account_scope_select on public.stock_transfer_site_counts as restrictive for select to authenticated
  using ((select public.actor_is_light()) is not true
         or exists (select 1 from public.stock_transfers t
                     where t.id = stock_transfer_site_counts.transfer_id and t.to_user_id = (select auth.uid())));
revoke all on public.stock_transfer_site_counts from public, anon, authenticated, service_role;
grant select on public.stock_transfer_site_counts to authenticated;   -- no client write: receive_stock_transfer writes as its owner
grant select on public.stock_transfer_site_counts to service_role;  -- read like the transfer's other tables (stock_transfer_lines); never written by it

create or replace function public.transfer_receipt_may_decide(p_record uuid) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select exists (
    select from public.stock_transfers t
     where t.id = p_record and t.org_id = public.auth_org_id()
       and (public.stock_transfer_actor_ok(t, 'receive')
            or (public.stock_supervises_site(t.to_warehouse_id)                                              -- mut:ss_receive_arm
                and not exists (select 1 from public.stock_transfer_site_counts c
                                 where c.transfer_id = t.id and c.counted_by = auth.uid())))                 -- mut:ss_count_once
       and (t.sent_by is distinct from auth.uid() or coalesce(public.role_rank(public.auth_role()) >= 50, false))
  );
$$;
revoke all on function public.transfer_receipt_may_decide(uuid) from public, anon, authenticated, service_role;

create or replace function public.receive_stock_transfer(p_transfer uuid, p_lines jsonb, p_confirmation jsonb default null) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  t public.stock_transfers; v_uid uuid := auth.uid(); e jsonb; l public.stock_transfer_lines; v_item record; v_c numeric; v_a numeric; v_r numeric;
  v_q text; v_reason text; v_acc jsonb := '[]'::jsonb; v_rej jsonb := '[]'::jsonb; v_open boolean; v_missing text; v_seen uuid[] := '{}';
  v_site_only boolean; v_counts jsonb := '[]'::jsonb;
begin
  perform public.assert_is_active_member();
  t := public.stock_lock_transfer(p_transfer, true);
  if t.status <> 'Sent' then raise exception 'STK_INVALID: this transfer was already received or cancelled' using errcode = 'P0001'; end if;
  if not public.transfer_receipt_may_decide(t.id) then
    if not public.stock_transfer_actor_ok(t, 'receive') then
      raise exception 'STK_NOT_RECEIVER: you do not keep the destination and the transfer is not addressed to you' using errcode = 'P0001'; end if;
    raise exception 'STK_SELF_RECEIVE: the person who sent a transfer cannot be the one who receives it' using errcode = 'P0001';
  end if;
  if t.sent_by = v_uid then
    perform public.stock_assert_not_self_receive(t);
  end if;
  -- 2886: a site supervisor who is not a receiver files the count; where the location has a keeper or the sender named a
  -- receiver, that person posts it. Only a location with no keeper and no named receiver takes the supervisor's count as the receipt.
  v_site_only := not public.stock_transfer_actor_ok(t, 'receive')
                 and (public.stock_location_has_keeper(t.org_id, t.to_warehouse_id) or t.to_user_id is not null);   -- mut:ss_files_only
  if v_site_only and p_confirmation is not null then
    raise exception 'STK_INVALID: the keeper confirms the handover when they receive the delivery' using errcode = 'P0001'; end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) <> (select count(*) from public.stock_transfer_lines x where x.transfer_id = t.id) then
    raise exception 'STK_INVALID: give a count for every line of the transfer' using errcode = 'P0001'; end if;
  for e in select x from jsonb_array_elements(p_lines) as x loop
    select * into l from public.stock_transfer_lines x where x.id = (e->>'line_id')::uuid and x.transfer_id = t.id for update;
    if not found or l.id = any (v_seen) then raise exception 'STK_INVALID: a count names an unknown or repeated line' using errcode = 'P0001'; end if;
    v_seen := v_seen || l.id;
    v_c := (e->>'counted')::numeric; v_a := (e->>'accepted')::numeric; v_r := coalesce((e->>'rejected')::numeric, v_c - v_a);
    if v_c is null or v_a is null or v_c <> round(v_c, 3) or v_a <> round(v_a, 3) or v_r <> round(v_r, 3) then
      raise exception 'STK_INVALID: a count needs counted and accepted quantities (3 decimals at most)' using errcode = 'P0001'; end if;
    select i.needs_quality_check, u.whole_only into v_item from public.stock_items i join public.stock_units u on u.id = i.unit_id where i.id = l.item_id;
    if v_item.whole_only and (v_c <> trunc(v_c) or v_a <> trunc(v_a)) then
      raise exception 'STK_FRACTION: this item is counted in whole units' using errcode = 'P0001'; end if;
    v_q := nullif(e->>'quality_result', '');
    if v_item.needs_quality_check then
      if v_q is null or v_q not in ('pass', 'fail') then
        raise exception 'STK_QUALITY: this item needs a quality check: record pass or fail' using errcode = 'P0001'; end if;
    else v_q := null; end if;
    v_reason := nullif(btrim(coalesce(e->>'reject_reason', '')), '');
    if v_site_only then   -- the same bounds the line table checks hold for a posted count (1306)
      if v_c < 0 or v_c > l.qty_sent or v_a < 0 or v_r < 0 or v_a + v_r <> v_c or (v_q = 'fail' and v_a <> 0) or (v_r > 0 and v_reason is null) then
        raise exception 'STK_INVALID: a count is between 0 and the quantity sent, accepted and rejected add up to it, and a rejection gives its reason' using errcode = 'P0001'; end if;
      v_counts := v_counts || jsonb_build_object('line_id', l.id, 'item_id', l.item_id, 'sent', l.qty_sent, 'counted', v_c, 'accepted', v_a,
                                                 'rejected', v_r, 'reject_reason', case when v_r > 0 then v_reason end, 'quality_result', v_q);
      continue;
    end if;
    update public.stock_transfer_lines set qty_counted = v_c, qty_accepted = v_a, qty_rejected = v_r, reject_reason = case when v_r > 0 then v_reason end,
           quality_result = v_q where id = l.id;                                  -- the table checks bound counted, accepted + rejected and a failed quality check
    if v_a > 0 then v_acc := v_acc || jsonb_build_object('item_id', l.item_id, 'quantity', v_a); end if;
    if v_r > 0 then v_rej := v_rej || jsonb_build_object('item_id', l.item_id, 'quantity', v_r); end if;
  end loop;
  if v_site_only then
    insert into public.stock_transfer_site_counts (org_id, transfer_id, counted_by, counts) values (t.org_id, t.id, v_uid, v_counts);
    perform public.log_audit('stock.transfer.site_count', t.org_id, v_uid, t.id, jsonb_build_object('number', t.number, 'counts', v_counts));
    return;
  end if;
  if p_confirmation is not null then
    perform public.stock_insert_handover(t, p_confirmation || jsonb_build_object('stage', 'receive'));
  end if;
  v_missing := public.stock_proof_missing(t.id);
  if v_missing is not null and public.stock_proof_timing_of(t.org_id) = 'before_posting' then           -- mut:proof_check
    raise exception 'STK_PROOF_REQUIRED: this transfer needs its proof (%) before it can be received', v_missing using errcode = 'P0001'; end if;
  if jsonb_array_length(v_acc) > 0 then perform public.stock_post_leg(t, 'transfer', t.transit_warehouse_id, t.to_warehouse_id, v_acc, t.work_order_id, null); end if;
  if jsonb_array_length(v_rej) > 0 then perform public.stock_post_leg(t, 'transfer', t.transit_warehouse_id, t.from_warehouse_id, v_rej, null, null); end if;
  select exists (select 1 from public.stock_transfer_lines x where x.transfer_id = t.id and x.qty_counted < x.qty_sent and x.short_resolution is null) into v_open;
  update public.stock_transfers set status = case when v_open then 'Received' else 'Closed' end, received_by = v_uid, received_at = now() where id = t.id;
  if not v_open then perform public.stock_close_transit(t); end if;
  perform public.log_audit('stock.transfer.receive', t.org_id, v_uid, t.id, jsonb_build_object('number', t.number, 'short_open', v_open));
end $$;


create or replace function public.send_stock_transfer(p_header jsonb, p_lines jsonb, p_draft_id uuid default null,
                                                      p_client_request_id uuid default null) returns uuid
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_org uuid; v_uid uuid := auth.uid(); v_id uuid; v_from uuid; v_to uuid; v_wo uuid; v_note text; v_recv uuid; v_override boolean;
  v_draft public.stock_documents; v_lines jsonb; v_num text; v_transit uuid; t public.stock_transfers; v_doc uuid;
  v_dproj uuid; v_dkind text; v_wo_org uuid; v_wo_project uuid; v_wo_status public.work_order_status; v_sup boolean;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.auth_org_id();
  if v_org is null then raise exception 'STK_NOT_FOUND: no organisation' using errcode = 'P0001'; end if;
  if public.stock_transfer_mode_of(v_org) <> 'two_step' then
    raise exception 'STK_TWO_STEP_OFF: two-step transfers are not turned on for your organisation' using errcode = 'P0001'; end if;
  perform public.stock_assert_standalone(v_org);
  if p_client_request_id is not null then
    select x.id into v_id from public.stock_transfers x where x.org_id = v_org and x.sent_by = v_uid and x.client_request_id = p_client_request_id;
    if v_id is not null then return v_id; end if;
  end if;
  v_recv := nullif(p_header->>'to_user_id', '')::uuid;
  v_note := nullif(btrim(p_header->>'note'), '');
  if p_draft_id is not null then                                                                         -- FR-TST-011
    select * into v_draft from public.stock_documents d where d.id = p_draft_id and d.org_id = v_org for update;
    if not found or v_draft.kind <> 'transfer' or v_draft.status <> 'Draft' or v_draft.two_step_id is not null then
      raise exception 'STK_NOT_FOUND: that is not a Draft transfer of your organisation' using errcode = 'P0001'; end if;
    v_from := v_draft.warehouse_id; v_to := v_draft.to_warehouse_id; v_wo := v_draft.work_order_id; v_note := coalesce(v_note, v_draft.note);
    select jsonb_agg(jsonb_build_object('item_id', l.item_id, 'quantity', l.quantity) order by l.line_no) into v_lines
      from public.stock_document_lines l where l.document_id = v_draft.id;
  else
    v_from := (p_header->>'warehouse_id')::uuid; v_to := nullif(p_header->>'to_warehouse_id', '')::uuid;
    v_wo := nullif(p_header->>'work_order_id', '')::uuid;
    perform public.stock_validate_payload(v_org, 'transfer', jsonb_build_object('warehouse_id', v_from, 'to_warehouse_id', v_to), p_lines);
    select jsonb_agg(jsonb_build_object('item_id', e->>'item_id', 'quantity', (e->>'quantity')::numeric)) into v_lines from jsonb_array_elements(p_lines) e;
  end if;
  if exists (select 1 from public.stock_warehouses w where w.id in (v_from, v_to) and w.kind = 'transit') then
    raise exception 'STK_TRANSIT_LOCATION: a transit location is not a source or destination' using errcode = 'P0001'; end if;
  -- 2886: out of a site that has a keeper, the keeper sends. A site supervisor sends only from the site location of a work order
  -- they supervise that has no keeper at all (a return to the store, or a move to another work order's site), only to a location
  -- that has a keeper; that keeper receives it, so a named receiver must be one. Never an override.
  v_sup := not coalesce(public.role_rank(public.auth_role()) >= 50, false)
           and not exists (select 1 from public.stock_warehouse_keepers k where k.org_id = v_org and k.warehouse_id = v_from and k.user_id = v_uid)
           and not public.stock_default_keeper(v_org, v_from, v_uid)
           and not public.stock_location_has_keeper(v_org, v_from)                                      -- mut:ss_send_unkept_source
           and public.stock_supervises_site(v_from);                                                    -- mut:ss_send_arm
  if v_sup then
    v_override := false;
    if not public.stock_location_has_keeper(v_org, v_to) then                                           -- mut:ss_send_kept
      raise exception 'STK_NO_KEEPER: send it to a location that has a keeper: that keeper receives it' using errcode = 'P0001'; end if;
    if v_recv is not null and not (exists (select 1 from public.stock_warehouse_keepers k where k.org_id = v_org and k.warehouse_id = v_to and k.user_id = v_recv)
                                   or public.stock_default_keeper(v_org, v_to, v_recv)) then             -- mut:ss_send_receiver
      raise exception 'STK_RECEIVER_NOT_KEEPER: name the destination''s keeper as the receiver, or leave it to them' using errcode = 'P0001'; end if;
  else
    v_override := public.stock_assert_keeper(v_org, v_from, v_uid);
  end if;
  if v_recv is not null and not exists (select 1 from public.profiles p where p.id = v_recv and p.org_id = v_org and p.status = 'active') then
    raise exception 'STK_NOT_FOUND: the named receiver is not an active member of your organisation' using errcode = 'P0001'; end if;
  if v_recv is not null and v_recv = v_uid then                                                          -- mut:sender_not_receiver
    raise exception 'STK_SELF_RECEIVE: the person who sends a transfer cannot be named as its receiver' using errcode = 'P0001'; end if;
  if v_wo is not null then                                                                               -- validated now so a receive never fails on it late
    select w.org_id, w.project_id, w.status into v_wo_org, v_wo_project, v_wo_status from public.work_orders w where w.id = v_wo;
    select dw.project_id, dw.kind into v_dproj, v_dkind from public.stock_warehouses dw where dw.id = v_to;
    if v_dproj is null or v_dkind not in ('site', 'yard', 'staging') then
      raise exception 'COST_WO_NO_PROJECT: this record has no project, so it cannot name a work order' using errcode = '23514'; end if;
    if v_wo_org is distinct from v_org or v_wo_project is distinct from v_dproj then
      raise exception 'COST_WO_PROJECT: the work order belongs to another project' using errcode = '23514'; end if;
    if v_wo_status = 'Cancelled' then raise exception 'COST_WO_CANCELLED: the work order is cancelled' using errcode = '23514'; end if;
  end if;

  perform set_config('pmo.stock_system_write', 'on', true);
  v_num := public.next_procurement_doc_number(v_org, 'TST');
  insert into public.stock_warehouses (org_id, code, name, kind) values (v_org, 'TRN-' || v_num, 'In transit ' || v_num, 'transit') returning id into v_transit;
  insert into public.stock_transfers (org_id, number, from_warehouse_id, to_warehouse_id, transit_warehouse_id, work_order_id, to_user_id, note, sent_by, client_request_id)
  values (v_org, v_num, v_from, v_to, v_transit, v_wo, v_recv, v_note, v_uid, p_client_request_id) returning * into t;
  insert into public.stock_transfer_lines (org_id, transfer_id, line_no, item_id, qty_sent)
  select v_org, t.id, x.n::int, (x.e->>'item_id')::uuid, (x.e->>'quantity')::numeric from jsonb_array_elements(v_lines) with ordinality as x(e, n);
  perform set_config('pmo.stock_system_write', 'off', true);
  v_doc := public.stock_post_leg(t, 'transfer', v_from, v_transit, v_lines, null, null, p_draft_id);   -- mut:transit_carry (value carried to the transit location)
  update public.stock_transfers set send_document_id = v_doc where id = t.id returning * into t;
  if v_override then
    perform public.log_audit('stock.admin_post', v_org, v_uid, v_doc, jsonb_build_object('kind', 'transfer', 'warehouse_id', v_from, 'number', v_num));
  end if;
  perform public.log_audit('stock.transfer.send', v_org, v_uid, t.id, jsonb_build_object('number', v_num, 'from', v_from, 'to', v_to));
  return t.id;
end $$;

revoke all on function public.send_stock_transfer(jsonb, jsonb, uuid, uuid) from public, anon;
grant execute on function public.send_stock_transfer(jsonb, jsonb, uuid, uuid) to authenticated;

-- ── §3 the shortfall: a keeper settles it, never the sender alone ──────────────────────────────────────────────────────────
create or replace function public.resolve_stock_transfer_shortfall(p_line uuid, p_resolution text, p_reason text default null) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare t public.stock_transfers; l public.stock_transfer_lines; v_short numeric; v_lines jsonb; v_open boolean; v_tid uuid;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  select x.transfer_id into v_tid from public.stock_transfer_lines x where x.id = p_line and x.org_id = public.auth_org_id();
  if v_tid is null then raise exception 'STK_NOT_FOUND: the line is not in your organisation' using errcode = 'P0001'; end if;
  t := public.stock_lock_transfer(v_tid, true);
  select * into l from public.stock_transfer_lines x where x.id = p_line for update;
  if t.status <> 'Received' or l.qty_counted is null or l.qty_counted >= l.qty_sent or l.short_resolution is not null then
    raise exception 'STK_INVALID: there is no open shortfall on this line' using errcode = 'P0001'; end if;
  if p_resolution is null or p_resolution not in ('delivered', 'returned', 'written_off') then
    raise exception 'STK_INVALID: resolve a shortfall as delivered, returned or written_off' using errcode = 'P0001'; end if;
  -- 2886: a keeper of either end, the addressed receiver or an Admin settles a shortfall; being the sender alone does not (a
  -- site supervisor's send never comes back to them to settle).
  if not (public.stock_transfer_actor_ok(t, 'receive')
          or exists (select 1 from public.stock_warehouse_keepers k where k.org_id = t.org_id and k.user_id = auth.uid() and k.warehouse_id = t.from_warehouse_id)
          or public.stock_default_keeper(t.org_id, t.from_warehouse_id, auth.uid())) then                -- mut:ss_sender_settles
    raise exception 'STK_NOT_KEEPER: you do not keep either end of this transfer' using errcode = 'P0001'; end if;
  if p_resolution = 'written_off' and (not coalesce(public.role_rank(public.auth_role()) >= 50, false)) then                  -- mut:writeoff_admin
    raise exception 'STK_FORBIDDEN: only an Admin writes a shortfall off' using errcode = '42501'; end if;
  if p_resolution = 'written_off' and (nullif(btrim(p_reason), '') is null or length(p_reason) > 500) then
    raise exception 'STK_INVALID: a write-off needs a reason' using errcode = 'P0001'; end if;
  v_short := l.qty_sent - l.qty_counted;
  v_lines := jsonb_build_array(jsonb_build_object('item_id', l.item_id, 'quantity', v_short) ||
                               case when p_resolution = 'written_off' then jsonb_build_object('direction', 'out') else '{}'::jsonb end);
  if p_resolution = 'delivered' then perform public.stock_post_leg(t, 'transfer', t.transit_warehouse_id, t.to_warehouse_id, v_lines, t.work_order_id, null);
  elsif p_resolution = 'returned' then perform public.stock_post_leg(t, 'transfer', t.transit_warehouse_id, t.from_warehouse_id, v_lines, null, null);
  else perform public.stock_post_leg(t, 'adjustment', t.transit_warehouse_id, null, v_lines, null, btrim(p_reason)); end if;
  update public.stock_transfer_lines set short_resolution = p_resolution, short_reason = nullif(btrim(p_reason), ''), short_resolved_by = auth.uid(), short_resolved_at = now()
   where id = l.id;
  select exists (select 1 from public.stock_transfer_lines x where x.transfer_id = t.id and x.qty_counted < x.qty_sent and x.short_resolution is null) into v_open;
  if not v_open then
    update public.stock_transfers set status = 'Closed' where id = t.id;
    perform public.stock_close_transit(t);
  end if;
  perform public.log_audit(case when p_resolution = 'written_off' then 'stock.transfer.write_off' else 'stock.transfer.shortfall' end, t.org_id, auth.uid(), t.id,
            jsonb_build_object('number', t.number, 'line_id', l.id, 'resolution', p_resolution, 'quantity', v_short, 'reason', nullif(btrim(p_reason), '')));
end $$;

-- ── §1 again: the needs-you list asks the daily-report rule once per work order (the supervisor's arm is per work order) ──
create or replace function public.my_waiting_decisions()
  returns table (kind text, record_id uuid, project_id uuid, title text, created_at timestamptz)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.auth_org_id(); v_uid uuid := auth.uid(); v_role user_role := public.auth_role();
begin
  perform public.assert_is_active_member();
  perform public.assert_not_light();   -- a light account decides nothing and sees no list (1209)
  if v_role is null or v_uid is null then return; end if;
  return query
  -- Each decision helper below depends on the caller (constant for this call) and on a few columns of its row, not on the row's
  -- identity. It is therefore run once per distinct combination of those columns (on one representative row) instead of once per
  -- row; the helper stays the single rule, and the rows listed are the same.
  with dr_ok as materialized (
    select g.project_id, g.work_order_id, g.is_author
      from (select distinct on (d.project_id, d.work_order_id, (d.author_id is not distinct from v_uid))      -- 2886: the supervisor's arm is per work order (mut:ss_queue_per_wo)
                   d.project_id, d.work_order_id, (d.author_id is not distinct from v_uid) as is_author, d.id
              from public.daily_site_reports d
             where d.org_id = v_org and d.status = 'submitted'
             order by d.project_id, d.work_order_id, (d.author_id is not distinct from v_uid), d.id) g
     where public.daily_report_may_decide(g.id)
  ), wo_ok as materialized (
    select g.non_positive, g.value_set, g.value_setter
      from (select distinct on ((coalesce(w.order_value, 0) <= 0), (w.order_value_set_at is not null), w.order_value_set_by)
                   (coalesce(w.order_value, 0) <= 0) as non_positive, (w.order_value_set_at is not null) as value_set,
                   w.order_value_set_by as value_setter, w.id
              from public.work_orders w
             where w.org_id = v_org and w.status = 'Draft'
             order by (coalesce(w.order_value, 0) <= 0), (w.order_value_set_at is not null), w.order_value_set_by, w.id) g
     where public.work_order_issue_may_decide(g.id)
  ), dl_ok as materialized (
    select g.requester
      from (select distinct on (pr.requested_by_id) pr.requested_by_id as requester, pr.id
              from public.procurements pr
             where pr.org_id = v_org and pr.status = 'Ordered'
             order by pr.requested_by_id, pr.id) g
     where public.delivery_record_may_decide(g.id)
  )
  select waiting.kind, waiting.record_id, waiting.project_id, waiting.title, waiting.created_at
    from (
  -- daily_report
  select 'daily_report'::text, d.id, d.project_id,
         (coalesce(w.wo_number || ' · ', '') || w.title || ' · ' || to_char(d.work_date, 'YYYY-MM-DD'))::text,
         coalesce(d.submitted_at, d.updated_at)
    from public.daily_site_reports d
    join public.work_orders w on w.id = d.work_order_id
    join dr_ok on dr_ok.project_id = d.project_id and dr_ok.work_order_id = d.work_order_id and dr_ok.is_author = (d.author_id is not distinct from v_uid)
   where d.org_id = v_org and d.status = 'submitted'
  union all
  -- work_order_issue: the gate's role set; a Project Manager only for the projects they manage; money rows follow the SoD predicate
  select 'work_order_issue'::text, w.id, w.project_id, (coalesce(w.wo_number || ' · ', '') || w.title)::text, w.created_at
    from public.work_orders w
    join public.projects p on p.id = w.project_id
    join wo_ok on wo_ok.non_positive = (coalesce(w.order_value, 0) <= 0) and wo_ok.value_set = (w.order_value_set_at is not null)
              and wo_ok.value_setter is not distinct from w.order_value_set_by
   where w.org_id = v_org and w.status = 'Draft'
     and (v_role <> 'Project Manager' or p.project_manager_id = v_uid)
     and coalesce(w.order_value, 0) > 0 and w.order_value_set_by is not null and w.order_value_set_by is distinct from v_uid
  union all
  -- delivery_record
  select 'delivery_record'::text, pr.id, pr.project_id, pr.title::text, pr.updated_at
    from public.procurements pr
    left join public.projects p on p.id = pr.project_id
    join dl_ok on dl_ok.requester is not distinct from pr.requested_by_id
   where pr.org_id = v_org and pr.status = 'Ordered'
     and (v_role <> 'Project Manager' or pr.requested_by_id = v_uid or p.project_manager_id = v_uid)
  union all
  -- quantity_change
  select 'quantity_change'::text, q.id, q.project_id, coalesce(w.wo_number || ' · ', '') || w.title, coalesce(q.submitted_at, q.updated_at)
    from public.quantity_change_requests q
    join public.work_orders w on w.id = q.work_order_id
   where q.org_id = v_org and q.status = 'pending_approval' and public.quantity_change_may_decide(q.id)
  union all
  -- certificate
  select 'certificate'::text, c.id, c.project_id, pr.title::text, coalesce(c.submitted_at, c.created_at)
    from public.subcontract_certificates c
    join public.procurements pr on pr.id = c.procurement_id
   where c.org_id = v_org and c.status = 'submitted' and public.certificate_may_decide(c.id)
  union all
  -- transfer_receipt: narrower than the gate on purpose (a senior role may receive any transfer; only those addressed to the caller or kept by them are waiting for them)
  select 'transfer_receipt'::text, x.id, w.project_id, (x.number || ' · ' || w.name)::text, x.sent_at
    from public.stock_transfers x
    join public.stock_warehouses w on w.id = x.to_warehouse_id
   where x.org_id = v_org and x.status = 'Sent' and x.sent_by is distinct from v_uid
     and public.transfer_receipt_may_decide(x.id)
     and (x.to_user_id = v_uid or exists (select 1 from public.stock_warehouse_keepers k
                                           where k.org_id = x.org_id and k.user_id = v_uid and k.warehouse_id = x.to_warehouse_id))
  union all
  -- equipment_plan
  select 'equipment_plan'::text, e.id, e.project_id, (pj.name || ' · ' || to_char(e.plan_month, 'YYYY-MM'))::text, coalesce(e.submitted_at, e.created_at)
    from public.equipment_plans e
    join public.projects pj on pj.id = e.project_id
   where e.org_id = v_org and e.status = 'Submitted' and public.equipment_plan_approver_ok(e.id)
  union all
  -- stock_writeoff: a Draft adjustment, or a count with a difference, that the caller may post (stock_assert_writeoff_approver, 0416:
  -- never its author, and rank 20 or above). A count with no difference is not listed: its author posts it (FR-STK-062).
  select 'stock_writeoff'::text, sd.id, wh.project_id, (sd.number || ' · ' || wh.name)::text, sd.created_at
    from public.stock_documents sd
    join public.stock_warehouses wh on wh.id = sd.warehouse_id
   where sd.org_id = v_org and sd.status = 'Draft' and sd.kind in ('adjustment', 'count')
     and public.stock_writeoff_may_decide(sd.id)
     and (sd.kind = 'adjustment'
          or exists (select 1 from public.stock_document_lines sl
                       left join public.stock_balances sb on sb.item_id = sl.item_id and sb.warehouse_id = sd.warehouse_id
                      where sl.document_id = sd.id and sl.counted_quantity is distinct from coalesce(sb.qty_on_hand, 0)))
  union all
  -- attendance_decision: a work order's day with a second time record that disagrees with the site report's figure and is not decided,
  -- for the people attendance_second_record_may_decide() names, never one who recorded either figure (attendance_second_record_decide, 1701).
  -- One row per report: the decision is made on the site report of that day, which is where the row opens.
  select 'attendance_decision'::text, dr.id, dr.project_id,
         (coalesce(aw.wo_number || ' · ', '') || aw.title || ' · ' || to_char(dr.work_date, 'YYYY-MM-DD'))::text,
         min(asr.recorded_at)
    from public.daily_site_reports dr
    join public.work_orders aw on aw.id = dr.work_order_id
    join public.attendance_second_records asr on asr.work_order_id = dr.work_order_id and asr.work_date = dr.work_date and asr.org_id = v_org
    join public.attendance_days ad on ad.worker_id = asr.worker_id and ad.work_order_id = asr.work_order_id and ad.work_date = asr.work_date
   where dr.org_id = v_org and dr.supersedes_id is null and dr.archived_at is null
     and asr.decided_at is null and ad.locked_at is null and ad.submitted_at is null
     and public.attendance_decision_may_decide(asr.id)
     and public.attendance_day_undecided(asr.worker_id, asr.work_order_id, asr.work_date)
   group by dr.id, dr.project_id, aw.wo_number, aw.title, dr.work_date
  union all
  -- One decision job per order; the order receiving screen presents every pending count on it.
  select 'order_receiving'::text, po.id, p.project_id, (coalesce(po.po_number, p.title))::text, min(r.created_at)
    from public.order_receiving_requests r
    join public.purchase_orders po on po.id=r.po_id
    join public.procurements p on p.id=po.procurement_id
    join public.order_receiving_settings s on s.org_id=r.org_id and s.enabled
   where r.org_id=v_org and not public.order_receiving_approval_current(r.id) and r.stock_document_id is null and r.receiver_id<>v_uid
     and public.order_receiving_purchaser()
     and not coalesce(public.domain_externally_owned(v_org,'procurement'),false)
     and not coalesce(public.domain_externally_owned(v_org,'inventory'),false)
   group by po.id,p.project_id,po.po_number,p.title
  union all
  -- check_in: an outside-area phone clock-in waiting for the supervisor named to decide it (the same gate the Crews cards use)
  select 'check_in'::text, q.id, w.project_id, (pe.name || ' · ' || w.title)::text, q.checked_in_at
    from public.phone_check_ins q
    join public.work_orders w on w.id = q.work_order_id
    join public.people pe on pe.id = q.worker_id
   where q.org_id = v_org and q.status = 'pending' and public.phone_check_in_may_decide(q.id)
    ) as waiting(kind, record_id, project_id, title, created_at)
   order by waiting.created_at asc nulls last, waiting.kind asc, waiting.record_id asc;
end; $$;
