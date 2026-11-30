-- 2880_hr_officer_attendance_rate.test.sql — the HR Officer job role reads the crew attendance-rate recap (migration 2880). Ids 28800000-… (synthetic).
-- MUTATION: delete the `and not public.actor_holds_job_role('hr_officer')` arm (mut:rr_hr_attendance_rate) and 'hr officer reads' goes red; make it `false` and the refusals still hold but 'hr officer reads' stays red.
begin;
create extension if not exists pgtap;
select plan(8);
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  ('28800000-0000-0000-0000-0000000000a1', 'AR Org A', 'IDR', 'UTC', true), ('28800000-0000-0000-0000-0000000000a2', 'AR Org B', 'IDR', 'UTC', true);
insert into auth.users (id, email, banned_until) values
  ('28800000-0000-0000-0000-0000000000b1', 'ar-hr@example.com', null), ('28800000-0000-0000-0000-0000000000b2', 'ar-eng@example.com', null),
  ('28800000-0000-0000-0000-0000000000b3', 'ar-nokey@example.com', null), ('28800000-0000-0000-0000-0000000000b4', 'ar-foreign@example.com', null),
  ('28800000-0000-0000-0000-0000000000b5', 'ar-banned@example.com', now() + interval '1 day'), ('28800000-0000-0000-0000-0000000000b6', 'ar-store@example.com', null);
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('28800000-0000-0000-0000-0000000000b1', '28800000-0000-0000-0000-0000000000a1', 'AR HR', 'ar-hr@example.com', 'Engineer', 'active', 'hr_officer'),
  ('28800000-0000-0000-0000-0000000000b2', '28800000-0000-0000-0000-0000000000a1', 'AR Engineer', 'ar-eng@example.com', 'Engineer', 'active', 'engineer'),
  ('28800000-0000-0000-0000-0000000000b3', '28800000-0000-0000-0000-0000000000a1', 'AR No key', 'ar-nokey@example.com', 'Engineer', 'active', null),
  ('28800000-0000-0000-0000-0000000000b4', '28800000-0000-0000-0000-0000000000a2', 'AR Foreign HR', 'ar-foreign@example.com', 'Engineer', 'active', 'hr_officer'),
  ('28800000-0000-0000-0000-0000000000b5', '28800000-0000-0000-0000-0000000000a1', 'AR Banned HR', 'ar-banned@example.com', 'Engineer', 'active', 'hr_officer'),
  ('28800000-0000-0000-0000-0000000000b6', '28800000-0000-0000-0000-0000000000a1', 'AR Store', 'ar-store@example.com', 'Engineer', 'active', 'storekeeper');
insert into projects (id, org_id, name, status) values ('28800000-0000-0000-0000-0000000000c1', '28800000-0000-0000-0000-0000000000a1', 'Site', 'Ongoing Project');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values ('28800000-0000-0000-0000-000000000031', '28800000-0000-0000-0000-0000000000a1', '28800000-0000-0000-0000-0000000000c1', 'Order', 'Issued', 0, 'exclusive', 0);
insert into crews (id, org_id, code, name) values ('28800000-0000-0000-0000-000000000041', '28800000-0000-0000-0000-0000000000a1', 'A', 'Crew');
insert into people (id, org_id, kind, name) values ('28800000-0000-0000-0000-000000000051', '28800000-0000-0000-0000-0000000000a1', 'own', 'Worker');
insert into crew_members (org_id, crew_id, worker_id, valid_from) values ('28800000-0000-0000-0000-0000000000a1', '28800000-0000-0000-0000-000000000041', '28800000-0000-0000-0000-000000000051', current_date - 1);
insert into work_order_crews (org_id, work_order_id, crew_id, valid_from) values ('28800000-0000-0000-0000-0000000000a1', '28800000-0000-0000-0000-000000000031', '28800000-0000-0000-0000-000000000041', current_date - 1);
insert into attendance_days (org_id, worker_id, work_order_id, project_id, crew_id, work_date, status, hours, source) values ('28800000-0000-0000-0000-0000000000a1', '28800000-0000-0000-0000-000000000051', '28800000-0000-0000-0000-000000000031', '28800000-0000-0000-0000-0000000000c1', '28800000-0000-0000-0000-000000000041', current_date, 'present', 8, 'roster_tick');
create function pg_temp.rows_for(p_user text) returns text language plpgsql as $$
declare v text; m text;
begin
  perform set_config('request.jwt.claims', '{"sub":"28800000-0000-0000-0000-0000000000' || p_user || '","role":"authenticated"}', true);
  execute 'set local role authenticated';
  select count(*)::text || '/' || coalesce(max(present_days), 0)::text into v from attendance_rate_by_crew(current_date, current_date);
  execute 'reset role'; return v;
exception when others then get stacked diagnostics m = message_text; execute 'reset role'; return sqlstate || ' ' || split_part(m, ':', 1); end $$;

select is(pg_temp.rows_for('b1'), '1/1', 'hr officer reads the crew recap: one crew, one present day');
select is(pg_temp.rows_for('b2'), '42501 not allowed', 'engineer without the key is refused');
select is(pg_temp.rows_for('b3'), '42501 not allowed', 'a person with no job role is refused');
select is(pg_temp.rows_for('b6'), '42501 not allowed', 'a different job role (storekeeper) is refused');
select is(pg_temp.rows_for('b4'), '0/0', 'another organisation''s hr officer gets only their own organisation''s crews (none)');
select is(pg_temp.rows_for('b5'), '42501 not allowed', 'an hr officer whose login is blocked is refused');
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select throws_ok($$select * from attendance_rate_by_crew(current_date, current_date)$$, '42501', 'not allowed', 'no signed-in user is refused');
select is((select count(*)::int from pg_proc where proname = 'attendance_rate_by_crew' and prosecdef), 1, 'the recap is still a single definer function with the old signature');
select * from finish();
rollback;
