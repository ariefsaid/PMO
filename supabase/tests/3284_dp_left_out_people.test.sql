-- 3284_dp_left_out_people.test.sql — the people that the daily cost leaves out. Migrations under test: 3284 and 3312.
-- 3312 changed the rule behind LFT-013 and the own rate of LFT-014: one approved record without an amount is enough, and an own rate on some days of
-- the period does not pay for the other days. So L-23 and L-27 are on the list.
-- October 2026 has 22 working days. Every name is made up.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   mut:dpl_monthly .... 'LFT-006 ...'      mut:dpl_working .... 'LFT-007 ...'
--   mut:dpl_unpriced_monthly ... 'LFT-014 a rate by the month ...'
--   mut:dpl_open ....... 'LFT-004 ...'      mut:dpl_every_day .. 'LFT-002 no rate, with a home project on every day ...' (without the second part)
begin;
create extension if not exists pgtap;
select plan(23);

create function pg_temp.id(p text) returns uuid language sql immutable as $$ select ('32840000-0000-0000-0000-' || lpad(p, 12, '0'))::uuid $$;
insert into organizations (id, name, default_currency, default_timezone) values (pg_temp.id('a'), 'Left Out Org', 'IDR', 'Asia/Jakarta'), (pg_temp.id('b'), 'Other Org', 'IDR', 'Asia/Jakarta');
insert into projects (id, org_id, name, status, currency) values (pg_temp.id('c01'), pg_temp.id('a'), 'Warehouse South', 'Ongoing Project', 'IDR');
insert into labour_cost_classes (id, org_id, code, name) values (pg_temp.id('e01'), pg_temp.id('a'), 'dpl1', 'One');
insert into auth.users (id, email) values (pg_temp.id('a01'), 'dpl-1@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values (pg_temp.id('a01'), pg_temp.id('a'), 'Login', 'dpl-1@example.com', 'Engineer', 'active');
set local session_replication_role = replica;
insert into people (id, org_id, kind, code, name, profile_id, archived_at) values
  (pg_temp.id('f01'), pg_temp.id('a'), 'own', 'L-01', 'Nothing at all', null, null),
  (pg_temp.id('f02'), pg_temp.id('a'), 'own', 'L-02', 'Home, no rate', null, null),
  (pg_temp.id('f03'), pg_temp.id('a'), 'own', 'L-03', 'Rate, no record, no home', null, null),
  (pg_temp.id('f04'), pg_temp.id('a'), 'own', 'L-04', 'Rate and home', null, null),
  (pg_temp.id('f05'), pg_temp.id('a'), 'own', 'L-05', 'Monthly, one record', null, null),
  (pg_temp.id('f06'), pg_temp.id('a'), 'own', 'L-06', 'Daily, one record', null, null),
  (pg_temp.id('f07'), pg_temp.id('a'), 'own', 'L-07', 'Monthly, every working day', null, null),
  (pg_temp.id('f08'), pg_temp.id('a'), 'vendor', 'L-08', 'Vendor worker', null, null),
  (pg_temp.id('f09'), pg_temp.id('a'), 'own', 'L-09', 'Left on the first day', null, '2026-09-30 17:00+00'),
  (pg_temp.id('f10'), pg_temp.id('a'), 'own', 'L-10', 'Left on the second day', null, '2026-10-01 17:00+00'),
  (pg_temp.id('f11'), pg_temp.id('a'), 'own', 'L-11', 'Home from November', null, null),
  (pg_temp.id('f12'), pg_temp.id('a'), 'own', 'L-12', 'Record, no rate', null, null),
  (pg_temp.id('f13'), pg_temp.id('a'), 'own', 'L-13', 'Came back, former row', pg_temp.id('a01'), '2026-10-10 00:00+00'),
  (pg_temp.id('f14'), pg_temp.id('a'), 'own', 'L-14', 'Came back', pg_temp.id('a01'), null),
  (pg_temp.id('f15'), pg_temp.id('a'), 'own', 'L-15', 'Home ends in October', null, null),
  (pg_temp.id('f16'), pg_temp.id('a'), 'own', 'L-16', 'Home all the time, no rate', null, null),
  (pg_temp.id('f99'), pg_temp.id('b'), 'own', 'L-99', 'Other', null, null);
insert into labour_cost_rates (org_id, subject_kind, worker_id, class_id, basis, amount, effective_from)
  select pg_temp.id('a'), 'person', pg_temp.id(x.w), pg_temp.id('e01'), x.b, 100, '2026-01-01'
    from (values ('f03', 'monthly'), ('f04', 'monthly'), ('f05', 'monthly'), ('f06', 'daily'), ('f07', 'monthly'), ('f15', 'monthly')) x(w, b);
insert into people_home_projects (org_id, worker_id, project_id, starts_on) values
  (pg_temp.id('a'), pg_temp.id('f02'), pg_temp.id('c01'), '2026-10-31'), (pg_temp.id('a'), pg_temp.id('f04'), pg_temp.id('c01'), '2026-01-01'),
  (pg_temp.id('a'), pg_temp.id('f11'), pg_temp.id('c01'), '2026-11-01'), (pg_temp.id('a'), pg_temp.id('f15'), pg_temp.id('c01'), '2026-01-01'), (pg_temp.id('a'), pg_temp.id('f15'), null, '2026-10-30'), (pg_temp.id('a'), pg_temp.id('f16'), pg_temp.id('c01'), '2026-01-01');
insert into attendance_days (org_id, worker_id, work_order_id, project_id, work_date, status, hours, source, submitted_at, approved_at)
  select pg_temp.id('a'), pg_temp.id(x.w), gen_random_uuid(), pg_temp.id('c01'), x.d, 'present', 8, 'roster_tick', now(), now()
    from (values ('f05', date '2026-10-01'), ('f06', date '2026-10-01'), ('f12', date '2026-10-01'), ('f12', date '2026-10-02')) x(w, d)
  union all
  select pg_temp.id('a'), pg_temp.id('f07'), gen_random_uuid(), pg_temp.id('c01'), d::date, 'present', 8, 'roster_tick', now(), now()
    from generate_series(date '2026-10-01', date '2026-10-31', interval '1 day') d where extract(isodow from d) < 6;
set local session_replication_role = origin;
create temp table lft as select * from public.dp_left_out_people(pg_temp.id('a'), '2026-10-01', '2026-10-31');
create function pg_temp.of(p text) returns text language sql as $$ select string_agg(reason || ' ' || records, '; ') from lft where code = p $$;

select is(pg_temp.of('L-01'), 'no_rate_no_home 0', 'LFT-001 no rate and no home project');
select is(pg_temp.of('L-11'), 'no_rate_no_home 0', 'LFT-001 a home project that starts after the period does not count');
select is(pg_temp.of('L-02'), 'no_rate 0', 'LFT-002 no rate, with a home project on one day of the period');
select is(pg_temp.of('L-16'), 'no_rate 0', 'LFT-002 no rate, with a home project on every day of the period');
select is(pg_temp.of('L-12'), 'no_rate_no_home 2', 'LFT-003 the records of a person without a rate are counted');
select is(pg_temp.of('L-03'), 'no_record_no_home 0', 'LFT-004 a rate without a record and a home project');
select is(pg_temp.of('L-04'), null, 'LFT-005 a person with a rate and a home project is not listed');
select is(pg_temp.of('L-05'), 'uncharged_days 1', 'LFT-006 paid by the month with a working day that nobody carries');
select is(pg_temp.of('L-06'), null, 'LFT-006 a person paid by the day has no cost on a day without a record');
select is(pg_temp.of('L-07'), null, 'LFT-007 a record on every working day is never listed');
select is(pg_temp.of('L-15'), 'uncharged_days 0', 'LFT-008 a home project that ends inside the period leaves a day');
select is(concat_ws(' ', pg_temp.of('L-08'), pg_temp.of('L-09'), pg_temp.of('L-99')), '', 'LFT-009 a vendor''s worker, a person who left before the period and another organisation are not listed');
select is(pg_temp.of('L-10'), 'no_rate_no_home 0', 'LFT-009 a person who left inside the period is listed');
select is((select string_agg(code || ' ' || name || ' ' || (id = pg_temp.id('f14')), '; ') from lft where code in ('L-13', 'L-14')), 'L-14 Came back true', 'LFT-010 a person with a former and a live row is one line, under the live row');
select is((select count(*)::int from public.dp_left_out_people(pg_temp.id('b'), '2026-10-01', '2026-10-31')), 1, 'LFT-011 another organisation lists its own people only');
-- a role or a class rate that does not price the approved hours of the person
set local session_replication_role = replica;
insert into auth.users (id, email) select pg_temp.id('a1' || n), 'dpl-1' || n || '@example.com' from generate_series(1, 7) n;
insert into profiles (id, org_id, full_name, email, role, status)
  select pg_temp.id('a1' || n), pg_temp.id('a'), 'Login 1' || n, 'dpl-1' || n || '@example.com', (case n when 2 then 'Finance' when 4 then 'Executive' else 'Project Manager' end)::user_role, 'active' from generate_series(1, 7) n;
insert into people (id, org_id, kind, code, name, profile_id) select pg_temp.id('f2' || n), pg_temp.id('a'), 'own', 'L-2' || n, 'Person 2' || n, pg_temp.id('a1' || n) from generate_series(1, 7) n;
insert into labour_cost_rates (org_id, subject_kind, role_key, class_id, basis, amount, effective_from) values
  (pg_temp.id('a'), 'role', 'Project Manager', pg_temp.id('e01'), 'hourly', 100, '2026-01-01'), (pg_temp.id('a'), 'role', 'Executive', pg_temp.id('e01'), 'monthly', 100, '2026-01-01');
insert into labour_cost_rates (org_id, subject_kind, class_id, basis, amount, effective_from) values (pg_temp.id('a'), 'class', pg_temp.id('e01'), 'daily', 100, '2026-01-01');
insert into labour_cost_rates (org_id, subject_kind, worker_id, class_id, basis, amount, effective_from) values (pg_temp.id('a'), 'person', pg_temp.id('f27'), pg_temp.id('e01'), 'daily', 100, '2026-10-20');
insert into labour_class_assignments (org_id, worker_id, class_id, effective_from) values (pg_temp.id('a'), pg_temp.id('f22'), pg_temp.id('e01'), '2026-01-01');
insert into people_home_projects (org_id, worker_id, project_id, starts_on) select pg_temp.id('a'), pg_temp.id('f2' || n), pg_temp.id('c01'), '2026-01-01' from unnest(array[1, 5]) n;
insert into attendance_days (org_id, worker_id, work_order_id, project_id, work_date, status, hours, source, submitted_at, approved_at)
  select pg_temp.id('a'), pg_temp.id('f2' || n), gen_random_uuid(), pg_temp.id('c01'), '2026-10-01', 'present', 8, 'roster_tick', now(), now() from unnest(array[1, 3, 4, 7]) n;
insert into timesheets (id, org_id, user_id, week_start_date, status) select pg_temp.id('71' || n), pg_temp.id('a'), pg_temp.id('a1' || n), '2026-10-05', 'Approved' from unnest(array[2, 3]) n;
insert into timesheet_entries (org_id, timesheet_id, project_id, entry_date, hours) select pg_temp.id('a'), pg_temp.id('71' || n), pg_temp.id('c01'), '2026-10-06', 8 from unnest(array[2, 3]) n;
set local session_replication_role = origin;
insert into lft select * from public.dp_left_out_people(pg_temp.id('a'), '2026-10-01', '2026-10-31') l where l.code like 'L-2%';
select is(pg_temp.of('L-21'), 'no_rate 1', 'LFT-012 approved attendance of a person with a role rate by the hour and without a class has no rate');
select is(pg_temp.of('L-22'), 'no_rate_no_home 1', 'LFT-012 an approved timesheet of a person with a class rate only has no rate');
select is(pg_temp.of('L-23'), 'no_rate_no_home 2', 'LFT-013 an amount on one of the approved records does not hide the record without an amount');
select is(pg_temp.of('L-24'), 'uncharged_days 1', 'LFT-014 a rate by the month pays for every kind of record, so the reason is the days that nobody carries');
select is(pg_temp.of('L-25'), null, 'LFT-014 a person with a role rate and a home project, and without approved hours, is not listed');
select is(pg_temp.of('L-26'), 'no_record_no_home 0', 'LFT-014 without a home project the reason stays as it is');
select is(pg_temp.of('L-27'), 'no_rate_no_home 1', 'LFT-014 an own rate that starts after the approved hours does not keep a person off the list');
select is((select string_agg(code, ',' order by code) from public.dp_left_out_people(pg_temp.id('a'), '2026-10-01', '2026-10-31') l where l.code < 'L-20'), (select string_agg(code, ',' order by code) from lft where code < 'L-20'), 'LFT-015 the lines of the other people stay');
select * from finish();
rollback;
