-- 3281_dp_cost_people.test.sql — the people cost of a day. Migrations under test: 3281 (rate segments and hours) and 3282 (the cost).
-- Part 1 (SEG) proves that the rate segments equal the day-by-day call of the people cost functions, for 50 people and 60 days.
-- Part 2 (PPL) uses amounts computed by hand. October 2026 has 22 working days. Every name and amount is made up.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   mut:dpp_cuts_class ....... 'SEG-001 ...'      mut:dpp_whole ......... 'PPL-005 ...', 'PPL-006 ...'
--   mut:dpd_switch ........... 'PPL-010 ...'      mut:dpp_archive ....... 'PPL-008 ...'
--   mut:dpp_home_latest ...... 'PPL-011 ...'      mut:dpp_working ....... 'PPL-004 ...'
--   mut:dpp_currency ......... 'PPL-014 ...'      mut:dpp_siblings ...... 'PPL-016 ...'
begin;
create extension if not exists pgtap;
select plan(36);

insert into organizations (id, name, default_currency, default_timezone) values
  ('32810000-0000-0000-0000-00000000000a', 'People Cost Org', 'IDR', 'Asia/Jakarta'), ('32810000-0000-0000-0000-00000000000b', 'Other Org', 'IDR', 'Asia/Jakarta');
create function pg_temp.id(p text) returns uuid language sql immutable as $$ select ('32810000-0000-0000-0000-' || lpad(p, 12, '0'))::uuid $$;
insert into projects (id, org_id, name, status, currency) values
  (pg_temp.id('c01'), pg_temp.id('a'), 'Warehouse South', 'Ongoing Project', 'IDR'), (pg_temp.id('c02'), pg_temp.id('a'), 'Harbour Road', 'Ongoing Project', 'IDR'),
  (pg_temp.id('c03'), pg_temp.id('a'), 'Depot', 'Ongoing Project', 'IDR'), (pg_temp.id('c04'), pg_temp.id('a'), 'Dollar site', 'Ongoing Project', 'USD'),
  (pg_temp.id('c09'), pg_temp.id('b'), 'Other site', 'Ongoing Project', 'IDR');
insert into labour_cost_classes (id, org_id, code, name) values (pg_temp.id('e01'), pg_temp.id('a'), 'dp1', 'One'), (pg_temp.id('e02'), pg_temp.id('a'), 'dp2', 'Two');

-- ── part 1: segments and the day-by-day call ────────────────────────────────────────────────────────
-- 50 people. Every second one has a login. Own rates start on many days, overlap and end. Some hold classes, some have nothing.
insert into auth.users (id, email) select pg_temp.id('a' || lpad(n::text, 3, '0')), 'dpp-' || n || '@example.com' from generate_series(1, 60) n;
insert into profiles (id, org_id, full_name, email, role, status)
  select pg_temp.id('a' || lpad(n::text, 3, '0')), pg_temp.id('a'), 'Login ' || n, 'dpp-' || n || '@example.com', (case when n % 4 = 0 then 'Engineer' else 'Executive' end)::user_role, 'active'
    from generate_series(1, 60) n;
insert into people (id, org_id, kind, code, name, profile_id)
  select pg_temp.id('5' || lpad(n::text, 3, '0')), pg_temp.id('a'), 'own', 'SEG-' || n, 'Person ' || n, case when n % 2 = 0 then pg_temp.id('a' || lpad(n::text, 3, '0')) end
    from generate_series(1, 50) n;
set local session_replication_role = replica;
-- a former row of the same login, with a rate of its own
insert into people (id, org_id, kind, code, name, profile_id, archived_at)
  select pg_temp.id('6' || lpad(n::text, 3, '0')), pg_temp.id('a'), 'own', 'OLD-' || n, 'Former ' || n, pg_temp.id('a' || lpad(n::text, 3, '0')), '2026-10-05' from unnest(array[8, 16, 24]) n;
insert into labour_cost_rates (org_id, subject_kind, worker_id, class_id, basis, amount, effective_from, effective_to)
  select pg_temp.id('a'), 'person', pg_temp.id('5' || lpad(n::text, 3, '0')), pg_temp.id('e01'), (array['monthly', 'daily', 'hourly'])[1 + (n + k) % 3], 1000 * n + k,
         date '2026-09-01' + (n * 7 + k * 23) % 75, case when (n + k) % 3 <> 0 then date '2026-09-01' + (n * 7 + k * 23) % 75 + 10 + n % 9 end
    from generate_series(1, 50) n cross join generate_series(0, 2) k where n % 5 <> 0;
insert into labour_cost_rates (org_id, subject_kind, worker_id, class_id, basis, amount, effective_from)
  select pg_temp.id('a'), 'person', pg_temp.id('6' || lpad(n::text, 3, '0')), pg_temp.id('e01'), 'daily', 77, '2026-09-25' from unnest(array[8, 16, 24]) n;
insert into labour_cost_rates (org_id, subject_kind, person_id, class_id, basis, amount, effective_from, effective_to)
  select pg_temp.id('a'), 'person', pg_temp.id('a' || lpad(n::text, 3, '0')), pg_temp.id('e01'), 'monthly', 88, '2026-10-02', '2026-10-20' from unnest(array[10, 30]) n;
insert into labour_cost_rates (org_id, subject_kind, role_key, class_id, basis, amount, effective_from, effective_to) values
  (pg_temp.id('a'), 'role', 'Engineer', pg_temp.id('e01'), 'monthly', 500, '2026-08-01', '2026-10-12'), (pg_temp.id('a'), 'role', 'Engineer', pg_temp.id('e01'), 'monthly', 600, '2026-10-20', null);
insert into labour_cost_rates (org_id, subject_kind, class_id, basis, amount, effective_from, effective_to) values
  (pg_temp.id('a'), 'class', pg_temp.id('e01'), 'daily', 300, '2026-08-01', '2026-09-30'), (pg_temp.id('a'), 'class', pg_temp.id('e01'), 'daily', 310, '2026-10-01', null),
  (pg_temp.id('a'), 'class', pg_temp.id('e02'), 'monthly', 9000, '2026-09-28', null);
-- persons 5, 10, 15 ... hold class one until the 9th of October and class two from the 10th. They have no own rate (10 and 30 have one on the login).
insert into labour_class_assignments (org_id, worker_id, class_id, effective_from, effective_to)
  select pg_temp.id('a'), pg_temp.id('5' || lpad(n::text, 3, '0')), pg_temp.id(x.class), x.f, x.t from generate_series(5, 45, 5) n, (values ('e01', date '2026-09-24', date '2026-10-09'), ('e02', date '2026-10-10', null::date)) x(class, f, t);
-- an archived rate and an archived assignment price nothing
insert into labour_cost_rates (org_id, subject_kind, worker_id, class_id, basis, amount, effective_from, archived_at) values (pg_temp.id('a'), 'person', pg_temp.id('5005'), pg_temp.id('e01'), 'daily', 999, '2026-09-22', now());
insert into labour_class_assignments (org_id, worker_id, class_id, effective_from, archived_at) values (pg_temp.id('a'), pg_temp.id('5005'), pg_temp.id('e02'), '2026-09-26', now());
set local session_replication_role = origin;

create temp table seg as select s.* from public.dp_person_rate_segments(pg_temp.id('a'), array(select id from people where org_id = pg_temp.id('a')), '2026-09-20', '2026-11-18') s;
create temp table by_day as
  select p.id as worker_id, d::date as day, r.basis, r.amount, r.day_hours, r.month_hours, r.overtime_multiplier, r.source
    from people p cross join generate_series(date '2026-09-20', date '2026-11-18', interval '1 day') d
    left join lateral (
      select x.* from (
        select o.basis, o.amount, o.day_hours, o.month_hours, o.overtime_multiplier, 'own' as source, 1 as sort from public.labour_own_rate_for(p.org_id, p.id, p.profile_id, d::date) o
        union all select o.basis, o.amount, o.day_hours, o.month_hours, o.overtime_multiplier, 'role', 2 from public.labour_rate_for(p.org_id, p.profile_id, d::date) o where o.subject_kind = 'role'
        union all select o.basis, o.amount, o.day_hours, o.month_hours, o.overtime_multiplier, 'class', 3
                    from public.labour_class_for(p.org_id, p.id, d::date) a cross join lateral public.labour_class_rate_for(p.org_id, a.class_id, d::date) o) x
       order by x.sort limit 1) r on true
   where p.org_id = pg_temp.id('a');
select is((select count(distinct day)::int || ' days, ' || count(distinct worker_id) filter (where worker_id::text like '%5___')::int || ' people' from by_day), '60 days, 50 people', 'SEG-000 the comparison covers 50 people and 60 days');
select is_empty($$
  select b.worker_id, b.day, b.basis, b.amount, b.day_hours, b.month_hours, b.overtime_multiplier, b.source from by_day b
  except all
  select b.worker_id, b.day, s.basis, s.amount, s.day_hours, s.month_hours, s.overtime_multiplier, s.source from by_day b left join seg s on s.worker_id = b.worker_id and b.day between s.valid_from and s.valid_to$$,
  'SEG-001 on every day the segment is the rate of the day-by-day call');
select is((select string_agg(distinct source, ',' order by source) from seg), 'class,own,role', 'SEG-002 the comparison holds own, role and class rates');
select is_empty($$select 1 from seg a join seg b on a.worker_id = b.worker_id and a.valid_from < b.valid_from and a.valid_to >= b.valid_from$$, 'SEG-003 two segments of one person never overlap');
select is((select string_agg(source || ' ' || basis || ' ' || amount::int || ' ' || valid_from || '..' || valid_to, '; ' order by valid_from) from seg where worker_id = pg_temp.id('5005')),
  'class daily 300 2026-09-24..2026-09-30; class daily 310 2026-10-01..2026-10-09; class monthly 9000 2026-10-10..2026-11-18', 'SEG-004 a person who changes class on the 10th, after a new rate of the first class, has three segments');
select is((select count(*)::int from public.dp_person_rate_segments(pg_temp.id('b'), array(select worker_id from seg), '2026-09-20', '2026-11-18')), 0, 'SEG-005 another organisation finds no rate');

-- ── part 2: the worked example ──────────────────────────────────────────────────────────────────────
insert into people (id, org_id, kind, code, name, profile_id, archived_at) values
  (pg_temp.id('f01'), pg_temp.id('a'), 'own', 'W-1', 'Ayu', null, null), (pg_temp.id('f02'), pg_temp.id('a'), 'own', 'W-2', 'Budi', null, null),
  (pg_temp.id('f03'), pg_temp.id('a'), 'own', 'W-3', 'Citra', null, null), (pg_temp.id('f05'), pg_temp.id('a'), 'own', 'W-5', 'Eka', null, '2026-10-15 17:30+00'),
  (pg_temp.id('f06'), pg_temp.id('a'), 'own', 'W-6', 'Fajar', pg_temp.id('a051'), null), (pg_temp.id('f07'), pg_temp.id('a'), 'own', 'W-7', 'Gita', null, null),
  (pg_temp.id('f08'), pg_temp.id('a'), 'own', 'W-8', 'Hadi', null, null), (pg_temp.id('f0a'), pg_temp.id('a'), 'own', 'W-10', 'Joko, former row', pg_temp.id('a052'), '2026-10-11 17:00+00'),
  (pg_temp.id('f0b'), pg_temp.id('a'), 'own', 'W-11', 'Joko', pg_temp.id('a052'), null), (pg_temp.id('f0c'), pg_temp.id('a'), 'own', 'W-12', 'Indra', null, null);
set local session_replication_role = replica;
insert into people (id, org_id, kind, code, name) values (pg_temp.id('f04'), pg_temp.id('a'), 'vendor', 'W-4', 'Vendor worker');
insert into labour_cost_rates (org_id, subject_kind, worker_id, class_id, basis, amount, effective_from, effective_to) values
  (pg_temp.id('a'), 'person', pg_temp.id('f01'), pg_temp.id('e01'), 'monthly', 10000000, '2026-01-01', null),
  (pg_temp.id('a'), 'person', pg_temp.id('f02'), pg_temp.id('e01'), 'monthly', 6000000, '2026-10-16', null),
  (pg_temp.id('a'), 'person', pg_temp.id('f03'), pg_temp.id('e01'), 'monthly', 5000000, '2026-01-01', '2026-10-09'),
  (pg_temp.id('a'), 'person', pg_temp.id('f03'), pg_temp.id('e01'), 'monthly', 7000000, '2026-10-10', null),
  (pg_temp.id('a'), 'person', pg_temp.id('f0c'), pg_temp.id('e01'), 'monthly', 5000000, '2026-01-01', '2026-10-09'),
  (pg_temp.id('a'), 'person', pg_temp.id('f0c'), pg_temp.id('e01'), 'monthly', 7000000, '2026-10-10', null),
  (pg_temp.id('a'), 'person', pg_temp.id('f04'), pg_temp.id('e01'), 'monthly', 4000000, '2026-01-01', null),
  (pg_temp.id('a'), 'person', pg_temp.id('f05'), pg_temp.id('e01'), 'monthly', 2200000, '2026-01-01', null),
  (pg_temp.id('a'), 'person', pg_temp.id('f06'), pg_temp.id('e01'), 'monthly', 8000000, '2026-01-01', null),
  (pg_temp.id('a'), 'person', pg_temp.id('f08'), pg_temp.id('e01'), 'monthly', 3300000, '2026-01-01', null),
  (pg_temp.id('a'), 'person', pg_temp.id('f0a'), pg_temp.id('e01'), 'monthly', 4400000, '2026-01-01', null);
set local session_replication_role = origin;
insert into people_home_projects (org_id, worker_id, project_id, starts_on) values
  (pg_temp.id('a'), pg_temp.id('f01'), pg_temp.id('c01'), '2026-01-01'), (pg_temp.id('a'), pg_temp.id('f02'), pg_temp.id('c03'), '2026-10-16'),
  (pg_temp.id('a'), pg_temp.id('f03'), pg_temp.id('c02'), '2026-01-01'), (pg_temp.id('a'), pg_temp.id('f03'), pg_temp.id('c03'), '2026-10-20'), (pg_temp.id('a'), pg_temp.id('f03'), null, '2026-10-29'),
  (pg_temp.id('a'), pg_temp.id('f05'), pg_temp.id('c03'), '2026-01-01'), (pg_temp.id('a'), pg_temp.id('f07'), pg_temp.id('c02'), '2026-10-05'), (pg_temp.id('a'), pg_temp.id('f07'), null, '2026-10-07'),
  (pg_temp.id('a'), pg_temp.id('f08'), pg_temp.id('c04'), '2026-01-01'),
  (pg_temp.id('a'), pg_temp.id('f0a'), pg_temp.id('c03'), '2026-01-01'), (pg_temp.id('a'), pg_temp.id('f0b'), pg_temp.id('c02'), '2026-10-12'),
  (pg_temp.id('a'), pg_temp.id('f0c'), pg_temp.id('c03'), '2026-01-01');

create function pg_temp.att(p_worker text, p_project text, p_date date, p_hours numeric, p_approved boolean default true, p_overtime numeric default null) returns void language sql as $$
  insert into attendance_days (org_id, worker_id, work_order_id, project_id, work_date, status, hours, overtime_hours, source, submitted_at, approved_at)
  values (pg_temp.id('a'), pg_temp.id(p_worker), gen_random_uuid(), pg_temp.id(p_project), p_date, 'present', p_hours, p_overtime, 'roster_tick', now(), case when p_approved then now() end) $$;
create function pg_temp.sheet(p_login text, p_project text, p_date date, p_hours numeric, p_status text default 'Approved') returns void language sql as $$
  with t as (insert into timesheets (org_id, user_id, week_start_date, status) values (pg_temp.id('a'), pg_temp.id(p_login), date_trunc('week', p_date)::date, p_status::timesheet_status)
             on conflict (user_id, week_start_date) do update set status = excluded.status returning id)
  insert into timesheet_entries (org_id, timesheet_id, project_id, entry_date, hours) select pg_temp.id('a'), t.id, pg_temp.id(p_project), p_date, p_hours from t $$;
set local session_replication_role = replica;
select pg_temp.att('f01', 'c01', '2026-10-01', 6), pg_temp.att('f01', 'c02', '2026-10-01', 2);
select pg_temp.att('f01', 'c02', '2026-10-03', 8);                                                                       -- a Saturday
select pg_temp.att('f01', 'c02', '2026-10-05', 0);                                                                       -- zero hours
select pg_temp.att('f01', 'c02', '2026-10-06', 8, false);                                                                -- waits
select pg_temp.att('f01', 'c01', '2026-10-07', 3), pg_temp.att('f01', 'c02', '2026-10-07', 2, true, 1), pg_temp.att('f01', 'c03', '2026-10-07', 1);
select pg_temp.att('f04', 'c01', '2026-10-01', 8);                                                                       -- the vendor's worker
select pg_temp.att('f05', 'c01', '2026-10-16', 8);                                                                       -- on the archive date
select pg_temp.sheet('a051', 'c01', '2026-10-06', 4), pg_temp.att('f06', 'c01', '2026-10-06', 8), pg_temp.att('f06', 'c02', '2026-10-06', 4);
select pg_temp.sheet('a051', 'c02', '2026-10-13', 8, 'Submitted');
select pg_temp.sheet('a052', 'c01', '2026-10-06', 8);                                                                    -- Joko, while the former row is in force
select pg_temp.att('f07', 'c01', '2026-10-06', 5), pg_temp.att('f07', 'c03', '2026-10-06', 3);                           -- no rate, two projects
set local session_replication_role = origin;

create temp table cost as select c.* from public.dp_cost_people(pg_temp.id('a'), array[pg_temp.id('c01'), pg_temp.id('c02'), pg_temp.id('c03'), pg_temp.id('c04'), pg_temp.id('c09')], '2026-10-01', '2026-10-31') c;
-- The cost of some people alone. The records of the others go away inside a block that an exception undoes.
create function pg_temp.only(p_worker text[], p_projects text[], p_from date, p_to date) returns table (project text, day date, amount numeric, unused numeric, missing integer, records integer, hours numeric)
language plpgsql as $$
declare v_keep uuid[] := array(select pg_temp.id(x) from unnest(p_worker) x);
begin
  begin
    set local session_replication_role = replica;
    delete from attendance_days where org_id = pg_temp.id('a') and worker_id <> all (v_keep);
    delete from people_home_projects where org_id = pg_temp.id('a') and worker_id <> all (v_keep);
    delete from timesheets t where t.org_id = pg_temp.id('a') and not exists (select 1 from people w where w.profile_id = t.user_id and w.id = any (v_keep));
    delete from timesheet_entries e where e.org_id = pg_temp.id('a') and not exists (select 1 from timesheets t where t.id = e.timesheet_id);
    create temp table one on commit drop as select c.* from public.dp_cost_people(pg_temp.id('a'), array(select pg_temp.id(x) from unnest(p_projects) x), p_from, p_to) c where c.group_key = 'people_monthly';
    raise exception using errcode = 'DPX00', message = (select coalesce(jsonb_agg(to_jsonb(o)), '[]')::text from one o);
  exception when sqlstate 'DPX00' then
    return query select right(x ->> 'project_id', 3), (x ->> 'work_date')::date, (x ->> 'amount')::numeric, (x ->> 'unused_amount')::numeric, (x ->> 'missing_count')::int, (x ->> 'record_count')::int, trim_scale((x ->> 'hours')::numeric)
      from jsonb_array_elements(sqlerrm::jsonb) x;
  end;
end $$;
create temp table ayu as select * from pg_temp.only('{f01}', '{c01,c02,c03}', '2026-10-01', '2026-10-31');

select is((select string_agg(project || ' ' || amount || ' ' || unused || ' ' || hours, '; ' order by project) from ayu where day = '2026-10-01'),
  'c01 340909.09 0 6; c02 113636.36 0 2', 'PPL-001 6 hours and 2 hours split the daily part, and the two parts add up to 454545.45');
select is((select string_agg(project || ' ' || amount || ' ' || unused || ' ' || records, '; ') from ayu where day = '2026-10-02'), 'c01 454545.45 454545.45 1', 'PPL-002 a day without a record is unused capacity of the home project');
select is((select string_agg(project || ' ' || amount || ' ' || unused, '; ') from ayu where day = '2026-10-05'), 'c01 454545.45 454545.45', 'PPL-003 a record with zero hours is no record');
select is((select string_agg(project || ' ' || amount || ' ' || unused, '; ') from ayu where day = '2026-10-06'), 'c01 454545.45 454545.45', 'PPL-003 a record that waits is no record');
select is((select count(*)::int from ayu where day in ('2026-10-03', '2026-10-04')), 0, 'PPL-004 work on a non-working day adds no monthly cost');
select is((select amount from ayu where day = '2026-10-30'), 454545.55, 'PPL-005 the last working day carries the remainder');
select is((select sum(amount) from ayu), 10000000.00, 'PPL-005 the parts of the month add up to the monthly cost');
select is((select string_agg(project || ' ' || hours, '; ' order by project) || ' = ' || sum(amount) from ayu where day = '2026-10-07'), 'c01 3; c02 3; c03 1 = 454545.45', 'PPL-005 three projects, with overtime hours in the split, add up to the daily part');
select is((select count(*) || ' days of ' || string_agg(distinct amount::text, ',') || ' from ' || min(day) from pg_temp.only('{f02}', '{c03}', '2026-10-01', '2026-10-31')), '11 days of 272727.27 from 2026-10-16',
  'PPL-006 half a month of employment: each day is one part of 22 and no remainder');
select is((select string_agg(x.n || ' x ' || x.amount, '; ' order by x.amount) from (select count(*) n, amount from pg_temp.only('{f03}', '{c02,c03}', '2026-10-01', '2026-10-28') group by amount) x), '7 x 227272.73; 13 x 318181.82',
  'PPL-007 each day uses the rate in force that day');
select is((select string_agg(amount::text, ',' order by day) from pg_temp.only('{f0c}', '{c03}', '2026-10-29', '2026-10-30')), '318181.82,318181.82', 'PPL-007 a month with two rates has no remainder');
select is((select count(*) || ' days to ' || max(day) || ' = ' || sum(amount) from pg_temp.only('{f05}', '{c01,c03}', '2026-10-01', '2026-10-31')), '11 days to 2026-10-15 = 1100000.00',
  'PPL-008 the cost stops on the archive date in the time zone of the organisation');
select is((select count(*)::int from pg_temp.only('{f04}', '{c01}', '2026-10-01', '2026-10-31')), 0, 'PPL-009 a vendor''s worker has no labour cost');
select is((select string_agg(project || ' ' || amount || ' ' || hours, '; ' order by project) from pg_temp.only('{f06}', '{c01,c02}', '2026-10-06', '2026-10-06')), 'c01 181818.18 4; c02 181818.18 4',
  'PPL-010 the timesheet wins over attendance on one project and day, and the other project keeps its attendance');
select is((select string_agg(x.project || ' ' || x.a || '..' || x.b, '; ' order by x.project) from (select project, min(day) a, max(day) b from pg_temp.only('{f03}', '{c02,c03}', '2026-10-01', '2026-10-31') group by project) x),
  'c02 2026-10-01..2026-10-19; c03 2026-10-20..2026-10-28', 'PPL-011 a move keeps the earlier days, and a home project that ended charges nobody');
select is((select string_agg(project || ' ' || day || ' ' || missing || ' ' || amount, '; ' order by day, project) from pg_temp.only('{f07}', '{c01,c02,c03}', '2026-10-01', '2026-10-31')),
  'c02 2026-10-05 1 0; c01 2026-10-06 1 0; c03 2026-10-06 1 0', 'PPL-012 a person without a rate is missing on the record projects, else on the home project');
select is((select count(*) || ' ' || sum(amount) from pg_temp.only('{f01}', '{c02}', '2026-10-01', '2026-10-31')), (select count(*) || ' ' || sum(amount) from ayu where project = 'c02'),
  'PPL-013 one project alone shows the same share as all projects together');
select is((select string_agg(distinct amount || ' ' || unused_amount || ' ' || foreign_count || ' ' || foreign_amounts::text, '; ') from cost where project_id = pg_temp.id('c04') and work_date < '2026-10-30'), '0 0 1 {"IDR": 150000.00}',
  'PPL-014 a project in another currency leaves the amount out and states it');
select is((select count(*)::int from cost where project_id = pg_temp.id('c09')), 0, 'PPL-015 a project of another organisation gives no row');
select is((select count(*)::int from public.dp_cost_people(pg_temp.id('b'), array[pg_temp.id('c01'), pg_temp.id('c09')], '2026-10-01', '2026-10-31')), 0, 'PPL-015 another organisation reads no people cost');
select is((select count(*) || ' ' || sum(amount) || ' ' || max(records) from pg_temp.only('{f0a,f0b}', '{c01,c02,c03}', '2026-10-01', '2026-10-31')), '22 4400000.00 1', 'PPL-016 a person with a former and a live row costs once a day');
select is((select string_agg(extract(day from day)::text, ',' order by day) from pg_temp.only('{f0a,f0b}', '{c03}', '2026-10-01', '2026-10-31')), '1,2,5,7,8,9', 'PPL-016 hours of the live row take the day from the home project of the former row');
select is((select string_agg(distinct group_key || ' ' || failed || ' ' || estimate_amount || ' ' || pending_amount, '; ') from cost where group_key = 'people_monthly'), 'people_monthly false 0 0', 'PPL-017 a monthly cost is no estimate and nothing waits');
select is_empty($$select project_id, work_date, group_key from cost group by 1, 2, 3 having count(*) > 1$$, 'PPL-017 one row per project, day and group');
-- Ayu 10000000, Budi 11 x 272727.27, Citra 7 x 227272.73 + 13 x 318181.82, Eka 1100000, Fajar 181818.18 x 2 (no home project), Joko 4400000, Indra 7 x 227272.73 + 15 x 318181.82
select is((select sum(amount) from cost where group_key = 'people_monthly'), 10000000 + 2999999.97 + 1590909.11 + 13 * 318181.82 + 1100000 + 363636.36 + 4400000 + 1590909.11 + 15 * 318181.82, 'PPL-018 the whole month of all projects adds up to the cent');
select is((select sum(amount) || ' ' || sum(unused_amount) || ' ' || sum(record_count) from generate_series(date '2026-10-01', date '2026-10-31', interval '1 day') d
            cross join lateral public.dp_cost_people(pg_temp.id('a'), array[pg_temp.id('c01'), pg_temp.id('c02'), pg_temp.id('c03'), pg_temp.id('c04')], d::date, d::date) c where c.group_key = 'people_monthly'),
  (select sum(amount) || ' ' || sum(unused_amount) || ' ' || sum(record_count) from cost where group_key = 'people_monthly'), 'PPL-019 31 reads of one day equal one read of the month');
insert into org_non_working_dates (org_id, work_date, label) select pg_temp.id('a'), d::date, 'Shutdown' from generate_series(date '2026-12-01', date '2026-12-31', interval '1 day') d;
select lives_ok($$select * from public.dp_cost_people(pg_temp.id('a'), array[pg_temp.id('c01'), pg_temp.id('c03')], '2026-12-01', '2026-12-31')$$, 'PPL-020 a month without a working day is no error');
select is((select count(*)::int from public.dp_cost_people(pg_temp.id('a'), array[pg_temp.id('c01'), pg_temp.id('c03')], '2026-12-01', '2026-12-31') where group_key = 'people_monthly'), 0, 'PPL-020 a month without a working day has no monthly cost');
select is((select string_agg(has_function_privilege(r, f, 'execute')::text, ',') from unnest(array['anon', 'authenticated']) r, unnest(array['public.dp_people_places(uuid,uuid[],date,date)', 'public.dp_cost_people(uuid,uuid[],date,date)',
  'public.dp_person_rate_segments(uuid,uuid[],date,date)']) f where to_regprocedure(f) is not null and has_function_privilege(r, f, 'execute')), null, 'PPL-021 no client role calls a function that names a person');
-- each kind of record is priced by its own order of rates, so a range says which rate it has
select is((select string_agg(distinct coalesce(s.source, 'none') || ' ' || (s.source is not distinct from g.source), ', ' order by coalesce(s.source, 'none') || ' ' || (s.source is not distinct from g.source))
             from people p cross join lateral public.dp_person_spans(pg_temp.id('a'), array[p.id], '2026-10-01', '2026-10-31') s left join seg g on g.worker_id = p.id and s.from_day between g.valid_from and g.valid_to
            where p.org_id = pg_temp.id('a') and p.code like 'SEG-%'), 'class true, none true, own true, role true', 'PPL-022 a range has the source of its rate');
select * from finish();
rollback;
