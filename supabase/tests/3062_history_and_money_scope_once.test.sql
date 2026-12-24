-- 3062_history_and_money_scope_once.test.sql: a project manager reads exactly the claims of the projects they manage or are deputy for;
-- history comes newest first and still hides work order money; and the manager's projects are read once, not once per row.
begin;
create extension if not exists pgtap;
select plan(13);

insert into organizations (id, name, default_currency, built_in_roles_enabled, default_timezone) values
  ('30620000-0000-0000-0000-00000000000a', 'LS Org',   'IDR', true, 'Asia/Jakarta'),
  ('30620000-0000-0000-0000-00000000000b', 'LS Other', 'IDR', true, 'UTC');
insert into auth.users (id, email) values
  ('30620000-0000-0000-0000-0000000000a1', 'hs-foreman@example.com'),
  ('30620000-0000-0000-0000-0000000000a2', 'hs-field@example.com'),
  ('30620000-0000-0000-0000-0000000000a3', 'hs-stranger@example.com'),
  ('30620000-0000-0000-0000-0000000000a4', 'hs-eng@example.com'),
  ('30620000-0000-0000-0000-0000000000a5', 'hs-gone@example.com'),
  ('30620000-0000-0000-0000-0000000000b1', 'hs-xorg@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('30620000-0000-0000-0000-0000000000a1', '30620000-0000-0000-0000-00000000000a', 'LS Foreman',  'hs-foreman@example.com',  'Engineer', 'active', 'foreman'),
  ('30620000-0000-0000-0000-0000000000a2', '30620000-0000-0000-0000-00000000000a', 'LS Field',    'hs-field@example.com',    'Engineer', 'active', 'field_user'),
  ('30620000-0000-0000-0000-0000000000a3', '30620000-0000-0000-0000-00000000000a', 'LS Stranger', 'hs-stranger@example.com', 'Engineer', 'active', 'field_user'),
  ('30620000-0000-0000-0000-0000000000a4', '30620000-0000-0000-0000-00000000000a', 'LS Eng',      'hs-eng@example.com',      'Engineer', 'active', null),
  ('30620000-0000-0000-0000-0000000000a5', '30620000-0000-0000-0000-00000000000a', 'LS Gone',     'hs-gone@example.com',     'Engineer', 'active', 'foreman'),
  ('30620000-0000-0000-0000-0000000000b1', '30620000-0000-0000-0000-00000000000b', 'LS XOrg',     'hs-xorg@example.com',     'Engineer', 'active', 'foreman');
insert into projects (id, org_id, name, status) values
  ('30620000-0000-0000-0000-0000000000d1', '30620000-0000-0000-0000-00000000000a', 'LS Site', 'Ongoing Project'),
  ('30620000-0000-0000-0000-0000000000d2', '30620000-0000-0000-0000-00000000000b', 'LS Other Site', 'Ongoing Project');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('30620000-0000-0000-0000-000000000401', '30620000-0000-0000-0000-00000000000a', '30620000-0000-0000-0000-0000000000d1', 'LS led',    'Issued', 1, 'exclusive', 0),
  ('30620000-0000-0000-0000-000000000402', '30620000-0000-0000-0000-00000000000a', '30620000-0000-0000-0000-0000000000d1', 'LS member', 'Issued', 1, 'exclusive', 0),
  ('30620000-0000-0000-0000-000000000403', '30620000-0000-0000-0000-00000000000a', '30620000-0000-0000-0000-0000000000d1', 'LS past',   'Issued', 1, 'exclusive', 0),
  ('30620000-0000-0000-0000-000000000404', '30620000-0000-0000-0000-00000000000a', '30620000-0000-0000-0000-0000000000d1', 'LS gone',   'Issued', 1, 'exclusive', 0),
  ('30620000-0000-0000-0000-000000000405', '30620000-0000-0000-0000-00000000000b', '30620000-0000-0000-0000-0000000000d2', 'LS xorg',   'Issued', 1, 'exclusive', 0);
-- c1 led by the foreman · c2 the field user is in today · c3 the field user left · c4 led by a foreman then disabled · c5 another org
insert into crews (id, org_id, code, name, field_controller_id) values
  ('30620000-0000-0000-0000-000000000c01', '30620000-0000-0000-0000-00000000000a', 'LS-1', 'LS led', '30620000-0000-0000-0000-0000000000a1'),
  ('30620000-0000-0000-0000-000000000c02', '30620000-0000-0000-0000-00000000000a', 'LS-2', 'LS member', null),
  ('30620000-0000-0000-0000-000000000c03', '30620000-0000-0000-0000-00000000000a', 'LS-3', 'LS past', null),
  ('30620000-0000-0000-0000-000000000c04', '30620000-0000-0000-0000-00000000000a', 'LS-4', 'LS gone', '30620000-0000-0000-0000-0000000000a5'),
  ('30620000-0000-0000-0000-000000000c05', '30620000-0000-0000-0000-00000000000b', 'LS-5', 'LS xorg', '30620000-0000-0000-0000-0000000000b1');
insert into people (id, org_id, kind, name, profile_id) values
  ('30620000-0000-0000-0000-000000000f01', '30620000-0000-0000-0000-00000000000a', 'own', 'LS Field person', '30620000-0000-0000-0000-0000000000a2'),
  ('30620000-0000-0000-0000-000000000f02', '30620000-0000-0000-0000-00000000000a', 'own', 'LS Worker', null),
  ('30620000-0000-0000-0000-000000000f03', '30620000-0000-0000-0000-00000000000a', 'own', 'LS Worker two', null),
  ('30620000-0000-0000-0000-000000000f05', '30620000-0000-0000-0000-00000000000b', 'own', 'LS Other worker', null);
insert into crew_members (org_id, crew_id, worker_id, valid_from, valid_to) values
  ('30620000-0000-0000-0000-00000000000a', '30620000-0000-0000-0000-000000000c03', '30620000-0000-0000-0000-000000000f01', current_date - 60, current_date - 10),
  ('30620000-0000-0000-0000-00000000000a', '30620000-0000-0000-0000-000000000c02', '30620000-0000-0000-0000-000000000f01', current_date - 9, null),
  ('30620000-0000-0000-0000-00000000000a', '30620000-0000-0000-0000-000000000c01', '30620000-0000-0000-0000-000000000f02', current_date - 9, null),
  ('30620000-0000-0000-0000-00000000000a', '30620000-0000-0000-0000-000000000c04', '30620000-0000-0000-0000-000000000f03', current_date - 9, null),
  ('30620000-0000-0000-0000-00000000000b', '30620000-0000-0000-0000-000000000c05', '30620000-0000-0000-0000-000000000f05', current_date - 9, null);
insert into work_order_crews (org_id, work_order_id, crew_id, valid_from)
select o, ('30620000-0000-0000-0000-00000000040' || n)::uuid, ('30620000-0000-0000-0000-000000000c0' || n)::uuid, current_date - 5
  from (select n, case when n = 5 then '30620000-0000-0000-0000-00000000000b' else '30620000-0000-0000-0000-00000000000a' end::uuid as o
          from generate_series(1, 5) n) x;
update profiles set status = 'disabled' where id = '30620000-0000-0000-0000-0000000000a5';


create or replace function pg_temp.act(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true) $$;
-- Money rule: own project, deputy project, someone else's project.
insert into auth.users (id, email) values ('30620000-0000-0000-0000-0000000000a6', 'hs-pm@example.com'), ('30620000-0000-0000-0000-0000000000a7', 'hs-pm2@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('30620000-0000-0000-0000-0000000000a6', '30620000-0000-0000-0000-00000000000a', 'HS PM', 'hs-pm@example.com', 'Project Manager', 'active'),
  ('30620000-0000-0000-0000-0000000000a7', '30620000-0000-0000-0000-00000000000a', 'HS PM2', 'hs-pm2@example.com', 'Project Manager', 'active');
insert into projects (id, org_id, name, status, project_manager_id, deputy_manager_id) values
  ('30620000-0000-0000-0000-0000000000d3', '30620000-0000-0000-0000-00000000000a', 'HS own', 'Ongoing Project', '30620000-0000-0000-0000-0000000000a6', null),
  ('30620000-0000-0000-0000-0000000000d4', '30620000-0000-0000-0000-00000000000a', 'HS deputy', 'Ongoing Project', '30620000-0000-0000-0000-0000000000a7', '30620000-0000-0000-0000-0000000000a6'),
  ('30620000-0000-0000-0000-0000000000d5', '30620000-0000-0000-0000-00000000000a', 'HS other', 'Ongoing Project', '30620000-0000-0000-0000-0000000000a7', null);
set local session_replication_role = replica;
insert into progress_claims (org_id, project_id, kind, currency, gross_amount, created_by)
select '30620000-0000-0000-0000-00000000000a', p, 'progress', 'IDR', 7, '30620000-0000-0000-0000-0000000000a7'
  from unnest(array['30620000-0000-0000-0000-0000000000d3', '30620000-0000-0000-0000-0000000000d4', '30620000-0000-0000-0000-0000000000d5']::uuid[]) p;
delete from record_changes_store where org_id = '30620000-0000-0000-0000-00000000000a';
insert into record_changes_store (org_id, entity_type, entity_id, parent_type, parent_id, op, changes)
select '30620000-0000-0000-0000-00000000000a', 'project', '30620000-0000-0000-0000-0000000000d3', null, null, 'update', jsonb_build_object('n', n) from generate_series(1, 5) n;
insert into record_changes_store (org_id, entity_type, entity_id, parent_type, parent_id, op, changes) values
  ('30620000-0000-0000-0000-00000000000a', 'work_order', '30620000-0000-0000-0000-000000000401', 'project', '30620000-0000-0000-0000-0000000000d1', 'update', '{"title": 1, "order_value": 2}');
set local session_replication_role = origin;
create or replace function pg_temp.as_user(p_uid uuid, p_sql text) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.act(p_uid); set local role authenticated; execute p_sql into v; reset role; return v;
end $$;
select is(pg_temp.as_user('30620000-0000-0000-0000-0000000000a6', $q$select string_agg(right(project_id::text, 1), ',' order by project_id) from progress_claims where project_id::text like '30620000-%'$q$),
  '3,4', 'a project manager reads the claims of the project they manage and the one they are deputy for');
select is(pg_temp.as_user('30620000-0000-0000-0000-0000000000a7', $q$select string_agg(right(project_id::text, 1), ',' order by project_id) from progress_claims where project_id::text like '30620000-%'$q$),
  '4,5', 'the other project manager reads only theirs');
select is(pg_temp.as_user('30620000-0000-0000-0000-0000000000a4', $q$select string_agg(c.changes->>'n', ',') from (select changes from list_record_history('project', '30620000-0000-0000-0000-0000000000d3')) c$q$),
  '5,4,3,2,1', 'history comes newest first');
select is(pg_temp.as_user('30620000-0000-0000-0000-0000000000a6', $q$select changes::text from record_changes where entity_type = 'work_order' and entity_id = '30620000-0000-0000-0000-000000000401'$q$),
  '{"title": 1}', 'a project manager does not read the money of a work order outside their projects');
select is(pg_temp.as_user('30620000-0000-0000-0000-0000000000a1', $q$select changes::text from record_changes where entity_type = 'work_order' and entity_id = '30620000-0000-0000-0000-000000000401'$q$),
  '{"title": 1}', 'a field account reads the change of its own work order without the money');

select is(pg_temp.as_user('30620000-0000-0000-0000-0000000000a4', $q$select string_agg(c.n, ',') from (select changes->>'n' as n from record_changes where entity_type = 'project' and entity_id = '30620000-0000-0000-0000-0000000000d3') c$q$),
  '5,4,3,2,1', 'the view itself gives the newest first, so a page of it stops early');
insert into auth.users (id, email) values ('30620000-0000-0000-0000-0000000000a8', 'hs-fin@example.com'), ('30620000-0000-0000-0000-0000000000a9', 'hs-om@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('30620000-0000-0000-0000-0000000000a8', '30620000-0000-0000-0000-00000000000a', 'HS Fin', 'hs-fin@example.com', 'Finance', 'active', null),
  ('30620000-0000-0000-0000-0000000000a9', '30620000-0000-0000-0000-00000000000a', 'HS OM', 'hs-om@example.com', 'Project Manager', 'active', 'operational_manager');
select is(pg_temp.as_user('30620000-0000-0000-0000-0000000000a8', $q$select changes->>'order_value' from record_changes where entity_type = 'work_order' and entity_id = '30620000-0000-0000-0000-000000000401'$q$),
  '2', 'Finance reads the money of the work order');
select is(pg_temp.as_user('30620000-0000-0000-0000-0000000000a9', $q$select changes->>'order_value' from record_changes where entity_type = 'work_order' and entity_id = '30620000-0000-0000-0000-000000000401'$q$),
  '2', 'an operational manager is not limited to their own projects');
update projects set project_manager_id = '30620000-0000-0000-0000-0000000000a6' where id = '30620000-0000-0000-0000-0000000000d1';
select is(pg_temp.as_user('30620000-0000-0000-0000-0000000000a6', $q$select changes->>'order_value' from record_changes where entity_type = 'work_order' and entity_id = '30620000-0000-0000-0000-000000000401'$q$),
  '2', 'a project manager reads the money once the project is theirs');

-- No rule calls its helper once per row.
select is((select count(*)::int from pg_policies where schemaname = 'public' and qual like '%project_money_in_scope(%'), 0, 'no rule reads the manager''s projects once per row');
select is((select count(*)::int from pg_policies where policyname in ('progress_claims_money_scope', 'work_order_history_money_scope') and permissive = 'RESTRICTIVE' and cmd = 'SELECT'), 2, 'the two money rules stay restrictive');
select ok(pg_get_viewdef('public.record_changes'::regclass) !~ 'project_money_in_scope', 'the history view reads the manager''s projects once');
select ok((select 'security_barrier=true' = any (reloptions) from pg_class where oid = 'public.record_changes'::regclass), 'the history view keeps its barrier');

select * from finish();
rollback;
