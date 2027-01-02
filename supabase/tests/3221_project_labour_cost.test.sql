-- 3221_project_labour_cost.test.sql — the approved labour of a project from the start date. Migration under test: 3221.
-- The expected amounts come from pg_temp.ref_lines() in the seed, which prices each hour from the raw tables with its own formula.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   3221: pass p_from and p_to as asked (mut:labour_months) .... 'PLC-010 ...'
--   3221: drop mut:labour_gate ......... 'PLC-006 ...'        3221: read the window from p_from only (mut:labour_window) .. 'PLC-002 ...'
--   3221: drop mut:labour_scope ........ 'PLC-007 a5 ...'     3221: drop mut:labour_role ................................ 'PLC-007 a6 ...'
--   3221: drop mut:labour_currency ..... 'PLC-001 ...'        3221: count people once in unpriced_hours ................. 'PLC-003 ...'
\set pfx 3221
begin;
create extension if not exists pgtap;
select plan(35);
\ir fixtures/322x_labour_seed.inc
create function pg_temp.labour(p_from date default null, p_to date default null) returns setof text language sql stable as $$
  select concat_ws(' ', pg_temp.tail(k.project_id), k.category, coalesce(round(k.amount, 2)::text, 'unknown')) from project_labour_cost(array(select id from projects where org_id = pg_temp.lid('a')), p_from, p_to) k $$;
create function pg_temp.expected(p_from date default '2026-10-01', p_to date default null) returns setof text language sql stable as $$
  select concat_ws(' ', c, 'Labor', case when c = 'c3' and pg_temp.ref(c, p_from, p_to) <> 0 then 'unknown' else round(pg_temp.ref(c, p_from, p_to), 2)::text end) from unnest(array['c1','c2','c3','c4','c5']) c $$;

select pg_temp.count_from('2026-10-01'); select pg_temp.act_as('a1');
select cmp_ok(pg_temp.ref('c1'), '=', 4676337.24, 'the reference of c1: 166833.32 + 442446.30 + 98583.32 + 181999.98 + 212333.31 + 422818.14 + 714285.86 + 2437037.01');
select bag_eq('select pg_temp.labour()', 'select pg_temp.expected()', 'PLC-001 one row for each project: open, without a Labor budget, in another currency (unknown), closed, and without hours');
select bag_eq($$select pg_temp.labour('2026-01-01')$$, 'select pg_temp.expected()', 'PLC-002 an earlier window starts at the start date');
select bag_eq($$select pg_temp.labour('2026-10-02', '2026-11-05')$$, $$select pg_temp.expected('2026-10-02', '2026-11-05')$$, 'PLC-002 a later window starts at its own first day, and holds its last day');
select is((select sum(amount) from project_labour_cost(array[pg_temp.lid('c1')], '2026-04-01', '2027-03-31')) + (select sum(amount) from project_labour_cost(array[pg_temp.lid('c1')], '2027-04-01', '2028-03-31')),
  pg_temp.ref('c1'), 'PLC-002 two fiscal years add up to all dates');
select is((select count(*) from project_labour_cost(array[pg_temp.lid('c1')], null, '2026-09-30') where amount = 0 and hours = 0 and as_of is null), 1::bigint, 'PLC-002 a window before the start date has no labour');

-- the day before, on and after the start date
select is((select d from (select string_agg(distinct d::text, ' ') as d from pg_temp.ref_lines() where d between '2026-09-29' and '2026-10-02') x), '2026-09-29 2026-09-30 2026-10-01 2026-10-02', 'the seed has hours before, on and after the start date');
select pg_temp.count_from('2026-09-30');
select bag_eq('select pg_temp.labour()', $$select pg_temp.expected('2026-09-30')$$, 'PLC-002 start one day earlier: the hours of that day join');
select pg_temp.count_from('2026-10-02');
select bag_eq('select pg_temp.labour()', $$select pg_temp.expected('2026-10-02')$$, 'PLC-002 start one day later: the hours of 1 October leave');
select pg_temp.count_from('2026-10-01');

select is((select concat_ws(' ', hours, unpriced_hours, as_of at time zone 'UTC', count_from) from project_labour_cost(array[pg_temp.lid('c1')], null, null)), '113.75 40.50 2027-04-01 00:00:00 2026-10-01',
  'PLC-003 unpriced hours: 1.5 of a login without a rate, 7 of a worker without a class and 4 people x 8 hours');
select is((select hours from project_labour_cost(array[pg_temp.lid('c1')], null, null)), (select sum(hours) from pg_temp.ref_lines() where project = pg_temp.lid('c1') and d >= '2026-10-01'), 'PLC-003 hours holds them too');
select is((select count(*) from labour_cost_lines() l where l.record_id in (select pg_temp.lid(x) from unnest(array['46','55','56','58','5c']) x)), 0::bigint,
  'PLC-004 no line: a timesheet and a day that wait for approval, the attendance of a day with a timesheet, a worker of a vendor and the crew of a vendor');

-- approval is taken back
set local session_replication_role = replica;
update timesheets set status = 'Draft' where id = pg_temp.lid('32');
update attendance_days set approved_at = null, approved_by = null where id = pg_temp.lid('52');
set local session_replication_role = origin;
select is((select amount from project_labour_cost(array[pg_temp.lid('c1')], null, null)), 4676337.24 - 442446.30 - 422818.14, 'PLC-005 a timesheet and a day that are no longer approved leave the cost');
select bag_eq('select pg_temp.labour()', 'select pg_temp.expected()', 'PLC-005 and the reference agrees');

-- every person, with the rights of a signed-in person
create function pg_temp.seen(u text) returns text language sql as $$
  select string_agg(r, ' ' order by r) from pg_temp.as_user(u, 'select right(k.project_id::text, 2) from public.project_labour_cost(' || pg_temp.all_ids() || ', null, null) k') r $$;
select is(pg_temp.seen('a1'), 'c1 c2 c3 c4 c5', 'PLC-007 a1 Admin reads every project');
select is(pg_temp.seen('a2'), 'c1 c2 c3 c4 c5', 'PLC-007 a2 Finance too');
select is(pg_temp.seen('a3'), 'c1 c2 c3 c4 c5', 'PLC-007 a3 Executive too');
select is(pg_temp.seen('a4'), 'c1 c2 c3 c4', 'PLC-007 a4 a Project Manager reads their own projects');
select is(pg_temp.seen('a5'), 'c5', 'PLC-007 a5 the Project Manager of another project reads that one');
select is(pg_temp.seen('a6'), null, 'PLC-007 a6 an Engineer reads nothing');
select is(pg_temp.seen('a8'), '42501 LIGHT_ACCOUNT', 'PLC-007 a8 a light account is refused');
select is(pg_temp.seen('a9'), null, 'PLC-007 a9 an offboarded Admin reads nothing');
select is(pg_temp.seen('b1'), null, 'PLC-007 b1 the Admin of another organisation reads nothing');
select is((select string_agg(r, '|') from pg_temp.as_user('a4', 'select k.amount::text from public.project_labour_cost(array[' || quote_literal(pg_temp.lid('c1')) || ']::uuid[], null, null) k') r),
  (select amount::text from project_labour_cost(array[pg_temp.lid('c1')], null, null)), 'PLC-007 and the Project Manager reads the same amount as the internal read');

create function pg_temp.one_day(u text) returns text language sql as $$
  select string_agg(r, '|') from pg_temp.as_user(u, 'select k.amount::text from public.project_labour_cost(array[' || quote_literal(pg_temp.lid('c1')) || ']::uuid[], ''2026-10-02'', ''2026-10-02'') k') r $$;
select is(pg_temp.one_day('a4'), (select amount::text from project_labour_cost(array[pg_temp.lid('c1')], '2026-10-01', '2026-10-31')), 'PLC-010 a Project Manager reads whole months, never one day');
select is(pg_temp.one_day('a1'), (select amount::text from project_labour_cost(array[pg_temp.lid('c1')], '2026-10-02', '2026-10-02')), 'PLC-010 Admin reads the window as asked');

select is((select string_agg(split_part(f, '(', 1), ' ' order by f) from unnest(array['project_labour_cost_core(uuid[],date,date)', 'project_labour_cost_scoped(uuid[],date,date)', 'project_labour_cost(uuid[],date,date)']) f
            where has_function_privilege('authenticated', f, 'execute')), 'project_labour_cost_scoped project_labour_cost', 'PLC-008 a signed-in person cannot call the core');
select is((select count(*) from unnest(array['project_labour_cost_core(uuid[],date,date)', 'project_labour_cost_scoped(uuid[],date,date)', 'project_labour_cost(uuid[],date,date)']) f
            where has_function_privilege('anon', f, 'execute')), 0::bigint, 'PLC-008 anon can call none of them');
select is((select count(*) from unnest(array['project_labour_cost_core(uuid[],date,date)', 'project_labour_cost_scoped(uuid[],date,date)', 'project_labour_cost(uuid[],date,date)']) f
            where has_function_privilege('service_role', f, 'execute')), 3::bigint, 'PLC-008 the server role can call all three, as with the paid claims');
select alike((select string_agg(r, ' ') from pg_temp.as_user('a1', 'select k.category::text from public.project_labour_cost_core(' || pg_temp.all_ids() || ', null, null) k') r), '42501 permission denied%', 'PLC-008 a direct call to the core is refused');
select is((select array_to_string(proargnames[4:], ' ') from pg_proc where oid = 'project_labour_cost(uuid[],date,date)'::regprocedure), 'project_id category amount hours unpriced_hours as_of count_from', 'PLC-009 no column with a person or a rate');

-- without the gate no labour code runs
create or replace function public.labour_cost_lines(p_projects uuid[] default null, p_workers uuid[] default null, p_from date default null, p_to date default null, p_sources text[] default null, p_lock_org uuid default null)
  returns table (source text, record_id uuid, project_id uuid, work_order_id uuid, discipline_id uuid, work_date date, class_id uuid, worker_id uuid, profile_id uuid, hours numeric, amount numeric, rate_id uuid, rate_source text)
  language plpgsql stable security definer set search_path = public, pg_temp as $$ begin raise exception 'labour code ran'; end $$;
select pg_temp.act_as('a1');
select throws_ok('select pg_temp.labour()', 'P0001', 'labour code ran', 'PLC-006 with the gate the read prices the hours');
select pg_temp.count_from(null);
select is((select count(*) from pg_temp.labour()), 0::bigint, 'PLC-006 counting off: no row, and no labour code runs');
select pg_temp.count_from('2026-10-01');
update labour_cost_settings set enabled = false where org_id = pg_temp.lid('a');
select is((select count(*) from pg_temp.labour()), 0::bigint, 'PLC-006 cost in money off: the same');
update labour_cost_settings set enabled = true where org_id = pg_temp.lid('a');
set local session_replication_role = replica;
insert into external_org_bindings (org_id, external_tier, site_url, secret_ref) values (pg_temp.lid('a'), 'erpnext', 'https://ledger.example.test', 'fixture');
set local session_replication_role = origin;
select is((select count(*) from pg_temp.labour()), 0::bigint, 'PLC-006 a ledger: the same');
select * from finish();
rollback;
