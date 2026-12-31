-- 3182_dsr_foreman_reports.test.sql. Migration under test: 3182_dsr_foreman_reports.sql.
-- Each foreman has their own report for a work order and day. One report without a foreman is allowed for a day. A second report for the same
-- foreman, or a second without a foreman, is refused and names the first. The foreman changes only while the report is a draft or returned.
-- A correction keeps the foreman. A day with two reports adds their hours and lists an attendance decision once.
-- MUTATION NOTES (break the marked line in the migration; the named assertion must go red; restore):
--   drop `d.foreman_person_id is not distinct from v_foreman` in the create ... 'F2 a second report for the same foreman is refused'
--   drop the foreman from the lock key ........ (no assertion sees it: a single session cannot race) the index test 'F2 the index alone refuses a second report for one foreman'
--   drop `r.foreman_person_id` from dsr_correct ... 'F2 a correction keeps the foreman'
--   drop the `not exists (select 1 from public.daily_site_reports e` test ... 'F2 the attendance decision of a day with two reports is listed once'
begin;
create extension if not exists pgtap;
select plan(25);

insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled, attendance_backdate_days) values
  ('31820000-0000-0000-0000-00000000000a', 'FR Org', 'IDR', 'UTC', true, 60), ('31820000-0000-0000-0000-00000000000b', 'FR Other', 'IDR', 'UTC', true, 60);
insert into auth.users (id, email) values
  ('31820000-0000-0000-0000-0000000000a1', 'fr-pm@example.com'), ('31820000-0000-0000-0000-0000000000a2', 'fr-qs@example.com'), ('31820000-0000-0000-0000-0000000000a3', 'fr-eng@example.com'), ('31820000-0000-0000-0000-0000000000b1', 'fr-other@example.com'), ('31820000-0000-0000-0000-0000000000a4', 'fr-decider@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('31820000-0000-0000-0000-0000000000a1', '31820000-0000-0000-0000-00000000000a', 'FR Entry', 'fr-pm@example.com', 'Engineer', 'active', null),
  ('31820000-0000-0000-0000-0000000000a2', '31820000-0000-0000-0000-00000000000a', 'FR QS', 'fr-qs@example.com', 'Engineer', 'active', 'quantity_surveyor'),
  ('31820000-0000-0000-0000-0000000000a3', '31820000-0000-0000-0000-00000000000a', 'FR Eng', 'fr-eng@example.com', 'Engineer', 'active', null),
  ('31820000-0000-0000-0000-0000000000a4', '31820000-0000-0000-0000-00000000000a', 'FR Decider', 'fr-decider@example.com', 'Project Manager', 'active', null),
  ('31820000-0000-0000-0000-0000000000b1', '31820000-0000-0000-0000-00000000000b', 'FR Other', 'fr-other@example.com', 'Admin', 'active', null);
insert into people (id, org_id, kind, name, profile_id) values
  ('31820000-0000-0000-0000-0000000000f1', '31820000-0000-0000-0000-00000000000a', 'own', 'FR Foreman One', '31820000-0000-0000-0000-0000000000a3'),
  ('31820000-0000-0000-0000-0000000000f2', '31820000-0000-0000-0000-00000000000a', 'own', 'FR Foreman Two', null),
  ('31820000-0000-0000-0000-0000000000f3', '31820000-0000-0000-0000-00000000000a', 'own', 'FR Foreman Three', null),
  ('31820000-0000-0000-0000-0000000000f4', '31820000-0000-0000-0000-00000000000a', 'own', 'FR Foreman Four', null),
  ('31820000-0000-0000-0000-0000000000f9', '31820000-0000-0000-0000-00000000000b', 'own', 'FR Other Org Person', null);
insert into projects (id, org_id, name, status, project_manager_id) values ('31820000-0000-0000-0000-0000000000d1', '31820000-0000-0000-0000-00000000000a', 'FR Site', 'Ongoing Project', '31820000-0000-0000-0000-0000000000a4');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('31820000-0000-0000-0000-000000000401', '31820000-0000-0000-0000-00000000000a', '31820000-0000-0000-0000-0000000000d1', 'FR WO', 'Issued', 1000, 'exclusive', 0);

create function pg_temp.act_as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
-- the sqlstate and the detail of a refusal, or 'ok'
create function pg_temp.refusal(p_sql text) returns text language plpgsql as $$
declare d text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics d = pg_exception_detail;
  return sqlstate || '|' || coalesce(d, '');
end $$;
create temp table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated;

set local role authenticated;
select pg_temp.act_as('31820000-0000-0000-0000-0000000000a1');
insert into ids select 'a', public.dsr_save_draft(jsonb_build_object('work_order_id', '31820000-0000-0000-0000-000000000401', 'work_date', '2026-04-01', 'foreman_person_id', '31820000-0000-0000-0000-0000000000f1', 'note', 'A'));
insert into ids select 'b', public.dsr_save_draft(jsonb_build_object('work_order_id', '31820000-0000-0000-0000-000000000401', 'work_date', '2026-04-01', 'foreman_person_id', '31820000-0000-0000-0000-0000000000f2', 'note', 'B'));
select is((select count(*)::int from daily_site_reports where work_order_id = '31820000-0000-0000-0000-000000000401' and work_date = '2026-04-01'), 2,
  'F2 two foremen each have a report for the same work order and day');
select is((select string_agg(note, ',' order by note) from daily_site_reports where work_order_id = '31820000-0000-0000-0000-000000000401' and work_date = '2026-04-01'), 'A,B',
  'F2 each keeps its own note');
select is(pg_temp.refusal($$ select public.dsr_save_draft(jsonb_build_object('work_order_id', '31820000-0000-0000-0000-000000000401', 'work_date', '2026-04-01', 'foreman_person_id', '31820000-0000-0000-0000-0000000000f1')) $$),
  '23505|' || (select v from ids where k = 'a'), 'F2 a second report for the same foreman is refused and names the first');
insert into ids select 'n', public.dsr_save_draft(jsonb_build_object('work_order_id', '31820000-0000-0000-0000-000000000401', 'work_date', '2026-04-01'));
select is(pg_temp.refusal($$ select public.dsr_save_draft(jsonb_build_object('work_order_id', '31820000-0000-0000-0000-000000000401', 'work_date', '2026-04-01')) $$),
  '23505|' || (select v from ids where k = 'n'), 'F2 a second report with no foreman is refused and names the first');
select is(pg_temp.refusal($$ select public.dsr_save_draft(jsonb_build_object('work_order_id', '31820000-0000-0000-0000-000000000401', 'work_date', '2026-04-02', 'foreman_person_id', '31820000-0000-0000-0000-0000000000f9')) $$),
  '23503|', 'F2 a person of another organisation cannot be the foreman');
select lives_ok($$ select public.dsr_save_draft(jsonb_build_object('work_order_id', '31820000-0000-0000-0000-000000000401', 'work_date', '2026-04-02', 'foreman_person_id', '31820000-0000-0000-0000-0000000000f3')) $$,
  'F2 a foreman without a login is accepted');
-- the replay of a create comes first: the same request id returns the same report, also when the foreman is named
insert into ids select 'q', public.dsr_save_draft(jsonb_build_object('work_order_id', '31820000-0000-0000-0000-000000000401', 'work_date', '2026-04-03', 'foreman_person_id', '31820000-0000-0000-0000-0000000000f4', 'client_request_id', '31820000-0000-0000-0000-000000000901'));
select is(public.dsr_save_draft(jsonb_build_object('work_order_id', '31820000-0000-0000-0000-000000000401', 'work_date', '2026-04-03', 'foreman_person_id', '31820000-0000-0000-0000-0000000000f4', 'client_request_id', '31820000-0000-0000-0000-000000000901')),
  (select v from ids where k = 'q'), 'F2 a repeated create returns the same report');

-- change of foreman
select is(pg_temp.refusal(format($q$ select public.dsr_save_draft(jsonb_build_object('id', %L, 'work_order_id', '31820000-0000-0000-0000-000000000401', 'work_date', '2026-04-01', 'foreman_person_id', '31820000-0000-0000-0000-0000000000f1',
  'expected_revision', %L)) $q$, (select v from ids where k = 'b'), (select updated_at from daily_site_reports where id = (select v from ids where k = 'b')))),
  '23505|' || (select v from ids where k = 'a'), 'F2 a draft changed to a taken foreman is refused');
select is((select foreman_person_id from daily_site_reports where id = (select v from ids where k = 'b')), '31820000-0000-0000-0000-0000000000f2'::uuid, 'F2 and the draft keeps its foreman');
select lives_ok(format($q$ select public.dsr_save_draft(jsonb_build_object('id', %L, 'work_order_id', '31820000-0000-0000-0000-000000000401', 'work_date', '2026-04-01', 'foreman_person_id', '31820000-0000-0000-0000-0000000000f4',
  'expected_revision', %L)) $q$, (select v from ids where k = 'b'), (select updated_at from daily_site_reports where id = (select v from ids where k = 'b'))), 'F2 a draft changes to a free foreman');
select is((select foreman_person_id from daily_site_reports where id = (select v from ids where k = 'b')), '31820000-0000-0000-0000-0000000000f4'::uuid, 'F2 the new foreman is stored');
-- a save without the key leaves the foreman (a queued older client)
select lives_ok(format($q$ select public.dsr_save_draft(jsonb_build_object('id', %L, 'work_order_id', '31820000-0000-0000-0000-000000000401', 'work_date', '2026-04-01', 'note', 'A2',
  'expected_revision', %L)) $q$, (select v from ids where k = 'a'), (select updated_at from daily_site_reports where id = (select v from ids where k = 'a'))), 'F2 a save with no foreman key is accepted');
select is((select foreman_person_id from daily_site_reports where id = (select v from ids where k = 'a')), '31820000-0000-0000-0000-0000000000f1'::uuid, 'F2 and it leaves the foreman as it was');
-- after submission the foreman cannot change
reset role;
update daily_site_reports set status = 'submitted', submitted_at = now() where id = (select v from ids where k = 'a');
select pg_temp.act_as('31820000-0000-0000-0000-0000000000a1');
set local role authenticated;
select is(pg_temp.refusal(format($q$ select public.dsr_save_draft(jsonb_build_object('id', %L, 'work_order_id', '31820000-0000-0000-0000-000000000401', 'work_date', '2026-04-01', 'foreman_person_id', '31820000-0000-0000-0000-0000000000f3',
  'expected_revision', %L)) $q$, (select v from ids where k = 'a'), (select updated_at from daily_site_reports where id = (select v from ids where k = 'a')))),
  '42501|', 'F2 the foreman of a submitted report cannot change');

select is(pg_temp.refusal($$ update public.daily_site_reports set foreman_person_id = '31820000-0000-0000-0000-0000000000f3' where id = (select v from ids where k = 'a') $$),
  '42501|', 'F2 a direct data request cannot change the foreman of a submitted report');
-- the index alone
reset role;
select throws_ok($$ insert into daily_site_reports (org_id, project_id, work_order_id, work_date, author_id, foreman_person_id)
  values ('31820000-0000-0000-0000-00000000000a', '31820000-0000-0000-0000-0000000000d1', '31820000-0000-0000-0000-000000000401', '2026-04-01', '31820000-0000-0000-0000-0000000000a1', '31820000-0000-0000-0000-0000000000f1') $$, '23505', null, 'F2 the index alone refuses a second report for one foreman');
select has_index('public', 'daily_site_reports', 'daily_site_reports_one_per_foreman', 'F2 the index for one report per foreman exists');
select hasnt_index('public', 'daily_site_reports', 'daily_site_reports_one_per_day', 'F2 the index for one report per day is gone');

-- a correction keeps the foreman and the day
set local session_replication_role = replica;
update daily_site_reports set status = 'validated', validated_by = '31820000-0000-0000-0000-0000000000a4', validated_at = now(), submitted_at = now() where id = (select v from ids where k = 'a');
set local session_replication_role = origin;
select pg_temp.act_as('31820000-0000-0000-0000-0000000000a4');
set local role authenticated;
insert into ids select 'c', public.dsr_correct((select v from ids where k = 'a'), 'wrong quantity');
reset role;
select is((select foreman_person_id from daily_site_reports where id = (select v from ids where k = 'c')), '31820000-0000-0000-0000-0000000000f1'::uuid, 'F2 a correction keeps the foreman');

-- hours of a day with two reports: 9 h 00 m and 8 h 00 m, 45 minutes idle in one
insert into dsr_idle_reasons (id, org_id, label) values ('31820000-0000-0000-0000-000000000b01', '31820000-0000-0000-0000-00000000000a', 'Rain');
set local session_replication_role = replica;
insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, status, author_id, validated_by, validated_at, submitted_at, start_time, end_time, foreman_person_id) values
  ('31820000-0000-0000-0000-000000000611', '31820000-0000-0000-0000-00000000000a', '31820000-0000-0000-0000-0000000000d1', '31820000-0000-0000-0000-000000000401', '2026-05-04', 'validated', '31820000-0000-0000-0000-0000000000a1', '31820000-0000-0000-0000-0000000000a4', now(), now(), '08:00', '17:00', '31820000-0000-0000-0000-0000000000f1'),
  ('31820000-0000-0000-0000-000000000612', '31820000-0000-0000-0000-00000000000a', '31820000-0000-0000-0000-0000000000d1', '31820000-0000-0000-0000-000000000401', '2026-05-04', 'validated', '31820000-0000-0000-0000-0000000000a1', '31820000-0000-0000-0000-0000000000a4', now(), now(), '08:00', '16:00', '31820000-0000-0000-0000-0000000000f2');
insert into dsr_idle_periods (org_id, report_id, position, minutes, reason_id) values ('31820000-0000-0000-0000-00000000000a', '31820000-0000-0000-0000-000000000611', 1, 45, '31820000-0000-0000-0000-000000000b01');
set local session_replication_role = origin;
select pg_temp.act_as('31820000-0000-0000-0000-0000000000a1');
set local role authenticated;
select is((select count(*)::int from public.get_work_order_effective_hours('31820000-0000-0000-0000-000000000401', '2026-05-01', '2026-05-31')), 1, 'F2 a day with two reports is one row');
select is((select worked_minutes || ',' || stopped_minutes || ',' || effective_minutes || ',' || has_times from public.get_work_order_effective_hours('31820000-0000-0000-0000-000000000401', '2026-05-01', '2026-05-31')),
  '1020,45,975,true', 'F2 the day shows 17 h 00 m worked and 45 minutes idle');

-- another organisation sees none of it
select pg_temp.act_as('31820000-0000-0000-0000-0000000000b1');
select is((select count(*)::int from daily_site_reports where foreman_person_id is not null), 0, 'F2 a member of another organisation reads no report with a foreman');
reset role;

-- one undecided attendance record on a day with two reports: one entry in the waiting list
insert into crews (id, org_id, code, name, field_controller_id) values ('31820000-0000-0000-0000-000000000c01', '31820000-0000-0000-0000-00000000000a', 'FR-A', 'FR crew', '31820000-0000-0000-0000-0000000000a1');
insert into people (id, org_id, kind, name, profile_id) values ('31820000-0000-0000-0000-0000000000f5', '31820000-0000-0000-0000-00000000000a', 'vendor', 'FR Worker', null);
insert into crew_members (org_id, crew_id, worker_id, valid_from) values ('31820000-0000-0000-0000-00000000000a', '31820000-0000-0000-0000-000000000c01', '31820000-0000-0000-0000-0000000000f5', current_date - 50);
insert into work_order_crews (org_id, work_order_id, crew_id, valid_from) values ('31820000-0000-0000-0000-00000000000a', '31820000-0000-0000-0000-000000000401', '31820000-0000-0000-0000-000000000c01', current_date - 50);
insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, status, author_id, foreman_person_id) values
  ('31820000-0000-0000-0000-000000000621', '31820000-0000-0000-0000-00000000000a', '31820000-0000-0000-0000-0000000000d1', '31820000-0000-0000-0000-000000000401', date_trunc('week', current_date)::date - 13, 'draft', '31820000-0000-0000-0000-0000000000a1', null);
insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, status, author_id, foreman_person_id, created_at) values
  ('31820000-0000-0000-0000-000000000622', '31820000-0000-0000-0000-00000000000a', '31820000-0000-0000-0000-0000000000d1', '31820000-0000-0000-0000-000000000401', date_trunc('week', current_date)::date - 13, 'draft', '31820000-0000-0000-0000-0000000000a1', '31820000-0000-0000-0000-0000000000f2', now() + interval '1 minute');
select pg_temp.act_as('31820000-0000-0000-0000-0000000000a1');
set local role authenticated;
select attendance_record('31820000-0000-0000-0000-000000000401', date_trunc('week', current_date)::date - 13, 'roster_tick', '[{"worker_id":"31820000-0000-0000-0000-0000000000f5","status":"present","hours":8}]');
select pg_temp.act_as('31820000-0000-0000-0000-0000000000a2');
select attendance_second_record('31820000-0000-0000-0000-000000000401', date_trunc('week', current_date)::date - 13, '[{"worker_id":"31820000-0000-0000-0000-0000000000f5","status":"present","hours":5}]');
select pg_temp.act_as('31820000-0000-0000-0000-0000000000a4');
select is((select string_agg(record_id::text, ',') from public.my_waiting_decisions() where kind = 'attendance_decision'), '31820000-0000-0000-0000-000000000621',
  'F2 the attendance decision of a day with two reports is listed once, on the earliest report');
reset role;

-- the foreman of a validated report cannot validate its correction either (the foreman holds the validate right)
insert into auth.users (id, email) values ('31820000-0000-0000-0000-0000000000a7', 'fr-admin@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values ('31820000-0000-0000-0000-0000000000a7', '31820000-0000-0000-0000-00000000000a', 'FR Admin', 'fr-admin@example.com', 'Admin', 'active', null);
insert into people (id, org_id, kind, name, profile_id) values ('31820000-0000-0000-0000-0000000000f6', '31820000-0000-0000-0000-00000000000a', 'own', 'FR Foreman With Right', '31820000-0000-0000-0000-0000000000a4');
select pg_temp.act_as('31820000-0000-0000-0000-0000000000a1');
set local role authenticated;
insert into ids select 'v', public.dsr_save_draft(jsonb_build_object('work_order_id', '31820000-0000-0000-0000-000000000401', 'work_date', '2026-06-01', 'foreman_person_id', '31820000-0000-0000-0000-0000000000f6'));
reset role;
set local session_replication_role = replica;
update daily_site_reports set status = 'validated', validated_by = '31820000-0000-0000-0000-0000000000a7', validated_at = now(), submitted_at = now() where id = (select v from ids where k = 'v');
set local session_replication_role = origin;
select pg_temp.act_as('31820000-0000-0000-0000-0000000000a7');
set local role authenticated;
insert into ids select 'v2', public.dsr_correct((select v from ids where k = 'v'), 'wrong figure');
reset role;
select is((select foreman_person_id from daily_site_reports where id = (select v from ids where k = 'v2')), '31820000-0000-0000-0000-0000000000f6'::uuid, 'F2 the correction of a validated report names the same foreman');
update daily_site_reports set status = 'submitted', submitted_at = now() where id = (select v from ids where k = 'v2');
select pg_temp.act_as('31820000-0000-0000-0000-0000000000a4');
set local role authenticated;
select is(pg_temp.refusal(format($q$ select public.dsr_validate(%L) $q$, (select v from ids where k = 'v2'))), '42501|', 'F2 the foreman of a validated report cannot validate its correction');
reset role;

select * from finish();
rollback;
