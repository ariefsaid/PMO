-- 2911: the Approvals inbox in ONE read (N7, round of 1 Dec 2026, map #3014).
-- /approvals started one read per approval kind (procurement, timesheets, re-openable timesheets,
-- expense claims, site cash x2, customer invoices, leave, medical releases, material requests,
-- the eleven database-listed kinds, standing, client acceptances, route hints for two of them).
-- `approvals_inbox()` returns, for the caller, exactly the rows each of those list reads returned,
-- as raw JSON (the same row shape PostgREST gave), so the page keeps its own filters, mappers and
-- ordering unchanged and every row's actions keep working.
--
-- SECURITY INVOKER: every table below is read under the caller's row-level security, exactly as the
-- page's own list reads were; nothing here widens visibility and no definer helper is added. The
-- functions it calls (my_waiting_decisions, mrq_waiting_for_me, ...) are the ones the page already
-- called. `p_view_role` only reproduces the page's own NARROWING of the timesheet manager queue
-- (it passes the role the page filtered by); it can never show a row row-level security hides.
-- Each kind is isolated: one failing read lands its kind in `failed`, as it failed alone before.
-- A kind the caller's role never read is absent (the page does not ask for it either).
-- Reversible: rollback/2911_approvals_inbox_down.sql.

create or replace function public.approvals_inbox(p_view_role user_role default null)
returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  v_org uuid := public.auth_org_id();
  v_uid uuid := auth.uid();
  v_role user_role := public.auth_role();
  v_view user_role := coalesce(p_view_role, public.auth_role());
  v_out jsonb := '{}'::jsonb;
  v_failed jsonb := '[]'::jsonb;
  v_part jsonb;
  v_ids uuid[];
  v_hide boolean;
  v_tier text;
  v_window date := ((now() at time zone 'UTC')::date - 90);
begin
  if not public.is_active_member() or public.actor_is_light() or v_org is null or v_uid is null or v_role is null then
    raise exception 'the approvals inbox is only readable by an active, full member of their organisation'
      using errcode = '42501';
  end if;

  -- ── kinds that are already database functions: their rows, untouched ───────────────────────
  begin
    select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v_part from public.my_waiting_decisions() r;
    v_out := v_out || jsonb_build_object('decisions', v_part);
  exception when others then v_failed := v_failed || '"decisions"'::jsonb; end;

  begin
    v_out := v_out || jsonb_build_object('standing', public.my_decision_standing());
  exception when others then v_failed := v_failed || '"standing"'::jsonb; end;

  begin
    select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v_part from public.mrq_waiting_for_me() r;
    v_out := v_out || jsonb_build_object('material', v_part);
  exception when others then v_failed := v_failed || '"material"'::jsonb; end;

  if v_role in ('Admin', 'Finance') then
    begin
      select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v_part from public.acceptances_awaiting_my_confirmation() r;
      v_out := v_out || jsonb_build_object('acceptances', v_part);
    exception when others then v_failed := v_failed || '"acceptances"'::jsonb; end;
  end if;

  begin
    select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v_part from public.leave_requests_visible() r;
    v_out := v_out || jsonb_build_object('leave', v_part);
  exception when others then v_failed := v_failed || '"leave"'::jsonb; end;

  begin
    select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v_part from public.medical_releases_visible() r;
    v_out := v_out || jsonb_build_object('medical', v_part,
      'medicalCanEnter', public.medical_release_can_enter());
  exception when others then v_failed := v_failed || '"medical"'::jsonb; end;

  -- ── timesheets the viewer manages (the manager queue) ──────────────────────────────────────
  -- Submitted, never the viewer's own, narrowed by the viewer role the way the page narrowed it.
  begin
    select coalesce(jsonb_agg(to_jsonb(t) || jsonb_build_object(
      'owner', jsonb_build_object('full_name', o.full_name, 'manager_id', o.manager_id),
      'entries', coalesce((select jsonb_agg(to_jsonb(e) || jsonb_build_object(
          'project', (select jsonb_build_object('name', pr.name, 'short_name', pr.short_name, 'code', pr.code)
                        from public.projects pr where pr.id = e.project_id),
          'work_order', (select jsonb_build_object('wo_number', w.wo_number, 'title', w.title)
                           from public.work_orders w where w.id = e.work_order_id)))
        from public.timesheet_entries e where e.timesheet_id = t.id), '[]'::jsonb)) order by t.id), '[]') into v_part
      from public.timesheets t
      join public.profiles o on o.id = t.user_id
     where t.status = 'Submitted' and t.user_id <> v_uid
       and (v_view = 'Admin'
            or (v_view = 'Executive' and (o.manager_id = v_uid or o.manager_id is null))
            or (v_view is distinct from 'Executive' and o.manager_id = v_uid));
    v_out := v_out || jsonb_build_object('timesheets', v_part);
  exception when others then v_failed := v_failed || '"timesheets"'::jsonb; end;

  -- Approved sheets within the correction window, with the ERP mirror and the in-flight push state.
  begin
    select coalesce(jsonb_agg(x.j order by x.week_start_date desc), '[]') into v_part from (
      select t.week_start_date, to_jsonb(t) || jsonb_build_object(
        'owner', jsonb_build_object('full_name', o.full_name, 'manager_id', o.manager_id),
        'entries', coalesce((select jsonb_agg(to_jsonb(e) || jsonb_build_object(
            'project', (select jsonb_build_object('name', pr.name, 'short_name', pr.short_name, 'code', pr.code)
                          from public.projects pr where pr.id = e.project_id)))
          from public.timesheet_entries e where e.timesheet_id = t.id), '[]'::jsonb),
        'mirror', (select jsonb_build_object('ts_number', m.ts_number, 'push_state', m.push_state,
                     'erp_cancelled_at', m.erp_cancelled_at, 'post_submit_unknown_at', m.post_submit_unknown_at)
                     from public.timesheet_erp_mirror m where m.timesheet_id = t.id limit 1),
        'push_command_state', (select max(c.state::text) from public.external_command_outbox c
                                where c.domain = 'timesheets' and c.pmo_record_id = t.id::text
                                  and c.state::text in ('pending', 'committing', 'committed', 'quarantined', 'held'))) as j
        from public.timesheets t
        join public.profiles o on o.id = t.user_id
       where t.status = 'Approved' and t.user_id <> v_uid and t.week_start_date >= v_window
         and (v_view = 'Admin'
              or (v_view = 'Executive' and (o.manager_id = v_uid or o.manager_id is null))
              or (v_view is distinct from 'Executive' and o.manager_id = v_uid))
       order by t.week_start_date desc
       limit 100
    ) x;
    v_out := v_out || jsonb_build_object('reopenable', v_part);
  exception when others then v_failed := v_failed || '"reopenable"'::jsonb; end;

  -- ── ERP pushes that failed or are held (the "needs attention" strip): mirror rows with their sheet's week and owner ─────
  begin
    select coalesce(jsonb_agg(jsonb_build_object(
        'timesheet_id', m.timesheet_id, 'push_state', m.push_state, 'push_error', m.push_error, 'ts_number', m.ts_number,
        'week_start_date', coalesce(t.week_start_date::text, ''), 'approved_by', t.approved_by,
        'owner_name', coalesce(o.full_name, 'Unknown')) order by m.id), '[]') into v_part
      from public.timesheet_erp_mirror m
      left join public.timesheets t on t.id = m.timesheet_id
      left join public.profiles o on o.id = t.user_id
     where m.push_state in ('failed', 'held');
    v_out := v_out || jsonb_build_object('pushes', v_part);
  exception when others then v_failed := v_failed || '"pushes"'::jsonb; end;

  -- ── procurement cases waiting for a decision, with their routing hints ─────────────────────
  if v_role in ('Admin', 'Executive', 'Project Manager', 'Finance') then
    begin
      -- The page read the masked view unless the organisation had switched price hiding off.
      v_hide := coalesce(public.get_hide_prices_enabled(), true);
      execute format($q$
        select coalesce(jsonb_agg(to_jsonb(p) || jsonb_build_object(
          'project', (select jsonb_build_object('name', pr.name, 'short_name', pr.short_name, 'code', pr.code)
                        from public.projects pr where pr.id = p.project_id),
          'vendor', (select jsonb_build_object('name', c.name) from public.companies c where c.id = p.vendor_id),
          'requested_by', (select jsonb_build_object('full_name', pf.full_name) from public.profiles pf where pf.id = p.requested_by_id),
          'open_commitment', public.%1$s(p)) order by p.id), '[]'::jsonb),
               coalesce(array_agg(p.id order by p.id), '{}'::uuid[])
          from public.%2$s p where p.status = 'Requested'
      $q$, case when v_hide then 'procurement_open_commitment_masked' else 'procurement_open_commitment' end,
           case when v_hide then 'procurements_masked' else 'procurements' end)
        into v_part, v_ids;
      v_out := v_out || jsonb_build_object('procurements', v_part);
      -- A failed route read leaves the rows unrouted (attachApprovalRoutes did the same).
      begin
        select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v_part from public.get_procurement_approval_routes(v_ids) r;
      exception when others then v_part := '[]'::jsonb; end;
      v_out := v_out || jsonb_build_object('procurementRoutes', v_part);
    exception when others then v_failed := v_failed || '"procurements"'::jsonb; end;

    -- ── expense claims: the newest 200 Submitted (the list's own cap), then their routes ────
    begin
      select coalesce(jsonb_agg(to_jsonb(w) || jsonb_build_object(
          'rejecter', (select jsonb_build_object('full_name', pf.full_name) from public.profiles pf where pf.id = w.rejected_by),
          'claimant', (select jsonb_build_object('full_name', pf.full_name) from public.profiles pf where pf.id = w.claimant_id),
          'project', (select jsonb_build_object('name', pr.name, 'short_name', pr.short_name) from public.projects pr where pr.id = w.project_id),
          'float', (select jsonb_build_object('currency', f.currency, 'custodian_id', f.custodian_id)
                      from public.imprest_floats f where f.id = w.imprest_float_id))
        order by w.created_at desc, w.id desc), '[]'::jsonb),
        coalesce(array_agg(w.id), '{}'::uuid[]) into v_part, v_ids
      from (select e.* from public.expense_claims e where e.status = 'Submitted'
             order by e.created_at desc, e.id desc limit 200) w;
      v_out := v_out || jsonb_build_object('expenses', v_part);
      begin
        select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v_part from public.get_expense_claim_approval_routes(v_ids) r;
      exception when others then v_part := '[]'::jsonb; end;
      v_out := v_out || jsonb_build_object('expenseRoutes', v_part);
    exception when others then v_failed := v_failed || '"expenses"'::jsonb; end;

    -- ── site cash: Submitted plans, Requested/Approved replenishments (oldest 200 each) ──────
    begin
      select coalesce(jsonb_agg(to_jsonb(w) || jsonb_build_object(
          'float', (select jsonb_build_object('custodian_id', f.custodian_id, 'currency', f.currency,
                      'project', (select jsonb_build_object('name', pr.name) from public.projects pr where pr.id = f.project_id))
                      from public.imprest_floats f where f.id = w.float_id))
        order by w.submitted_at, w.id), '[]') into v_part
      from (select p.* from public.imprest_plans p where p.status = 'Submitted' order by p.submitted_at limit 200) w;
      v_out := v_out || jsonb_build_object('imprestPlans', v_part);
      select coalesce(jsonb_agg(to_jsonb(w) || jsonb_build_object(
          'float', (select jsonb_build_object('custodian_id', f.custodian_id, 'currency', f.currency,
                      'project', (select jsonb_build_object('name', pr.name) from public.projects pr where pr.id = f.project_id))
                      from public.imprest_floats f where f.id = w.float_id))
        order by w.requested_at, w.id), '[]') into v_part
      from (select r.* from public.imprest_replenishments r where r.status in ('Requested', 'Approved') order by r.requested_at limit 200) w;
      v_out := v_out || jsonb_build_object('imprestReplenishments', v_part);
    exception when others then v_failed := v_failed || '"imprest"'::jsonb; end;
  end if;

  -- ── customer invoices: Draft, unpaired. PMO-native mode lists the native ones, an Odoo-owned
  -- revenue tier lists all of them (the page narrows by mode); any other tier lists none. ──────
  if v_role in ('Admin', 'Finance') then
    begin
      select external_tier into v_tier from public.external_domain_ownership where domain = 'revenue' limit 1;
      v_out := v_out || jsonb_build_object('invoiceTier', coalesce(v_tier, 'native'));
      if v_tier is null or v_tier = 'odoo' then
        select coalesce(jsonb_agg(to_jsonb(s) || jsonb_build_object(
            'retention_held', public.retention_held(s),
            'companies', (select jsonb_build_object('erp_payment_terms_days', c.erp_payment_terms_days, 'name', c.name, 'short_name', c.short_name)
                            from public.companies c where c.id = s.customer_id),
            'sales_invoice_authors', coalesce((select jsonb_agg(jsonb_build_object('user_id', a.user_id))
                            from public.sales_invoice_authors a where a.sales_invoice_id = s.id), '[]'::jsonb),
            'project', (select jsonb_build_object('subject_to_vat', pr.subject_to_vat, 'receipt_withholding_article', pr.receipt_withholding_article)
                          from public.projects pr where pr.id = s.project_id))
          order by s.invoice_date desc, s.created_at desc, s.id), '[]') into v_part
        from public.sales_invoices s
        where s.status = 'Draft' and s.paired_erp_invoice_id is null and (v_tier = 'odoo' or s.pmo_native is true);
      else
        v_part := '[]'::jsonb;
      end if;
      v_out := v_out || jsonb_build_object('invoices', v_part);
    exception when others then v_failed := v_failed || '"invoices"'::jsonb; end;
  end if;

  return v_out || jsonb_build_object('failed', v_failed);
end $$;

revoke all on function public.approvals_inbox(user_role) from public, anon;
grant execute on function public.approvals_inbox(user_role) to authenticated;
