-- 3362_left_out_hours_without_rate.test.sql — one approved record without an amount puts a person on the left-out list. Migration under test: 3362.
-- October 2026 has 22 working days. The 1st is a Thursday. Every name and amount is made up.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   mut:dpl_every_day ......... 'LFR-001 ...' (bool_or in place of bool_and)
--   mut:dpl_unpriced .......... 'LFR-003 ...' (without w.unpriced > 0)
--   mut:dpl_unpriced_monthly .. 'LFR-006 ...' (without the basis)
begin;
create extension if not exists pgtap;
select plan(12);

create function pg_temp.id(p text) returns uuid language sql immutable as $$ select ('33120000-0000-0000-0000-' || lpad(p, 12, '0'))::uuid $$;
insert into organizations (id, name, default_currency, default_timezone) values (pg_temp.id('a'), 'Late Rate Org', 'IDR', 'Asia/Jakarta');
insert into projects (id, org_id, name, status, currency) values (pg_temp.id('c01'), pg_temp.id('a'), 'Warehouse South', 'Ongoing Project', 'IDR');
insert into labour_cost_classes (id, org_id, code, name) values (pg_temp.id('e01'), pg_temp.id('a'), 'lfr1', 'One');
insert into auth.users (id, email) select pg_temp.id('a' || n), 'lfr-' || n || '@example.com' from generate_series(10, 21) n;
insert into profiles (id, org_id, full_name, email, role, status)
  select pg_temp.id('a' || n), pg_temp.id('a'), 'Login ' || n, 'lfr-' || n || '@example.com', (case when n in (16, 17, 18) then 'Executive' when n in (19, 20) then 'Engineer' else 'Finance' end)::user_role, 'active' from generate_series(10, 21) n;
set local session_replication_role = replica;
-- the role of 16 to 18 has a rate by the month up to the 19th, the role of 19 and 20 a rate by the hour, and the role of the others none
insert into people (id, org_id, kind, code, name, profile_id, archived_at)
  select pg_temp.id('f' || n), pg_temp.id('a'), 'own', 'R-' || n, 'Person ' || n, pg_temp.id('a' || n), case n when 20 then timestamptz '2026-10-09 17:00+00' end from generate_series(10, 21) n;
insert into labour_cost_rates (org_id, subject_kind, role_key, class_id, basis, amount, effective_from, effective_to) values
  (pg_temp.id('a'), 'role', 'Executive', pg_temp.id('e01'), 'monthly', 4400000, '2026-01-01', '2026-10-19'), (pg_temp.id('a'), 'role', 'Engineer', pg_temp.id('e01'), 'hourly', 50000, '2026-01-01', null);
insert into labour_cost_rates (org_id, subject_kind, worker_id, class_id, basis, amount, effective_from)
  select pg_temp.id('a'), 'person', pg_temp.id('f' || x.n), pg_temp.id('e01'), x.b, 100000, x.d
    from (values (10, 'daily', date '2026-10-20'), (11, 'hourly', '2026-10-20'), (12, 'daily', '2026-10-20'), (13, 'daily', '2026-10-20'), (14, 'monthly', '2026-10-02'), (15, 'monthly', '2026-10-02'),
                 (16, 'daily', '2026-10-20'), (17, 'daily', '2026-10-20'), (18, 'daily', '2026-10-21'), (21, 'daily', '2026-01-01')) x(n, b, d);
insert into people_home_projects (org_id, worker_id, project_id, starts_on) select pg_temp.id('a'), pg_temp.id('f' || n), pg_temp.id('c01'), '2026-01-01' from generate_series(10, 21) n where n not in (11, 17);
insert into attendance_days (org_id, worker_id, work_order_id, project_id, work_date, status, hours, source, submitted_at, approved_at)
  select pg_temp.id('a'), pg_temp.id('f' || x.n), gen_random_uuid(), pg_temp.id('c01'), x.d, 'present', 8, 'roster_tick', now(), case when x.approved then now() end
    from (values (10, date '2026-10-01', true), (11, '2026-10-01', true), (12, '2026-10-01', true), (12, '2026-10-21', true), (13, '2026-10-20', true), (13, '2026-10-21', true), (13, '2026-10-01', false),
                 (14, '2026-10-01', true), (14, '2026-10-05', true), (15, '2026-10-05', true), (16, '2026-10-01', true), (17, '2026-10-01', true), (18, '2026-10-20', true), (19, '2026-10-01', true), (20, '2026-10-12', true), (21, '2026-10-01', true)) x(n, d, approved);
set local session_replication_role = origin;
create temp table lfr as select * from public.dp_left_out_people(pg_temp.id('a'), '2026-10-01', '2026-10-31');
create function pg_temp.of(p text) returns text language sql as $$ select string_agg(reason || ' ' || records, '; ') from lfr where code = p $$;

select is(pg_temp.of('R-10'), 'no_rate 1', 'LFR-001 an own rate that starts after the approved hours leaves the hours without a rate');
select is(pg_temp.of('R-11'), 'no_rate_no_home 1', 'LFR-001 the same without a home project in the period');
select is(pg_temp.of('R-12'), 'no_rate 2', 'LFR-002 an amount on a later record does not hide the record without one, and both records are counted');
select is(pg_temp.of('R-13'), null, 'LFR-003 hours only after the start of the own rate: not listed, and hours that wait do not count');
select is(pg_temp.of('R-14'), 'no_rate 2', 'LFR-004 paid by the month from the second day, with approved hours on the day before');
select is(pg_temp.of('R-15'), null, 'LFR-005 paid by the month from the second day, without hours on the day before: not listed');
select is(pg_temp.of('R-16'), null, 'LFR-006 attendance on a day with a role rate by the month is paid by the month, so it is not without a rate');
select is(pg_temp.of('R-17'), 'uncharged_days 1', 'LFR-006 without a home project the reason of a person paid by the month stays');
select is(pg_temp.of('R-18'), 'no_rate 1', 'LFR-007 a day between the rate by the month and the own rate has no rate');
select is(pg_temp.of('R-19'), 'no_rate 1', 'LFR-008 attendance of a person with a role rate by the hour and without a class has no rate');
select is(pg_temp.of('R-20'), 'no_rate 1', 'LFR-009 approved hours without an amount after the archive date keep the person on the list');
select is(pg_temp.of('R-21'), null, 'LFR-010 a person with an own rate and a home project on every day is never listed');
select * from finish();
rollback;
