-- 3367_daily_profit_hours_without_price.test.sql — the cost of people asks a price only for the hours whose price is used.
-- Migration under test: 3367. It counts the rows that the statement really reads, never seconds. Every name and amount is made up.
-- October 2026 has 22 working days. A day rate of 80,000 for 8 hours is 10,000 an hour, and overtime counts twice.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   dpp_no_price: "not bool_and(...)" becomes "true" ......................... 'PRICE-1 ...'
--   dpp_no_price: "not bool_and(...)" becomes "not bool_or(...)" ............. 'SAME-3 ...'
--   labour_cost_lines is asked for every person in asked, not in crowded ..... 'LINES-1 ...', 'LINES-2 ...'
--   the people in crowded are not left out of rated ......................... 'SAME-2 ...'
--   labour_line_amount leaves p_prior out ................................... 'SAME-2 ...', 'AMOUNT-1 ...'
begin;
create extension if not exists pgtap;
select plan(12);

create function pg_temp.u(k text) returns uuid language sql immutable as $$ select md5('dp3367-' || k)::uuid $$;
set local session_replication_role = replica;
insert into organizations (id, name, default_currency, default_timezone) values (pg_temp.u('org'), 'DPH Org', 'IDR', 'Asia/Jakarta');
insert into projects (id, org_id, pmo_project_number, name, status, currency) select pg_temp.u('p' || n), pg_temp.u('org'), 'DPH-' || n, 'Project ' || n, 'Ongoing Project', 'IDR' from generate_series(1, 2) n;
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency)
  select pg_temp.u('wo' || n), pg_temp.u('org'), pg_temp.u('p' || n), 'DPH-WO-' || n, 'Order ' || n, 'Issued', 1000, 'exclusive', 0, 'IDR' from generate_series(1, 2) n;
insert into labour_cost_classes (id, org_id, code, name) values (pg_temp.u('class'), pg_temp.u('org'), 'dph', 'Made-up class');
-- m1 to m10 are paid by the month, d1 and d2 by the day, and c changes from a day rate to a monthly rate on 16 October
insert into people (id, org_id, kind, code, name) select pg_temp.u(k), pg_temp.u('org'), 'own', 'DPH-' || k, 'Person ' || k
  from (select 'm' || n from generate_series(1, 10) n union all values ('d1'), ('d2'), ('c')) x(k);
insert into labour_cost_rates (org_id, subject_kind, worker_id, class_id, basis, amount, day_hours, overtime_multiplier, effective_from, effective_to)
  select pg_temp.u('org'), 'person', pg_temp.u('m' || n), pg_temp.u('class'), 'monthly', 6600000, 8, 2, date '2026-01-01', null::date from generate_series(1, 10) n
  union all select pg_temp.u('org'), 'person', pg_temp.u(k), pg_temp.u('class'), b, a, 8, 2, f, t
              from (values ('d1', 'daily', 80000, date '2026-01-01', null::date), ('d2', 'daily', 80000, '2026-01-01', null),
                           ('c', 'daily', 80000, '2026-01-01', '2026-10-15'), ('c', 'monthly', 6600000, '2026-10-16', null)) x(k, b, a, f, t);
create function pg_temp.work(p_who text, p_project int, p_from date, p_to date, p_hours numeric) returns void language sql as $$
  insert into attendance_days (org_id, worker_id, work_order_id, project_id, work_date, status, hours, source, submitted_at, approved_at)
    select pg_temp.u('org'), pg_temp.u(p_who), pg_temp.u('wo' || p_project), pg_temp.u('p' || p_project), d::date, 'present', p_hours, 'roster_tick', now(), now()
      from generate_series(p_from::timestamp, p_to, interval '1 day') d $$;

-- The large statement of dp_cost_people, run with its own values: how many rows a function gives to it.
create function pg_temp.rows_of(p_function text) returns bigint language plpgsql as $$
declare v json; v_org uuid := pg_temp.u('org'); v_projects uuid[] := array[pg_temp.u('p1'), pg_temp.u('p2')]; v_from date := '2026-10-01'; v_to date := '2026-10-31';
begin
  execute 'explain (analyze, timing off, costs off, format json) ' || (select split_part(p.prosrc, '$q$', 2) from pg_proc p where p.oid = 'public.dp_cost_people(uuid,uuid[],date,date)'::regprocedure)
    into v using v_org, public.dp_people_scope(v_org, v_projects, v_from, v_to), v_from, v_to, v_projects, '{}'::uuid[], false, 'IDR'::text, repeat('0', v_to - v_from + 1)::varbit;
  return (select sum((n ->> 'Actual Rows')::numeric * (n ->> 'Actual Loops')::numeric)
            from jsonb_path_query(v::jsonb, 'strict $.** ? (@."Node Type" == "Function Scan")') n where n ->> 'Function Name' = p_function);
end $$;
create function pg_temp.cost(p_day date) returns text language sql as $$
  select string_agg(x.group_key || ' ' || x.amount || ' missing ' || x.missing, ', ' order by x.group_key)
    from (select c.group_key, sum(c.amount)::bigint as amount, sum(c.missing_count) as missing
            from (select * from public.dp_cost_people(pg_temp.u('org'), array[pg_temp.u('p1'), pg_temp.u('p2')], '2026-10-01', '2026-10-31')) c where c.work_date = p_day group by 1) x $$;

-- ── people paid by the month ────────────────────────────────────────────────────────────────────────
select pg_temp.work('m' || n, 1, '2026-10-05', '2026-10-16', 10) from generate_series(1, 10) n;
select is(pg_temp.rows_of('labour_hour_prices'), 0::bigint, 'PRICE-1 ten people paid by the month have 120 records, and no price is asked');
select is(pg_temp.rows_of('labour_cost_lines'), 0::bigint, 'LINES-0 and no record is priced');

-- ── people with another rate ────────────────────────────────────────────────────────────────────────
select pg_temp.work('d1', 1, '2026-10-05', '2026-10-16', 10);
select pg_temp.work('d2', 1, '2026-10-05', '2026-10-06', 5);
select pg_temp.work('c', 1, '2026-10-20', '2026-10-20', 4);
select pg_temp.work('c', 1, '2026-10-07', '2026-10-07', 4);
select is(pg_temp.rows_of('labour_hour_prices'), 4::bigint, 'PRICE-2 the two people with a day rate and the one whose rate changes its kind give one price for each of their four rates');
select is(pg_temp.rows_of('labour_cost_lines'), 0::bigint, 'LINES-1 nobody has two records on a day, so no record is priced with the other records of its day');
select is(pg_temp.cost('2026-10-05'), 'people_day_hour 170000 missing 0, people_monthly 3000000 missing 0',
  'SAME-1 eight hours and two hours of overtime cost 120,000, five hours cost 50,000, and ten people a day of their month');

-- ── a day with two records ──────────────────────────────────────────────────────────────────────────
select pg_temp.work('d2', 2, '2026-10-05', '2026-10-05', 5);
select pg_temp.work('m1', 2, '2026-10-05', '2026-10-05', 5);
select is(pg_temp.rows_of('labour_cost_lines'), 3::bigint, 'LINES-2 only the three records of the person with a day rate and two records on a day are priced there');
select is(pg_temp.cost('2026-10-05'), 'people_day_hour 240000 missing 0, people_monthly 3000000 missing 0',
  'SAME-2 five hours in each of two projects hold two hours of overtime, and the divided day of a month stays one day');

-- ── a rate that changes its kind ────────────────────────────────────────────────────────────────────
select is(pg_temp.cost('2026-10-07') || '; ' || pg_temp.cost('2026-10-20'), 'people_day_hour 160000 missing 0, people_monthly 3000000 missing 0; people_monthly 300000 missing 0',
  'SAME-3 before the change four hours cost 40,000 beside the 120,000 of the other person, and after it the day costs its part of the month');

-- ── the amount of a record and the rights ───────────────────────────────────────────────────────────
select is((select string_agg(coalesce(public.labour_line_amount(h, q, p, 8, 2)::text, 'none'), ' ' order by o) from (values (1, 10000, 8, 0), (2, 10000, 10, 0), (3, 10000, 5, 5), (4, 10000, 5, 9), (5, null, 5, 0)) x(o, h, q, p)),
  '80000.00 120000.00 70000.00 100000.00 none', 'AMOUNT-1 the hours that fit in the day are normal, the others are overtime, and no price gives no amount');
select is((select string_agg(distinct p.proname, ' ' order by p.proname) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('labour_hour_lines', 'labour_hour_prices', 'labour_line_amount', 'labour_person_rows')),
  'labour_hour_lines labour_hour_prices labour_line_amount labour_person_rows', 'RIGHT-0 the four functions exist');
select is((select string_agg(p.proname || ' ' || r, ', ') from pg_proc p cross join unnest(array['anon', 'authenticated']) r
            where p.pronamespace = 'public'::regnamespace and p.proname in ('labour_hour_lines', 'labour_hour_prices', 'labour_line_amount', 'labour_person_rows') and has_function_privilege(r, p.oid, 'execute')),
  null, 'RIGHT-1 no client role calls them');
select is((select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'labour_cost_lines'), 1::bigint, 'RIGHT-2 one function prices the lines of people cost');
select * from finish();
rollback;
