-- 3322_project_panels_in_steps.test.sql — each part of the work order panels equals the read that it comes from. Migration under test: 3322.
-- MUTATION NOTES: swap two variables in the answer ... 'PPS-001 ...'; read a part without its switch ... 'PPS-002 ...'
\set pfx 3322
begin;
create extension if not exists pgtap;
select plan(6);
\ir fixtures/322x_labour_seed.inc
\ir fixtures/332x_cost_steps.inc
select pg_temp.count_from('2026-10-01');
set local session_replication_role = replica;
insert into work_order_plan_lines (id, org_id, project_id, work_order_id, kind, value) values (pg_temp.lid('9a1'), pg_temp.lid('a'), pg_temp.lid('c1'), pg_temp.lid('e1'), 'direct_budget', 9000000);
insert into project_shared_cost_splits (org_id, project_id, work_order_id, percent) values (pg_temp.lid('a'), pg_temp.lid('c1'), pg_temp.lid('e1'), 60);
set local session_replication_role = origin;
-- the parts that differ from the read of the same name. The rows of a list are compared as a set: rows with the same sort key have no order.
create function pg_temp.panel_parts(u text) returns setof text language sql as $$
  select pg_temp.as_user(u, format($q$ select x.part from (select project_work_order_panels(%1$L, true, true, true) as v) a, lateral (values
      ('workOrders', (select array_agg(e->>'id' order by e->>'id') from jsonb_array_elements(v->'workOrders') e), (select array_agg(w.id::text order by w.id::text) from work_orders w where w.project_id = %1$L)),
      ('billing', (select array_agg(e::text order by e::text) from jsonb_array_elements(v->'billing') e), (select array_agg(to_jsonb(b)::text order by to_jsonb(b)::text) from work_order_billing b where b.project_id = %1$L)),
      ('costAmounts', (select array_agg(e::text order by e::text) from jsonb_array_elements(v->'costAmounts') e), (select array_agg(to_jsonb(c)::text order by to_jsonb(c)::text) from work_order_cost_amounts(%1$L) c)),
      ('planLines', (select array_agg(e->>'value') from jsonb_array_elements(v->'planLines') e), array['9000000']),
      ('sharedSplit', (select array_agg(e->>'work_order_id') from jsonb_array_elements(v->'sharedSplit') e), array[%2$L]),
      ('finances', array[v->>'finances'], array[get_project_finances(%1$L)::text]),
      ('disciplines', (select array_agg(e->>'code') from jsonb_array_elements(v->'disciplines') e), array['CIV']),
      ('disciplineRevenue', (select array_agg(e::text order by e::text) from jsonb_array_elements(v->'disciplineRevenue') e), (select array_agg(to_jsonb(r)::text order by to_jsonb(r)::text) from project_discipline_revenue(%1$L) r)),
      ('earnedBilled', (select array_agg(e::text order by e::text) from jsonb_array_elements(v->'earnedBilled') e), (select array_agg(to_jsonb(r)::text order by to_jsonb(r)::text) from project_work_order_earned_billed(%1$L) r)),
      ('disciplineProfitEnabled', array[v->>'disciplineProfitEnabled'], array[get_org_discipline_profit_enabled()::text]),
      ('revenuePlan', array[v->>'revenuePlan'], array[project_revenue_plan_vs_actual(%1$L, null)::text]),
      ('dailyTarget', array[v->>'dailyTarget'], array[project_daily_target_vs_actual(%1$L, null)::text])) x(part, got, want)
    where x.got is distinct from x.want or (select count(*) from jsonb_object_keys(v)) <> 13 $q$, pg_temp.lid('c1'), pg_temp.lid('e1'))) $$;
select is_empty(format('select pg_temp.panel_parts(%L)', u), 'PPS-001 every part equals its read, as ' || u) from unnest(array['a1', 'a2', 'a4']) u;
select is((select r from pg_temp.as_user('a1', format($q$ select array_agg(k order by k)::text from jsonb_each(project_work_order_panels(%L)) e(k, v) where v <> 'null' $q$, pg_temp.lid('c1'))) r), '{disciplineProfitEnabled}', 'PPS-002 without a switch only the setting of the organisation is there');
select results_eq($q$ select u || ' ' || left(r, 5) from unnest(array['a7', 'a8', 'b1']) u, pg_temp.as_user(u, format('select project_work_order_panels(%L, true, true, true)::text', pg_temp.lid('c1'))) r order by 1 $q$,
  array['a7 42501', 'a8 42501', 'b1 P0002'], 'PPS-003 the refusals stay');
select results_eq($q$ select left(r, 5) from pg_temp.as_user('a1', 'select project_work_order_panels(null)::text') r $q$, array['22004'], 'PPS-003 a project is required');
select * from finish();
rollback;
