-- 2958_hr_officer_marks_left.test.sql — #3291 (owner ruling, 1 Dec 2026): the HR Officer job role marks a person as
-- left, and undoes it (migration 2958). Each boundary: the HR Officer succeeds in their own organisation and is
-- refused on another organisation's person (the RPC never sees that row: 23514 PPL_NOT_FOUND); a role without the
-- right (a Storekeeper, an Engineer with no job role) is refused through the RPC (42501 PPL_FORBIDDEN) and through
-- the archived_at trigger (42501, a Project Manager without the key); a field account keeps the light-account
-- refusal; an Admin keeps the right; the roster effects and the audit line of the restated RPC body survive.
-- MUTATION NOTES (remove the condition tagged in 2958; the named assertion must go red; restore):
--   mut:rr_hr_left_rpc .. 'HR-LEFT-03 a Storekeeper cannot mark a person as left' and 'HR-LEFT-03 an Engineer with no job role cannot'
--   mut:rr_hr_left_trg .. 'HR-LEFT-04 a Project Manager without the key cannot set archived_at' and 'HR-LEFT-05 the HR Officer restores the person'
begin;
create extension if not exists pgtap;
select plan(20);

insert into organizations (id, name, default_currency) values
  ('29580000-0000-0000-0000-00000000000a', 'HR Left Org',      'IDR'),
  ('29580000-0000-0000-0000-00000000000b', 'HR Left Other Org', 'IDR');
insert into auth.users (id, email)
select ('29580000-0000-0000-0000-0000000000' || k)::uuid, 'hrleft-' || k || '@example.com'
  from unnest(array['a1','a2','a3','a4','a5','a7','b1']) k;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('29580000-0000-0000-0000-0000000000a1', '29580000-0000-0000-0000-00000000000a', 'Admin',       'hrleft-a1@example.com', 'Admin',           'active', null),
  ('29580000-0000-0000-0000-0000000000a2', '29580000-0000-0000-0000-00000000000a', 'HR officer', 'hrleft-a2@example.com', 'Engineer',        'active', 'hr_officer'),
  ('29580000-0000-0000-0000-0000000000a3', '29580000-0000-0000-0000-00000000000a', 'Store',      'hrleft-a3@example.com', 'Engineer',        'active', 'storekeeper'),
  ('29580000-0000-0000-0000-0000000000a4', '29580000-0000-0000-0000-00000000000a', 'Engineer',   'hrleft-a4@example.com', 'Engineer',        'active', null),
  ('29580000-0000-0000-0000-0000000000a5', '29580000-0000-0000-0000-00000000000a', 'Field',      'hrleft-a5@example.com', 'Engineer',        'active', 'field_user'),
  ('29580000-0000-0000-0000-0000000000a7', '29580000-0000-0000-0000-00000000000a', 'PM',         'hrleft-a7@example.com', 'Project Manager', 'active', null),
  ('29580000-0000-0000-0000-0000000000b1', '29580000-0000-0000-0000-00000000000b', 'Other admin','hrleft-b1@example.com', 'Admin',           'active', null);
insert into people (id, org_id, code, name) values
  ('29580000-0000-0000-0000-0000000000f1', '29580000-0000-0000-0000-00000000000a', 'W1', 'Worker one'),
  ('29580000-0000-0000-0000-0000000000f2', '29580000-0000-0000-0000-00000000000a', 'W2', 'Worker two'),
  ('29580000-0000-0000-0000-0000000000f3', '29580000-0000-0000-0000-00000000000b', 'W3', 'Other worker');
insert into crews (id, org_id, code, name) values
  ('29580000-0000-0000-0000-0000000000c1', '29580000-0000-0000-0000-00000000000a', 'CR-2958', 'Roster Crew');
-- One running placement for Worker one (started ten days ago, no end): the mark-left must end it the day before.
insert into crew_members (id, org_id, crew_id, worker_id, valid_from, valid_to) values
  ('29580000-0000-0000-0000-0000000000d1', '29580000-0000-0000-0000-00000000000a', '29580000-0000-0000-0000-0000000000c1', '29580000-0000-0000-0000-0000000000f1', current_date - 10, null);

create function pg_temp.err(p_user text, p_sql text) returns text language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"sub":"29580000-0000-0000-0000-0000000000' || p_user || '","role":"authenticated"}', true);
  execute 'set local role authenticated';
  execute p_sql;
  execute 'reset role';
  return 'ok';
exception when others then
  execute 'reset role';
  return sqlstate || ' ' || split_part(sqlerrm, ':', 1);
end $$;

-- ── the rule moved, and only the role test inside each body did ────────────────────────────────────────────────────────────────
select has_function('public', 'person_mark_left', array['uuid', 'date'], 'HR-LEFT-00 the function exists');
select is((select prosecdef from pg_proc where proname = 'person_mark_left'), true, 'HR-LEFT-00 it is security definer');
select ok((select prosrc from pg_proc where proname = 'person_mark_left') like '%perform public.assert_not_light();%',
  'HR-LEFT-00 it keeps the literal light-account assertion');
select ok((select prosrc from pg_proc where proname = 'person_mark_left') like '%perform public.assert_is_active_member();%',
  'HR-LEFT-00 it keeps the literal active-member assertion');
select ok((select prosrc from pg_proc where proname = 'person_mark_left') ~* $re$actor_holds_job_role[[:space:]]*\([[:space:]]*'hr_officer'$re$,
  'HR-LEFT-00 the RPC admits the HR Officer job role');
select ok((select prosrc from pg_proc where proname = 'people_archive_admin_only') ~* $re$actor_holds_job_role[[:space:]]*\([[:space:]]*'hr_officer'$re$,
  'HR-LEFT-00 the archived_at trigger admits the HR Officer job role');

-- ── HR-LEFT-01: the HR Officer marks a person as left in their own organisation ────────────────────────────────────────────────
select is(pg_temp.err('a2', $$select public.person_mark_left('29580000-0000-0000-0000-0000000000f1', current_date)$$),
  'ok', 'HR-LEFT-01 the HR Officer marks a person as left in their own organisation');
select is((select archived_at::date from people where id = '29580000-0000-0000-0000-0000000000f1'), current_date,
  'HR-LEFT-01 the person is former staff from the day given');
select is((select valid_to from crew_members where id = '29580000-0000-0000-0000-0000000000d1'), current_date - 1,
  'HR-LEFT-01 their crew roster ends the day before the leaving day');
select is((select count(*)::int from audit_events
            where action = 'person.left' and org_id = '29580000-0000-0000-0000-00000000000a'
              and entity_id = '29580000-0000-0000-0000-0000000000f1'),
  1, 'HR-LEFT-01 the audit line is kept');

-- ── HR-LEFT-02: another organisation stays out of reach ────────────────────────────────────────────────────────────────────────
select is(pg_temp.err('a2', $$select public.person_mark_left('29580000-0000-0000-0000-0000000000f3', current_date)$$),
  '23514 PPL_NOT_FOUND', 'HR-LEFT-02 the HR Officer cannot mark another organisation''s person as left');
select is(pg_temp.err('b1', $$select public.person_mark_left('29580000-0000-0000-0000-0000000000f3', current_date)$$),
  'ok', 'HR-LEFT-02 that organisation''s Admin keeps the right there');

-- ── HR-LEFT-03: a role without the right is still refused ─────────────────────────────────────────────────────────────────────
select is(pg_temp.err('a3', $$select public.person_mark_left('29580000-0000-0000-0000-0000000000f2', current_date)$$),
  '42501 PPL_FORBIDDEN', 'HR-LEFT-03 a Storekeeper cannot mark a person as left');
select is(pg_temp.err('a4', $$select public.person_mark_left('29580000-0000-0000-0000-0000000000f2', current_date)$$),
  '42501 PPL_FORBIDDEN', 'HR-LEFT-03 an Engineer with no job role cannot mark a person as left');
select is(pg_temp.err('a5', $$select public.person_mark_left('29580000-0000-0000-0000-0000000000f2', current_date)$$),
  '42501 LIGHT_ACCOUNT', 'HR-LEFT-03 a field account keeps the light-account refusal');

-- ── HR-LEFT-04/05: the undo — the HR Officer writes archived_at directly, both directions; other roles still cannot ──────
select is(pg_temp.err('a7', $$update people set archived_at = current_date where code = 'W2'$$),
  '42501 only an Admin or the HR Officer archives a person',
  'HR-LEFT-04 a Project Manager without the key cannot set archived_at');
select is(pg_temp.err('a2', $$update people set archived_at = current_date where code = 'W2'$$),
  'ok', 'HR-LEFT-05 the HR Officer marks a person as left through the register''s own write path');
select is(pg_temp.err('a2', $$update people set archived_at = null where code = 'W2'$$),
  'ok', 'HR-LEFT-05 the HR Officer restores the person (undo follows the same rule)');
select is((select archived_at is null from people where code = 'W2'), true, 'HR-LEFT-05 the restored person is current again');

-- ── HR-LEFT-06: an Admin keeps the right ──────────────────────────────────────────────────────────────────────────────────────
select is(pg_temp.err('a1', $$select public.person_mark_left('29580000-0000-0000-0000-0000000000f2', current_date)$$),
  'ok', 'HR-LEFT-06 an Admin still marks a person as left');

select * from finish();
rollback;
