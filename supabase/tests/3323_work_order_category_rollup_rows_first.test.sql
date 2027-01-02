-- 3323_work_order_category_rollup_rows_first.test.sql — the cost categories of a work order hold every cost row of it once. Migration under test: 3323.
-- MUTATION NOTES: swap c_day and another array ... 'WCR-001 ...'; drop mut:rollup_start ... 'WCR-002 ...'
\set pfx 3323
begin;
create extension if not exists pgtap;
select plan(6);
\ir fixtures/322x_labour_seed.inc
\ir fixtures/332x_cost_steps.inc
set local session_replication_role = replica;
insert into work_order_cost_categories (id, org_id, code, name) values (pg_temp.lid('9c1'), pg_temp.lid('a'), 'MAT', 'Goods'), (pg_temp.lid('9c2'), pg_temp.lid('a'), 'LAB', 'People');
-- labour class 11 has a category from 1 October, so the lines of September stay without one: the date of each row matters
insert into work_order_cost_category_maps (org_id, budget_category, labour_class_id, category_id, effective_from) values
  (pg_temp.lid('a'), 'Materials', null, pg_temp.lid('9c1'), '2026-01-01'), (pg_temp.lid('a'), null, pg_temp.lid('11'), pg_temp.lid('9c2'), '2026-10-01');
set local session_replication_role = origin;
-- People of e1 and the rest, against the priced lines of the reference (class 11: the persons a6, a7 and f2)
create function pg_temp.rollup(u text, p_start text) returns text language sql as $$
  select pg_temp.as_user(u, format($q$ select concat_ws(' ', (select string_agg((c->>'code') || '=' || (c->>'actual'), ' ' order by c->>'code') from jsonb_array_elements(r->'categories') c), 'total',
      (select sum((c->>'actual')::numeric) from jsonb_array_elements(r->'categories') c) + coalesce((r #>> '{uncategorised,actual}')::numeric, 0)) from work_order_cost_category_rollup(%L) r $q$, pg_temp.lid('e1'))) $$;
create function pg_temp.direct(u text) returns text language sql as $$
  select pg_temp.as_user(u, format($q$ select sum(amount::numeric)::text from work_order_cost_amounts(%L) where work_order_id = %L and reason in ('counted', 'unresolved-direct') and currency = 'IDR' and not before_start $q$, pg_temp.lid('c1'), pg_temp.lid('e1'))) $$;
create function pg_temp.people(p_from date) returns text language sql as $$
  select 'LAB=' || (select sum(amount::numeric) from work_order_cost_amounts(pg_temp.lid('c1')) where work_order_id = pg_temp.lid('e1') and labour_class_id = pg_temp.lid('11') and occurred_on >= greatest('2026-10-01', p_from))::text || ' ' $$;
select is(pg_temp.rollup('a1', null), (select pg_temp.as_server('a1', 'select pg_temp.people(null)')) || 'MAT=1000000.25 total ' || pg_temp.direct('a1'), 'WCR-001 every row by its class or category and its date, labour not counted');
select matches(pg_temp.rollup('a4', null), ' total ' || replace(pg_temp.direct('a4'), '.', '\.') || '$', 'WCR-001 the same total for the Project Manager');
select pg_temp.count_from('2026-10-02');
select is(pg_temp.rollup('a1', null), (select pg_temp.as_server('a1', $q$ select pg_temp.people('2026-10-02') $q$)) || 'MAT=1000000.25 total ' || pg_temp.direct('a1'), 'WCR-002 labour before the start date leaves the categories and the total');
select isnt(pg_temp.direct('a1'), (select sum(amount)::text from pg_temp.ref_lines() where work_order = pg_temp.lid('e1')), 'WCR-002 there is other cost than labour');
select is(pg_temp.rollup('a6', null), pg_temp.rollup('a4', null), 'WCR-003 the engineer of the work order reads what the Project Manager reads');
select results_eq($q$ select u || ' ' || left(r, 5) from unnest(array['a7', 'a8', 'b1']) u, pg_temp.as_user(u, format('select work_order_cost_category_rollup(%L)::text', pg_temp.lid('e1'))) r order by 1 $q$,
  array['a7 42501', 'a8 42501', 'b1 P0002'], 'WCR-004 the refusals stay');
select * from finish();
rollback;
