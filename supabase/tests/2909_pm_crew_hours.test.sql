-- 2950_pm_crew_hours.test.sql — a Project Manager's crew hours include the class-priced lines (no-login attendance, head count)
-- without the class, the record or any money on the hours (#2822). Migration under test: 2909.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   2909: delete the hours-only arm of work_order_cost_amounts ......................... 'PMCH-001 ...'
--   2909: put `sum(l.amount)::text` in the hours-only arm's amount (mut:hours_only_no_money)  'PMCH-002 ...'
--   2909: put `l.discipline_id` in the hours-only arm's select and group by .......... 'PMCH-002 ...' (discipline)
--   2909: replace `where v_pm and v_hours and l.amount is not null` with `where l.amount is not null` 'PMCH-004 ...'
--   2909: `v_hours := ...` -> `v_hours := true` (mut:hours_only_named) .................. 'PMCH-008 ...', 'PMCH-009 ...'
--   2909: drop `p.deputy_manager_id` from the named check ................................. 'PMCH-007 ...'
begin;
create extension if not exists pgtap;
select plan(15);

insert into organizations (id, name, default_currency) values
  ('28750000-0000-0000-0000-00000000000a', 'Crew Hours Org', 'IDR'),
  ('28750000-0000-0000-0000-00000000000b', 'Other Org', 'IDR');
insert into auth.users (id, email) values
  ('28750000-0000-0000-0000-0000000000a1', 'pmch-fin@example.com'), ('28750000-0000-0000-0000-0000000000a2', 'pmch-pm@example.com'),
  ('28750000-0000-0000-0000-0000000000a3', 'pmch-exec@example.com'), ('28750000-0000-0000-0000-0000000000a4', 'pmch-admin@example.com'),
  ('28750000-0000-0000-0000-0000000000a5', 'pmch-sup@example.com'), ('28750000-0000-0000-0000-0000000000b2', 'pmch-pm-b@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('28750000-0000-0000-0000-0000000000a1', '28750000-0000-0000-0000-00000000000a', 'Fin', 'pmch-fin@example.com', 'Finance', 'active'),
  ('28750000-0000-0000-0000-0000000000a2', '28750000-0000-0000-0000-00000000000a', 'PM', 'pmch-pm@example.com', 'Project Manager', 'active'),
  ('28750000-0000-0000-0000-0000000000a3', '28750000-0000-0000-0000-00000000000a', 'Exec', 'pmch-exec@example.com', 'Executive', 'active'),
  ('28750000-0000-0000-0000-0000000000a4', '28750000-0000-0000-0000-00000000000a', 'Admin', 'pmch-admin@example.com', 'Admin', 'active'),
  ('28750000-0000-0000-0000-0000000000a5', '28750000-0000-0000-0000-00000000000a', 'Eng', 'pmch-sup@example.com', 'Engineer', 'active'),
  ('28750000-0000-0000-0000-0000000000b2', '28750000-0000-0000-0000-00000000000b', 'PM B', 'pmch-pm-b@example.com', 'Project Manager', 'active');
insert into projects (id, org_id, name, status, currency, project_manager_id) values
  ('28750000-0000-0000-0000-0000000000d1', '28750000-0000-0000-0000-00000000000a', 'PMCH Site', 'Ongoing Project', 'IDR', '28750000-0000-0000-0000-0000000000a2');
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency) values
  ('28750000-0000-0000-0000-000000000401', '28750000-0000-0000-0000-00000000000a', '28750000-0000-0000-0000-0000000000d1', 'WO-1', 'One', 'Issued', 10000, 'exclusive', 0, 'IDR'),
  ('28750000-0000-0000-0000-000000000402', '28750000-0000-0000-0000-00000000000a', '28750000-0000-0000-0000-0000000000d1', 'WO-2', 'Two', 'Issued', 10000, 'exclusive', 0, 'IDR');
insert into cost_disciplines (id, org_id, code, name) values
  ('28750000-0000-0000-0000-000000000501', '28750000-0000-0000-0000-00000000000a', 'CIV', 'Civil');
insert into crews (id, org_id, code, name, discipline_id) values
  ('28750000-0000-0000-0000-000000000c01', '28750000-0000-0000-0000-00000000000a', 'PMCH-A', 'Crew A', '28750000-0000-0000-0000-000000000501');
insert into work_order_crews (org_id, work_order_id, crew_id, valid_from) values
  ('28750000-0000-0000-0000-00000000000a', '28750000-0000-0000-0000-000000000401', '28750000-0000-0000-0000-000000000c01', current_date - 40);
insert into people (id, org_id, kind, code, name, profile_id) values
  ('28750000-0000-0000-0000-000000000f01', '28750000-0000-0000-0000-00000000000a', 'own', 'PMCH-N', 'Worker N', null),
  ('28750000-0000-0000-0000-000000000f02', '28750000-0000-0000-0000-00000000000a', 'own', 'PMCH-M', 'Worker M', null);
insert into labour_cost_classes (id, org_id, code, name) values
  ('28750000-0000-0000-0000-000000000e11', '28750000-0000-0000-0000-00000000000a', 'pmch_hourly', 'Hourly'),
  ('28750000-0000-0000-0000-000000000e12', '28750000-0000-0000-0000-00000000000a', 'pmch_daily', 'Daily');
create temp table d as select public.equipment_org_today('28750000-0000-0000-0000-00000000000a') as t;
create temp table hl (k text primary key, id uuid);
grant select on d to authenticated;
grant all on hl to authenticated;
insert into labour_cost_rates (org_id, subject_kind, class_id, basis, amount, overtime_multiplier, day_hours, month_hours, effective_from) values
  ('28750000-0000-0000-0000-00000000000a', 'class', '28750000-0000-0000-0000-000000000e11', 'hourly', 40000, 1.5, 8, 173, '2020-01-01'),
  ('28750000-0000-0000-0000-00000000000a', 'class', '28750000-0000-0000-0000-000000000e12', 'daily', 800000, 1, 8, 173, '2020-01-01');
-- N is in the hourly class; M has no class (an hours-only, no-rate day).
insert into labour_class_assignments (org_id, worker_id, class_id, effective_from) values
  ('28750000-0000-0000-0000-00000000000a', '28750000-0000-0000-0000-000000000f01', '28750000-0000-0000-0000-000000000e11', '2020-01-01');
set local session_replication_role = replica;
insert into attendance_days (id, org_id, worker_id, work_order_id, project_id, crew_id, work_date, status, hours, source, submitted_at, approved_at, locked_at) values
  -- N: 8 h on WO-1 (day -1), 6 h on WO-1 (day -2), 4 h on WO-2 (day -2); M: 5 h on WO-1 (day -1, no rate)
  ('28750000-0000-0000-0000-000000000a11', '28750000-0000-0000-0000-00000000000a', '28750000-0000-0000-0000-000000000f01', '28750000-0000-0000-0000-000000000401', '28750000-0000-0000-0000-0000000000d1', '28750000-0000-0000-0000-000000000c01', (select t from d) - 1, 'present', 8, 'roster_tick', now(), now(), now()),
  ('28750000-0000-0000-0000-000000000a12', '28750000-0000-0000-0000-00000000000a', '28750000-0000-0000-0000-000000000f01', '28750000-0000-0000-0000-000000000401', '28750000-0000-0000-0000-0000000000d1', '28750000-0000-0000-0000-000000000c01', (select t from d) - 2, 'present', 6, 'roster_tick', now(), now(), now()),
  ('28750000-0000-0000-0000-000000000a13', '28750000-0000-0000-0000-00000000000a', '28750000-0000-0000-0000-000000000f01', '28750000-0000-0000-0000-000000000402', '28750000-0000-0000-0000-0000000000d1', '28750000-0000-0000-0000-000000000c01', (select t from d) - 2, 'present', 4, 'roster_tick', now(), now(), now()),
  ('28750000-0000-0000-0000-000000000a14', '28750000-0000-0000-0000-00000000000a', '28750000-0000-0000-0000-000000000f02', '28750000-0000-0000-0000-000000000401', '28750000-0000-0000-0000-0000000000d1', '28750000-0000-0000-0000-000000000c01', (select t from d) - 1, 'present', 5, 'roster_tick', now(), now(), now());
set local session_replication_role = origin;

create or replace function pg_temp.act_as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp.act_as(uuid) to authenticated;
set local role authenticated;
select pg_temp.act_as('28750000-0000-0000-0000-0000000000a1');
select public.save_labour_cost_settings(true);
-- Head count: 2 heads of the daily class on WO-1 (16 person-hours), approved by the Executive.
select pg_temp.act_as('28750000-0000-0000-0000-0000000000a4');
insert into hl values ('L1', public.record_headcount_day('28750000-0000-0000-0000-000000000401', '28750000-0000-0000-0000-000000000c01', (select t from d) - 3, '28750000-0000-0000-0000-000000000e12', 2));
select pg_temp.act_as('28750000-0000-0000-0000-0000000000a3');
select public.approve_headcount_day((select id from hl where k = 'L1'));

create temp table rows_by_role (who text, source text, record_id uuid, work_order_id uuid, discipline_id uuid, occurred_on date,
  currency text, amount text, reason text, quantity numeric, quantity_unit text, person_id uuid, labour_class_id uuid);
grant all on rows_by_role to authenticated;
select pg_temp.act_as('28750000-0000-0000-0000-0000000000a1');
insert into rows_by_role select 'Finance', source, record_id, work_order_id, discipline_id, occurred_on, currency, amount, reason, quantity, quantity_unit, person_id, labour_class_id
  from public.work_order_cost_amounts('28750000-0000-0000-0000-0000000000d1');
select pg_temp.act_as('28750000-0000-0000-0000-0000000000a4');
insert into rows_by_role select 'Admin', source, record_id, work_order_id, discipline_id, occurred_on, currency, amount, reason, quantity, quantity_unit, person_id, labour_class_id
  from public.work_order_cost_amounts('28750000-0000-0000-0000-0000000000d1');
select pg_temp.act_as('28750000-0000-0000-0000-0000000000a3');
insert into rows_by_role select 'Executive', source, record_id, work_order_id, discipline_id, occurred_on, currency, amount, reason, quantity, quantity_unit, person_id, labour_class_id
  from public.work_order_cost_amounts('28750000-0000-0000-0000-0000000000d1');
select pg_temp.act_as('28750000-0000-0000-0000-0000000000a2');
insert into rows_by_role select 'PM', source, record_id, work_order_id, discipline_id, occurred_on, currency, amount, reason, quantity, quantity_unit, person_id, labour_class_id
  from public.work_order_cost_amounts('28750000-0000-0000-0000-0000000000d1');

create temp table crew_hours as
  select who, work_order_id, sum(quantity) as hrs from rows_by_role
   where source in ('attendance_day', 'headcount_day') and quantity_unit = 'hours'
   group by who, work_order_id;
grant select on crew_hours to authenticated;

select is((select string_agg(work_order_id::text || '=' || hrs::text, ',' order by work_order_id) from crew_hours where who = 'PM'),
          (select string_agg(work_order_id::text || '=' || hrs::text, ',' order by work_order_id) from crew_hours where who = 'Finance'),
  'PMCH-001 a Project Manager''s crew hours per work order equal what Finance reads, no-login attendance and head count included');
select is((select string_agg(work_order_id::text || '=' || hrs::text, ',' order by work_order_id) from crew_hours where who = 'Finance'),
          '28750000-0000-0000-0000-000000000401=35.00,28750000-0000-0000-0000-000000000402=4.00',
  'PMCH-001 the hand sum: WO-1 8 + 6 + 5 attendance + 16 head-count person-hours, WO-2 4');
select is((select count(*)::int from rows_by_role where who = 'PM' and reason = 'hours-only'
              and (amount is not null or currency is not null or labour_class_id is not null or discipline_id is not null
                   or record_id is not null or occurred_on is not null or person_id is not null)), 0,
  'PMCH-002 a Project Manager''s crew-hours rows carry no money, class, discipline, record, date or person');
select is((select count(*)::int from rows_by_role where who = 'PM' and reason = 'hours-only'), 3,
  'PMCH-002 one hours row per source and work order (WO-1 attendance, WO-1 head count, WO-2 attendance)');
select is((select count(*)::int from rows_by_role where who = 'PM' and reason = 'counted'
              and source in ('attendance_day', 'headcount_day') and (quantity is not null or labour_class_id is not null)), 0,
  'PMCH-003 the Project Manager''s class-priced money still carries no class and no quantity (1933)');
select is((select sum(amount::numeric)::text from rows_by_role where who = 'PM' and reason = 'counted'),
          (select sum(amount::numeric)::text from rows_by_role where who = 'Finance' and reason = 'counted'),
  'PMCH-003 the Project Manager''s counted money equals Finance''s');
select is((select count(*)::int from rows_by_role where who in ('Finance', 'Admin', 'Executive') and reason = 'hours-only'), 0,
  'PMCH-004 Finance, Admin and Executive read per-row hours and get no hours-only rows');
select is((select string_agg(work_order_id::text || '=' || hrs::text, ',' order by work_order_id) from crew_hours where who = 'Admin'),
          (select string_agg(work_order_id::text || '=' || hrs::text, ',' order by work_order_id) from crew_hours where who = 'Finance'),
  'PMCH-004 Admin''s crew hours are unchanged');
select is((select string_agg(work_order_id::text || '=' || hrs::text, ',' order by work_order_id) from crew_hours where who = 'Executive'),
          (select string_agg(work_order_id::text || '=' || hrs::text, ',' order by work_order_id) from crew_hours where who = 'Finance'),
  'PMCH-004 Executive''s crew hours are unchanged');

select pg_temp.act_as('28750000-0000-0000-0000-0000000000a5');
select throws_ok($$select * from public.work_order_cost_amounts('28750000-0000-0000-0000-0000000000d1')$$, '42501', null,
  'PMCH-005 a role outside the cost readers is refused');
select pg_temp.act_as('28750000-0000-0000-0000-0000000000b2');
select throws_ok($$select * from public.work_order_cost_amounts('28750000-0000-0000-0000-0000000000d1')$$, 'P0002', null,
  'PMCH-005 a Project Manager of another organisation reads nothing of this project');
select pg_temp.act_as('28750000-0000-0000-0000-0000000000a2');
select is((select count(*)::int from public.work_order_idle_cost('28750000-0000-0000-0000-0000000000d1') where hourly_cost is not null), 0,
  'PMCH-006 the idle cost still shows a Project Manager no hourly cost');

-- OD-SCOPE-3 amendment: the hours-only rows go to the project's own manager and its deputy only; another masked reader at
-- Project Manager level and the engineer key get nothing new (money per work order beside hours would give a class rate).
reset role;
update organizations set built_in_roles_enabled = true where id = '28750000-0000-0000-0000-00000000000a';
insert into auth.users (id, email) values
  ('28750000-0000-0000-0000-0000000000a6', 'pmch-dpm@example.com'), ('28750000-0000-0000-0000-0000000000a7', 'pmch-cm@example.com'),
  ('28750000-0000-0000-0000-0000000000a8', 'pmch-eng@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('28750000-0000-0000-0000-0000000000a6', '28750000-0000-0000-0000-00000000000a', 'Deputy', 'pmch-dpm@example.com', 'Project Manager', 'active', 'deputy_project_manager'),
  ('28750000-0000-0000-0000-0000000000a7', '28750000-0000-0000-0000-00000000000a', 'Construction', 'pmch-cm@example.com', 'Project Manager', 'active', 'construction_manager'),
  ('28750000-0000-0000-0000-0000000000a8', '28750000-0000-0000-0000-00000000000a', 'Engineer key', 'pmch-eng@example.com', 'Engineer', 'active', 'engineer');
update projects set deputy_manager_id = '28750000-0000-0000-0000-0000000000a6' where id = '28750000-0000-0000-0000-0000000000d1';
update work_orders set responsible_person_id = '28750000-0000-0000-0000-0000000000a8' where id = '28750000-0000-0000-0000-000000000401';
set local role authenticated;
select pg_temp.act_as('28750000-0000-0000-0000-0000000000a6');
select is((select count(*)::int from public.work_order_cost_amounts('28750000-0000-0000-0000-0000000000d1') where reason = 'hours-only'), 3,
  'PMCH-007 the project''s deputy manager reads the crew-hours rows too');
select pg_temp.act_as('28750000-0000-0000-0000-0000000000a7');
select is((select array[count(*) filter (where reason = 'hours-only'), sign(count(*) filter (where reason = 'counted'))]::int[]
             from public.work_order_cost_amounts('28750000-0000-0000-0000-0000000000d1')), array[0, 1],
  'PMCH-008 a manager-level reader not named on the project gets no crew-hours rows (it still reads the money)');
select pg_temp.act_as('28750000-0000-0000-0000-0000000000a8');
select is((select array[count(*) filter (where reason = 'hours-only'), sign(count(*) filter (where reason = 'counted'))]::int[]
             from public.work_order_cost_amounts('28750000-0000-0000-0000-0000000000d1')), array[0, 1],
  'PMCH-009 the engineer read gets no crew-hours rows beside its money per work order (it still reads the money)');

select * from finish();
rollback;
