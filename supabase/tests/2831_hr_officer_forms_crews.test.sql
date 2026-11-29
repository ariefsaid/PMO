-- 2831_hr_officer_forms_crews.test.sql — the HR Officer job role forms a crew and adds or ends placements (migration 2831, #3155).
-- MUTATION NOTES (remove the job-role arm tagged in 2831; the named assertion must go red; restore):
--   mut:hr_crew_form .... 'HRC-01 the HR Officer forms a crew with its roles'
--   mut:hr_crew_roles ... 'HRC-01 the HR Officer forms a crew with its roles'
--   mut:hr_crew_place ... 'HRC-02 the HR Officer adds a person to the crew'
--   mut:hr_crew_end ..... 'HRC-03 the HR Officer ends a placement' (and its stored check)
--   mut:hr_crew_self .... 'HRC-09 the HR Officer cannot name themselves the crew''s field controller' (remove the field_controller_id clause)
begin;
create extension if not exists pgtap;
select plan(17);

insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  ('28310000-0000-0000-0000-00000000000a', 'HRC Org', 'IDR', 'UTC', true),
  ('28310000-0000-0000-0000-00000000000b', 'HRC Other Org', 'IDR', 'UTC', true);
insert into auth.users (id, email)
select ('28310000-0000-0000-0000-0000000000' || k)::uuid, 'hrc-' || k || '@example.com' from unnest(array['a1','a2','a4','a5','a7','b2']) k;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('28310000-0000-0000-0000-0000000000a1', '28310000-0000-0000-0000-00000000000a', 'Admin',      'hrc-a1@example.com', 'Admin', 'active', null),
  ('28310000-0000-0000-0000-0000000000a2', '28310000-0000-0000-0000-00000000000a', 'HR officer', 'hrc-a2@example.com', 'Engineer', 'active', 'hr_officer'),
  ('28310000-0000-0000-0000-0000000000a4', '28310000-0000-0000-0000-00000000000a', 'Store',      'hrc-a4@example.com', 'Engineer', 'active', 'storekeeper'),
  ('28310000-0000-0000-0000-0000000000a5', '28310000-0000-0000-0000-00000000000a', 'Engineer',   'hrc-a5@example.com', 'Engineer', 'active', null),
  ('28310000-0000-0000-0000-0000000000a7', '28310000-0000-0000-0000-00000000000a', 'PM',         'hrc-a7@example.com', 'Project Manager', 'active', null),
  ('28310000-0000-0000-0000-0000000000b2', '28310000-0000-0000-0000-00000000000b', 'Other HR',   'hrc-b2@example.com', 'Engineer', 'active', 'hr_officer');
insert into people (id, org_id, code, name) values
  ('28310000-0000-0000-0000-000000000051', '28310000-0000-0000-0000-00000000000a', 'W1', 'Worker one'),
  ('28310000-0000-0000-0000-000000000052', '28310000-0000-0000-0000-00000000000a', 'W2', 'Worker two');
insert into crews (id, org_id, code, name) values
  ('28310000-0000-0000-0000-000000000c01', '28310000-0000-0000-0000-00000000000a', 'HRC-0', 'Existing crew');
insert into crew_members (id, org_id, crew_id, worker_id, valid_from) values
  ('28310000-0000-0000-0000-000000000e01', '28310000-0000-0000-0000-00000000000a', '28310000-0000-0000-0000-000000000c01',
   '28310000-0000-0000-0000-000000000052', '2026-11-01');

create function pg_temp.err(p_user text, p_sql text) returns text language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"sub":"28310000-0000-0000-0000-0000000000' || p_user || '","role":"authenticated"}', true);
  execute 'set local role authenticated';
  execute p_sql;
  execute 'reset role';
  return 'ok';
exception when others then
  execute 'reset role';
  return sqlstate || ' ' || split_part(sqlerrm, ':', 1);
end $$;
create function pg_temp.crew(p_code text) returns text language sql as $$
  select format($f$select public.create_crew_with_roles('{"code":%s,"name":"Crew %s","kind":"own"}'::jsonb, '[{"name":"Welder","headcount":2}]'::jsonb)$f$,
                to_json(p_code)::text, p_code) $$;
create function pg_temp.crew_led(p_code text, p_controller text) returns text language sql as $$
  select format($f$select public.create_crew_with_roles('{"code":%s,"name":"Crew %s","kind":"own","field_controller_id":"28310000-0000-0000-0000-0000000000%s"}'::jsonb, '[]'::jsonb)$f$,
                to_json(p_code)::text, p_code, p_controller) $$;
create function pg_temp.place(p_worker text) returns text language sql as $$
  select format('insert into crew_members (crew_id, worker_id, valid_from) values (%L, %L, %L)',
                '28310000-0000-0000-0000-000000000c01', '28310000-0000-0000-0000-0000000000' || p_worker, '2026-11-10') $$;
create function pg_temp.end_placement() returns text language sql as $$
  select $s$update crew_members set valid_to = '2026-11-20' where id = '28310000-0000-0000-0000-000000000e01'$s$ $$;

-- ── the HR Officer forms a crew and adds and ends placements ─────────────────────────────────────────────────────────────────────
select is(pg_temp.err('a2', pg_temp.crew('HRC-1')), 'ok', 'HRC-01 the HR Officer forms a crew with its roles');
select is((select count(*)::int from crew_standard_roles s join crews c on c.id = s.crew_id where c.code = 'HRC-1'), 1,
  'HRC-01 the crew and its role are stored in the HR Officer''s organisation');
select is(pg_temp.err('a2', pg_temp.place('51')), 'ok', 'HRC-02 the HR Officer adds a person to the crew');
select is(pg_temp.err('a2', $$select public.place_new_crew_worker('{"name":"New hire"}'::jsonb,
  '{"crew_id":"28310000-0000-0000-0000-000000000c01","valid_from":"2026-11-10"}'::jsonb)$$), 'ok',
  'HRC-02 the HR Officer adds a new person straight into the crew');
select is(pg_temp.err('a2', pg_temp.end_placement()), 'ok', 'HRC-03 the HR Officer ends a placement');
select is((select valid_to from crew_members where id = '28310000-0000-0000-0000-000000000e01'), '2026-11-20'::date,
  'HRC-03 the HR Officer ends a placement (stored)');

-- ── archive stays with the crew managers ─────────────────────────────────────────────────────────────────────────────────────────
do $do$ begin perform pg_temp.err('a2', $$update crews set archived_at = now() where id = '28310000-0000-0000-0000-000000000c01'$$); end $do$;
select is((select archived_at from crews where id = '28310000-0000-0000-0000-000000000c01'), null::timestamptz,
  'HRC-04 the HR Officer cannot archive a crew');

-- ── a person without the job role, another job role, another organisation ────────────────────────────────────────────────────────
select is(pg_temp.err('a5', pg_temp.crew('HRC-5')), '42501 new row violates row-level security policy for table "crews"',
  'HRC-05 an Engineer with no job role still cannot form a crew');
select is(pg_temp.err('a5', pg_temp.place('51')), '42501 new row violates row-level security policy for table "crew_members"',
  'HRC-05 an Engineer with no job role still cannot add a person');
select is(pg_temp.err('a4', pg_temp.crew('HRC-6')), '42501 new row violates row-level security policy for table "crews"',
  'HRC-06 a Storekeeper at the same access level cannot form a crew');
update crew_members set valid_to = null where id = '28310000-0000-0000-0000-000000000e01';
do $do$ begin perform pg_temp.err('a5', pg_temp.end_placement()); end $do$;
select is((select valid_to from crew_members where id = '28310000-0000-0000-0000-000000000e01'), null::date,
  'HRC-05 an Engineer with no job role still cannot end a placement');
do $do$ begin perform pg_temp.err('b2', pg_temp.end_placement()); end $do$;
select is((select valid_to from crew_members where id = '28310000-0000-0000-0000-000000000e01'), null::date,
  'HRC-07 an HR Officer of another organisation cannot end this organisation''s placement');
select isnt(pg_temp.err('b2', pg_temp.place('51')), 'ok', 'HRC-07 an HR Officer of another organisation cannot add to this organisation''s crew');

-- ── the HR Officer names a colleague as field controller, or none, never themselves ───────────────────────────────────────────
select is(pg_temp.err('a2', pg_temp.crew_led('HRC-9', 'a2')), '42501 new row violates row-level security policy for table "crews"',
  'HRC-09 the HR Officer cannot name themselves the crew''s field controller');
select is(pg_temp.err('a2', pg_temp.crew_led('HRC-10', 'a5')), 'ok', 'HRC-09 the HR Officer names a colleague as field controller');
select is((select field_controller_id from crews where code = 'HRC-10'), '28310000-0000-0000-0000-0000000000a5'::uuid,
  'HRC-09 the colleague is stored as field controller');

-- ── unchanged: the Project Manager forms a crew as before ────────────────────────────────────────────────────────────────────────
select is(pg_temp.err('a7', pg_temp.crew('HRC-7')), 'ok', 'HRC-08 a Project Manager still forms a crew');

select * from finish();
rollback;
