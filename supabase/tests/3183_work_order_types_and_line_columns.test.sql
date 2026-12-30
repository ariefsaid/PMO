-- 3183_work_order_types_and_line_columns.test.sql: the work order type list, the work order short name and type, and the
-- organisation's extra line columns (#3952, daily sales story 3, part a). Migration under test: 3183_work_order_types_and_line_columns.sql.
-- Proves: Admin-only writes, member reads, organisation isolation, the 12-column, 40-character and choice limits, the fixed kind,
-- the archive rules, and that empty values stay valid.
begin;
create extension if not exists pgtap;
select plan(58);

insert into organizations (id, name, default_currency, built_in_roles_enabled) values
  ('31830000-0000-0000-0000-00000000000a', 'WTC Org',       'IDR', true),
  ('31830000-0000-0000-0000-00000000000b', 'WTC Other Org', 'IDR', false);
insert into auth.users (id, email)
select ('31830000-0000-0000-0000-0000000000' || k)::uuid, 'wtc-' || k || '@example.com' from unnest(array['a1','a3','a4','a6','a7','b1']) k;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('31830000-0000-0000-0000-0000000000a1', '31830000-0000-0000-0000-00000000000a', 'WTC Admin',    'wtc-a1@example.com', 'Admin', 'active', null),
  ('31830000-0000-0000-0000-0000000000a3', '31830000-0000-0000-0000-00000000000a', 'WTC PM',       'wtc-a3@example.com', 'Project Manager', 'active', null),
  ('31830000-0000-0000-0000-0000000000a4', '31830000-0000-0000-0000-00000000000a', 'WTC Engineer', 'wtc-a4@example.com', 'Engineer', 'active', null),
  ('31830000-0000-0000-0000-0000000000a7', '31830000-0000-0000-0000-00000000000a', 'WTC Eng job', 'wtc-a7@example.com', 'Engineer', 'active', 'engineer'),
  ('31830000-0000-0000-0000-0000000000a6', '31830000-0000-0000-0000-00000000000a', 'WTC Field',    'wtc-a6@example.com', 'Engineer', 'active', 'field_user'),
  ('31830000-0000-0000-0000-0000000000b1', '31830000-0000-0000-0000-00000000000b', 'WTC XOrg',     'wtc-b1@example.com', 'Admin', 'active', null);
insert into projects (id, org_id, name, status, project_manager_id) values
  ('31830000-0000-0000-0000-0000000000d1', '31830000-0000-0000-0000-00000000000a', 'WTC Site', 'Ongoing Project', '31830000-0000-0000-0000-0000000000a3');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('31830000-0000-0000-0000-000000000401', '31830000-0000-0000-0000-00000000000a', '31830000-0000-0000-0000-0000000000d1', 'WTC WO one', 'Draft', 0, 'exclusive', 0),
  ('31830000-0000-0000-0000-000000000402', '31830000-0000-0000-0000-00000000000a', '31830000-0000-0000-0000-0000000000d1', 'WTC WO two', 'Draft', 0, 'exclusive', 0);
insert into work_order_types (id, org_id, label, archived_at) values
  ('31830000-0000-0000-0000-000000000501', '31830000-0000-0000-0000-00000000000a', 'Fabrication', null),
  ('31830000-0000-0000-0000-000000000502', '31830000-0000-0000-0000-00000000000a', 'Retired type', now()),
  ('31830000-0000-0000-0000-000000000509', '31830000-0000-0000-0000-00000000000b', 'Other org type', null);
insert into dsr_line_columns (id, org_id, label, kind, options) values
  ('31830000-0000-0000-0000-000000000601', '31830000-0000-0000-0000-00000000000a', 'Weld diameter (inch)', 'number', null),
  ('31830000-0000-0000-0000-000000000609', '31830000-0000-0000-0000-00000000000b', 'Other org column', 'text', null);

create or replace function pg_temp.act_as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
create or replace function pg_temp.changed(p_sql text) returns integer language plpgsql as $$
declare n integer; begin execute p_sql; get diagnostics n = row_count; return n; end $$;
set local role authenticated;

-- ── work order types: Admin writes, members read ────────────────────────────────────────────────────
select pg_temp.act_as('31830000-0000-0000-0000-0000000000a3');
select throws_ok($$ insert into public.work_order_types (label) values ('Civil') $$,
  '42501', 'new row violates row-level security policy for table "work_order_types"', 'a Project Manager cannot add a type');
select pg_temp.act_as('31830000-0000-0000-0000-0000000000a4');
select throws_ok($$ insert into public.work_order_types (label) values ('Civil') $$,
  '42501', 'new row violates row-level security policy for table "work_order_types"', 'an Engineer cannot add a type');
select is((select count(*)::int from public.work_order_types), 2, 'a member reads the organisation''s types, none of another organisation''s');
select pg_temp.act_as('31830000-0000-0000-0000-0000000000a1');
select lives_ok($$ insert into public.work_order_types (label) values ('Civil') $$, 'an Admin adds a type');
select is((select org_id from public.work_order_types where label = 'Civil'), '31830000-0000-0000-0000-00000000000a'::uuid, 'the organisation is stamped from the session');
select throws_ok($$ insert into public.work_order_types (label) values ('  civil ') $$,
  '23505', null, 'the same label with other case and spaces is refused');
select lives_ok($$ update public.work_order_types set label = 'Civil works' where label = 'Civil' $$, 'an Admin renames a type');
select lives_ok($$ update public.work_order_types set archived_at = now() where label = 'Civil works' $$, 'an Admin archives a type');
select throws_ok($$ delete from public.work_order_types where label = 'Civil works' $$, '42501', null, 'a type cannot be deleted');
select pg_temp.act_as('31830000-0000-0000-0000-0000000000a3');
select is(pg_temp.changed($q$ update public.work_order_types set label = 'Hijack' where id = '31830000-0000-0000-0000-000000000501' $q$),
  0, 'a Project Manager''s rename changes no row');
select pg_temp.act_as('31830000-0000-0000-0000-0000000000b1');
select is((select count(*)::int from public.work_order_types), 1, 'the other organisation reads only its own type');
select is(pg_temp.changed($q$ update public.work_order_types set archived_at = now() where id = '31830000-0000-0000-0000-000000000501' $q$),
  0, 'an Admin of the other organisation cannot change this organisation''s type');
select pg_temp.act_as('31830000-0000-0000-0000-0000000000a6');
select is((select count(*)::int from public.work_order_types), 0, 'a field account reads no type');

-- ── work orders: short name and type ────────────────────────────────────────────────────────────────
select pg_temp.act_as('31830000-0000-0000-0000-0000000000a3');
select lives_ok($$ select public.set_work_order_type_short_name('31830000-0000-0000-0000-000000000401', '31830000-0000-0000-0000-000000000501', 'Jetty fab') $$,
  'a Project Manager sets the type and the short name');
select is((select short_name || '/' || work_order_type_id from public.work_orders where id = '31830000-0000-0000-0000-000000000401'),
  'Jetty fab/31830000-0000-0000-0000-000000000501', 'both are stored');
select is((select short_name is null and work_order_type_id is null from public.work_orders where id = '31830000-0000-0000-0000-000000000402'),
  true, 'a work order with neither value is valid');
select lives_ok($$ select public.set_work_order_type_short_name('31830000-0000-0000-0000-000000000401', null, repeat('x', 40), false, true) $$,
  'a short name of 40 characters is accepted');
select throws_ok($$ select public.set_work_order_type_short_name('31830000-0000-0000-0000-000000000401', null, repeat('x', 41), false, true) $$,
  '23514', 'WO_SHORT_NAME_LIMIT: a short name has at most 40 characters', 'a short name of 41 characters is refused and the limit is named');
select is((select work_order_type_id from public.work_orders where id = '31830000-0000-0000-0000-000000000401'),
  '31830000-0000-0000-0000-000000000501'::uuid, 'setting only the short name leaves the type alone');
select lives_ok($$ select public.set_work_order_type_short_name('31830000-0000-0000-0000-000000000401', null, '   ', false, true) $$, 'a blank short name is accepted');
select is((select short_name is null from public.work_orders where id = '31830000-0000-0000-0000-000000000401'), true, 'a blank short name is stored as none');
select throws_ok($$ update public.work_orders set short_name = 'direct' where id = '31830000-0000-0000-0000-000000000401' $$,
  '42501', null, 'the short name cannot be written by a direct update');
select throws_ok($$ update public.work_orders set work_order_type_id = '31830000-0000-0000-0000-000000000501' where id = '31830000-0000-0000-0000-000000000402' $$,
  '42501', null, 'the type cannot be written by a direct update');
select throws_ok($$ select public.set_work_order_type_short_name('31830000-0000-0000-0000-000000000402', '31830000-0000-0000-0000-000000000502', null, true, false) $$,
  '23514', 'WO_TYPE_ARCHIVED: the work order type is archived', 'an archived type cannot be newly named');
select throws_ok($$ select public.set_work_order_type_short_name('31830000-0000-0000-0000-000000000402', '31830000-0000-0000-0000-000000000509', null, true, false) $$,
  '23503', null, 'a type of another organisation cannot be named');
-- a type in use is archived: the work order keeps it, and an unrelated edit still saves
reset role;
update work_order_types set archived_at = now() where id = '31830000-0000-0000-0000-000000000501';
set local role authenticated;
select pg_temp.act_as('31830000-0000-0000-0000-0000000000a3');
select is((select work_order_type_id from public.work_orders where id = '31830000-0000-0000-0000-000000000401'),
  '31830000-0000-0000-0000-000000000501'::uuid, 'a work order keeps its archived type');
select lives_ok($$ update public.work_orders set title = 'WTC WO one renamed' where id = '31830000-0000-0000-0000-000000000401' $$, 'an unrelated edit still saves');
select lives_ok($$ select public.set_work_order_type_short_name('31830000-0000-0000-0000-000000000401', '31830000-0000-0000-0000-000000000501', 'Kept', true, true) $$,
  'saving the work order with its unchanged archived type still works');
select pg_temp.act_as('31830000-0000-0000-0000-0000000000a4');
select throws_ok($$ select public.set_work_order_type_short_name('31830000-0000-0000-0000-000000000402', null, 'Eng', false, true) $$,
  '42501', null, 'an Engineer-level person without the engineer job role cannot set the short name');
select pg_temp.act_as('31830000-0000-0000-0000-0000000000a7');
select lives_ok($$ select public.set_work_order_type_short_name('31830000-0000-0000-0000-000000000402', null, 'Eng job', false, true) $$,
  'a person who holds the engineer job role sets the short name, as for area and group');
reset role;
select is((select short_name from public.work_orders where id = '31830000-0000-0000-0000-000000000402'), 'Eng job', 'the engineer job role''s short name is stored');
set local role authenticated;
select pg_temp.act_as('31830000-0000-0000-0000-0000000000a6');
select throws_ok($$ select public.set_work_order_type_short_name('31830000-0000-0000-0000-000000000402', null, 'Field', false, true) $$,
  '42501', null, 'a field account cannot set the short name');
select pg_temp.act_as('31830000-0000-0000-0000-0000000000b1');
select throws_ok($$ select public.set_work_order_type_short_name('31830000-0000-0000-0000-000000000402', null, 'Other', false, true) $$,
  'P0002', 'work order not found', 'an Admin of another organisation cannot reach this organisation''s work order');

-- ── organisation columns ─────────────────────────────────────────────────────────────────────────────
select pg_temp.act_as('31830000-0000-0000-0000-0000000000a3');
select throws_ok($$ insert into public.dsr_line_columns (label, kind) values ('Pipe class', 'text') $$,
  '42501', 'new row violates row-level security policy for table "dsr_line_columns"', 'a Project Manager cannot add a column');
select pg_temp.act_as('31830000-0000-0000-0000-0000000000a4');
select throws_ok($$ insert into public.dsr_line_columns (label, kind) values ('Pipe class', 'text') $$,
  '42501', 'new row violates row-level security policy for table "dsr_line_columns"', 'an Engineer cannot add a column by a direct data request');
select is((select count(*)::int from public.dsr_line_columns), 1, 'a member reads the organisation''s columns, none of another organisation''s');
select pg_temp.act_as('31830000-0000-0000-0000-0000000000a1');
select lives_ok($$ insert into public.dsr_line_columns (label, kind) values ('Pipe class', 'text') $$, 'an Admin adds a text column');
select lives_ok($$ insert into public.dsr_line_columns (label, kind, options, sort_order) values ('Joint type', 'choice', '["Butt","Socket"]', 2) $$, 'an Admin adds a choice column');
select is((select org_id from public.dsr_line_columns where label = 'Joint type'), '31830000-0000-0000-0000-00000000000a'::uuid, 'the column''s organisation is stamped from the session');
select throws_ok($$ insert into public.dsr_line_columns (label, kind) values ('Bad choice', 'choice') $$, '23514', null, 'a choice column without choices is refused');
select throws_ok($$ insert into public.dsr_line_columns (label, kind, options) values ('Bad text', 'text', '["a"]') $$, '23514', null, 'a text column with choices is refused');
select throws_ok($$ insert into public.dsr_line_columns (label, kind, options) values ('Dup choice', 'choice', '["a"," A "]') $$,
  '23514', 'DSR_COLUMN_OPTIONS: a choice appears twice in the list', 'a repeated choice is refused');
select throws_ok($$ insert into public.dsr_line_columns (label, kind, options) values ('Num choice', 'choice', '[1]') $$,
  '23514', 'DSR_COLUMN_OPTIONS: each choice is a text of 1 to 80 characters', 'a choice that is not text is refused');
select throws_ok($$ insert into public.dsr_line_columns (label, kind) values ('Weld Diameter (inch) ', 'number') $$, '23505', null, 'a live column cannot repeat a name');
select throws_ok($$ insert into public.dsr_line_columns (label, kind) values (repeat('x', 81), 'text') $$, '23514', null, 'a name of 81 characters is refused');
select throws_ok($$ update public.dsr_line_columns set kind = 'text' where id = '31830000-0000-0000-0000-000000000601' $$,
  '42501', null, 'the type of an existing column cannot be changed by a direct data request');
reset role;
select throws_ok($$ update public.dsr_line_columns set kind = 'text' where id = '31830000-0000-0000-0000-000000000601' $$,
  '23514', 'DSR_COLUMN_KIND_FIXED: the type of a column cannot change after it is added', 'the database refuses a type change even to a role that may write the column');
set local role authenticated;
select pg_temp.act_as('31830000-0000-0000-0000-0000000000a1');
select lives_ok($$ update public.dsr_line_columns set label = 'Weld dia (inch)', sort_order = 5 where id = '31830000-0000-0000-0000-000000000601' $$, 'an Admin renames and reorders a column');
select lives_ok($$ update public.dsr_line_columns set options = '["Butt","Socket","Flange"]' where label = 'Joint type' $$, 'an Admin changes the choices');
-- the 12-column limit: 3 are active, nine more fill it
select lives_ok($$ insert into public.dsr_line_columns (label, kind) select 'Fill ' || g, 'text' from generate_series(1, 9) g $$, 'an Admin reaches 12 active columns');
select throws_ok($$ insert into public.dsr_line_columns (label, kind) values ('One too many', 'text') $$,
  '23514', 'DSR_COLUMN_LIMIT: an organisation has at most 12 active columns', 'the 13th active column is refused and the limit is named');
select lives_ok($$ update public.dsr_line_columns set archived_at = now() where label = 'Fill 1' $$, 'an Admin archives a column');
select is((select count(*)::int from public.dsr_line_columns where label = 'Fill 1' and archived_at is not null), 1, 'an archived column stays readable');
select lives_ok($$ insert into public.dsr_line_columns (label, kind) values ('Fill 1', 'text') $$, 'an archived name can be used again once a place is free');
select throws_ok($$ update public.dsr_line_columns set archived_at = null where label = 'Fill 1' and archived_at is not null $$,
  '23514', 'DSR_COLUMN_LIMIT: an organisation has at most 12 active columns', 'restoring a column into a full set is refused');
select pg_temp.act_as('31830000-0000-0000-0000-0000000000a6');
select is((select count(*)::int from public.dsr_line_columns), 0, 'a field account reads no column');
select pg_temp.act_as('31830000-0000-0000-0000-0000000000b1');
select is((select count(*)::int from public.dsr_line_columns), 1, 'the other organisation reads only its own column');
select is(pg_temp.changed($q$ update public.dsr_line_columns set archived_at = now() where id = '31830000-0000-0000-0000-000000000601' $q$),
  0, 'an Admin of the other organisation cannot change this organisation''s column');

select * from finish();
rollback;
