-- A credit note from the accounting system arrives as an invoice with a negative balance. Home and the executive dashboard counted it as an
-- open and an overdue invoice. It now lowers the total owed and leaves the counts. The dashboard also stops counting an invoice whose balance is only held retention, as Home already does. The money owed stays the net sum.
-- Same rule as nothingToCollect() in pmo-portal/src/lib/repositories/revenueDisplay.ts. Both bodies are the 3113 bodies with only the marked lines changed.
-- Test: supabase/tests/3115_credit_notes_are_not_open_invoices.test.sql. Rollback: rollback/3115_credit_notes_are_not_open_invoices_down.sql.
-- drops: my_home_needs(user_role,boolean) | "case when due_date < v_day and not (held_cents > 0 and cents is not null and cents - greatest(0, least(held_cents, cents)) = 0)" | a credit note is not an open invoice, so the same line now also asks for a balance above zero
-- drops: my_home_needs(user_role,boolean) | "'receivables', jsonb_build_object('count', count(*), 'overdueCount', count(*) filter (where days is not null)," | a credit note is not an open invoice, so the same line now also asks for a balance above zero
CREATE OR REPLACE FUNCTION public.my_home_needs(p_home_role user_role DEFAULT NULL::user_role, p_waits_only boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org uuid := public.auth_org_id();
  v_uid uuid := auth.uid();
  v_role user_role := public.auth_role();
  v_sources jsonb := '{}'::jsonb;
  v_failed jsonb := '[]'::jsonb;
  v_entries jsonb := '[]'::jsonb;
  v_part jsonb;
  v_counts jsonb;
  v_tier text;
  v_home_role user_role := coalesce(p_home_role, public.auth_role());
  v_day date;
  v_projects uuid[];
  v_routes jsonb;
  v_ids uuid[];
begin
  if not public.is_active_member() or public.actor_is_light() or v_org is null or v_uid is null then
    raise exception 'Home queues require an active full member' using errcode = '42501';
  end if;
  -- Presentation may differ from the real role only for the existing demo Admin view-as control.
  if v_home_role is distinct from v_role and not (v_role = 'Admin' and exists (
    select 1 from public.organizations o where o.id = v_org and o.lifecycle_state = 'demo'
  )) then
    raise exception 'Home role is unavailable' using errcode = '42501';
  end if;

  -- Each source is isolated just as it was when it had its own HTTP request.
  begin
    select coalesce(jsonb_agg(jsonb_build_object('key', r.kind || ':' || r.record_id,
      'kind', r.kind, 'createdAt', r.created_at, 'row', jsonb_build_object(
      'kind', r.kind, 'recordId', r.record_id, 'projectId', r.project_id,
      'title', r.title, 'createdAt', r.created_at))), '[]') into v_part
    from public.my_waiting_decisions() r;
    v_entries := v_entries || v_part;
  exception when others then v_failed := v_failed || '"database"'::jsonb; end;

  begin
    select coalesce(jsonb_agg(jsonb_build_object('key', 'material:' || r.request_id,
      'kind', 'material', 'createdAt', r.submitted_at, 'row', jsonb_build_object(
      'requestId', r.request_id, 'stepPosition', r.step_position, 'label', r.label))), '[]') into v_part
    from public.mrq_waiting_for_me() r;
    v_entries := v_entries || v_part;
  exception when others then v_failed := v_failed || '"material"'::jsonb; end;

  -- Keep 1570's deliberate sole-active-member exception (also used by 2846).
  begin
    select coalesce(jsonb_agg(jsonb_build_object('key', 'work_order_acceptance:' || r.id,
      'kind', 'work_order_acceptance', 'createdAt', r.prepared_at, 'row', to_jsonb(r))), '[]') into v_part
    from public.acceptances_awaiting_my_confirmation() r;
    v_entries := v_entries || v_part;
  exception when others then v_failed := v_failed || '"work_order_acceptance"'::jsonb; end;

  begin
    select coalesce(jsonb_agg(jsonb_build_object('key', 'leave:' || r.id, 'kind', 'leave',
      'createdAt', r.start_date, 'row', to_jsonb(r))), '[]') into v_part
    from public.leave_requests_visible() r where r.can_decide;
    v_entries := v_entries || v_part;
  exception when others then v_failed := v_failed || '"leave"'::jsonb; end;

  begin
    select coalesce(jsonb_agg(jsonb_build_object('key', 'medical_release:' || r.id,
      'kind', 'medical_release', 'createdAt', r.release_date, 'row', to_jsonb(r))), '[]') into v_part
    from public.medical_releases_visible() r where r.status = 'Pending' and r.can_decide;
    v_entries := v_entries || v_part;
  exception when others then v_failed := v_failed || '"medical_release"'::jsonb; end;

  begin
    select coalesce(jsonb_agg(jsonb_build_object('key', 'timesheets:' || t.id,
      'kind', 'timesheets', 'createdAt', t.week_start_date, 'row', jsonb_build_object(
      'id', t.id, 'week_start_date', t.week_start_date, 'owner', jsonb_build_object('full_name', o.full_name)))
      order by t.week_start_date desc, t.id), '[]') into v_part
    from public.timesheets t join public.profiles o on o.id = t.user_id
    where t.org_id = v_org and t.status = 'Submitted' and t.user_id <> v_uid
      and (o.manager_id = v_uid or v_role = 'Admin' or (v_role = 'Executive' and o.manager_id is null));
    v_entries := v_entries || v_part;
  exception when others then v_failed := v_failed || '"timesheets"'::jsonb; end;

  if v_role in ('Admin', 'Executive', 'Project Manager', 'Finance') then
    begin
      if public.actor_may_see_prices_now() then
        select array_agg(p.id) into v_ids from public.procurements p
        where p.org_id = v_org and p.status = 'Requested' and p.requested_by_id is distinct from v_uid;
      else
        select array_agg(p.id) into v_ids from public.procurements_masked p
        where p.org_id = v_org and p.status = 'Requested' and p.requested_by_id is distinct from v_uid;
      end if;
      -- Route hints degrade to unrouted rows on their own failure, as attachApprovalRoutes does.
      begin
        v_routes := '[]'::jsonb;
        if cardinality(v_ids) > 0 then
          select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v_routes
          from public.get_procurement_approval_routes(v_ids) r;
        end if;
      exception when others then v_routes := '[]'::jsonb; end;
      with wanted as materialized (
        select p.id, p.title, p.total_value, p.currency, p.created_at, p.requested_by_id
        from public.procurements_masked p
        -- Both candidate sources retain the view's caller visibility and these predicates.
        where p.org_id = v_org and p.status = 'Requested' and p.requested_by_id is distinct from v_uid
          and p.id = any(v_ids)
      ), routes as materialized (
        select r.* from jsonb_to_recordset(v_routes) as r(procurement_id uuid, route text, approvers jsonb)
      )
      select coalesce(jsonb_agg(jsonb_build_object('key', 'procurement:' || w.id,
        'kind', 'procurement', 'createdAt', w.created_at, 'row', to_jsonb(w) ||
        jsonb_build_object('requested_by', jsonb_build_object('full_name', p.full_name))) order by w.id), '[]') into v_part
      from wanted w left join routes r on r.procurement_id = w.id
      left join public.profiles p on p.id = w.requested_by_id
      where r.route is null or r.route = 'flat'
        or (r.route = 'admin' and (v_role = 'Admin' or exists (
          select 1 from jsonb_array_elements(r.approvers) a where a->>'id' = v_uid::text)))
        or (r.route in ('project', 'org') and exists (
          select 1 from jsonb_array_elements(r.approvers) a where a->>'id' = v_uid::text));
      v_entries := v_entries || v_part;
    exception when others then v_failed := v_failed || '"procurement"'::jsonb; end;

    begin
      select array_agg(w.id) into v_ids from (
        select e.id from public.expense_claims e where e.org_id = v_org and e.status = 'Submitted'
        order by e.created_at desc, e.id desc limit 200
      ) w;
      -- The expense hook likewise treats an unavailable route hint as a null route.
      begin
        v_routes := '[]'::jsonb;
        if cardinality(v_ids) > 0 then
          select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v_routes
          from public.get_expense_claim_approval_routes(v_ids) r;
        end if;
      exception when others then v_routes := '[]'::jsonb; end;
      -- Cap the same claimant-agnostic list BEFORE applying the self exclusion.
      with wanted as materialized (
        select e.* from public.expense_claims e where e.org_id = v_org and e.status = 'Submitted'
        order by e.created_at desc, e.id desc limit 200
      ), routes as materialized (
        select r.* from jsonb_to_recordset(v_routes) as r(claim_id uuid, route text, approvers jsonb)
      )
      select coalesce(jsonb_agg(jsonb_build_object('key', 'expense:' || w.id, 'kind', 'expense',
        'createdAt', w.created_at, 'row', jsonb_build_object('claim', jsonb_build_object(
        'id', w.id, 'title', w.title, 'amount', w.amount, 'currency', w.currency,
        'claimant', jsonb_build_object('full_name', p.full_name), 'float', jsonb_build_object('currency', f.currency))))
        order by w.created_at desc, w.id desc), '[]') into v_part
      from wanted w left join routes r on r.claim_id = w.id
      left join public.profiles p on p.id = w.claimant_id
      left join public.imprest_floats f on f.id = w.imprest_float_id
      where w.claimant_id <> v_uid and (r.route is null or r.route = 'flat'
        or (r.route = 'admin' and v_role = 'Admin')
        or (r.route <> 'admin' and exists (
          select 1 from jsonb_array_elements(r.approvers) a where a->>'id' = v_uid::text)));
      v_entries := v_entries || v_part;
    exception when others then v_failed := v_failed || '"expense"'::jsonb; end;

    begin
      with plans as (
        select p.id, p.float_id, p.month, p.submitted_at, p.author_id, f.custodian_id
        from public.imprest_plans p join public.imprest_floats f on f.id = p.float_id
        where p.org_id = v_org and p.status = 'Submitted' order by p.submitted_at limit 200
      ), reps as (
        select r.id, r.float_id, r.number, r.requested_at, r.status, r.requested_by, r.approved_by, f.custodian_id
        from public.imprest_replenishments r join public.imprest_floats f on f.id = r.float_id
        where r.org_id = v_org and r.status in ('Requested', 'Approved') order by r.requested_at limit 200
      ), eligible as (
        select 'imprest:plan:' || p.id as key, p.submitted_at as created_at,
          jsonb_build_object('id', p.id, 'float_id', p.float_id, 'month', p.month) as row
        from plans p where p.author_id <> v_uid and p.custodian_id is distinct from v_uid
        union all
        select 'imprest:rep:' || r.id, r.requested_at,
          jsonb_build_object('id', r.id, 'float_id', r.float_id, 'number', r.number)
        from reps r where v_role in ('Admin', 'Finance') and r.requested_by <> v_uid
          and r.custodian_id is distinct from v_uid
          and (r.status = 'Requested' or r.approved_by is distinct from v_uid)
      )
      select coalesce(jsonb_agg(jsonb_build_object('key', key, 'kind', 'imprest',
        'createdAt', created_at, 'row', row)), '[]') into v_part from eligible;
      v_entries := v_entries || v_part;
    exception when others then v_failed := v_failed || '"imprest"'::jsonb; end;
  end if;

  if v_role in ('Admin', 'Finance') then
    begin
      select external_tier into v_tier from public.external_domain_ownership where domain = 'revenue' limit 1;
      with authors as materialized (
        select a.sales_invoice_id, bool_or(a.user_id = v_uid) as self_authored
        from public.sales_invoice_authors a group by a.sales_invoice_id
      )
      select coalesce(jsonb_agg(jsonb_build_object('key', 'invoice:' || s.id, 'kind', 'invoice',
        'createdAt', s.created_at, 'row', jsonb_build_object('id', s.id, 'pmo_number', s.pmo_number,
        'customer_name', c.name, 'amount', s.amount, 'tax_amount', s.tax_amount,
        'tax_treatment', s.tax_treatment, 'currency', s.currency)) order by s.invoice_date desc, s.id), '[]') into v_part
      from public.sales_invoices s left join authors a on a.sales_invoice_id = s.id
      left join public.companies c on c.id = s.customer_id
      where s.org_id = v_org and s.status = 'Draft' and s.paired_erp_invoice_id is null
        and ((v_tier is null and s.pmo_native is true) or (v_tier = 'odoo' and s.pmo_native is not true))
        and (s.author_user_id is not null or a.sales_invoice_id is not null)
        and s.author_user_id is distinct from v_uid and not coalesce(a.self_authored, false);
      v_entries := v_entries || v_part;
    exception when others then v_failed := v_failed || '"invoice"'::jsonb; end;
  end if;

  select coalesce(jsonb_object_agg(kind, n), '{}') into v_counts from (
    select e->>'kind' as kind, count(*) as n from jsonb_array_elements(v_entries) e group by e->>'kind'
  ) c;
  v_sources := jsonb_build_object('approvals', v_entries);
  -- The Engineer's separate decision card needs only this population; its personal sections keep their own bounded reads.
  if p_waits_only then
    return jsonb_build_object('sources', v_sources, 'failed', v_failed, 'counts', v_counts);
  end if;
  v_day := public.org_today(v_org);
  v_sources := v_sources || jsonb_build_object('organizationDay', v_day);
  begin
    select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v_part from public.my_manpower_to_fill() r;
    v_sources := v_sources || jsonb_build_object('manpower', v_part);
  exception when others then v_failed := v_failed || '"manpower"'::jsonb; end;
  if v_home_role <> 'Engineer' then
  begin
    select coalesce(jsonb_agg(jsonb_build_object('stageId', r.stage_id, 'claimId', r.claim_id,
      'projectId', r.project_id, 'projectName', r.project_name, 'stepName', r.step_name,
      'dueOn', r.due_on, 'daysOver', r.days_over)), '[]') into v_part
    from (select * from public.my_waiting_billing_steps() limit 200) r;
    v_sources := v_sources || jsonb_build_object('billingSteps', v_part);
  exception when others then v_failed := v_failed || '"billingSteps"'::jsonb; end;
  else
    v_sources := v_sources || jsonb_build_object('billingSteps', '[]'::jsonb);
  end if;
  begin
    select coalesce(jsonb_agg(jsonb_build_object('stepId', r.step_id, 'workOrderId', r.work_order_id,
      'projectId', r.project_id, 'projectName', r.project_name, 'workOrderLabel', r.work_order_label,
      'stepName', r.step_name, 'startedOn', r.started_on, 'targetDays', r.target_days)), '[]') into v_part
    from public.my_waiting_work_order_steps() r;
    v_sources := v_sources || jsonb_build_object('woSteps', v_part);
  exception when others then v_failed := v_failed || '"woSteps"'::jsonb; end;
  begin
    select coalesce(jsonb_agg(jsonb_build_object('itemId', r.item_id, 'workOrderId', r.work_order_id,
      'projectId', r.project_id, 'projectName', r.project_name, 'workOrderLabel', r.work_order_label,
      'itemName', r.item_name, 'dueOn', r.due_on)), '[]') into v_part
    from public.my_waiting_closeout_items() r;
    v_sources := v_sources || jsonb_build_object('closeout', v_part);
  exception when others then v_failed := v_failed || '"closeout"'::jsonb; end;
  begin
    select coalesce(jsonb_agg(jsonb_build_object('workOrderId', r.work_order_id, 'projectId', r.project_id,
      'workOrderLabel', r.wo_label, 'itemCount', r.item_count)), '[]') into v_part
    from public.my_open_ahead_alerts() r;
    v_sources := v_sources || jsonb_build_object('materialAlerts', v_part);
  exception when others then v_failed := v_failed || '"materialAlerts"'::jsonb; end;

  if v_home_role in ('Admin', 'Executive', 'Finance') then
    -- The company home reads the executive dashboard itself; the at-risk facts use that read.
    begin
      -- Aggregate every visible open invoice. Only the optional row payload is bounded.
      with base as materialized (
        select s.id, s.status, s.currency, s.invoice_date, s.erp_due_date, s.received_date,
          s.erp_outstanding_amount as outstanding, c.erp_payment_terms_days as terms,
          coalesce(greatest(cr.held, 0), 0) as held,
          row_number() over (order by s.id) as rn
        from public.sales_invoices s
        left join public.companies c on c.id = s.customer_id
        left join public.sales_invoices pmo on pmo.paired_erp_invoice_id = s.id and pmo.org_id = s.org_id
        left join public.claim_retention cr on cr.claim_id = coalesce(pmo.id, s.id) and cr.org_id = s.org_id
        where s.org_id = v_org and s.status in ('Submitted', 'Unpaid') and s.paired_erp_invoice_id is null
      ), amounts as (
        select *, case when outstanding is null or outstanding::text in ('NaN', 'Infinity', '-Infinity') then null
          else floor(outstanding * 100 + 0.5) end as cents,
          case when held::text in ('NaN', 'Infinity', '-Infinity') then 0 else floor(held * 100 + 0.5) end as held_cents,
          case when received_date is not null then received_date + coalesce(terms, 30)
            when erp_due_date is not null then erp_due_date
            when invoice_date is not null then invoice_date + coalesce(terms, 30) end as due_date
        from base
      ), facts as materialized (
        select *, case when cents is null then null else greatest(0, least(held_cents, cents)) end as held_capped,
          -- 3115: a credit note or a settled balance (zero or below) is never overdue.
          case when due_date < v_day and (cents is null or cents > 0) and not (held_cents > 0 and cents is not null and cents - greatest(0, least(held_cents, cents)) = 0)
            then v_day - due_date end as days
        from amounts
      ), currencies as (
        select currency, sum(outstanding) filter (where cents is not null) as owed,
          count(*) filter (where cents is not null) as known,
          sum((cents - held_capped) / 100) filter (where days is not null and cents is not null) as overdue,
          count(*) filter (where days is not null and cents is not null) as overdue_known,
          sum(case when days is null then outstanding else held_capped / 100 end)
            filter (where cents is not null and (days is null or held_capped > 0)) as not_due,
          count(*) filter (where cents is not null and (days is null or held_capped > 0)) as not_due_known
        from facts group by currency
      )
      select jsonb_build_object(
        'rows', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'status', status, 'currency', currency,
          'invoice_date', invoice_date, 'erp_due_date', erp_due_date, 'received_date', received_date,
          'erp_outstanding_amount', outstanding, 'erp_payment_terms_days', terms, 'retention_held', held) order by id)
          from facts where rn <= 2000), '[]'::jsonb),
        'overdue', jsonb_build_object('count', count(*) filter (where days is not null),
          'unknownBalances', count(*) filter (where days is not null and cents is null), 'oldestDays', max(days),
          'knownTotals', coalesce((select jsonb_agg(jsonb_build_object('currency', currency, 'amount', overdue) order by currency)
            from currencies where overdue_known > 0), '[]'::jsonb)),
        'owed', jsonb_build_object('unknown', count(*) filter (where cents is null),
          'totals', coalesce((select jsonb_agg(jsonb_build_object('currency', currency, 'amount', owed) order by currency)
            from currencies where known > 0), '[]'::jsonb)),
        'receivables', jsonb_build_object('count', count(*) filter (where cents is null or cents > 0), 'overdueCount', count(*) filter (where days is not null),
          'unknownBalances', count(*) filter (where cents is null), 'oldestDays', max(days),
          'overdue', coalesce((select jsonb_agg(jsonb_build_object('currency', currency, 'amount', overdue) order by currency)
            from currencies where overdue_known > 0), '[]'::jsonb),
          'notDue', coalesce((select jsonb_agg(jsonb_build_object('currency', currency, 'amount', not_due) order by currency)
            from currencies where not_due_known > 0), '[]'::jsonb))) into v_part from facts;
      v_sources := v_sources || jsonb_build_object('salesInvoices', v_part);
    exception when others then v_failed := v_failed || '"salesInvoices"'::jsonb; end;
    begin
      select coalesce(jsonb_agg(jsonb_build_object('currency', r.currency, 'invoiceCount', r.invoice_count,
        'unknownCount', r.unknown_count, 'knownCount', r.known_count, 'knownTotal', r.known_total,
        'notDueCount', r.not_due_count, 'notDueTotal', r.not_due_total, 'overdueKnownCount', r.overdue_known_count,
        'overdueTotal', r.overdue_total, 'overdueCount', r.overdue_count, 'oldestDays', r.oldest_days)), '[]') into v_part
      from public.get_supplier_payables_totals(v_day) r;
      v_sources := v_sources || jsonb_build_object('supplierTotals', v_part);
    exception when others then v_failed := v_failed || '"supplierTotals"'::jsonb; end;
    begin
      v_part := public.get_unbilled_work_orders(8)::jsonb;
      v_sources := v_sources || jsonb_build_object('workOrders', jsonb_build_object(
        'totals', v_part->'totals', 'incompleteCount', v_part->'incomplete_count'));
    exception when others then v_failed := v_failed || '"workOrders"'::jsonb; end;
    begin
      v_sources := v_sources || jsonb_build_object('budgetReview', public.get_finance_budget_review());
    exception when others then v_failed := v_failed || '"budgetReview"'::jsonb; end;
  end if;

  if v_home_role = 'Project Manager' then
    begin
      -- The 2799 project rows and figures, with one grouped actuals read instead of
      -- invoking project_mapped_actuals once for every owned project.
      with owned as materialized (
        select p.*, o.default_currency
        from public.projects p join public.organizations o on o.id = p.org_id
        where p.org_id = v_org and p.project_manager_id = v_uid
      ), flag as materialized (
        select public.org_reads_erp_ledger() as erp,
          coalesce(public.holds_spend_approval_authority(v_role), false) as holds
      ), active_versions as materialized (
        select v.* from public.budget_versions v join owned p on p.id = v.project_id
        where v.status = 'Active'
      ), latest_budget as (
        select distinct on (v.project_id) v.project_id, v.currency
        from active_versions v order by v.project_id, v.version desc, v.created_at desc, v.id desc
      ), budget_lines as materialized (
        select v.project_id, li.category, li.budgeted_amount
        from active_versions v join public.budget_line_items li on li.budget_version_id = v.id
      ), budgets as (
        select project_id, sum(budgeted_amount) as amount from budget_lines group by project_id
      ), pma as materialized (
        select a.* from (select null::text as fiscal_year where (select erp from flag)) gated
        cross join lateral public.project_mapped_actuals_all(gated.fiscal_year) a
        join owned p on p.id = a.project_id
      ), actuals as (
        select project_id, count(*) as n, bool_and(mapped and actuals_to_date is not null) as all_ok,
          sum(actuals_to_date) as spent,
          count(*) filter (where mapped and actuals_to_date is not null)::int as coverage_count,
          count(*) filter (where mapped)::int as coverage_total
        from pma group by project_id
      ), category_coverage as (
        select r.project_id, count(r.category) as n, count(ok.category) as n_ok
        from (select distinct project_id, category from budget_lines) r
        left join pma ok on ok.project_id = r.project_id and ok.category = r.category
          and ok.mapped and ok.actuals_to_date is not null
        group by r.project_id
      ), pmo_spent as materialized (
        select s.project_id, s.spent, s.spent_complete
        from public.project_pmo_positions(coalesce((select array_agg(id) from owned), '{}')) s
        where not (select erp from flag)
      ), owned_invoices as materialized (
        select si.* from public.sales_invoices si join owned p on p.id = si.project_id
        where si.org_id = v_org and si.status in ('Submitted','Unpaid','Paid')
          and coalesce(si.erp_docstatus, 1) <> 2 and si.erp_cancelled_at is null
      ), billed_work as (
        select si.project_id, si.currency, sum(w.net + w.recovery) as revenue,
          bool_or(w.net is null or w.recovery is null
            or w.net::text in ('NaN','Infinity','-Infinity')
            or w.recovery::text in ('NaN','Infinity','-Infinity')) as incomplete
        from public.sales_invoice_work_billed w
        join owned_invoices si on si.id = w.id and si.org_id = w.org_id
        where si.org_id = v_org and si.status in ('Submitted','Unpaid','Paid')
          and coalesce(si.erp_docstatus, 1) <> 2 and si.erp_cancelled_at is null and not w.is_down_payment
        group by si.project_id, si.currency
      ), billed as (
        select p.id, max(bw.revenue) filter (where bw.currency = p.currency) as revenue,
          coalesce(bool_or(bw.incomplete) filter (where bw.currency = p.currency), false)
            or coalesce(bool_or(bw.currency <> p.currency), false) as incomplete
        from owned p left join billed_work bw on bw.project_id = p.id group by p.id, p.currency
      ), rows as (
        select p.id, p.name, p.short_name, coalesce(nullif(btrim(c.short_name), ''), c.name) as client_name,
          p.contract_value, p.currency, p.status, b.amount as budget, lb.currency as budget_currency,
          case when f.erp then p.default_currency else p.currency end as actual_currency,
          case when not f.erp then ps.spent_complete
            when lb.project_id is null then coalesce(a.n > 0 and a.all_ok, false) and f.holds
            else coalesce(cc.n > 0 and cc.n = cc.n_ok, false) end as actual_complete,
          case when f.erp then case when p.default_currency = p.currency then a.spent end
            else ps.spent end as spent,
          f.erp as ledger_owned,
          case when f.erp then coalesce(a.coverage_count, 0) else 1 end as actual_coverage_count,
          case when f.erp then coalesce(a.coverage_total, 0) else 1 end as actual_coverage_total,
          bw.revenue as billed_revenue, bw.incomplete as billed_incomplete
        from owned p cross join flag f left join public.companies c on c.id = p.client_id
        left join latest_budget lb on lb.project_id = p.id
        left join budgets b on b.project_id = p.id
        left join actuals a on a.project_id = p.id
        left join category_coverage cc on cc.project_id = p.id
        left join pmo_spent ps on ps.project_id = p.id
        left join billed bw on bw.id = p.id
      )
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'short_name', p.short_name, 'client_name', p.client_name,
        'contract_value', p.contract_value, 'currency', p.currency, 'status', p.status,
        'budget', p.budget, 'budget_currency', p.budget_currency, 'spent', p.spent,
        'actual_currency', p.actual_currency, 'actual_complete', p.actual_complete,
        'actual_coverage_count', p.actual_coverage_count, 'actual_coverage_total', p.actual_coverage_total,
        'realized_margin', case when p.spent is null or not p.actual_complete or p.actual_currency <> p.currency or p.billed_incomplete
          then null else coalesce(p.billed_revenue, 0) - p.spent end,
        'realized_margin_pct', case when p.spent is null or not p.actual_complete or p.actual_currency <> p.currency
          or p.billed_incomplete or coalesce(p.billed_revenue, 0) <= 0 then null
          else (p.billed_revenue - p.spent) / p.billed_revenue end,
        'contract_remaining', case when p.spent is null or not p.actual_complete or p.actual_currency <> p.currency
          then null else p.contract_value - p.spent end
      ) order by p.name), '[]') into v_part from rows p;
      v_sources := v_sources || jsonb_build_object('pmProjects', v_part);
      select array_agg((p->>'id')::uuid) into v_projects from jsonb_array_elements(v_part) p;
    exception when others then v_failed := v_failed || '"pmProjects"'::jsonb; end;
    if v_projects is not null then
      begin
        select coalesce(jsonb_object_agg(r.project_id, jsonb_build_object(
          'projectId', r.project_id, 'ledgerBasis', r.ledger_basis, 'currency', r.currency,
          'budgetCurrency', r.budget_currency, 'activeBudgetAmount', r.active_budget_amount,
          'spent', r.spent, 'openCommitment', r.open_commitment, 'consumption', r.consumption,
          'complete', r.complete, 'usedRatio', r.used_ratio, 'usedPercent', r.used_percent,
          'consumptionVariance', r.consumption_variance, 'riskEligible', r.risk_eligible, 'atRisk', r.at_risk)), '{}') into v_part
        from public.project_budget_positions(v_projects) r;
        v_sources := v_sources || jsonb_build_object('pmBudgetPositions', v_part);
      exception when others then v_failed := v_failed || '"pmBudgetPositions"'::jsonb; end;
      begin
        select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'project_id', t.project_id,
          'status', t.status, 'end_date', t.end_date) order by t.id), '[]') into v_part
        from public.tasks t where t.org_id = v_org and t.project_id = any(v_projects)
          and t.tombstoned_at is null and t.archived_at is null;
        v_sources := v_sources || jsonb_build_object('projectTasks', v_part);
      exception when others then v_failed := v_failed || '"projectTasks"'::jsonb; end;
    else
      v_sources := v_sources || jsonb_build_object('pmBudgetPositions', '{}'::jsonb, 'projectTasks', '[]'::jsonb);
    end if;
  end if;
  if v_home_role = 'Engineer' then
    begin
      with sheets as materialized (
        select * from public.timesheets t where t.org_id = v_org and t.user_id = v_uid
      ), entries as (
        select e.timesheet_id, jsonb_agg(to_jsonb(e) || jsonb_build_object('project',
          jsonb_build_object('name', p.name, 'short_name', p.short_name, 'code', p.code))) as rows
        from public.timesheet_entries e join sheets s on s.id = e.timesheet_id
        left join public.projects p on p.id = e.project_id group by e.timesheet_id
      )
      select coalesce(jsonb_agg(to_jsonb(s) || jsonb_build_object('entries', coalesce(e.rows, '[]'::jsonb),
        'rejecter', case when r.id is null then null else jsonb_build_object('full_name', r.full_name) end)
        order by s.week_start_date desc, s.id), '[]') into v_part
      from sheets s left join entries e on e.timesheet_id = s.id left join public.profiles r on r.id = s.rejected_by;
      v_sources := v_sources || jsonb_build_object('ownTimesheets', v_part);
    exception when others then v_failed := v_failed || '"ownTimesheets"'::jsonb; end;
    begin
      select coalesce(jsonb_agg(to_jsonb(t) || jsonb_build_object('project_name', p.name,
        'project_short_name', p.short_name, 'work_order', case when w.id is null then null else
        jsonb_build_object('wo_number', w.wo_number, 'title', w.title) end) order by t.created_at, t.id), '[]') into v_part
      from public.tasks t left join public.projects p on p.id = t.project_id
      left join public.work_orders w on w.id = t.work_order_id
      where t.org_id = v_org and t.assignee_id = v_uid and t.tombstoned_at is null;
      v_sources := v_sources || jsonb_build_object('myTasks', v_part);
    exception when others then v_failed := v_failed || '"myTasks"'::jsonb; end;
    begin
      select jsonb_build_object('rows', coalesce(jsonb_agg(to_jsonb(e)), '[]')) into v_part from (
        select e.id, e.claimant_id, e.status from public.expense_claims e
        where e.org_id = v_org and e.status = 'Rejected' order by e.created_at desc, e.id desc limit 200
      ) e;
      v_sources := v_sources || jsonb_build_object('expenseClaims', v_part);
    exception when others then v_failed := v_failed || '"expenseClaims"'::jsonb; end;
  end if;
  return jsonb_build_object('sources', v_sources, 'failed', v_failed, 'counts', v_counts);
end $function$;

CREATE OR REPLACE FUNCTION public.get_executive_dashboard()
 RETURNS json
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
begin
  return (
  with flag as materialized (                         -- 0656: the org's ledger basis is read once, not once per project and column
    select public.org_reads_erp_ledger() as erp,
           coalesce(public.holds_spend_approval_authority(public.auth_role()), false) as holds
  ),
  pma as materialized (                               -- 0376: one org-wide actuals read; 0656: only when the ledger is the basis
    select * from public.project_mapped_actuals_all(null) where (select erp from flag)
  ),
  pma_p as (
    select project_id, count(*) as n, bool_and(mapped and actuals_to_date is not null) as all_ok,
      sum(actuals_to_date) as actual_sum,
      (count(*) filter (where mapped and actuals_to_date is not null))::int as cov_count,
      (count(*) filter (where mapped))::int as cov_total
    from pma group by project_id
  ),
  pmo as materialized (                               -- 0770: the PMO spent/committed positions for every project in one pass, not one call per project
    select * from public.project_pmo_positions(coalesce((select array_agg(x.id) from public.projects x where x.archived_at is null), '{}')) where not (select erp from flag)
  ),
  av as (                                             -- latest Active budget version per project (its currency)
    select distinct on (v.project_id) v.project_id, v.currency as budget_currency
    from public.budget_versions v where v.status = 'Active'
    order by v.project_id, v.version desc, v.created_at desc, v.id desc
  ),
  ab as (
    select v.project_id, sum(li.budgeted_amount) as active_budget
    from public.budget_versions v join public.budget_line_items li on li.budget_version_id = v.id
    where v.status = 'Active' group by v.project_id
  ),
  cat_cov as (                                        -- Active-budget categories vs. mapped, read ledger categories
    select r.project_id, count(r.category) as n, count(ok.category) as n_ok
    from (select distinct v.project_id, li.category
            from public.budget_versions v join public.budget_line_items li on li.budget_version_id = v.id
           where v.status = 'Active') r
    left join (select project_id, category from pma where mapped and actuals_to_date is not null) ok
      on ok.project_id = r.project_id and ok.category = r.category
    group by r.project_id
  ),
  active as (
    select * from public.projects where status = 'Ongoing Project' and archived_at is null
  ),
  billed_work as materialized (
    select si.project_id,si.currency,sum(w.net+w.recovery) as revenue,
      count(*) filter(where w.net is null or w.recovery is null
        or w.net::text in ('NaN','Infinity','-Infinity')
        or w.recovery::text in ('NaN','Infinity','-Infinity'))::int as missing_work
    from public.sales_invoice_work_billed w
    join public.sales_invoices si on si.id=w.id and si.org_id=w.org_id
    where si.org_id=(select public.auth_org_id()) and si.status in ('Submitted','Unpaid','Paid')
      and coalesce(si.erp_docstatus,1)<>2 and si.erp_cancelled_at is null and not w.is_down_payment
    group by si.project_id,si.currency
  ),
  project_money_raw as (
    select p.id, p.org_id, p.name, p.status, p.currency, p.contract_value,
      case when p.tax_treatment = 'inclusive' then p.contract_value - coalesce(p.tax_amount, 0) else p.contract_value end as contract_net,
      ab.active_budget, av.budget_currency, (av.project_id is not null) as has_active,
      case when f.erp then o.default_currency else p.currency end as actual_currency,
      case when not f.erp then pmo.spent_complete
        -- 0381 (#1374): no Active budget → the project header's rule: every cost category mapped and read.
        when av.project_id is null then (coalesce(pp.n, 0) > 0 and pp.all_ok) and f.holds
        else coalesce(cc.n > 0 and cc.n = cc.n_ok, false) end as actual_complete,
      case when f.erp then (case when o.default_currency = p.currency then pp.actual_sum else null end)
           else pmo.spent end as actual,
      case when f.erp then null else pmo.committed end as committed,
      case when f.erp then true else coalesce(pmo.committed_complete, false) end as committed_complete,
      case when f.erp then coalesce(pp.cov_count, 0) else 1 end as actual_coverage_count,
      case when f.erp then coalesce(pp.cov_total, 0) else 1 end as actual_coverage_total,
      f.erp as ledger_owned
    from public.projects p
    cross join flag f
    left join public.organizations o on o.id = p.org_id
    left join av on av.project_id = p.id
    left join ab on ab.project_id = p.id
    left join pma_p pp on pp.project_id = p.id
    left join cat_cov cc on cc.project_id = p.id
    left join pmo on pmo.project_id = p.id
    where p.archived_at is null
  ),
  project_money as (
    select r.*,
      case when b.project_id is null or coalesce(b.missing_work,0)>0 or r.actual is null or not r.actual_complete or r.actual_currency <> r.currency then null
        else coalesce(b.revenue,0)-r.actual
      end as realized_margin,
      case when b.project_id is null or coalesce(b.missing_work,0)>0 or r.actual is null or not r.actual_complete or r.actual_currency <> r.currency then null
        else coalesce(b.revenue,0)
      end as known_billed_revenue
    from project_money_raw r left join billed_work b on b.project_id=r.id and b.currency=r.currency   -- one row per project and currency
  ),
  on_hand as (
    select p.* from project_money p where p.status::text=any(public.on_hand_project_statuses())
  ),
  on_hand_currency as (
    select currency, sum(contract_net) as contract_value,
      sum(actual) filter(where actual_currency=currency and actual_complete) as actual_known,
      sum(contract_net - actual) filter(where actual_currency=currency and actual_complete) as contract_remaining,
      sum(actual_coverage_count) as actual_coverage_count,
      sum(actual_coverage_total) as actual_coverage_total,
      count(*) filter (where actual is not null and actual_complete and actual_currency=currency) as actual_project_count,
      count(*) as actual_project_total,
      sum(realized_margin) as realized_margin_known,
      sum(known_billed_revenue) as known_billed_revenue,
      count(*) filter (where actual is null or not actual_complete or actual_currency<>currency or realized_margin is null) as unknown_projects
    from on_hand group by currency
  ),
  pipeline as (
    select p.*, coalesce((select c.win_probability from public.pipeline_stage_config c where c.status=p.status),0) as win_prob,
      ab.active_budget
    from public.projects p left join ab on ab.project_id = p.id
    where p.status::text=any(public.pipeline_project_statuses()) and p.archived_at is null
  ),
  pipeline_currency as (
    select currency, sum(contract_value) as total_value,
      sum(contract_value*go_probability*get_probability) as weighted_value,
      sum(case when active_budget > 0 then contract_value-active_budget else null end) as forecast_margin,
      count(*) filter(where active_budget is null or active_budget<=0) as no_active_budget
    from pipeline group by currency
  ),
  active_currency as (select currency,sum(contract_value) as contract_value from active group by currency),
  delivery_risk_basis as (
    select p.* from project_money_raw p
    where p.status::text = any(public.active_delivery_project_statuses())
  ),
  delivery_risk_summary as (
    select count(*)::int as active_delivery_projects,
      count(*) filter (where actual is not null and actual_complete and actual_currency=currency)::int as active_delivery_actual_project_count,
      count(*)::int as active_delivery_actual_project_total,
      coalesce(sum(actual_coverage_count),0)::int as active_delivery_actual_coverage_count,
      coalesce(sum(actual_coverage_total),0)::int as active_delivery_actual_coverage_total,
      count(*) filter (where active_budget is null or active_budget <= 0
        or not actual_complete or actual is null
        or not committed_complete
        or actual_currency is distinct from budget_currency
        or actual_currency is distinct from currency)::int as risk_unchecked_projects
    from delivery_risk_basis
  ),
  attention as (
    select count(*)::int as n from project_money_raw r
    where r.status::text=any(public.active_delivery_project_statuses())
      and r.has_active and r.budget_currency = r.currency and r.actual_complete and r.committed_complete
      -- 0700: budget consumption. A PMO-basis figure is spent + open commitment (one order total, never twice);
      -- a ledger org keeps its ledger Actual. A NULL either side leaves the ratio NULL, i.e. not at risk.
      and (case when r.ledger_owned then r.actual else r.actual + r.committed end)
        / nullif(r.active_budget,0) >= 0.9
  ),
  -- 0732 (#1418): the attention ranking. "Today" is the org-local day (0441's inline rule), so an item is overdue
  -- on the same calendar day every screen calls it overdue.
  org_day as materialized (
    select public.org_today(public.auth_org_id()) as today
  ),
  -- Overdue tasks: the whats_overdue rule (agent-chat/overdue.ts) — open status, end_date before today, live row,
  -- and a leaf (#2807): a parent's own status and due date feed no figure.
  overdue_task_counts as (
    select t.project_id, count(*)::int as n
    from public.tasks t cross join org_day d
    where t.status in ('To Do','In Progress','Blocked')
      and t.end_date is not null and t.end_date < d.today
      and t.tombstoned_at is null and t.archived_at is null
      and not exists (select 1 from public.tasks c where c.parent_task_id = t.id and c.archived_at is null and c.tombstoned_at is null)
    group by t.project_id
  ),
  -- Milestone progress as get_project_milestones derives it (#2807: leaves only; archived tasks excluded).
  milestone_progress as (
    select m.id, m.project_id, m.target_date,
      coalesce(m.input_pct,
               count(t.id) filter (where t.status = 'Done') * 100.0 / nullif(count(t.id), 0),
               0) as effective_pct,
      count(t.id)::int as task_count
    from public.project_milestones m
    left join lateral (
      select t.id, t.status from public.tasks t
      where t.milestone_id = m.id and t.archived_at is null
        and not exists (select 1 from public.tasks c where c.parent_task_id = t.id and c.archived_at is null and c.tombstoned_at is null)
      union
      select t.id, t.status from public.task_groups g
      join public.tasks t on t.task_group_id = g.id
      where g.milestone_id = m.id and g.archived_at is null and t.archived_at is null
        and not exists (select 1 from public.tasks c where c.parent_task_id = t.id and c.archived_at is null and c.tombstoned_at is null)
    ) t on true
    where m.target_date is not null
    group by m.id
  ),
  -- Overdue milestone: the project-detail rule — target date past, effective % under 100, and the phase started.
  overdue_milestone_counts as (
    select mp.project_id, count(*)::int as n
    from milestone_progress mp cross join org_day d
    where mp.target_date < d.today
      and mp.effective_pct < 100
      and (mp.effective_pct > 0 or mp.task_count > 0)
    group by mp.project_id
  ),
  -- Overdue client invoices: the AR due-date rule (revenueDisplay.deriveArDueDate) over the open, unpaired rows.
  invoice_due as (
    select si.project_id,
      case when si.received_date is not null then si.received_date + coalesce(c.erp_payment_terms_days, 30)
           when si.erp_due_date is not null then si.erp_due_date
           else si.invoice_date + coalesce(c.erp_payment_terms_days, 30) end as due_date
    from public.sales_invoices si
    left join public.companies c on c.id = si.customer_id and c.org_id = si.org_id
    where si.status in ('Submitted','Unpaid') and si.paired_erp_invoice_id is null
      -- 3115: a credit note or a settled balance (zero or below) is never overdue; an unknown balance still counts.
      and (si.erp_outstanding_amount is null or round(si.erp_outstanding_amount, 2) > 0)
      -- 3115: a balance that is only retention still held is not due (#2625), the same rule as my_home_needs. The ERP invoice reads the retention of its paired PMO claim.
      and not exists (select 1 from public.claim_retention cr
        where cr.org_id = si.org_id and cr.held > 0 and round(cr.held, 2) >= round(si.erp_outstanding_amount, 2)
          and cr.claim_id = coalesce((select pmo.id from public.sales_invoices pmo where pmo.paired_erp_invoice_id = si.id and pmo.org_id = si.org_id limit 1), si.id))
  ),
  overdue_invoice_counts as (
    select i.project_id, count(*)::int as n
    from invoice_due i cross join org_day d
    where i.project_id is not null and i.due_date is not null and i.due_date < d.today
    group by i.project_id
  ),
  -- Waiting approvals: the project-scoped pending queues (a Requested procurement, a Submitted expense claim).
  approval_queue as (
    select q.project_id, sum(q.n)::int as n from (
      select pr.project_id, count(*) as n from public.procurements pr
       where pr.status = 'Requested' and pr.project_id is not null
       group by pr.project_id
      union all
      select ec.project_id, count(*) as n from public.expense_claims ec
       where ec.status = 'Submitted' and ec.project_id is not null
       group by ec.project_id
    ) q group by q.project_id
  ),
  -- The active population the screen lists (the active delivery set — the FE's ACTIVE_PROJECT_STATUSES, so Close
  -- Out is NOT in it), with each signal and the budget-consumption ratio on the same guards as the at-risk rule
  -- (null when it cannot be compared).
  attention_basis as (
    select p.id,
      coalesce(ot.n, 0) as overdue_tasks,
      coalesce(om.n, 0) as overdue_milestones,
      coalesce(oi.n, 0) as overdue_invoices,
      coalesce(aq.n, 0) as waiting_approvals,
      case when p.has_active and p.active_budget > 0
             and p.budget_currency = p.currency
             and p.actual_currency = p.currency
             and p.actual_complete and p.committed_complete
           then (case when p.ledger_owned then p.actual else p.actual + p.committed end) / p.active_budget
      end as budget_used_ratio
    from project_money p
    left join overdue_task_counts ot on ot.project_id = p.id
    left join overdue_milestone_counts om on om.project_id = p.id
    left join overdue_invoice_counts oi on oi.project_id = p.id
    left join approval_queue aq on aq.project_id = p.id
    where p.status::text = any(public.active_delivery_project_statuses())
  ),
  attention_scored as (
    select b.*, (b.overdue_tasks + b.overdue_milestones + b.overdue_invoices) as overdue_items
    from attention_basis b
  ),
  attention_ranked as (
    select s.*,
      (case when s.overdue_items > 0 then 1 else 0 end)
      + (case when s.budget_used_ratio > 1 then 1 else 0 end)
      + (case when s.waiting_approvals > 0 then 1 else 0 end) as attention_signals
    from attention_scored s
  )
  select json_build_object(
    'active_projects',(select count(*) from active),
    'total_contract_value',case when (select count(*) from active_currency)<=1
      then (select sum(contract_value) from active_currency) else null end,
    'total_contract_value_by_currency',coalesce((select json_object_agg(currency,contract_value) from active_currency),'{}'::json),
    'on_hand_value',case when (select count(*) from on_hand_currency)<=1
      then (select sum(contract_value) from on_hand_currency) else null end,
    'on_hand_value_by_currency',coalesce((select json_agg(to_jsonb(c) order by currency) from on_hand_currency c),'[]'::json),
    'on_hand_contract_remaining',case when (select count(*) from on_hand_currency)<=1
      then (select sum(contract_remaining) from on_hand_currency) else null end,
    'on_hand_margin',case when (select count(*) from on_hand_currency)=0 then 0
      when (select count(*) from on_hand_currency)=1
      then (select case when contract_value<>0 then contract_remaining/contract_value else null end from on_hand_currency)
      else null end,
    'on_hand_realized_margin',case when (select count(*) from on_hand_currency)<=1 then (select sum(realized_margin_known) from on_hand_currency) else null end,
    'on_hand_realized_margin_by_currency',coalesce((select json_agg(json_build_object('currency',currency,'known_amount',realized_margin_known,'known_billed_revenue',known_billed_revenue,'unknown_projects',unknown_projects) order by currency) from on_hand_currency),'[]'::json),
    'on_hand_actual_known',case when (select count(*) from on_hand_currency)<=1 then (select actual_known from on_hand_currency) else null end,
    'on_hand_actual_project_count',coalesce((select sum(actual_project_count) from on_hand_currency),0),
    'on_hand_actual_project_total',coalesce((select sum(actual_project_total) from on_hand_currency),0),
    'on_hand_actual_coverage_count',coalesce((select sum(actual_coverage_count) from on_hand_currency),0),
    'on_hand_actual_coverage_total',coalesce((select sum(actual_coverage_total) from on_hand_currency),0),
    'pipeline_total_value',case when (select count(*) from pipeline_currency)<=1 then (select sum(total_value) from pipeline_currency) else null end,
    'pipeline_total_value_by_currency',coalesce((select json_agg(to_jsonb(c) order by currency) from pipeline_currency c),'[]'::json),
    'pipeline_weighted_value',case when (select count(*) from pipeline_currency)=0 then 0 when (select count(*) from pipeline_currency)=1 then (select sum(weighted_value) from pipeline_currency) else null end,
    'pipeline_projected_margin',case when (select count(*) from pipeline_currency)=0 then 0 when (select count(*) from pipeline_currency)=1 and (select no_active_budget from pipeline_currency)=0 then (select sum(forecast_margin)/nullif(sum(total_value),0) from pipeline_currency) else null end,
    'projects_at_risk',(select n from attention),
    'active_delivery_projects',(select active_delivery_projects from delivery_risk_summary),
    'active_delivery_actual_project_count',(select active_delivery_actual_project_count from delivery_risk_summary),
    'active_delivery_actual_project_total',(select active_delivery_actual_project_total from delivery_risk_summary),
    'active_delivery_actual_coverage_count',(select active_delivery_actual_coverage_count from delivery_risk_summary),
    'active_delivery_actual_coverage_total',(select active_delivery_actual_coverage_total from delivery_risk_summary),
    'risk_unchecked_projects',(select risk_unchecked_projects from delivery_risk_summary),
    'projects_by_status',coalesce((select json_agg(json_build_object('status',status,'count',c) order by status)
      from (select status,count(*) c from public.projects where archived_at is null group by status) s),'[]'::json),
    'procurements_by_status',coalesce((select json_agg(json_build_object('status',status,'count',c) order by status)
      from (select status,count(*) c from public.procurements group by status) s),'[]'::json),
    'top_projects',coalesce((select json_agg(t order by t.contract_value desc) from (
      select p.id,p.name,coalesce(nullif(btrim(c.short_name),''),c.name) as client_name,
        p.contract_value,p.currency,p.active_budget as budget,p.budget_currency,p.actual as spent,
        p.committed,p.committed_complete,
        p.actual_currency,p.actual_complete,p.actual_coverage_count,p.actual_coverage_total,p.realized_margin,p.status
      from project_money p left join public.companies c on c.id=(select pr.client_id from public.projects pr where pr.id=p.id)
      where p.status::text = any(public.on_hand_project_statuses()) or p.status::text = 'Internal Project'
      order by p.contract_value desc limit 5
    ) t),'[]'::json),
    -- 0732 (#1418): the same project fields as top_projects, in attention order, over the whole active population.
    'attention_projects',coalesce((select json_agg(t) from (
      select p.id,p.name,coalesce(nullif(btrim(c.short_name),''),c.name) as client_name,
        p.contract_value,p.currency,p.active_budget as budget,p.budget_currency,p.actual as spent,
        p.committed,p.committed_complete,
        p.actual_currency,p.actual_complete,p.actual_coverage_count,p.actual_coverage_total,p.realized_margin,p.status,
        r.overdue_items,r.overdue_tasks,r.overdue_milestones,r.overdue_invoices,r.waiting_approvals,
        coalesce(r.budget_used_ratio > 1, false) as over_budget,r.budget_used_ratio,r.attention_signals
      from attention_ranked r
      join project_money p on p.id = r.id
      left join public.projects pr on pr.id = r.id
      left join public.companies c on c.id = pr.client_id and c.org_id = pr.org_id
      order by r.attention_signals desc, r.overdue_items desc, r.waiting_approvals desc,
        r.budget_used_ratio desc nulls last, p.contract_value desc nulls last, r.id
      limit 5
    ) t),'[]'::json)
  ));
end $function$;
