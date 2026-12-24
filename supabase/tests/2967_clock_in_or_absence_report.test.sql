-- 2965_clock_in_or_absence_report.test.sql — #3238: a person's day holds a phone clock-in or an absence report, never both.
-- The database refuses the second of the two, in either order and for every writer (the RPCs and a direct write alike).
-- The roster keeper's own record is not a clock-in and stays open, so a day that carries a report is still settled on the roster.
-- A day written with both before the rule existed stays correctable.
-- Fixture: a crew serves one work order on a day, so one crew stands on the work order with no area and another on the work
-- order with an area. One field user stands for each order of events.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   drop the absence_reports trigger ............................ 'A2 the database refuses the absence report: the day is clocked in'
--   drop the attendance_days trigger ............................ 'B2 the database refuses the clock-in: the day is reported absent'
--   drop the phone_check_ins trigger ............................ 'D3 a request to a supervisor is refused too'
--                                                             (an inside clock-in is then still refused by the
--                                                             attendance_days trigger, so D2 stays green)
--   let the attendance guard refuse every source ................ 'C1 the roster keeper still records the reported person present'
--   let the attendance guard refuse a re-statement .............. 'H2 the roster keeper can still tick a day that already holds both'
--   let the attendance guard read the row's source, not the phone
--   hours the write gives the day ............................... 'C3 the roster tick does not open the person''s own clock-in'
--                                                             'F4 the database refuses the approval: the person reported absent after asking'
begin;
create extension if not exists pgtap;
select plan(42);

insert into organizations (id, name, default_currency, built_in_roles_enabled, leave_requests_enabled) values
  ('29650000-0000-0000-0000-00000000000a', 'CIO Org', 'IDR', true, false);
insert into auth.users (id, email) values
  ('29650000-0000-0000-0000-0000000000a1', 'cio-controller@example.com'),
  ('29650000-0000-0000-0000-0000000000a2', 'cio-clocked-in@example.com'),
  ('29650000-0000-0000-0000-0000000000a3', 'cio-reported@example.com'),
  ('29650000-0000-0000-0000-0000000000a4', 'cio-reported-area@example.com'),
  ('29650000-0000-0000-0000-0000000000a6', 'cio-both@example.com'),
  ('29650000-0000-0000-0000-0000000000a7', 'cio-requested@example.com'),
  ('29650000-0000-0000-0000-0000000000a8', 'cio-requested-ticked@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('29650000-0000-0000-0000-0000000000a1', '29650000-0000-0000-0000-00000000000a', 'CIO Controller', 'cio-controller@example.com', 'Engineer', 'active', null),
  ('29650000-0000-0000-0000-0000000000a2', '29650000-0000-0000-0000-00000000000a', 'CIO Clocked-in', 'cio-clocked-in@example.com', 'Engineer', 'active', 'field_user'),
  ('29650000-0000-0000-0000-0000000000a3', '29650000-0000-0000-0000-00000000000a', 'CIO Reported', 'cio-reported@example.com', 'Engineer', 'active', 'field_user'),
  ('29650000-0000-0000-0000-0000000000a4', '29650000-0000-0000-0000-00000000000a', 'CIO Reported Area', 'cio-reported-area@example.com', 'Engineer', 'active', 'field_user'),
  ('29650000-0000-0000-0000-0000000000a6', '29650000-0000-0000-0000-00000000000a', 'CIO Both', 'cio-both@example.com', 'Engineer', 'active', 'field_user'),
  ('29650000-0000-0000-0000-0000000000a7', '29650000-0000-0000-0000-00000000000a', 'CIO Requested', 'cio-requested@example.com', 'Engineer', 'active', 'field_user'),
  ('29650000-0000-0000-0000-0000000000a8', '29650000-0000-0000-0000-00000000000a', 'CIO Requested Ticked', 'cio-requested-ticked@example.com', 'Engineer', 'active', 'field_user');
insert into projects (id, org_id, name, status, project_manager_id) values
  ('29650000-0000-0000-0000-0000000000d1', '29650000-0000-0000-0000-00000000000a', 'CIO Site', 'Ongoing Project', '29650000-0000-0000-0000-0000000000a1');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount, area_lat, area_lng, area_radius_m) values
  ('29650000-0000-0000-0000-000000000401', '29650000-0000-0000-0000-00000000000a', '29650000-0000-0000-0000-0000000000d1', 'CIO WO no area', 'Issued', 1000, 'exclusive', 0, null, null, null),
  ('29650000-0000-0000-0000-000000000402', '29650000-0000-0000-0000-00000000000a', '29650000-0000-0000-0000-0000000000d1', 'CIO WO area',    'Issued', 1000, 'exclusive', 0, 0, 0, 100);
insert into crews (id, org_id, code, name, field_controller_id) values
  ('29650000-0000-0000-0000-000000000c01', '29650000-0000-0000-0000-00000000000a', 'CIO-1', 'CIO crew, no area', '29650000-0000-0000-0000-0000000000a1'),
  ('29650000-0000-0000-0000-000000000c02', '29650000-0000-0000-0000-00000000000a', 'CIO-2', 'CIO crew, area',    '29650000-0000-0000-0000-0000000000a1');
insert into people (id, org_id, kind, name, profile_id) values
  ('29650000-0000-0000-0000-000000000f02', '29650000-0000-0000-0000-00000000000a', 'own', 'CIO Clocked-in person', '29650000-0000-0000-0000-0000000000a2'),
  ('29650000-0000-0000-0000-000000000f03', '29650000-0000-0000-0000-00000000000a', 'own', 'CIO Reported person', '29650000-0000-0000-0000-0000000000a3'),
  ('29650000-0000-0000-0000-000000000f04', '29650000-0000-0000-0000-00000000000a', 'own', 'CIO Reported person on the area work order', '29650000-0000-0000-0000-0000000000a4'),
  ('29650000-0000-0000-0000-000000000f06', '29650000-0000-0000-0000-00000000000a', 'own', 'CIO Both person', '29650000-0000-0000-0000-0000000000a6'),
  ('29650000-0000-0000-0000-000000000f07', '29650000-0000-0000-0000-00000000000a', 'own', 'CIO Requested person', '29650000-0000-0000-0000-0000000000a7'),
  ('29650000-0000-0000-0000-000000000f08', '29650000-0000-0000-0000-00000000000a', 'own', 'CIO Requested and ticked person', '29650000-0000-0000-0000-0000000000a8');
create temp table cio_today as
  select public.equipment_org_today('29650000-0000-0000-0000-00000000000a') as d;
grant select on cio_today to authenticated;
insert into crew_members (org_id, crew_id, worker_id, valid_from)
  select '29650000-0000-0000-0000-00000000000a', v.c, v.x, a.d - 30
    from (values ('29650000-0000-0000-0000-000000000c01'::uuid, '29650000-0000-0000-0000-000000000f02'::uuid),
                 ('29650000-0000-0000-0000-000000000c01'::uuid, '29650000-0000-0000-0000-000000000f03'::uuid),
                 ('29650000-0000-0000-0000-000000000c01'::uuid, '29650000-0000-0000-0000-000000000f06'::uuid),
                 ('29650000-0000-0000-0000-000000000c02'::uuid, '29650000-0000-0000-0000-000000000f04'::uuid),
                 ('29650000-0000-0000-0000-000000000c02'::uuid, '29650000-0000-0000-0000-000000000f07'::uuid),
                 ('29650000-0000-0000-0000-000000000c02'::uuid, '29650000-0000-0000-0000-000000000f08'::uuid)) v(c, x), cio_today a;
insert into work_order_crews (org_id, work_order_id, crew_id, valid_from)
  select '29650000-0000-0000-0000-00000000000a', v.w, v.c, a.d - 5
    from (values ('29650000-0000-0000-0000-000000000401'::uuid, '29650000-0000-0000-0000-000000000c01'::uuid),
                 ('29650000-0000-0000-0000-000000000402'::uuid, '29650000-0000-0000-0000-000000000c02'::uuid)) v(w, c), cio_today a;

create or replace function pg_temp.act_as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp.act_as(uuid) to authenticated;
-- #3237: a clock-in that records at once carries a photo; this uploads one under the caller's own folder.
create or replace function pg_temp.shot() returns text language plpgsql as $$
declare v text := public.auth_org_id()::text || '/' || auth.uid()::text || '/' || gen_random_uuid()::text || '.jpg';
begin insert into storage.objects (bucket_id, name) values ('checkin-photos', v); return v; end $$;
grant execute on function pg_temp.shot() to authenticated;

-- A. Clock in first, then report (a Field user, on the work order with no area).
set local role authenticated;
select pg_temp.act_as('29650000-0000-0000-0000-0000000000a2');
select is(public.phone_check_in('29650000-0000-0000-0000-000000000401', '29650000-0000-0000-0000-000000000c01', null, null, null, p_photo_path => pg_temp.shot())->>'status', 'recorded',
  'A1 the Field user clocks in on the work order with no area');
select throws_ok($$ select public.report_absence('sick', null) $$, '23514', null,
  'A2 the database refuses the absence report: the day is clocked in');
select throws_ilike($$ select public.report_absence('sick', null) $$, 'ABS_CLOCKED_IN%',
  'A2 the refusal carries the code the phone home reads (ABS_CLOCKED_IN)');
reset role;
select is((select count(*)::int from public.absence_reports where person_id = '29650000-0000-0000-0000-000000000f02'), 0,
  'A3 the refused report wrote nothing');

-- B. Report first, then clock in (another Field user, on the work order with no area).
set local role authenticated;
select pg_temp.act_as('29650000-0000-0000-0000-0000000000a3');
select lives_ok($$ select public.report_absence('other', 'the bus did not come') $$,
  'B1 the Field user reports not coming in');
select throws_ok($$ select public.phone_check_in('29650000-0000-0000-0000-000000000401', '29650000-0000-0000-0000-000000000c01', null, null, null) $$,
  '23514', null, 'B2 the database refuses the clock-in: the day is reported absent');
select throws_ilike($$ select public.phone_check_in('29650000-0000-0000-0000-000000000401', '29650000-0000-0000-0000-000000000c01', null, null, null) $$,
  'PCI_REPORTED_ABSENT%', 'B2 the refusal is in the person''s own words (PCI_REPORTED_ABSENT)');
reset role;
select is((select count(*)::int from public.attendance_days where worker_id = '29650000-0000-0000-0000-000000000f03'), 0,
  'B3 the refused taps recorded no attendance');

-- C. The roster keeper's path stays open: a tick is not the person's own clock-in. The tick does not open that clock-in.
set local role authenticated;
select pg_temp.act_as('29650000-0000-0000-0000-0000000000a1');
select lives_ok($$ select public.attendance_record('29650000-0000-0000-0000-000000000401', (select d from cio_today), 'roster_tick',
                     jsonb_build_array(jsonb_build_object('worker_id', '29650000-0000-0000-0000-000000000f03'::uuid, 'status', 'present', 'hours', 8))) $$,
  'C1 the roster keeper still records the reported person present: a tick is not a clock-in');
reset role;
select is((select reason from public.absence_reports where person_id = '29650000-0000-0000-0000-000000000f03'), 'other',
  'C2 the report stays as what the person told');
set local role authenticated;
select pg_temp.act_as('29650000-0000-0000-0000-0000000000a3');
select throws_ilike($$ select public.phone_check_in('29650000-0000-0000-0000-000000000401', '29650000-0000-0000-0000-000000000c01', null, null, null) $$,
  'PCI_REPORTED_ABSENT%', 'C3 the roster tick does not open the person''s own clock-in');
reset role;
select is((select source from public.attendance_days where worker_id = '29650000-0000-0000-0000-000000000f03'), 'roster_tick',
  'C4 the refused clock-in left the roster keeper''s record as it was');
select is((select phone_hours from public.attendance_days where worker_id = '29650000-0000-0000-0000-000000000f03'), null,
  'C5 the refused clock-in left the day without phone hours');

-- D. Report first on the work order with an area: a clock-in inside the area and a request from outside are both refused.
set local role authenticated;
select pg_temp.act_as('29650000-0000-0000-0000-0000000000a4');
select lives_ok($$ select public.report_absence('sick', null) $$,
  'D1 the Field user reports not coming in');
select throws_ilike($$ select public.phone_check_in('29650000-0000-0000-0000-000000000402', '29650000-0000-0000-0000-000000000c02', 0, 0, 10) $$,
  'PCI_REPORTED_ABSENT%', 'D2 a clock-in inside the area is refused the same way');
select throws_ilike($$ select public.phone_check_in('29650000-0000-0000-0000-000000000402', '29650000-0000-0000-0000-000000000c02', 0.002, 0, 10) $$,
  'PCI_REPORTED_ABSENT%', 'D3 a request to a supervisor is refused too: it could never be approved');
reset role;
select is((select count(*)::int from public.phone_check_ins where worker_id = '29650000-0000-0000-0000-000000000f04'), 0,
  'D4 the refused taps wrote no check-in row');
select is((select count(*)::int from public.attendance_days where worker_id = '29650000-0000-0000-0000-000000000f04'), 0,
  'D5 the refused taps recorded no attendance');

-- E. A request made before the report: the report is taken, the approval is not.
set local role authenticated;
select pg_temp.act_as('29650000-0000-0000-0000-0000000000a7');
select is(public.phone_check_in('29650000-0000-0000-0000-000000000402', '29650000-0000-0000-0000-000000000c02', 0.002, 0, 10)->>'status', 'pending',
  'E1 the Field user asks a supervisor from outside the area');
select lives_ok($$ select public.report_absence('sick', null) $$,
  'E2 a waiting request is not a clock-in, so the report is taken');
reset role;
create temp table cio_request as select id from public.phone_check_ins where worker_id = '29650000-0000-0000-0000-000000000f07';
grant select on cio_request to authenticated;
set local role authenticated;
select pg_temp.act_as('29650000-0000-0000-0000-0000000000a1');
select throws_ok($$ select public.phone_check_in_decide((select id from cio_request), true) $$, '23514', null,
  'E3 the database refuses the approval: the person reported absent after asking');
select throws_ilike($$ select public.phone_check_in_decide((select id from cio_request), true) $$, 'ATT_REPORTED_ABSENT%',
  'E3 the refusal tells the controller why (ATT_REPORTED_ABSENT)');
select is(public.phone_check_in_decide((select id from cio_request), false, 'you reported absent today')->>'status', 'rejected',
  'E4 the controller can still reject the request, which records nothing');
reset role;
select is((select count(*)::int from public.attendance_days where worker_id = '29650000-0000-0000-0000-000000000f07'), 0,
  'E5 the refused approval recorded no attendance');
select is((select status from public.phone_check_ins where worker_id = '29650000-0000-0000-0000-000000000f07'), 'rejected',
  'E6 the request ends rejected, as the controller decided');

-- F. A request, then the roster keeper's tick, then the report. The approval writes the phone hours onto the ticked day. That row
--    keeps the tick's source, so the guard must look at the phone hours the write gives the day, not at the row's source.
set local role authenticated;
select pg_temp.act_as('29650000-0000-0000-0000-0000000000a8');
select is(public.phone_check_in('29650000-0000-0000-0000-000000000402', '29650000-0000-0000-0000-000000000c02', 0.002, 0, 10)->>'status', 'pending',
  'F1 the Field user asks a supervisor from outside the area');
reset role;
set local role authenticated;
select pg_temp.act_as('29650000-0000-0000-0000-0000000000a1');
select lives_ok($$ select public.attendance_record('29650000-0000-0000-0000-000000000402', (select d from cio_today), 'roster_tick',
                     jsonb_build_array(jsonb_build_object('worker_id', '29650000-0000-0000-0000-000000000f08'::uuid, 'status', 'present', 'hours', 8))) $$,
  'F2 the roster keeper ticks the person present while the request waits');
reset role;
set local role authenticated;
select pg_temp.act_as('29650000-0000-0000-0000-0000000000a8');
select lives_ok($$ select public.report_absence('sick', null) $$,
  'F3 the report is taken: a tick and a waiting request are not a clock-in');
reset role;
create temp table cio_request_ticked as select id from public.phone_check_ins where worker_id = '29650000-0000-0000-0000-000000000f08';
grant select on cio_request_ticked to authenticated;
set local role authenticated;
select pg_temp.act_as('29650000-0000-0000-0000-0000000000a1');
select throws_ilike($$ select public.phone_check_in_decide((select id from cio_request_ticked), true) $$, 'ATT_REPORTED_ABSENT%',
  'F4 the database refuses the approval: the person reported absent after asking');
reset role;
select is((select phone_hours from public.attendance_days where worker_id = '29650000-0000-0000-0000-000000000f08'), null,
  'F5 the refused approval left the tick as it was, without phone hours');

-- G. The rule holds for every writer: a direct write is refused the same as the RPCs.
select throws_ilike($$ insert into public.absence_reports (org_id, person_id, work_date, reason, reported_by)
                        values ('29650000-0000-0000-0000-00000000000a', '29650000-0000-0000-0000-000000000f02',
                                (select d from cio_today), 'sick', '29650000-0000-0000-0000-0000000000a2') $$, 'ABS_CLOCKED_IN%',
  'G1 a direct write of a report for a clocked-in day is refused too');
select throws_ilike($$ insert into public.attendance_days (org_id, worker_id, work_order_id, work_date, status, hours, source, phone_hours)
                        values ('29650000-0000-0000-0000-00000000000a', '29650000-0000-0000-0000-000000000f03',
                                '29650000-0000-0000-0000-000000000401', (select d from cio_today), 'present', 8, 'phone_check_in', 8) $$,
  'ATT_REPORTED_ABSENT%', 'G2 a direct phone record for a reported day is refused the same way');

-- H. The rule is for one day and one person.
select lives_ok($$ insert into public.absence_reports (org_id, person_id, work_date, reason, reported_by)
                   values ('29650000-0000-0000-0000-00000000000a', '29650000-0000-0000-0000-000000000f02',
                           (select d from cio_today) - 1, 'sick', '29650000-0000-0000-0000-0000000000a2') $$,
  'H1 a report for another day is not touched by today''s clock-in');
select lives_ok($$ insert into public.absence_reports (org_id, person_id, work_date, reason, reported_by)
                   values ('29650000-0000-0000-0000-00000000000a', '29650000-0000-0000-0000-000000000f06',
                           (select d from cio_today), 'other', '29650000-0000-0000-0000-0000000000a6') $$,
  'H2 a report for another person is not touched by this person''s clock-in');

-- I. A day written with both before the rule existed stays correctable.
-- Triggers are off for this one fixture only, so the row pair the rule forbids can stand for the assertions below.
set local session_replication_role = replica;
insert into public.attendance_days (org_id, worker_id, work_order_id, project_id, crew_id, work_date, status, hours, source, phone_hours, recorded_by)
  values ('29650000-0000-0000-0000-00000000000a', '29650000-0000-0000-0000-000000000f06', '29650000-0000-0000-0000-000000000401',
          '29650000-0000-0000-0000-0000000000d1', '29650000-0000-0000-0000-000000000c01', (select d from cio_today), 'present', 8,
          'phone_check_in', 8, '29650000-0000-0000-0000-0000000000a6');
set local session_replication_role = origin;
set local role authenticated;
select pg_temp.act_as('29650000-0000-0000-0000-0000000000a6');
select throws_ilike($$ select public.report_absence('sick', null) $$, 'ABS_CLOCKED_IN%',
  'I1 while the day still says clocked in, the report on it is not written again');
select pg_temp.act_as('29650000-0000-0000-0000-0000000000a1');
select lives_ok($$ select public.attendance_record('29650000-0000-0000-0000-000000000401', (select d from cio_today), 'roster_tick',
                     jsonb_build_array(jsonb_build_object('worker_id', '29650000-0000-0000-0000-000000000f06'::uuid, 'status', 'present', 'hours', 7))) $$,
  'I2 the roster keeper can still tick a day that already holds both');
reset role;
select lives_ok($$ update public.attendance_days set hours = 6 where worker_id = '29650000-0000-0000-0000-000000000f02' $$,
  'I3 a correction of a phone record is not a new clock-in');
set local role authenticated;
select pg_temp.act_as('29650000-0000-0000-0000-0000000000a1');
select lives_ok($$ select public.attendance_record('29650000-0000-0000-0000-000000000401', (select d from cio_today), 'manual_correction',
                     jsonb_build_array(jsonb_build_object('worker_id', '29650000-0000-0000-0000-000000000f06'::uuid, 'status', 'absent'))) $$,
  'I4 the office can still correct the day to absent');
select pg_temp.act_as('29650000-0000-0000-0000-0000000000a6');
select lives_ok($$ select public.report_absence('other', null) $$,
  'I5 once the day no longer says present, the report can be stated again: the rule follows the day''s state');
select throws_ilike($$ select public.phone_check_in('29650000-0000-0000-0000-000000000401', '29650000-0000-0000-0000-000000000c01', null, null, null) $$,
  'PCI_REPORTED_ABSENT%', 'I6 a new clock-in is refused after a correction and a new report');
reset role;
select is((select reason from public.absence_reports where person_id = '29650000-0000-0000-0000-000000000f06'), 'other',
  'I7 the re-stated report stands');

select is((select count(*)::int from public.absence_reports where org_id = '29650000-0000-0000-0000-00000000000a'), 6,
  'J the organisation holds the reports that were taken: five for today and one for yesterday');

select * from finish();
rollback;
