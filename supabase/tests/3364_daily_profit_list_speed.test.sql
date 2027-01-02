-- 3364_daily_profit_list_speed.test.sql — the cost of people reads the records of a period a fixed number of times.
-- Migration under test: 3364. It counts the rows that the statement really reads, never seconds. Every name and amount is made up.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   dp_people_scope names the people from all records of the period ......................... 'SCOPE-1 ...'
--   dp_cost_people groups all records to find the days with several, or to find the idle days ... 'READ-1 ...'
--   dpp_several: "w.records > bit_count(w.days)" becomes "false" ............................. 'SAME-2 ...'
--   dpp_idle_day: the bit of a day is not asked ............................................. 'SAME-1 ...'
begin;
create extension if not exists pgtap;
select plan(6);

create function pg_temp.u(k text) returns uuid language sql immutable as $$ select md5('dp3364-' || k)::uuid $$;
set local session_replication_role = replica;
insert into organizations (id, name, default_currency, default_timezone) values (pg_temp.u('org'), 'DPL Org', 'IDR', 'Asia/Jakarta');
insert into projects (id, org_id, pmo_project_number, name, status, currency) select pg_temp.u('p' || n), pg_temp.u('org'), 'DPL-' || n, 'Project ' || n, 'Ongoing Project', 'IDR' from generate_series(1, 2) n;
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency)
  select pg_temp.u('wo' || n), pg_temp.u('org'), pg_temp.u('p' || n), 'DPL-WO-' || n, 'Order ' || n, 'Issued', 1000, 'exclusive', 0, 'IDR' from generate_series(1, 2) n;
insert into labour_cost_classes (id, org_id, code, name) values (pg_temp.u('class'), pg_temp.u('org'), 'dpl', 'Made-up class');
-- Ten people paid by the month, all with the same home project
insert into people (id, org_id, kind, code, name) select pg_temp.u('w' || n), pg_temp.u('org'), 'own', 'DPL-' || n, 'Person ' || n from generate_series(1, 10) n;
insert into people_home_projects (org_id, worker_id, project_id, starts_on) select pg_temp.u('org'), pg_temp.u('w' || n), pg_temp.u('p1'), '2026-01-01' from generate_series(1, 10) n;
insert into labour_cost_rates (org_id, subject_kind, worker_id, class_id, basis, amount, overtime_multiplier, effective_from)
  select pg_temp.u('org'), 'person', pg_temp.u('w' || n), pg_temp.u('class'), 'monthly', 6600000, 1, '2026-01-01' from generate_series(1, 10) n;
create function pg_temp.work(p_project int, p_from date, p_to date, p_people int) returns void language sql as $$
  insert into attendance_days (org_id, worker_id, work_order_id, project_id, work_date, status, hours, source, submitted_at, approved_at)
    select pg_temp.u('org'), pg_temp.u('w' || n), pg_temp.u('wo' || p_project), pg_temp.u('p' || p_project), d::date, 'present', 4, 'roster_tick', now(), now()
      from generate_series(1, p_people) n cross join generate_series(p_from::timestamp, p_to, interval '1 day') d $$;

-- the rows of a table that one statement reads, by index or by scan
set local track_functions = 'all';
create function pg_temp.reads(p_table text) returns bigint language sql volatile as $$
  select coalesce(sum(s.seq_tup_read + coalesce(s.idx_tup_fetch, 0)), 0)::bigint from pg_stat_xact_user_tables s where s.schemaname = 'public' and s.relname = p_table $$;
create function pg_temp.scope_reads() returns bigint language plpgsql as $$
declare v bigint := pg_temp.reads('attendance_days');
begin
  perform public.dp_people_scope(pg_temp.u('org'), array[pg_temp.u('p1'), pg_temp.u('p2')], '2026-10-01', '2026-10-31');
  return pg_temp.reads('attendance_days') - v;
end $$;
-- The large statement of dp_cost_people, run with its own values: how many rows of the records it reads, for each record.
create function pg_temp.record_reads() returns numeric language plpgsql as $$
declare v json; v_org uuid := pg_temp.u('org'); v_projects uuid[] := array[pg_temp.u('p1'), pg_temp.u('p2')]; v_from date := '2026-10-01'; v_to date := '2026-10-31';
begin
  execute 'explain (analyze, timing off, costs off, format json) ' || (select split_part(p.prosrc, '$q$', 2) from pg_proc p where p.oid = 'public.dp_cost_people(uuid,uuid[],date,date)'::regprocedure)
    into v using v_org, public.dp_people_scope(v_org, v_projects, v_from, v_to), v_from, v_to, v_projects, '{}'::uuid[], false, 'IDR'::text, repeat('0', v_to - v_from + 1)::varbit;
  return (select round(sum((n ->> 'Actual Rows')::numeric * (n ->> 'Actual Loops')::numeric + coalesce((n ->> 'Rows Removed by Filter')::numeric, 0) * (n ->> 'Actual Loops')::numeric), 1)
            from jsonb_path_query(v::jsonb, 'strict $.** ? (@."Node Type" == "CTE Scan" && @."CTE Name" == "lines")') n)
         / (select count(*) from attendance_days a where a.org_id = v_org);
end $$;
create function pg_temp.cost() returns table (project_id uuid, amount numeric) language sql as $$
  select c.project_id, sum(c.amount) from public.dp_cost_people(pg_temp.u('org'), array[pg_temp.u('p1'), pg_temp.u('p2')], '2026-10-01', '2026-10-31') c group by 1 $$;

-- ── the people are named from one record each ───────────────────────────────────────────────────────
set local enable_seqscan = off; set local enable_bitmapscan = off; set local enable_hashjoin = off; set local enable_mergejoin = off; set local enable_hashagg = off; set local enable_sort = off;
select pg_temp.work(1, '2026-10-05', '2026-10-06', 10);
create temp table scope_seen as select pg_temp.scope_reads() as short;
select pg_temp.work(1, '2026-10-07', '2026-10-16', 10);
alter table scope_seen add long bigint;
update scope_seen set long = pg_temp.scope_reads();
select ok((select short > 0 from scope_seen), 'SCOPE-0 the people with a record are looked up in the attendance');
select is((select long from scope_seen), (select short from scope_seen), 'SCOPE-1 six times as many days: no more records are read to name the people');
reset enable_seqscan; reset enable_bitmapscan; reset enable_hashjoin; reset enable_mergejoin; reset enable_hashagg; reset enable_sort;

-- ── the records of the period are read twice ────────────────────────────────────────────────────────
select cmp_ok(pg_temp.record_reads(), '>=', 1::numeric, 'READ-0 the statement reads each record');
select cmp_ok(pg_temp.record_reads(), '<=', 2.0, 'READ-1 each record is read once for the bits of its person and once for its cost, and not again for the days with several records or without one');

-- ── the month stays whole ───────────────────────────────────────────────────────────────────────────
select is((select string_agg(x.amount::text, ',') from pg_temp.cost() x), '66000000.00', 'SAME-1 ten people with twelve days of work cost ten months: the days without a record hold the rest');
select pg_temp.work(2, '2026-10-05', '2026-10-06', 3);          -- three people work in both projects on two days
select is((select sum(x.amount) || ' in ' || count(*) from pg_temp.cost() x), '66000000.00 in 2', 'SAME-2 a day in two projects is divided, and the month stays ten months');
select * from finish();
rollback;
