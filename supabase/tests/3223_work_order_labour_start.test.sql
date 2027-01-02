-- 3223_work_order_labour_start.test.sql — the labour rows of a work order, before and from the start date. Migration under test: 3223.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   3223: drop l.early from mut:mask_start ......... 'WLS-003 ...'    3223: drop mut:unassigned_labour ....... 'WLS-004 ...'
--   3223: drop mut:rollup_start or mut:dashboard_start ............................................... 'WLS-006 ...'
--   3223: give project_work_order_panels only the rows that are not before the start date ............ 'WLS-011 ...'
\set pfx 3223
begin;
create extension if not exists pgtap;
select plan(33);
\ir fixtures/322x_labour_seed.inc
update organizations set performance_indices_enabled = true where id = pg_temp.lid('a');
insert into idle_cost_settings (org_id, enabled) values (pg_temp.lid('a'), true) on conflict (org_id) do update set enabled = excluded.enabled;
insert into dsr_idle_reasons (id, org_id, label) values (pg_temp.lid('f01'), pg_temp.lid('a'), 'Waiting');
insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, status, author_id, validated_by, validated_at, submitted_at)
  values (pg_temp.lid('f02'), pg_temp.lid('a'), pg_temp.lid('c1'), pg_temp.lid('e1'), '2026-10-02', 'validated', pg_temp.lid('a4'), pg_temp.lid('a1'), now(), now());
insert into dsr_idle_periods (org_id, report_id, position, minutes, reason_id) values (pg_temp.lid('a'), pg_temp.lid('f02'), 1, 60, pg_temp.lid('f01'));

create function pg_temp.ids(p text) returns text language sql stable as $$
  select string_agg(pg_temp.tail(c.record_id), ' ' order by pg_temp.tail(c.record_id)) from work_order_cost_amounts(pg_temp.lid(p)) c where c.before_start $$;
-- the labour money of a work order of c1 before the start date, and from it on
create function pg_temp.early(w text) returns numeric language sql stable as $$ select coalesce(sum(amount), 0) from pg_temp.ref_lines() where work_order = pg_temp.lid(w) and d < '2026-10-01' $$;
-- Every reader of these rows with its side. 'keeps' holds all labour. 'leaves out' must equal project cost.
create temp table sides (reader text, side text);
insert into sides values
  ('work_order_cost_category_rollup', 'leaves out'), ('work_order_dashboard_costs', 'leaves out'), ('project_orders_table', 'leaves out'), ('project_work_order_panels', 'passes on'),
  ('get_work_order_performance', 'keeps'), ('work_order_performance_from_input', 'keeps'), ('work_order_idle_cost', 'keeps'), ('work_order_idle_cost_from_input', 'keeps'),
  ('work_order_cost_tab_bundle', 'passes on'), ('project_plan_actual_sources', 'passes on'), ('project_plan_actual_sources_read', 'passes on'), ('get_projects_plan_actual_sources', 'passes on'), ('management_pack_earned_billed', 'passes on'),
  -- these two name the function in a comment only: paid bills and records, no labour
  ('tpi_costs', 'no labour'), ('work_order_cost_left_out', 'no labour');
create temp table figures (counted boolean, u text, reader text, value text);
create function pg_temp.take(p_counted boolean) returns void language plpgsql as $$
declare u text; c1 uuid := pg_temp.lid('c1'); e1 uuid := pg_temp.lid('e1');
begin
  foreach u in array array['a1', 'a4'] loop
    perform pg_temp.act_as(u);
    insert into figures select p_counted, u, r.reader, r.value from (values
      ('work_order_cost_category_rollup', (select sum((c->>'actual')::numeric)::text from (select work_order_cost_category_rollup(e1) as j) x, lateral (select x.j->'uncategorised' as c union all select jsonb_array_elements(x.j->'categories')) k)),
      ('work_order_dashboard_costs', (select r->>'direct' from jsonb_array_elements(work_order_dashboard_costs(array[c1])) r where r->>'workOrderId' = e1::text)),
      ('project_orders_table', (select r #>> '{cost,direct}' from jsonb_array_elements(project_orders_table(c1)->'rows') r where r->>'id' = e1::text)),
      ('get_work_order_performance', (select r->>'ac' from jsonb_array_elements(get_work_order_performance(c1, '2027-06-30')->'rows') r where r->>'work_order_id' = e1::text)),
      ('work_order_performance_from_input', (select r->>'ac' from jsonb_array_elements(work_order_cost_tab_bundle(c1, true, true, '2027-06-30') #> '{performance,data,rows}') r where r->>'work_order_id' = e1::text)),
      ('work_order_idle_cost', (select i.amount from work_order_idle_cost(c1) i)),
      ('work_order_idle_cost_from_input', (select r->>'amount' from jsonb_array_elements(work_order_cost_tab_bundle(c1, true, true, '2027-06-30') #> '{idleCost,data}') r))) r(reader, value);
  end loop;
end $$;

select pg_temp.act_as('a1');
select is(pg_temp.ids('c1'), null, 'WLS-001 no row is flagged while labour is not counted');
select is((select count(*) from work_order_cost_amounts(pg_temp.lid('c1')) where before_start is null), 0::bigint, 'WLS-001 and the flag is false, never empty');
create temp table unassigned as select p, c.source, c.amount from unnest(array['c1','c2','c3','c4','c5']) p, work_order_cost_amounts_unrounded(pg_temp.lid(p)) c where c.source in ('project_actuals', 'purchase_balance');
insert into unassigned values ('c1', 'all rows', (select count(*)::text from work_order_cost_amounts(pg_temp.lid('c1'))));
select pg_temp.take(false);
select pg_temp.count_from('2026-10-01');
select pg_temp.take(true);

select pg_temp.act_as('a1');
select is(pg_temp.ids('c1'), '40 44 51', 'WLS-002 Admin: the labour rows before the start date are flagged, with and without a rate. The day itself and every later day is not');
select is((select count(*)::text from work_order_cost_amounts(pg_temp.lid('c1'))), (select amount from unassigned where source = 'all rows'), 'WLS-002 no row joins and none goes');
-- a head count without a rate has no hours of its own
create function pg_temp.crowd() returns text language sql volatile as $$ select concat_ws(' ', reason, before_start, coalesce(quantity::text, '-'), quantity_unit) from work_order_cost_amounts(pg_temp.lid('c1')) where record_id = pg_temp.lid('5b') $$;
select is(pg_temp.crowd(), 'no-rate f - hours', 'WLS-010 a head count without a rate from the start date on: no quantity, as before');
select pg_temp.count_from('2026-10-08');
select is(pg_temp.crowd(), 'no-rate t 32 hours', 'WLS-010 before the start date: 4 people times 8 hours, as project cost counts them');
select pg_temp.count_from('2026-10-01');
select pg_temp.act_as('a4');
select bag_eq($$select concat_ws(' ', source, pg_temp.tail(work_order_id), coalesce(pg_temp.tail(discipline_id), '-'), reason, coalesce(amount, '-'), coalesce(quantity::text, '-'), before_start,
    case when num_nonnulls(record_id, occurred_on, person_id, labour_class_id) > 0 then 'named' else 'sum' end)
  from work_order_cost_amounts(pg_temp.lid('c1')) where work_order_id = pg_temp.lid('e1') and source in ('timesheet_entry', 'attendance_day', 'headcount_day') and reason in ('counted', 'hours-only')$$, $$values
  ('timesheet_entry e1 d1 counted 166833.32 - t sum'), ('timesheet_entry e1 d1 counted 609279.62 - f sum'), ('attendance_day e1 d1 counted 422818.14 - t sum'), ('attendance_day e1 d1 counted 422818.14 - f sum'),
  ('headcount_day e1 d1 counted 2437037.01 - f sum'), ('timesheet_entry e1 - hours-only - 5.50 t sum'), ('timesheet_entry e1 - hours-only - 14.50 f sum'),
  ('attendance_day e1 - hours-only - 9.50 t sum'), ('attendance_day e1 - hours-only - 9.50 f sum'), ('headcount_day e1 - hours-only - 24.00 f sum')$$,
  'WLS-003 the Project Manager: one row for each source, work order, discipline and side of the start date, and the hours apart');
select is(pg_temp.ids('c1'), '44', 'WLS-003 and the hours without a rate before the start date');

-- what is left without a work order
select pg_temp.act_as('a1');
select bag_eq($$select p, c.source, c.amount from unnest(array['c1','c2','c4','c5']) p, work_order_cost_amounts_unrounded(pg_temp.lid(p)) c where c.source in ('project_actuals', 'purchase_balance')$$,
  $$select * from unassigned where p <> 'c3' and source <> 'all rows'$$, 'WLS-004 the unassigned cost is the same as with counting off');
select is((select count(*) from work_order_cost_amounts(pg_temp.lid(x)) where source = 'project_actuals'), 0::bigint, 'WLS-004 no labour is left over as unassigned on ' || x) from unnest(array['c1', 'c2', 'c4']) x;
select is((select amount from work_order_cost_amounts(pg_temp.lid('c3')) where source = 'project_actuals'), null, 'WLS-004 in another currency the cost of the project is unknown, and so is the part without a work order');

-- the page total is the project cost, for both kinds of reader
create function pg_temp.page(p text) returns numeric language sql stable as $$ select coalesce(sum(amount::numeric), 0) from work_order_cost_amounts(pg_temp.lid(p)) where reason in ('counted', 'unassigned') and not before_start $$;
select is(pg_temp.page(x), (get_project_finances(pg_temp.lid(x)) #>> '{actuals,total}')::numeric, 'WLS-005 Admin: the page total of ' || x || ' is its project cost') from unnest(array['c1', 'c2', 'c4', 'c5']) x;
select pg_temp.act_as('a4');
select is(pg_temp.page(x), (get_project_finances(pg_temp.lid(x)) #>> '{actuals,total}')::numeric, 'WLS-005 the Project Manager: the page total of ' || x || ' is its project cost') from unnest(array['c1', 'c2', 'c4']) x;

-- each reader on its side
select cmp_ok(pg_temp.early('e1'), '=', 166833.32 + 422818.14, 'the labour of e1 before the start date');
select is_empty($$select f.u, f.reader, f.value as off, n.value as "on" from figures f join figures n using (u, reader) join sides s using (reader)
  where not f.counted and n.counted and (f.value is null or n.value is distinct from case s.side when 'keeps' then f.value else (f.value::numeric - pg_temp.early('e1'))::text end)$$,
  'WLS-006 cost totals leave the labour before the start date out, and performance and idle cost keep all labour');
select is((select count(distinct reader) from figures), (select count(*) from sides where side in ('keeps', 'leaves out')), 'WLS-006 each reader of those two sides was read');
select pg_temp.act_as('a1');
select is((select string_agg(pg_temp.tail((r->>'record_id')::uuid), ' ' order by r->>'record_id') from jsonb_array_elements(work_order_cost_tab_bundle(pg_temp.lid('c1')) #> '{costAmounts,data}') r where (r->>'before_start')::boolean), '40 44 51',
  'WLS-007 the bundle of the cost tab passes the flag on');
select is((select string_agg(pg_temp.tail((r->>'record_id')::uuid), ' ' order by r->>'record_id') from project_plan_actual_sources(array[pg_temp.lid('c1')]) s, jsonb_array_elements(s.sources #> '{money,data}') r where (r->>'before_start')::boolean), '40 44 51',
  'WLS-007 and so do the sources of plan and actual');
select is((select string_agg(f.proname, ', ' order by f.proname) from (
    select p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace
       and p.prosrc ~ '\m(work_order_cost_amounts|work_order_dashboard_costs|work_order_performance_from_input|work_order_idle_cost_from_input|project_plan_actual_sources|project_plan_actual_sources_read|get_projects_plan_actual_sources|work_order_cost_tab_bundle|project_work_order_panels)\M'
       and p.proname not like 'work_order_cost_amounts%') f where f.proname not in (select reader from sides)), null, 'WLS-008 every function that reads these rows has a side here');

-- the Orders tab of the project: every row, and the rows without the flag add up to the project cost
create temp table panel as select r from jsonb_array_elements(project_work_order_panels(pg_temp.lid('c1'), true)->'costAmounts') r;
select is((select string_agg(pg_temp.tail((r->>'record_id')::uuid), ' ' order by r->>'record_id') from panel where (r->>'before_start')::boolean), '40 44 51', 'WLS-011 the panels of the Orders tab pass the flag on');
select is((select sum((r->>'amount')::numeric) from panel where r->>'reason' in ('counted', 'unassigned') and not (r->>'before_start')::boolean),
  (get_project_finances(pg_temp.lid('c1')) #>> '{actuals,total}')::numeric, 'WLS-011 and the rows without it add up to the project cost');
-- rights after the function was made again
select is((select string_agg(r, ' ') from unnest(array['anon', 'authenticated', 'service_role']) r where has_function_privilege(r, 'work_order_cost_amounts(uuid)', 'execute')), 'authenticated service_role', 'WLS-009 the same grants as before');
select is((select string_agg(distinct r, ' ') from pg_temp.as_user(u, format('select c.source from public.work_order_cost_amounts(%L) c', pg_temp.lid('c1'))) r), want, 'WLS-009 ' || u || ' is refused')
  from (values ('a5', 'P0002 project not found'), ('a6', '42501 not authorized'), ('a8', '42501 LIGHT_ACCOUNT'), ('b1', 'P0002 project not found')) v(u, want);
select * from finish();
rollback;
