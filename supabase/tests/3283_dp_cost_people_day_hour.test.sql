-- 3283_dp_cost_people_day_hour.test.sql — people paid by the day or hour, head counts and hours that wait. Migration under test: 3283.
-- Part 1 (HRS) reads the hours from attendance and timesheets, in a function here, and compares the hours of dp_people_lines with them on generated data.
-- Part 3 (DHR-022 and later) is November 2026: what waits takes the rate that it has after the approval.
-- Part 2 (DHR) uses amounts computed by hand. October 2026 has 22 working days. Every name and amount is made up.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   mut:dpd_basis ........ 'DHR-004 ...'      mut:dpd_vendor_crew .. 'DHR-006 ...'
--   mut:dpd_bare_days .... 'DHR-021 ...'      mut:dpd_bare_waits . 'DHR-018 ...'     mut:dpd_wait_missing . 'DHR-020 ...'
--   mut:dpd_wait_source .. 'DHR-022 ...', 'DHR-024 ...'     mut:dpd_wait_class .. 'DHR-022 ...', 'DHR-026 ...'     mut:dpd_class_days ... 'DHR-026 ...'
--   mut:dpd_no_rate ...... 'DHR-009 ...'      mut:dpd_wait_once .... 'DHR-012 ...'     mut:dpd_switch ...... 'DHR-001 ...'
begin;
create extension if not exists pgtap;
select plan(44);

create function pg_temp.id(p text) returns uuid language sql immutable as $$ select ('32830000-0000-0000-0000-' || lpad(p, 12, '0'))::uuid $$;
insert into organizations (id, name, default_currency, default_timezone) values (pg_temp.id('a'), 'Day Hour Org', 'IDR', 'Asia/Jakarta'), (pg_temp.id('b'), 'Other Org', 'IDR', 'Asia/Jakarta');
insert into projects (id, org_id, name, status, currency) values
  (pg_temp.id('c01'), pg_temp.id('a'), 'Warehouse South', 'Ongoing Project', 'IDR'), (pg_temp.id('c02'), pg_temp.id('a'), 'Harbour Road', 'Ongoing Project', 'IDR'),
  (pg_temp.id('c04'), pg_temp.id('a'), 'Dollar site', 'Ongoing Project', 'USD'), (pg_temp.id('c09'), pg_temp.id('b'), 'Other site', 'Ongoing Project', 'IDR');
insert into labour_cost_classes (id, org_id, code, name) values (pg_temp.id('e01'), pg_temp.id('a'), 'dpd1', 'One'), (pg_temp.id('e02'), pg_temp.id('a'), 'dpd2', 'Two');
insert into auth.users (id, email) select pg_temp.id('a' || lpad(n::text, 2, '0')), 'dpd-' || n || '@example.com' from generate_series(1, 30) n;
insert into profiles (id, org_id, full_name, email, role, status) select pg_temp.id('a' || lpad(n::text, 2, '0')), pg_temp.id('a'), 'Login ' || n, 'dpd-' || n || '@example.com', 'Engineer', 'active' from generate_series(1, 30) n;
set local session_replication_role = replica;

-- ── part 1: the same hours as before ────────────────────────────────────────────────────────────────
create function pg_temp.old_hours(p_org uuid, p_workers uuid[], p_from date, p_to date) returns table (worker_id uuid, project_id uuid, work_date date, hours numeric) language sql stable as $$
  with who as materialized (
    select w.id, w.profile_id from public.people w where w.org_id = p_org and w.id = any(p_workers) and w.kind = 'own'
  ), sheets as materialized (
    select t.user_id, e.project_id, e.entry_date, e.hours
      from public.timesheets t join public.timesheet_entries e on e.timesheet_id = t.id and e.org_id = p_org
     where t.org_id = p_org and t.status = 'Approved' and t.user_id in (select who.profile_id from who)
       and e.hours > 0 and e.entry_date between p_from and p_to
  ), holder as (
    select distinct on (w.profile_id) w.profile_id, w.id from public.people w
     where w.org_id = p_org and w.profile_id in (select who.profile_id from who)
     order by w.profile_id, (w.archived_at is null) desc, w.archived_at desc, w.id
  )
  select x.id, x.project_id, x.work_date, sum(x.hours) from (
    select h.id, s.project_id, s.entry_date as work_date, s.hours from sheets s join holder h on h.profile_id = s.user_id join who on who.id = h.id
    union all
    select a.worker_id, a.project_id, a.work_date, a.hours + coalesce(a.overtime_hours, 0)
      from public.attendance_days a join who on who.id = a.worker_id
     where a.org_id = p_org and a.status = 'present' and a.approved_at is not null and a.timesheet_entry_id is null
       and a.hours + coalesce(a.overtime_hours, 0) > 0 and a.work_date between p_from and p_to
       and not exists (select 1 from sheets s where s.user_id = who.profile_id and s.project_id = a.project_id and s.entry_date = a.work_date)) x
   group by x.id, x.project_id, x.work_date $$;
create function pg_temp.line_hours(p_org uuid, p_workers uuid[], p_from date, p_to date) returns table (worker_id uuid, project_id uuid, work_date date, hours numeric) language sql as $$
  select l.worker_id, l.project_id, l.work_date, sum(l.hours) from public.dp_people_lines(p_org, p_workers, p_from, p_to) l group by 1, 2, 3 $$;
insert into people (id, org_id, kind, code, name, profile_id, archived_at)
  select pg_temp.id('5' || lpad(n::text, 2, '0')), pg_temp.id('a'), case when n > 36 then 'vendor' else 'own' end, 'HRS-' || n, 'Person ' || n,
         case when n <= 20 then pg_temp.id('a' || lpad(n::text, 2, '0')) end, case when n in (30, 31) then timestamptz '2026-09-10' end from generate_series(1, 40) n;
insert into people (id, org_id, kind, code, name, profile_id, archived_at)
  select pg_temp.id('6' || lpad(n::text, 2, '0')), pg_temp.id('a'), 'own', 'HRF-' || n, 'Former ' || n, pg_temp.id('a' || lpad(n::text, 2, '0')), '2026-09-12' from unnest(array[3, 9]) n;
insert into timesheets (id, org_id, user_id, week_start_date, status)
  select pg_temp.id('70' || lpad(n::text, 2, '0') || w), pg_temp.id('a'), pg_temp.id('a' || lpad(n::text, 2, '0')), date '2026-09-07' + 7 * w, (array['Approved', 'Approved', 'Submitted', 'Draft'])[1 + (n + w) % 4]::timesheet_status
    from generate_series(1, 20) n cross join generate_series(0, 1) w;
insert into timesheet_entries (org_id, timesheet_id, project_id, entry_date, hours)
  select t.org_id, t.id, pg_temp.id(p), t.week_start_date + d, (ascii(right(p, 1)) + d * 3 + extract(day from t.week_start_date)::int) % 9
    from timesheets t cross join unnest(array['c01', 'c02']) p cross join generate_series(0, 5) d where t.org_id = pg_temp.id('a') and (d + ascii(right(p, 1))) % 3 <> 0;
insert into attendance_days (org_id, worker_id, work_order_id, project_id, work_date, status, hours, overtime_hours, source, submitted_at, approved_at, timesheet_entry_id)
  select w.org_id, w.id, gen_random_uuid(), pg_temp.id(p), date '2026-09-07' + d, case when x.k % 11 = 0 then 'absent' else 'present' end, case when x.k % 11 <> 0 then x.k % 9 end,
         case when x.k % 11 <> 0 and x.k % 4 = 0 then 1.5 end, 'roster_tick', now(), case when x.k % 7 <> 0 then now() end, case when x.k % 13 = 0 then gen_random_uuid() end
    from people w cross join unnest(array['c01', 'c02', 'c04']) p cross join generate_series(0, 12) d
   cross join lateral (select abs(hashtext(w.code || p || d)) % 1000 as k) x where w.org_id = pg_temp.id('a') and x.k % 3 <> 0;
create temp table everyone as select array_agg(id) as ids from people where org_id = pg_temp.id('a');
select cmp_ok((select count(*)::int from pg_temp.line_hours(pg_temp.id('a'), (select ids from everyone), '2026-09-01', '2026-09-30')), '>', 400, 'HRS-001 the comparison holds many days');
select is_empty($$(select * from pg_temp.line_hours(pg_temp.id('a'), (select ids from everyone), '2026-09-01', '2026-09-30') except all select * from pg_temp.old_hours(pg_temp.id('a'), (select ids from everyone), '2026-09-01', '2026-09-30'))
  union all (select * from pg_temp.old_hours(pg_temp.id('a'), (select ids from everyone), '2026-09-01', '2026-09-30') except all select * from pg_temp.line_hours(pg_temp.id('a'), (select ids from everyone), '2026-09-01', '2026-09-30'))$$,
  'HRS-002 the hours equal the hours read from attendance and timesheets');
select is_empty($$(select * from pg_temp.line_hours(pg_temp.id('a'), array[pg_temp.id('503'), pg_temp.id('525')], '2026-09-09', '2026-09-11') except all select * from pg_temp.old_hours(pg_temp.id('a'), array[pg_temp.id('503'), pg_temp.id('525')], '2026-09-09', '2026-09-11'))
  union all (select * from pg_temp.old_hours(pg_temp.id('a'), array[pg_temp.id('603')], '2026-09-01', '2026-09-30') except all select * from pg_temp.line_hours(pg_temp.id('a'), array[pg_temp.id('603')], '2026-09-01', '2026-09-30'))$$,
  'HRS-003 the same for some people, a few days and a former row');

-- the segments follow the order of people cost: own first, then the role (timesheet) or the class (attendance)
insert into labour_cost_rates (org_id, subject_kind, worker_id, class_id, basis, amount, effective_from, effective_to)
  select pg_temp.id('a'), 'person', pg_temp.id('5' || lpad(n::text, 2, '0')), pg_temp.id('e01'), 'daily', 1000 + n, date '2026-09-08' + n % 5, date '2026-09-14' + n % 3 from generate_series(1, 36, 3) n;
insert into labour_cost_rates (org_id, subject_kind, role_key, class_id, basis, amount, effective_from, effective_to) values (pg_temp.id('a'), 'role', 'Engineer', pg_temp.id('e01'), 'hourly', 50, '2026-09-01', '2026-09-30');
insert into labour_cost_rates (org_id, subject_kind, class_id, basis, amount, effective_from, effective_to) values (pg_temp.id('a'), 'class', pg_temp.id('e02'), 'daily', 700, '2026-09-01', '2026-09-30');
insert into labour_class_assignments (org_id, worker_id, class_id, effective_from, effective_to) select pg_temp.id('a'), pg_temp.id('5' || n), pg_temp.id('e02'), '2026-09-09', '2026-09-16' from generate_series(21, 36) n;
create temp table sourced as
  select l.source, l.rate_source, s.source as segment_source, l.record_id
    from public.labour_cost_lines(p_from => '2026-09-01', p_to => '2026-09-30', p_lock_org => pg_temp.id('a')) l
    left join public.dp_person_rate_segments(pg_temp.id('a'), (select ids from everyone), '2026-09-01', '2026-09-30') s on s.worker_id = l.worker_id and l.work_date between s.valid_from and s.valid_to
   where l.source = 'timesheet_entry' or l.profile_id is null;
select is((select string_agg(distinct source || ' ' || coalesce(rate_source, 'none'), ', ' order by source || ' ' || coalesce(rate_source, 'none')) from sourced), 'attendance_day class, attendance_day none, attendance_day own, timesheet_entry own, timesheet_entry role',
  'HRS-004 the lines hold every kind of rate');
select is_empty($$select * from sourced where rate_source is distinct from segment_source$$, 'HRS-004 on every line the segment has the source of the rate that people cost used');

-- ── part 2: amounts by hand, in October ─────────────────────────────────────────────────────────────
insert into people (id, org_id, kind, code, name, profile_id, archived_at) values
  (pg_temp.id('f01'), pg_temp.id('a'), 'own', 'D-1', 'Dian, daily', null, null), (pg_temp.id('f02'), pg_temp.id('a'), 'own', 'D-2', 'Hana, hourly', pg_temp.id('a22'), null),
  (pg_temp.id('f03'), pg_temp.id('a'), 'own', 'D-3', 'Mira, monthly', null, null), (pg_temp.id('f04'), pg_temp.id('a'), 'vendor', 'D-4', 'Vendor worker', null, null),
  (pg_temp.id('f05'), pg_temp.id('a'), 'own', 'D-5', 'Class worker', null, null), (pg_temp.id('f06'), pg_temp.id('a'), 'own', 'D-6', 'Left', null, '2026-10-06 17:00+00'),
  (pg_temp.id('f07'), pg_temp.id('a'), 'own', 'D-7', 'No rate', null, null), (pg_temp.id('f08'), pg_temp.id('a'), 'own', 'D-8', 'No rate, with a login', pg_temp.id('a26'), null);
insert into labour_cost_rates (org_id, subject_kind, worker_id, person_id, class_id, basis, amount, overtime_multiplier, effective_from, effective_to) values
  (pg_temp.id('a'), 'person', pg_temp.id('f01'), null, pg_temp.id('e01'), 'daily', 200000, 1.5, '2026-01-01', '2026-10-11'),
  (pg_temp.id('a'), 'person', pg_temp.id('f01'), null, pg_temp.id('e01'), 'monthly', 4400000, 1, '2026-10-12', null),
  (pg_temp.id('a'), 'person', pg_temp.id('f02'), null, pg_temp.id('e01'), 'hourly', 33333.33, 1, '2026-01-01', null),
  (pg_temp.id('a'), 'person', pg_temp.id('f03'), null, pg_temp.id('e01'), 'monthly', 8800000, 1, '2026-01-01', null),
  (pg_temp.id('a'), 'person', pg_temp.id('f04'), null, pg_temp.id('e01'), 'daily', 999999, 1, '2026-01-01', null),
  (pg_temp.id('a'), 'person', pg_temp.id('f06'), null, pg_temp.id('e01'), 'daily', 100000, 1, '2026-01-01', null),
  (pg_temp.id('a'), 'person', null, pg_temp.id('a23'), pg_temp.id('e01'), 'monthly', 1730000, 1, '2026-01-01', '2026-10-25'),
  (pg_temp.id('a'), 'person', null, pg_temp.id('a23'), pg_temp.id('e01'), 'hourly', 12000, 1, '2026-10-28', null);      -- without a rate on the 26th and 27th
insert into labour_cost_rates (org_id, subject_kind, class_id, basis, amount, effective_from) values (pg_temp.id('a'), 'class', pg_temp.id('e01'), 'daily', 160000, '2026-01-01');
insert into labour_class_assignments (org_id, worker_id, class_id, effective_from) values (pg_temp.id('a'), pg_temp.id('f05'), pg_temp.id('e01'), '2026-01-01');
insert into people_home_projects (org_id, worker_id, project_id, starts_on) values (pg_temp.id('a'), pg_temp.id('f01'), pg_temp.id('c02'), '2026-01-01'), (pg_temp.id('a'), pg_temp.id('f03'), pg_temp.id('c02'), '2026-01-01');
insert into crews (id, org_id, code, name, kind, vendor_company_id) values (pg_temp.id('d01'), pg_temp.id('a'), 'DPD-1', 'Own crew', 'own', null), (pg_temp.id('d02'), pg_temp.id('a'), 'DPD-2', 'Vendor crew', 'vendor', gen_random_uuid());
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency) values (pg_temp.id('b01'), pg_temp.id('a'), pg_temp.id('c01'), 'WO-DPD', 'Work', 'Issued', 0, 'exclusive', 0, 'IDR');
create function pg_temp.att(p_worker text, p_project text, p_date date, p_hours numeric, p_approved boolean default true, p_overtime numeric default null) returns void language sql as $$
  insert into attendance_days (org_id, worker_id, work_order_id, project_id, work_date, status, hours, overtime_hours, source, submitted_at, approved_at)
  values (pg_temp.id('a'), pg_temp.id(p_worker), gen_random_uuid(), pg_temp.id(p_project), p_date, 'present', p_hours, p_overtime, 'roster_tick', now(), case when p_approved then now() end) $$;
create function pg_temp.sheet(p_login text, p_project text, p_date date, p_hours numeric, p_status text default 'Approved') returns void language sql as $$
  with t as (insert into timesheets (org_id, user_id, week_start_date, status) values (pg_temp.id('a'), pg_temp.id(p_login), date_trunc('week', p_date)::date, p_status::timesheet_status)
             on conflict (user_id, week_start_date) do update set status = excluded.status returning id)
  insert into timesheet_entries (org_id, timesheet_id, project_id, entry_date, hours) select pg_temp.id('a'), t.id, pg_temp.id(p_project), p_date, p_hours from t $$;
select pg_temp.att('f01', 'c01', '2026-10-01', 6), pg_temp.att('f01', 'c02', '2026-10-01', 2, true, 2);   -- 8 hours and 2 hours of overtime
select pg_temp.att('f01', 'c01', '2026-10-03', 4);                                                       -- a Saturday
select pg_temp.att('f01', 'c01', '2026-10-13', 8);                                                       -- paid by the month from the 12th
select pg_temp.sheet('a22', 'c01', '2026-10-01', 3), pg_temp.att('f02', 'c01', '2026-10-01', 8);
select pg_temp.att('f03', 'c01', '2026-10-02', 8), pg_temp.att('f03', 'c01', '2026-10-10', 8);           -- paid by the month, and a Saturday
select pg_temp.att('f04', 'c01', '2026-10-05', 8);
select pg_temp.att('f05', 'c04', '2026-10-05', 4);
select pg_temp.att('f06', 'c01', '2026-10-06', 8), pg_temp.att('f06', 'c01', '2026-10-07', 8);
select pg_temp.att('f07', 'c01', '2026-10-08', 8), pg_temp.att('f07', 'c01', '2026-10-17', 8);           -- a working day and a Saturday
select pg_temp.sheet('a23', 'c01', '2026-10-09', 5), pg_temp.sheet('a24', 'c01', '2026-10-09', 5);       -- logins without a people row: with a rate and without
insert into headcount_days (org_id, work_order_id, crew_id, class_id, work_date, head_count, approved_at, approved_by) values
  (pg_temp.id('a'), pg_temp.id('b01'), pg_temp.id('d01'), pg_temp.id('e01'), '2026-10-12', 3, now(), pg_temp.id('a01')),
  (pg_temp.id('a'), pg_temp.id('b01'), pg_temp.id('d01'), pg_temp.id('e02'), '2026-10-12', 2, now(), pg_temp.id('a01')),
  (pg_temp.id('a'), pg_temp.id('b01'), pg_temp.id('d02'), pg_temp.id('e01'), '2026-10-12', 50, now(), pg_temp.id('a01')),
  (pg_temp.id('a'), pg_temp.id('b01'), pg_temp.id('d01'), pg_temp.id('e01'), '2026-10-14', 9, null, null);
-- what waits
select pg_temp.att('f01', 'c01', '2026-10-06', 4, false, 1);                                             -- daily
select pg_temp.att('f01', 'c02', '2026-10-01', 5, false);                                                -- an approved record of the same project and day exists
select pg_temp.sheet('a22', 'c02', '2026-10-20', 3, 'Submitted'), pg_temp.att('f02', 'c02', '2026-10-20', 8, false);   -- the same hours in both
select pg_temp.att('f03', 'c01', '2026-10-21', 8, false);                                                -- monthly
select pg_temp.att('f04', 'c01', '2026-10-21', 8, false);                                                -- vendor
select pg_temp.att('f05', 'c04', '2026-10-21', 8, false);                                                -- another currency
select pg_temp.sheet('a23', 'c01', '2026-10-22', 5, 'Submitted'), pg_temp.sheet('a24', 'c01', '2026-10-22', 4, 'Submitted'), pg_temp.sheet('a23', 'c04', '2026-10-23', 2, 'Submitted');   -- logins without a people row: with a rate, without, and on a project in another currency
select pg_temp.att('f07', 'c01', '2026-10-27', 8, false);                                                -- no rate
select pg_temp.sheet('a26', 'c02', '2026-10-27', 8, 'Submitted'), pg_temp.att('f08', 'c02', '2026-10-27', 8, false);   -- no rate, the same hours in both
select pg_temp.sheet('a23', 'c02', d::date, 2, 'Submitted') from generate_series(timestamp '2026-10-26', '2026-10-29', interval '1 day') d where extract(day from d) <> 27;
insert into headcount_days (org_id, work_order_id, crew_id, class_id, work_date, head_count) values (pg_temp.id('a'), pg_temp.id('b01'), pg_temp.id('d01'), pg_temp.id('e02'), '2026-10-28', 2);   -- a class without a rate
set local session_replication_role = origin;

create temp table dh as select * from public.dp_cost_people(pg_temp.id('a'), array[pg_temp.id('c01'), pg_temp.id('c02'), pg_temp.id('c04'), pg_temp.id('c09')], '2026-10-01', '2026-10-31');
create function pg_temp.of(p_day date, p_group text default 'people_day_hour') returns text language sql as $$
  select string_agg(right(project_id::text, 3) || ' ' || amount || ' missing ' || missing_count || ' people ' || record_count || ' hours ' || trim_scale(hours), '; ' order by project_id) from dh where work_date = p_day and group_key = p_group $$;

select is((select count(*)::int from dh where group_key = 'people_day_hour' and amount > 0) > 0, not public.labour_cost_enabled(pg_temp.id('a')), 'DHR-001 the cost counts while the labour money switch is off');
-- Dian: 6 h x 25000 = 150000 on c01. On c02 2 h x 25000 + 2 h x 25000 x 1.5 = 125000. Hana: 3 h x 33333.33 = 99999.99 on c01.
select is(pg_temp.of('2026-10-01'), 'c01 249999.99 missing 0 people 2 hours 9; c02 125000.00 missing 0 people 1 hours 4', 'DHR-002 the day and hour amounts are the amounts of labour_cost_lines, overtime included');
select is(pg_temp.of('2026-10-03'), 'c01 100000.00 missing 0 people 1 hours 4', 'DHR-003 work on a non-working day counts for a person paid by the day');
select is(pg_temp.of('2026-10-02'), null, 'DHR-004 the hours of a person paid by the month add no second cost');
select is(pg_temp.of('2026-10-10'), null, 'DHR-004 nor on a non-working day');
select is(coalesce(pg_temp.of('2026-10-13'), '-') || ' / ' || pg_temp.of('2026-10-13', 'people_monthly'), '- / c01 200000.00 missing 0 people 1 hours 8; c02 400000.00 missing 0 people 1 hours 0', 'DHR-005 a person who changes to a monthly rate moves to the monthly group on that day');
select is(pg_temp.of('2026-10-12'), 'c01 480000.00 missing 1 people 5 hours 24', 'DHR-006 head counts at the class rate, a class without a rate is missing, a vendor crew is no labour cost');
select is(pg_temp.of('2026-10-05'), 'c04 0 missing 0 people 1 hours 4', 'DHR-007 a vendor''s worker has no labour cost');
select is((select foreign_count || ' ' || foreign_amounts from dh where work_date = '2026-10-05' and group_key = 'people_day_hour'), '1 {"IDR": 80000.00}', 'DHR-007 a project in another currency leaves the amount out and states it');
select is(concat_ws(' / ', pg_temp.of('2026-10-06'), pg_temp.of('2026-10-07')), 'c01 100000.00 missing 0 people 1 hours 8', 'DHR-008 the cost stops on the archive date');
select is(coalesce(pg_temp.of('2026-10-08'), '-') || ' / ' || (select string_agg(missing_count::text, ',') from dh where work_date = '2026-10-08' and group_key = 'people_monthly' and project_id = pg_temp.id('c01')), '- / 1', 'DHR-009 a person without a rate is missing once on a working day');
select is(pg_temp.of('2026-10-17'), 'c01 0 missing 1 people 1 hours 8', 'DHR-009 and on a non-working day');
select is(pg_temp.of('2026-10-09'), 'c01 50000.00 missing 1 people 2 hours 10', 'DHR-010 a login without a people row costs the amount of people cost, or is missing');
select is((select string_agg(right(project_id::text, 3) || ' ' || extract(day from work_date) || ' ' || amount || ' ' || pending_amount || ' ' || record_count, '; ' order by work_date) from dh where pending_amount <> 0), 'c01 6 100000.00 125000.00 1; c01 14 0 1440000.00 0; c02 20 0 99999.99 0; c01 22 0 50000.00 0; c02 28 0 24000.00 0; c02 29 0 24000.00 0',
  'DHR-011 waiting hours at the hourly equivalent and a waiting head count of 9 at 160,000, beside the amount and not inside it');
select is((select pending_amount from dh where work_date = '2026-10-20' and group_key = 'people_day_hour'), 99999.99, 'DHR-012 hours that wait in a timesheet and in attendance count once');
select is((select coalesce(sum(pending_amount), 0) from dh where work_date in ('2026-10-01', '2026-10-21')), 0::numeric, 'DHR-012 nothing waits for hours already approved, a monthly rate, a vendor''s worker or another currency');
create function pg_temp.waits(p_day date) returns text language sql as $$
  select string_agg(right(project_id::text, 3) || ' ' || right(group_key, 8) || ' ' || amount || ' waits ' || pending_amount || ' missing ' || missing_count || ' foreign ' || foreign_count || ' ' || foreign_amounts, '; ' order by project_id, group_key)
    from dh where work_date = p_day and not (project_id = pg_temp.id('c02') and group_key = 'people_monthly') $$;       -- without the two people who stay at c02 by the month
select is(pg_temp.waits('2026-10-22'), 'c01 day_hour 0 waits 50000.00 missing 1 foreign 0 {}', 'DHR-018 submitted hours of a login without a people row wait at the price of its approved hours, and without a rate they are missing. Nothing is unused');
select is(pg_temp.waits('2026-10-23'), 'c04 day_hour 0 waits 0 missing 0 foreign 1 {}', 'DHR-018 on a project in another currency they mark the day, and the amount stays out');
select is(pg_temp.waits('2026-10-21'), 'c04 day_hour 0 waits 0 missing 0 foreign 1 {}', 'DHR-019 so do the waiting hours of a person, and hours of a person paid by the month or of a vendor''s worker mark nothing');
select is(pg_temp.waits('2026-10-27'), 'c01 day_hour 0 waits 0 missing 1 foreign 0 {}; c02 day_hour 0 waits 0 missing 1 foreign 0 {}', 'DHR-020 waiting hours of a person without a rate are missing, and the same hours in both records once');
select is(pg_temp.waits('2026-10-28'), 'c01 day_hour 0 waits 0 missing 1 foreign 0 {}; c02 day_hour 0 waits 24000.00 missing 0 foreign 0 {}', 'DHR-020 a waiting head count of a class without a rate is missing');
select is(pg_temp.waits('2026-10-26'), 'c02 day_hour 0 waits 0 missing 1 foreign 0 {}', 'DHR-021 waiting hours of a login take the rate of their own day, also when a rate ends and a later one starts in the period');
select is((select sum(pending_amount) || ' ' || sum(missing_count) from public.dp_cost_people(pg_temp.id('a'), array[pg_temp.id('c01')], '2026-10-22', '2026-10-22')), '50000.00 1', 'DHR-018 a read of the one day gives the same');
select is((select string_agg(distinct unused_amount || ' ' || estimate_amount || ' ' || failed, ';') from dh where group_key = 'people_day_hour'), '0 0 false', 'DHR-013 no unused capacity and no estimate');
-- 249999.99 + 125000 + 100000 + 100000 + 480000 + 50000
select is((select sum(amount) from dh where group_key = 'people_day_hour'), 1104999.99, 'DHR-014 the month adds up to the cent');
-- Mira 8800000. Dian from the 12th: 15 of 22 days x 200000
select is((select sum(amount) from dh where group_key = 'people_monthly'), 11800000.00, 'DHR-014 the monthly group adds up to the cent beside it');
select is_empty($$select project_id, work_date, group_key from dh group by 1, 2, 3 having count(*) > 1$$, 'DHR-015 one row per project, day and group');
select is((select sum(amount) || ' ' || sum(pending_amount) || ' ' || sum(missing_count) from generate_series(date '2026-10-01', date '2026-10-31', interval '1 day') d cross join lateral public.dp_cost_people(pg_temp.id('a'), array[pg_temp.id('c01'), pg_temp.id('c02')], d::date, d::date)),
  (select sum(amount) || ' ' || sum(pending_amount) || ' ' || sum(missing_count) from dh where project_id <> pg_temp.id('c04')), 'DHR-016 31 reads of one day equal one read of the month');
select is((select count(*)::int from public.dp_cost_people(pg_temp.id('b'), array[pg_temp.id('c01')], '2026-10-01', '2026-10-31')), 0, 'DHR-017 another organisation reads nothing');
-- ── part 3: what waits takes the rate of its kind of record, in November ────────────────────────────
-- A timesheet takes the own rate, else the role rate. Attendance takes the own rate, else the class rate. One day of 8 hours at 160,000 is 20,000 for an hour.
set local session_replication_role = replica;
update profiles set role = 'Finance' where id = pg_temp.id('a27');                       -- a role without a rate
update profiles set role = 'Project Manager' where id = pg_temp.id('a28');               -- a role with a rate by the month
insert into people (id, org_id, kind, code, name, profile_id) values
  (pg_temp.id('801'), pg_temp.id('a'), 'own', 'W-1', 'Role by the hour and a class', pg_temp.id('a21')), (pg_temp.id('802'), pg_temp.id('a'), 'own', 'W-2', 'Role by the hour, no class', pg_temp.id('a25')),
  (pg_temp.id('803'), pg_temp.id('a'), 'own', 'W-3', 'Class only', pg_temp.id('a27')), (pg_temp.id('804'), pg_temp.id('a'), 'own', 'W-4', 'Role by the month and a class', pg_temp.id('a28')),
  (pg_temp.id('805'), pg_temp.id('a'), 'own', 'W-5', 'Own rate and a class', pg_temp.id('a29')), (pg_temp.id('806'), pg_temp.id('a'), 'own', 'W-6', 'Changes class', pg_temp.id('a30'));
insert into labour_cost_rates (org_id, subject_kind, role_key, class_id, basis, amount, effective_from) values
  (pg_temp.id('a'), 'role', 'Engineer', pg_temp.id('e01'), 'hourly', 40000, '2026-11-01'), (pg_temp.id('a'), 'role', 'Project Manager', pg_temp.id('e01'), 'monthly', 4200000, '2026-11-01');
insert into labour_cost_rates (org_id, subject_kind, class_id, basis, amount, effective_from) values (pg_temp.id('a'), 'class', pg_temp.id('e02'), 'monthly', 1730000, '2026-11-12');
insert into labour_cost_rates (org_id, subject_kind, worker_id, class_id, basis, amount, effective_from) values (pg_temp.id('a'), 'person', pg_temp.id('805'), pg_temp.id('e01'), 'hourly', 12345, '2026-01-01');
insert into labour_class_assignments (org_id, worker_id, class_id, effective_from, effective_to) values
  (pg_temp.id('a'), pg_temp.id('801'), pg_temp.id('e01'), '2026-01-01', null), (pg_temp.id('a'), pg_temp.id('803'), pg_temp.id('e01'), '2026-01-01', null), (pg_temp.id('a'), pg_temp.id('804'), pg_temp.id('e01'), '2026-01-01', null),
  (pg_temp.id('a'), pg_temp.id('805'), pg_temp.id('e01'), '2026-01-01', null), (pg_temp.id('a'), pg_temp.id('806'), pg_temp.id('e01'), '2026-01-01', '2026-11-10'), (pg_temp.id('a'), pg_temp.id('806'), pg_temp.id('e02'), '2026-11-11', null);
create function pg_temp.class_calls() returns bigint language plpgsql as $$   -- how often one read of November asks for the class of a person
declare v_before bigint; v_after bigint;
begin
  select coalesce(sum(s.calls), 0) into v_before from pg_stat_xact_user_functions s where s.funcname = 'labour_class_for';
  perform count(*) from public.dp_cost_people(pg_temp.id('a'), array[pg_temp.id('c01')], '2026-11-01', '2026-11-30');
  select coalesce(sum(s.calls), 0) into v_after from pg_stat_xact_user_functions s where s.funcname = 'labour_class_for';
  return v_after - v_before;
end $$;
set local track_functions = 'all';
create temp table asked (n int, calls bigint);
select pg_temp.att('801', 'c01', '2026-11-20', 1), pg_temp.sheet('a21', 'c01', '2026-11-13', 2, 'Submitted'), pg_temp.att('805', 'c01', '2026-11-06', 2, false);   -- no attendance waits on a role rate
insert into asked select 0, pg_temp.class_calls();
select pg_temp.att('801', 'c01', '2026-11-02', 5, false);
insert into asked select 1, pg_temp.class_calls();
select pg_temp.att('801', 'c01', d::date, 1, false) from generate_series(timestamp '2026-11-16', '2026-11-19', interval '1 day') d;
insert into asked select 5, pg_temp.class_calls();
select pg_temp.att('802', 'c01', '2026-11-03', 4, false);
select pg_temp.sheet('a27', 'c01', '2026-11-04', 3, 'Submitted'), pg_temp.att('803', 'c01', '2026-11-25', 3, false);
select pg_temp.att('804', 'c01', '2026-11-05', 8, false);
select pg_temp.sheet('a29', 'c01', '2026-11-09', 3, 'Submitted');
select pg_temp.att('806', 'c01', d::date, 2, false) from generate_series(timestamp '2026-11-10', '2026-11-12', interval '1 day') d;
create function pg_temp.november() returns table (day int, amount numeric, pending numeric, missing int) language sql as $$
  select extract(day from c.work_date)::int, c.amount, c.pending_amount, c.missing_count
    from public.dp_cost_people(pg_temp.id('a'), array[pg_temp.id('c01')], '2026-11-01', '2026-11-30') c where c.group_key = 'people_day_hour' $$;
create temp table before_it as select * from pg_temp.november();
update attendance_days set approved_at = now() where org_id = pg_temp.id('a') and work_date >= '2026-11-01';
update timesheets set status = 'Approved' where org_id = pg_temp.id('a') and week_start_date >= '2026-11-01';
create temp table after_it as select * from pg_temp.november();
set local session_replication_role = origin;
create function pg_temp.both(p_day int) returns text language sql as $$
  select coalesce((select pending || ' missing ' || missing from before_it where day = p_day), '-') || ' / ' || coalesce((select amount || ' missing ' || missing from after_it where day = p_day), '-') $$;
select is(pg_temp.both(2), '100000.00 missing 0 / 100000.00 missing 0', 'DHR-022 waiting attendance of a person with a role rate by the hour takes the class rate, before and after the approval');
select is(pg_temp.both(3), '0 missing 1 / 0 missing 1', 'DHR-023 without a class it has no rate and is missing, before and after the approval');
select is(pg_temp.both(4), '0 missing 1 / 0 missing 1', 'DHR-024 a class rate never prices a timesheet, before and after the approval');
select is(pg_temp.both(25), '60000.00 missing 0 / 60000.00 missing 0', 'DHR-024 and it prices the attendance of the same person');
select is(pg_temp.both(13), '80000.00 missing 0 / 80000.00 missing 0', 'DHR-025 a waiting timesheet takes the role rate');
select is(pg_temp.both(5), '- / -', 'DHR-025 attendance of a person whose role is paid by the month waits for nothing, also with a class');
select is(pg_temp.both(6) || ', ' || pg_temp.both(9), '24690.00 missing 0 / 24690.00 missing 0, 37035.00 missing 0 / 37035.00 missing 0', 'DHR-025 an own rate prices both kinds of record');
select is(pg_temp.both(10) || ', ' || pg_temp.both(11) || ', ' || pg_temp.both(12), '40000.00 missing 0 / 40000.00 missing 0, 0 missing 1 / 0 missing 1, 20000.00 missing 0 / 20000.00 missing 0',
  'DHR-026 the class of the day decides, also when the class or its rate changes inside the range of the role rate, and a class rate by the month has a price for an hour');
select is((select string_agg(b.day || ' ' || b.pending || ' ' || coalesce(a.amount::text, '-'), '; ') from before_it b left join after_it a on a.day = b.day where b.day <> 20 and (a.amount, a.missing) is distinct from (b.pending, b.missing)), null,
  'DHR-027 no day changes its amount or its missing count by the approval');
select is((select string_agg((a.calls - z.calls)::text, ',' order by a.n) from asked a join asked z on z.n = 0), '0,1,1', 'DHR-028 the class is asked once for a person and a range of days, and not at all when no attendance waits on a role rate');
select * from finish();
rollback;
