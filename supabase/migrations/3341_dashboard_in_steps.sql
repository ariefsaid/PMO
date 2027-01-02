-- The executive dashboard works in steps, and not in one statement of 300 lines (#3757).
-- The one statement read the projects eight times and the tasks six times, each time with the read rules of the table.
-- Planning it took 16 MB, and the ledger figures of all projects were then read while that plan was held. The highest memory of one connection was 31.8 MB.
-- Now the ledger figures, the money of each project, the overdue work, the overdue invoices and the answer are statements of their own: 18.9 MB.
-- The rows go from one step to the next as lists, one for each column. The project list is read once, and the other figures use that list.
-- The win probability of a stage was read and never used, so that read is gone.
-- The answer (also as text), the order of the rows and the rights do not change: 3341_dashboard_in_steps.test.sql.
-- Rollback: rollback/3341_dashboard_in_steps_down.sql.
-- drops: get_executive_dashboard() | "select public.org_reads_erp_ledger() as erp," | The same rule in a statement of its own, or on the list of projects that an earlier step read.
-- drops: get_executive_dashboard() | "coalesce(public.holds_spend_approval_authority(public.auth_role()), false) as holds" | The same rule in a statement of its own, or on the list of projects that an earlier step read.
-- drops: get_executive_dashboard() | "pma as materialized (" | The same rule in a statement of its own, or on the list of projects that an earlier step read.
-- drops: get_executive_dashboard() | "select * from public.project_mapped_actuals_all(null) where (select erp from flag)" | The step runs only when the ledger is the basis.
-- drops: get_executive_dashboard() | "select * from public.project_pmo_positions(coalesce((select array_agg(x.id) from public.projects x where x.archived_at is null), '{}')) where not (select erp from flag)" | The step tests the ledger switch in a variable.
-- drops: get_executive_dashboard() | "select o.project_id, sum(o.amount) as amount from public.claims_on_open_orders(coalesce((select array_agg(x.id) from public.projects x where x.archived_at is null), '{}')) o where not (select erp from flag) group by o.project_id" | The step tests the ledger switch in a variable.
-- drops: get_executive_dashboard() | "select * from public.projects where status = 'Ongoing Project' and archived_at is null" | The same rule in a statement of its own, or on the list of projects that an earlier step read.
-- drops: get_executive_dashboard() | "select p.id, p.org_id, p.name, p.status, p.currency, p.contract_value," | The same rule in a statement of its own, or on the list of projects that an earlier step read.
-- drops: get_executive_dashboard() | "else coalesce(cc.n > 0 and cc.n = cc.n_ok, false) end as actual_complete," | The step before gives the projects whose budget categories are all read.
-- drops: get_executive_dashboard() | "left join cat_cov cc on cc.project_id = p.id" | The step before gives the projects whose budget categories are all read.
-- drops: get_executive_dashboard() | "select p.*, coalesce((select c.win_probability from public.pipeline_stage_config c where c.status=p.status),0) as win_prob," | This value was read and never used.
-- drops: get_executive_dashboard() | "ab.active_budget" | The same rule in a statement of its own, or on the list of projects that an earlier step read.
-- drops: get_executive_dashboard() | "from public.projects p left join ab on ab.project_id = p.id" | The same rule in a statement of its own, or on the list of projects that an earlier step read.
-- drops: get_executive_dashboard() | "where p.status::text=any(public.pipeline_project_statuses()) and p.archived_at is null" | The same rule in a statement of its own, or on the list of projects that an earlier step read.
-- drops: get_executive_dashboard() | "select p.* from project_money_raw p" | The same rule in a statement of its own, or on the list of projects that an earlier step read.
-- drops: get_executive_dashboard() | "select count(*)::int as n from project_money_raw r" | The same rule in a statement of its own, or on the list of projects that an earlier step read.
-- drops: get_executive_dashboard() | "left join overdue_task_counts ot on ot.project_id = p.id" | The same rule in a statement of its own, or on the list of projects that an earlier step read.
-- drops: get_executive_dashboard() | "left join overdue_milestone_counts om on om.project_id = p.id" | The same rule in a statement of its own, or on the list of projects that an earlier step read.
-- drops: get_executive_dashboard() | "left join overdue_invoice_counts oi on oi.project_id = p.id" | The same rule in a statement of its own, or on the list of projects that an earlier step read.
-- drops: get_executive_dashboard() | "left join approval_queue aq on aq.project_id = p.id" | The same rule in a statement of its own, or on the list of projects that an earlier step read.
-- drops: get_executive_dashboard() | ")," | The same rule in a statement of its own, or on the list of projects that an earlier step read.
-- drops: get_executive_dashboard() | "from (select status,count(*) c from public.projects where archived_at is null group by status) s),'[]'::json)," | The same rule in a statement of its own, or on the list of projects that an earlier step read.
-- drops: get_executive_dashboard() | "'procurements_by_status',coalesce((select json_agg(json_build_object('status',status,'count',c) order by status)" | The same rule in a statement of its own, or on the list of projects that an earlier step read.
-- drops: get_executive_dashboard() | "from (select status,count(*) c from public.procurements group by status) s),'[]'::json)," | The same rule in a statement of its own, or on the list of projects that an earlier step read.
-- drops: get_executive_dashboard() | "from project_money p left join public.companies c on c.id=(select pr.client_id from public.projects pr where pr.id=p.id)" | The same rule in a statement of its own, or on the list of projects that an earlier step read.
-- drops: get_executive_dashboard() | "left join public.projects pr on pr.id = r.id" | The same rule in a statement of its own, or on the list of projects that an earlier step read.
-- drops: get_executive_dashboard() | "left join public.companies c on c.id = pr.client_id and c.org_id = pr.org_id" | The same rule in a statement of its own, or on the list of projects that an earlier step read.
create or replace function public.get_executive_dashboard()
 RETURNS json
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare
  v_erp boolean; v_holds boolean;
  -- the ledger figures of each project, one list for each column
  l_project uuid[]; l_n bigint[]; l_all_ok boolean[]; l_sum numeric[]; l_read int[]; l_mapped int[]; l_budget_read uuid[];
  -- the money rows of each project that is not archived, in the same form
  m_id uuid[]; m_org_id uuid[]; m_client_id uuid[]; m_name text[]; m_status public.project_status[]; m_currency text[]; m_contract_value numeric[];
  m_go_probability numeric[]; m_get_probability numeric[]; m_contract_net numeric[]; m_active_budget numeric[]; m_budget_currency text[]; m_has_active
  boolean[]; m_actual_currency text[]; m_actual_complete boolean[]; m_actual numeric[]; m_committed numeric[]; m_on_open_orders numeric[];
  m_committed_complete boolean[]; m_actual_coverage_count int[]; m_actual_coverage_total int[]; m_ledger_owned boolean[]; m_realized_margin numeric[];
  m_known_billed_revenue numeric[];
  v_procurements_by_status json;
  s_task_project uuid[]; s_tasks int[]; s_milestone_project uuid[]; s_milestones int[]; s_invoice_project uuid[]; s_invoices int[]; s_queue_project uuid[]; s_queue int[];
begin
  -- 3341: one statement for each step. One large statement was planned with every table of every step, and held all of it to the end.
  -- 0656: the org's ledger basis is read once, not once per project and column.
  select public.org_reads_erp_ledger(), coalesce(public.holds_spend_approval_authority(public.auth_role()), false)
    into v_erp, v_holds;

  if v_erp then                                       -- 0376: one org-wide actuals read; 0656: only when the ledger is the basis
  with pma as materialized (
    select * from public.project_mapped_actuals_all(null)
  ),
  pma_p as (
    select project_id, count(*) as n, bool_and(mapped and actuals_to_date is not null) as all_ok,
      sum(actuals_to_date) as actual_sum,
      (count(*) filter (where mapped and actuals_to_date is not null))::int as cov_count,
      (count(*) filter (where mapped))::int as cov_total
    from pma group by project_id
  ),
  cat_cov as (                                        -- Active-budget categories vs. mapped, read ledger categories
    select r.project_id, count(r.category) as n, count(ok.category) as n_ok
    from (select distinct v.project_id, li.category
            from public.budget_versions v join public.budget_line_items li on li.budget_version_id = v.id
           where v.status = 'Active') r
    left join (select project_id, category from pma where mapped and actuals_to_date is not null) ok
      on ok.project_id = r.project_id and ok.category = r.category
    group by r.project_id
  )
    select array_agg(p.project_id), array_agg(p.n), array_agg(p.all_ok), array_agg(p.actual_sum), array_agg(p.cov_count), array_agg(p.cov_total),
      (select array_agg(c.project_id) from cat_cov c where c.n > 0 and c.n = c.n_ok)
      into l_project, l_n, l_all_ok, l_sum, l_read, l_mapped, l_budget_read from pma_p p;
  end if;

  with flag as materialized (
    select v_erp as erp, v_holds as holds
  ),
  pma_p as materialized (
    select * from unnest(l_project, l_n, l_all_ok, l_sum, l_read, l_mapped) l(project_id, n, all_ok, actual_sum, cov_count, cov_total)
  ),
  pmo as materialized (                               -- 0770: the PMO spent/committed positions for every project in one pass, not one call per project
    select * from public.project_pmo_positions(coalesce((select array_agg(x.id) from public.projects x where x.archived_at is null), '{}')) where not v_erp
  ),
  on_orders as materialized (                         -- 3306: the paid claims in the spending whose purchase is an open order
    select o.project_id, sum(o.amount) as amount from public.claims_on_open_orders(coalesce((select array_agg(x.id) from public.projects x where x.archived_at is null), '{}')) o where not v_erp group by o.project_id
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
    select p.id, p.org_id, p.client_id, p.name, p.status, p.currency, p.contract_value, p.go_probability, p.get_probability,
      case when p.tax_treatment = 'inclusive' then p.contract_value - coalesce(p.tax_amount, 0) else p.contract_value end as contract_net,
      ab.active_budget, av.budget_currency, (av.project_id is not null) as has_active,
      case when f.erp then o.default_currency else p.currency end as actual_currency,
      case when not f.erp then pmo.spent_complete
        -- 0381 (#1374): no Active budget → the project header's rule: every cost category mapped and read.
        when av.project_id is null then (coalesce(pp.n, 0) > 0 and pp.all_ok) and f.holds
        else coalesce(p.id = any(l_budget_read), false) end as actual_complete,
      case when f.erp then (case when o.default_currency = p.currency then pp.actual_sum else null end)
           else pmo.spent end as actual,
      case when f.erp then null else pmo.committed end as committed,
      coalesce(oo.amount, 0) as on_open_orders,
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
    left join pmo on pmo.project_id = p.id
    left join on_orders oo on oo.project_id = p.id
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
  )
  select
    array_agg(m.id), array_agg(m.org_id), array_agg(m.client_id), array_agg(m.name), array_agg(m.status), array_agg(m.currency),
    array_agg(m.contract_value), array_agg(m.go_probability), array_agg(m.get_probability), array_agg(m.contract_net), array_agg(m.active_budget),
    array_agg(m.budget_currency), array_agg(m.has_active), array_agg(m.actual_currency), array_agg(m.actual_complete), array_agg(m.actual),
    array_agg(m.committed), array_agg(m.on_open_orders), array_agg(m.committed_complete), array_agg(m.actual_coverage_count),
    array_agg(m.actual_coverage_total), array_agg(m.ledger_owned), array_agg(m.realized_margin), array_agg(m.known_billed_revenue)
    into
    m_id, m_org_id, m_client_id, m_name, m_status, m_currency, m_contract_value, m_go_probability, m_get_probability, m_contract_net, m_active_budget,
    m_budget_currency, m_has_active, m_actual_currency, m_actual_complete, m_actual, m_committed, m_on_open_orders, m_committed_complete,
    m_actual_coverage_count, m_actual_coverage_total, m_ledger_owned, m_realized_margin, m_known_billed_revenue
    from project_money m;

  with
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
  )
  select (select array_agg(c.project_id) from overdue_task_counts c), (select array_agg(c.n) from overdue_task_counts c),
         (select array_agg(c.project_id) from overdue_milestone_counts c), (select array_agg(c.n) from overdue_milestone_counts c)
    into s_task_project, s_tasks, s_milestone_project, s_milestones;

  with
  org_day as materialized (
    select public.org_today(public.auth_org_id()) as today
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
  )
  select (select array_agg(c.project_id) from overdue_invoice_counts c), (select array_agg(c.n) from overdue_invoice_counts c),
         (select array_agg(c.project_id) from approval_queue c), (select array_agg(c.n) from approval_queue c)
    into s_invoice_project, s_invoices, s_queue_project, s_queue;

  select json_agg(json_build_object('status',status,'count',c) order by status) into v_procurements_by_status
      from (select status,count(*) c from public.procurements group by status) s;

  return (
  with project_money as materialized (
    select * from unnest(
      m_id, m_org_id, m_client_id, m_name, m_status, m_currency, m_contract_value, m_go_probability, m_get_probability, m_contract_net,
      m_active_budget, m_budget_currency, m_has_active, m_actual_currency, m_actual_complete, m_actual, m_committed, m_on_open_orders,
      m_committed_complete, m_actual_coverage_count, m_actual_coverage_total, m_ledger_owned, m_realized_margin, m_known_billed_revenue)
      m(id, org_id, client_id, name, status, currency, contract_value, go_probability, get_probability, contract_net, active_budget, budget_currency,
        has_active, actual_currency, actual_complete, actual, committed, on_open_orders, committed_complete, actual_coverage_count,
        actual_coverage_total, ledger_owned, realized_margin, known_billed_revenue)
  ),
  active as (
    select * from project_money where status = 'Ongoing Project'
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
    select p.*
    from project_money p
    where p.status::text=any(public.pipeline_project_statuses())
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
    select p.* from project_money p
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
    select count(*)::int as n from project_money r
    where r.status::text=any(public.active_delivery_project_statuses())
      and r.has_active and r.budget_currency = r.currency and r.actual_complete and r.committed_complete
      -- 0700: budget consumption. A PMO-basis figure is spent + open commitment (one order total, never twice);
      -- a ledger org keeps its ledger Actual. A NULL either side leaves the ratio NULL, i.e. not at risk.
      and (case when r.ledger_owned then r.actual else r.actual + r.committed - r.on_open_orders end)   -- mut:link_used_risk
        / nullif(r.active_budget,0) >= 0.9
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
           then (case when p.ledger_owned then p.actual else p.actual + p.committed - p.on_open_orders end) / p.active_budget   -- mut:link_used_ratio
      end as budget_used_ratio
    from project_money p
    left join unnest(s_task_project, s_tasks) ot(project_id, n) on ot.project_id = p.id
    left join unnest(s_milestone_project, s_milestones) om(project_id, n) on om.project_id = p.id
    left join unnest(s_invoice_project, s_invoices) oi(project_id, n) on oi.project_id = p.id
    left join unnest(s_queue_project, s_queue) aq(project_id, n) on aq.project_id = p.id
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
      from (select status,count(*) c from project_money group by status) s),'[]'::json),
    'procurements_by_status',coalesce(v_procurements_by_status,'[]'::json),
    'top_projects',coalesce((select json_agg(t order by t.contract_value desc) from (
      select p.id,p.name,coalesce(nullif(btrim(c.short_name),''),c.name) as client_name,
        p.contract_value,p.currency,p.active_budget as budget,p.budget_currency,p.actual as spent,
        p.committed,p.committed_complete,
        p.actual_currency,p.actual_complete,p.actual_coverage_count,p.actual_coverage_total,p.realized_margin,p.status
      from project_money p left join public.companies c on c.id=p.client_id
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
      left join public.companies c on c.id = p.client_id and c.org_id = p.org_id
      order by r.attention_signals desc, r.overdue_items desc, r.waiting_approvals desc,
        r.budget_used_ratio desc nulls last, p.contract_value desc nulls last, r.id
      limit 5
    ) t),'[]'::json)
  ));
end $function$;
