-- 3063_project_spend_one_total_per_project.sql: the spend and commitment of many projects, added up in one pass.
-- project_pmo_positions (latest body: 3054) is behind the dashboards, the budget positions and the project list figures.
--   * It joined per-purchase totals to per-project totals. The planner cannot size those lists, expected one row and repeated
--     whole totals for each project: over 3 s with 1,400 projects and 3,000 purchases. Now every source is one stream of rows:
--     grouped once per purchase, then once per project. The work grows with the rows, whatever the planner expects.
--   * It asked for issued materials for every project. Now it asks only for projects named by a posted issue, return or count, or
--     by its work order. The four roles that reach this read see every such document of their organisation.
--     stock_issue_cost_lines still decides every line, amount and refusal.
-- Same rows, amounts and access as before. Rollback: rollback/3063_project_spend_one_total_per_project_down.sql.
-- drops: project_budget_positions(uuid[]) | "select p.id as project_id," | the joins of per-project lists became one stream of rows, grouped once; same fields and rules
-- drops: project_budget_positions(uuid[]) | "ab.budget_currency," | the joins of per-project lists became one stream of rows, grouped once; same fields and rules
-- drops: project_budget_positions(uuid[]) | "ab.active_budget_amount," | the joins of per-project lists became one stream of rows, grouped once; same fields and rules
-- drops: project_budget_positions(uuid[]) | "case when p.uses_erp then ea.actual else pp.spent end as spent," | the joins of per-project lists became one stream of rows, grouped once; same fields and rules
-- drops: project_budget_positions(uuid[]) | "when pp.committed_complete then pp.committed" | the joins of per-project lists became one stream of rows, grouped once; same fields and rules
-- drops: project_budget_positions(uuid[]) | "case when p.uses_erp then ea.actual" | the joins of per-project lists became one stream of rows, grouped once; same fields and rules
-- drops: project_budget_positions(uuid[]) | "when pp.spent_complete and pp.spent is not null" | the joins of per-project lists became one stream of rows, grouped once; same fields and rules
-- drops: project_budget_positions(uuid[]) | "and pp.committed_complete and pp.committed is not null" | the joins of per-project lists became one stream of rows, grouped once; same fields and rules
-- drops: project_budget_positions(uuid[]) | "then pp.spent + pp.committed" | the joins of per-project lists became one stream of rows, grouped once; same fields and rules
-- drops: project_budget_positions(uuid[]) | "and ab.budget_currency is not null and ab.budget_currency = p.project_currency) as currencies_match" | the joins of per-project lists became one stream of rows, grouped once; same fields and rules
-- drops: project_budget_positions(uuid[]) | "left join active_budgets ab on ab.project_id = p.id" | the joins of per-project lists became one stream of rows, grouped once; same fields and rules
-- drops: project_budget_positions(uuid[]) | "left join pmo_positions pp on pp.project_id = p.id and not p.uses_erp" | the joins of per-project lists became one stream of rows, grouped once; same fields and rules
-- drops: project_budget_positions(uuid[]) | "left join erp_actuals ea on ea.project_id = p.id and p.uses_erp" | the joins of per-project lists became one stream of rows, grouped once; same fields and rules
-- drops: project_pmo_positions(uuid[]) | "), proj as (" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | ")," | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "pay as (" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "select pay.procurement_id," | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "count(*) filter (where pay.amount is null or pay.amount::text in ('NaN','Infinity','-Infinity')" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "or pay.currency is distinct from pr.currency) as bad," | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "coalesce(sum(pay.amount), 0) as amount" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "from public.procurements pr join public.payments pay on pay.procurement_id = pr.id and pay.org_id = pr.org_id" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "join proj on proj.id = pr.project_id and pr.org_id = proj.org_id" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "group by pay.procurement_id" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "), inv as (" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "select i.procurement_id," | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "count(*) filter (where i.currency is distinct from pr.currency" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "or i.amount::text in ('NaN','Infinity','-Infinity')) as bad," | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "sum(case when i.tax_treatment = 'inclusive' then i.amount - coalesce(i.tax_amount, 0) else i.amount end) as pre_tax," | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "sum(i.amount + case when i.tax_treatment = 'exclusive' then coalesce(i.tax_amount, 0) else 0 end" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "- coalesce(i.withheld_amount, 0)) as payable" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "from public.procurements pr join public.procurement_invoices i on i.procurement_id = pr.id and i.org_id = pr.org_id" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "join proj on proj.id = pr.project_id and pr.org_id = proj.org_id" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "group by i.procurement_id" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "), paid_pre_tax as (" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "select pr.id, pr.project_id, pr.currency," | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "case when pa.bad > 0 then null::numeric" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "when pa.amount = 0 then 0::numeric" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "when iv.bad > 0 then null::numeric" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "when iv.payable > 0 then round(pa.amount * iv.pre_tax / iv.payable, 2)" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "else pa.amount end as paid" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "from public.procurements pr join pay pa on pa.procurement_id = pr.id" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "left join inv iv on iv.procurement_id = pr.id" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "where pr.origin is distinct from 'erp_link'" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "and pr.id not in (select s.purchase_id from public.purchases_costed_as_stock(array(select pay.procurement_id from pay)) s)" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "union all select s.record_id,proj.id,s.currency,s.amount from proj cross join lateral public.stock_issue_cost_lines(proj.id) s" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "), paid_by_project as (" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "select proj.id as project_id," | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "bool_or(case when pp.currency = proj.currency then pp.paid end is null) as any_null," | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "coalesce(sum(case when pp.currency = proj.currency then pp.paid end), 0) as total" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "from proj join paid_pre_tax pp on pp.project_id = proj.id" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "group by proj.id" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "), charge_by_project as (" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "select c.project_id, bool_or(c.amount is null) as any_null, sum(c.amount) as total" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "from public.equipment_charge_org_actuals(null) c" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "where c.project_id in (select id from proj)" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "group by c.project_id" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "), spent as (" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "select proj.id as project_id," | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "case when coalesce(pb.any_null, false)" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "or (cb.project_id is not null and (not proj.charge_in_project_currency or cb.any_null)) then null::numeric" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "else coalesce(pb.total, 0) + coalesce(cb.total, 0) end as amount" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "left join paid_by_project pb on pb.project_id = proj.id" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "left join charge_by_project cb on cb.project_id = proj.id" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | ")," | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "cprocs as (" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "select pr.id, pr.project_id, pr.org_id, pr.currency, pr.status, pr.origin, pr.total_value" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "from public.procurements pr join proj on proj.id = pr.project_id and pr.org_id = proj.org_id" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "where pr.status::text = any (public.committed_procurement_statuses())" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "), cpaid as (" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "select pay.procurement_id," | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "count(*) filter (where pay.amount is null or pay.amount::text in ('NaN','Infinity','-Infinity')" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "or pay.currency is distinct from p.currency) as bad," | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "coalesce(sum(pay.amount), 0) as amount" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "from cprocs p join public.payments pay on pay.procurement_id = p.id and pay.org_id = p.org_id" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "where p.origin is distinct from 'erp_link'" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "and pay.status = 'Paid' and coalesce(pay.erp_docstatus, 1) <> 2 and pay.erp_cancelled_at is null" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "group by pay.procurement_id" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "), cinv as (" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "select i.procurement_id," | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "count(*) filter (where i.currency is distinct from p.currency" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "or i.amount::text in ('NaN','Infinity','-Infinity')) as bad," | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "sum(case when i.tax_treatment = 'inclusive' then i.amount - coalesce(i.tax_amount, 0) else i.amount end) as pre_tax," | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "sum(i.amount + case when i.tax_treatment = 'exclusive' then coalesce(i.tax_amount, 0) else 0 end" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "- coalesce(i.withheld_amount, 0)) as payable" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "from cprocs p join public.procurement_invoices i on i.procurement_id = p.id and i.org_id = p.org_id" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "where p.origin is distinct from 'erp_link'" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "and i.amount is not null and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "group by i.procurement_id" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "), committed as (" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "select proj.id as project_id," | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "coalesce(sum(case" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "when p.currency is distinct from proj.currency then null" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "when p.status::text in ('Cancelled','Rejected') then 0::numeric" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "when p.origin = 'erp_link' then coalesce(p.total_value, 0)::numeric" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "else (select case when x.paid is null then coalesce(p.total_value, 0)::numeric" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "else greatest(0::numeric, coalesce(p.total_value, 0) - x.paid) end" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "from (select case when pa.bad > 0 then null::numeric" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "when coalesce(pa.amount, 0) = 0 then 0::numeric" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "when iv.bad > 0 then null::numeric" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "when iv.payable > 0 then round(pa.amount * iv.pre_tax / iv.payable, 2)" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "else pa.amount end as paid) x)" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "end), 0) as amount," | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "coalesce(bool_and(coalesce(p.currency = proj.currency, false) and p.total_value is not null" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "and p.total_value::text not in ('NaN','Infinity','-Infinity')) filter (where p.id is not null), true) as complete" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "from proj" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "left join cprocs p on p.project_id = proj.id" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "left join cpaid pa on pa.procurement_id = p.id" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "left join cinv iv on iv.procurement_id = p.id" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "group by proj.id" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "select proj.id," | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "case when g.active then s.amount end," | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "case when g.active then s.amount is not null end," | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "c.amount," | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "c.complete" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "from proj cross join g" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "join spent s on s.project_id = proj.id" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
-- drops: project_pmo_positions(uuid[]) | "join committed c on c.project_id = proj.id" | the joins of per-purchase and per-project lists became one stream of rows, grouped once; 3063 test proves the same figures
create or replace function public.project_pmo_positions(p_project_ids uuid[] default null::uuid[])
 returns table(project_id uuid, spent numeric, spent_complete boolean, committed numeric, committed_complete boolean)
 language plpgsql
 stable
 set search_path to 'public', 'pg_catalog'
as $function$
#variable_conflict use_column
begin
  return query
  with g as materialized (                         -- the guards of both per-project functions, evaluated once
    select public.auth_org_id() as org_id,
           public.is_active_member() as active
     where not public.org_reads_erp_ledger()
       and public.auth_role() in ('Admin','Executive','Project Manager','Finance')
  ), proj as materialized (
    select p.id, p.org_id, p.currency, p.currency = o.default_currency as charge_in_project_currency
      from public.projects p join g on p.org_id = g.org_id
      join public.organizations o on o.id = p.org_id
     where (p_project_ids is null or p.id = any (p_project_ids))
       and ((select public.money_read_is_internal()) or (select not public.actor_money_scoped())
            or p.id in (select public.actor_money_projects()))
  ), purchase as materialized (
    select pr.id, pr.project_id, pr.org_id, pr.currency, pr.origin, pr.status::text as status, pr.total_value,
           proj.currency as project_currency
      from proj join public.procurements pr on pr.project_id = proj.id and pr.org_id = proj.org_id
  ), purchase_money as materialized (              -- one row per purchase: itself, its live payments and its live invoices
    select m.id, m.project_id, m.currency, m.origin, m.status, m.total_value, m.project_currency,
           sum(m.payments) > 0 as has_payment,
           sum(m.pay_bad) as pay_bad, coalesce(sum(m.pay_amount), 0) as pay_amount,
           sum(m.inv_bad) as inv_bad, sum(m.pre_tax) as pre_tax, sum(m.payable) as payable
      from (
        select pr.*, 0 as payments, 0 as pay_bad, null::numeric as pay_amount, 0 as inv_bad, null::numeric as pre_tax, null::numeric as payable
          from purchase pr
        union all
        select pr.*, 1,
               case when pay.amount is null or pay.amount::text in ('NaN','Infinity','-Infinity')
                      or pay.currency is distinct from pr.currency then 1 else 0 end,
               pay.amount, 0, null::numeric, null::numeric
          from purchase pr join public.payments pay on pay.procurement_id = pr.id and pay.org_id = pr.org_id
         where pay.status = 'Paid' and coalesce(pay.erp_docstatus, 1) <> 2 and pay.erp_cancelled_at is null
        union all
        select pr.*, 0, 0, null::numeric,
               case when i.currency is distinct from pr.currency
                      or i.amount::text in ('NaN','Infinity','-Infinity') then 1 else 0 end,
               case when i.tax_treatment = 'inclusive' then i.amount - coalesce(i.tax_amount, 0) else i.amount end,
               i.amount + case when i.tax_treatment = 'exclusive' then coalesce(i.tax_amount, 0) else 0 end
                 - coalesce(i.withheld_amount, 0)
          from purchase pr join public.procurement_invoices i on i.procurement_id = pr.id and i.org_id = pr.org_id
         where i.amount is not null and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null
      ) m
     group by m.id, m.project_id, m.currency, m.origin, m.status, m.total_value, m.project_currency
  ), purchase_paid as materialized (               -- procurement_paid_pre_tax(pr) for every purchase; 0 when nothing is paid
    select m.*,
           case when m.pay_bad > 0 then null::numeric
                when m.pay_amount = 0 then 0::numeric
                when m.inv_bad > 0 then null::numeric
                when m.payable > 0 then round(m.pay_amount * m.pre_tax / m.payable, 2)
                else m.pay_amount end as paid
      from purchase_money m
  ), as_stock as materialized (
    select s.purchase_id from public.purchases_costed_as_stock(array(select x.id from purchase_paid x where x.has_payment)) s
  ), rows_by_project as (
    -- every project once, so a project with nothing still answers
    select proj.id as project_id, null::numeric as spent, false as spent_unknown, null::numeric as committed, false as committed_unknown
      from proj
    union all
    -- spent (project_pmo_spent_position): pre-tax paid purchases that carry a payment
    select pr.project_id, x.amount, x.amount is null, null::numeric, false
      from purchase_paid pr
      cross join lateral (select case when pr.currency = pr.project_currency then pr.paid end as amount) x
     where pr.has_payment and pr.origin is distinct from 'erp_link' and pr.id not in (select a.purchase_id from as_stock a)
    union all
    -- issued materials
    select proj.id, x.amount, x.amount is null, null::numeric, false
      from proj cross join lateral public.stock_issue_cost_lines(proj.id) s
      cross join lateral (select case when s.currency = proj.currency then s.amount end as amount) x
     where proj.id in (select coalesce(d.project_id, wo.project_id) from public.stock_documents d
                         left join public.work_orders wo on wo.id = d.work_order_id and wo.org_id = d.org_id
                        where d.org_id = (select g.org_id from g) and d.status = 'Posted' and d.kind in ('issue', 'return', 'count')
                          and coalesce(d.project_id, wo.project_id) is not null)
        or (select public.actor_is_light()) is not false or not (select g.active from g)   -- a refused caller is still refused
    union all
    -- the internal hire charge, priced in the organisation's currency
    select c.project_id, c.amount, not proj.charge_in_project_currency or c.amount is null, null::numeric, false
      from public.equipment_charge_org_actuals(null) c join proj on proj.id = c.project_id
    union all
    -- committed (project_pmo_commitment_position over project_committed_spend, PMO basis): the open commitment of the
    -- committed-status purchases, in the project currency
    select pr.project_id, null::numeric, false,
           case when pr.currency is distinct from pr.project_currency then null
                when pr.status in ('Cancelled','Rejected') then 0::numeric
                when pr.origin = 'erp_link' then coalesce(pr.total_value, 0)::numeric
                when pr.paid is null then coalesce(pr.total_value, 0)::numeric
                else greatest(0::numeric, coalesce(pr.total_value, 0) - pr.paid) end,
           not (coalesce(pr.currency = pr.project_currency, false) and pr.total_value is not null
                and pr.total_value::text not in ('NaN','Infinity','-Infinity'))
      from purchase_paid pr
     where pr.status = any (public.committed_procurement_statuses())
  ), totals as (
    select r.project_id,
           case when bool_or(coalesce(r.spent_unknown, false)) then null::numeric else coalesce(sum(r.spent), 0) end as spent,
           coalesce(sum(r.committed), 0) as committed,
           not bool_or(r.committed_unknown) as committed_complete
      from rows_by_project r
     group by r.project_id
  )
  select t.project_id,
         case when g.active then t.spent end,
         case when g.active then t.spent is not null end,
         t.committed,
         t.committed_complete
    from totals t cross join g
  ;
end $function$;

-- project_budget_positions (latest body: 3054): the same joins of lists the planner cannot size, now gathered by project.
CREATE OR REPLACE FUNCTION public.project_budget_positions(p_project_ids uuid[] DEFAULT NULL::uuid[])
 RETURNS TABLE(project_id uuid, ledger_basis text, currency text, budget_currency text, active_budget_amount text, spent text, open_commitment text, consumption text, complete boolean, used_ratio text, used_percent text, consumption_variance text, risk_eligible boolean, at_risk boolean)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_catalog'
AS $function$
#variable_conflict use_column
begin
  return query
  with caller as materialized (
    select public.auth_org_id() as org_id,
           public.auth_role()::text as role,
           public.is_active_member() as active_member,
           public.org_reads_erp_ledger() as uses_erp
  ), projects as materialized (
    select p.id, p.org_id, p.status::text as status, p.archived_at, p.currency as project_currency,
           o.default_currency as org_currency,
           case when c.uses_erp then coalesce(
             (select m.attrs->>'currency'
                from public.external_master_records m
               where m.org_id = p.org_id and m.external_tier = 'odoo' and m.kind = 'company'
                 and m.tombstoned_at is null and m.attrs->>'currency' ~ '^[A-Z]{3}$'
               order by m.active desc, m.external_id limit 1),
             o.default_currency)
             else p.currency end as currency,
           c.uses_erp
      from public.projects p
      join caller c on c.org_id = p.org_id
      join public.organizations o on o.id = p.org_id
     where c.active_member
       and c.role = any(array['Admin','Executive','Project Manager','Finance']::text[])
       and (p_project_ids is null or p.id = any(p_project_ids))
  ), active_versions as (
    select distinct on (v.project_id) v.id, v.project_id, v.org_id, v.currency
      from public.budget_versions v
      join projects p on p.id = v.project_id and p.org_id = v.org_id
     where v.status = 'Active'
     order by v.project_id, v.version desc, v.created_at desc, v.id desc
  ), active_budgets as (
    select v.project_id,
           v.currency as budget_currency,
           case when count(li.id) filter (
                        where li.id is not null
                          and (li.budgeted_amount is null
                               or li.budgeted_amount::text in ('NaN','Infinity','-Infinity'))
                      ) > 0 then null::numeric
                else coalesce(sum(li.budgeted_amount) filter (
                               where li.id is not null
                                 and li.budgeted_amount::text not in ('NaN','Infinity','-Infinity')
                             ), 0::numeric)
           end as active_budget_amount
      from active_versions v
      left join public.budget_line_items li
        on li.budget_version_id = v.id and li.org_id = v.org_id
     group by v.project_id, v.currency
  ), pmo_positions as materialized (
    select pp.project_id, pp.spent, pp.spent_complete, pp.committed, pp.committed_complete
      from public.project_pmo_positions(
        (select coalesce(array_agg(p.id), '{}'::uuid[]) from projects p)
      ) pp
     where exists (select 1 from projects p where not p.uses_erp)
  ), erp_enabled as materialized (
    select true as enabled from projects p where p.uses_erp limit 1
  ), erp_per_project as materialized (
    -- 2789: a short list (a project page, an approval) reads each asked project's actuals; no list or a long one reads
    -- the organisation once. Same rows either way (2789_project_budget_positions_scoped.test.sql).
    -- ponytail: cutoff 10 sits below where one organisation pass beats per-project passes; tune from measurements.
    select coalesce(cardinality(p_project_ids) <= 10, false) as yes
  ), erp_actual_rows as materialized (
    select a.project_id, a.mapped, a.actuals_to_date, a.equipment_charge_to_date
      from erp_enabled e
      cross join lateral public.project_mapped_actuals_all(null) a
      join projects p on p.id = a.project_id and p.uses_erp
     where not (select yes from erp_per_project)
    union all
    select p.id, a.mapped, a.actuals_to_date, a.equipment_charge_to_date
      from erp_enabled e
      cross join projects p
      cross join lateral public.project_mapped_actuals(p.id, null) a
     where p.uses_erp and (select yes from erp_per_project)
  ), erp_charge_rows as materialized (
    select c.project_id, c.n, c.amount
      from erp_enabled e
      cross join lateral public.equipment_charge_org_actuals(null) c
      join projects p on p.id = c.project_id and p.uses_erp
     where not (select yes from erp_per_project)
    union all
    select p.id, c.n, c.amount
      from erp_enabled e
      cross join projects p
      cross join lateral public.equipment_charge_project_actuals(p.id, null) c
     where p.uses_erp and (select yes from erp_per_project)
  ), erp_charges as (
    -- Hire charges are priced in organizations.default_currency; preserve an unknown amount rather than coalescing it.
    select c.project_id,
           sum(c.n)::bigint as charge_count,
           case when count(*) filter (where c.amount is null
                       or c.amount::text in ('NaN','Infinity','-Infinity')) > 0 then null::numeric
                else sum(c.amount) end as charge_amount
      from erp_charge_rows c
     group by c.project_id
  ), erp_ledger_readings as materialized (
    -- ERP actual snapshots contain only populated project readings. With no row for the project,
    -- the current model cannot distinguish an authoritative empty ledger from an absent reading;
    -- treat absence as unknown even when an internal charge has an as-of timestamp.
    select distinct s.project_id
      from erp_enabled e
      cross join lateral (
        select latest.snapshot_id
          from public.erp_actuals_snapshot latest
         where latest.org_id = (select org_id from caller)
         order by latest.created_at desc, latest.id desc
         limit 1
      ) generation
      join public.erp_actuals_snapshot s
        on s.org_id = (select org_id from caller) and s.snapshot_id = generation.snapshot_id
      join projects p on p.id = s.project_id and p.uses_erp
  ), erp_actuals as (
    select a.project_id,
           case when count(*) filter (where a.mapped) = 0
                  or count(*) filter (where a.mapped and (
                       a.actuals_to_date is null
                       or a.actuals_to_date::text in ('NaN','Infinity','-Infinity')
                     )) > 0
                  or bool_or(l.project_id is not null) is not true
                  -- Do not relabel an org-currency hire charge as the ERP/company currency.
                  or (coalesce(max(c.charge_count), 0) > 0
                      and (max(c.charge_amount) is null or p.org_currency is distinct from p.currency))
                then null::numeric
                -- project_mapped_actuals_all already includes mapped hire charges. Remove those from its subtotal,
                -- then add all charges once so categories without an ERP account mapping remain in project consumption.
                else sum(a.actuals_to_date) filter (where a.mapped)
                     - coalesce(sum(a.equipment_charge_to_date) filter (where a.mapped), 0::numeric)
                     + coalesce(max(c.charge_amount), 0::numeric)
           end as actual
      from erp_actual_rows a
      join projects p on p.id = a.project_id and p.uses_erp
      left join erp_ledger_readings l on l.project_id = a.project_id
      left join erp_charges c on c.project_id = a.project_id
     group by a.project_id, p.org_currency, p.currency
  ), gathered as (                                 -- one row per project from each source, then one total: no list is joined to another
    select p.id as project_id, p.uses_erp, p.currency, p.status, p.archived_at, p.project_currency,
           null::text as budget_currency, null::numeric as active_budget_amount,
           null::numeric as spent, null::numeric as committed, null::boolean as spent_complete, null::boolean as committed_complete,
           null::numeric as actual
      from projects p
    union all
    select b.project_id, null, null, null, null, null, b.budget_currency, b.active_budget_amount, null, null, null, null, null from active_budgets b
    union all
    select pp.project_id, null, null, null, null, null, null, null, pp.spent, pp.committed, pp.spent_complete, pp.committed_complete, null
      from pmo_positions pp
    union all
    select ea.project_id, null, null, null, null, null, null, null, null, null, null, null, ea.actual from erp_actuals ea
  ), project_facts as (
    select f.project_id, bool_or(f.uses_erp) as uses_erp, max(f.currency) as currency, max(f.status) as status,
           max(f.archived_at) as archived_at, max(f.project_currency) as project_currency, max(f.budget_currency) as budget_currency,
           max(f.active_budget_amount) as active_budget_amount, max(f.spent) as spent, max(f.committed) as committed,
           bool_or(f.spent_complete) as spent_complete, bool_or(f.committed_complete) as committed_complete, max(f.actual) as actual
      from gathered f
     group by f.project_id
  ), source_positions as (
    select p.project_id,
           case when p.uses_erp then 'erp' else 'pmo' end as ledger_basis,
           p.currency,
           p.budget_currency,
           p.active_budget_amount,
           case when p.uses_erp then p.actual else p.spent end as spent,
           case when p.uses_erp then null::numeric
                when p.committed_complete then p.committed
                else null::numeric end as open_commitment,
           case when p.uses_erp then p.actual
                when p.spent_complete and p.spent is not null
                     and p.committed_complete and p.committed is not null
                  then p.spent + p.committed
                else null::numeric end as consumption,
           p.status,
           p.archived_at,
           p.project_currency,
           (p.currency is not null and p.currency = p.project_currency
             and p.budget_currency is not null and p.budget_currency = p.project_currency) as currencies_match
      from project_facts p
  ), ratios as (
    select s.*,
           s.consumption is not null as complete,
           case when s.consumption is not null and s.active_budget_amount > 0 and s.currencies_match
                then s.consumption / s.active_budget_amount end as used_ratio,
           (s.archived_at is null and s.status = any(public.active_delivery_project_statuses())) as risk_eligible
      from source_positions s
  )
  select r.project_id,
         r.ledger_basis,
         r.currency,
         r.budget_currency,
         r.active_budget_amount::text,
         r.spent::text,
         r.open_commitment::text,
         r.consumption::text,
         r.complete,
         r.used_ratio::text,
         case when r.used_ratio is null then null::text else round(r.used_ratio * 100)::text end as used_percent,
         case when r.used_ratio is null then null::text else (r.consumption - r.active_budget_amount)::text end as consumption_variance,
         r.risk_eligible,
         case when not r.risk_eligible then false
              when r.used_ratio is null then null
              else r.used_ratio >= 0.9 end as at_risk
    from ratios r
  ;
end $function$;
