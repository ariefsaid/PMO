-- 3055: labour cost by class uses exactly the class and rate that labour_class_for and labour_class_rate_for return for each day.
begin;
create extension if not exists pgtap;
select plan(8);
insert into organizations (id, name, default_currency) values ('30550000-0000-0000-0000-00000000000a', '3055 org', 'IDR');
insert into auth.users (id, email) values ('30550000-0000-0000-0000-0000000000a1', '3055-admin@example.test');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('30550000-0000-0000-0000-0000000000a1', '30550000-0000-0000-0000-00000000000a', 'Admin', '3055-admin@example.test', 'Admin', 'active');
insert into projects (id, org_id, name, status, currency) values
  ('30550000-0000-0000-0000-0000000000d1', '30550000-0000-0000-0000-00000000000a', 'Site', 'Ongoing Project', 'IDR'),
  ('30550000-0000-0000-0000-0000000000d2', '30550000-0000-0000-0000-00000000000a', 'Second site', 'Ongoing Project', 'IDR');
-- Source rows only: this file proves the read, not each record's create path.
set local session_replication_role = replica;
-- Worker 3 also keeps timesheets: hours approved on 1 January, no hours on 2 January, hours not yet approved on 5 January.
insert into people (id, org_id, code, name, profile_id) values
  ('30550000-0000-0000-0000-000000000003', '30550000-0000-0000-0000-00000000000a', 'W-3', 'Booked', '30550000-0000-0000-0000-0000000000a1');
insert into timesheets (id, org_id, user_id, week_start_date, status) values
  ('30550000-0000-0000-0000-0000000000f1', '30550000-0000-0000-0000-00000000000a', '30550000-0000-0000-0000-0000000000a1', '2025-12-29', 'Approved'),
  ('30550000-0000-0000-0000-0000000000f2', '30550000-0000-0000-0000-00000000000a', '30550000-0000-0000-0000-0000000000a1', '2026-01-05', 'Submitted'),
  ('30550000-0000-0000-0000-0000000000f3', '30550000-0000-0000-0000-00000000000a', '30550000-0000-0000-0000-0000000000a1', '2026-01-12', 'Approved');
insert into timesheet_entries (org_id, timesheet_id, project_id, entry_date, hours)
select '30550000-0000-0000-0000-00000000000a', ('30550000-0000-0000-0000-0000000000' || t)::uuid, '30550000-0000-0000-0000-0000000000d1', d::date, h
  from (values ('f1', '2026-01-01', 8), ('f1', '2026-01-02', 0), ('f2', '2026-01-05', 8), ('f3', '2026-01-12', 8)) x(t, d, h);
insert into labour_cost_settings (org_id, enabled) values ('30550000-0000-0000-0000-00000000000a', true);
insert into labour_class_assignments (org_id, worker_id, class_id, effective_from, effective_to, archived_at) values
  ('30550000-0000-0000-0000-00000000000a', '30550000-0000-0000-0000-000000000001', '30550000-0000-0000-0000-0000000000c1', '2026-01-01', null, null),
  ('30550000-0000-0000-0000-00000000000a', '30550000-0000-0000-0000-000000000001', '30550000-0000-0000-0000-0000000000c2', '2026-01-03', '2026-01-04', null),
  ('30550000-0000-0000-0000-00000000000a', '30550000-0000-0000-0000-000000000001', '30550000-0000-0000-0000-0000000000c2', '2026-01-02', null, now()),
  ('30550000-0000-0000-0000-00000000000a', '30550000-0000-0000-0000-000000000003', '30550000-0000-0000-0000-0000000000c1', '2026-01-12', null, null);
insert into labour_cost_rates (org_id, subject_kind, class_id, basis, amount, overtime_multiplier, day_hours, effective_from, effective_to, archived_at) values
  ('30550000-0000-0000-0000-00000000000a', 'class', '30550000-0000-0000-0000-0000000000c1', 'hourly', 10, 2, 8, '2026-01-01', null, null),
  ('30550000-0000-0000-0000-00000000000a', 'class', '30550000-0000-0000-0000-0000000000c1', 'hourly', 99, 2, 8, '2026-01-01', null, now()),
  ('30550000-0000-0000-0000-00000000000a', 'class', '30550000-0000-0000-0000-0000000000c1', 'hourly', 20, 2, 8, '2026-01-05', '2026-01-05', null),
  ('30550000-0000-0000-0000-00000000000a', 'class', '30550000-0000-0000-0000-0000000000c2', 'daily', 400, 1, 8, '2026-01-04', null, null);
-- Six days of worker 1, one day of worker 2, who has no class, and three days of worker 3.
insert into attendance_days (org_id, worker_id, work_order_id, project_id, work_date, status, hours, overtime_hours, source, approved_at)
select '30550000-0000-0000-0000-00000000000a', ('30550000-0000-0000-0000-00000000000' || w)::uuid, '30550000-0000-0000-0000-0000000000e1',
       '30550000-0000-0000-0000-0000000000d1', d::date, 'present', 8, 1, 'phone_check_in', now()
  from (values (1, '2025-12-31'), (1, '2026-01-01'), (1, '2026-01-02'), (1, '2026-01-03'), (1, '2026-01-04'), (1, '2026-01-05'), (2, '2026-01-02'),
               (3, '2026-01-01'), (3, '2026-01-02'), (3, '2026-01-05')) x(w, d);
-- Worker 3 is on both sites on 12 January. The first site's day is already in the approved timesheet.
insert into attendance_days (org_id, worker_id, work_order_id, project_id, work_date, status, hours, overtime_hours, source, approved_at)
select '30550000-0000-0000-0000-00000000000a', '30550000-0000-0000-0000-000000000003', o::uuid, p::uuid, '2026-01-12', 'present', 8, 1, 'phone_check_in', now()
  from (values ('30550000-0000-0000-0000-0000000000e1', '30550000-0000-0000-0000-0000000000d1'),
               ('30550000-0000-0000-0000-0000000000e2', '30550000-0000-0000-0000-0000000000d2')) x(o, p);
set local session_replication_role = origin;

select set_config('request.jwt.claims', '{"sub":"30550000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
select results_eq(
  $$select occurred_on, right(class_id::text, 2), amount from labour_cost_class_lines('30550000-0000-0000-0000-0000000000d1')
     where worker_id = '30550000-0000-0000-0000-000000000001' order by 1$$,
  $$values ('2025-12-31'::date, null::text, null::numeric), ('2026-01-01', 'c1', 100.00), ('2026-01-02', 'c1', 100.00),
           ('2026-01-03', null, null), ('2026-01-04', 'c2', 450.00), ('2026-01-05', 'c1', 200.00)$$,
  'each day takes the newest live class and rate in force; a day before any class, or with no rate, has no amount');
select results_eq(
  $$select class_id, amount from labour_cost_class_lines('30550000-0000-0000-0000-0000000000d1') where worker_id = '30550000-0000-0000-0000-000000000002'$$,
  $$values (null::uuid, null::numeric)$$, 'a worker with no class is listed without an amount');
select set_eq(
  $$select worker_id, occurred_on, class_id from labour_cost_class_lines('30550000-0000-0000-0000-0000000000d1') where class_id is not null$$,
  $$select a.worker_id, a.work_date, c.class_id from labour_cost_attendance_days a
      cross join lateral labour_class_for(a.org_id, a.worker_id, a.work_date) c
      cross join lateral labour_class_rate_for(a.org_id, c.class_id, a.work_date) r
     where a.project_id = '30550000-0000-0000-0000-0000000000d1'$$, 'the classes equal the two rule functions');
select is((select count(*) from labour_cost_class_lines('30550000-0000-0000-0000-0000000000d1')), 9::bigint, 'every approved day is listed once');
select results_eq(
  $$select occurred_on from labour_cost_class_lines('30550000-0000-0000-0000-0000000000d1') where worker_id = '30550000-0000-0000-0000-000000000003' order by 1$$,
  $$values ('2026-01-02'::date), ('2026-01-05')$$, 'a day already in an approved timesheet is not counted twice; empty or unapproved hours do not hide it');
select set_eq(
  $$select record_id from labour_cost_class_lines('30550000-0000-0000-0000-0000000000d1')$$,
  $$select id from labour_cost_attendance_days where project_id = '30550000-0000-0000-0000-0000000000d1'$$, 'the days equal the attendance view');
select results_eq(
  $$select occurred_on, quantity, amount from labour_cost_class_lines('30550000-0000-0000-0000-0000000000d2')$$,
  $$values ('2026-01-12'::date, 9::numeric, 100.00::numeric)$$, 'a day on another site that a timesheet already counts does not turn this day into overtime');
update labour_cost_settings set enabled = false where org_id = '30550000-0000-0000-0000-00000000000a';
select is((select count(*) from labour_cost_class_lines('30550000-0000-0000-0000-0000000000d1')), 0::bigint, 'with labour cost switched off there are no rows');
select * from finish();
rollback;
