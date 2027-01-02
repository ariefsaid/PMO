-- The budget positions need less memory on a database connection (#3778). Reading one project kept about 15 MB (20 MB without an accounting system).
-- One statement held the reads of both ledger bases, and its ratio was copied into each column that uses it. PostgreSQL prepared it with 4 MB at once,
-- and after a block of that size the process gives much less memory back. Now: 1. the projects and budgets, 2. only the half of the caller's own
-- ledger basis, 3. the result. The larger steps are prepared for the call and keep no plan. Each of them is constant text with "using".
-- Same rows, amounts, refusals and access as before. The function had no order of its own; the rows now come in the order of the project id.
-- Proof: supabase/tests/3335_approval_routes_memory.test.sql. Rollback: rollback/3335_budget_positions_in_steps_down.sql.
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "return query" | the same read, now a step of its own
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "with caller as materialized (" | the same check runs once, before the first read
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "select public.auth_org_id() as org_id," | the same read, now a step of its own
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "public.auth_role()::text as role," | the same rule, now in the step that reads its rows
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "public.is_active_member() as active_member," | the same check runs once, before the first read
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "public.org_reads_erp_ledger() as uses_erp" | the caller has one ledger basis, so the function branches once and prepares only that half
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "), projects as materialized (" | the same read, now a step of its own
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "select p.id, p.org_id, p.status::text as status, p.archived_at, p.currency as project_currency," | the same read, now a step of its own
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "case when c.uses_erp then coalesce(" | the caller has one ledger basis, so the function branches once and prepares only that half
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "(select m.attrs->>'currency'" | the same rule, now in the step that reads its rows
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "where m.org_id = p.org_id and m.external_tier = 'odoo' and m.kind = 'company'" | the same rule, now in the step that reads its rows
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "order by m.active desc, m.external_id limit 1)," | the same rule, now in the step that reads its rows
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "o.default_currency)" | the same rule, now in the step that reads its rows
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "else p.currency end as currency," | the same rule, now in the step that reads its rows
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "c.uses_erp" | the caller has one ledger basis, so the function branches once and prepares only that half
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "join caller c on c.org_id = p.org_id" | the same check runs once, before the first read
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "where c.active_member" | the same check runs once, before the first read
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "and c.role = any(array['Admin','Executive','Project Manager','Finance']::text[])" | the same check runs once, before the first read
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "and (p_project_ids is null or p.id = any(p_project_ids))" | the same rule, now in the step that reads its rows
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "), active_budgets as (" | the same read, now a step of its own
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "), pmo_positions as materialized (" | the same read, now a step of its own
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "select pp.project_id, pp.spent, pp.spent_complete, pp.committed, pp.committed_complete" | the same read, now a step of its own
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "from public.project_pmo_positions(" | the same read, now a step of its own
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "(select coalesce(array_agg(p.id), '{}'::uuid[]) from projects p)" | the same rule, now in the step that reads its rows
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | ") pp" | the same read, now a step of its own
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "where exists (select 1 from projects p where not p.uses_erp)" | the caller has one ledger basis, so the function branches once and prepares only that half
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "), on_orders as materialized (" | the same read, now a step of its own
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "select o.project_id, o.amount" | the same read, now a step of its own
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "from public.claims_on_open_orders((select coalesce(array_agg(p.id), '{}'::uuid[]) from projects p where not p.uses_erp)) o" | the caller has one ledger basis, so the function branches once and prepares only that half
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "), erp_enabled as materialized (" | the caller has one ledger basis, so the function branches once and prepares only that half
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "select true as enabled from projects p where p.uses_erp limit 1" | the caller has one ledger basis, so the function branches once and prepares only that half
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "), erp_per_project as materialized (" | the same read, now a step of its own
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "select coalesce(cardinality(p_project_ids) <= 10, false) as yes" | the same read, now a step of its own
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "), erp_actual_rows as materialized (" | the same read, now a step of its own
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "from erp_enabled e" | the caller has one ledger basis, so the function branches once and prepares only that half
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "cross join lateral public.project_mapped_actuals_all(null) a" | the same rule, now in the step that reads its rows
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "join projects p on p.id = a.project_id and p.uses_erp" | the caller has one ledger basis, so the function branches once and prepares only that half
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "where not (select yes from erp_per_project)" | the same rule, now in the step that reads its rows
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "from erp_enabled e" | the caller has one ledger basis, so the function branches once and prepares only that half
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "cross join projects p" | the same rule, now in the step that reads its rows
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "cross join lateral public.project_mapped_actuals(p.id, null) a" | the same rule, now in the step that reads its rows
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "where p.uses_erp and (select yes from erp_per_project)" | the caller has one ledger basis, so the function branches once and prepares only that half
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "from erp_enabled e" | the caller has one ledger basis, so the function branches once and prepares only that half
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "cross join lateral public.equipment_charge_org_actuals(null) c" | the same rule, now in the step that reads its rows
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "join projects p on p.id = c.project_id and p.uses_erp" | the caller has one ledger basis, so the function branches once and prepares only that half
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "where not (select yes from erp_per_project)" | the same rule, now in the step that reads its rows
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "from erp_enabled e" | the caller has one ledger basis, so the function branches once and prepares only that half
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "cross join projects p" | the same rule, now in the step that reads its rows
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "cross join lateral public.equipment_charge_project_actuals(p.id, null) c" | the same rule, now in the step that reads its rows
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "where p.uses_erp and (select yes from erp_per_project)" | the caller has one ledger basis, so the function branches once and prepares only that half
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "), erp_ledger_readings as materialized (" | the same read, now a step of its own
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "from erp_enabled e" | the caller has one ledger basis, so the function branches once and prepares only that half
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "cross join lateral (" | the same rule, now in the step that reads its rows
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "select latest.snapshot_id" | the same read, now a step of its own
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "where latest.org_id = (select org_id from caller)" | the same check runs once, before the first read
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "limit 1" | the same rule, now in the step that reads its rows
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | ") generation" | the same read, now a step of its own
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "join public.erp_actuals_snapshot s" | the same read, now a step of its own
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "on s.org_id = (select org_id from caller) and s.snapshot_id = generation.snapshot_id" | the same check runs once, before the first read
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "join projects p on p.id = s.project_id and p.uses_erp" | the caller has one ledger basis, so the function branches once and prepares only that half
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "or bool_or(l.project_id is not null) is not true" | the same rule, now in the step that reads its rows
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "and (max(c.charge_amount) is null or p.org_currency is distinct from p.currency))" | the same rule, now in the step that reads its rows
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "end as actual" | the same rule, now in the step that reads its rows
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "join projects p on p.id = a.project_id and p.uses_erp" | the caller has one ledger basis, so the function branches once and prepares only that half
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "left join erp_ledger_readings l on l.project_id = a.project_id" | the same read, now a step of its own
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "group by a.project_id, p.org_currency, p.currency" | the same rule, now in the step that reads its rows
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "), erp_by_category as (" | the same read, now a step of its own
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "select a.project_id," | the same read, now a step of its own
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "jsonb_object_agg(a.category::text, jsonb_build_object('mapped', a.mapped, 'amount', a.actuals_to_date)) as by_category" | the same rule, now in the step that reads its rows
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "from erp_actual_rows a" | the same read, now a step of its own
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "where p_by_category" | the same rule, now in the step that reads its rows
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "), gathered as (" | the same read, now a step of its own
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "select p.id as project_id, p.uses_erp, p.currency, p.status, p.archived_at, p.project_currency," | the caller has one ledger basis, so the function branches once and prepares only that half
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "null::text as budget_currency, null::numeric as active_budget_amount," | the same rule, now in the step that reads its rows
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "null::numeric as spent, null::numeric as committed, null::boolean as spent_complete, null::boolean as committed_complete," | the same rule, now in the step that reads its rows
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "null::numeric as actual, null::jsonb as by_category" | the same rule, now in the step that reads its rows
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "from projects p" | the same read, now a step of its own
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "union all" | the same read, now a step of its own
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "select b.project_id, null, null, null, null, null, b.budget_currency, b.active_budget_amount, null, null, null, null, null, null from active_budgets b" | the same read, now a step of its own
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "union all" | the same read, now a step of its own
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "select pp.project_id, null, null, null, null, null, null, null, pp.spent, pp.committed, pp.spent_complete, pp.committed_complete, null, null" | the same read, now a step of its own
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "from pmo_positions pp" | the same read, now a step of its own
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "union all" | the same read, now a step of its own
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "select ea.project_id, null, null, null, null, null, null, null, null, null, null, null, ea.actual, null from erp_actuals ea" | the same read, now a step of its own
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "union all" | the same read, now a step of its own
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "select ec.project_id, null, null, null, null, null, null, null, null, null, null, null, null, ec.by_category from erp_by_category ec" | the same read, now a step of its own
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "), project_facts as (" | the same read, now a step of its own
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "select f.project_id, bool_or(f.uses_erp) as uses_erp, max(f.currency) as currency, max(f.status) as status," | the caller has one ledger basis, so the function branches once and prepares only that half
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "max(f.archived_at) as archived_at, max(f.project_currency) as project_currency, max(f.budget_currency) as budget_currency," | the same rule, now in the step that reads its rows
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "max(f.active_budget_amount) as active_budget_amount, max(f.spent) as spent, max(f.committed) as committed," | the same rule, now in the step that reads its rows
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "bool_or(f.spent_complete) as spent_complete, bool_or(f.committed_complete) as committed_complete, max(f.actual) as actual," | the same rule, now in the step that reads its rows
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "(array_agg(f.by_category) filter (where f.by_category is not null))[1] as by_category" | the same rule, now in the step that reads its rows
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "from gathered f" | the same read, now a step of its own
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "group by f.project_id" | the same rule, now in the step that reads its rows
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "), source_positions as (" | the same read, now a step of its own
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "case when p.uses_erp then 'erp' else 'pmo' end as ledger_basis," | the caller has one ledger basis, so the function branches once and prepares only that half
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "case when p.uses_erp then p.actual else p.spent end as spent," | the caller has one ledger basis, so the function branches once and prepares only that half
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "case when p.uses_erp then null::numeric" | the caller has one ledger basis, so the function branches once and prepares only that half
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "when p.committed_complete then p.committed" | the same rule, now in the step that reads its rows
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "case when p.uses_erp then p.actual" | the caller has one ledger basis, so the function branches once and prepares only that half
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "when p.spent_complete and p.spent is not null" | the same rule, now in the step that reads its rows
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "and p.committed_complete and p.committed is not null" | the same rule, now in the step that reads its rows
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "then p.spent + p.committed - coalesce((select sum(o.amount) from on_orders o where o.project_id = p.project_id), 0)" | the same rule, now in the step that reads its rows
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "p.archived_at," | the same rule, now in the step that reads its rows
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "p.by_category," | the same rule, now in the step that reads its rows
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "from project_facts p" | the same read, now a step of its own
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "), ratios as (" | the same read, now a step of its own
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "(s.archived_at is null and s.status = any(public.active_delivery_project_statuses())) as risk_eligible" | the same rule, now in the step that reads its rows
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | ";" | the same read, now a step of its own

create or replace function public.project_budget_positions_with_actuals(p_project_ids uuid[], p_by_category boolean)
 RETURNS TABLE(project_id uuid, ledger_basis text, currency text, budget_currency text, active_budget_amount text, spent text, open_commitment text, consumption text, complete boolean, used_ratio text, used_percent text, consumption_variance text, risk_eligible boolean, at_risk boolean, actuals_by_category jsonb)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_catalog'
AS $function$
#variable_conflict use_column
declare
  v_org uuid := public.auth_org_id();
  v_role text := public.auth_role()::text;
  v_erp boolean := public.org_reads_erp_ledger();
  v_company_currency text;
  v_base jsonb;      -- one row per project: its currencies, status and Active budget
  v_ids uuid[];
  v_read uuid[];     -- with an accounting system: the projects that its last reading holds
  v_sources jsonb;   -- one or more rows per project: what was spent and ordered
begin
  if (public.is_active_member() and v_role = any (array['Admin','Executive','Project Manager','Finance']::text[])) is not true then
    return;   -- mut:positions_role
  end if;

  -- 1. The projects and their budgets.
  if v_erp then
    v_company_currency := (select m.attrs->>'currency'
                             from public.external_master_records m
                            where m.org_id = v_org and m.external_tier = 'odoo' and m.kind = 'company'
                              and m.tombstoned_at is null and m.attrs->>'currency' ~ '^[A-Z]{3}$'
                            order by m.active desc, m.external_id limit 1);
  end if;
  execute $q$
  with projects as materialized (
    select p.id, p.org_id, p.status::text as status, p.archived_at is not null as archived, p.currency as project_currency,
           o.default_currency as org_currency,
           case when $3 then coalesce($4, o.default_currency) else p.currency end as currency
      from public.projects p
      join public.organizations o on o.id = p.org_id
     where p.org_id = $2
       and ($1 is null or p.id = any($1))
  ), active_versions as (
    select distinct on (v.project_id) v.id, v.project_id, v.org_id, v.currency
      from public.budget_versions v
      join projects p on p.id = v.project_id and p.org_id = v.org_id
     where v.status = 'Active'
     order by v.project_id, v.version desc, v.created_at desc, v.id desc
  ), active_budgets as materialized (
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
  )
  select array_agg(p.id order by p.id),
         jsonb_agg(jsonb_build_object('project_id', p.id, 'status', p.status, 'archived', p.archived, 'project_currency', p.project_currency,
           'org_currency', p.org_currency, 'currency', p.currency, 'budget_currency', b.budget_currency, 'active_budget_amount', b.active_budget_amount) order by p.id)
    from projects p left join active_budgets b on b.project_id = p.id
  $q$ into v_ids, v_base using p_project_ids, v_org, v_erp, v_company_currency;
  if v_ids is null then return; end if;

  -- 2. What was spent and ordered: from the documents, or from the accounting system. An organisation has one of the two, so the other is never prepared.
  if not v_erp then   -- mut:positions_one_half
    v_sources := (select jsonb_agg(to_jsonb(pp)) from public.project_pmo_positions(v_ids) pp);
    -- 3306: the paid claims in the spending whose purchase is an open order
    v_sources := coalesce(v_sources, '[]') || coalesce((select jsonb_agg(jsonb_build_object('project_id', o.project_id, 'on_orders', o.amount))
                                                          from public.claims_on_open_orders(v_ids) o), '[]');
  else
    -- ERP actual snapshots contain only populated project readings. With no row for the project,
    -- the current model cannot distinguish an authoritative empty ledger from an absent reading;
    -- treat absence as unknown even when an internal charge has an as-of timestamp.
    v_read := array(
      select distinct s.project_id
        from public.erp_actuals_snapshot s
       where s.org_id = v_org and s.project_id = any (v_ids)
         and s.snapshot_id = (select latest.snapshot_id
                                from public.erp_actuals_snapshot latest
                               where latest.org_id = v_org
                               order by latest.created_at desc, latest.id desc
                               limit 1));
    execute $q$
    -- 2789: a short list (a project page, an approval) reads each asked project's actuals; no list or a long one reads
    -- the organisation once. Same rows either way (2789_project_budget_positions_scoped.test.sql).
    -- ponytail: cutoff 10 sits below where one organisation pass beats per-project passes; tune from measurements.
    with erp_actual_rows as materialized (
      select a.project_id, a.category, a.mapped, a.actuals_to_date, a.equipment_charge_to_date
        from public.project_mapped_actuals_all(null) a
       where not $2 and a.project_id = any ($1)
      union all
      select p.id, a.category, a.mapped, a.actuals_to_date, a.equipment_charge_to_date
        from unnest($1) p(id) cross join lateral public.project_mapped_actuals(p.id, null) a
       where $2
    ), erp_charge_rows as materialized (
      select c.project_id, c.n, c.amount
        from public.equipment_charge_org_actuals(null) c
       where not $2 and c.project_id = any ($1)
      union all
      select p.id, c.n, c.amount
        from unnest($1) p(id) cross join lateral public.equipment_charge_project_actuals(p.id, null) c
       where $2
    ), erp_charges as (
      -- Hire charges are priced in organizations.default_currency; preserve an unknown amount rather than coalescing it.
      select c.project_id,
             sum(c.n)::bigint as charge_count,
             case when count(*) filter (where c.amount is null
                         or c.amount::text in ('NaN','Infinity','-Infinity')) > 0 then null::numeric
                  else sum(c.amount) end as charge_amount
        from erp_charge_rows c
       group by c.project_id
    ), erp_actuals as (
      select a.project_id,
             case when count(*) filter (where a.mapped) = 0
                    or count(*) filter (where a.mapped and (
                         a.actuals_to_date is null
                         or a.actuals_to_date::text in ('NaN','Infinity','-Infinity')
                       )) > 0
                    or (a.project_id = any ($3)) is not true
                    -- Do not relabel an org-currency hire charge as the ERP/company currency.
                    or (coalesce(max(c.charge_count), 0) > 0
                        and (max(c.charge_amount) is null or not $4))
                  then null::numeric
                  -- project_mapped_actuals_all already includes mapped hire charges. Remove those from its subtotal,
                  -- then add all charges once so categories without an ERP account mapping remain in project consumption.
                  else sum(a.actuals_to_date) filter (where a.mapped)
                       - coalesce(sum(a.equipment_charge_to_date) filter (where a.mapped), 0::numeric)
                       + coalesce(max(c.charge_amount), 0::numeric)
             end as actual,
             jsonb_object_agg(a.category::text, jsonb_build_object('mapped', a.mapped, 'amount', a.actuals_to_date)) filter (where $5) as by_category   -- 3161   -- mut:actuals_by_category
        from erp_actual_rows a
        left join erp_charges c on c.project_id = a.project_id
       group by a.project_id
    )
    select jsonb_agg(to_jsonb(e)) from erp_actuals e
    $q$ into v_sources
      using v_ids, coalesce(cardinality(p_project_ids) <= 10, false), v_read,
            v_base->0->>'org_currency' is not distinct from v_base->0->>'currency',   -- one company, so the same pair for every project
            p_by_category;
  end if;

  -- 3. One row per project.
  return query execute $q$
  with sources as materialized (
    select s.project_id, max(s.spent) as spent, max(s.committed) as committed, bool_or(s.spent_complete) as spent_complete,
           bool_or(s.committed_complete) as committed_complete, sum(s.on_orders) as on_orders, max(s.actual) as actual,
           (array_agg(s.by_category) filter (where s.by_category is not null))[1] as by_category
      from jsonb_to_recordset($2) s(project_id uuid, spent numeric, committed numeric, spent_complete boolean, committed_complete boolean,
             on_orders numeric, actual numeric, by_category jsonb)
     group by s.project_id
  ), source_positions as materialized (
    select p.project_id,
           case when $3 then 'erp' else 'pmo' end as ledger_basis,
           p.currency,
           p.budget_currency,
           p.active_budget_amount,
           case when $3 then s.actual else s.spent end as spent,
           case when $3 then null::numeric
                when s.committed_complete then s.committed
                else null::numeric end as open_commitment,
           case when $3 then s.actual
                when s.spent_complete and s.spent is not null
                     and s.committed_complete and s.committed is not null
                  then s.spent + s.committed - coalesce(s.on_orders, 0)
                else null::numeric end as consumption,
           p.status,
           p.archived,
           p.project_currency,
           s.by_category,
           (p.currency is not null and p.currency = p.project_currency
             and p.budget_currency is not null and p.budget_currency = p.project_currency) as currencies_match
      from jsonb_to_recordset($1) p(project_id uuid, status text, archived boolean, project_currency text, currency text, budget_currency text, active_budget_amount numeric)
      left join sources s on s.project_id = p.project_id
  ), ratios as materialized (
    select s.*,
           s.consumption is not null as complete,
           case when s.consumption is not null and s.active_budget_amount > 0 and s.currencies_match
                then s.consumption / s.active_budget_amount end as used_ratio,
           (not s.archived and s.status = any(public.active_delivery_project_statuses())) as risk_eligible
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
   order by r.project_id
  $q$ using v_base, v_sources, v_erp;
end $function$;
