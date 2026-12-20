-- A bulk client makes one transition per week; an own week must not prevent another week.
begin;
create extension if not exists pgtap;
select plan(4);
insert into organizations (id, name) values ('63000000-0000-0000-0000-000000000001', 'Bulk timesheet separation');
insert into auth.users (id, email) values
  ('63000000-0000-0000-0000-0000000000a1', 'bulk-admin@example.test'),
  ('63000000-0000-0000-0000-0000000000a2', 'bulk-engineer@example.test');
insert into profiles (id, org_id, full_name, email, role) values
  ('63000000-0000-0000-0000-0000000000a1', '63000000-0000-0000-0000-000000000001', 'Bulk Admin', 'bulk-admin@example.test', 'Admin'),
  ('63000000-0000-0000-0000-0000000000a2', '63000000-0000-0000-0000-000000000001', 'Bulk Engineer', 'bulk-engineer@example.test', 'Engineer');
insert into timesheets (id, org_id, user_id, week_start_date, status) values
  ('63000000-0000-0000-0000-000000000011', '63000000-0000-0000-0000-000000000001', '63000000-0000-0000-0000-0000000000a1', '2026-06-01', 'Submitted'),
  ('63000000-0000-0000-0000-000000000012', '63000000-0000-0000-0000-000000000001', '63000000-0000-0000-0000-0000000000a2', '2026-06-01', 'Submitted');
set local role authenticated;
set local request.jwt.claims = '{"sub":"63000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select throws_ok($$ select transition_timesheet('63000000-0000-0000-0000-000000000011', 'Approved') $$, '42501', null, 'The approver cannot approve their own selected week');
select lives_ok($$ select transition_timesheet('63000000-0000-0000-0000-000000000012', 'Approved') $$, 'A separate eligible week can still be approved');
reset role;
select is((select status::text from timesheets where id = '63000000-0000-0000-0000-000000000011'), 'Submitted', 'The own week remains submitted');
select is((select status::text from timesheets where id = '63000000-0000-0000-0000-000000000012'), 'Approved', 'The other week is approved');
select * from finish();
rollback;
