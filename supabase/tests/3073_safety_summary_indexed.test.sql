-- 3073: the monthly safety summary gives the same figures, and present attendance has its index.
begin;
create extension if not exists pgtap;
select plan(6);

insert into organizations (id, name, default_currency, built_in_roles_enabled) values ('30730000-0000-0000-0000-00000000000a', '3073 org', 'IDR', true);
insert into auth.users (id, email) values ('30730000-0000-0000-0000-0000000000a1', '3073-admin@example.test'), ('30730000-0000-0000-0000-0000000000a2', '3073-field@example.test');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('30730000-0000-0000-0000-0000000000a1', '30730000-0000-0000-0000-00000000000a', 'A Admin', '3073-admin@example.test', 'Admin', 'active');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('30730000-0000-0000-0000-0000000000a2', '30730000-0000-0000-0000-00000000000a', 'A Field', '3073-field@example.test', 'Engineer', 'active', 'field_user');
insert into projects (id, org_id, name, status, currency) values
  ('30730000-0000-0000-0000-0000000000d1', '30730000-0000-0000-0000-00000000000a', 'One', 'Ongoing Project', 'IDR'),
  ('30730000-0000-0000-0000-0000000000d2', '30730000-0000-0000-0000-00000000000a', 'Two', 'Ongoing Project', 'IDR');

set local session_replication_role = replica;
insert into attendance_days (org_id, worker_id, work_order_id, project_id, crew_id, work_date, status, hours, overtime_hours, source, recorded_at, locked_at)
select '30730000-0000-0000-0000-00000000000a', gen_random_uuid(), gen_random_uuid(), p::uuid, gen_random_uuid(), d::date, 'present', h, o, 'roster_tick', now(), case when l then now() end
  from (values ('30730000-0000-0000-0000-0000000000d1', '2026-06-09', 8, 0, true), ('30730000-0000-0000-0000-0000000000d1', '2026-06-10', 8, 0, true),
               ('30730000-0000-0000-0000-0000000000d1', '2026-06-12', 6, 2, true), ('30730000-0000-0000-0000-0000000000d1', '2026-06-13', 8, 0, false),
               ('30730000-0000-0000-0000-0000000000d2', '2026-06-11', 4, 0, true)) x(p, d, h, o, l);
insert into incident_reports (org_id, incident_date, type, severity, project_id, lost_time)
values ('30730000-0000-0000-0000-00000000000a', '2026-06-10', 'Injury', 'High', '30730000-0000-0000-0000-0000000000d1', true);
set local session_replication_role = origin;

select set_config('request.jwt.claims', '{"sub":"30730000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;

select results_eq($$select (get_safety_summary(null, '2026-06-01')->>'worked_minutes')::int$$, $$values (1680)$$,
  'worked minutes count the locked present rows of the month in every project');
select results_eq($$select (get_safety_summary(null, '2026-06-01')->>'safe_minutes')::int$$, $$values (720)$$,
  'safe minutes count the locked rows after the last lost-time day of each project, and all rows of a project with none');
select results_eq($$select (get_safety_summary('30730000-0000-0000-0000-0000000000d1', '2026-06-01')->>'safe_minutes')::int$$, $$values (480)$$,
  'one project counts only the rows after its own last lost-time day');
select results_eq($$select get_safety_summary(null, '2025-01-01')->'hidden'->>'worked_minutes'$$, $$values ('no locked or approved attendance in this month')$$,
  'a month with nothing locked says why the figure is hidden');
select set_config('request.jwt.claims', '{"sub":"30730000-0000-0000-0000-0000000000a2","role":"authenticated"}', true);
select throws_ok($$select get_safety_summary(null, '2026-06-01')$$, null, null, 'a field account is refused, as before');
reset role;
select ok(exists (select 1 from pg_indexes where tablename = 'attendance_days' and indexname = 'attendance_days_org_present_date_idx'), 'present attendance has an index by organisation and date');
select * from finish();
rollback;
