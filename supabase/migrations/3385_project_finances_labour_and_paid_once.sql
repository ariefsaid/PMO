-- 3385_project_finances_labour_and_paid_once.sql — the Finance report reads the labour of a project once for its spending, and the paid purchases in one pass.
-- No figure, no refusal, no mask and no right changes.
--   project_purchases_paid(uuid) ................ what was paid for each purchase of a project, before tax: the rule of procurement_paid_pre_tax, in sets.
--                                                 The spending by category and the cost lines of work orders both take it from here.
--   project_finance_actuals_with_labour(...) .... the body of project_finance_actuals (3369), with the labour row that its caller has already.
--   project_finance_actuals(uuid) ............... gives it none, so it makes its own read. Every other caller stays as it is.
--   get_project_finances(uuid) .................. reads the labour once, states it, and gives it to the spending.
--   work_order_cost_amounts_from_finances ....... asked procurement_paid_pre_tax once for each purchase.
-- Rights: the two new functions run with the rights of the caller, like the functions that they come from. A signed-in person can call
-- project_finance_actuals_with_labour with a labour figure of their own. It then changes one category of their own answer, by the figure that they wrote.
-- Nothing is stored, no other person reads it, and the refusals come first. They learn nothing that project_finance_actuals does not tell them.
-- Compared old with new as executive, finance, administrator, project manager and engineer, with labour off, counted and stale: no row, figure, text or refusal
-- differs, on 517 projects of one organisation and on 6 made-up projects of two organisations. The cost lines never stated an order between two bills or two
-- purchases. That order can differ, as it already did between two calls of the old function when the database changed its plan.
-- Measured over the API, Finance report, 517 projects, median of 5 calls after 1 warm call, old and new in turn on one machine, two rounds:
--   labour counted ... 5.44 s to 4.72 s, and 4.52 s to 4.24 s.   labour stale ... 8.00 s to 6.98 s, and 5.86 s to 4.72 s.
-- The goal of 3.5 s with labour counted is not reached. The largest remaining part is labour_cost_lines, about 1.15 s. Peak memory of one connection: 41 MB.
-- Test: supabase/tests/3385_project_finances_labour_and_paid_once.test.sql. Rollback: rollback/3385_project_finances_labour_and_paid_once_down.sql.
-- drops: get_project_finances(uuid) | "'unpriced_hours', k.unpriced_hours::text, 'unknown', k.amount is null))" | the labour row goes to the spending too, which then does not read it again
-- drops: get_project_finances(uuid) | "into v_labour from public.project_labour_cost(array[p_project_id], null, null) k;" | the labour row goes to the spending too, which then does not read it again
-- drops: get_project_finances(uuid) | "select * from public.project_finance_actuals(p_project_id)" | the labour row goes to the spending too, which then does not read it again
-- drops: project_finance_actuals(uuid) | "declare v_role public.user_role := public.auth_role();" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "p_id uuid[]; p_category public.budget_category[]; p_amount numeric[]; p_as_of timestamptz[];" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "k_category public.budget_category[]; k_amount numeric[]; k_as_of timestamptz[];" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "q_category public.budget_category[]; q_n bigint[]; q_as_of timestamptz[]; q_amount numeric[];" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "v_stocked uuid[]; v_charge_in_project_currency boolean;" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "if not public.is_active_member() then" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "raise exception 'your account is not an active member of this organisation' using errcode = '42501';" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "end if;" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "if v_role is null or (v_role not in ('Admin','Finance','Executive','Project Manager') and not (public.money_read_is_internal() and public.wo_cost_engineer_read(p_project_id))) then" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "raise exception 'not authorized' using errcode = '42501';" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "end if;" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "if not exists(select 1 from public.projects p where p.id = p_project_id and p.org_id = (select public.auth_org_id())" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "and (public.money_read_is_internal() or public.project_money_in_scope(p.id))) then" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "raise exception 'project not found' using errcode = 'P0002';" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "end if;" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "if public.org_reads_erp_ledger() then" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "return query select * from public.project_mapped_actuals(p_project_id, null);" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "return;" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "end if;" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "with target_project as (" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "select p.id, p.org_id, p.currency, p.currency = o.default_currency as charge_in_project_currency" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "from public.projects p join public.organizations o on o.id = p.org_id" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "where p.id = p_project_id and p.org_id = (select public.auth_org_id())" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "), paid_procurements as (" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "select pay.procurement_id, max(coalesce(pay.date::timestamp at time zone 'UTC', pay.created_at)) as actuals_as_of," | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "count(*) filter (where pay.amount is null or pay.amount::text in ('NaN','Infinity','-Infinity')" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "or pay.currency is distinct from pr.currency) as bad," | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "coalesce(sum(pay.amount), 0) as amount" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "from target_project p join public.procurements pr on pr.project_id = p.id and pr.org_id = p.org_id" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "join public.payments pay on pay.procurement_id = pr.id and pay.org_id = pr.org_id" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "where pay.status = 'Paid' and coalesce(pay.erp_docstatus, 1) <> 2 and pay.erp_cancelled_at is null" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "group by pay.procurement_id" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "), invoiced as materialized (" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "select i.procurement_id," | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "count(*) filter (where i.currency is distinct from pr.currency" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "or i.amount::text in ('NaN','Infinity','-Infinity')) as bad," | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "sum(case when i.tax_treatment = 'inclusive' then i.amount - coalesce(i.tax_amount, 0) else i.amount end) as pre_tax," | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "sum(i.amount + case when i.tax_treatment = 'exclusive' then coalesce(i.tax_amount, 0) else 0 end" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "- coalesce(i.withheld_amount, 0)) as payable" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "from target_project p join public.procurements pr on pr.project_id = p.id and pr.org_id = p.org_id" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "join public.procurement_invoices i on i.procurement_id = pr.id and i.org_id = pr.org_id" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "where i.amount is not null and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "group by i.procurement_id" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "), paid_rows as (" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "select pr.id, pr.budget_category as category," | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "case when pr.currency is distinct from p.currency or pp.bad > 0 then null::numeric" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "when pp.amount = 0 then 0::numeric" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "when iv.bad > 0 then null::numeric" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "when iv.payable > 0 then round(pp.amount * iv.pre_tax / iv.payable, 2)" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "else pp.amount end as amount," | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "pp.actuals_as_of" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "from paid_procurements pp" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "join public.procurements pr on pr.id = pp.procurement_id" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "join target_project p on pr.project_id = p.id and pr.org_id = p.org_id" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "left join invoiced iv on iv.procurement_id = pr.id" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "where pr.origin is distinct from 'erp_link'" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | ")" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "select (select charge_in_project_currency from target_project), array_agg(r.id), array_agg(r.category), array_agg(r.amount), array_agg(r.actuals_as_of)" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "into v_charge_in_project_currency, p_id, p_category, p_amount, p_as_of from paid_rows r;" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "v_stocked := array(select s.purchase_id from public.purchases_costed_as_stock(p_id) s);" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "select array_agg(x.category), array_agg(x.amount), array_agg(x.as_of) into k_category, k_amount, k_as_of from (" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "select 'Materials'::public.budget_category,s.amount,s.occurred_on::timestamp at time zone 'UTC' from public.stock_issue_cost_lines(p_project_id) s" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "union all" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "select k.category, k.amount, k.as_of from public.project_paid_claims(array[p_project_id], null, null) k" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "union all" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "select k.category, k.amount, k.as_of from public.project_labour_cost(array[p_project_id], null, null) k where k.as_of is not null" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | ") x(category, amount, as_of);" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "select array_agg(q.category), array_agg(q.n), array_agg(q.as_of), array_agg(q.amount) into q_category, q_n, q_as_of, q_amount" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "from public.equipment_charge_project_actuals(p_project_id, null) q;" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "return query" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "with paid_rows as (" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "select p.category, p.amount, p.as_of as actuals_as_of from unnest(p_id, p_category, p_amount, p_as_of) as p(id, category, amount, as_of)" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "where p.id <> all (v_stocked)" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "union all" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "select k.category, k.amount, k.as_of from unnest(k_category, k_amount, k_as_of) as k(category, amount, as_of)" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "), category_totals as (" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "select r.category," | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "count(*)::int as purchase_count," | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "case when count(*) filter (where r.amount is null) > 0 then null::numeric" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "else sum(r.amount) end as amount" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "from paid_rows r" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "where r.category is not null" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "group by r.category" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "), uncategorized as (" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "select count(*)::int as purchase_count," | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "case when count(*) filter (where r.amount is null) > 0 then null::numeric" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "else sum(r.amount) end as amount" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "from paid_rows r" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "where r.category is null" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "), charges as (" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "select q.category, q.n, q.as_of," | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "case when v_charge_in_project_currency then q.amount end as amount" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "from unnest(q_category, q_n, q_as_of, q_amount) as q(category, n, as_of, amount)" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "), recency as (" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "select greatest((select max(r.actuals_as_of) from paid_rows r)," | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "(select max(q.as_of) from charges q)) as actuals_as_of" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | ")" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "select c.category," | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "true as mapped," | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "coalesce(total.purchase_count, 0) > 0 or coalesce(q.n, 0) > 0 as has_rows," | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "case when total.purchase_count is null then 0::numeric else total.amount end" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "+ case when q.n is null then 0::numeric else q.amount end as actuals_to_date," | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "recent.actuals_as_of," | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "case when total.purchase_count is null then 0::numeric else total.amount end" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "+ case when q.n is null then 0::numeric else q.amount end as source_sum," | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "case when total.purchase_count is null then 0::numeric else total.amount end as tagged_to_date," | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "0::numeric as attributed_to_date," | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "case when q.n is null then 0::numeric else q.amount end as equipment_charge_to_date" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "from unnest(enum_range(null::public.budget_category)) c(category)" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "cross join recency recent" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "left join category_totals total on total.category = c.category" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "left join charges q on q.category = c.category" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "union all" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "select null::public.budget_category, true, true, null::numeric, recent.actuals_as_of, u.amount," | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "null::numeric, 0::numeric, 0::numeric" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "from uncategorized u cross join recency recent" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "where u.purchase_count > 0;" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: project_finance_actuals(uuid) | "end;" | the body moved to project_finance_actuals_with_labour, and its paid and invoiced steps to project_purchases_paid
-- drops: work_order_cost_amounts_from_finances(uuid,text,numeric,numeric,jsonb) | "with purchase as (" | the paid amount comes from project_purchases_paid, and the steps are stored
-- drops: work_order_cost_amounts_from_finances(uuid,text,numeric,numeric,jsonb) | "select p.*, public.procurement_paid_pre_tax(p) as paid" | the paid amount comes from project_purchases_paid, and the steps are stored
-- drops: work_order_cost_amounts_from_finances(uuid,text,numeric,numeric,jsonb) | "from public.procurements p" | the paid amount comes from project_purchases_paid, and the steps are stored
-- drops: work_order_cost_amounts_from_finances(uuid,text,numeric,numeric,jsonb) | "and exists (select 1 from public.payments x where x.org_id = v_org and x.procurement_id = p.id" | the paid amount comes from project_purchases_paid, and the steps are stored
-- drops: work_order_cost_amounts_from_finances(uuid,text,numeric,numeric,jsonb) | "and x.status = 'Paid' and coalesce(x.erp_docstatus, 1) <> 2 and x.erp_cancelled_at is null)" | the paid amount comes from project_purchases_paid, and the steps are stored
-- drops: work_order_cost_amounts_from_finances(uuid,text,numeric,numeric,jsonb) | "), linked as (" | the paid amount comes from project_purchases_paid, and the steps are stored
-- drops: work_order_cost_amounts_from_finances(uuid,text,numeric,numeric,jsonb) | "), bill_amounts as (" | the paid amount comes from project_purchases_paid, and the steps are stored
-- drops: work_order_cost_amounts_from_finances(uuid,text,numeric,numeric,jsonb) | "i.invoice_date, i.vi_number, i.currency as bill_currency," | the paid amount comes from project_purchases_paid, and the steps are stored
-- drops: work_order_cost_amounts_from_finances(uuid,text,numeric,numeric,jsonb) | "), bill_totals as (" | the paid amount comes from project_purchases_paid, and the steps are stored
-- drops: work_order_cost_amounts_from_finances(uuid,text,numeric,numeric,jsonb) | "select pr.id, pr.paid, pr.currency, coalesce(pr.code, pr.title) as reference," | the paid amount comes from project_purchases_paid, and the steps are stored
-- drops: work_order_cost_amounts_from_finances(uuid,text,numeric,numeric,jsonb) | "select array_agg(b.id), array_agg(b.procurement_id), array_agg(b.work_order_id), array_agg(b.discipline_id), array_agg(b.invoice_date), array_agg(b.vi_number), array_agg(b.bill_currency), array_agg(b.cost)" | the paid amount comes from project_purchases_paid, and the steps are stored
-- drops: work_order_cost_amounts_from_finances(uuid,text,numeric,numeric,jsonb) | "select array_agg(r.id), array_agg(r.work_order_id), array_agg(r.discipline_id), array_agg(r.reference), array_agg(r.currency), array_agg(r.cost)" | the paid amount comes from project_purchases_paid, and the steps are stored
-- drops: work_order_cost_amounts_from_finances(uuid,text,numeric,numeric,jsonb) | "), remainders as (" | the paid amount comes from project_purchases_paid, and the steps are stored

-- One row for each purchase with a confirmed payment. `paid` is null when it is unknown. A purchase without invoices has no row in `invoiced`, and its payments count whole.
-- The category, the currency and the origin of the purchase come with it, so that the spending does not read the purchases again.
-- The steps are stored: the planner expects one purchase and finds hundreds, and would walk the sums of the invoices once for each of them.
create function public.project_purchases_paid(p_project_id uuid)
 RETURNS TABLE(procurement_id uuid, category public.budget_category, currency text, origin text, paid numeric, actuals_as_of timestamptz)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
begin
  return query
  with purchases as materialized (
    select p.id, p.org_id, p.budget_category, p.currency, p.origin from public.procurements p where p.project_id = p_project_id and p.org_id = (select public.auth_org_id())
  ), payments_made as materialized (
    select pay.procurement_id, pr.budget_category, pr.currency, pr.origin, max(coalesce(pay.date::timestamp at time zone 'UTC', pay.created_at)) as actuals_as_of,
           count(*) filter (where pay.amount is null or pay.amount::text in ('NaN','Infinity','-Infinity')
                               or pay.currency is distinct from pr.currency) as bad,
           coalesce(sum(pay.amount), 0) as amount
      from purchases pr join public.payments pay on pay.procurement_id = pr.id and pay.org_id = pr.org_id
     where pay.status = 'Paid' and coalesce(pay.erp_docstatus, 1) <> 2 and pay.erp_cancelled_at is null
     group by pay.procurement_id, pr.budget_category, pr.currency, pr.origin   -- one row for each purchase: the three are columns of it
  ), invoiced as materialized (                    -- mut:invoices_once
    select i.procurement_id,
           count(*) filter (where i.currency is distinct from pr.currency
                               or i.amount::text in ('NaN','Infinity','-Infinity')) as bad,
           sum(case when i.tax_treatment = 'inclusive' then i.amount - coalesce(i.tax_amount, 0) else i.amount end) as pre_tax,
           sum(i.amount + case when i.tax_treatment = 'exclusive' then coalesce(i.tax_amount, 0) else 0 end
               - coalesce(i.withheld_amount, 0)) as payable
      from purchases pr join public.procurement_invoices i on i.procurement_id = pr.id and i.org_id = pr.org_id
     where i.amount is not null and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null
     group by i.procurement_id
  )
  select pp.procurement_id, pp.budget_category, pp.currency, pp.origin,
         case when pp.bad > 0 then null::numeric
              when pp.amount = 0 then 0::numeric
              when iv.bad > 0 then null::numeric
              when iv.payable > 0 then round(pp.amount * iv.pre_tax / iv.payable, 2)
              else pp.amount end,
         pp.actuals_as_of
    from payments_made pp left join invoiced iv on iv.procurement_id = pp.procurement_id;   -- mut:no_invoice
end $function$;
revoke all on function public.project_purchases_paid(uuid) from public, anon;
grant execute on function public.project_purchases_paid(uuid) to authenticated, service_role;


create function public.project_finance_actuals_with_labour(p_project_id uuid, p_labour_given boolean, p_labour_category public.budget_category, p_labour_amount numeric, p_labour_as_of timestamptz)
 RETURNS TABLE(category budget_category, mapped boolean, has_rows boolean, actuals_to_date numeric, actuals_as_of timestamp with time zone, source_sum numeric, tagged_to_date numeric, attributed_to_date numeric, equipment_charge_to_date numeric)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_role public.user_role := public.auth_role();
  -- 3326: what each read gives, one array for each column
  p_id uuid[]; p_category public.budget_category[]; p_amount numeric[]; p_as_of timestamptz[];
  k_category public.budget_category[]; k_amount numeric[]; k_as_of timestamptz[];
  q_category public.budget_category[]; q_n bigint[]; q_as_of timestamptz[]; q_amount numeric[];
  v_stocked uuid[]; v_charge_in_project_currency boolean;
begin
  if not public.is_active_member() then
    raise exception 'your account is not an active member of this organisation' using errcode = '42501';
  end if;
  if v_role is null or (v_role not in ('Admin','Finance','Executive','Project Manager') and not (public.money_read_is_internal() and public.wo_cost_engineer_read(p_project_id))) then   -- mut:rr_eng_actuals
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if not exists(select 1 from public.projects p where p.id = p_project_id and p.org_id = (select public.auth_org_id())
                  and (public.money_read_is_internal() or public.project_money_in_scope(p.id))) then
    raise exception 'project not found' using errcode = 'P0002';
  end if;

  -- Ledger readers keep the existing mapped snapshot and attribution calculation row for row.
  if public.org_reads_erp_ledger() then
    return query select * from public.project_mapped_actuals(p_project_id, null);
    return;
  end if;

  -- Without an active binding the ledger basis is not selected (0307): no snapshot or attribution term is read,
  -- even when an old snapshot survives a disconnect, so a ledger-posted purchase that PMO also records as paid
  -- counts once. Actuals = PMO paid purchases (pre-tax) + the internal equipment charge, in the project currency.
  -- Procurement.budget_category is the category link. Paid spend with no category is one extra row of its own
  -- (category NULL, category amount unknown, mapped so every by-category total that would include it reads NULL
  -- rather than a partial sum); every category that was read keeps its figure.
  -- 3326: one statement for each step. In one statement every read below added its memory to the plan of the whole.
  with target_project as (
    select p.id, p.org_id, p.currency, p.currency = o.default_currency as charge_in_project_currency
      from public.projects p join public.organizations o on o.id = p.org_id
     where p.id = p_project_id and p.org_id = (select public.auth_org_id())
  ), paid_rows as (
    select pp.procurement_id as id, pp.category,
           case when pp.currency = p.currency then pp.paid end as amount,
           pp.actuals_as_of
      from public.project_purchases_paid(p_project_id) pp   -- mut:paid_finance
      cross join target_project p
     where pp.origin is distinct from 'erp_link'
  )
  select (select charge_in_project_currency from target_project), array_agg(r.id), array_agg(r.category), array_agg(r.amount), array_agg(r.actuals_as_of)
    into v_charge_in_project_currency, p_id, p_category, p_amount, p_as_of from paid_rows r;
  v_stocked := array(select s.purchase_id from public.purchases_costed_as_stock(p_id) s);
  select array_agg(x.category), array_agg(x.amount), array_agg(x.as_of) into k_category, k_amount, k_as_of from (
    select 'Materials'::public.budget_category,s.amount,s.occurred_on::timestamp at time zone 'UTC' from public.stock_issue_cost_lines(p_project_id) s
    union all
    select k.category, k.amount, k.as_of from public.project_paid_claims(array[p_project_id], null, null) k   -- mut:claims_finance
    union all
    select k.category, k.amount, k.as_of from public.project_labour_cost(array[p_project_id], null, null) k where not p_labour_given and k.as_of is not null   -- mut:labour_finance
    union all
    select p_labour_category, p_labour_amount, p_labour_as_of where p_labour_given and p_labour_as_of is not null   -- mut:labour_given
  ) x(category, amount, as_of);
  select array_agg(q.category), array_agg(q.n), array_agg(q.as_of), array_agg(q.amount) into q_category, q_n, q_as_of, q_amount
      from public.equipment_charge_project_actuals(p_project_id, null) q;

  return query
  with paid_rows as (
    select p.category, p.amount, p.as_of as actuals_as_of from unnest(p_id, p_category, p_amount, p_as_of) as p(id, category, amount, as_of)
     where p.id <> all (v_stocked)
    union all
    select k.category, k.amount, k.as_of from unnest(k_category, k_amount, k_as_of) as k(category, amount, as_of)
  ), category_totals as (
    select r.category,
           count(*)::int as purchase_count,
           case when count(*) filter (where r.amount is null) > 0 then null::numeric
                else sum(r.amount) end as amount
      from paid_rows r
     where r.category is not null
     group by r.category
  ), uncategorized as (
    select count(*)::int as purchase_count,
           case when count(*) filter (where r.amount is null) > 0 then null::numeric
                else sum(r.amount) end as amount
      from paid_rows r
     where r.category is null
  ), charges as (
    -- The hire charge is priced in the org currency; on a project in another currency it is unknown, never relabelled.
    select q.category, q.n, q.as_of,
           case when v_charge_in_project_currency then q.amount end as amount
      from unnest(q_category, q_n, q_as_of, q_amount) as q(category, n, as_of, amount)
  ), recency as (
    select greatest((select max(r.actuals_as_of) from paid_rows r),
                    (select max(q.as_of) from charges q)) as actuals_as_of
  )
  select c.category,
         true as mapped,
         coalesce(total.purchase_count, 0) > 0 or coalesce(q.n, 0) > 0 as has_rows,
         case when total.purchase_count is null then 0::numeric else total.amount end
           + case when q.n is null then 0::numeric else q.amount end as actuals_to_date,
         recent.actuals_as_of,
         case when total.purchase_count is null then 0::numeric else total.amount end
           + case when q.n is null then 0::numeric else q.amount end as source_sum,
         case when total.purchase_count is null then 0::numeric else total.amount end as tagged_to_date,
         0::numeric as attributed_to_date,
         case when q.n is null then 0::numeric else q.amount end as equipment_charge_to_date
    from unnest(enum_range(null::public.budget_category)) c(category)
    cross join recency recent
    left join category_totals total on total.category = c.category
    left join charges q on q.category = c.category
  union all
  -- The uncategorized paid spend: what was paid is stated in source_sum; where it belongs is unknown.
  select null::public.budget_category, true, true, null::numeric, recent.actuals_as_of, u.amount,
         null::numeric, 0::numeric, 0::numeric
    from uncategorized u cross join recency recent
   where u.purchase_count > 0;
end;
$function$;
revoke all on function public.project_finance_actuals_with_labour(uuid, boolean, public.budget_category, numeric, timestamptz) from public, anon;
grant execute on function public.project_finance_actuals_with_labour(uuid, boolean, public.budget_category, numeric, timestamptz) to authenticated, service_role;

create or replace function public.project_finance_actuals(p_project_id uuid)
 RETURNS TABLE(category budget_category, mapped boolean, has_rows boolean, actuals_to_date numeric, actuals_as_of timestamp with time zone, source_sum numeric, tagged_to_date numeric, attributed_to_date numeric, equipment_charge_to_date numeric)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  return query select a.* from public.project_finance_actuals_with_labour(p_project_id, false, null, null, null) a;
end $function$;


create or replace function public.get_project_finances(p_project_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_result jsonb; v_role public.user_role := public.auth_role(); v_org uuid := public.auth_org_id();
  v_orders jsonb; v_labour jsonb; v_actuals jsonb; v_cash jsonb;   -- 3320: the parts of the answer, one statement each
  v_labour_category public.budget_category; v_labour_amount numeric; v_labour_as_of timestamptz;   -- 3385: the same labour, for the spending
begin
  if not public.is_active_member() then
    raise exception 'your account is not an active member of this organisation' using errcode = '42501';
  end if;
  if v_role is null or (v_role not in ('Admin','Finance','Executive','Project Manager') and not (public.money_read_is_internal() and public.wo_cost_engineer_read(p_project_id))) then   -- mut:rr_eng_fin
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if not exists(select 1 from public.projects p where p.id = p_project_id and p.org_id = v_org) or not public.project_money_in_scope(p_project_id) then
    raise exception 'project not found' using errcode = 'P0002';
  end if;
  -- 3320: each step ends before the next one starts. While a statement runs, the memory of its plan stays, so a cost read inside one large
  -- statement adds its own memory to all of it. Every step of this function reads the same moment, because the function is stable.
  -- 3306: per category, the paid claims in the spending whose purchase is an open order
  select jsonb_object_agg(o.category, o.amount::text) into v_orders
    from public.claims_on_open_orders(case when public.holds_spend_approval_authority(v_role) then array[p_project_id] else '{}'::uuid[] end) o
   where o.category is not null;
  -- 3222: labour inside `total` and inside the category Labor, stated on its own. No key while labour is not counted.
  select jsonb_build_object('labour', jsonb_build_object('from', k.count_from, 'amount', round(k.amount, 2)::text, 'hours', k.hours::text,
                                                         'unpriced_hours', k.unpriced_hours::text, 'unknown', k.amount is null)),
         k.category, k.amount, k.as_of
    into v_labour, v_labour_category, v_labour_amount, v_labour_as_of from public.project_labour_cost(array[p_project_id], null, null) k;   -- mut:labour_key

  with gl as (
    select * from public.project_finance_actuals_with_labour(p_project_id, true, v_labour_category, v_labour_amount, v_labour_as_of)   -- mut:labour_once
  )
  select jsonb_build_object(
      'currency',case when public.org_reads_erp_ledger() then coalesce((select m.attrs->>'currency' from public.external_master_records m where m.org_id = p.org_id and m.external_tier = 'odoo' and m.kind = 'company' and m.tombstoned_at is null and m.attrs->>'currency' ~ '^[A-Z]{3}$' order by m.active desc, m.external_id limit 1), o.default_currency) else p.currency end,'as_of',(select max(actuals_as_of) from gl),
      'excludes_restricted_rows',not coalesce(public.holds_spend_approval_authority(v_role),false),
      'total',(select case when count(*) filter(where mapped) = 0
                                  or count(*) filter(where mapped and actuals_to_date is null) > 0 then null
                          else sum(actuals_to_date) filter(where mapped) end::text from gl),
      -- 0376 (#1271): the split of `total` into ERP-project-tagged and rule-attributed cost.
      'tagged_total',(select case when count(*) filter(where mapped) = 0
                                  or count(*) filter(where mapped and tagged_to_date is null) > 0 then null
                          else sum(tagged_to_date) filter(where mapped) end::text from gl),
      'attributed_total',(select case when count(*) filter(where mapped) = 0
                                  or count(*) filter(where mapped and attributed_to_date is null) > 0 then null
                          else sum(attributed_to_date) filter(where mapped) end::text from gl),
      -- 0497 (#1519, FR-EQU-051): the hire-rate internal charge, inside `total`, stated on its own.
      'equipment_charge_total',(select case when count(*) filter(where mapped) = 0
                                  or count(*) filter(where mapped and equipment_charge_to_date is null) > 0 then null
                          else sum(equipment_charge_to_date) filter(where mapped) end::text from gl),
      'categories',(select jsonb_agg(jsonb_build_object('category',category,'mapped',mapped,
                                                       'amount',actuals_to_date::text,
                                                       'tagged_amount',tagged_to_date::text,
                                                       'attributed_amount',attributed_to_date::text,
                                                       'equipment_charge_amount',equipment_charge_to_date::text)
                                     -- 3306: what a screen adds back when it takes spending and open orders off the budget of the category. No key without such a claim.
                                     || case when v_orders ? category::text then jsonb_build_object('claims_on_orders', v_orders->>category::text) else '{}'::jsonb end   -- mut:link_used_category
                                     order by category) from gl where category is not null)  -- 0497
    ) || coalesce((select jsonb_build_object('uncategorized', jsonb_build_object('amount', source_sum::text)) from gl where category is null), '{}'::jsonb)
      || coalesce(v_labour, '{}'::jsonb)
    into v_actuals from public.projects p join public.organizations o on o.id = p.org_id where p.id = p_project_id;

  with target_invoices as (
    select si.*
      from public.sales_invoices si
     where si.org_id = v_org and si.project_id = p_project_id
       and si.paired_erp_invoice_id is null   -- 0498 (#1602): a paired copy never carries receipts, and none is read through it
  ), candidate_receipt_ids as materialized (
    -- UNION deduplicates the receipt before any allocation fan-out, regardless of which identity path matched.
    -- 0731 (#1415): a PMO receipt reaches a project through its LIVE ALLOCATIONS on that project's invoices (an on-account receipt reaches none).
    select a.incoming_payment_id as id
      from public.incoming_payment_allocations a
      join target_invoices ti on ti.org_id = a.org_id and ti.id = a.sales_invoice_id
     where a.org_id = v_org and a.reversed_at is null
    union
    select ip.id
      from public.incoming_payments ip
      join target_invoices ti on ti.org_id = ip.org_id and ti.id = ip.sales_invoice_id
     where ip.org_id = v_org and not ip.pmo_native
       and (ip.allocation_details is null or jsonb_array_length(ip.allocation_details) > 0)
    union
    select ip.id
      from public.incoming_payments ip
      join target_invoices ti on ti.org_id = ip.org_id
       and ip.allocation_details @> jsonb_build_array(jsonb_build_object('invoice_id', ti.id::text))
     where ip.org_id = v_org and not ip.pmo_native
       and ip.allocation_details is not null and jsonb_array_length(ip.allocation_details) > 0
    union
    select ip.id
      from public.incoming_payments ip
      join target_invoices ti on ti.org_id = ip.org_id
      join public.external_refs er on er.org_id = ti.org_id and er.domain = 'revenue'
       and er.pmo_record_id = ti.id::text
       and ip.allocation_details @> jsonb_build_array(jsonb_build_object('invoice_number', er.external_record_id))
     where ip.org_id = v_org and not ip.pmo_native
       and ip.allocation_details is not null and jsonb_array_length(ip.allocation_details) > 0
  ), receipt_scope as (
    select ip.*
      from public.incoming_payments ip
      join candidate_receipt_ids cr on cr.id = ip.id
     where ip.org_id = v_org
  ), receipt_allocations as (
    select r.id as receipt_id, r.org_id as receipt_org_id, r.sales_invoice_id as receipt_invoice_id,
           r.currency as receipt_currency, a.ordinality::int as allocation_ordinal,
           ap.invoice_id_text, ap.invoice_number_text, ap.currency_text, ap.allocation_amount,
           coalesce(ap.shape_valid, false) as shape_valid,
           by_id.id as resolved_invoice_id, by_id.project_id as resolved_invoice_project_id,
           by_id.currency as resolved_invoice_currency, by_id.pmo_native as resolved_invoice_native,
           by_id.status as resolved_invoice_status, by_id.erp_docstatus as resolved_invoice_docstatus,
           by_id.erp_cancelled_at as resolved_invoice_cancelled_at,
           by_number.id as number_invoice_id, by_number.project_id as number_invoice_project_id,
           coalesce(by_id.id, by_number.id) as source_invoice_id,
           (by_id.id is not null and by_number.id is not null and by_id.id is distinct from by_number.id) as identity_conflict,
           (by_id.id is not null and
             case when r.pmo_native then
               by_id.pmo_native and by_id.status in ('Unpaid','Paid') and by_id.erp_docstatus is null
                 and by_id.erp_cancelled_at is null and by_id.project_id = p_project_id
             else
               not by_id.pmo_native and by_id.status in ('Submitted','Unpaid','Paid') and by_id.erp_docstatus = 1
                 and by_id.erp_cancelled_at is null
             end) as invoice_lifecycle_valid,
           (ap.currency_text is not null and ap.currency_text ~ '^[A-Z]{3}$'
             and ap.currency_text = r.currency and ap.currency_text = by_id.currency) as currency_valid
      from receipt_scope r
      left join lateral jsonb_array_elements(
        case when not r.pmo_native and jsonb_typeof(r.allocation_details) = 'array'
             then r.allocation_details else '[]'::jsonb end
      ) with ordinality as a(value, ordinality) on true
      cross join lateral (
        select a.value->>'invoice_id' as invoice_id_text,
               a.value->>'invoice_number' as invoice_number_text,
               a.value->>'currency' as currency_text,
               case when length(a.value->>'amount') <= 15
                          and a.value->>'amount' ~ '^[0-9]+[.][0-9]{2}$'
                    then (a.value->>'amount')::numeric end as allocation_amount,
               (jsonb_typeof(a.value) = 'object'
                 and a.value ? 'invoice_id' and jsonb_typeof(a.value->'invoice_id') in ('string','null')
                 and a.value ? 'invoice_number' and jsonb_typeof(a.value->'invoice_number') in ('string','null')
                 and a.value ? 'amount' and jsonb_typeof(a.value->'amount') in ('string','null')
                 and a.value ? 'currency' and jsonb_typeof(a.value->'currency') in ('string','null')) as shape_valid
      ) ap
      left join public.sales_invoices by_id
        on by_id.org_id = r.org_id
       and by_id.id = case when ap.invoice_id_text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                           then ap.invoice_id_text::uuid end
      left join public.external_refs er
        on er.org_id = r.org_id and er.domain = 'revenue' and er.external_record_id = ap.invoice_number_text
      left join public.sales_invoices by_number
        on by_number.org_id = r.org_id and by_number.id::text = er.pmo_record_id
  ), receipt_allocation_totals as (
    select ra.receipt_id,
           count(ra.allocation_ordinal)::int as allocation_count,
           count(*) filter (where ra.allocation_ordinal is not null
             and (not ra.shape_valid or ra.allocation_amount is null))::int as invalid_allocation_count,
           count(*) filter (where ra.allocation_ordinal is not null
             and (ra.resolved_invoice_id is null
               or (ra.number_invoice_project_id = p_project_id and ra.resolved_invoice_id is distinct from ra.number_invoice_id)))::int as unresolved_allocation_count,
           count(*) filter (where ra.allocation_ordinal is not null
             and (not coalesce(ra.currency_valid, false)))::int as currency_mismatch_count,
           count(*) filter (where ra.allocation_ordinal is not null and ra.resolved_invoice_id is not null
             and not coalesce(ra.invoice_lifecycle_valid, false))::int as invalid_invoice_lifecycle_count,
           count(*) filter (where ra.allocation_ordinal is not null
             and ra.resolved_invoice_project_id = p_project_id)::int as target_allocation_count,
           count(*) filter (where ra.allocation_ordinal is not null
             and ra.resolved_invoice_project_id is distinct from p_project_id)::int as non_target_allocation_count,
           count(*) filter (where ra.allocation_ordinal is not null and ra.identity_conflict)::int as identity_conflict_count,
           coalesce(sum(ra.allocation_amount) filter (where ra.allocation_ordinal is not null
             and ra.allocation_amount is not null), 0::numeric) as allocated_total,
           coalesce(sum(ra.allocation_amount) filter (where ra.allocation_ordinal is not null
             and ra.allocation_amount is not null and ra.resolved_invoice_project_id = p_project_id), 0::numeric) as target_allocated_total,
           coalesce(bool_or(ra.source_invoice_id = ra.receipt_invoice_id) filter (where ra.allocation_ordinal is not null), false) as fk_allocation_matches
      from receipt_allocations ra
     group by ra.receipt_id
  ), native_invoice_allocations as materialized (
    select a.incoming_payment_id, a.cash_amount, a.currency, ni.pmo_native, ni.status,
           ni.erp_docstatus, ni.erp_cancelled_at, ni.currency as invoice_currency
      from public.incoming_payment_allocations a
      join target_invoices ni on ni.org_id = a.org_id and ni.id = a.sales_invoice_id
     where a.org_id = v_org and a.reversed_at is null
  ), native_alloc as (
    -- 0731: per PMO receipt, what its live allocations on THIS project's invoices carry in cash, and whether any of them fails the
    -- invoice lifecycle or currency check (the checks the receipt's one invoice link used to carry).
    select a.incoming_payment_id as receipt_id,
           coalesce(sum(a.cash_amount), 0::numeric) as native_cash,
           count(*) filter (where not (a.pmo_native and a.status in ('Unpaid','Paid') and a.erp_docstatus is null
                                       and a.erp_cancelled_at is null))::int as native_lifecycle_bad,
           count(*) filter (where a.currency is distinct from a.invoice_currency or a.currency is distinct from r.currency)::int as native_currency_bad
      from native_invoice_allocations a
      join receipt_scope r on r.id = a.incoming_payment_id
     group by a.incoming_payment_id
  ), receipt_facts as (
    select r.*,
           coalesce(at.allocation_count, 0) as allocation_count,
           coalesce(at.invalid_allocation_count, 0) as invalid_allocation_count,
           coalesce(at.unresolved_allocation_count, 0) as unresolved_allocation_count,
           coalesce(at.currency_mismatch_count, 0) as currency_mismatch_count,
           coalesce(at.invalid_invoice_lifecycle_count, 0) as invalid_invoice_lifecycle_count,
           coalesce(at.target_allocation_count, 0) as target_allocation_count,
           coalesce(at.non_target_allocation_count, 0) as non_target_allocation_count,
           coalesce(at.identity_conflict_count, 0) as identity_conflict_count,
           coalesce(at.allocated_total, 0::numeric) as allocated_total,
           coalesce(at.target_allocated_total, 0::numeric) as target_allocated_total,
           coalesce(at.fk_allocation_matches, false) as fk_allocation_matches,
           coalesce(na.native_cash, 0::numeric) as native_cash,
           coalesce(na.native_lifecycle_bad, 0) as native_lifecycle_bad,
           coalesce(na.native_currency_bad, 0) as native_currency_bad,
           coalesce((r.cancelled_at is not null or
             (not r.pmo_native and (r.erp_cancelled_at is not null or r.erp_docstatus = 2
               or r.erp_docstatus = 0 or (r.status = 'Scheduled' and r.erp_docstatus is null)))), false) as is_excluded,
           (r.pmo_native and r.status = 'Paid' and r.erp_docstatus is null and r.erp_cancelled_at is null)
             or (not r.pmo_native and r.status = 'Paid' and r.erp_docstatus = 1
               and r.erp_cancelled_at is null and r.cancelled_at is null) as posting_confirmed,
           (r.amount is not null and r.amount::text ~ '^[0-9]+[.][0-9]{2}$' and r.amount < 1000000000000
             and r.received_amount is not null and r.received_amount::text ~ '^[0-9]+[.][0-9]{2}$'
             and r.received_amount < 1000000000000
             and r.withheld_amount is not null and r.withheld_amount::text ~ '^[0-9]+[.][0-9]{2}$'
             and r.withheld_amount < 1000000000000) as header_money_valid,
           (r.currency is not null and r.currency ~ '^[A-Z]{3}$') as receipt_currency_valid
      from receipt_scope r
      left join receipt_allocation_totals at on at.receipt_id = r.id
      left join native_alloc na on na.receipt_id = r.id
  ), receipt_reason_rows as (
    select rf.id as receipt_id, 'posting-unconfirmed'::text as reason
      from receipt_facts rf where not rf.is_excluded and not coalesce(rf.posting_confirmed, false)
    union all
    select rf.id, 'allocation-unreported'
      from receipt_facts rf where not rf.is_excluded and not rf.pmo_native and rf.allocation_details is null
    union all
    select ra.receipt_id, 'allocation-invalid'
      from receipt_allocations ra join receipt_facts rf on rf.id = ra.receipt_id
     where not rf.is_excluded and ra.allocation_ordinal is not null
       and (not ra.shape_valid or ra.allocation_amount is null)
    union all
    select ra.receipt_id, 'allocation-unresolved'
      from receipt_allocations ra join receipt_facts rf on rf.id = ra.receipt_id
     where not rf.is_excluded and ra.allocation_ordinal is not null
       and (ra.resolved_invoice_id is null
         or (ra.number_invoice_project_id = p_project_id and ra.resolved_invoice_id is distinct from ra.number_invoice_id))
    union all
    select ra.receipt_id, 'currency-mismatch'
      from receipt_allocations ra join receipt_facts rf on rf.id = ra.receipt_id
     where not rf.is_excluded and ra.allocation_ordinal is not null and not coalesce(ra.currency_valid, false)
    union all
    select ra.receipt_id, 'source-inconsistent'
      from receipt_allocations ra join receipt_facts rf on rf.id = ra.receipt_id
     where not rf.is_excluded and ra.allocation_ordinal is not null and ra.identity_conflict
    union all
    select ra.receipt_id, 'invoice-lifecycle'
      from receipt_allocations ra join receipt_facts rf on rf.id = ra.receipt_id
     where not rf.is_excluded and ra.allocation_ordinal is not null and ra.resolved_invoice_id is not null
       and not coalesce(ra.invoice_lifecycle_valid, false)
    union all
    select rf.id, 'invoice-lifecycle'
      from receipt_facts rf where not rf.is_excluded and rf.pmo_native and rf.native_lifecycle_bad > 0
    union all
    select rf.id, 'currency-mismatch'
      from receipt_facts rf where not rf.is_excluded and
       (not coalesce(rf.receipt_currency_valid, false)
         or (rf.pmo_native and rf.native_currency_bad > 0))
    union all
    select rf.id, 'source-inconsistent'
      from receipt_facts rf where not rf.is_excluded and
       (not coalesce(rf.header_money_valid, false)
         or rf.amount is distinct from (rf.received_amount + rf.withheld_amount)
         or (not rf.pmo_native and rf.allocation_count > 0 and rf.sales_invoice_id is not null
             and not rf.fk_allocation_matches)
         or (not rf.pmo_native and rf.allocated_total > rf.amount)
         or (not rf.pmo_native and rf.withheld_amount = 0 and rf.allocated_total > rf.received_amount)
         or (not rf.pmo_native and rf.withheld_amount > 0 and rf.allocation_count > 0
             and rf.allocated_total <> rf.amount))
    union all
    select rf.id, 'ambiguous-withholding'
      from receipt_facts rf where not rf.is_excluded and not rf.pmo_native and rf.withheld_amount > 0
       and (rf.allocation_count = 0 or rf.target_allocation_count <> rf.allocation_count
         or rf.allocated_total <> rf.amount or rf.invalid_allocation_count > 0
         or rf.unresolved_allocation_count > 0 or rf.currency_mismatch_count > 0
         or rf.invalid_invoice_lifecycle_count > 0)
  ), receipt_reasons as (
    select rr.receipt_id, array_agg(distinct rr.reason order by rr.reason) as reasons
      from receipt_reason_rows rr group by rr.receipt_id
  ), receipt_classified as (
    select rf.*,
           coalesce(rr.reasons, array[]::text[]) as reasons,
           case when rf.pmo_native then rf.native_cash
                when rf.withheld_amount > 0 then rf.received_amount
                else rf.target_allocated_total end as cash_amount
      from receipt_facts rf
      left join receipt_reasons rr on rr.receipt_id = rf.id
     where not rf.is_excluded
  ), receipt_cash_buckets as (
    select rc.currency, sum(rc.cash_amount)::text as amount
      from receipt_classified rc
     where cardinality(rc.reasons) = 0
     group by rc.currency
  ), receipt_bucket_json as (
    select coalesce(jsonb_agg(jsonb_build_object('currency', b.currency, 'amount', b.amount) order by b.currency), '[]'::jsonb) as buckets
      from receipt_cash_buckets b
  ), receipt_cash_payload as (
    select case when count(*) filter (where cardinality(rc.reasons) > 0) > 0 then
      jsonb_build_object('state','incomplete','buckets','[]'::jsonb,'receipt_count',count(*)::int,
        'reasons',coalesce((select jsonb_agg(reason order by reason) from
          (select distinct reason from receipt_reason_rows) distinct_reasons),'[]'::jsonb))
      else jsonb_build_object('state','known','buckets',(select buckets from receipt_bucket_json),'receipt_count',count(*)::int)
      end as payload
      from receipt_classified rc
  )
  select payload into v_cash from receipt_cash_payload;

  with invoice_rows as (
    select si.* from public.sales_invoices si
    where si.org_id = v_org and si.project_id = p_project_id
      and si.status in ('Submitted','Unpaid','Paid')
      and coalesce(si.erp_docstatus,1) <> 2 and si.erp_cancelled_at is null
      and si.paired_erp_invoice_id is null   -- 0498 (#1602, PD-ECA-11): count the ERP copy once
  ), invoice_gross as (
    select i.*, case
      when i.amount is null or i.amount::text in ('NaN','Infinity','-Infinity') then null
      when i.tax_treatment = 'inclusive' then i.amount
      when i.tax_treatment = 'exclusive' and i.tax_amount is not null
        and i.tax_amount::text not in ('NaN','Infinity','-Infinity') then i.amount + i.tax_amount
      else null end as gross
    from invoice_rows i
  ), inv as (
    select currency,count(*)::int as invoice_count,
      count(*) filter(where gross is null)::int as missing_gross,
      count(*) filter(where amount is null or amount::text in ('NaN','Infinity','-Infinity'))::int as missing_amount,
      count(*) filter(where erp_outstanding_amount is null or erp_outstanding_amount::text in ('NaN','Infinity','-Infinity'))::int as missing_outstanding,
      sum(amount) as invoiced,sum(erp_outstanding_amount) as outstanding,
      sum(gross-erp_outstanding_amount) as settled,
      case when count(distinct tax_treatment) = 1 then min(tax_treatment) else 'mixed' end as tax_basis
    from invoice_gross group by currency
  ), work as (
    select w.currency,
      count(*) filter(where w.net is null or w.net::text in ('NaN','Infinity','-Infinity')
                     or w.recovery is null or w.recovery::text in ('NaN','Infinity','-Infinity'))::int as missing_work,
      sum(w.net+w.recovery) as revenue
    from public.sales_invoice_work_billed w join invoice_rows i on i.id = w.id and i.org_id = w.org_id
    where not w.is_down_payment group by w.currency
  ), chosen_budget as (
    select v.* from public.budget_versions v
    where v.org_id = v_org and v.project_id = p_project_id and v.status in ('Active','Draft')
    order by (v.status = 'Active') desc,v.version desc,v.created_at desc,v.id desc limit 1
  ), budget_sum as (
    select case when count(*) filter(where li.budgeted_amount is null
                    or li.budgeted_amount::text in ('NaN','Infinity','-Infinity')) > 0 then null
                else coalesce(sum(li.budgeted_amount),0) end as amount
    from public.budget_line_items li join chosen_budget b on b.id = li.budget_version_id and b.org_id = li.org_id
  ), contract_rows as (
    select i.id, i.si_number, i.pmo_number, i.invoice_date,
           case when i.currency <> p.currency or p.tax_treatment not in ('inclusive','exclusive')
                     or i.tax_treatment not in ('inclusive','exclusive') or i.amount is null or i.tax_amount is null
                     or i.amount::text in ('NaN','Infinity','-Infinity') or i.tax_amount::text in ('NaN','Infinity','-Infinity')
                then null
                when i.tax_treatment = p.tax_treatment then i.amount
                when p.tax_treatment = 'inclusive' then i.amount+i.tax_amount
                else i.amount-i.tax_amount end as amount
    from invoice_rows i cross join public.projects p
    -- #1471 FR-006: only Contract billing draws down the contract. `inv`, `work`, settlement, outstanding, cash and
    -- margin inputs keep reading invoice_rows (both kinds), which is what makes FR-007 hold by construction.
    where p.id = p_project_id and i.billing_kind = 'contract'
  ), contract_sum as (
    select case when count(*) filter(where amount is null) > 0 then null
                else coalesce(sum(amount),0) end as amount from contract_rows
  )
  select jsonb_build_object(
    'project_id',p.id,
    'contract_invoiced',case when p.contract_value is null or p.tax_treatment not in ('inclusive','exclusive')
                                or p.contract_value < 0 or p.contract_value::text in ('NaN','Infinity','-Infinity')
                           then null else cs.amount::text end,
    'remaining_to_invoice',case when p.contract_value is null or p.tax_treatment not in ('inclusive','exclusive')
                                    or p.contract_value < 0 or p.contract_value::text in ('NaN','Infinity','-Infinity')
                               then null else (p.contract_value-cs.amount)::text end,
    -- #1471 FR-009: present only when comparable Contract billing exceeds a known contract value. Built from the same
    -- contract_rows as contract_invoiced, so the list reconciles to contract_billing by construction.
    'contract_excess',case when p.contract_value is null or p.tax_treatment not in ('inclusive','exclusive')
                              or p.contract_value < 0 or p.contract_value::text in ('NaN','Infinity','-Infinity')
                              or cs.amount is null or cs.amount <= p.contract_value then null
                      else jsonb_build_object(
                        'amount',(cs.amount-p.contract_value)::text,
                        'contract_billing',cs.amount::text,
                        'contributors',coalesce((select jsonb_agg(jsonb_build_object(
                            'invoice_id',r.id,'invoice_number',coalesce(r.si_number,r.pmo_number),
                            'invoice_date',r.invoice_date,'contribution',r.amount::text)
                          order by r.invoice_date desc nulls last,r.id) from contract_rows r where r.amount <> 0),'[]'::jsonb)) end,
    'cash_received',v_cash,
    'invoices',coalesce((select jsonb_agg(jsonb_build_object(
      'currency',i.currency,'invoice_count',i.invoice_count,'missing_amount',i.missing_amount,
      'missing_outstanding',i.missing_outstanding,'tax_basis',i.tax_basis,
      'invoiced',case when i.missing_amount = 0 then i.invoiced::text end,
      'outstanding',case when i.missing_outstanding = 0 then i.outstanding::text end,
      'settled',case when i.missing_gross = 0 and i.missing_outstanding = 0 then i.settled::text end,
      'work_revenue',case when coalesce(w.missing_work,0) = 0 then coalesce(w.revenue,0)::text end,
      'missing_work',coalesce(w.missing_work,0)
    ) order by i.currency) from inv i left join work w on w.currency = i.currency),'[]'::jsonb),
    'budget',(select jsonb_build_object('id',b.id,'name',b.name,'version',b.version,'status',b.status,
                                      'currency',b.currency,'amount',bs.amount::text)
              from chosen_budget b cross join budget_sum bs),
    'actuals',v_actuals
  ) into v_result from public.projects p join public.organizations o on o.id = p.org_id
    cross join contract_sum cs where p.id = p_project_id;
  return v_result;
end $function$;

create or replace function public.work_order_cost_amounts_from_finances(p_project_id uuid, p_currency text, p_total numeric, p_labour numeric, p_categories jsonb)
 RETURNS TABLE(source text, record_id uuid, project_id uuid, work_order_id uuid, discipline_id uuid, occurred_on date, reference text, currency text, amount text, reason text, quantity numeric, quantity_unit text, person_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org uuid := public.auth_org_id();
  v_actual numeric;
  v_currency text := p_currency;
  v_erp boolean;
  -- 3325: the reads that the statement below took into itself, one array for each column
  v_stocked uuid[];
  b_id uuid[]; b_purchase uuid[]; b_order uuid[]; b_discipline uuid[]; b_day date[]; b_number text[]; b_currency text[]; b_cost numeric[];
  r_id uuid[]; r_order uuid[]; r_discipline uuid[]; r_reference text[]; r_currency text[]; r_cost numeric[];
  w_claim uuid[]; w_amount numeric[]; j_claim uuid[]; j_amount numeric[];
  s_record uuid[]; s_order uuid[]; s_discipline uuid[]; s_day date[]; s_reference text[]; s_currency text[]; s_amount numeric[];
  u_source text[]; u_record uuid[]; u_order uuid[]; u_discipline uuid[]; u_day date[]; u_reference text[]; u_currency text[]; u_reason text[];
  u_quantity numeric[]; u_unit text[]; u_person uuid[];
begin
  -- 3223: the labour inside the project actual has its own rows, so the part without a work order is worked out without it.
  v_actual := p_total - coalesce(p_labour, 0);   -- mut:unassigned_labour
  v_erp := public.org_reads_erp_ledger();

  -- 3325: these three end here. Inside the statement below each of them added its memory to the plan of that statement, which is the largest of the read.
  select array_agg(s.record_id), array_agg(s.work_order_id), array_agg(s.discipline_id), array_agg(s.occurred_on), array_agg(s.reference),
         array_agg(s.currency), array_agg(s.amount)
    into s_record, s_order, s_discipline, s_day, s_reference, s_currency, s_amount
    from public.stock_issue_cost_lines(p_project_id) s;
  select array_agg(u.source), array_agg(u.record_id), array_agg(u.work_order_id), array_agg(u.discipline_id), array_agg(u.occurred_on), array_agg(u.reference),
         array_agg(u.currency), array_agg(u.reason), array_agg(u.quantity), array_agg(u.quantity_unit), array_agg(u.person_id)
    into u_source, u_record, u_order, u_discipline, u_day, u_reference, u_currency, u_reason, u_quantity, u_unit, u_person
    from public.work_order_cost_amounts_unpriced(p_project_id) u;
  -- The same rule as purchase_costs_as_stock, asked once for all the purchases of the project.
  v_stocked := array(select s.purchase_id from public.purchases_costed_as_stock(array(
                 select p.id from public.procurements p where p.project_id = p_project_id and p.org_id = v_org and p.origin is distinct from 'erp_link')) s);

  -- 3325: with a connected ledger the purchases are not read, as before: every row that they give asks for `not v_erp`.
  if not v_erp then
  -- 3385: `place` is the place of a row in its table. The bills and the purchases come out in that order, as they did when the tables were read from start to end.
  with purchase as materialized (
    select p.id, p.org_id, p.currency, p.code, p.title, p.ctid as place, x.paid
      from public.project_purchases_paid(p_project_id) x join public.procurements p on p.id = x.procurement_id   -- mut:paid_cost
     where p.project_id = p_project_id and p.org_id = v_org and p.origin is distinct from 'erp_link'
       and p.id <> all (v_stocked)
  ), linked as materialized (
    select pay.procurement_id, pay.invoice_id, sum(pay.amount) as paid,
           bool_or(pay.amount is null or pay.amount::text in ('NaN', 'Infinity', '-Infinity')
                   or pay.currency is distinct from pr.currency) as unreadable
      from public.payments pay join purchase pr on pr.id = pay.procurement_id and pr.org_id = pay.org_id
     where pay.invoice_id is not null and pay.status = 'Paid' and coalesce(pay.erp_docstatus, 1) <> 2
       and pay.erp_cancelled_at is null
     group by pay.procurement_id, pay.invoice_id
  ), bill_amounts as materialized (
    select i.id, i.procurement_id,
           coalesce(i.work_order_id, po.work_order_id, gr.work_order_id, rq.work_order_id) as work_order_id,
           case when i.work_order_id is not null then i.discipline_id
                when po.work_order_id is not null then po.discipline_id
                when gr.work_order_id is not null then gr.discipline_id else rq.discipline_id end as discipline_id,
           i.invoice_date, i.vi_number, i.currency as bill_currency, i.ctid as place,
           case when l.unreadable or pr.paid is null
                  or i.currency is distinct from pr.currency or i.amount is null
                  or i.amount::text in ('NaN', 'Infinity', '-Infinity') then null::numeric
                when (i.amount + case when i.tax_treatment = 'exclusive' then coalesce(i.tax_amount, 0) else 0 end
                      - coalesce(i.withheld_amount, 0)) > 0
                then round(l.paid * (case when i.tax_treatment = 'inclusive' then i.amount - coalesce(i.tax_amount, 0) else i.amount end)
                     / (i.amount + case when i.tax_treatment = 'exclusive' then coalesce(i.tax_amount, 0) else 0 end
                         - coalesce(i.withheld_amount, 0)), 2)
                else l.paid end as cost
      from linked l join purchase pr on pr.id = l.procurement_id
      join public.procurement_invoices i on i.id = l.invoice_id and i.procurement_id = pr.id and i.org_id = v_org
      left join public.purchase_orders po on po.id = i.po_id and po.procurement_id = pr.id and po.org_id = v_org
      left join lateral (
        select case when bool_and(x.work_order_id is not null) and count(distinct x.work_order_id) = 1 then min(x.work_order_id::text)::uuid end as work_order_id,
               case when count(distinct x.discipline_id) = 1 then min(x.discipline_id::text)::uuid end as discipline_id
          from public.procurement_receipts x where x.org_id = v_org and x.procurement_id = pr.id and i.po_id is not null and x.po_id = i.po_id
      ) gr on true
      left join lateral (
        select case when bool_and(x.work_order_id is not null) and count(distinct x.work_order_id) = 1 then min(x.work_order_id::text)::uuid end as work_order_id,
               case when count(distinct x.discipline_id) = 1 then min(x.discipline_id::text)::uuid end as discipline_id
          from public.purchase_requests x where x.org_id = v_org and x.procurement_id = pr.id
      ) rq on true
  ), bill_totals as materialized (
    select b.procurement_id, case when count(*) filter (where b.cost is null) > 0 then null else sum(b.cost) end as cost
      from bill_amounts b group by b.procurement_id
  ), remainders as materialized (
    select pr.id, pr.place, pr.paid, pr.currency, coalesce(pr.code, pr.title) as reference,
           case when pr.paid is null then null when bt.procurement_id is not null and bt.cost is null then pr.paid
                else pr.paid - coalesce(bt.cost, 0) end as cost,
           case when bt.procurement_id is not null and bt.cost is null then null else docs.work_order_id end as work_order_id,
           case when bt.procurement_id is not null and bt.cost is null then null else docs.discipline_id end as discipline_id
      from purchase pr left join bill_totals bt on bt.procurement_id = pr.id
      left join lateral (
        select case when bool_and(d.work_order_id is not null) and count(distinct d.work_order_id) = 1 then min(d.work_order_id::text)::uuid end as work_order_id,
               case when count(distinct d.discipline_id) = 1 then min(d.discipline_id::text)::uuid end as discipline_id
          from (
            select po.work_order_id, po.discipline_id from public.purchase_orders po
             where po.org_id = v_org and po.procurement_id = pr.id
            union all
            select gr.work_order_id, gr.discipline_id from public.procurement_receipts gr
             where gr.org_id = v_org and gr.procurement_id = pr.id
            union all
            select rq.work_order_id, rq.discipline_id from public.purchase_requests rq
             where rq.org_id = v_org and rq.procurement_id = pr.id
               and not exists (select 1 from public.purchase_orders po where po.org_id = v_org and po.procurement_id = pr.id)
               and not exists (select 1 from public.procurement_receipts gr where gr.org_id = v_org and gr.procurement_id = pr.id)
          ) d
      ) docs on true
  ), bills as (
    select array_agg(b.id order by b.place), array_agg(b.procurement_id order by b.place), array_agg(b.work_order_id order by b.place), array_agg(b.discipline_id order by b.place), array_agg(b.invoice_date order by b.place), array_agg(b.vi_number order by b.place), array_agg(b.bill_currency order by b.place), array_agg(b.cost order by b.place)
      from bill_amounts b
  ), rests as (
    select array_agg(r.id order by r.place), array_agg(r.work_order_id order by r.place), array_agg(r.discipline_id order by r.place), array_agg(r.reference order by r.place), array_agg(r.currency order by r.place), array_agg(r.cost order by r.place)
      from remainders r
  )
  select bills.*, rests.* into b_id, b_purchase, b_order, b_discipline, b_day, b_number, b_currency, b_cost,
         r_id, r_order, r_discipline, r_reference, r_currency, r_cost
    from bills cross join rests;

  -- 3309: per claim, what a purchase carries that counts in a work order of the project
  select array_agg(x.claim_id), array_agg(x.amount) into w_claim, w_amount from (
    select o.claim_id, sum(o.amount) as amount
      from public.claim_lines_in_work_order_cost(p_project_id,
             array(select b.id from unnest(b_id, b_order, b_cost) b(id, work_order_id, cost) where b.work_order_id is not null and b.cost is distinct from 0         -- mut:link_wo_none mut:link_wo_bill
                   union all select s.record_id from unnest(s_record, s_order, s_amount) s(record_id, work_order_id, amount) where s.work_order_id is not null and s.amount is distinct from 0),         -- mut:link_wo_stock_none
             array(select r.id from unnest(r_id, r_order, r_cost) r(id, work_order_id, cost) where r.work_order_id is not null and r.cost is distinct from 0)) o      -- mut:link_wo_balance
     group by o.claim_id) x;
  -- 3309: and what a purchase carries that counts in project cost
  select array_agg(x.claim_id), array_agg(x.amount) into j_claim, j_amount from (
    select o.claim_id, sum(o.amount) as amount from public.claim_lines_in_project_cost(array[p_project_id]) o group by o.claim_id) x;
  end if;

  return query
  with bill_amounts as (
    select * from unnest(b_id, b_purchase, b_order, b_discipline, b_day, b_number, b_currency, b_cost)
           as b(id, procurement_id, work_order_id, discipline_id, invoice_date, vi_number, bill_currency, cost)
  ), remainders as (
    select * from unnest(r_id, r_order, r_discipline, r_reference, r_currency, r_cost)
           as r(id, work_order_id, discipline_id, reference, currency, cost)
  ), on_orders as (
    select * from unnest(w_claim, w_amount) as w(claim_id, amount)
  ), in_project as (
    select * from unnest(j_claim, j_amount) as j(claim_id, amount)
  ), rate_entries as (
    select e.id, e.work_order_id, e.discipline_id, e.work_date, e.quantity, e.unit,
           v.id as setting_id, date_trunc('month', e.work_date)::date as month,
           e.quantity * case when e.kind = 'standby' then coalesce(v.standby_rate, 0) else v.work_rate end as raw_cost
      from public.equipment_settings_effective(v_org, null) v
      join public.equipment_usage_entries e on e.org_id = v_org and e.asset_id = v.asset_id
        and e.project_id = p_project_id and e.status = 'Approved' and e.archived_at is null
        and e.work_date between v.window_from and v.window_to and e.unit = v.rate_unit
     where v.basis = 'hire_rate'
       and v_currency = (select default_currency from public.organizations where id = v_org)
       and exists (select 1 from jsonb_array_elements(p_categories) c
                    where c->>'category' = v.charge_category::text and (c->>'mapped')::boolean)
  ), rate_grouped as (
    select e.*, sum(e.raw_cost) over (partition by e.setting_id, e.month) as group_raw,
           round(sum(e.raw_cost) over (partition by e.setting_id, e.month), 2) as group_total
      from rate_entries e
  ), rate_shares as (
    select e.*, case when e.raw_cost is null then null when e.group_raw > 0 then e.group_total * 100 * e.raw_cost / e.group_raw else 0 end as exact_cents
      from rate_grouped e
  ), rate_ranked as (
    select e.*, floor(e.exact_cents) as whole_cents,
           row_number() over (partition by e.setting_id, e.month order by e.exact_cents - floor(e.exact_cents) desc, e.id) as remainder_rank,
           sum(floor(e.exact_cents)) over (partition by e.setting_id, e.month) as floor_total
      from rate_shares e
  ), rate_allocated as (
    select e.*, (e.whole_cents + case when e.remainder_rank <= e.group_total * 100 - e.floor_total then 1 else 0 end) / 100 as cost
      from rate_ranked e
  ), equipment as (
    select e.id, e.work_order_id, e.discipline_id, e.work_date, e.quantity, e.unit,
           case when v_currency = (select default_currency from public.organizations where id = v_org)
                then sum(e.cost) end as cost
      from rate_allocated e
     group by e.id, e.work_order_id, e.discipline_id, e.work_date, e.quantity, e.unit
  ), claim_rows as (
    -- 1263 (#2732, DD-SCWO-4): expense claims that NAME a work order. An unattributed claim adds no line and keeps its
    -- existing treatment. Approved or Paid counts at its amount; in PMO mode it is added to the project figure (it is not
    -- in the PMO-mode actual), in ledger mode only once its approval posting is pushed (so the ledger is never counted twice).
    select c.id, c.work_order_id, c.discipline_id, coalesce((select min(l.expense_date) from public.expense_claim_lines l where l.claim_id = c.id and l.org_id = c.org_id), public.native_org_date(c.org_id, c.created_at)) as on_date,
           c.claim_number, c.currency, c.amount, c.status = 'Paid' as paid,
           c.status in ('Approved', 'Paid') and (not v_erp or exists (
             select 1 from public.expense_posting_erp_mirror m
              where m.org_id = v_org and m.claim_id = c.id and m.posting = 'approval' and m.push_state = 'pushed')) as counted
      from public.expense_claims c
     where c.org_id = v_org and c.project_id = p_project_id and c.kind = 'claim' and c.work_order_id is not null
  ), stock as materialized (
    select * from unnest(s_record, s_order, s_discipline, s_day, s_reference, s_currency, s_amount)
           as s(record_id, work_order_id, discipline_id, occurred_on, reference, currency, amount)
  ), claim_cost as (
    select k.*, k.amount - coalesce(w.amount, 0) as cost, coalesce(w.amount, 0) as on_orders, coalesce(j.amount, 0) as in_project,
           w.amount is not null and w.amount = k.amount as carried
      from claim_rows k left join on_orders w on w.claim_id = k.id left join in_project j on j.claim_id = k.id
     where k.counted
  ), allocated as (
    select 'vendor_bill'::text as source, b.id as record_id, p_project_id as project_id, b.work_order_id, b.discipline_id,
           b.invoice_date as occurred_on, b.vi_number as reference, b.bill_currency as currency, b.cost,
           case when b.cost is null and b.work_order_id is not null then 'unresolved-direct'
                when b.cost is null then 'outside-basis' when b.work_order_id is null then 'unassigned' else 'counted' end::text as reason,
           null::numeric as quantity, null::text as quantity_unit
      from bill_amounts b where not v_erp
    union all
    select 'purchase_balance', r.id, p_project_id, r.work_order_id, r.discipline_id, null::date, r.reference, r.currency, r.cost,
           case when r.work_order_id is null then 'unassigned' else 'counted' end, null::numeric, null::text
      from remainders r where not v_erp and (r.cost is null or r.cost <> 0)
    union all
    select 'equipment_usage', e.id, p_project_id, e.work_order_id, e.discipline_id, e.work_date, null::text, v_currency, e.cost,
           'counted'::text, e.quantity, e.unit
      from equipment e
    union all
    select 'expense_claim', k.id, p_project_id, k.work_order_id, k.discipline_id, k.on_date, k.claim_number, k.currency, k.cost,
           'counted'::text, null::numeric, null::text
      from claim_cost k where not k.carried
    union all
    select 'stock_document',s.record_id,p_project_id,s.work_order_id,s.discipline_id,s.occurred_on,s.reference,s.currency,s.amount,'counted',null::numeric,null::text from stock s
  ), allocated_sum as (
    select case when count(*) filter (where cost is null) > 0 then null else coalesce(sum(cost), 0) end as cost from (
      select a.cost from allocated a where a.reason not in ('unresolved-direct', 'outside-basis') and a.source <> 'expense_claim'
      union all
      -- 3112: v_actual holds the paid claims, so they are allocated, not left over. 3309: an approved claim is beside v_actual, except for the lines whose
      -- purchase is in v_actual without a work order: those take that spending out of the part without a work order.
      select case when v_erp or k.paid then k.cost else k.in_project - k.on_orders end from claim_cost k   -- mut:claims_wo_once mut:link_wo_overlap
    ) x
  )
  select x.source, x.record_id, x.project_id, x.work_order_id, x.discipline_id, x.occurred_on,
         x.reference, x.currency, x.cost::text, x.reason, x.quantity, x.quantity_unit, null::uuid from allocated x
  union all
  select 'project_actuals', p_project_id, p_project_id, null::uuid, null::uuid, null::date, null::text, v_currency,
         case when v_actual is null or a.cost is null then null else (v_actual - a.cost)::text end,
         case when v_erp then 'split-when-custom' else 'unassigned' end, null::numeric, null::text, null::uuid
    from allocated_sum a
   where v_actual is null or a.cost is null or v_actual <> a.cost
  union all
  select u.source, u.record_id, p_project_id, u.work_order_id, u.discipline_id, u.occurred_on, u.reference,
         u.currency, null::text,
         case when u.reason = 'counted' then 'outside-basis' else u.reason end,
         u.quantity, u.quantity_unit, u.person_id
    from unnest(u_source, u_record, u_order, u_discipline, u_day, u_reference, u_currency, u_reason, u_quantity, u_unit, u_person)
         as u(source, record_id, work_order_id, discipline_id, occurred_on, reference, currency, reason, quantity, quantity_unit, person_id)
   where not exists (select 1 from allocated a where a.source = u.source and a.record_id = u.record_id)
  union all
  select 'expense_claim', k.id, p_project_id, k.work_order_id, k.discipline_id, k.on_date, k.claim_number, k.currency,
         null::text, 'not-posted', null::numeric, null::text, null::uuid
    from claim_rows k where not k.counted
  union all
  select 'expense_claim', k.id, p_project_id, k.work_order_id, k.discipline_id, k.on_date, k.claim_number, k.currency,
         null::text,
         -- The four roles read the cost of every work order. An engineer does not, so the reason must not tell them of a hidden purchase.
         case when public.auth_role() in ('Admin', 'Executive', 'Finance', 'Project Manager') or not exists (
                select 1 from public.expense_claim_lines l
                 where l.claim_id = k.id and l.org_id = v_org and l.procurement_id is not null
                   and not exists (select 1 from public.procurements_masked m where m.id = l.procurement_id)                                        -- the purchases that the reader can open
                   and not exists (select 1 from bill_amounts b where b.procurement_id = l.procurement_id and b.cost is distinct from 0
                                      and b.work_order_id in (select public.actor_engineer_work_orders()))                                           -- mut:link_hidden_bill
                   and not exists (select 1 from remainders r where r.id = l.procurement_id and r.cost is distinct from 0
                                      and r.work_order_id in (select public.actor_engineer_work_orders())))                                          -- mut:link_hidden_balance
              then 'counted-with-purchase' else 'outside-basis' end,                                                                                 -- mut:link_hidden_reason
         null::numeric, null::text, null::uuid
    from claim_cost k where k.carried                                                                      -- mut:link_wo_shown
  union all
  select 'other_revenue', md5(p_project_id::text || ':' || coalesce(w.currency, '?'))::uuid,
         p_project_id, null::uuid, null::uuid, null::date, null::text, w.currency,
         case when count(*) filter (where w.net is null or w.recovery is null
                   or w.net::text in ('NaN', 'Infinity', '-Infinity')
                   or w.recovery::text in ('NaN', 'Infinity', '-Infinity')) > 0 then null
              else sum(w.net + w.recovery)::text end,
         'other-revenue', null::numeric, null::text, null::uuid
    from public.sales_invoice_work_billed w
    join public.sales_invoices i on i.id = w.id and i.org_id = w.org_id
   where i.org_id = v_org and i.project_id = p_project_id and i.billing_kind = 'other'
     and i.status in ('Submitted', 'Unpaid', 'Paid') and coalesce(i.erp_docstatus, 1) <> 2
     and i.erp_cancelled_at is null and i.paired_erp_invoice_id is null and not w.is_down_payment
   group by w.currency;
end $function$;
