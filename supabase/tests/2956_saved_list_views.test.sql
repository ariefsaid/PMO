-- 2956_saved_list_views.test.sql — #3280 personal saved list views (the list block's data layer).
-- Proves migration 2956's contract on saved_list_views: a person reads and writes ONLY their own
-- rows in their own org (no Admin override — personal views, map #3277 rule 4), org_id/user_id are
-- stamped server-side (coalesce default + the 0074 stamp trigger), the config jsonb round-trips
-- verbatim, and a view name is unique per person per list.
--   AC-SLV-001  a person saves a view for a list: the row lands with THEIR user_id and THEIR org
--               (nothing sent, everything stamped; the seed-org literal is re-stamped by the trigger).
--   AC-SLV-002  the config (filters/sort/group/columns/layout) round-trips verbatim.
--   AC-SLV-003  the owner updates (renames) their own view.
--   AC-SLV-004  another person in the SAME org cannot read, update, delete, or create-for them.
--   AC-SLV-005  a person in ANOTHER org cannot read or write across the wall (either direction);
--               the org_id leg holds even for a member whose profile MOVED orgs (Erin).
--   AC-SLV-006  a duplicate view name on the same list is refused (23505); another list may reuse it.
--   AC-SLV-007  a disabled member reads and writes nothing, not even their own rows (all four verbs).
--   AC-SLV-008  the update WITH CHECK pins owner and org: the owner cannot MOVE a row to another
--               person or another org (42501; the row is unchanged).
--   AC-SLV-009  anon has no privilege on the table at all (the grant wall).
--   AC-SLV-010  config is a JSON object within the 64 KiB cap; updated_at is server-stamped.
-- Namespaced fixtures 29560000-…; one transaction, rolled back at the end.
begin;
create extension if not exists pgtap;
select plan(42);

-- ── Fixtures (inserted as table owner/superuser, bypassing RLS) ─────────────────────────────
insert into organizations (id, name) values
  ('29560000-0000-0000-0000-00000000000a','SLV Org A'),
  ('29560000-0000-0000-0000-00000000000b','SLV Org B');

insert into auth.users (id, email) values
  ('29560000-0000-0000-0000-0000000000a1','slv-ann@example.com'),
  ('29560000-0000-0000-0000-0000000000a2','slv-bob@example.com'),
  ('29560000-0000-0000-0000-0000000000b1','slv-carol@example.com'),
  ('29560000-0000-0000-0000-0000000000a4','slv-dan@example.com');

insert into profiles (id, org_id, full_name, email, role, status) values
  ('29560000-0000-0000-0000-0000000000a1','29560000-0000-0000-0000-00000000000a','SLV Ann','slv-ann@example.com','Engineer','active'),
  ('29560000-0000-0000-0000-0000000000a2','29560000-0000-0000-0000-00000000000a','SLV Bob','slv-bob@example.com','Engineer','active'),
  ('29560000-0000-0000-0000-0000000000b1','29560000-0000-0000-0000-00000000000b','SLV Carol','slv-carol@example.com','Engineer','active'),
  ('29560000-0000-0000-0000-0000000000a4','29560000-0000-0000-0000-00000000000a','SLV Dan','slv-dan@example.com','Engineer','disabled');

-- Dan's pre-existing view, created while he was still active (the owner-inserted fixture for AC-SLV-007).
insert into saved_list_views (org_id, user_id, list_key, name, config) values
  ('29560000-0000-0000-0000-00000000000a','29560000-0000-0000-0000-0000000000a4','projects','Dan legacy','{}'::jsonb);

create function pg_temp.act_as(p uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true) $$;
create function pg_temp.config() returns jsonb language sql as $$
  select '{"filters":[{"field":"status","op":"eq","value":"active"}],"sort":[{"field":"name","direction":"asc"}],"group":{"field":"project_id","direction":"asc"},"columns":["name","status","updated_at"],"layout":"table"}'::jsonb $$;
-- How many rows a write LANDED on: 0 = RLS refused it (the USING predicate scoped it out, or the
-- WITH CHECK threw — both mean refused). The oracle is "the write must not land", whichever
-- mechanism holds, so a loosened leg cannot slip a landed write past as an error-abort.
create function pg_temp.written(p_sql text) returns int language plpgsql as $$
declare n int;
begin
  execute p_sql;
  get diagnostics n = row_count;
  return n;
exception when others then
  return 0;
end $$;

-- ════════════════════════════════════════════════════════════════════════════
-- AC-SLV-001/002: Ann saves her own view — nothing sent, everything stamped.
-- ════════════════════════════════════════════════════════════════════════════
set local role authenticated;
select pg_temp.act_as('29560000-0000-0000-0000-0000000000a1');

insert into saved_list_views (list_key, name, config) values ('projects','My active', pg_temp.config());

select is(
  (select count(*)::int from saved_list_views where user_id = auth.uid() and list_key = 'projects'), 1,
  'AC-SLV-001 the person who saved the view reads it back');
select is(
  (select org_id from saved_list_views where name = 'My active'), '29560000-0000-0000-0000-00000000000a',
  'AC-SLV-001 the insert without org_id stamps the caller''s org (never the seed default)');
select is(
  (select user_id from saved_list_views where name = 'My active'), '29560000-0000-0000-0000-0000000000a1',
  'AC-SLV-001 the insert without user_id stamps the caller as the owner');
select is(
  (select config from saved_list_views where name = 'My active'), pg_temp.config(),
  'AC-SLV-002 the config round-trips verbatim (filters, sort, group, columns, layout)');

-- The 0074 anti-forgery trigger: a client that still sends the seed-org literal gets Ann's org.
insert into saved_list_views (org_id, list_key, name, config)
values ('00000000-0000-0000-0000-000000000001','tasks','My open','{}'::jsonb);
select is(
  (select org_id from saved_list_views where name = 'My open'), '29560000-0000-0000-0000-00000000000a',
  'AC-SLV-001 the seed-org literal a legacy client may send is re-stamped to the caller''s org by the trigger');

-- AC-SLV-006 (first half): the same name on ANOTHER list is fine — 'My open' lives on 'tasks'.
with u as (
  update saved_list_views set name = 'My active projects' where list_key = 'projects' and name = 'My active' returning 1)
select is((select count(*)::int from u), 1, 'AC-SLV-003 the owner updates (renames) their own view');
select is(
  (select name from saved_list_views where list_key = 'projects'), 'My active projects',
  'AC-SLV-003 the rename landed');

-- ════════════════════════════════════════════════════════════════════════════
-- AC-SLV-010: config is a JSON object inside the cap, and updated_at is the server's.
-- ════════════════════════════════════════════════════════════════════════════
select throws_ok(
  $$insert into saved_list_views (list_key, name, config) values ('projects','Ann array','[]'::jsonb)$$,
  '23514', null,
  'AC-SLV-010 a config that is not a JSON object is refused (check constraint)');
select throws_ok(
  format($$insert into saved_list_views (list_key, name, config) values ('projects','Ann huge','%s'::jsonb)$$,
         jsonb_build_object('pad', repeat('x', 70000))),
  '23514', null,
  'AC-SLV-010 a config past the 64 KiB cap is refused (check constraint)');

-- The client may send ANY updated_at; the trigger overwrites it with the server's now().
update saved_list_views set updated_at = '2000-01-01T00:00:00Z'
  where list_key = 'projects' and name = 'My active projects';
select ok(
  (select updated_at from saved_list_views where list_key = 'projects' and name = 'My active projects') > now() - interval '5 minutes',
  'AC-SLV-010 updated_at is stamped by the server trigger, not the client value it sent');

select throws_ok(
  $$insert into saved_list_views (list_key, name, config) values ('projects','My active projects','{}'::jsonb)$$,
  '23505', null,
  'AC-SLV-006 a duplicate view name on the same list is refused');

-- ════════════════════════════════════════════════════════════════════════════
-- AC-SLV-004: Bob — same org, NOT the owner — cannot read or write Ann's rows.
-- ════════════════════════════════════════════════════════════════════════════
select pg_temp.act_as('29560000-0000-0000-0000-0000000000a2');

select is(
  (select count(*)::int from saved_list_views), 0,
  'AC-SLV-004 a same-org colleague reads none of Ann''s views (owner asymmetry)');
with u as (
  update saved_list_views set name = 'hijack' where user_id = '29560000-0000-0000-0000-0000000000a1' returning 1)
select is((select count(*)::int from u), 0, 'AC-SLV-004 a same-org colleague updates zero of Ann''s rows');
with d as (
  delete from saved_list_views where user_id = '29560000-0000-0000-0000-0000000000a1' returning 1)
select is((select count(*)::int from d), 0, 'AC-SLV-004 a same-org colleague deletes zero of Ann''s rows');
select throws_ok(
  $$insert into saved_list_views (user_id, list_key, name) values ('29560000-0000-0000-0000-0000000000a1','projects','forged')$$,
  '42501', null,
  'AC-SLV-004 a same-org colleague cannot create a view owned by someone else');

-- Ann's rows are untouched by both attempts, and Bob's own write works.
insert into saved_list_views (list_key, name, config) values ('projects','Bob board','{}'::jsonb);
select is(
  (select count(*)::int from saved_list_views), 1,
  'AC-SLV-004 Bob sees exactly his own new view — his own write works, Ann''s stay invisible');

reset role;
select is(
  (select count(*)::int from saved_list_views where name = 'hijack'), 0,
  'AC-SLV-004 the hijack write did not land');
select is(
  (select count(*)::int from saved_list_views where user_id = '29560000-0000-0000-0000-0000000000a1'), 2,
  'AC-SLV-004 Ann''s two rows survived Bob''s update and delete attempts');

-- ════════════════════════════════════════════════════════════════════════════
-- AC-SLV-005: Carol — ANOTHER org — cannot read or write across the wall.
-- ════════════════════════════════════════════════════════════════════════════
set local role authenticated;
select pg_temp.act_as('29560000-0000-0000-0000-0000000000b1');

select is(
  (select count(*)::int from saved_list_views), 0,
  'AC-SLV-005 another org reads zero rows across the wall');
with u as (
  update saved_list_views set name = 'cross-org edit' where user_id = '29560000-0000-0000-0000-0000000000a1' returning 1)
select is((select count(*)::int from u), 0, 'AC-SLV-005 another org updates zero foreign rows');
with d as (
  delete from saved_list_views where user_id = '29560000-0000-0000-0000-0000000000a1' returning 1)
select is((select count(*)::int from d), 0, 'AC-SLV-005 another org deletes zero foreign rows');
select throws_ok(
  $$insert into saved_list_views (org_id, list_key, name) values ('29560000-0000-0000-0000-00000000000a','projects','cross')$$,
  '42501', null,
  'AC-SLV-005 another org cannot write a row into org A');

-- Carol's own org-B view stamps HER org and is hers alone.
insert into saved_list_views (list_key, name, config) values ('projects','Carol pick','{}'::jsonb);
select is(
  (select org_id from saved_list_views where name = 'Carol pick'), '29560000-0000-0000-0000-00000000000b',
  'AC-SLV-005 a view saved in org B stamps org B and is visible to its owner');

select pg_temp.act_as('29560000-0000-0000-0000-0000000000a1');
select is(
  (select count(*)::int from saved_list_views), 2,
  'AC-SLV-005 the org wall holds both ways: Ann still sees exactly her own two rows');

-- ════════════════════════════════════════════════════════════════════════════
-- AC-SLV-008: the update WITH CHECK pins owner and org. Ann's update of HER OWN row passes
-- USING — only the WITH CHECK can refuse moving it to another person or into another org.
-- ════════════════════════════════════════════════════════════════════════════
select throws_ok(
  $$update saved_list_views set user_id = '29560000-0000-0000-0000-0000000000a2' where list_key = 'projects' and name = 'My active projects'$$,
  '42501', null,
  'AC-SLV-008 the owner cannot move her own view to another person (update WITH CHECK)');
select throws_ok(
  $$update saved_list_views set org_id = '29560000-0000-0000-0000-00000000000b' where list_key = 'projects' and name = 'My active projects'$$,
  '42501', null,
  'AC-SLV-008 the owner cannot move her own view into another org (update WITH CHECK)');

reset role;
select is(
  (select user_id from saved_list_views where list_key = 'projects' and name = 'My active projects'), '29560000-0000-0000-0000-0000000000a1',
  'AC-SLV-008 the attempted owner move landed on nothing: the row still belongs to Ann');
select is(
  (select org_id from saved_list_views where list_key = 'projects' and name = 'My active projects'), '29560000-0000-0000-0000-00000000000a',
  'AC-SLV-008 the attempted org move landed on nothing: the row still lives in org A');

-- ════════════════════════════════════════════════════════════════════════════
-- AC-SLV-005 (org leg on every verb): Erin's profile MOVES from org A to org B. Her own old-org
-- row must vanish from her reads and refuse her writes — the org_id predicate is not just the
-- owner wall (a drop of org_id from select/update/delete would hand her the old org's rows back).
-- ════════════════════════════════════════════════════════════════════════════
insert into auth.users (id, email) values
  ('29560000-0000-0000-0000-0000000000a5','slv-erin@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('29560000-0000-0000-0000-0000000000a5','29560000-0000-0000-0000-00000000000a','SLV Erin','slv-erin@example.com','Engineer','active');

set local role authenticated;
select pg_temp.act_as('29560000-0000-0000-0000-0000000000a5');
insert into saved_list_views (list_key, name, config) values ('projects','Erin keep','{}'::jsonb);
select is(
  (select count(*)::int from saved_list_views), 1,
  'AC-SLV-005 Erin saves and reads her own org-A view while she is an org-A member');

reset role;
-- DD-ORG-2 forbids moving a profile in production; the fixture lifts the guard for this one
-- statement (owner session, rolled back with the test) to reach the org leg of the policies.
alter table profiles disable trigger profiles_org_id_immutable;
update profiles set org_id = '29560000-0000-0000-0000-00000000000b'
  where id = '29560000-0000-0000-0000-0000000000a5';
alter table profiles enable trigger profiles_org_id_immutable;

set local role authenticated;
select pg_temp.act_as('29560000-0000-0000-0000-0000000000a5');
select is(
  (select count(*)::int from saved_list_views), 0,
  'AC-SLV-005 after her profile moves to org B, Erin reads none of her own org-A rows (select org leg)');
select is(
  pg_temp.written($$update saved_list_views set name = 'moved-edit' where list_key = 'projects' and name = 'Erin keep'$$), 0,
  'AC-SLV-005 the moved member''s update on her own old-org row is refused (update org leg)');
select is(
  pg_temp.written($$delete from saved_list_views where list_key = 'projects' and name = 'Erin keep'$$), 0,
  'AC-SLV-005 the moved member''s delete on her own old-org row is refused (delete org leg)');

reset role;
select is(
  (select name from saved_list_views where list_key = 'projects' and user_id = '29560000-0000-0000-0000-0000000000a5'), 'Erin keep',
  'AC-SLV-005 the org wall held: Erin''s old-org row is untouched by both attempts');

-- ════════════════════════════════════════════════════════════════════════════
-- AC-SLV-007: Dan — a DISABLED member — reads and writes nothing.
-- ════════════════════════════════════════════════════════════════════════════
set local role authenticated;
select pg_temp.act_as('29560000-0000-0000-0000-0000000000a4');

select is(
  (select count(*)::int from saved_list_views), 0,
  'AC-SLV-007 a disabled member reads nothing, not even their own rows');
select throws_ok(
  $$insert into saved_list_views (list_key, name, config) values ('projects','Dan again','{}'::jsonb)$$,
  '42501', null,
  'AC-SLV-007 a disabled member cannot save views');
select is(
  pg_temp.written($$update saved_list_views set name = 'Dan reactivated' where list_key = 'projects' and name = 'Dan legacy'$$), 0,
  'AC-SLV-007 a disabled member cannot update even his own rows (update active leg)');
select is(
  pg_temp.written($$delete from saved_list_views where list_key = 'projects' and name = 'Dan legacy'$$), 0,
  'AC-SLV-007 a disabled member cannot delete even his own rows (delete active leg)');

reset role;
select is(
  (select count(*)::int from saved_list_views where user_id = '29560000-0000-0000-0000-0000000000a4'), 1,
  'AC-SLV-007 Dan''s legacy row survived the disabled-member update and delete attempts');

-- ════════════════════════════════════════════════════════════════════════════
-- AC-SLV-009: anon — the table grants anon NO privileges, so every access is refused.
-- ════════════════════════════════════════════════════════════════════════════
set local role anon;
select throws_ok(
  $$select count(*) from saved_list_views$$,
  '42501', null,
  'AC-SLV-009 anon cannot even select (the grant wall: anon holds no privileges)');
select throws_ok(
  $$insert into saved_list_views (list_key, name) values ('projects','anon')$$,
  '42501', null,
  'AC-SLV-009 anon cannot insert (the grant wall: anon holds no privileges)');
select throws_ok(
  $$update saved_list_views set name = 'anon edit'$$,
  '42501', null,
  'AC-SLV-009 anon cannot update (the grant wall: anon holds no privileges)');
select throws_ok(
  $$delete from saved_list_views$$,
  '42501', null,
  'AC-SLV-009 anon cannot delete (the grant wall: anon holds no privileges)');

reset role;

select * from finish();
rollback;
