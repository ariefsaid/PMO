-- 3307_daily_profit_speed.test.sql — a daily profit read works on sets: the number of records does not change the number of function calls.
-- Migrations under test: 3281 to 3296 and 3308. It counts calls, never seconds: track_functions counts each function that the database really calls. A function
-- that becomes a part of the query around it is not called and has no count.
-- Every name and amount is made up.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   role_rates in 3281 asks labour_rate_for for each person ............................... 'CALLS-1 ...'
--   "security definer" on dp_people_lines, dp_people_worked, dp_live_payments or dp_vendor_work ... 'CALLS-3 ...'
--   dp_left_out_people or dp_cost_people reads dp_person_days ............................. 'CALLS-4 ...'
--   daily_profit_day asks dp_unused_counts for the people it already read ................. 'CALLS-4 ...', 'CALLS-7 ...'
--   "security definer" or "set" on labour_own_rate_persons, dsr_line_rate or dsr_line_amount ... 'CALLS-5 ...'
--   3283 or 3285 asks dp_split_amount for each row ........................................ 'CALLS-1 ...'
--   the list asks dp_may_read for each project ............................................ 'CALLS-8 ...'
--   month_part in 3285 or part in 3282 asks dp_month_part for each row .................... 'CALLS-1 ...'
--   the large statements of daily profit are static and not dynamic ....................... 'MEM-1 ...'
--   work_mem = '32MB' on dp_cost_people ................................................... 'MEM-2 ...'
begin;
create extension if not exists pgtap;
select plan(13);

create function pg_temp.u(k text) returns uuid language sql immutable as $$ select md5('dp3307-' || k)::uuid $$;
set local session_replication_role = replica;
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values (pg_temp.u('org'), 'DPS Org', 'IDR', 'Asia/Jakarta', true);
insert into auth.users (id, email) select pg_temp.u(k), 'dp3307-' || k || '@example.com' from unnest(array['boss']) k;
insert into profiles (id, org_id, full_name, email, role, status) values (pg_temp.u('boss'), pg_temp.u('org'), 'Made-up boss', 'dp3307-boss@example.com', 'Executive', 'active');
insert into companies (id, org_id, name, type) values (pg_temp.u('vendor'), pg_temp.u('org'), 'Made-up vendor', 'Vendor');
insert into projects (id, org_id, pmo_project_number, name, status, currency, project_manager_id)
  select pg_temp.u('p' || n), pg_temp.u('org'), 'DPS-' || n, 'Project ' || n, 'Ongoing Project', 'IDR', pg_temp.u('boss') from generate_series(1, 3) n;
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency)
  select pg_temp.u('wo' || n), pg_temp.u('org'), pg_temp.u('p' || n), 'DPS-WO-' || n, 'Order ' || n, 'Issued', 1000, 'exclusive', 0, 'IDR' from generate_series(1, 3) n;
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) select pg_temp.u('q' || n), pg_temp.u('org'), pg_temp.u('p' || n), 'D' || n, 'Weld pipe', 'm', 1000, 10 from generate_series(1, 3) n;
insert into work_order_lines (id, org_id, work_order_id, boq_item_id, quantity) select pg_temp.u('l' || n), pg_temp.u('org'), pg_temp.u('wo' || n), pg_temp.u('q' || n), 1000 from generate_series(1, 3) n;
insert into labour_cost_classes (id, org_id, code, name) values (pg_temp.u('class'), pg_temp.u('org'), 'dps', 'Made-up class');
insert into labour_cost_rates (org_id, subject_kind, role_key, class_id, basis, amount, overtime_multiplier, effective_from) values
  (pg_temp.u('org'), 'role', 'Engineer', pg_temp.u('class'), 'hourly', 50000, 1, '2026-01-01'), (pg_temp.u('org'), 'class', null, pg_temp.u('class'), 'daily', 300000, 1, '2026-01-01');

-- Records for the numbers p_from to p_to. Of each five people: 1 and 2 paid by the month, 3 by the rate of the role, 4 by the rate of the class, 5 without
-- any rate. Number 2 has no record and number 5 no home project. Each has a machine with a monthly cost and one day of
-- use in two projects, one paid purchase and one report that waits for its validation.
create function pg_temp.grow(p_from int, p_to int) returns void language sql as $$
  insert into auth.users (id, email) select pg_temp.u('login' || n), 'dp3307-' || n || '@example.com' from generate_series(p_from, p_to) n where n % 5 = 3;
  insert into profiles (id, org_id, full_name, email, role, status) select pg_temp.u('login' || n), pg_temp.u('org'), 'Login ' || n, 'dp3307-' || n || '@example.com', 'Engineer', 'active' from generate_series(p_from, p_to) n where n % 5 = 3;
  insert into people (id, org_id, kind, code, name, profile_id) select pg_temp.u('w' || n), pg_temp.u('org'), 'own', 'DPS-' || n, 'Person ' || n, case when n % 5 = 3 then pg_temp.u('login' || n) end from generate_series(p_from, p_to) n;
  insert into people_home_projects (org_id, worker_id, project_id, starts_on) select pg_temp.u('org'), pg_temp.u('w' || n), pg_temp.u('p' || (1 + n % 3)), '2026-01-01' from generate_series(p_from, p_to) n where n % 5 <> 0;
  insert into labour_cost_rates (org_id, subject_kind, worker_id, class_id, basis, amount, overtime_multiplier, effective_from)
    select pg_temp.u('org'), 'person', pg_temp.u('w' || n), pg_temp.u('class'), 'monthly', 6600000, 1, '2026-01-01' from generate_series(p_from, p_to) n where n % 5 in (1, 2);
  insert into labour_class_assignments (org_id, worker_id, class_id, effective_from) select pg_temp.u('org'), pg_temp.u('w' || n), pg_temp.u('class'), '2026-01-01' from generate_series(p_from, p_to) n where n % 5 = 4;
  insert into attendance_days (org_id, worker_id, work_order_id, project_id, work_date, status, hours, source, submitted_at, approved_at)
    select pg_temp.u('org'), pg_temp.u('w' || n), pg_temp.u('order'), pg_temp.u('p' || (1 + n % 3)), d::date, 'present', 8, 'roster_tick', now(), now()
      from generate_series(p_from, p_to) n cross join generate_series(timestamp '2026-10-05', '2026-10-16', interval '1 day') d where n % 5 <> 2;
  insert into equipment_assets (id, org_id, code, name, ownership) select pg_temp.u('m' || n), pg_temp.u('org'), 'DPS-M' || n, 'Machine ' || n, 'owned' from generate_series(p_from, p_to) n;
  insert into equipment_home_projects (org_id, asset_id, project_id, starts_on) select pg_temp.u('org'), pg_temp.u('m' || n), pg_temp.u('p' || (1 + n % 3)), '2026-01-01' from generate_series(p_from, p_to) n;
  insert into equipment_monthly_costs (org_id, asset_id, starts_on, amount, currency) select pg_temp.u('org'), pg_temp.u('m' || n), '2026-01-01', 2200000, 'IDR' from generate_series(p_from, p_to) n;
  insert into equipment_usage_entries (org_id, asset_id, project_id, work_date, quantity, unit, kind, status, author_id, approver_id, approved_at)
    select pg_temp.u('org'), pg_temp.u('m' || n), pg_temp.u('p' || (1 + n % 3)), '2026-10-07'::date, 8, 'hours', 'work', 'Approved', pg_temp.u('author'), pg_temp.u('boss'), now() from generate_series(p_from, p_to) n
    union all select pg_temp.u('org'), pg_temp.u('m' || n), pg_temp.u('p' || (1 + (n + 1) % 3)), '2026-10-07', 4, 'hours', 'work', 'Approved', pg_temp.u('author'), pg_temp.u('boss'), now() from generate_series(p_from, p_to) n;
  insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, status, author_id, submitted_at, foreman_person_id)
    select pg_temp.u('r' || n), pg_temp.u('org'), pg_temp.u('p' || (1 + n % 3)), pg_temp.u('wo' || (1 + n % 3)), '2026-10-07', 'submitted', pg_temp.u('author'), now(), pg_temp.u('w' || n) from generate_series(p_from, p_to) n;
  insert into dsr_progress_lines (org_id, report_id, position, work_order_id, work_order_line_id, quantity, unit)
    select pg_temp.u('org'), pg_temp.u('r' || n), 1, pg_temp.u('wo' || (1 + n % 3)), pg_temp.u('l' || (1 + n % 3)), 5, 'm' from generate_series(p_from, p_to) n;
  insert into procurements (id, org_id, project_id, title, status, currency, vendor_id, is_subcontract) select pg_temp.u('b' || n), pg_temp.u('org'), pg_temp.u('p' || (1 + n % 3)), 'Goods ' || n, 'Ordered', 'IDR', pg_temp.u('vendor'), false from generate_series(p_from, p_to) n;
  insert into procurement_items (id, org_id, procurement_id, name, quantity, rate) select pg_temp.u('i' || n), pg_temp.u('org'), pg_temp.u('b' || n), 'Cement', 5, 100000 from generate_series(p_from, p_to) n;
  insert into payments (org_id, procurement_id, status, date, amount, currency) select pg_temp.u('org'), pg_temp.u('b' || n), 'Paid', '2026-10-07', 500000, 'IDR' from generate_series(p_from, p_to) n;
$$;

-- the calls of each read, counted one after the other in this transaction
set local track_functions = 'all';
create temp table seen (round int, read text, fn text, calls bigint);
create temp table answers (round int, read text, answer jsonb);
create function pg_temp.count_calls(p_round int) returns void language plpgsql as $$
declare r record; v jsonb;
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.u('boss'), 'role', 'authenticated')::text, true);
  for r in select * from (values
      ('list', 'select public.daily_profit_projects(''{"from":"2026-10-01","to":"2026-10-31"}'')'),
      ('page', format('select public.daily_profit_page(''{"project_id":"%s","from":"2026-10-01","to":"2026-10-31"}'')', pg_temp.u('p2'))),
      ('day',  format('select public.daily_profit_day(''{"project_id":"%s","date":"2026-10-07"}'')', pg_temp.u('p2'))),
      ('left', 'select public.daily_profit_left_out(''{"from":"2026-10-01","to":"2026-10-31"}'')')) x(read, sql) loop
    create temp table before on commit drop as select s.funcid, s.calls from pg_stat_xact_user_functions s;
    execute r.sql into v;
    insert into answers values (p_round, r.read, v);
    insert into seen select p_round, r.read, s.funcname, s.calls - coalesce(b.calls, 0)
      from pg_stat_xact_user_functions s left join before b on b.funcid = s.funcid where s.schemaname = 'public' and s.calls > coalesce(b.calls, 0);
    drop table before;
  end loop;
end $$;
select pg_temp.grow(1, 15);
select pg_temp.count_calls(0);      -- the first call of a session also plans, so it is not compared
select pg_temp.count_calls(1);
select pg_temp.grow(16, 60);
select pg_temp.count_calls(2);

-- ── the reads hold the records ──────────────────────────────────────────────────────────────────────
select is((select string_agg(round || ' ' || (answer ->> 'peopleCount'), ', ' order by round) from answers where read = 'left' and round > 0), '1 6, 2 24', 'DATA-1 four times as many people are on the left-out list');
select ok((select bool_and((b.answer #>> '{summary,fixed}')::numeric = 4 * (a.answer #>> '{summary,fixed}')::numeric and (a.answer #>> '{summary,fixed}')::numeric > 0
                            and (b.answer #>> '{summary,variable}')::numeric = 4 * (a.answer #>> '{summary,variable}')::numeric and (a.answer #>> '{summary,variable}')::numeric > 0)
             from answers a join answers b on b.read = a.read and b.round = 2 where a.round = 1 and a.read = 'page'), 'DATA-2 the page has four times the cost');
select ok((select count(*) > 0 from seen where fn = 'labour_rate_for') and (select count(*) > 0 from seen where fn = 'dp_month_part'), 'DATA-3 the records ask for a rate of a role and for the part of a month');

-- ── the calls ───────────────────────────────────────────────────────────────────────────────────────
select is_empty($$select b.read, b.fn, a.calls as with_15, b.calls as with_60 from seen b left join seen a on a.round = 1 and a.read = b.read and a.fn = b.fn
                   where b.round = 2 and b.calls > coalesce(a.calls, 0)
                     and b.fn <> 'is_active_member'                          -- a right: the number of projects decides it, and the plan of its query
                     and b.fn <> 'labour_class_for'                          -- the class of a person without an own rate: once for each range
                     and (b.read, b.fn) not in (('day', 'dp_month_part'), ('day', 'dp_split_amount'))$$,       -- the records of a day: once for each machine of the project
  'CALLS-1 four times as many people, machines, payments and reports: no read calls any other function more often');
select is((select string_agg(read || ' ' || calls, ', ' order by read) from seen where round = 2 and fn = 'dp_cost_people'), 'day 1, list 1, page 1', 'CALLS-2 a read asks the cost of people once for all projects');
select is((select string_agg(read || ' ' || fn || ' ' || calls, ', ' order by read, fn) from seen where round = 2 and fn in ('dp_people_lines', 'dp_people_worked', 'dp_live_payments', 'dp_vendor_work', 'dp_cost_entry')),
  'left dp_people_lines 1, page dp_people_lines 1',          -- the left-out list names its people with a subquery
  'CALLS-3 the helpers that hand on rows are a part of the query that reads them');
select is((select string_agg(read || ' ' || calls, ', ' order by read) from seen where round = 2 and fn = 'dp_person_days'), 'day 1, page 1',
  'CALLS-4 one row for each person and day is built once for an opened day and once for the count of unused people of a page');
select is_empty($$select read, fn, calls from seen where fn in ('labour_own_rate_persons', 'dsr_line_rate', 'dsr_line_amount')$$,
  'CALLS-5 the own rates, the rate of a report line and its amount are a part of the query that reads them');
select cmp_ok((select max(calls) from seen where round = 2 and fn = 'dp_live_bills'), '<=', 8::bigint, 'CALLS-6 the live bills are read a fixed number of times');
select is((select string_agg(read || ' ' || calls, ', ' order by read) from seen where round = 2 and fn = 'labour_cost_lines'), 'day 2, left 1, list 1, page 3',
  'CALLS-7 the lines of people cost are read a fixed number of times, and an opened day does not read them again for the unused people');
select is((select string_agg(read || ' ' || fn || ' ' || calls, ', ' order by read, fn) from seen where round = 2 and fn in ('dp_may_read', 'dp_readable_projects')),
  'day dp_may_read 1, list dp_readable_projects 1, page dp_may_read 1', 'CALLS-8 the list asks the right to read once for all projects');

-- ── the memory of the connection ────────────────────────────────────────────────────────────────────
-- Each read ran three times above. What the connection keeps of their statements stays until the connection ends, and a small server has four of them.
select cmp_ok((select round(sum(m.total_bytes) / 1048576.0, 1) from pg_backend_memory_contexts m where m.name like 'CachedPlan%'), '<=', 7.0,
  'MEM-1 the connection keeps at most 7 MB of statements and plans after every read');
select is((select array_agg(c order by c) from pg_proc p cross join lateral unnest(p.proconfig) c where p.oid = 'public.dp_cost_people(uuid,uuid[],date,date)'::regprocedure and c ~ '^(work_mem|hash_mem)'),
  array['hash_mem_multiplier=4', 'work_mem=512kB'], 'MEM-2 each row set of the cost of people takes at most 512 kB of memory');
select * from finish();
rollback;
