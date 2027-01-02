-- 3222_kr3_no_change.test.sql: no figure of project cost moves for an organisation whose ledger comes from an accounting system
-- (K1 ERPNext, K2 Odoo), nor for one that leaves labour out of project cost (K3).
-- The saved figures were taken before labour could be part of project cost. A red row here means that a project cost figure changed
-- for somebody who must see no change. Correct the change. Write the figures again (scripts/kr3-snapshot.sh) only when the
-- owner wants the new figure.
begin;
create extension if not exists pgtap;
select plan(6);

\ir fixtures/kr3_seed.inc
\ir fixtures/kr3_snapshot.inc
\ir fixtures/kr3_expected.inc

-- Both ways: a figure that changed, one that is gone and one that is new.
create temp table kr3_diff as
  select 'saved' as side, * from (select org, reader, as_role, item, value from kr3_expected except all select org, reader, as_role, item, value from kr3_actual) s
  union all
  select 'now', * from (select org, reader, as_role, item, value from kr3_actual except all select org, reader, as_role, item, value from kr3_expected) n;
select is((select count(distinct (org, reader, as_role, item)) from kr3_diff), 0::bigint, 'every project cost figure is the saved one');
select diag(format('%s %s as %s, %s: saved %s, now %s', org, reader, as_role, item,
                   coalesce(max(value) filter (where side = 'saved'), '(none)'), coalesce(max(value) filter (where side = 'now'), '(none)')))
  from kr3_diff group by org, reader, as_role, item order by org, reader, item, as_role limit 10;

select is((select count(*) from (select 1 from kr3_actual group by org, reader, as_role, item having count(*) > 1) d), 0::bigint, 'every figure has its own name');

-- The comparison covers every reader. project_pmo_positions answers only for an organisation without a ledger.
select is((select string_agg(o || ' ' || r, ', ' order by o, r)
             from unnest(array['K1', 'K2', 'K3']) o, unnest(array['project_finance_actuals', 'project_pmo_spent_position', 'project_pmo_paid_by_category', 'project_pmo_positions',
               'get_project_finances', 'get_budget_comparison', 'project_budget_positions', 'project_budget_positions_with_actuals', 'get_projects_money_collection', 'project_list_health',
               'project_list_money_availability', 'get_project_overview_read', 'get_executive_dashboard', 'get_pm_dashboard_projects', 'spend_route_project_figures_core',
               'spend_approval_project_figures', 'spend_approval_line_figures', 'project_plan_actual_sources', 'management_pack_earned_billed', 'work_order_cost_amounts',
               'work_order_cost_amounts_unrounded', 'work_order_cost_left_out', 'get_work_order_performance', 'work_order_dashboard_costs', 'work_order_cost_category_rollup',
               'get_finance_budget_review', 'get_budget_projection']) r
            where not exists (select 1 from kr3_actual a where a.org = o and a.reader = r)),
  'K1 project_pmo_positions, K2 project_pmo_positions', 'each reader gave figures for each organisation');

-- K1 and K2 read the ledger, K3 reads the documents.
select is((select string_agg(distinct org || ' ' || value, ', ' order by org || ' ' || value) from kr3_actual where reader = 'project_budget_positions' and item like '%/ledger_basis'),
  'K1 erp, K2 erp, K3 pmo', 'K1 and K2 are on the ledger and K3 is not');
create temp view kr3_ledger as
  select v.org, p.item, s.net::text as value
    from (values ('K1', 1), ('K2', 2)) v(org, k)
    join erp_actuals_snapshot s on s.org_id = pg_temp.kid(v.k, 'a')
    join budget_category_account_map m on m.org_id = s.org_id and m.erp_account = s.account
   cross join lateral (select ltrim(right(s.project_id::text, 12), '0') || '/' || m.category || '/tagged_to_date' as item) p;
select is((select count(*) from kr3_ledger l join kr3_actual a on a.org = l.org and a.reader = 'project_finance_actuals' and a.item = l.item and a.value = l.value), 12::bigint,
  'the cost of K1 and K2 is the amount in the ledger, for each of its six lines');
select is((select count(*) from kr3_ledger l join kr3_actual a on a.org = 'K3' and a.reader = 'project_finance_actuals' and a.item = replace(l.item, 'tagged_to_date', 'actuals_to_date') and a.value = l.value), 0::bigint,
  'and no amount of K3 is one of them');

select * from finish();
rollback;
