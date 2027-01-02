-- 3324_dashboard_costs_in_steps.test.sql — the board of work orders shows the sum of the cost rows of each order. Migration under test: 3324.
-- MUTATION NOTES: swap c_project and c_order ... 'DCS-001 ...'; drop mut:dashboard_start ... 'DCS-002 ...'; drop the test c_complete ... 'DCS-003 ...'
\set pfx 3324
begin;
create extension if not exists pgtap;
select plan(9);
\ir fixtures/322x_labour_seed.inc
\ir fixtures/332x_cost_steps.inc
set local session_replication_role = replica;
insert into work_order_plan_lines (id, org_id, project_id, work_order_id, kind, value) values (pg_temp.lid('9a1'), pg_temp.lid('a'), pg_temp.lid('c1'), pg_temp.lid('e1'), 'direct_budget', 9000000);
set local session_replication_role = origin;
-- the board against the cost rows of each project, one text for each work order
create function pg_temp.board(u text, p_list text) returns setof text language sql as $$
  select pg_temp.as_user(u, format($q$ select right(e->>'workOrderId', 2) || ' ' || (e->>'currency') || ' ' || coalesce(e->>'direct', 'unknown') || ' ' || coalesce(e->>'plan', '-')
    from jsonb_array_elements(work_order_dashboard_costs(%s)) e $q$, p_list)) $$;
create function pg_temp.rows_of_orders(u text) returns setof text language sql as $$
  select pg_temp.as_user(u, $q$ select right(w.id::text, 2) || ' ' || w.currency || ' ' || coalesce(c.amount, 'unknown') || ' ' || case right(w.id::text, 2) when 'e1' then '9000000.00' else '-' end
    from work_orders w cross join lateral (select case when count(*) = 0 then '0.00' when count(*) = count(c.amount) then round(sum(c.amount::numeric), 2)::text end as amount
      from work_order_cost_amounts(w.project_id) c where c.work_order_id = w.id and c.currency = w.currency and c.reason in ('counted', 'unresolved-direct') and not c.before_start) c $q$) $$;
select bag_eq(format('select pg_temp.board(%L, pg_temp.all_ids())', u), format('select pg_temp.rows_of_orders(%L)', u), 'DCS-001 named projects, labour not counted, as ' || u) from unnest(array['a1', 'a3']) u;
select pg_temp.count_from('2026-10-02');
select bag_eq(format('select pg_temp.board(%L, pg_temp.all_ids())', u), format('select pg_temp.rows_of_orders(%L)', u), 'DCS-002 labour counts from its start date, as ' || u) from unnest(array['a2', 'a3']) u;
select bag_eq($q$ select pg_temp.board('a4', 'null') $q$, $q$ select pg_temp.rows_of_orders('a4') $q$, 'DCS-001 every project of the Project Manager');
select ok((select count(*) filter (where r not like '% 0.00 %') >= 3 from pg_temp.board('a1', pg_temp.all_ids()) r), 'DCS-001 there are figures to compare');
set local session_replication_role = replica;
update payments set currency = 'USD' where id = pg_temp.lid('76');
set local session_replication_role = origin;
select results_eq($q$ select r from pg_temp.board('a1', pg_temp.all_ids()) r where r like 'e1%' $q$, array['e1 IDR unknown 9000000.00'], 'DCS-003 an amount that cannot be read makes the order unknown, not smaller');
select results_eq($q$ select u || ' ' || left(r, 5) from unnest(array['a6', 'a7', 'a8', 'a9']) u, pg_temp.as_user(u, 'select work_order_dashboard_costs(null)::text') r order by 1 $q$,
  array['a6 42501', 'a7 42501', 'a8 42501', 'a9 42501'], 'DCS-004 the refusals stay');
select results_eq($q$ select pg_temp.as_user('b1', 'select work_order_dashboard_costs(' || pg_temp.all_ids() || ')::text') $q$, array['[]'], 'DCS-004 another organisation sees no order');
select * from finish();
rollback;
