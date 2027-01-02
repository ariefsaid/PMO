-- 3321_work_order_cost_base_read_first.test.sql — the work order cost read gives the rows of its base read beside the labour lines. Migration under test: 3321.
-- The base rows wait in one array for each column. So every column of every base row must come out as it went in, and a reader with a mask keeps the mask.
-- MUTATION NOTES: swap two arrays in the unnest ... 'WCB-001 ...'; drop mut:pm_mask ... 'WCB-002 ...'; drop mut:rr_eng_wo_filter ... 'WCB-003 ...'
\set pfx 3321
begin;
create extension if not exists pgtap;
select plan(6);
\ir fixtures/322x_labour_seed.inc
\ir fixtures/332x_cost_steps.inc
select pg_temp.count_from('2026-10-01');
create function pg_temp.base_rows(u text, p_fn text) returns setof text language sql as $$
  select pg_temp.as_server(u, format($q$ select p::text || concat_ws('|', r.source, r.record_id, r.project_id, coalesce(r.work_order_id::text, '-'), coalesce(r.discipline_id::text, '-'), coalesce(r.occurred_on::text, '-'), coalesce(r.reference, '-'),
      coalesce(r.currency, '-'), coalesce(r.amount, '-'), r.reason, coalesce(r.quantity::text, '-'), coalesce(r.quantity_unit, '-'), coalesce(r.person_id::text, '-'))
    from unnest(%L::uuid[]) p, %I(p) r where r.source not in ('timesheet_entry', 'attendance_day', 'headcount_day') $q$, array(select pg_temp.lid(c) from unnest(array['c1','c2','c3','c4']) c), p_fn)) $$;
select bag_eq(format('select pg_temp.base_rows(%L, %L)', u, 'work_order_cost_amounts'), format('select pg_temp.base_rows(%L, %L)', u, 'work_order_cost_amounts_pre_labour'), 'WCB-001 every base row is there once with every column, as ' || u)
  from unnest(array['a1', 'a4']) u;
select cmp_ok((select count(*)::int from pg_temp.base_rows('a1', 'work_order_cost_amounts')), '>', 5, 'WCB-001 there are rows to compare');
-- the labour of c1 in its work orders: the same money for the reader of each line and for the reader with a mask
select is((select array_agg(r order by u) from unnest(array['a1', 'a4']) u, pg_temp.as_user(u, format($q$ select concat_ws(' ', sum(amount::numeric) filter (where source in ('timesheet_entry', 'attendance_day', 'headcount_day')),
      count(*) filter (where source = 'attendance_day' and amount is not null and person_id is not null) > 0) from work_order_cost_amounts(%L) $q$, pg_temp.lid('c1'))) r),
  (select array[x || ' t', x || ' f'] from (select sum(r.amount)::text as x from pg_temp.ref_lines() r where r.project = pg_temp.lid('c1')) y), 'WCB-002 labour: every line for the Admin, the same sum without a person for the Project Manager');
select results_eq($q$ select pg_temp.as_user('a6', format('select distinct coalesce(work_order_id::text, ''none'') from work_order_cost_amounts(%L)', pg_temp.lid('c1'))) $q$, array[pg_temp.lid('e1')::text], 'WCB-003 an engineer reads only the work order that they work on');
select results_eq($q$ select u || ' ' || left(r, 5) from unnest(array['a7', 'a8', 'b1']) u, pg_temp.as_user(u, format('select source from work_order_cost_amounts(%L)', pg_temp.lid('c1'))) r order by 1 $q$,
  array['a7 42501', 'a8 42501', 'b1 P0002'], 'WCB-004 the refusals stay');
select * from finish();
rollback;
