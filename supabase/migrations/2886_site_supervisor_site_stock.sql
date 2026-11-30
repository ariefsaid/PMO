-- 2886_site_supervisor_site_stock.sql: the site supervisor records what arrived on a delivery to their site, sends leftover
-- material back, and validates daily reports by default. Access levels are unchanged.
--   §1 daily-report validators: while the Admin set no validator list, a holder of the site_supervisor key validates (beside
--      the control manager and the quantity surveyor). Held key only: a member with no key gains nothing from this arm.
--      Nobody validates their own report (daily_report_may_decide, dsr_validation_queue: unchanged).
--   §2 site stock: a holder of site_supervisor may count and receive a sent transfer whose destination is the site location
--      of a work order they supervise (supervisor_task_issue_work_orders: responsible person, or field controller of a crew
--      rostered on it today, inside its dates). A shortfall stays open for the keeper: resolving it keeps its keeper-only
--      gate (stock_transfer_actor_ok 'any'). The supervisor may also send from that site location; the destination's keeper
--      receives it, and the sender never receives their own transfer (unchanged).
-- Every grant is held-only (actor_holds_job_role); organisation isolation, active membership and the light-account refusal hold.
-- Restated from the latest bodies: dsr_fills_validate_role and get_dsr_validation_route (2825), transfer_receipt_may_decide (2765),
-- send_stock_transfer (1591, search path as 2690 set it).
-- Rollback: rollback/2886_site_supervisor_site_stock_down.sql
-- drops: get_dsr_validation_route(uuid) | "else array['project_control_manager', 'quantity_surveyor']::text[] end) k" | the default keys gain site_supervisor
-- drops: get_dsr_validation_route(uuid) | "or (pr.built_in_role is null and pr.role = public.built_in_role_base(k))))));" | the base-level match excludes site_supervisor: only its key holders count
-- drops: transfer_receipt_may_decide(uuid) | "and public.stock_transfer_actor_ok(t, 'receive')" | the receive test also admits the supervisor of the destination site
-- drops: send_stock_transfer(jsonb,jsonb,uuid,uuid) | "v_override := public.stock_assert_keeper(v_org, v_from, v_uid);" | the supervisor of the source site sends without the keeper test; everyone else keeps it

-- ── §1 daily-report validators ──────────────────────────────────────────────────────────────────────────────────────────────
create or replace function public.dsr_fills_validate_role(p_org uuid, p_profile uuid) returns boolean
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
                  or exists (select 1 from public.profiles pr                        -- 2886: the key holder only
                              where pr.id = p_profile and pr.built_in_role = 'site_supervisor'
                                and public.holds_job_role(pr.id, 'site_supervisor'))  -- mut:ss_dsr_default
           end)
$$;
revoke all on function public.dsr_fills_validate_role(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.dsr_fills_validate_role(uuid, uuid) to service_role;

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

-- ── §2 site stock ───────────────────────────────────────────────────────────────────────────────────────────────────────────
-- Is this location the site location of a work order the signed-in site supervisor supervises today? Internal: the receive
-- and send gates ask it. A light account, an inactive member or a member without the key is answered false before any read.
create function public.stock_supervises_site(p_warehouse uuid) returns boolean
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if p_warehouse is null or auth.uid() is null or public.actor_is_light() or not coalesce(public.is_active_member(), false) then
    return false; end if;
  if not coalesce(public.actor_holds_job_role('site_supervisor'), false) then return false; end if;           -- mut:ss_held
  return exists (select 1 from public.work_orders w
                  where w.org_id = public.auth_org_id() and w.site_warehouse_id = p_warehouse and w.status <> 'Cancelled'
                    and w.id in (select public.supervisor_task_issue_work_orders()));                        -- mut:ss_scope
end $$;
revoke all on function public.stock_supervises_site(uuid) from public, anon, authenticated, service_role;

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

create or replace function public.transfer_receipt_may_decide(p_record uuid) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select exists (
    select from public.stock_transfers t
     where t.id = p_record and t.org_id = public.auth_org_id()
       and (public.stock_transfer_actor_ok(t, 'receive')
            or public.stock_supervises_site(t.to_warehouse_id))                                               -- mut:ss_receive_arm
       and (t.sent_by is distinct from auth.uid() or coalesce(public.role_rank(public.auth_role()) >= 50, false))
  );
$$;
revoke all on function public.transfer_receipt_may_decide(uuid) from public, anon, authenticated, service_role;

create or replace function public.send_stock_transfer(p_header jsonb, p_lines jsonb, p_draft_id uuid default null,
                                                      p_client_request_id uuid default null) returns uuid
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_org uuid; v_uid uuid := auth.uid(); v_id uuid; v_from uuid; v_to uuid; v_wo uuid; v_note text; v_recv uuid; v_override boolean;
  v_draft public.stock_documents; v_lines jsonb; v_num text; v_transit uuid; t public.stock_transfers; v_doc uuid;
  v_dproj uuid; v_dkind text; v_wo_org uuid; v_wo_project uuid; v_wo_status public.work_order_status;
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
  -- 2886: a site supervisor sends material back from the site location of a work order they supervise (a return to the store,
  -- or a move to another work order's site); the destination's keeper counts and receives it. Never an override.
  v_override := case when public.stock_supervises_site(v_from) then false                               -- mut:ss_send_arm
                     else public.stock_assert_keeper(v_org, v_from, v_uid) end;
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
