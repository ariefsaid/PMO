-- 3183_work_order_name_type_after_issue.test.sql: the short name and the type of a work order AFTER issue (#3952 follow-up).
-- Function under test: set_work_order_type_short_name, migration 3183_work_order_types_and_line_columns.sql (unchanged).
-- Proves: an issued, a closed and a cancelled work order accept both values, each change is one history entry with the old and the
-- new value, and the frozen body stays equal. A person without the right, a light account, another organisation, an archived type
-- and a type of another organisation are refused, and then nothing changes.
begin;
create extension if not exists pgtap;
select plan(40);

insert into organizations (id, name, default_currency, built_in_roles_enabled) values
  ('31831000-0000-0000-0000-00000000000a', 'WNT Org',       'IDR', true),
  ('31831000-0000-0000-0000-00000000000b', 'WNT Other Org', 'IDR', false);
insert into auth.users (id, email)
select ('31831000-0000-0000-0000-0000000000' || k)::uuid, 'wnt-' || k || '@example.com' from unnest(array['a1','a2','a3','a4','a5','a6','a7','a8','b1']) k;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('31831000-0000-0000-0000-0000000000a1', '31831000-0000-0000-0000-00000000000a', 'WNT Admin',    'wnt-a1@example.com', 'Admin', 'active', null),
  ('31831000-0000-0000-0000-0000000000a2', '31831000-0000-0000-0000-00000000000a', 'WNT Exec',     'wnt-a2@example.com', 'Executive', 'active', null),
  ('31831000-0000-0000-0000-0000000000a3', '31831000-0000-0000-0000-00000000000a', 'WNT PM',       'wnt-a3@example.com', 'Project Manager', 'active', null),
  ('31831000-0000-0000-0000-0000000000a4', '31831000-0000-0000-0000-00000000000a', 'WNT Engineer', 'wnt-a4@example.com', 'Engineer', 'active', null),
  ('31831000-0000-0000-0000-0000000000a5', '31831000-0000-0000-0000-00000000000a', 'WNT Finance',  'wnt-a5@example.com', 'Finance', 'active', null),
  ('31831000-0000-0000-0000-0000000000a6', '31831000-0000-0000-0000-00000000000a', 'WNT Field',    'wnt-a6@example.com', 'Engineer', 'active', 'field_user'),
  ('31831000-0000-0000-0000-0000000000a7', '31831000-0000-0000-0000-00000000000a', 'WNT Eng job',  'wnt-a7@example.com', 'Engineer', 'active', 'engineer'),
  ('31831000-0000-0000-0000-0000000000a8', '31831000-0000-0000-0000-00000000000a', 'WNT Lead eng', 'wnt-a8@example.com', 'Engineer', 'active', 'lead_engineer'),
  ('31831000-0000-0000-0000-0000000000b1', '31831000-0000-0000-0000-00000000000b', 'WNT XOrg',     'wnt-b1@example.com', 'Admin', 'active', null);
insert into projects (id, org_id, name, status, project_manager_id) values
  ('31831000-0000-0000-0000-0000000000d1', '31831000-0000-0000-0000-00000000000a', 'WNT Site', 'Ongoing Project', '31831000-0000-0000-0000-0000000000a3');
insert into work_orders (id, org_id, project_id, title, status, wo_number, order_value, tax_treatment, tax_amount, order_date, start_date, end_date, issued_at, closed_at, cancelled_at) values
  ('31831000-0000-0000-0000-000000000401', '31831000-0000-0000-0000-00000000000a', '31831000-0000-0000-0000-0000000000d1', 'WNT issued',    'Issued',    'WNT-1', 500, 'exclusive', 55, date '2026-01-02', date '2026-01-05', date '2026-03-31', now(), null, null),
  ('31831000-0000-0000-0000-000000000402', '31831000-0000-0000-0000-00000000000a', '31831000-0000-0000-0000-0000000000d1', 'WNT closed',    'Closed',    'WNT-2', 600, 'exclusive', 66, date '2026-01-02', date '2026-01-05', date '2026-03-31', now(), now(), null),
  ('31831000-0000-0000-0000-000000000403', '31831000-0000-0000-0000-00000000000a', '31831000-0000-0000-0000-0000000000d1', 'WNT cancelled', 'Cancelled', 'WNT-3', 700, 'exclusive', 77, date '2026-01-02', date '2026-01-05', date '2026-03-31', now(), null, now());
insert into work_order_types (id, org_id, label, archived_at) values
  ('31831000-0000-0000-0000-000000000501', '31831000-0000-0000-0000-00000000000a', 'WNT Fabrication', null),
  ('31831000-0000-0000-0000-000000000502', '31831000-0000-0000-0000-00000000000a', 'WNT Retired type', now()),
  ('31831000-0000-0000-0000-000000000503', '31831000-0000-0000-0000-00000000000a', 'WNT Civil works', null),
  ('31831000-0000-0000-0000-000000000509', '31831000-0000-0000-0000-00000000000b', 'WNT Other org type', null);

create or replace function pg_temp.act_as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
-- Everything of the three rows but the two values (and the time of the last write).
create temp view wnt_body as
  select w.id, to_jsonb(w) - 'short_name' - 'work_order_type_id' - 'updated_at' as body
    from public.work_orders w where w.org_id = '31831000-0000-0000-0000-00000000000a';
create temp table wnt_body_before as select * from wnt_body;

-- ── accepted at each status, in one history entry ───────────────────────────────────────────────────
set local role authenticated;
select pg_temp.act_as('31831000-0000-0000-0000-0000000000a3');
select lives_ok($$ select public.set_work_order_type_short_name('31831000-0000-0000-0000-000000000401', '31831000-0000-0000-0000-000000000501', 'WNT one') $$, 'an issued work order accepts a short name and a type');
select lives_ok($$ select public.set_work_order_type_short_name('31831000-0000-0000-0000-000000000402', '31831000-0000-0000-0000-000000000501', 'WNT two') $$, 'a closed work order accepts a short name and a type');
select lives_ok($$ select public.set_work_order_type_short_name('31831000-0000-0000-0000-000000000403', '31831000-0000-0000-0000-000000000501', 'WNT three') $$, 'a cancelled work order accepts a short name and a type');
reset role;
select is((select status::text || '/' || short_name || '/' || work_order_type_id from work_orders where id = '31831000-0000-0000-0000-000000000401'),
  'Issued/WNT one/31831000-0000-0000-0000-000000000501', 'the issued work order stores both');
select is((select status::text || '/' || short_name || '/' || work_order_type_id from work_orders where id = '31831000-0000-0000-0000-000000000402'),
  'Closed/WNT two/31831000-0000-0000-0000-000000000501', 'the closed work order stores both');
select is((select status::text || '/' || short_name || '/' || work_order_type_id from work_orders where id = '31831000-0000-0000-0000-000000000403'),
  'Cancelled/WNT three/31831000-0000-0000-0000-000000000501', 'the cancelled work order stores both');
select is((select jsonb_agg(r.changes) from record_changes r where r.entity_type = 'work_order' and r.op = 'update' and r.entity_id = '31831000-0000-0000-0000-000000000401'),
  '[{"short_name":{"old":null,"new":"WNT one"},"work_order_type_id":{"old":null,"new":"31831000-0000-0000-0000-000000000501"}}]'::jsonb, 'the issued work order has one history entry with the old and the new value of both');
select is((select jsonb_agg(r.changes) from record_changes r where r.entity_type = 'work_order' and r.op = 'update' and r.entity_id = '31831000-0000-0000-0000-000000000402'),
  '[{"short_name":{"old":null,"new":"WNT two"},"work_order_type_id":{"old":null,"new":"31831000-0000-0000-0000-000000000501"}}]'::jsonb, 'the closed work order has one history entry with the old and the new value of both');
select is((select jsonb_agg(r.changes) from record_changes r where r.entity_type = 'work_order' and r.op = 'update' and r.entity_id = '31831000-0000-0000-0000-000000000403'),
  '[{"short_name":{"old":null,"new":"WNT three"},"work_order_type_id":{"old":null,"new":"31831000-0000-0000-0000-000000000501"}}]'::jsonb, 'the cancelled work order has one history entry with the old and the new value of both');
select is((select count(*)::int from record_changes r where r.op = 'update' and r.actor_id = '31831000-0000-0000-0000-0000000000a3' and r.entity_id::text like '31831000-0000-0000-0000-00000000040%'),
  3, 'the history names the person who made each change');

-- ── the other people with the right, one value at a time ────────────────────────────────────────────
set local role authenticated;
select pg_temp.act_as('31831000-0000-0000-0000-0000000000a7');
select lives_ok($$ select public.set_work_order_type_short_name('31831000-0000-0000-0000-000000000402', null, 'WNT two b', false, true) $$, 'a holder of the engineer job role renames a closed work order');
select is((select h.changes from public.list_record_history('work_order', '31831000-0000-0000-0000-000000000402') h where h.source = 'change' and h.changes ? 'short_name' and h.changes -> 'short_name' ->> 'old' = 'WNT two'),
  '{"short_name":{"old":"WNT two","new":"WNT two b"}}'::jsonb, 'that person reads the old and the new name in the history, and the type is not in the entry');
select pg_temp.act_as('31831000-0000-0000-0000-0000000000a8');
select lives_ok($$ select public.set_work_order_type_short_name('31831000-0000-0000-0000-000000000401', null, 'WNT one b', false, true) $$, 'a lead engineer renames an issued work order');
select pg_temp.act_as('31831000-0000-0000-0000-0000000000a1');
select lives_ok($$ select public.set_work_order_type_short_name('31831000-0000-0000-0000-000000000403', '31831000-0000-0000-0000-000000000503', null, true, false) $$, 'an Admin changes the type of a cancelled work order');
select pg_temp.act_as('31831000-0000-0000-0000-0000000000a2');
select lives_ok($$ select public.set_work_order_type_short_name('31831000-0000-0000-0000-000000000402', '31831000-0000-0000-0000-000000000503', null, true, false) $$, 'an Executive changes the type of a closed work order');
select pg_temp.act_as('31831000-0000-0000-0000-0000000000a5');
select lives_ok($$ select public.set_work_order_type_short_name('31831000-0000-0000-0000-000000000401', null, null, true, false) $$, 'a Finance member clears the type of an issued work order');
reset role;
select is((select jsonb_agg(w.short_name || '/' || coalesce(y.label, 'none') order by w.wo_number) from work_orders w left join work_order_types y on y.id = w.work_order_type_id where w.org_id = '31831000-0000-0000-0000-00000000000a'),
  '["WNT one b/none","WNT two b/WNT Civil works","WNT three/WNT Civil works"]'::jsonb, 'each call changed only the value it named');
-- mut:wnt_body — let the function write any other column and this goes red.
select is((select count(*)::int from wnt_body n join wnt_body_before o using (id) where n.body = o.body), 3, 'status, title, value, dates, tax and every other column stay equal on all three');

-- ── refused, and nothing changes ────────────────────────────────────────────────────────────────────
update work_order_types set archived_at = now() where id = '31831000-0000-0000-0000-000000000503';
create temp table wnt_rows_before as select w.id, to_jsonb(w) as row_now from work_orders w where w.org_id = '31831000-0000-0000-0000-00000000000a';
create temp table wnt_history_before as select count(*)::int as n from record_changes where entity_type = 'work_order' and org_id = '31831000-0000-0000-0000-00000000000a';
set local role authenticated;
select pg_temp.act_as('31831000-0000-0000-0000-0000000000a4');
select throws_ok(format($$ select public.set_work_order_type_short_name('31831000-0000-0000-0000-00000000040%s', '31831000-0000-0000-0000-000000000501', 'No right') $$, n),
  '42501', 'only an Admin, Executive, Project Manager or Finance member can set a work order''s type or short name', 'a person without the right is refused on work order ' || n) from generate_series(1, 3) n;
select pg_temp.act_as('31831000-0000-0000-0000-0000000000a6');
select throws_ok(format($$ select public.set_work_order_type_short_name('31831000-0000-0000-0000-00000000040%s', '31831000-0000-0000-0000-000000000501', 'Light') $$, n),
  '42501', 'LIGHT_ACCOUNT: this account has one phone home screen and cannot read this', 'a light account is refused on work order ' || n) from generate_series(1, 3) n;
select pg_temp.act_as('31831000-0000-0000-0000-0000000000b1');
select throws_ok(format($$ select public.set_work_order_type_short_name('31831000-0000-0000-0000-00000000040%s', null, 'Other org') $$, n),
  'P0002', 'work order not found', 'an Admin of another organisation is refused on work order ' || n) from generate_series(1, 3) n;
select pg_temp.act_as('31831000-0000-0000-0000-0000000000a3');
select throws_ok(format($$ select public.set_work_order_type_short_name('31831000-0000-0000-0000-00000000040%s', '31831000-0000-0000-0000-000000000502', 'Archived') $$, n),
  '23514', 'WO_TYPE_ARCHIVED: the work order type is archived', 'an archived type is refused on work order ' || n || ', the name sent with it too') from generate_series(1, 3) n;
select throws_ok(format($$ select public.set_work_order_type_short_name('31831000-0000-0000-0000-00000000040%s', '31831000-0000-0000-0000-000000000509', 'Foreign') $$, n),
  '23503', null, 'a type of another organisation is refused on work order ' || n || ', the name sent with it too') from generate_series(1, 3) n;
select throws_ok($$ select public.set_work_order_type_short_name('31831000-0000-0000-0000-000000000402', null, repeat('x', 41), false, true) $$,
  '23514', 'WO_SHORT_NAME_LIMIT: a short name has at most 40 characters', 'a name of 41 characters is refused on a closed work order');
reset role;
select is((select count(*)::int from work_orders w join wnt_rows_before b using (id) where to_jsonb(w) = b.row_now), 3, 'after every refusal the three work orders are as they were');
select is((select count(*)::int from record_changes where entity_type = 'work_order' and org_id = '31831000-0000-0000-0000-00000000000a'), (select n from wnt_history_before), 'a refusal leaves no history entry');

-- ── an archived type in use stays ───────────────────────────────────────────────────────────────────
set local role authenticated;
select pg_temp.act_as('31831000-0000-0000-0000-0000000000a3');
select lives_ok($$ select public.set_work_order_type_short_name('31831000-0000-0000-0000-000000000402', null, 'WNT two c', false, true) $$, 'a closed work order whose type was archived since can still be renamed');
reset role;
select is((select short_name || '/' || work_order_type_id from work_orders where id = '31831000-0000-0000-0000-000000000402'),
  'WNT two c/31831000-0000-0000-0000-000000000503', 'and it keeps that type');
-- The entries of this work order in the order they were made.
select is((select jsonb_agg(r.changes order by r.seq) -> -1 from record_changes r where r.op = 'update' and r.entity_type = 'work_order' and r.entity_id = '31831000-0000-0000-0000-000000000402'),
  '{"short_name":{"old":"WNT two b","new":"WNT two c"}}'::jsonb, 'the last entry has the old and the new name only');
select is((select count(*)::int from record_changes r where r.op = 'update' and r.entity_type = 'work_order' and r.entity_id = '31831000-0000-0000-0000-000000000402'),
  4, 'each accepted change of the closed work order is one entry');

select * from finish();
rollback;
