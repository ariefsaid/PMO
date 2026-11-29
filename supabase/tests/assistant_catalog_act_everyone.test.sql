-- assistant_catalog_act_everyone.test.sql — AC-ACG-029: each "everyone" act target, called under a user's own
-- session with the payload the catalog builds (same fixtures as actions.entries.test.ts), succeeds for the role the
-- app lets do it and is refused for the others. Fixture namespace 4a010000-…; org is the default test org.
begin;
create extension if not exists pgtap;
select plan(11);

insert into auth.users (id, email) values
  ('4a010000-0000-0000-0000-0000000000a1','acg-eng@example.com'),
  ('4a010000-0000-0000-0000-0000000000a2','acg-eng2@example.com'),
  ('4a010000-0000-0000-0000-0000000000a3','acg-nomember@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('4a010000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-000000000001','ACG Eng','acg-eng@example.com','Engineer','active'),
  ('4a010000-0000-0000-0000-0000000000a2','00000000-0000-0000-0000-000000000001','ACG Eng Two','acg-eng2@example.com','Engineer','active');
insert into companies (id, org_id, name, type) values
  ('4a010000-0000-0000-0000-000000000010','00000000-0000-0000-0000-000000000001','ACG Client','Client');
insert into projects (id, org_id, code, name, status, client_id, contract_value, tax_treatment, tax_amount) values
  ('4a010000-0000-0000-0000-000000000020','00000000-0000-0000-0000-000000000001','ACG-E1','ACG Project','Ongoing Project','4a010000-0000-0000-0000-000000000010',1000000,'exclusive',0);
insert into people (id, org_id, kind, name, profile_id) values
  ('4a010000-0000-0000-0000-000000000f01','00000000-0000-0000-0000-000000000001','own','ACG Own Worker','4a010000-0000-0000-0000-0000000000a1');
insert into leave_types (id, org_id, name) values ('4a010000-0000-0000-0000-0000000001e1','00000000-0000-0000-0000-000000000001','ACG Leave');
update organizations set leave_requests_enabled = true where id = '00000000-0000-0000-0000-000000000001';
create temp table acg_ids (k text primary key, id uuid);
grant all on acg_ids to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"sub":"4a010000-0000-0000-0000-0000000000a1","role":"authenticated"}';

-- create_task: payload { project_id, name, end_date }
select lives_ok($$ insert into tasks (project_id, name, end_date) values ('4a010000-0000-0000-0000-000000000020','Pour slab','2026-12-01') $$,
  'AC-ACG-029 create_task: an Engineer creates a task');

-- save_timesheet_week then submit_timesheet
insert into acg_ids select 'ts', save_timesheet_week(null, '2026-11-23',
  jsonb_build_array(jsonb_build_object('project_id','4a010000-0000-0000-0000-000000000020','entry_date','2026-11-23','hours',8)));
select is((select count(*)::int from timesheet_entries where timesheet_id = (select id from acg_ids where k='ts')), 1,
  'AC-ACG-029 save_timesheet_week: the owner saves a draft week');
select lives_ok($$ select transition_timesheet((select id from acg_ids where k='ts'), 'Submitted') $$,
  'AC-ACG-029 submit_timesheet: the owner submits their own sheet');
select is((select status::text from timesheets where id = (select id from acg_ids where k='ts')), 'Submitted',
  'AC-ACG-029 submit_timesheet: the sheet is Submitted, not approved');

insert into acg_ids select 'ts2', save_timesheet_week(null, '2026-11-30', '[]'::jsonb);

-- leave and absence
select lives_ok($$ select leave_request_submit('4a010000-0000-0000-0000-000000000f01','4a010000-0000-0000-0000-0000000001e1', current_date + 10, current_date + 11, 'rest') $$,
  'AC-ACG-029 submit_leave_request: a worker requests leave for their own person');
select lives_ok($$ select report_absence('sick','flu') $$, 'AC-ACG-029 report_absence: a worker reports their own absence');

-- refused for the others
set local request.jwt.claims = '{"sub":"4a010000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select throws_ok($$ select transition_timesheet((select id from acg_ids where k='ts2'), 'Submitted') $$, '42501', null,
  'AC-ACG-029 submit_timesheet: another worker cannot submit it');
select throws_ok($$ select leave_request_submit('4a010000-0000-0000-0000-000000000f01','4a010000-0000-0000-0000-0000000001e1', current_date + 20, current_date + 21, null) $$, null, null,
  'AC-ACG-029 submit_leave_request: another worker cannot request leave for this person');
set local request.jwt.claims = '{"sub":"4a010000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select throws_ok($$ select report_absence('sick', null) $$, null, null,
  'AC-ACG-029 report_absence: a user with no membership is refused');
select throws_ok($$ insert into tasks (project_id, name) values ('4a010000-0000-0000-0000-000000000020','Intruder') $$, null, null,
  'AC-ACG-029 create_task: a user with no membership is refused');
select throws_ok($$ select save_timesheet_week(null, '2026-11-30', '[]'::jsonb) $$, null, null,
  'AC-ACG-029 save_timesheet_week: a user with no membership is refused');

select * from finish();
rollback;
