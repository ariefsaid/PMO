begin;
select no_plan();
-- #3249: the Orders tab's money panels in ONE read. Every section is compared to the query the panel itself issues — the
-- table select it already makes, or the function/view it already calls — never to a copy of this function's expression.
-- The four sections the earlier suite could only see empty (disciplines, revenue settings, the revenue plan, the daily
-- target) carry fixture data here, and the roles the panel's own reads refuse are proven refused.
--
-- Fixtures: the seed organisation's Admin (…a5), PM (…a2), Finance (…a3) and Engineer (…a4); a second project in the same
-- organisation (so a dropped project filter is visible); a Project Manager who does not manage the project; a Project
-- Manager holding a non-PM job role; a light field account; and a second organisation.
insert into organizations (id, name, discipline_profit_enabled)
  values ('29570000-0000-0000-0000-000000000002', 'WP Org B', true);
update organizations set discipline_profit_enabled = true where id = '00000000-0000-0000-0000-000000000001';
insert into auth.users (id, email) values
  ('29570000-0000-0000-0000-0000000000b1', 'wp-b-admin@example.com'),
  ('29570000-0000-0000-0000-0000000000b2', 'wp-keyed-pm@example.com'),
  ('29570000-0000-0000-0000-0000000000b3', 'wp-other-pm@example.com'),
  ('29570000-0000-0000-0000-0000000000b4', 'wp-field@example.com'),
  ('29570000-0000-0000-0000-0000000000b5', 'wp-control-pm@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('29570000-0000-0000-0000-0000000000b1', '29570000-0000-0000-0000-000000000002', 'B Admin', 'wp-b-admin@example.com', 'Admin', 'active', null),
  ('29570000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-000000000001', 'Planner PM', 'wp-keyed-pm@example.com', 'Project Manager', 'active', 'planner'),
  ('29570000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-000000000001', 'Other PM', 'wp-other-pm@example.com', 'Project Manager', 'active', null),
  ('29570000-0000-0000-0000-0000000000b4', '00000000-0000-0000-0000-000000000001', 'Field User', 'wp-field@example.com', 'Engineer', 'active', 'field_user'),
  ('29570000-0000-0000-0000-0000000000b5', '00000000-0000-0000-0000-000000000001', 'Control PM', 'wp-control-pm@example.com', 'Project Manager', 'active', 'project_control_manager');
insert into projects (id, org_id, name, status, currency, project_manager_id) values
  ('29570000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000001', 'WP Project A', 'Ongoing Project', 'USD', '00000000-0000-0000-0000-0000000000a2'),
  ('29570000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-000000000001', 'WP Project A2', 'Ongoing Project', 'USD', '00000000-0000-0000-0000-0000000000a2'),
  ('29570000-0000-0000-0000-0000000000c2', '29570000-0000-0000-0000-000000000002', 'WP Project B', 'Ongoing Project', 'USD', '29570000-0000-0000-0000-0000000000b1');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('29570000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-000000000001', '29570000-0000-0000-0000-0000000000c1', 'WP WO A', 'Issued', 1000, 'exclusive', 0),
  ('29570000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-000000000001', '29570000-0000-0000-0000-0000000000c3', 'WP WO A2', 'Issued', 1000, 'exclusive', 0),
  ('29570000-0000-0000-0000-0000000000e2', '29570000-0000-0000-0000-000000000002', '29570000-0000-0000-0000-0000000000c2', 'WP WO B', 'Issued', 1000, 'exclusive', 0);
insert into work_order_plan_lines (id, org_id, project_id, work_order_id, kind, value) values
  ('29570000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000001', '29570000-0000-0000-0000-0000000000c1', '29570000-0000-0000-0000-0000000000e1', 'direct_budget', 500),
  ('29570000-0000-0000-0000-000000000023', '00000000-0000-0000-0000-000000000001', '29570000-0000-0000-0000-0000000000c3', '29570000-0000-0000-0000-0000000000e3', 'direct_budget', 250),
  ('29570000-0000-0000-0000-000000000022', '29570000-0000-0000-0000-000000000002', '29570000-0000-0000-0000-0000000000c2', '29570000-0000-0000-0000-0000000000e2', 'direct_budget', 500);
insert into project_shared_cost_splits (org_id, project_id, work_order_id, percent) values
  ('00000000-0000-0000-0000-000000000001', '29570000-0000-0000-0000-0000000000c1', '29570000-0000-0000-0000-0000000000e1', 100),
  ('00000000-0000-0000-0000-000000000001', '29570000-0000-0000-0000-0000000000c3', '29570000-0000-0000-0000-0000000000e3', 50);

-- The discipline list has data now: two live org-A rows (names chosen so the database's order and the screen's
-- localeCompare order agree), one archived org-A row (must stay out), one org-B row (must stay out).
insert into cost_disciplines (id, org_id, code, name, archived_at) values
  ('29570000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-000000000001', 'CIV', 'Alpha', null),
  ('29570000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-000000000001', 'MEC', 'Bravo', null),
  ('29570000-0000-0000-0000-0000000000d3', '00000000-0000-0000-0000-000000000001', 'ARC', 'Aardvark', now()),
  ('29570000-0000-0000-0000-0000000000d4', '29570000-0000-0000-0000-000000000002', 'B', 'Another Org', null);

-- The revenue settings and one dated plan row: the revenue plan and the daily target now answer with figures.
-- The weekday set is deliberately not Monday-to-Friday, so a null projection of it cannot pass as the setting.
insert into org_revenue_plan_settings (org_id, enabled, working_weekdays) values
  ('00000000-0000-0000-0000-000000000001', true, array[1,2,3]::smallint[]),
  ('29570000-0000-0000-0000-000000000002', true, array[1,2,3,4,5]::smallint[])
on conflict (org_id) do update set enabled = excluded.enabled, working_weekdays = excluded.working_weekdays;
insert into work_order_revenue_plan (org_id, project_id, work_order_id, plan_date, amount)
  select '00000000-0000-0000-0000-000000000001', '29570000-0000-0000-0000-0000000000c1', '29570000-0000-0000-0000-0000000000e1',
         date_trunc('month', public.wrp_org_today('00000000-0000-0000-0000-000000000001'))::date, 1000;

-- ── the oracle: each section as the panel's own read returns it ────────────────────────────────────────────────
-- A table select is the FE's repository read (`eq('project_id')`, `.is('archived_at', null)`) plus the wire projection
-- its parser consumes; an RPC/view section calls the same object the panel calls. The filters are the READ's, not the
-- bundle's, so a changed filter in the bundle cannot ride along. Since 3040/3042 the plan read selects category_id, so
-- the page can tell a category portion from the direct budget total.
create function pg_temp.panel_reads(p_project uuid) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'workOrders', (select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'wo_number', w.wo_number, 'title', w.title,
        'status', w.status, 'currency', w.currency) order by w.id), '[]'::jsonb)
      from public.work_orders w where w.project_id = p_project),
    'billing', (select coalesce(jsonb_agg(to_jsonb(b) order by b.work_order_id), '[]'::jsonb)
      from public.work_order_billing b where b.project_id = p_project),
    'costAmounts', (select coalesce(jsonb_agg(to_jsonb(c) order by c.record_id, c.source), '[]'::jsonb)
      from public.work_order_cost_amounts(p_project) c),
    'planLines', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'work_order_id', x.work_order_id,
        'section_id', x.section_id, 'discipline_id', x.discipline_id, 'category_id', x.category_id, 'kind', x.kind,
        'value', x.value::text, 'note', x.note)
        order by x.id), '[]'::jsonb)
      from public.work_order_plan_lines x where x.project_id = p_project),
    'sharedSplit', (select coalesce(jsonb_agg(jsonb_build_object('work_order_id', s.work_order_id, 'percent', s.percent)
        order by s.work_order_id), '[]'::jsonb)
      from public.project_shared_cost_splits s where s.project_id = p_project),
    'finances', public.get_project_finances(p_project),
    'disciplines', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'code', d.code, 'name', d.name)
        order by d.name, d.code), '[]'::jsonb)
      from public.cost_disciplines d where d.archived_at is null),
    'disciplineRevenue', (select coalesce(jsonb_agg(to_jsonb(r) order by r.discipline_id), '[]'::jsonb)
      from public.project_discipline_revenue(p_project) r),
    'earnedBilled', (select coalesce(jsonb_agg(to_jsonb(r) order by r.work_order_id), '[]'::jsonb)
      from public.project_work_order_earned_billed(p_project) r),
    'disciplineProfitEnabled', public.get_org_discipline_profit_enabled(),
    'revenueSettings', (select jsonb_build_object('enabled', s.enabled, 'working_weekdays', s.working_weekdays)
      from public.org_revenue_plan_settings s where s.org_id = public.auth_org_id()),
    'revenuePlan', public.project_revenue_plan_vs_actual(p_project, null),
    'dailyTarget', public.project_daily_target_vs_actual(p_project, null)
  );
$$;
grant execute on function pg_temp.panel_reads(uuid) to authenticated;

set local role authenticated;

-- ── Admin: every section equals the read its panel issues ────────────────────────────────────────────────────────
set local request.jwt.claims='{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}';
select is(public.project_work_order_panels('29570000-0000-0000-0000-0000000000c1', true, true, true),
  pg_temp.panel_reads('29570000-0000-0000-0000-0000000000c1'),
  'AC-PERF-3249-A Admin: every section equals the panel''s own read');

-- Fixed expectations for the fixture, so a filter that both the bundle and the oracle share would still be caught by a
-- changed result. These are the four sections the earlier suite only ever saw empty.
select is(jsonb_array_length(public.project_work_order_panels('29570000-0000-0000-0000-0000000000c1', true, true, true)->'workOrders'), 1,
  'AC-PERF-3249-A: only this project''s work order is in the section');
select is((public.project_work_order_panels('29570000-0000-0000-0000-0000000000c1', true, true, true)->'workOrders'->0->>'id'),
  '29570000-0000-0000-0000-0000000000e1', 'AC-PERF-3249-A: the work order is WP WO A');
select is(jsonb_array_length(public.project_work_order_panels('29570000-0000-0000-0000-0000000000c1', true, true, true)->'planLines'), 1,
  'AC-PERF-3249-A: only this project''s plan line is in the section');
select is(public.project_work_order_panels('29570000-0000-0000-0000-0000000000c1', true, true, true)->'sharedSplit',
  jsonb_build_array(jsonb_build_object('work_order_id', '29570000-0000-0000-0000-0000000000e1', 'percent', 100)),
  'AC-PERF-3249-A: the shared split is this project''s one row');
select is(public.project_work_order_panels('29570000-0000-0000-0000-0000000000c1', true, true, true)->'disciplines',
  jsonb_build_array(
    jsonb_build_object('id', '29570000-0000-0000-0000-0000000000d1', 'code', 'CIV', 'name', 'Alpha'),
    jsonb_build_object('id', '29570000-0000-0000-0000-0000000000d2', 'code', 'MEC', 'name', 'Bravo')),
  'AC-PERF-3249-A: the discipline list is the caller''s own live list, in name order');
select is(public.project_work_order_panels('29570000-0000-0000-0000-0000000000c1', true, true, true)->'revenueSettings',
  '{"enabled":true,"working_weekdays":[1,2,3]}'::jsonb,
  'AC-PERF-3249-A: the revenue settings are the caller''s own row, weekdays included');
select is(public.project_work_order_panels('29570000-0000-0000-0000-0000000000c1', true, true, true)->'revenuePlan'->'rows'->0->>'plan_total',
  '1000', 'AC-PERF-3249-A: the revenue plan carries the fixture plan total');
select is(public.project_work_order_panels('29570000-0000-0000-0000-0000000000c1', true, true, true)->'revenuePlan'->'rows'->0->>'has_plan',
  'true', 'AC-PERF-3249-A: the revenue plan row knows it has a plan');
select is(public.project_work_order_panels('29570000-0000-0000-0000-0000000000c1', true, true, true)->'revenuePlan'->'totals'->0->>'plan_total',
  '1000', 'AC-PERF-3249-A: the revenue plan totals the plan');
select is(public.project_work_order_panels('29570000-0000-0000-0000-0000000000c1', true, true, true)->'dailyTarget'->'rows'->0->>'month_target',
  '1000', 'AC-PERF-3249-A: the daily target carries the fixture month target');
select is(public.project_work_order_panels('29570000-0000-0000-0000-0000000000c1', true, true, true)->'dailyTarget'->'rows'->0->>'has_target',
  'true', 'AC-PERF-3249-A: the daily target row knows it has a target');
select is(public.project_work_order_panels('29570000-0000-0000-0000-0000000000c1', true, true, true)->'disciplineProfitEnabled', 'true'::jsonb,
  'AC-PERF-3249-A: the discipline-profit switch is the organisation''s');
select is(jsonb_array_length(public.project_work_order_panels('29570000-0000-0000-0000-0000000000c1', true, true, true)->'earnedBilled'), 1,
  'AC-PERF-3249-A: every issued work order has an earned-versus-billed row');
select is(public.project_work_order_panels('29570000-0000-0000-0000-0000000000c1', true, true, true)->'earnedBilled'->0->>'work_order_id',
  '29570000-0000-0000-0000-0000000000e1', 'AC-PERF-3249-A: the earned-versus-billed row is WP WO A');

-- ── the flags skip exactly the sections they name ───────────────────────────────────────────────────────────────
select is(public.project_work_order_panels('29570000-0000-0000-0000-0000000000c1', false, false, false),
  jsonb_build_object(
    'workOrders', null, 'billing', null, 'costAmounts', null, 'planLines', null, 'sharedSplit', null, 'finances', null,
    'disciplines', null, 'disciplineRevenue', null, 'earnedBilled', null,
    'disciplineProfitEnabled', public.get_org_discipline_profit_enabled(),
    'revenueSettings', null, 'revenuePlan', null, 'dailyTarget', null),
  'AC-PERF-3249-B: flags off answer every flagged section as null and keep the organisation switch');
select is(public.project_work_order_panels('29570000-0000-0000-0000-0000000000c1', true, false, false)->'disciplines', 'null'::jsonb,
  'AC-PERF-3249-B: cost only does not read the disciplines');
select is(public.project_work_order_panels('29570000-0000-0000-0000-0000000000c1', false, false, true)->'revenuePlan',
  public.project_revenue_plan_vs_actual('29570000-0000-0000-0000-0000000000c1', null),
  'AC-PERF-3249-B: revenue only still answers the revenue plan the panel reads');

-- ── the other money roles read the same sections ───────────────────────────────────────────────────────────────
set local request.jwt.claims='{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(public.project_work_order_panels('29570000-0000-0000-0000-0000000000c1', true, true, true),
  pg_temp.panel_reads('29570000-0000-0000-0000-0000000000c1'),
  'AC-PERF-3249-A PM own project: every section equals the panel''s own read');
set local request.jwt.claims='{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select is(public.project_work_order_panels('29570000-0000-0000-0000-0000000000c1', true, true, true),
  pg_temp.panel_reads('29570000-0000-0000-0000-0000000000c1'),
  'AC-PERF-3249-A Finance: every section equals the panel''s own read');

-- ── the roles the separate reads refuse are refused by the bundle, not given a partial payload ──────────────────
set local request.jwt.claims='{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
select throws_ok($$select public.project_work_order_panels('29570000-0000-0000-0000-0000000000c1', true, true, true)$$,
  '42501', null, 'AC-PERF-3249-C Engineer: the cost amounts refuse the engineer, so the bundle refuses too');
select throws_ok($$select public.project_work_order_panels('29570000-0000-0000-0000-0000000000c1', true, false, false)$$,
  '42501', null, 'AC-PERF-3249-C Engineer: the cost section on its own is refused too, not merely the revenue lane');
set local request.jwt.claims='{"sub":"29570000-0000-0000-0000-0000000000b4","role":"authenticated"}';
select throws_ok($$select public.project_work_order_panels('29570000-0000-0000-0000-0000000000c1', true, true, true)$$,
  '42501', null, 'AC-PERF-3249-C light field account: refused, never a zero');
set local request.jwt.claims='{"sub":"29570000-0000-0000-0000-0000000000b3","role":"authenticated"}';
select throws_ok($$select public.project_work_order_panels('29570000-0000-0000-0000-0000000000c1', true, true, true)$$,
  'P0002', null, 'AC-PERF-3249-C Project Manager on a project they do not manage: refused by get_project_finances');
set local request.jwt.claims='{"sub":"29570000-0000-0000-0000-0000000000b2","role":"authenticated"}';
select throws_ok($$select public.project_work_order_panels('29570000-0000-0000-0000-0000000000c1', true, true, true)$$,
  '42501', null, 'AC-PERF-3249-C Project Manager holding the planner job role: the revenue reads refuse it');

-- The project-control-manager job role may see revenue (1041), so that PM reads the whole bundle.
set local request.jwt.claims='{"sub":"29570000-0000-0000-0000-0000000000b5","role":"authenticated"}';
select is(public.project_work_order_panels('29570000-0000-0000-0000-0000000000c1', true, true, true),
  pg_temp.panel_reads('29570000-0000-0000-0000-0000000000c1'),
  'AC-PERF-3249-A PM holding project_control_manager: every section equals the panel''s own read');

-- ── tenancy: a foreign project is refused by name, the caller's own project reads ───────────────────────────────
set local request.jwt.claims='{"sub":"29570000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select throws_ok($$select public.project_work_order_panels('29570000-0000-0000-0000-0000000000c1', true, true, true)$$,
  'P0002', null, 'AC-PERF-3249-C another organisation: a foreign project is refused, never emptied');
select is(public.project_work_order_panels('29570000-0000-0000-0000-0000000000c2', true, true, true),
  pg_temp.panel_reads('29570000-0000-0000-0000-0000000000c2'),
  'AC-PERF-3249-A another organisation: its own project equals the panel''s own read');
reset role;

-- ── the function's own guard, grant and volatility ─────────────────────────────────────────────────────────────
select is((select prosecdef from pg_proc where oid = 'public.project_work_order_panels(uuid,boolean,boolean,boolean)'::regprocedure),
  false, 'AC-PERF-3249-D security invoker');
select is((select provolatile from pg_proc where oid = 'public.project_work_order_panels(uuid,boolean,boolean,boolean)'::regprocedure),
  's', 'AC-PERF-3249-D stable');
select is((select proconfig from pg_proc where oid = 'public.project_work_order_panels(uuid,boolean,boolean,boolean)'::regprocedure),
  array['search_path=pg_catalog, public, pg_temp'], 'AC-PERF-3249-D pinned search path');
select ok(has_function_privilege('authenticated', 'public.project_work_order_panels(uuid,boolean,boolean,boolean)', 'execute'),
  'AC-PERF-3249-D authenticated may execute');
select ok(not has_function_privilege('anon', 'public.project_work_order_panels(uuid,boolean,boolean,boolean)', 'execute'),
  'AC-PERF-3249-D anon may not execute');
select ok(not exists (
  select 1 from pg_proc p cross join lateral aclexplode(p.proacl) a
   where p.oid = 'public.project_work_order_panels(uuid,boolean,boolean,boolean)'::regprocedure and a.grantee = 0),
  'AC-PERF-3249-D no grant to PUBLIC');
set local role anon;
select throws_ok($$select public.project_work_order_panels('29570000-0000-0000-0000-0000000000c1', true, true, true)$$,
  '42501', null, 'AC-PERF-3249-D Anonymous is refused at the function, not only inside a table read');
reset role;

-- ── #3643: pin the function calls made by one panels read ──────────────────────────────────────────────────────
-- The panels read calls project finances once directly, and unrounded cost amounts calls it once more for actuals.
-- Transaction statistics count both the direct and nested calls, so the expected total is two.
-- The billing view is no function. The billing section reads it with the caller's rights, and earned versus billed reads
-- it again inside its own definer function, with every billing line. Merging the two would change how earned versus
-- billed is defined, so that second read stays. The last two tests pin it at two reads: each body names the view once,
-- and earned versus billed runs once.
set local track_functions = 'all';
create function pg_temp.calls(p text) returns bigint language sql as $$
  select coalesce(sum(calls), 0)::bigint from pg_stat_xact_user_functions where schemaname = 'public' and funcname = p $$;
create function pg_temp.runs_during_panels(p_sub uuid) returns jsonb language plpgsql as $$
declare
  names constant text[] := array['get_project_finances', 'work_order_cost_amounts', 'project_work_order_earned_billed'];
  before jsonb := (select jsonb_object_agg(n, pg_temp.calls(n)) from unnest(names) n);
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_sub, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.project_work_order_panels('29570000-0000-0000-0000-0000000000c1', true, true, true);
  execute 'reset role';
  return (select jsonb_object_agg(n, pg_temp.calls(n) - (before->>n)::bigint) from unnest(names) n);
end $$;
select is(pg_temp.runs_during_panels('00000000-0000-0000-0000-0000000000a3'),
  '{"get_project_finances": 2, "work_order_cost_amounts": 1, "project_work_order_earned_billed": 1}'::jsonb,
  '#3643 Finance: one panels read includes one direct and one nested finances call');
select is(pg_temp.runs_during_panels('00000000-0000-0000-0000-0000000000a2'),
  '{"get_project_finances": 2, "work_order_cost_amounts": 1, "project_work_order_earned_billed": 1}'::jsonb,
  '#3643 PM own project: one panels read includes one direct and one nested finances call');
select is((select regexp_count(prosrc, 'public\.get_project_finances\M') from pg_proc
  where oid = 'public.project_work_order_panels(uuid,boolean,boolean,boolean)'::regprocedure), 1,
  '#3643: the panels function calls project finances once directly');
select is((select regexp_count(prosrc, 'public\.get_project_finances\M') from pg_proc
  where oid = 'public.work_order_cost_amounts_unrounded(uuid)'::regprocedure), 1,
  '#3643: the unrounded cost amounts function calls project finances once');
select is((select regexp_count(prosrc, 'public\.work_order_billing\M') from pg_proc
  where oid = 'public.project_work_order_panels(uuid,boolean,boolean,boolean)'::regprocedure), 1,
  '#3643: the panels read names the billing view once, in its billing section');
select is((select regexp_count(prosrc, 'public\.work_order_billing\M') from pg_proc
  where oid = 'public.project_work_order_earned_billed(uuid)'::regprocedure), 1,
  '#3643: earned versus billed names the billing view once');
select * from finish();
rollback;
