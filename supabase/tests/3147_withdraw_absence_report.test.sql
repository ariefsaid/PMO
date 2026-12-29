-- 3147_withdraw_absence_report.test.sql — #3238: a person takes back their own absence report for today, and can then clock in.
-- Fixture: organisation A lies far east of UTC and organisation B far west. Their local days always differ, so at least one of them
-- is on another day than UTC at any moment: a function that took the UTC day would miss a report in one of the two.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   drop w.profile_id = v_uid ................................... 'C1 a person with no report withdraws nothing'
--   drop w.org_id = v_org and a.org_id = v_org .................. 'E1 a person linked to a record in another organisation withdraws nothing'
--   drop a.work_date = v_today .................................. 'B1 the person withdraws' (more than one report matches)
--   take current_date instead of the organisation's day ......... 'B1 the person withdraws' or 'F1 the withdrawal follows the local day'
--   drop the notification loop .................................. 'B5 the people who were told are told that it is withdrawn'
begin;
create extension if not exists pgtap;
select plan(21);

insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled, leave_requests_enabled, leave_approver_role) values
  ('31470000-0000-0000-0000-00000000000a', 'WAR Org', 'IDR', 'Pacific/Kiritimati', true, true, 'Finance'),
  ('31470000-0000-0000-0000-00000000000b', 'WAR Other Org', 'IDR', 'Pacific/Pago_Pago', true, false, null);
insert into auth.users (id, email) values
  ('31470000-0000-0000-0000-0000000000a1', 'war-foreman@example.com'),
  ('31470000-0000-0000-0000-0000000000a2', 'war-reported@example.com'),
  ('31470000-0000-0000-0000-0000000000a3', 'war-colleague@example.com'),
  ('31470000-0000-0000-0000-0000000000a4', 'war-no-report@example.com'),
  ('31470000-0000-0000-0000-0000000000a5', 'war-manager@example.com'),
  ('31470000-0000-0000-0000-0000000000a6', 'war-finance@example.com'),
  ('31470000-0000-0000-0000-0000000000a7', 'war-cross-org@example.com'),
  ('31470000-0000-0000-0000-0000000000a8', 'war-disabled@example.com'),
  ('31470000-0000-0000-0000-0000000000b1', 'war-other-org@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role, manager_id) values
  ('31470000-0000-0000-0000-0000000000a5', '31470000-0000-0000-0000-00000000000a', 'WAR Manager', 'war-manager@example.com', 'Project Manager', 'active', null, null),
  ('31470000-0000-0000-0000-0000000000a6', '31470000-0000-0000-0000-00000000000a', 'WAR Finance', 'war-finance@example.com', 'Finance', 'active', null, null),
  ('31470000-0000-0000-0000-0000000000a1', '31470000-0000-0000-0000-00000000000a', 'WAR Foreman', 'war-foreman@example.com', 'Engineer', 'active', 'foreman', null),
  ('31470000-0000-0000-0000-0000000000a2', '31470000-0000-0000-0000-00000000000a', 'WAR Reported', 'war-reported@example.com', 'Engineer', 'active', 'field_user', '31470000-0000-0000-0000-0000000000a5'),
  ('31470000-0000-0000-0000-0000000000a3', '31470000-0000-0000-0000-00000000000a', 'WAR Colleague', 'war-colleague@example.com', 'Engineer', 'active', 'field_user', null),
  ('31470000-0000-0000-0000-0000000000a4', '31470000-0000-0000-0000-00000000000a', 'WAR No Report', 'war-no-report@example.com', 'Engineer', 'active', 'field_user', null),
  ('31470000-0000-0000-0000-0000000000a7', '31470000-0000-0000-0000-00000000000a', 'WAR Cross Org', 'war-cross-org@example.com', 'Engineer', 'active', 'field_user', null),
  ('31470000-0000-0000-0000-0000000000a8', '31470000-0000-0000-0000-00000000000a', 'WAR Disabled', 'war-disabled@example.com', 'Engineer', 'disabled', 'field_user', null),
  ('31470000-0000-0000-0000-0000000000b1', '31470000-0000-0000-0000-00000000000b', 'WAR Other Org Worker', 'war-other-org@example.com', 'Engineer', 'active', 'field_user', null);
insert into projects (id, org_id, name, status, project_manager_id) values
  ('31470000-0000-0000-0000-0000000000d1', '31470000-0000-0000-0000-00000000000a', 'WAR Site', 'Ongoing Project', '31470000-0000-0000-0000-0000000000a5');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('31470000-0000-0000-0000-000000000401', '31470000-0000-0000-0000-00000000000a', '31470000-0000-0000-0000-0000000000d1', 'WAR WO no area', 'Issued', 1000, 'exclusive', 0);
insert into crews (id, org_id, code, name, field_controller_id) values
  ('31470000-0000-0000-0000-000000000c01', '31470000-0000-0000-0000-00000000000a', 'WAR-1', 'WAR crew', '31470000-0000-0000-0000-0000000000a1');
insert into people (id, org_id, kind, name, profile_id) values
  ('31470000-0000-0000-0000-000000000f03', '31470000-0000-0000-0000-00000000000a', 'own', 'WAR Colleague person', '31470000-0000-0000-0000-0000000000a3'),
  ('31470000-0000-0000-0000-000000000f02', '31470000-0000-0000-0000-00000000000a', 'own', 'WAR Reported person', '31470000-0000-0000-0000-0000000000a2'),
  ('31470000-0000-0000-0000-000000000f04', '31470000-0000-0000-0000-00000000000a', 'own', 'WAR No-report person', '31470000-0000-0000-0000-0000000000a4'),
  ('31470000-0000-0000-0000-000000000f08', '31470000-0000-0000-0000-00000000000a', 'own', 'WAR Disabled person', '31470000-0000-0000-0000-0000000000a8'),
  ('31470000-0000-0000-0000-000000000fb1', '31470000-0000-0000-0000-00000000000b', 'own', 'WAR Other-org person', '31470000-0000-0000-0000-0000000000b1');
-- The composite profile/organisation key refuses this link in a normal write. Triggers are off for this one row only, so the test
-- shows that the function looks at the organisation even when such a link stands (the same fixture as 1631).
set local session_replication_role = replica;
insert into people (id, org_id, code, kind, name, profile_id) values
  ('31470000-0000-0000-0000-000000000fb7', '31470000-0000-0000-0000-00000000000b', 'WAR-X', 'own', 'WAR Cross-org linked person', '31470000-0000-0000-0000-0000000000a7');
set local session_replication_role = origin;
create temp table war_day as
  select public.equipment_org_today('31470000-0000-0000-0000-00000000000a') as a,
         public.equipment_org_today('31470000-0000-0000-0000-00000000000b') as b;
grant select on war_day to authenticated;
insert into crew_members (org_id, crew_id, worker_id, valid_from)
  select '31470000-0000-0000-0000-00000000000a', '31470000-0000-0000-0000-000000000c01', v.x, d.a - 30
    from (values ('31470000-0000-0000-0000-000000000f02'::uuid), ('31470000-0000-0000-0000-000000000f03'::uuid), ('31470000-0000-0000-0000-000000000f04'::uuid)) v(x), war_day d;
insert into work_order_crews (org_id, work_order_id, crew_id, valid_from)
  select '31470000-0000-0000-0000-00000000000a', '31470000-0000-0000-0000-000000000401', '31470000-0000-0000-0000-000000000c01', a - 5 from war_day;
-- Reports that must stay: the days beside today of the person who withdraws, a colleague, a disabled account, another organisation.
insert into absence_reports (id, org_id, person_id, work_date, reason, reported_by)
  select v.id, v.org, v.person, v.d, 'sick', v.by
    from war_day w, lateral (values
      ('31470000-0000-0000-0000-000000000e01'::uuid, '31470000-0000-0000-0000-00000000000a'::uuid, '31470000-0000-0000-0000-000000000f02'::uuid, w.a - 1, '31470000-0000-0000-0000-0000000000a2'::uuid),
      ('31470000-0000-0000-0000-000000000e02'::uuid, '31470000-0000-0000-0000-00000000000a'::uuid, '31470000-0000-0000-0000-000000000f02'::uuid, w.a + 1, '31470000-0000-0000-0000-0000000000a2'::uuid),
      ('31470000-0000-0000-0000-000000000e03'::uuid, '31470000-0000-0000-0000-00000000000a'::uuid, '31470000-0000-0000-0000-000000000f03'::uuid, w.a,     '31470000-0000-0000-0000-0000000000a3'::uuid),
      ('31470000-0000-0000-0000-000000000e04'::uuid, '31470000-0000-0000-0000-00000000000a'::uuid, '31470000-0000-0000-0000-000000000f08'::uuid, w.a,     '31470000-0000-0000-0000-0000000000a8'::uuid),
      ('31470000-0000-0000-0000-000000000e05'::uuid, '31470000-0000-0000-0000-00000000000b'::uuid, '31470000-0000-0000-0000-000000000fb7'::uuid, w.a,     '31470000-0000-0000-0000-0000000000a7'::uuid),
      ('31470000-0000-0000-0000-000000000e06'::uuid, '31470000-0000-0000-0000-00000000000b'::uuid, '31470000-0000-0000-0000-000000000fb7'::uuid, w.b,     '31470000-0000-0000-0000-0000000000a7'::uuid),
      ('31470000-0000-0000-0000-000000000e07'::uuid, '31470000-0000-0000-0000-00000000000b'::uuid, '31470000-0000-0000-0000-000000000fb1'::uuid, w.b,     '31470000-0000-0000-0000-0000000000b1'::uuid)) v(id, org, person, d, by);

create or replace function pg_temp.act_as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp.act_as(uuid) to authenticated;
-- #3237: a clock-in that records at once carries a photo; this uploads one under the caller's own folder.
create or replace function pg_temp.shot() returns text language plpgsql as $$
declare v text := public.auth_org_id()::text || '/' || auth.uid()::text || '/' || gen_random_uuid()::text || '.jpg';
begin insert into storage.objects (bucket_id, name) values ('checkin-photos', v); return v; end $$;
grant execute on function pg_temp.shot() to authenticated;

-- A. The surface: no argument for who or which day, signed-in callers only, and still no direct write to the table.
select is((select string_agg(pg_get_function_identity_arguments(p.oid), '|') from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.proname = 'withdraw_absence_report'), '',
  'A1 the withdrawal takes no argument: nobody can name a person or a day');
select ok(not has_function_privilege('anon', 'public.withdraw_absence_report()', 'EXECUTE')
          and has_function_privilege('authenticated', 'public.withdraw_absence_report()', 'EXECUTE')
          and not has_table_privilege('authenticated', 'public.absence_reports', 'DELETE'),
  'A2 only a signed-in caller can execute it, and the table still takes no direct delete');

-- C, D, E run before B: they must leave every report as it is.
-- C. Another person's report.
set local role authenticated;
select pg_temp.act_as('31470000-0000-0000-0000-0000000000a4');
select is(public.withdraw_absence_report(), false, 'C1 a person with no report withdraws nothing');
select pg_temp.act_as('31470000-0000-0000-0000-0000000000a1');
select is(public.withdraw_absence_report(), false, 'C2 the crew''s foreman cannot withdraw a crew member''s report');

-- D. Signed out, and an account that is no longer active.
select set_config('request.jwt.claims', '', true);
select throws_ok($$ select public.withdraw_absence_report() $$, '42501', null, 'D1 a caller with no signed-in account is refused');
select pg_temp.act_as('31470000-0000-0000-0000-0000000000a8');
select throws_ok($$ select public.withdraw_absence_report() $$, '42501', null, 'D2 a disabled account is refused');
reset role;
set local role anon;
select set_config('request.jwt.claims', '', true);
select throws_ok($$ select public.withdraw_absence_report() $$, '42501', null, 'D3 the signed-out role is refused');
reset role;

-- E. Another organisation.
set local role authenticated;
select pg_temp.act_as('31470000-0000-0000-0000-0000000000a7');
select is(public.withdraw_absence_report(), false, 'E1 a person linked to a record in another organisation withdraws nothing');
reset role;
select is((select count(*)::int from public.absence_reports where id::text like '31470000-%'), 7,
  'E2 every report is still there after these calls');

-- B. The person's own report for today: told, withdrawn, told again, and the clock-in opens.
set local role authenticated;
select pg_temp.act_as('31470000-0000-0000-0000-0000000000a2');
select lives_ok($$ select public.report_absence('sick', 'fever') $$, 'B0 (setup) the person reports not coming in today');
reset role;
create temp table war_report as
  select id from public.absence_reports, war_day where person_id = '31470000-0000-0000-0000-000000000f02' and work_date = war_day.a;
create temp table war_told as
  select owner_id from public.notifications where metadata -> 'entity' ->> 'id' = (select id::text from war_report);
select is((select count(*)::int from war_told), 3, 'B0 (setup) the foreman, the line manager and the leave approver are told');
set local role authenticated;
select pg_temp.act_as('31470000-0000-0000-0000-0000000000a2');
select is(public.withdraw_absence_report(), true, 'B1 the person withdraws their own report for today');
select is(public.withdraw_absence_report(), false, 'B2 a repeated call finds nothing to withdraw and is not an error');
reset role;
select is((select count(*)::int from public.absence_reports where id = (select id from war_report)), 0, 'B3 the report is gone');
select is((select count(*)::int from public.absence_reports where id in ('31470000-0000-0000-0000-000000000e01', '31470000-0000-0000-0000-000000000e02')), 2,
  'B4 the reports of the days beside today stay');
select results_eq(
  $$ select owner_id from public.notifications where title = 'A crew member withdrew an absence report for today'
       and metadata -> 'entity' ->> 'id' = (select id::text from war_report) order by owner_id $$,
  $$ select owner_id from war_told order by owner_id $$,
  'B5 the people who were told are told that it is withdrawn, once each, also after the repeated call');
select is((select count(*)::int from public.absence_reports where id in ('31470000-0000-0000-0000-000000000e03', '31470000-0000-0000-0000-000000000e04', '31470000-0000-0000-0000-000000000e05', '31470000-0000-0000-0000-000000000e06', '31470000-0000-0000-0000-000000000e07')), 5,
  'B6 the reports of other people and of the other organisation stay');
set local role authenticated;
select pg_temp.act_as('31470000-0000-0000-0000-0000000000a2');
select is(public.phone_check_in('31470000-0000-0000-0000-000000000401', '31470000-0000-0000-0000-000000000c01', null, null, null, p_photo_path => pg_temp.shot())->>'status', 'recorded',
  'B7 after the withdrawal the person clocks in');
select is(public.withdraw_absence_report(), false, 'B8 a clocked-in day with no report has nothing to withdraw');

-- F. The organisation's own day, on the other side of UTC.
select pg_temp.act_as('31470000-0000-0000-0000-0000000000b1');
select is(public.withdraw_absence_report(), true, 'F1 the withdrawal follows the local day of the person''s organisation');
reset role;
select is((select array_agg(id::text order by id::text) from public.absence_reports where id in ('31470000-0000-0000-0000-000000000e05', '31470000-0000-0000-0000-000000000e06', '31470000-0000-0000-0000-000000000e07')),
  array['31470000-0000-0000-0000-000000000e05', '31470000-0000-0000-0000-000000000e06'], 'F2 only that person''s report is gone in the other organisation');

select * from finish();
rollback;
