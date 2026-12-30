-- 3182_dsr_two_reports_hours.test.sql. Migration under test: 3182_dsr_foreman_reports.sql (REQ-06).
-- Two reports of two foremen for one work order and day show the same people hours and the same equipment usage, and the work order counts
-- each hour once: 12 recorded people hours stay 12, and the one equipment entry stays one entry of 6.5 hours.
begin;
create extension if not exists pgtap;
select plan(9);

insert into organizations (id, name, default_currency, default_timezone) values ('318500000000-0000-0000-0000000000a1', 'DH Org', 'IDR', 'UTC');
insert into auth.users (id, email) values ('318500000000-0000-0000-0000000000b1', 'dh-eng@example.com'), ('318500000000-0000-0000-0000000000b2', 'dh-crew@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('318500000000-0000-0000-0000000000b1', '318500000000-0000-0000-0000000000a1', 'DH Engineer', 'dh-eng@example.com', 'Engineer', 'active'),
  ('318500000000-0000-0000-0000000000b2', '318500000000-0000-0000-0000000000a1', 'DH Crew', 'dh-crew@example.com', 'Engineer', 'active');
insert into projects (id, org_id, name, status) values ('318500000000-0000-0000-0000000000c1', '318500000000-0000-0000-0000000000a1', 'DH Site', 'Ongoing Project');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('318500000000-0000-0000-0000000000e1', '318500000000-0000-0000-0000000000a1', '318500000000-0000-0000-0000000000c1', 'DH WO', 'Issued', 1000, 'exclusive', 0);
insert into crews (id, org_id, code, name, field_controller_id) values ('318500000000-0000-0000-000000001c01', '318500000000-0000-0000-0000000000a1', 'DH-A', 'Crew', '318500000000-0000-0000-0000000000b1');
insert into people (id, org_id, kind, name, profile_id) values
  ('318500000000-0000-0000-000000001f01', '318500000000-0000-0000-0000000000a1', 'vendor', 'DH Vendor One', null), ('318500000000-0000-0000-000000001f02', '318500000000-0000-0000-0000000000a1', 'vendor', 'DH Vendor Two', null),
  ('318500000000-0000-0000-000000001f11', '318500000000-0000-0000-0000000000a1', 'own', 'DH Foreman One', null), ('318500000000-0000-0000-000000001f12', '318500000000-0000-0000-0000000000a1', 'own', 'DH Foreman Two', null);
insert into crew_members (org_id, crew_id, worker_id, valid_from) values
  ('318500000000-0000-0000-0000000000a1', '318500000000-0000-0000-000000001c01', '318500000000-0000-0000-000000001f01', current_date - 30), ('318500000000-0000-0000-0000000000a1', '318500000000-0000-0000-000000001c01', '318500000000-0000-0000-000000001f02', current_date - 30);
insert into work_order_crews (org_id, work_order_id, crew_id, valid_from) values ('318500000000-0000-0000-0000000000a1', '318500000000-0000-0000-0000000000e1', '318500000000-0000-0000-000000001c01', current_date - 30);
-- the crew colleague's timesheet line (4 h) and one equipment usage entry (6.5 h)
insert into timesheets (id, org_id, user_id, week_start_date, status) values
  ('318500000000-0000-0000-000000002a01', '318500000000-0000-0000-0000000000a1', '318500000000-0000-0000-0000000000b2', date_trunc('week', current_date::timestamp)::date, 'Draft');
insert into timesheet_entries (org_id, timesheet_id, project_id, entry_date, hours, work_order_id) values
  ('318500000000-0000-0000-0000000000a1', '318500000000-0000-0000-000000002a01', '318500000000-0000-0000-0000000000c1', current_date, 4, '318500000000-0000-0000-0000000000e1');
insert into equipment_assets (id, org_id, code, name) values ('318500000000-0000-0000-000000003a01', '318500000000-0000-0000-0000000000a1', 'DH-EX1', 'DH Excavator');
insert into equipment_usage_entries (org_id, asset_id, project_id, work_order_id, work_date, quantity, unit, author_id) values
  ('318500000000-0000-0000-0000000000a1', '318500000000-0000-0000-000000003a01', '318500000000-0000-0000-0000000000c1', '318500000000-0000-0000-0000000000e1', current_date, 6.5, 'hours', '318500000000-0000-0000-0000000000b2');

create temp table ids (k text primary key, v uuid);
grant all on ids to authenticated;
set local role authenticated;
set local request.jwt.claims = '{"sub":"31850000-0000-0000-0000-0000000000b1","role":"authenticated"}';
-- attendance 6 h + 2 overtime for vendor one, vendor two absent: 8 recorded hours, 4 + 8 = 12 with the timesheet line
select is(attendance_record('318500000000-0000-0000-0000000000e1', current_date, 'roster_tick',
  '[{"worker_id": "31850000-0000-0000-0000-000000001f01", "status": "present", "hours": 6, "overtime_hours": 2},
    {"worker_id": "31850000-0000-0000-0000-000000001f02", "status": "absent"}]'::jsonb), 2, 'REQ-06 two attendance records are written');
insert into ids select 'a', public.dsr_save_draft(jsonb_build_object('work_order_id', '318500000000-0000-0000-0000000000e1', 'work_date', current_date, 'foreman_person_id', '318500000000-0000-0000-000000001f11'));
insert into ids select 'b', public.dsr_save_draft(jsonb_build_object('work_order_id', '318500000000-0000-0000-0000000000e1', 'work_date', current_date, 'foreman_person_id', '318500000000-0000-0000-000000001f12'));
select isnt((select v from ids where k = 'a'), (select v from ids where k = 'b'), 'REQ-06 two reports exist for the day');
select is((public.dsr_report_hours((select v from ids where k = 'a'))->>'people_hours')::numeric, 12::numeric, 'REQ-06 the first report shows 12 people hours');
select is((public.dsr_report_hours((select v from ids where k = 'b'))->>'people_hours')::numeric, 12::numeric, 'REQ-06 the second report shows 12 people hours');
select is(jsonb_array_length(public.dsr_report_hours((select v from ids where k = 'a'))->'equipment'), 1, 'REQ-06 the first report lists the one equipment entry');
select is(public.dsr_report_hours((select v from ids where k = 'a'))->'equipment', public.dsr_report_hours((select v from ids where k = 'b'))->'equipment',
  'REQ-06 the second report lists the same equipment entry');

-- the work order counts each hour once: the underlying rows are not doubled by the second report
reset role;
select is((select coalesce(sum(hours), 0) from timesheet_entries where work_order_id = '318500000000-0000-0000-0000000000e1' and entry_date = current_date)
        + (select coalesce(sum(hours + coalesce(overtime_hours, 0)), 0) from attendance_days where work_order_id = '318500000000-0000-0000-0000000000e1' and work_date = current_date and status = 'present'),
  12::numeric, 'REQ-06 the work order counts 12 recorded people hours, not 24');
select is((select count(*)::int from equipment_usage_entries where work_order_id = '318500000000-0000-0000-0000000000e1' and work_date = current_date), 1, 'REQ-06 the work order counts one equipment entry');
select is((select sum(quantity) from equipment_usage_entries where work_order_id = '318500000000-0000-0000-0000000000e1' and work_date = current_date), 6.5::numeric, 'REQ-06 and 6.5 equipment hours');

select * from finish();
rollback;
