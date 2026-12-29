-- 3161 (#3038): the "who may approve" lists did some of their work twice.
-- 1. With an accounting system, the budget positions read each project's actuals by category to add them up, and spend_route_project_figures_core
--    then read the same actuals again. The body of project_budget_positions moves to project_budget_positions_with_actuals, which on request also
--    returns the rows it already holds, by category. project_budget_positions gives the same columns from it, so there is still one definition of the figures.
-- 2. The claim list asked for each site cash claim, several times, whether the caller holds approval authority. It now asks once, and works out
--    each claim's site cash exception once.
-- Same rows, amounts, refusals and access as before (3161_approval_routes_actuals_once.test.sql). The new function runs with the caller's own row rules
-- and grants, like project_budget_positions. Rollback: rollback/3161_approval_routes_actuals_once_down.sql.
-- drops: get_expense_claim_approval_routes(uuid[]) | "), base as (" | the same check, asked once per statement
-- drops: get_expense_claim_approval_routes(uuid[]) | "(c.imprest_float_id is not null and public.holds_spend_approval_authority(public.auth_role())" | the same check, asked once per statement
-- drops: project_budget_positions(uuid[]) | "with caller as materialized (" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "select public.auth_org_id() as org_id," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "public.auth_role()::text as role," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "public.is_active_member() as active_member," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "public.org_reads_erp_ledger() as uses_erp" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "), projects as materialized (" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "select p.id, p.org_id, p.status::text as status, p.archived_at, p.currency as project_currency," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "o.default_currency as org_currency," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "case when c.uses_erp then coalesce(" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "(select m.attrs->>'currency'" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "from public.external_master_records m" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "where m.org_id = p.org_id and m.external_tier = 'odoo' and m.kind = 'company'" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "and m.tombstoned_at is null and m.attrs->>'currency' ~ '^[A-Z]{3}$'" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "order by m.active desc, m.external_id limit 1)," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "o.default_currency)" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "else p.currency end as currency," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "c.uses_erp" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "from public.projects p" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "join caller c on c.org_id = p.org_id" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "join public.organizations o on o.id = p.org_id" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "where c.active_member" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "and c.role = any(array['Admin','Executive','Project Manager','Finance']::text[])" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "and (p_project_ids is null or p.id = any(p_project_ids))" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "), active_versions as (" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "select distinct on (v.project_id) v.id, v.project_id, v.org_id, v.currency" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "from public.budget_versions v" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "join projects p on p.id = v.project_id and p.org_id = v.org_id" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "where v.status = 'Active'" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "order by v.project_id, v.version desc, v.created_at desc, v.id desc" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "), active_budgets as (" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "select v.project_id," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "v.currency as budget_currency," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "case when count(li.id) filter (" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "where li.id is not null" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "and (li.budgeted_amount is null" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "or li.budgeted_amount::text in ('NaN','Infinity','-Infinity'))" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | ") > 0 then null::numeric" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "else coalesce(sum(li.budgeted_amount) filter (" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "where li.id is not null" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "and li.budgeted_amount::text not in ('NaN','Infinity','-Infinity')" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "), 0::numeric)" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "end as active_budget_amount" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "from active_versions v" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "left join public.budget_line_items li" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "on li.budget_version_id = v.id and li.org_id = v.org_id" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "group by v.project_id, v.currency" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "), pmo_positions as materialized (" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "select pp.project_id, pp.spent, pp.spent_complete, pp.committed, pp.committed_complete" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "from public.project_pmo_positions(" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "(select coalesce(array_agg(p.id), '{}'::uuid[]) from projects p)" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | ") pp" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "where exists (select 1 from projects p where not p.uses_erp)" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "), erp_enabled as materialized (" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "select true as enabled from projects p where p.uses_erp limit 1" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "), erp_per_project as materialized (" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "select coalesce(cardinality(p_project_ids) <= 10, false) as yes" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "), erp_actual_rows as materialized (" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "select a.project_id, a.mapped, a.actuals_to_date, a.equipment_charge_to_date" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "from erp_enabled e" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "cross join lateral public.project_mapped_actuals_all(null) a" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "join projects p on p.id = a.project_id and p.uses_erp" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "where not (select yes from erp_per_project)" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "union all" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "select p.id, a.mapped, a.actuals_to_date, a.equipment_charge_to_date" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "from erp_enabled e" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "cross join projects p" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "cross join lateral public.project_mapped_actuals(p.id, null) a" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "where p.uses_erp and (select yes from erp_per_project)" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "), erp_charge_rows as materialized (" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "select c.project_id, c.n, c.amount" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "from erp_enabled e" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "cross join lateral public.equipment_charge_org_actuals(null) c" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "join projects p on p.id = c.project_id and p.uses_erp" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "where not (select yes from erp_per_project)" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "union all" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "select p.id, c.n, c.amount" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "from erp_enabled e" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "cross join projects p" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "cross join lateral public.equipment_charge_project_actuals(p.id, null) c" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "where p.uses_erp and (select yes from erp_per_project)" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "), erp_charges as (" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "select c.project_id," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "sum(c.n)::bigint as charge_count," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "case when count(*) filter (where c.amount is null" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "or c.amount::text in ('NaN','Infinity','-Infinity')) > 0 then null::numeric" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "else sum(c.amount) end as charge_amount" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "from erp_charge_rows c" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "group by c.project_id" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "), erp_ledger_readings as materialized (" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "select distinct s.project_id" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "from erp_enabled e" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "cross join lateral (" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "select latest.snapshot_id" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "from public.erp_actuals_snapshot latest" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "where latest.org_id = (select org_id from caller)" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "order by latest.created_at desc, latest.id desc" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "limit 1" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | ") generation" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "join public.erp_actuals_snapshot s" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "on s.org_id = (select org_id from caller) and s.snapshot_id = generation.snapshot_id" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "join projects p on p.id = s.project_id and p.uses_erp" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "), erp_actuals as (" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "select a.project_id," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "case when count(*) filter (where a.mapped) = 0" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "or count(*) filter (where a.mapped and (" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "a.actuals_to_date is null" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "or a.actuals_to_date::text in ('NaN','Infinity','-Infinity')" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | ")) > 0" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "or bool_or(l.project_id is not null) is not true" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "or (coalesce(max(c.charge_count), 0) > 0" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "and (max(c.charge_amount) is null or p.org_currency is distinct from p.currency))" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "then null::numeric" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "else sum(a.actuals_to_date) filter (where a.mapped)" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "- coalesce(sum(a.equipment_charge_to_date) filter (where a.mapped), 0::numeric)" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "+ coalesce(max(c.charge_amount), 0::numeric)" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "end as actual" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "from erp_actual_rows a" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "join projects p on p.id = a.project_id and p.uses_erp" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "left join erp_ledger_readings l on l.project_id = a.project_id" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "left join erp_charges c on c.project_id = a.project_id" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "group by a.project_id, p.org_currency, p.currency" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "), gathered as (" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "select p.id as project_id, p.uses_erp, p.currency, p.status, p.archived_at, p.project_currency," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "null::text as budget_currency, null::numeric as active_budget_amount," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "null::numeric as spent, null::numeric as committed, null::boolean as spent_complete, null::boolean as committed_complete," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "null::numeric as actual" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "from projects p" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "union all" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "select b.project_id, null, null, null, null, null, b.budget_currency, b.active_budget_amount, null, null, null, null, null from active_budgets b" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "union all" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "select pp.project_id, null, null, null, null, null, null, null, pp.spent, pp.committed, pp.spent_complete, pp.committed_complete, null" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "from pmo_positions pp" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "union all" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "select ea.project_id, null, null, null, null, null, null, null, null, null, null, null, ea.actual from erp_actuals ea" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "), project_facts as (" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "select f.project_id, bool_or(f.uses_erp) as uses_erp, max(f.currency) as currency, max(f.status) as status," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "max(f.archived_at) as archived_at, max(f.project_currency) as project_currency, max(f.budget_currency) as budget_currency," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "max(f.active_budget_amount) as active_budget_amount, max(f.spent) as spent, max(f.committed) as committed," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "bool_or(f.spent_complete) as spent_complete, bool_or(f.committed_complete) as committed_complete, max(f.actual) as actual" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "from gathered f" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "group by f.project_id" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "), source_positions as (" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "select p.project_id," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "case when p.uses_erp then 'erp' else 'pmo' end as ledger_basis," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "p.currency," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "p.budget_currency," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "p.active_budget_amount," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "case when p.uses_erp then p.actual else p.spent end as spent," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "case when p.uses_erp then null::numeric" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "when p.committed_complete then p.committed" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "else null::numeric end as open_commitment," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "case when p.uses_erp then p.actual" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "when p.spent_complete and p.spent is not null" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "and p.committed_complete and p.committed is not null" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "then p.spent + p.committed" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "else null::numeric end as consumption," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "p.status," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "p.archived_at," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "p.project_currency," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "(p.currency is not null and p.currency = p.project_currency" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "and p.budget_currency is not null and p.budget_currency = p.project_currency) as currencies_match" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "from project_facts p" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "), ratios as (" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "select s.*," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "s.consumption is not null as complete," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "case when s.consumption is not null and s.active_budget_amount > 0 and s.currencies_match" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "then s.consumption / s.active_budget_amount end as used_ratio," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "(s.archived_at is null and s.status = any(public.active_delivery_project_statuses())) as risk_eligible" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "from source_positions s" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | ")" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "select r.project_id," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "r.ledger_basis," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "r.currency," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "r.budget_currency," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "r.active_budget_amount::text," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "r.spent::text," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "r.open_commitment::text," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "r.consumption::text," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "r.complete," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "r.used_ratio::text," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "case when r.used_ratio is null then null::text else round(r.used_ratio * 100)::text end as used_percent," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "case when r.used_ratio is null then null::text else (r.consumption - r.active_budget_amount)::text end as consumption_variance," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "r.risk_eligible," | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "case when not r.risk_eligible then false" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "when r.used_ratio is null then null" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "else r.used_ratio >= 0.9 end as at_risk" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | "from ratios r" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: project_budget_positions(uuid[]) | ";" | the body moved unchanged to project_budget_positions_with_actuals, which this function now reads
-- drops: spend_route_project_figures_core(uuid[]) | "select pp.* from public.project_budget_positions(p_project_ids) pp where (select ok from g)" | the ledger actuals by category now come with the budget positions, from the same single read
-- drops: spend_route_project_figures_core(uuid[]) | "), erp_rows as materialized (" | the ledger actuals by category now come with the budget positions, from the same single read
-- drops: spend_route_project_figures_core(uuid[]) | "select a.project_id, a.category, a.mapped, a.actuals_to_date" | the ledger actuals by category now come with the budget positions, from the same single read
-- drops: spend_route_project_figures_core(uuid[]) | "from (select 1 where exists (select 1 from pos where pos.ledger_basis = 'erp')) one" | the ledger actuals by category now come with the budget positions, from the same single read
-- drops: spend_route_project_figures_core(uuid[]) | "cross join lateral public.project_mapped_actuals_all(null) a" | the ledger actuals by category now come with the budget positions, from the same single read
-- drops: spend_route_project_figures_core(uuid[]) | "where a.project_id in (select pos.project_id from pos where pos.ledger_basis = 'erp')" | the ledger actuals by category now come with the budget positions, from the same single read
-- drops: spend_route_project_figures_core(uuid[]) | "and (select count(*) from pos where pos.ledger_basis = 'erp') > 10" | the ledger actuals by category now come with the budget positions, from the same single read
-- drops: spend_route_project_figures_core(uuid[]) | "union all" | the ledger actuals by category now come with the budget positions, from the same single read
-- drops: spend_route_project_figures_core(uuid[]) | "select pos.project_id, a.category, a.mapped, a.actuals_to_date" | the ledger actuals by category now come with the budget positions, from the same single read
-- drops: spend_route_project_figures_core(uuid[]) | "from pos" | the ledger actuals by category now come with the budget positions, from the same single read
-- drops: spend_route_project_figures_core(uuid[]) | "cross join lateral public.project_mapped_actuals(pos.project_id, null) a" | the ledger actuals by category now come with the budget positions, from the same single read
-- drops: spend_route_project_figures_core(uuid[]) | "where pos.ledger_basis = 'erp' and (select count(*) from pos where pos.ledger_basis = 'erp') <= 10" | the ledger actuals by category now come with the budget positions, from the same single read
-- drops: spend_route_project_figures_core(uuid[]) | "), erp_rec as materialized (" | the ledger actuals by category now come with the budget positions, from the same single read
-- drops: spend_route_project_figures_core(uuid[]) | "select r.project_id," | the ledger actuals by category now come with the budget positions, from the same single read
-- drops: spend_route_project_figures_core(uuid[]) | "jsonb_object_agg(r.category::text, jsonb_build_object('mapped', r.mapped, 'amount', r.actuals_to_date)) as by_category" | the ledger actuals by category now come with the budget positions, from the same single read
-- drops: spend_route_project_figures_core(uuid[]) | "from erp_rows r" | the ledger actuals by category now come with the budget positions, from the same single read
-- drops: spend_route_project_figures_core(uuid[]) | "group by r.project_id" | the ledger actuals by category now come with the budget positions, from the same single read
-- drops: spend_route_project_figures_core(uuid[]) | "'recorded', coalesce(er.by_category, rec.by_category, '{}'::jsonb))" | the ledger actuals by category now come with the budget positions, from the same single read
-- drops: spend_route_project_figures_core(uuid[]) | "left join erp_rec er on er.project_id = pp.project_id" | the ledger actuals by category now come with the budget positions, from the same single read

CREATE FUNCTION public.project_budget_positions_with_actuals(p_project_ids uuid[], p_by_category boolean)
 RETURNS TABLE(project_id uuid, ledger_basis text, currency text, budget_currency text, active_budget_amount text, spent text, open_commitment text, consumption text, complete boolean, used_ratio text, used_percent text, consumption_variance text, risk_eligible boolean, at_risk boolean, actuals_by_category jsonb)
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
    select a.project_id, a.category, a.mapped, a.actuals_to_date, a.equipment_charge_to_date
      from erp_enabled e
      cross join lateral public.project_mapped_actuals_all(null) a
      join projects p on p.id = a.project_id and p.uses_erp
     where not (select yes from erp_per_project)
    union all
    select p.id, a.category, a.mapped, a.actuals_to_date, a.equipment_charge_to_date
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
  ), erp_by_category as (                          -- 3161: the same rows by category, for the approval routes   -- mut:actuals_by_category
    select a.project_id,
           jsonb_object_agg(a.category::text, jsonb_build_object('mapped', a.mapped, 'amount', a.actuals_to_date)) as by_category
      from erp_actual_rows a
     where p_by_category
     group by a.project_id
  ), gathered as (                                 -- one row per project from each source, then one total: no list is joined to another
    select p.id as project_id, p.uses_erp, p.currency, p.status, p.archived_at, p.project_currency,
           null::text as budget_currency, null::numeric as active_budget_amount,
           null::numeric as spent, null::numeric as committed, null::boolean as spent_complete, null::boolean as committed_complete,
           null::numeric as actual, null::jsonb as by_category
      from projects p
    union all
    select b.project_id, null, null, null, null, null, b.budget_currency, b.active_budget_amount, null, null, null, null, null, null from active_budgets b
    union all
    select pp.project_id, null, null, null, null, null, null, null, pp.spent, pp.committed, pp.spent_complete, pp.committed_complete, null, null
      from pmo_positions pp
    union all
    select ea.project_id, null, null, null, null, null, null, null, null, null, null, null, ea.actual, null from erp_actuals ea
    union all
    select ec.project_id, null, null, null, null, null, null, null, null, null, null, null, null, ec.by_category from erp_by_category ec
  ), project_facts as (
    select f.project_id, bool_or(f.uses_erp) as uses_erp, max(f.currency) as currency, max(f.status) as status,
           max(f.archived_at) as archived_at, max(f.project_currency) as project_currency, max(f.budget_currency) as budget_currency,
           max(f.active_budget_amount) as active_budget_amount, max(f.spent) as spent, max(f.committed) as committed,
           bool_or(f.spent_complete) as spent_complete, bool_or(f.committed_complete) as committed_complete, max(f.actual) as actual,
           (array_agg(f.by_category) filter (where f.by_category is not null))[1] as by_category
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
           p.by_category,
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
              else r.used_ratio >= 0.9 end as at_risk,
         r.by_category
    from ratios r
  ;
end $function$;

revoke all on function public.project_budget_positions_with_actuals(uuid[], boolean) from public, anon;
grant execute on function public.project_budget_positions_with_actuals(uuid[], boolean) to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.project_budget_positions(p_project_ids uuid[] DEFAULT NULL::uuid[])
 RETURNS TABLE(project_id uuid, ledger_basis text, currency text, budget_currency text, active_budget_amount text, spent text, open_commitment text, consumption text, complete boolean, used_ratio text, used_percent text, consumption_variance text, risk_eligible boolean, at_risk boolean)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_catalog'
AS $function$
#variable_conflict use_column
begin
  return query
  select w.project_id, w.ledger_basis, w.currency, w.budget_currency, w.active_budget_amount, w.spent, w.open_commitment,
         w.consumption, w.complete, w.used_ratio, w.used_percent, w.consumption_variance, w.risk_eligible, w.at_risk
    from public.project_budget_positions_with_actuals(p_project_ids, false) w;
end $function$;

CREATE OR REPLACE FUNCTION public.spend_route_project_figures_core(p_project_ids uuid[])
 RETURNS TABLE(project_id uuid, figures jsonb)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
begin
  return query
  with g as materialized (
    select public.is_active_member() and public.holds_spend_approval_authority(public.auth_role()) as ok
  ), pos as materialized (
    select pp.* from public.project_budget_positions_with_actuals(p_project_ids, true) pp where (select ok from g)
  )
  select pp.project_id,
         jsonb_build_object(
           'basis', pp.ledger_basis,
           'ledger_currency', pp.currency,
           'budget_currency', pp.budget_currency,
           'proj_budget', pp.active_budget_amount::numeric,
           'proj_spent', pp.spent::numeric + cl.amount,
           'proj_open', case when pp.ledger_basis = 'erp' then cs.open else pp.open_commitment::numeric end,
           'proj_reserved', rs.reserved,
           'proj_foreign', coalesce(cs.foreign_amount, false) or rs.foreign_amount or cl.foreign_amount,
           'recorded', coalesce(pp.actuals_by_category, rec.by_category, '{}'::jsonb))
    from pos pp
    left join lateral (
      select coalesce(sum(c.amount) filter (where c.currency = pp.budget_currency), 0) as open,
             coalesce(bool_or(c.currency is distinct from pp.budget_currency and c.amount <> 0), false) as foreign_amount
        from public.project_committed_spend(pp.project_id) c
       where pp.ledger_basis = 'erp') cs on true
    cross join lateral (
      select coalesce(sum(greatest(0, pr.total_value,
                    coalesce((select sum(i.amount) from public.procurement_items i where i.procurement_id = pr.id), 0)))
                    filter (where pr.currency = pp.budget_currency), 0) as reserved,
             coalesce(bool_or(pr.currency is distinct from pp.budget_currency), false) as foreign_amount
        from public.procurements pr
       where pr.org_id = (select public.auth_org_id()) and pr.project_id = pp.project_id
         and pr.status in ('Approved','Vendor Quoted','Quote Selected')) rs
    cross join lateral (
      select coalesce(sum(greatest(0, c.amount)) filter (where c.currency = pp.budget_currency
                       and (pp.ledger_basis = 'erp' or c.status = 'Approved')), 0) as amount,   -- 3112: a paid claim is in pp.spent already   -- mut:claims_project_once
             coalesce(bool_or(c.currency is distinct from pp.budget_currency), false) as foreign_amount
        from public.expense_claims c
       where c.org_id = (select public.auth_org_id()) and c.project_id = pp.project_id
         and c.kind = 'claim' and c.status in ('Approved','Paid')
         and not (pp.ledger_basis = 'erp' and exists (
           select 1 from public.expense_posting_erp_mirror m
            where m.claim_id = c.id and m.posting = 'approval' and m.push_state = 'pushed'
              and m.erp_cancelled_at is null and coalesce(m.erp_docstatus, 1) <> 2))) cl
    left join lateral (
      select jsonb_object_agg(a.category::text, jsonb_build_object('mapped', a.mapped, 'amount', a.actuals_to_date)) as by_category
        from public.project_finance_actuals(pp.project_id) a
       where pp.ledger_basis = 'pmo' and a.category is not null) rec on true
  ;
end $function$;

CREATE OR REPLACE FUNCTION public.get_expense_claim_approval_routes(p_ids uuid[])
 RETURNS TABLE(claim_id uuid, route text, reason text, approvers jsonb, request_amount numeric, line_budget numeric, line_used numeric, is_exception boolean)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
begin
  return query
  with cl as materialized (
    select c.id, c.org_id, c.claimant_id, c.project_id, c.budget_category, c.amount, c.currency, c.submitted_at,
           c.imprest_float_id, c.imprest_month
      from public.expense_claims c
     where c.id = any (p_ids) and c.status = 'Submitted'
  ), pids as materialized (
    select array(select distinct x.project_id from cl x
                  where x.project_id is not null and x.budget_category is not null and x.amount >= 0
                    -- The route reads the figures only against an Active budget; without one the reason is no_active_budget.
                    and exists (select 1 from public.budget_versions v
                                 where v.org_id = x.org_id and v.project_id = x.project_id and v.status = 'Active')) as ids
  ), pj as materialized (
    select f.project_id, f.figures from pids, public.spend_approval_project_figures(pids.ids) f
  ), lf as materialized (
    select l.project_id, l.category, l.figures from pids, public.spend_approval_line_figures(pids.ids) l
  ), base as materialized (                         -- 3161: read once; the final list names exc several times
    select c.id, c.org_id, c.claimant_id, c.amount, r.route as p_route, r.reason, r.approver_ids, r.line_budget, r.line_used,
           r.stand_ins,                                                                                       -- 2910
           (c.imprest_float_id is not null and (select public.holds_spend_approval_authority(public.auth_role()))   -- 3161: asked once   -- mut:authority_once
            and c.amount > public.imprest_remaining(c.imprest_float_id, c.imprest_month, c.budget_category)) as exc,
           (select pl.approved_by from public.imprest_plans pl
             where pl.float_id = c.imprest_float_id and pl.month = c.imprest_month and pl.status = 'Approved') as plan_by
      from cl c
      left join pj on pj.project_id = c.project_id
      left join lf on lf.project_id = c.project_id and lf.category = c.budget_category
      cross join lateral public.spend_approval_route_from_figures(
             c.org_id, c.project_id, c.budget_category, c.amount, c.currency,
             c.claimant_id, nullif(auth.uid(), c.claimant_id), c.submitted_at,
             case when pj.project_id is not null and c.budget_category is not null and c.amount >= 0
                  then pj.figures || coalesce(lf.figures, '{"other_used":0,"foreign":false}'::jsonb)
                  else '{}'::jsonb end, null::uuid) r),
  routed as (
    select b.*, case when b.exc then s.ids else b.approver_ids end as ids
      from base b
      left join lateral (
        select coalesce(array_agg(sa.profile_id order by sa.profile_id) filter (
                 where sa.profile_id is distinct from b.claimant_id and sa.profile_id is distinct from b.plan_by
                   and pf.status = 'active' and pf.org_id = b.org_id and public.holds_spend_approval_authority(pf.role)), '{}') as ids
          from public.spend_approvers sa join public.profiles pf on pf.id = sa.profile_id
         where sa.org_id = b.org_id and sa.project_id is null) s on b.exc)
  select b.id,
         case when not b.exc then b.p_route when cardinality(b.ids) > 0 then 'org' else 'admin' end,
         b.reason,
         coalesce((select jsonb_agg((jsonb_build_object('id', pf.id, 'full_name', pf.full_name)
                            || case when b.exc then '{}'::jsonb else public.spend_route_stood_for(b.stand_ins, pf.id) end)
                           order by pf.full_name)
                     from public.profiles pf where pf.id = any (b.ids)), '[]'::jsonb),
         b.amount, b.line_budget, b.line_used, b.exc
    from routed b
  ;
end $function$;
