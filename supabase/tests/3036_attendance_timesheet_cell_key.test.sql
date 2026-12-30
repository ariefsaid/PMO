-- 3036: attendance generation owns its linked line and full composite key without overwriting a manual sibling.
begin;
create extension if not exists pgtap;
select plan(17);
-- #2745: the figures of a refusal travel in its DETAIL, so the app never reads them out of the sentence.
create or replace function pg_temp.refusal_figures(p_sql text) returns jsonb language plpgsql as $f$
declare d text;
begin
  execute p_sql; return '"not refused"';
exception when others then get stacked diagnostics d = pg_exception_detail; return nullif(d, '')::jsonb;
end $f$;
grant execute on function pg_temp.refusal_figures(text) to authenticated;

insert into organizations (id, name, default_currency, attendance_backdate_days) values
  ('30360000-0000-0000-0000-00000000020a', 'ATS Cell Key Org', 'IDR', 60);
insert into auth.users (id, email) values
  ('30360000-0000-0000-0000-0000000002a1', 'cellkey-admin@example.com'),
  ('30360000-0000-0000-0000-0000000002a2', 'cellkey-fc@example.com'),
  ('30360000-0000-0000-0000-0000000002a3', 'cellkey-worker@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('30360000-0000-0000-0000-0000000002a1', '30360000-0000-0000-0000-00000000020a', 'Cell Admin', 'cellkey-admin@example.com', 'Admin', 'active'),
  ('30360000-0000-0000-0000-0000000002a2', '30360000-0000-0000-0000-00000000020a', 'Cell FC', 'cellkey-fc@example.com', 'Project Manager', 'active'),
  ('30360000-0000-0000-0000-0000000002a3', '30360000-0000-0000-0000-00000000020a', 'Cell Worker', 'cellkey-worker@example.com', 'Engineer', 'active');
-- The field controller is ALSO the worker's line manager, so authenticated timesheet assertions are visible.
update profiles set manager_id = '30360000-0000-0000-0000-0000000002a2' where id = '30360000-0000-0000-0000-0000000002a3';
insert into projects (id, org_id, name, status, project_manager_id) values
  ('30360000-0000-0000-0000-0000000002d1', '30360000-0000-0000-0000-00000000020a', 'Cell Site', 'Ongoing Project', '30360000-0000-0000-0000-0000000002a1');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('30360000-0000-0000-0000-000000002401', '30360000-0000-0000-0000-00000000020a', '30360000-0000-0000-0000-0000000002d1', 'Manual order', 'Issued', 1000, 'exclusive', 0),
  ('30360000-0000-0000-0000-000000002402', '30360000-0000-0000-0000-00000000020a', '30360000-0000-0000-0000-0000000002d1', 'Attendance order', 'Issued', 1000, 'exclusive', 0);
insert into cost_disciplines (id, org_id, code, name) values
  ('30360000-0000-0000-0000-000000002501', '30360000-0000-0000-0000-00000000020a', 'MEC', 'Mechanical'),
  ('30360000-0000-0000-0000-000000002502', '30360000-0000-0000-0000-00000000020a', 'ELE', 'Electrical');
insert into crews (id, org_id, code, name, field_controller_id, discipline_id) values
  ('30360000-0000-0000-0000-000000002c01', '30360000-0000-0000-0000-00000000020a', 'CK-A', 'Crew A',
   '30360000-0000-0000-0000-0000000002a2', '30360000-0000-0000-0000-000000002501');
insert into people (id, org_id, kind, name, profile_id) values
  ('30360000-0000-0000-0000-000000002f01', '30360000-0000-0000-0000-00000000020a', 'own', 'Cell Worker', '30360000-0000-0000-0000-0000000002a3');
insert into crew_members (org_id, crew_id, worker_id, valid_from) values
  ('30360000-0000-0000-0000-00000000020a', '30360000-0000-0000-0000-000000002c01', '30360000-0000-0000-0000-000000002f01', current_date - 50);
-- One live roster: the crew serves the attendance order only.
insert into work_order_crews (org_id, work_order_id, crew_id, valid_from) values
  ('30360000-0000-0000-0000-00000000020a', '30360000-0000-0000-0000-000000002402', '30360000-0000-0000-0000-000000002c01', current_date - 50);

create temp table ck (k text primary key, d date, id uuid);
insert into ck (k, d) values ('week', (date_trunc('week', current_date)::date - 14));
grant all on ck to authenticated;
create or replace function pg_temp.week() returns date language sql stable as $$ select d from ck where k = 'week' $$;
create or replace function pg_temp.act_as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;

set local role authenticated;
select pg_temp.act_as('30360000-0000-0000-0000-0000000002a2');
-- Scenario 1: Monday of the target week is present on the attendance order with overtime.
select attendance_record('30360000-0000-0000-0000-000000002402', pg_temp.week(), 'roster_tick',
  '[{"worker_id":"30360000-0000-0000-0000-000000002f01","status":"present","hours":8,"overtime_hours":2}]');
-- Scenario 2: the next Monday is present on the same order, for a same-key manual collision.
select attendance_record('30360000-0000-0000-0000-000000002402', pg_temp.week() + 7, 'roster_tick',
  '[{"worker_id":"30360000-0000-0000-0000-000000002f01","status":"present","hours":8}]');
reset role;

-- Split-day preservation: the week before carries two present work orders on one project-day.
-- Seed the historical split-day rows directly, with attendance triggers enabled; no second live roster is needed.
insert into attendance_days (org_id, worker_id, work_order_id, project_id, crew_id, work_date, status, hours, source) values
  ('30360000-0000-0000-0000-00000000020a', '30360000-0000-0000-0000-000000002f01', '30360000-0000-0000-0000-000000002401',
   '30360000-0000-0000-0000-0000000002d1', '30360000-0000-0000-0000-000000002c01', pg_temp.week() - 7, 'present', 4, 'roster_tick'),
  ('30360000-0000-0000-0000-00000000020a', '30360000-0000-0000-0000-000000002f01', '30360000-0000-0000-0000-000000002402',
   '30360000-0000-0000-0000-0000000002d1', '30360000-0000-0000-0000-000000002c01', pg_temp.week() - 7, 'present', 4, 'roster_tick');

insert into timesheets (id, org_id, user_id, week_start_date, status) values
  ('30360000-0000-0000-0000-000000002701', '30360000-0000-0000-0000-00000000020a', '30360000-0000-0000-0000-0000000002a3', pg_temp.week(), 'Draft'),
  ('30360000-0000-0000-0000-000000002702', '30360000-0000-0000-0000-00000000020a', '30360000-0000-0000-0000-0000000002a3', pg_temp.week() + 7, 'Draft');
-- Insert the manual sibling first and with the lower work-order id, so the old project/day select picks it.
insert into timesheet_entries (id, org_id, timesheet_id, project_id, entry_date, hours, notes, work_order_id, discipline_id) values
  ('30360000-0000-0000-0000-000000002711', '30360000-0000-0000-0000-00000000020a', '30360000-0000-0000-0000-000000002701',
   '30360000-0000-0000-0000-0000000002d1', pg_temp.week(), 3, 'Manual sibling',
   '30360000-0000-0000-0000-000000002401', '30360000-0000-0000-0000-000000002502');
insert into timesheet_entries (id, org_id, timesheet_id, project_id, entry_date, hours, notes, work_order_id, discipline_id) values
  ('30360000-0000-0000-0000-000000002712', '30360000-0000-0000-0000-00000000020a', '30360000-0000-0000-0000-000000002701',
   '30360000-0000-0000-0000-0000000002d1', pg_temp.week(), 5, 'From attendance',
   '30360000-0000-0000-0000-000000002402', '30360000-0000-0000-0000-000000002501');
update attendance_days set timesheet_entry_id = '30360000-0000-0000-0000-000000002712'
 where worker_id = '30360000-0000-0000-0000-000000002f01'
   and work_date = pg_temp.week()
   and work_order_id = '30360000-0000-0000-0000-000000002402';
-- The same full composite key as the unlinked attendance day must still be treated as a manual collision.
insert into timesheet_entries (id, org_id, timesheet_id, project_id, entry_date, hours, notes, work_order_id, discipline_id) values
  ('30360000-0000-0000-0000-000000002721', '30360000-0000-0000-0000-00000000020a', '30360000-0000-0000-0000-000000002702',
   '30360000-0000-0000-0000-0000000002d1', pg_temp.week() + 7, 3, 'Manual collision',
   '30360000-0000-0000-0000-000000002402', '30360000-0000-0000-0000-000000002501');

set local role authenticated;
select pg_temp.act_as('30360000-0000-0000-0000-0000000002a2');
select is((attendance_generate_timesheet('30360000-0000-0000-0000-000000002f01', pg_temp.week()) ->> 'changed')::boolean, true,
  '3036 generation updates the attendance-linked line beside a valid manual sibling');
select is((select status::text from timesheets where id = '30360000-0000-0000-0000-000000002701'), 'Submitted',
  '3036 generation submits the draft after updating its linked line');
select is((select jsonb_build_object('hours', e.hours, 'work_order_id', e.work_order_id, 'discipline_id', e.discipline_id)
             from timesheet_entries e where e.id = '30360000-0000-0000-0000-000000002712'),
  jsonb_build_object('hours', 10.00, 'work_order_id', '30360000-0000-0000-0000-000000002402'::uuid,
    'discipline_id', '30360000-0000-0000-0000-000000002501'::uuid),
  '3036 the linked line keeps its identity and takes attendance hours');
select is((select jsonb_build_object('hours', e.hours, 'work_order_id', e.work_order_id,
                                     'discipline_id', e.discipline_id, 'notes', e.notes)
             from timesheet_entries e where e.id = '30360000-0000-0000-0000-000000002711'),
  jsonb_build_object('hours', 3.00, 'work_order_id', '30360000-0000-0000-0000-000000002401'::uuid,
    'discipline_id', '30360000-0000-0000-0000-000000002502'::uuid, 'notes', 'Manual sibling'),
  '3036 a valid manual sibling keeps its hours, attribution and notes');
select is((select timesheet_entry_id from attendance_days
            where worker_id = '30360000-0000-0000-0000-000000002f01'
              and work_date = pg_temp.week()
              and work_order_id = '30360000-0000-0000-0000-000000002402'),
  '30360000-0000-0000-0000-000000002712'::uuid,
  '3036 the attendance day stays linked to its original line');
select is((select count(*)::int from timesheet_entries where timesheet_id = '30360000-0000-0000-0000-000000002701'), 2,
  '3036 no third line was added beside the linked line and manual sibling');
select is((attendance_generate_timesheet('30360000-0000-0000-0000-000000002f01', pg_temp.week()) ->> 'changed')::boolean, false,
  '3036 a second run still changes nothing');
select is((select hours from timesheet_entries where id = '30360000-0000-0000-0000-000000002711'), 3.00::numeric,
  '3036 a second run leaves the manual sibling untouched');

select throws_like($$ select attendance_generate_timesheet('30360000-0000-0000-0000-000000002f01', pg_temp.week() + 7) $$,
  'ATT_TS_MANUAL_ENTRY:%', '3036 a same-full-key manual line still refuses');
select is(pg_temp.refusal_figures($$ select attendance_generate_timesheet('30360000-0000-0000-0000-000000002f01', pg_temp.week() + 7) $$), jsonb_build_object('date', to_char(pg_temp.week() + 7, 'YYYY-MM-DD')), '#2745 the figures of this refusal are in its details');
select is((select hours from timesheet_entries where id = '30360000-0000-0000-0000-000000002721'), 3.00::numeric,
  '3036 refused generation leaves the manual collision hours untouched');
select is((select jsonb_build_object('work_order_id', work_order_id, 'discipline_id', discipline_id, 'notes', notes)
             from timesheet_entries where id = '30360000-0000-0000-0000-000000002721'),
  jsonb_build_object('work_order_id', '30360000-0000-0000-0000-000000002402'::uuid,
    'discipline_id', '30360000-0000-0000-0000-000000002501'::uuid, 'notes', 'Manual collision'),
  '3036 refused generation keeps the manual collision attribution');
select is((select status::text from timesheets where id = '30360000-0000-0000-0000-000000002702'), 'Draft',
  '3036 refused generation leaves the sheet a draft');
select is((select count(*)::int from timesheet_entries where timesheet_id = '30360000-0000-0000-0000-000000002702'), 1,
  '3036 refused generation adds no line');
select is((select timesheet_entry_id is null from attendance_days
            where worker_id = '30360000-0000-0000-0000-000000002f01'
              and work_date = pg_temp.week() + 7
              and work_order_id = '30360000-0000-0000-0000-000000002402'), true,
  '3036 refused generation leaves the attendance day unlinked');

select throws_like($$ select attendance_generate_timesheet('30360000-0000-0000-0000-000000002f01', pg_temp.week() - 7) $$,
  'ATT_TS_SPLIT_DAY:%', '3036 the attendance split-day policy still refuses two work orders on one project-day');
select is((select count(*)::int from timesheets
            where user_id = '30360000-0000-0000-0000-0000000002a3'
              and week_start_date = pg_temp.week() - 7), 0,
  '3036 the refused split day creates no timesheet');

select * from finish();
rollback;
