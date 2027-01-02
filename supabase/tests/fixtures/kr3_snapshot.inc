-- kr3_snapshot.inc: asks every reader of project cost for its figures and keeps them in kr3_actual, one row for each figure.
-- Load kr3_seed.inc first. Used by 3222_kr3_no_change.test.sql and by scripts/kr3-snapshot.sh.
--   * A table reader gives named columns, never `select *`. The cost rows inside a JSON answer keep the same named columns.
--     A later change can therefore add a column without a difference here.
--   * JSON is flattened to path and value. A list takes the identity of its rows as path where they have one, so row order does not count.
--   * Numbers stay as text with their scale. An empty value gives no row: a figure that appears or disappears is still a difference.
--   * Times of reading are left out. No random id and no "today" is in the seed.
create temp table kr3_actual (org text, reader text, as_role text, item text, value text);

create function pg_temp.kr3_flat(p_path text, p_value jsonb) returns table (item text, value text) language plpgsql stable as $$
declare v_key text; v_named boolean;
begin
  case jsonb_typeof(p_value)
  when 'object' then
    if p_value = '{}' then return query select p_path, '{}'; end if;
    return query select f.* from jsonb_each(p_value) e
      cross join lateral pg_temp.kr3_flat(p_path || '/' || e.key, case when e.key = 'money' then pg_temp.kr3_money(e.value) else e.value end) f
     where e.key not in ('as_of', 'actual_as_of', 'recorded_as_of', 'created_at', 'updated_at', 'activated_at', 'last_update');
  when 'array' then
    if p_value = '[]' then return query select p_path, '[]'; end if;
    -- the first identity that names every row once
    select k into v_key from unnest(array['id', 'record_id', 'work_order_id', 'workOrderId', 'project_id', 'category', 'status', 'kind', 'currency']) with ordinality u(k, n)
     where (select count(*) = count(e ->> k) and count(*) = count(distinct e ->> k) from jsonb_array_elements(p_value) e where jsonb_typeof(e) = 'object')
       and jsonb_typeof(p_value -> 0) = 'object'
     order by n limit 1;
    return query select f.* from jsonb_array_elements(p_value) with ordinality e(v, n)
      cross join lateral pg_temp.kr3_flat(p_path || '/' || coalesce(e.v ->> v_key, '#' || e.n), e.v) f;
  when 'null' then return;
  else return query select p_path, p_value #>> '{}';
  end case;
end $$;
-- The cost rows that project_plan_actual_sources copies whole: only the columns of today.
create function pg_temp.kr3_money(p_money jsonb) returns jsonb language sql immutable as $$
  select case when jsonb_typeof(p_money -> 'data') = 'array' then jsonb_build_object('data', (
    select coalesce(jsonb_agg((select jsonb_object_agg(c, r -> c) from unnest(array['source', 'record_id', 'project_id', 'work_order_id', 'discipline_id',
             'occurred_on', 'reference', 'currency', 'amount', 'reason', 'quantity', 'quantity_unit', 'person_id', 'labour_class_id']) c) order by r ->> 'record_id', r ->> 'source'), '[]')
      from jsonb_array_elements(p_money -> 'data') r)) else p_money end $$;

-- Runs one reader as the signed-in person. The query gives (path, answer as jsonb); p_arg is $1.
-- p_server: the reader has no right for a signed-in person, so the database owner runs it with that person's claims.
create function pg_temp.kr3_read(p_org int, p_role text, p_reader text, p_sql text, p_arg text default null, p_server boolean default false) returns void language plpgsql as $$
declare v_rows jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.kid(p_org, case p_role when 'admin' then 'a1' else 'a4' end), 'role', 'authenticated')::text, true);
  if not p_server then perform set_config('role', 'authenticated', true); end if;
  execute 'select coalesce(jsonb_agg(jsonb_build_array(q.path, q.answer)), ''[]'') from (' || p_sql || ') q(path, answer)' into v_rows using p_arg::uuid;
  perform set_config('role', 'none', true);
  insert into kr3_actual
    select 'K' || p_org, p_reader, p_role, regexp_replace(f.item, '3222000[123]-0000-0000-0000-0*', '', 'g'), regexp_replace(f.value, '3222000[123]-0000-0000-0000-0*', '', 'g')
      from jsonb_array_elements(v_rows) r cross join lateral pg_temp.kr3_flat(r ->> 0, r -> 1) f;
end $$;

do $$
declare
  k int; p text; w text; v_ids text;
  c_positions constant text := $q$ 'spent', x.spent, 'spent_complete', x.spent_complete, 'committed', x.committed, 'committed_complete', x.committed_complete $q$;
  c_comparison constant text := $q$ 'budget_total', x.budget_total, 'recorded', x.recorded, 'mapped', x.mapped, 'has_ledger', x.has_ledger, 'remaining', x.remaining, 'percent_used', x.percent_used $q$;
  c_budget constant text := $q$ 'ledger_basis', x.ledger_basis, 'currency', x.currency, 'budget_currency', x.budget_currency, 'active_budget_amount', x.active_budget_amount, 'spent', x.spent,
    'open_commitment', x.open_commitment, 'consumption', x.consumption, 'complete', x.complete, 'used_ratio', x.used_ratio, 'used_percent', x.used_percent,
    'consumption_variance', x.consumption_variance, 'risk_eligible', x.risk_eligible, 'at_risk', x.at_risk $q$;
  -- A cost row that is a group has no record: its path is the work order, the discipline, the class and the reason.
  c_cost constant text := $q$ concat_ws('/', x.source, x.record_id, x.work_order_id, x.discipline_id, x.labour_class_id, x.reason), jsonb_build_object('occurred_on', x.occurred_on, 'reference', x.reference,
    'currency', x.currency, 'amount', x.amount, 'quantity', x.quantity, 'quantity_unit', x.quantity_unit, 'person_id', x.person_id) $q$;
begin
  for k in 1..3 loop
    v_ids := format('array[%L,%L,%L,%L]::uuid[]', pg_temp.kid(k, 'c1'), pg_temp.kid(k, 'c2'), pg_temp.kid(k, 'c3'), pg_temp.kid(k, 'c4'));

    -- One project at a time.
    foreach p in array array['c1', 'c2', 'c3', 'c4'] loop
      perform pg_temp.kr3_read(k, 'admin', v.reader, v.q, pg_temp.kid(k, p)::text, v.server) from (values
        ('project_finance_actuals', $q$ select $1 || '/' || x.category, jsonb_build_object('mapped', x.mapped, 'has_rows', x.has_rows, 'actuals_to_date', x.actuals_to_date, 'source_sum', x.source_sum,
            'tagged_to_date', x.tagged_to_date, 'attributed_to_date', x.attributed_to_date, 'equipment_charge_to_date', x.equipment_charge_to_date) from project_finance_actuals($1) x $q$, false),
        ('project_pmo_spent_position', $q$ select $1::text, jsonb_build_object('amount', x.amount, 'complete', x.complete) from project_pmo_spent_position($1) x $q$, false),
        ('project_pmo_paid_by_category', $q$ select $1 || '/all/' || x.category, jsonb_build_object('amount', x.amount, 'n', x.n) from project_pmo_paid_by_category($1) x $q$, false),
        ('project_pmo_paid_by_category', $q$ select $1 || '/2026-2027/' || x.category, jsonb_build_object('amount', x.amount, 'n', x.n) from project_pmo_paid_by_category($1, '2026-04-01', '2027-03-31') x $q$, false),
        ('get_project_finances', $q$ select $1::text, get_project_finances($1) $q$, false),
        ('get_budget_comparison', $q$ select $1 || '/all/' || x.category, jsonb_build_object( $q$ || c_comparison || $q$ ) from get_budget_comparison($1) x $q$, false),
        ('get_budget_comparison', $q$ select $1 || '/2026-2027/' || x.category, jsonb_build_object( $q$ || c_comparison || $q$ ) from get_budget_comparison($1, '2026-2027') x $q$, false),
        ('get_budget_projection', $q$ select $1 || '/2026-2027/' || x.category, jsonb_build_object('pmo_budget_amount', x.pmo_budget_amount, 'attribution_known', x.attribution_known, 'actuals_to_date', x.actuals_to_date,
            'pmo_etc', x.pmo_etc, 'projected_final_cost', x.projected_final_cost, 'projected_variance', x.projected_variance, 'projected_utilization', x.projected_utilization)
            from get_budget_projection($1, '2026-2027') x $q$, false),
        ('get_project_overview_read', $q$ select $1::text, jsonb_build_object('finances', x.finances, 'billing', x.billing, 'committed_spend', x.committed_spend, 'budget_positions', x.budget_positions,
            'reads_erp_ledger', x.reads_erp_ledger) from get_project_overview_read($1, true, true, true) x $q$, false),
        ('work_order_cost_amounts', $q$ select $q$ || c_cost || $q$ from work_order_cost_amounts($1) x order by 1 $q$, false),
        ('work_order_cost_amounts_unrounded', $q$ select $q$ || replace(c_cost, 'x.labour_class_id, ', '') || $q$ from work_order_cost_amounts_unrounded($1) x order by 1 $q$, true),
        ('get_work_order_performance', $q$ select $1::text, get_work_order_performance($1, '2026-06-30') $q$, false)
      ) v(reader, q, server);

      perform pg_temp.kr3_read(k, 'pm', v.reader, v.q, pg_temp.kid(k, p)::text) from (values
        ('get_project_finances', $q$ select $1::text, get_project_finances($1) $q$),
        ('get_budget_comparison', $q$ select $1 || '/all/' || x.category, jsonb_build_object( $q$ || c_comparison || $q$ ) from get_budget_comparison($1) x $q$),
        ('get_budget_comparison', $q$ select $1 || '/2026-2027/' || x.category, jsonb_build_object( $q$ || c_comparison || $q$ ) from get_budget_comparison($1, '2026-2027') x $q$),
        -- without the timesheet rows: their grouping changes on purpose
        ('work_order_cost_amounts', $q$ select $q$ || c_cost || $q$ from work_order_cost_amounts($1) x where x.source <> 'timesheet_entry' order by 1 $q$)
      ) v(reader, q);
    end loop;

    -- One work order at a time.
    foreach w in array array['e1', 'e2', 'e3', 'e4'] loop
      perform pg_temp.kr3_read(k, 'admin', 'work_order_cost_left_out', 'select $1::text, work_order_cost_left_out($1)', pg_temp.kid(k, w)::text);
      perform pg_temp.kr3_read(k, 'admin', 'work_order_cost_category_rollup', 'select $1::text, work_order_cost_category_rollup($1)', pg_temp.kid(k, w)::text);
    end loop;

    -- All four projects, or the whole organisation.
    perform pg_temp.kr3_read(k, v.as_role, v.reader, replace(v.q, '$ids', v_ids)) from (values
      ('admin', 'project_pmo_positions', 'select x.project_id::text, jsonb_build_object(' || c_positions || ') from project_pmo_positions($ids) x'),
      ('pm', 'project_pmo_positions', 'select x.project_id::text, jsonb_build_object(' || c_positions || ') from project_pmo_positions($ids) x'),
      ('admin', 'project_budget_positions', 'select x.project_id::text, jsonb_build_object(' || c_budget || ') from project_budget_positions($ids) x'),
      ('admin', 'project_budget_positions_with_actuals', 'select x.project_id::text, jsonb_build_object(' || c_budget || $q$, 'actuals_by_category', x.actuals_by_category) from project_budget_positions_with_actuals($ids, true) x $q$),
      ('admin', 'get_projects_money_collection', $q$ select x.project_id::text, jsonb_build_object('actuals', x.actuals, 'ledger_basis', x.ledger_basis, 'active_budget_amount', x.active_budget_amount,
          'active_budget_currency', x.active_budget_currency, 'has_active_budget', x.has_active_budget) from get_projects_money_collection($ids) x $q$),
      ('admin', 'project_list_health', $q$ select 'all', project_list_health() $q$),
      ('admin', 'project_list_money_availability', $q$ select x.project_id::text, jsonb_build_object('has_budget', x.has_budget, 'has_actual', x.has_actual, 'restricted', x.restricted) from project_list_money_availability($ids) x $q$),
      ('admin', 'get_executive_dashboard', $q$ select 'all', get_executive_dashboard()::jsonb $q$),
      ('admin', 'get_pm_dashboard_projects', $q$ select 'all', get_pm_dashboard_projects()::jsonb $q$),
      -- it lists the projects the caller manages: none for the Admin, so the Project Manager asks too
      ('pm', 'get_pm_dashboard_projects', $q$ select 'all', get_pm_dashboard_projects()::jsonb $q$),
      ('admin', 'spend_route_project_figures_core', 'select x.project_id::text, x.figures from spend_route_project_figures_core($ids) x'),
      ('admin', 'spend_approval_project_figures', 'select x.project_id::text, x.figures from spend_approval_project_figures($ids) x'),
      ('admin', 'spend_approval_line_figures', $q$ select x.project_id || '/' || x.category, x.figures from spend_approval_line_figures($ids) x $q$),
      ('admin', 'project_plan_actual_sources', 'select x.project_id::text, x.sources from project_plan_actual_sources($ids) x'),
      ('admin', 'management_pack_earned_billed', $q$ select 'all', management_pack_earned_billed() $q$),
      ('admin', 'work_order_dashboard_costs', $q$ select 'all', work_order_dashboard_costs($ids) $q$),
      ('admin', 'get_finance_budget_review', $q$ select 'all', get_finance_budget_review()::jsonb $q$)
    ) v(as_role, reader, q);
  end loop;
end $$;
select set_config('request.jwt.claims', '', true);
