-- 3090_clock_in_selfie.test.sql — #3237: the phone clock-in with a selfie. Migrations under test: 3090 (hours), 3091 (photo store),
-- 3092 (phone_check_in, phone_check_in_requests), 3093 (photo deletion).
-- A hours: A1 a clock-in sets no hours, whatever p_hours says · A2 the "hours not set yet" predicate · A3 a tick on such a day gives the
--   hours · A3b a clock-in after a tick or a correction changes nothing · A3c a tick that says absent is flagged · A4 the week is refused
--   with ATT_HOURS_MISSING · A5 earlier attendance and earlier requests.
-- B photo: B6 bucket and upload rights · B7 the photo path checks, one function by name · B8 no photo is a request · B9 no area with a
--   photo records and keeps a row · B10 who reads a photo · B11 the request list shows photo and roster · B12 deletion.
-- C kept: C13 decider, one pending request, reason · C14 database time.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   read p_hours again in attendance_record ................ 'A1 a clock-in sets no paid hours'
--   drop the ATT_HOURS_MISSING check ....................... 'A4 the week with a clock-in and no hours is refused'
--   let a clock-in overwrite a ticked day .................. 'A3b a clock-in after a tick leaves hours, status and source'
--   drop the object check in phone_check_in ................ 'B7 a photo that was never uploaded is refused'
--   open the read policy to the whole organisation ......... 'B10 an unrelated member of the same organisation reads nothing'
--   drop the active-member term of the read policy ......... 'B10 an inactive supervisor reads nothing'
--   drop the 90-day test in checkin_photos_due ............. 'B12 a photo decided 91 days ago is due'
begin;
create extension if not exists pgtap;
select * from no_plan();
-- #2745: the figures of a refusal travel in its DETAIL, so the app never reads them out of the sentence.
create or replace function pg_temp.refusal_figures(p_sql text) returns jsonb language plpgsql as $f$
declare d text;
begin
  execute p_sql; return '"not refused"';
exception when others then get stacked diagnostics d = pg_exception_detail; return nullif(d, '')::jsonb;
end $f$;
grant execute on function pg_temp.refusal_figures(text) to authenticated;

insert into organizations (id, name, default_currency, built_in_roles_enabled) values
  ('30900000-0000-0000-0000-00000000000a', 'SEL Org',       'IDR', true),
  ('30900000-0000-0000-0000-00000000000b', 'SEL Other Org', 'IDR', true);
insert into auth.users (id, email) values
  ('30900000-0000-0000-0000-0000000000a1', 'sel-admin@example.com'),
  ('30900000-0000-0000-0000-0000000000a2', 'sel-field2@example.com'),
  ('30900000-0000-0000-0000-0000000000a3', 'sel-pm@example.com'),
  ('30900000-0000-0000-0000-0000000000a5', 'sel-foreman@example.com'),
  ('30900000-0000-0000-0000-0000000000a6', 'sel-field@example.com'),
  ('30900000-0000-0000-0000-0000000000a7', 'sel-unrelated@example.com'),
  ('30900000-0000-0000-0000-0000000000a8', 'sel-field3@example.com'),
  ('30900000-0000-0000-0000-0000000000a9', 'sel-inactive-pm@example.com'),
  ('30900000-0000-0000-0000-0000000000b1', 'sel-xadmin@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('30900000-0000-0000-0000-0000000000a1', '30900000-0000-0000-0000-00000000000a', 'SEL Admin',       'sel-admin@example.com',       'Admin', 'active', null),
  ('30900000-0000-0000-0000-0000000000a2', '30900000-0000-0000-0000-00000000000a', 'SEL Field Two',   'sel-field2@example.com',      'Engineer', 'active', 'field_user'),
  ('30900000-0000-0000-0000-0000000000a3', '30900000-0000-0000-0000-00000000000a', 'SEL PM',          'sel-pm@example.com',          'Project Manager', 'active', null),
  ('30900000-0000-0000-0000-0000000000a5', '30900000-0000-0000-0000-00000000000a', 'SEL Foreman',     'sel-foreman@example.com',     'Engineer', 'active', 'foreman'),
  ('30900000-0000-0000-0000-0000000000a6', '30900000-0000-0000-0000-00000000000a', 'SEL Field',       'sel-field@example.com',       'Engineer', 'active', 'field_user'),
  ('30900000-0000-0000-0000-0000000000a7', '30900000-0000-0000-0000-00000000000a', 'SEL Unrelated',   'sel-unrelated@example.com',   'Engineer', 'active', null),
  ('30900000-0000-0000-0000-0000000000a8', '30900000-0000-0000-0000-00000000000a', 'SEL Field Three', 'sel-field3@example.com',      'Engineer', 'active', 'field_user'),
  ('30900000-0000-0000-0000-0000000000a9', '30900000-0000-0000-0000-00000000000a', 'SEL Inactive PM', 'sel-inactive-pm@example.com', 'Project Manager', 'disabled', null),
  ('30900000-0000-0000-0000-0000000000b1', '30900000-0000-0000-0000-00000000000b', 'SEL XAdmin',      'sel-xadmin@example.com',      'Admin', 'active', null);

-- Thirteen plain members, one per scenario: user 30900000-...-0000000001NN, person ...-0000000002NN.
insert into auth.users (id, email)
  select ('30900000-0000-0000-0000-0000000001' || lpad(n::text, 2, '0'))::uuid, 'sel-sc' || n || '@example.com' from generate_series(1, 13) n;
insert into profiles (id, org_id, full_name, email, role, status)
  select ('30900000-0000-0000-0000-0000000001' || lpad(n::text, 2, '0'))::uuid, '30900000-0000-0000-0000-00000000000a',
         'SEL Scenario ' || n, 'sel-sc' || n || '@example.com', 'Engineer', 'active' from generate_series(1, 13) n;

insert into projects (id, org_id, name, status, project_manager_id) values
  ('30900000-0000-0000-0000-0000000000d1', '30900000-0000-0000-0000-00000000000a', 'SEL Site', 'Ongoing Project', '30900000-0000-0000-0000-0000000000a3');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount, area_lat, area_lng, area_radius_m) values
  ('30900000-0000-0000-0000-000000000401', '30900000-0000-0000-0000-00000000000a', '30900000-0000-0000-0000-0000000000d1', 'SEL WO area',    'Issued', 1000, 'exclusive', 0, 0, 0, 100),
  ('30900000-0000-0000-0000-000000000402', '30900000-0000-0000-0000-00000000000a', '30900000-0000-0000-0000-0000000000d1', 'SEL WO no area', 'Issued', 1000, 'exclusive', 0, null, null, null),
  ('30900000-0000-0000-0000-000000000403', '30900000-0000-0000-0000-00000000000a', '30900000-0000-0000-0000-0000000000d1', 'SEL WO no area two', 'Issued', 1000, 'exclusive', 0, null, null, null);
insert into crews (id, org_id, code, name, field_controller_id) values
  ('30900000-0000-0000-0000-000000000c01', '30900000-0000-0000-0000-00000000000a', 'SEL-1', 'SEL crew one',   '30900000-0000-0000-0000-0000000000a5'),
  ('30900000-0000-0000-0000-000000000c02', '30900000-0000-0000-0000-00000000000a', 'SEL-2', 'SEL crew two',   null),
  ('30900000-0000-0000-0000-000000000c03', '30900000-0000-0000-0000-00000000000a', 'SEL-3', 'SEL crew three', null),
  ('30900000-0000-0000-0000-000000000c04', '30900000-0000-0000-0000-00000000000a', 'SEL-4', 'SEL crew four',  null);
insert into people (id, org_id, kind, name, profile_id) values
  ('30900000-0000-0000-0000-000000000f01', '30900000-0000-0000-0000-00000000000a', 'own', 'SEL Field person',       '30900000-0000-0000-0000-0000000000a6'),
  ('30900000-0000-0000-0000-000000000f02', '30900000-0000-0000-0000-00000000000a', 'own', 'SEL Field Two person',   '30900000-0000-0000-0000-0000000000a2'),
  ('30900000-0000-0000-0000-000000000f07', '30900000-0000-0000-0000-00000000000a', 'own', 'SEL Unrelated person',   '30900000-0000-0000-0000-0000000000a7'),
  ('30900000-0000-0000-0000-000000000f08', '30900000-0000-0000-0000-00000000000a', 'own', 'SEL Field Three person', '30900000-0000-0000-0000-0000000000a8');
insert into people (id, org_id, kind, name, profile_id)
  select ('30900000-0000-0000-0000-0000000002' || lpad(n::text, 2, '0'))::uuid, '30900000-0000-0000-0000-00000000000a', 'own', 'SEL Scenario person ' || n,
         ('30900000-0000-0000-0000-0000000001' || lpad(n::text, 2, '0'))::uuid from generate_series(1, 13) n;
create temp table sel_today as select public.equipment_org_today('30900000-0000-0000-0000-00000000000a') as d;
grant select on sel_today to authenticated;
-- A crew serves one work order at a time, so each work order has its own crew: one -> 401 (area), two -> 402, four -> 403 (no area).
insert into crew_members (org_id, crew_id, worker_id, valid_from)
  select '30900000-0000-0000-0000-00000000000a', x.c, x.w, t.d - 30
    from sel_today t, (select ('30900000-0000-0000-0000-0000000002' || lpad(n::text, 2, '0'))::uuid as w,
                              (case when n = 12 then '30900000-0000-0000-0000-000000000c04' when n between 8 and 11 then '30900000-0000-0000-0000-000000000c01'
                                    else '30900000-0000-0000-0000-000000000c02' end)::uuid as c from generate_series(1, 13) n
                       union all select f, '30900000-0000-0000-0000-000000000c01'::uuid
                         from unnest(array['30900000-0000-0000-0000-000000000f01', '30900000-0000-0000-0000-000000000f02', '30900000-0000-0000-0000-000000000f08']::uuid[]) f) x;
insert into crew_members (org_id, crew_id, worker_id, valid_from)
  select '30900000-0000-0000-0000-00000000000a', '30900000-0000-0000-0000-000000000c03', '30900000-0000-0000-0000-000000000f07', t.d - 30 from sel_today t;
insert into work_order_crews (org_id, work_order_id, crew_id, valid_from)
  select '30900000-0000-0000-0000-00000000000a', x.w, x.c, t.d - 5
    from sel_today t, (values ('30900000-0000-0000-0000-000000000401'::uuid, '30900000-0000-0000-0000-000000000c01'::uuid), ('30900000-0000-0000-0000-000000000402'::uuid, '30900000-0000-0000-0000-000000000c02'::uuid),
                              ('30900000-0000-0000-0000-000000000403'::uuid, '30900000-0000-0000-0000-000000000c04'::uuid)) x(w, c);

-- helpers ------------------------------------------------------------------------------------------------------------
create or replace function pg_temp.act_as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('30900000-0000-0000-0000-0000000001' || lpad(n::text, 2, '0'))::uuid $$;
create or replace function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('30900000-0000-0000-0000-0000000002' || lpad(n::text, 2, '0'))::uuid $$;
-- Uploads a photo under the caller's own folder as the caller, through the insert policy, and returns its path.
create or replace function pg_temp.shot(p_name text) returns text language plpgsql as $$
declare v_path text := public.auth_org_id()::text || '/' || auth.uid()::text || '/' || p_name;
begin
  insert into storage.objects (bucket_id, name) values ('checkin-photos', v_path);
  return v_path;
end $$;
-- How many rows of the bucket the caller sees under one name (a refused read, by privilege, counts as none).
create or replace function pg_temp.seen(p_path text) returns int language plpgsql as $$
declare n int;
begin
  select count(*)::int into n from storage.objects where bucket_id = 'checkin-photos' and name = p_path;
  return n;
exception when insufficient_privilege then return 0;
end $$;
-- Rows a statement touches for the caller (a refused write, by privilege, touches none).
create or replace function pg_temp.touched(p_sql text) returns int language plpgsql as $$
declare n int;
begin
  execute p_sql;
  get diagnostics n = row_count;
  return n;
exception when insufficient_privilege then return 0;
end $$;
create or replace function pg_temp.day(p_worker uuid) returns jsonb language sql as $$
  select jsonb_build_object('status', a.status, 'hours', a.hours, 'ot', a.overtime_hours, 'source', a.source,
                            'tick', a.tick_hours, 'phone', a.phone_hours, 'review', a.needs_review)
    from public.attendance_days a
   where a.worker_id = p_worker and a.work_order_id = '30900000-0000-0000-0000-000000000402' and a.work_date = (select d from sel_today) $$;
create or replace function pg_temp.tick(p_wo uuid, p_worker uuid, p_status text, p_hours numeric, p_ot numeric default null, p_source text default 'roster_tick')
  returns integer language sql as $$
  select public.attendance_record(p_wo, (select d from sel_today), p_source,
    jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('worker_id', p_worker, 'status', p_status, 'hours', p_hours, 'overtime_hours', p_ot)))) $$;
grant execute on function pg_temp.act_as(uuid), pg_temp.u(int), pg_temp.p(int), pg_temp.shot(text), pg_temp.seen(text), pg_temp.touched(text),
  pg_temp.day(uuid), pg_temp.tick(uuid, uuid, text, numeric, numeric, text) to authenticated, anon;

-- ═══ A. hours ═══════════════════════════════════════════════════════════════════════════════════════════════════════
-- A2 the predicate, one place
select is(public.attendance_hours_not_set('phone_check_in', 0, null, null), true, 'A2 a phone day with 0 hours and no tick or phone hours is "hours not set yet"');
select is(public.attendance_hours_not_set('roster_tick', 0, 0, null), false, 'A2 a tick of 0 hours is a set figure');
select is(public.attendance_hours_not_set('phone_check_in', 8, null, 8), false, 'A2 attendance recorded with phone hours before the change is not "not set"');
select is(public.attendance_hours_not_set('phone_check_in', 8, null, null), false, 'A2 a phone day whose hours were decided later is not "not set"');
select is(public.attendance_hours_not_set('manual_correction', 0, null, null), false, 'A2 an office correction is a set figure');

-- A1 a clock-in sets no hours (a no-area work order, with a photo, as an older app sends it with 8 hours)
set local role authenticated;
select pg_temp.act_as(pg_temp.u(1));
select is(public.phone_check_in('30900000-0000-0000-0000-000000000402', '30900000-0000-0000-0000-000000000c02', null, null, null, 8, false,
                                pg_temp.shot('a1.jpg'))->>'status', 'recorded', 'A1 the clock-in is recorded at once');
reset role;
select is(pg_temp.day(pg_temp.p(1)), '{"status":"present","hours":0,"ot":null,"source":"phone_check_in","tick":null,"phone":null,"review":false}'::jsonb,
  'A1 a clock-in sets no paid hours: present, 0 hours, no tick hours, no phone hours (the 8 the old app sent is not read)');
-- an out-of-range p_hours from an old client does not break the call either
set local role authenticated;
select pg_temp.act_as(pg_temp.u(2));
select lives_ok($$ select public.phone_check_in('30900000-0000-0000-0000-000000000402', '30900000-0000-0000-0000-000000000c02', null, null, null, 99, false,
                                                pg_temp.shot('a1b.jpg')) $$, 'A1 hours are not read at all, so an old client''s value cannot refuse the clock-in');
reset role;
select is((select hours from public.attendance_days where worker_id = pg_temp.p(2) and work_date = (select d from sel_today)), 0.00::numeric,
  'A1 a clock-in sets no paid hours (the value 99 is not stored)');

-- A3 a tick on such a day gives the hours, overtime, status and source, with no review flag
set local role authenticated;
select pg_temp.act_as('30900000-0000-0000-0000-0000000000a3');
select is(pg_temp.tick('30900000-0000-0000-0000-000000000402', pg_temp.p(1), 'present', 8, 1), 1, 'A3 the roster tick is recorded on the clocked-in day');
reset role;
select is(pg_temp.day(pg_temp.p(1)), '{"status":"present","hours":8,"ot":1,"source":"roster_tick","tick":8,"phone":null,"review":false}'::jsonb,
  'A3 the tick gives hours and overtime, status and source come from the tick, and no review flag is set');
select is((select count(*)::int from public.attendance_days where worker_id = pg_temp.p(1) and work_date = (select d from sel_today)), 1,
  'A3 it is still one record');

-- A3b a clock-in after a tick, or after a manual correction, changes nothing but still adds the phone record
set local role authenticated;
select pg_temp.act_as('30900000-0000-0000-0000-0000000000a3');
select pg_temp.tick('30900000-0000-0000-0000-000000000402', pg_temp.p(3), 'present', 6, null, 'manual_correction');
select pg_temp.act_as(pg_temp.u(3));
select is(public.phone_check_in('30900000-0000-0000-0000-000000000402', '30900000-0000-0000-0000-000000000c02', null, null, null, 8, false,
                                pg_temp.shot('a3b.jpg'))->>'status', 'recorded', 'A3b the clock-in after a correction is recorded');
reset role;
select is(pg_temp.day(pg_temp.p(3)), '{"status":"present","hours":6,"ot":null,"source":"manual_correction","tick":null,"phone":null,"review":false}'::jsonb,
  'A3b a clock-in after a manual correction leaves hours, status and source as they are, with no review flag');
select is((select count(*)::int from public.phone_check_ins where worker_id = pg_temp.p(3) and status = 'recorded' and attendance_day_id is not null), 1,
  'A3b and the phone record is still added: a recorded check-in row linked to the day');
-- a second clock-in on a day that is still hours not set changes nothing, and keeps its own photo and row (person 2)
set local role authenticated;
select pg_temp.act_as(pg_temp.u(2));
select is(public.phone_check_in('30900000-0000-0000-0000-000000000402', '30900000-0000-0000-0000-000000000c02', null, null, null, 8, false,
                                pg_temp.shot('a1c.jpg'))->>'status', 'recorded', 'A3b a second clock-in the same day is recorded');
reset role;
select is(pg_temp.day(pg_temp.p(2)), '{"status":"present","hours":0,"ot":null,"source":"phone_check_in","tick":null,"phone":null,"review":false}'::jsonb,
  'A3b a second clock-in changes nothing on the day');
select is((select count(*)::int from public.phone_check_ins where worker_id = pg_temp.p(2) and status = 'recorded'), 2,
  'A3b every clock-in keeps its own check-in row');

-- a tick first, a clock-in after it (person 4)
set local role authenticated;
select pg_temp.act_as('30900000-0000-0000-0000-0000000000a3');
select pg_temp.tick('30900000-0000-0000-0000-000000000402', pg_temp.p(4), 'present', 8);
select pg_temp.act_as(pg_temp.u(4));
select is(public.phone_check_in('30900000-0000-0000-0000-000000000402', '30900000-0000-0000-0000-000000000c02', null, null, null, 5, false,
                                pg_temp.shot('a3d.jpg'))->>'status', 'recorded', 'A3b the clock-in after the tick is recorded');
reset role;
select is(pg_temp.day(pg_temp.p(4)), '{"status":"present","hours":8,"ot":null,"source":"roster_tick","tick":8,"phone":null,"review":false}'::jsonb,
  'A3b a clock-in after a tick leaves hours, status and source as they are, with no review flag');

-- A3c a tick that says absent on a day with a clock-in is a real disagreement: the present record stays, flagged
set local role authenticated;
select pg_temp.act_as(pg_temp.u(5));
select public.phone_check_in('30900000-0000-0000-0000-000000000402', '30900000-0000-0000-0000-000000000c02', null, null, null, 8, false, pg_temp.shot('a3e.jpg'));
select pg_temp.act_as('30900000-0000-0000-0000-0000000000a3');
select pg_temp.tick('30900000-0000-0000-0000-000000000402', pg_temp.p(5), 'absent', null);
reset role;
select is(pg_temp.day(pg_temp.p(5)), '{"status":"present","hours":0,"ot":null,"source":"phone_check_in","tick":null,"phone":null,"review":true}'::jsonb,
  'A3c a tick that says absent keeps the present record and flags it for review');
-- the week of that day is refused while the disagreement stands
set local role authenticated;
select pg_temp.act_as('30900000-0000-0000-0000-0000000000a3');
select throws_ilike($$ select public.attendance_generate_timesheet(pg_temp.p(5), date_trunc('week', (select d from sel_today)::timestamp)::date) $$,
  'ATT_NEEDS_REVIEW%', 'A3c the week is not submitted while the check-in and the roster disagree');
-- the office settles it with a correction, which clears the flag
select pg_temp.tick('30900000-0000-0000-0000-000000000402', pg_temp.p(5), 'present', 8, null, 'manual_correction');
reset role;
select is(pg_temp.day(pg_temp.p(5)), '{"status":"present","hours":8,"ot":null,"source":"manual_correction","tick":null,"phone":null,"review":false}'::jsonb,
  'A3c an office correction settles the day');

-- A4 the week is refused while a present day has no hours, with the date; nothing is submitted as zero
set local role authenticated;
select pg_temp.act_as(pg_temp.u(6));
select public.phone_check_in('30900000-0000-0000-0000-000000000402', '30900000-0000-0000-0000-000000000c02', null, null, null, 8, false, pg_temp.shot('a4.jpg'));
select pg_temp.act_as('30900000-0000-0000-0000-0000000000a3');
select throws_ok($$ select public.attendance_generate_timesheet(pg_temp.p(6), date_trunc('week', (select d from sel_today)::timestamp)::date) $$,
  '23514', null, 'A4 the week with a clock-in and no hours is refused');
select throws_ilike($$ select public.attendance_generate_timesheet(pg_temp.p(6), date_trunc('week', (select d from sel_today)::timestamp)::date) $$,
  'ATT_HOURS_MISSING%' || to_char((select d from sel_today), 'YYYY-MM-DD') || '%', 'A4 the refusal has the code and names the date');
select is(pg_temp.refusal_figures($$ select public.attendance_generate_timesheet(pg_temp.p(6), date_trunc('week', (select d from sel_today)::timestamp)::date) $$), jsonb_build_object('date', to_char((select d from sel_today), 'YYYY-MM-DD')), '#2745 the figures of this refusal are in its details');
reset role;
select is((select count(*)::int from public.timesheets where user_id = pg_temp.u(6)), 0, 'A4 the refusal wrote no timesheet');
select is((select count(*)::int from public.attendance_days where worker_id = pg_temp.p(6) and submitted_at is not null), 0, 'A4 and submitted nothing');
set local role authenticated;
select pg_temp.act_as('30900000-0000-0000-0000-0000000000a3');
select pg_temp.tick('30900000-0000-0000-0000-000000000402', pg_temp.p(6), 'present', 8);
select is((public.attendance_generate_timesheet(pg_temp.p(6), date_trunc('week', (select d from sel_today)::timestamp)::date)->>'changed')::boolean, true,
  'A4 once the hours are set the week is submitted');
reset role;
select is((select e.hours from public.timesheet_entries e join public.timesheets t on t.id = e.timesheet_id
            where t.user_id = pg_temp.u(6) and e.entry_date = (select d from sel_today)), 8.00::numeric, 'A4 the timesheet line carries the roster hours, not zero');

-- A5 attendance recorded before the change keeps its values; a request pending before it is approved without hours
set local session_replication_role = replica;
insert into public.attendance_days (org_id, worker_id, work_order_id, project_id, crew_id, work_date, status, hours, source, phone_hours, recorded_by)
  select '30900000-0000-0000-0000-00000000000a', pg_temp.p(13), '30900000-0000-0000-0000-000000000402', '30900000-0000-0000-0000-0000000000d1',
         '30900000-0000-0000-0000-000000000c02', d, 'present', 8, 'phone_check_in', 8, pg_temp.u(13) from sel_today;
set local session_replication_role = origin;
set local role authenticated;
select pg_temp.act_as(pg_temp.u(13));
select is(public.phone_check_in('30900000-0000-0000-0000-000000000402', '30900000-0000-0000-0000-000000000c02', null, null, null, 8, false,
                                pg_temp.shot('a5.jpg'))->>'status', 'recorded', 'A5 a clock-in on a day recorded before the change is recorded');
reset role;
select is(pg_temp.day(pg_temp.p(13)), '{"status":"present","hours":8,"ot":null,"source":"phone_check_in","tick":null,"phone":8,"review":false}'::jsonb,
  'A5 attendance recorded with phone hours before the change keeps its values');
insert into public.phone_check_ins (org_id, work_order_id, worker_id, requester_id, crew_id, work_date, hours, outcome, status)
  select '30900000-0000-0000-0000-00000000000a', '30900000-0000-0000-0000-000000000402', pg_temp.p(7), pg_temp.u(7),
         '30900000-0000-0000-0000-000000000c02', d, 8, 'no_position', 'pending' from sel_today;
create temp table sel_old_request as select id from public.phone_check_ins where worker_id = pg_temp.p(7);
grant select on sel_old_request to authenticated;
set local role authenticated;
select pg_temp.act_as('30900000-0000-0000-0000-0000000000a3');
select is(public.phone_check_in_decide((select id from sel_old_request), true)->>'status', 'approved', 'A5 a request pending before the change is approved');
reset role;
select is(pg_temp.day(pg_temp.p(7)), '{"status":"present","hours":0,"ot":null,"source":"phone_check_in","tick":null,"phone":null,"review":false}'::jsonb,
  'A5 it is approved without hours, like a new one (the 8 on the old request is not read)');

-- ═══ B. photo ═══════════════════════════════════════════════════════════════════════════════════════════════════════
-- B6 the bucket
select is((select jsonb_build_object('public', b.public, 'limit', b.file_size_limit, 'mime', to_jsonb(b.allowed_mime_types)) from storage.buckets b where b.id = 'checkin-photos'),
  '{"public": false, "limit": 1048576, "mime": ["image/jpeg", "image/webp"]}'::jsonb, 'B6 the bucket is private, holds jpeg and webp, and is limited to 1 MB');
-- B6 upload rights: own organisation and user only; a light account included; no update, no client delete
set local role authenticated;
select pg_temp.act_as('30900000-0000-0000-0000-0000000000a6');
select lives_ok($$ select pg_temp.shot('own.jpg') $$, 'B6 a light (field) account uploads under its own organisation and user id');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('checkin-photos', '30900000-0000-0000-0000-00000000000a/30900000-0000-0000-0000-0000000000a2/x.jpg') $$,
  '42501', null, 'B6 an upload under another user''s folder is refused');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('checkin-photos', '30900000-0000-0000-0000-00000000000b/30900000-0000-0000-0000-0000000000a6/x.jpg') $$,
  '42501', null, 'B6 an upload under another organisation''s folder is refused');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('checkin-photos', '30900000-0000-0000-0000-00000000000a/30900000-0000-0000-0000-0000000000a6') $$,
  '42501', null, 'B6 a path without the random name is refused');
select is(pg_temp.touched($$ update storage.objects set metadata = '{}'::jsonb where bucket_id = 'checkin-photos' $$), 0, 'B6 nobody updates a photo through the client');
select is(pg_temp.touched($$ delete from storage.objects where bucket_id = 'checkin-photos' $$), 0, 'B6 nobody deletes a photo through the client');
select pg_temp.act_as('30900000-0000-0000-0000-0000000000a9');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('checkin-photos', '30900000-0000-0000-0000-00000000000a/30900000-0000-0000-0000-0000000000a9/inactive.jpg') $$,
  '42501', null, 'B6 an inactive member cannot upload');
reset role;
set local role anon;
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('checkin-photos', '30900000-0000-0000-0000-00000000000a/30900000-0000-0000-0000-0000000000a6/anon.jpg') $$,
  '42501', null, 'B6 anon cannot upload');
reset role;

-- B7 the photo path checks; exactly one phone_check_in by name; the old argument set still reaches it
select is((select count(*)::int from pg_proc where pronamespace = 'public'::regnamespace and proname = 'phone_check_in'), 1,
  'B7 exactly one phone_check_in is callable by name');
set local role authenticated;
select pg_temp.act_as('30900000-0000-0000-0000-0000000000a2');
select throws_ilike($$ select public.phone_check_in('30900000-0000-0000-0000-000000000402', '30900000-0000-0000-0000-000000000c02', null, null, null,
         p_photo_path => '30900000-0000-0000-0000-00000000000a/30900000-0000-0000-0000-0000000000a6/own.jpg') $$,
  'PCI_PHOTO_FOREIGN%', 'B7 a photo under another person''s folder is refused');
select throws_ilike($$ select public.phone_check_in('30900000-0000-0000-0000-000000000402', '30900000-0000-0000-0000-000000000c02', null, null, null,
         p_photo_path => '30900000-0000-0000-0000-00000000000b/30900000-0000-0000-0000-0000000000a2/x.jpg') $$,
  'PCI_PHOTO_FOREIGN%', 'B7 a photo under another organisation''s folder is refused');
select throws_ilike($$ select public.phone_check_in('30900000-0000-0000-0000-000000000402', '30900000-0000-0000-0000-000000000c02', null, null, null,
         p_photo_path => '30900000-0000-0000-0000-00000000000a/30900000-0000-0000-0000-0000000000a2') $$,
  'PCI_PHOTO_FOREIGN%', 'B7 a path with no file name is refused');
select throws_ilike($$ select public.phone_check_in('30900000-0000-0000-0000-000000000402', '30900000-0000-0000-0000-000000000c02', null, null, null,
         p_photo_path => '30900000-0000-0000-0000-00000000000a/30900000-0000-0000-0000-0000000000a2/ghost.jpg') $$,
  'PCI_PHOTO_MISSING%', 'B7 a photo that was never uploaded is refused');
select is((select count(*)::int from public.phone_check_ins where worker_id = '30900000-0000-0000-0000-000000000f02'), 0, 'B7 the refusals wrote no check-in');
-- the older app: seven named arguments, no photo
select is(public.phone_check_in(p_work_order_id => '30900000-0000-0000-0000-000000000401', p_crew_id => '30900000-0000-0000-0000-000000000c01',
          p_lat => 0.0001, p_lng => 0, p_accuracy => 10, p_hours => 8, p_no_position => false)->>'outcome', 'no_photo',
  'B7 the seven-argument call of the older app still reaches the function; without a photo it is a request');
reset role;
-- a photo already used by another check-in
set local role authenticated;
select pg_temp.act_as('30900000-0000-0000-0000-0000000000a6');
select is(public.phone_check_in('30900000-0000-0000-0000-000000000401', '30900000-0000-0000-0000-000000000c01', 0.0001, 0, 10,
          p_photo_path => pg_temp.shot('in1.jpg'))->>'outcome', 'inside', 'B7 (setup) the light account clocks in inside the area with a photo');
select throws_ilike($$ select public.phone_check_in('30900000-0000-0000-0000-000000000402', '30900000-0000-0000-0000-000000000c02', null, null, null,
         p_photo_path => '30900000-0000-0000-0000-00000000000a/30900000-0000-0000-0000-0000000000a6/in1.jpg') $$,
  'PCI_PHOTO_USED%', 'B7 a photo already used by another check-in is refused');
reset role;
select is((select photo_path from public.phone_check_ins where worker_id = '30900000-0000-0000-0000-000000000f01' and outcome = 'inside'),
  '30900000-0000-0000-0000-00000000000a/30900000-0000-0000-0000-0000000000a6/in1.jpg', 'B7 the check-in stores the photo path');
select is((select hours from public.phone_check_ins where worker_id = '30900000-0000-0000-0000-000000000f01' and outcome = 'inside'), 0.00::numeric,
  'B7 and no hours');

-- B8 no photo: not recorded; a request for the supervisor, outcome no_photo
set local role authenticated;
select pg_temp.act_as(pg_temp.u(8));
select is(public.phone_check_in('30900000-0000-0000-0000-000000000401', '30900000-0000-0000-0000-000000000c01', 0.0001, 0, 10)->>'outcome', 'no_photo',
  'B8 inside the area and no photo is a request, outcome no_photo');
select is(public.phone_check_in('30900000-0000-0000-0000-000000000401', '30900000-0000-0000-0000-000000000c01', 0.0001, 0, 10)->>'status', 'pending',
  'B8 a second tap returns the same pending request (one per person, work order and day)');
reset role;
select is((select count(*)::int from public.phone_check_ins where worker_id = pg_temp.p(8)), 1, 'B8 one request, not two');
select is((select photo_path from public.phone_check_ins where worker_id = pg_temp.p(8)), null, 'B8 the missing photo shows as a null path');
select is((select count(*)::int from public.attendance_days where worker_id = pg_temp.p(8)), 0, 'B8 the clock-in recorded no attendance');
-- the existing outcome precedence: position problems win over the missing photo
set local role authenticated;
select pg_temp.act_as(pg_temp.u(9));
select is(public.phone_check_in('30900000-0000-0000-0000-000000000401', '30900000-0000-0000-0000-000000000c01', null, null, null, 8, true)->>'outcome', 'no_position',
  'B8 no position and no photo: the outcome stays no_position');
select pg_temp.act_as(pg_temp.u(10));
select is(public.phone_check_in('30900000-0000-0000-0000-000000000401', '30900000-0000-0000-0000-000000000c01', 0.002, 0, 10)->>'outcome', 'outside',
  'B8 outside the area and no photo: the outcome stays outside');
select pg_temp.act_as(pg_temp.u(11));
select is(public.phone_check_in('30900000-0000-0000-0000-000000000401', '30900000-0000-0000-0000-000000000c01', 0.002, 0, 10,
          p_photo_path => pg_temp.shot('out.jpg'))->>'outcome', 'outside', 'B8 outside the area with a photo is a request with the photo');
select pg_temp.act_as(pg_temp.u(12));
select is(public.phone_check_in('30900000-0000-0000-0000-000000000403', '30900000-0000-0000-0000-000000000c04', null, null, null)->>'outcome', 'no_photo',
  'B8 a work order with no area and no photo is a request too, outcome no_photo');
reset role;
select is((select jsonb_agg(photo_path is null order by worker_id) from public.phone_check_ins
            where worker_id in (pg_temp.p(9), pg_temp.p(10), pg_temp.p(11), pg_temp.p(12))), '[true, true, false, true]'::jsonb,
  'B8 the missing photo shows through the null path, and a photo is kept on a request');
-- a waiting request without a photo takes the photo of a second clock-in
set local role authenticated;
select pg_temp.act_as(pg_temp.u(10));
select is(public.phone_check_in('30900000-0000-0000-0000-000000000401', '30900000-0000-0000-0000-000000000c01', 0.002, 0, 10,
          p_photo_path => pg_temp.shot('later.jpg'))->>'status', 'pending', 'B8 a second clock-in with a photo stays the same request');
reset role;
select is((select jsonb_agg(split_part(photo_path, '/', 3)) from public.phone_check_ins where worker_id = pg_temp.p(10)), '["later.jpg"]'::jsonb,
  'B8 and the waiting request now has the photo');

-- B9 no area and a photo: recorded at once, with a check-in row that owns the photo
select is((select jsonb_build_object('outcome', outcome, 'status', status, 'lat', lat, 'lng', lng, 'photo', photo_path is not null, 'linked', attendance_day_id is not null)
             from public.phone_check_ins where worker_id = pg_temp.p(1) and work_order_id = '30900000-0000-0000-0000-000000000402'),
  '{"outcome": "no_area", "status": "recorded", "lat": null, "lng": null, "photo": true, "linked": true}'::jsonb,
  'B9 no area and a photo: a recorded no_area row with no position, a photo and the attendance day');
-- the lists do not pick up recorded rows
set local role authenticated;
select pg_temp.act_as('30900000-0000-0000-0000-0000000000a3');
select is((select count(*)::int from public.phone_check_in_requests() where outcome = 'no_area'), 0, 'B9 the requests list holds no recorded no_area row');
select is((select count(*)::int from public.my_waiting_decisions() where kind = 'check_in'), (select count(*)::int from public.phone_check_in_requests()),
  'B9 the count of waiting decisions is the requests only, not the recorded rows');
select cmp_ok((select count(*)::int from public.phone_check_in_requests()), '>', 0, 'B9 (there are requests waiting)');
reset role;

-- B10 who reads a photo: the people who read the row, in the same organisation, active; the uploader reads an unattached upload
set local role authenticated;
select pg_temp.act_as('30900000-0000-0000-0000-0000000000a6');
select is(pg_temp.seen('30900000-0000-0000-0000-00000000000a/30900000-0000-0000-0000-0000000000a6/in1.jpg'), 1, 'B10 the person reads their own photo');
select pg_temp.act_as('30900000-0000-0000-0000-0000000000a5');
select is(pg_temp.seen('30900000-0000-0000-0000-00000000000a/30900000-0000-0000-0000-0000000000a6/in1.jpg'), 1, 'B10 the field controller of the crew reads it');
select pg_temp.act_as('30900000-0000-0000-0000-0000000000a3');
select is(pg_temp.seen('30900000-0000-0000-0000-00000000000a/30900000-0000-0000-0000-0000000000a6/in1.jpg'), 1, 'B10 the check-in supervisor reads it');
select pg_temp.act_as('30900000-0000-0000-0000-0000000000a1');
select is(pg_temp.seen('30900000-0000-0000-0000-00000000000a/30900000-0000-0000-0000-0000000000a6/in1.jpg'), 1, 'B10 Admin reads it');
select pg_temp.act_as('30900000-0000-0000-0000-0000000000a2');
select is(pg_temp.seen('30900000-0000-0000-0000-00000000000a/30900000-0000-0000-0000-0000000000a6/in1.jpg'), 0, 'B10 another field account reads nothing');
select pg_temp.act_as('30900000-0000-0000-0000-0000000000a7');
select is(pg_temp.seen('30900000-0000-0000-0000-00000000000a/30900000-0000-0000-0000-0000000000a6/in1.jpg'), 0, 'B10 an unrelated member of the same organisation reads nothing');
select pg_temp.act_as('30900000-0000-0000-0000-0000000000a9');
select is(pg_temp.seen('30900000-0000-0000-0000-00000000000a/30900000-0000-0000-0000-0000000000a6/in1.jpg'), 0, 'B10 an inactive supervisor reads nothing');
select pg_temp.act_as('30900000-0000-0000-0000-0000000000b1');
select is(pg_temp.seen('30900000-0000-0000-0000-00000000000a/30900000-0000-0000-0000-0000000000a6/in1.jpg'), 0, 'B10 another organisation''s Admin reads nothing');
reset role;
set local role anon;
select is(pg_temp.seen('30900000-0000-0000-0000-00000000000a/30900000-0000-0000-0000-0000000000a6/in1.jpg'), 0, 'B10 anon reads nothing');
reset role;
-- a person who clocked in and is then deactivated reads nothing, not even their own photo
set local role authenticated;
select pg_temp.act_as('30900000-0000-0000-0000-0000000000a8');
select public.phone_check_in('30900000-0000-0000-0000-000000000401', '30900000-0000-0000-0000-000000000c01', 0.0001, 0, 10, p_photo_path => pg_temp.shot('p8.jpg'));
select is(pg_temp.seen('30900000-0000-0000-0000-00000000000a/30900000-0000-0000-0000-0000000000a8/p8.jpg'), 1, 'B10 (setup) the person reads their own photo while active');
reset role;
update profiles set status = 'disabled' where id = '30900000-0000-0000-0000-0000000000a8';
set local role authenticated;
select pg_temp.act_as('30900000-0000-0000-0000-0000000000a8');
select is(pg_temp.seen('30900000-0000-0000-0000-00000000000a/30900000-0000-0000-0000-0000000000a8/p8.jpg'), 0, 'B10 an inactive member reads nothing, not even their own photo');
reset role;
-- an uploaded photo with no row: only its uploader
set local role authenticated;
select pg_temp.act_as('30900000-0000-0000-0000-0000000000a7');
select pg_temp.shot('orphan.jpg');
select is(pg_temp.seen('30900000-0000-0000-0000-00000000000a/30900000-0000-0000-0000-0000000000a7/orphan.jpg'), 1, 'B10 the uploader reads an upload no check-in uses');
select pg_temp.act_as('30900000-0000-0000-0000-0000000000a3');
select is(pg_temp.seen('30900000-0000-0000-0000-00000000000a/30900000-0000-0000-0000-0000000000a7/orphan.jpg'), 0, 'B10 the supervisor does not read an upload no check-in uses');
select pg_temp.act_as('30900000-0000-0000-0000-0000000000a1');
select is(pg_temp.seen('30900000-0000-0000-0000-00000000000a/30900000-0000-0000-0000-0000000000a7/orphan.jpg'), 0, 'B10 nor does Admin');
reset role;

-- B11 the request list returns the photo path and whether the person is rostered
set local role authenticated;
select pg_temp.act_as('30900000-0000-0000-0000-0000000000a7');
select is(public.phone_check_in('30900000-0000-0000-0000-000000000401', null, 0.0001, 0, 10, p_photo_path => pg_temp.shot('nr.jpg'))->>'outcome', 'not_rostered',
  'B11 (setup) a person not on the roster, inside the area, with a photo, is a request');
select pg_temp.act_as('30900000-0000-0000-0000-0000000000a3');
select is((select jsonb_build_object('photo', r.photo_path, 'rostered', r.rostered) from public.phone_check_in_requests() r where r.worker_name = 'SEL Unrelated person'),
  '{"photo": "30900000-0000-0000-0000-00000000000a/30900000-0000-0000-0000-0000000000a7/nr.jpg", "rostered": false}'::jsonb,
  'B11 the request carries the photo path and says the person is not on the roster');
select is((select jsonb_build_object('photo', r.photo_path, 'rostered', r.rostered) from public.phone_check_in_requests() r where r.worker_name = 'SEL Scenario person 8'),
  '{"photo": null, "rostered": true}'::jsonb, 'B11 a request with no photo has a null path and a rostered person says so');
reset role;

-- B12 deletion after 90 days, the clock of the position purge: coalesce(decided_at, checked_in_at)
select ok(not has_function_privilege('authenticated', 'public.checkin_photos_due(text,integer)', 'execute')
          and not has_function_privilege('anon', 'public.checkin_photos_due(text,integer)', 'execute')
          and has_function_privilege('service_role', 'public.checkin_photos_due(text,integer)', 'execute'),
  'B12 only the service role lists what is due');
select ok(not has_function_privilege('authenticated', 'public.checkin_photo_clear(text[])', 'execute')
          and has_function_privilege('service_role', 'public.checkin_photo_clear(text[])', 'execute'), 'B12 only the service role clears a path');
select throws_ok($$ select * from public.checkin_photos_due('expired', 0) $$, '22023', null, 'B12 a batch is bounded: a limit of 0 is refused');
select throws_ok($$ select * from public.checkin_photos_due('other', 10) $$, '22023', null, 'B12 an unknown kind is refused');
select ok(exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'phone_check_ins_photo_due_idx' and indexdef like '%COALESCE(decided_at, checked_in_at)%' and indexdef like '%photo_path IS NOT NULL%'),
  'B12 the due rows have a partial index on the clock the due read uses');
update public.phone_check_ins set checked_in_at = now() - interval '91 days', decided_at = null where worker_id = pg_temp.p(11);                     -- undecided, 91 days
select is((select count(*)::int from public.checkin_photos_due('expired', 200) where path like '%/out.jpg'), 1,
  'B12 a photo on a request made 91 days ago and never decided is due');
update public.phone_check_ins set checked_in_at = now() - interval '300 days', status = 'approved', decided_by = '30900000-0000-0000-0000-0000000000a3',
       decided_at = now() - interval '89 days' where worker_id = pg_temp.p(1) and outcome = 'no_area';
select is((select count(*)::int from public.checkin_photos_due('expired', 200) where path like '%/a1.jpg'), 0,
  'B12 the clock is the decision, not the check-in: decided 89 days ago is not due, though made 300 days ago');
update public.phone_check_ins set decided_at = now() - interval '91 days' where worker_id = pg_temp.p(1) and outcome = 'no_area';
select is((select count(*)::int from public.checkin_photos_due('expired', 200) where path like '%/a1.jpg'), 1, 'B12 a photo decided 91 days ago is due');
select is((select count(*)::int from public.checkin_photos_due('expired', 200) where path like '%/in1.jpg'), 0, 'B12 a recent photo is not due');
-- uploads no check-in uses
insert into storage.objects (bucket_id, name, created_at) values
  ('checkin-photos', '30900000-0000-0000-0000-00000000000a/30900000-0000-0000-0000-0000000000a7/old-orphan.jpg', now() - interval '2 days'),
  ('checkin-photos', '30900000-0000-0000-0000-00000000000a/30900000-0000-0000-0000-0000000000a7/new-orphan.jpg', now() - interval '12 hours');
select is((select count(*)::int from public.checkin_photos_due('orphan', 200) where path like '%/old-orphan.jpg'), 1, 'B12 an upload older than 1 day that no check-in uses is due');
select is((select count(*)::int from public.checkin_photos_due('orphan', 200) where path like '%/new-orphan.jpg'), 0, 'B12 a fresh upload is not due');
select is((select count(*)::int from public.checkin_photos_due('orphan', 200) where path like '%/in1.jpg'), 0, 'B12 an old upload that a check-in uses is not an orphan');
update storage.objects set created_at = now() - interval '5 days' where bucket_id = 'checkin-photos' and name like '%/in1.jpg';
select is((select count(*)::int from public.checkin_photos_due('orphan', 200) where path like '%/in1.jpg'), 0, 'B12 (still) a used photo is not an orphan however old');
-- the path is cleared only when its object is gone from the bucket
select is(public.checkin_photo_clear(array['some/other/path.jpg']), 0, 'B12 a path that no check-in stores clears nothing');
select is(public.checkin_photo_clear(array[(select photo_path from public.phone_check_ins where worker_id = pg_temp.p(1) and outcome = 'no_area')]), 0,
  'B12 a path whose object is still in the bucket (the delete failed) is not cleared');
select isnt((select photo_path from public.phone_check_ins where worker_id = pg_temp.p(1) and outcome = 'no_area'), null, 'B12 so the path stays');
set local storage.allow_delete_query = 'true';  -- the storage schema refuses a direct delete otherwise
delete from storage.objects where bucket_id = 'checkin-photos' and name like '%/a1.jpg';
set local storage.allow_delete_query = 'false';
select is(public.checkin_photo_clear(array[(select photo_path from public.phone_check_ins where worker_id = pg_temp.p(1) and outcome = 'no_area'),
                                           (select photo_path from public.phone_check_ins where worker_id = pg_temp.p(11))]), 1,
  'B12 one update clears the path whose object is gone, and only that one');
select is((select photo_path from public.phone_check_ins where worker_id = pg_temp.p(1) and outcome = 'no_area'), null, 'B12 the stored path is cleared');
select isnt((select photo_path from public.phone_check_ins where worker_id = pg_temp.p(11)), null, 'B12 a path whose object is still there stays');
select is((select count(*)::int from public.checkin_photos_due('expired', 200) where path like '%/a1.jpg'), 0, 'B12 a cleared photo is no longer due (a rerun does nothing)');
select ok(exists (select 1 from cron.job where jobname = 'checkin-photo-purge-tick'), 'B12 the daily tick is scheduled');
delete from vault.secrets where name in ('checkin_photo_purge_fn_url', 'checkin_photo_purge_fn_secret');
select throws_ilike($$ select public.checkin_photo_purge_tick() $$, 'clock-in photos are due for deletion%', 'B12 the job fails when photos are due and the Vault rows are not there');
update public.phone_check_ins set photo_path = null where worker_id = pg_temp.p(11);
select lives_ok($$ select public.checkin_photo_purge_tick() $$, 'B12 the tick does nothing, and does not fail, while no photo is due');

-- ═══ C. kept ════════════════════════════════════════════════════════════════════════════════════════════════════════
-- C13 the decider is never the requester, a light account cannot decide, a rejection needs a reason, absence refuses a clock-in
set local role authenticated;
select pg_temp.act_as(pg_temp.u(8));
select throws_ok($$ select public.phone_check_in_decide((select id from public.phone_check_ins where worker_id = pg_temp.p(8) and status = 'pending'), true) $$,
  '42501', null, 'C13 the requester cannot decide their own request');
select pg_temp.act_as('30900000-0000-0000-0000-0000000000a6');
select throws_ok($$ select public.phone_check_in_decide((select id from public.phone_check_ins where worker_id = pg_temp.p(8) and status = 'pending'), true) $$,
  '42501', null, 'C13 a light account cannot decide');
select throws_ok($$ select * from public.phone_check_in_requests() $$, '42501', null, 'C13 a light account cannot list the requests');
select pg_temp.act_as('30900000-0000-0000-0000-0000000000a3');
select throws_ok($$ select public.phone_check_in_decide((select id from public.phone_check_ins where worker_id = pg_temp.p(8) and status = 'pending'), false) $$,
  '22023', null, 'C13 a rejection needs a reason');
select is(public.phone_check_in_decide((select id from public.phone_check_ins where worker_id = pg_temp.p(8) and status = 'pending'), true)->>'status', 'approved',
  'C13 the supervisor approves a request that has no photo');
reset role;
select is(pg_temp.day(pg_temp.p(8)), null::jsonb, 'C13 (that request was on the area work order, so the day is on that order, not the no-area one)');
select is((select hours from public.attendance_days where worker_id = pg_temp.p(8) and work_order_id = '30900000-0000-0000-0000-000000000401'), 0.00::numeric,
  'C13 an approved clock-in gives presence and no hours');
set local role authenticated;
select pg_temp.act_as(pg_temp.u(12));
select lives_ok($$ select public.report_absence('sick', null) $$, 'C13 (setup) a person who has not clocked in reports not coming in');
select throws_ilike($$ select public.phone_check_in('30900000-0000-0000-0000-000000000403', '30900000-0000-0000-0000-000000000c04', null, null, null,
          p_photo_path => pg_temp.shot('rep.jpg')) $$, 'PCI_REPORTED_ABSENT%', 'C13 an absence report refuses a clock-in, even with a photo on a work order with no area');
select pg_temp.act_as(pg_temp.u(1));
select throws_ilike($$ select public.report_absence('sick', null) $$, 'ABS_CLOCKED_IN%', 'C13 a clock-in refuses an absence report (the recorded check-in row)');
reset role;
-- a report that arrives while a request waits: the approval is refused
select lives_ok($$ insert into public.absence_reports (org_id, person_id, work_date, reason, reported_by)
                   select '30900000-0000-0000-0000-00000000000a', pg_temp.p(10), d, 'sick', pg_temp.u(10) from sel_today $$,
  'C13 (setup) a report is taken while a request waits');
set local role authenticated;
select pg_temp.act_as('30900000-0000-0000-0000-0000000000a3');
select throws_ilike($$ select public.phone_check_in_decide((select id from public.phone_check_ins where worker_id = pg_temp.p(10) and status = 'pending'), true) $$,
  'ATT_REPORTED_ABSENT%', 'C13 the approval of a request on a day reported absent is refused');
reset role;

-- C14 the time is the database's: no time is sent, and the record carries the transaction time
select is((select checked_in_at = now() from public.phone_check_ins where worker_id = pg_temp.p(4) and outcome = 'no_area'), true,
  'C14 the check-in time is the database time');
select is((select recorded_at = now() from public.attendance_days where worker_id = pg_temp.p(4) and work_order_id = '30900000-0000-0000-0000-000000000402'), true,
  'C14 the attendance record time is the database time');
select is((select count(*)::int from pg_proc p, unnest(string_to_array(p.proargtypes::text, ' ')) as t(x)
            where p.pronamespace = 'public'::regnamespace and p.proname = 'phone_check_in' and t.x::oid in ('timestamptz'::regtype::oid, 'timestamp'::regtype::oid, 'date'::regtype::oid)),
  0, 'C14 phone_check_in takes no time or date from the phone');

select * from finish();
rollback;
