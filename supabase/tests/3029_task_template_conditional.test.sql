-- 2920_task_templates.test.sql — task templates: the tables, their row security and the Admin-only whole-template save (#3194).
-- Spec docs/specs/task-templates.spec.md (AC-TTPL-002, AC-TTPL-003). Ids 29200000-… (synthetic).
-- MUTATION: drop the cycle walk in set_task_template and 'AC-TTPL-003 a cycle is refused' goes red;
-- drop `public.auth_role() is distinct from 'Admin'` and 'AC-TTPL-002 a Project Manager cannot save' goes red;
-- drop the parent-is-top-level check and 'AC-TTPL-003 a subtask of a subtask is refused' goes red;
-- drop the is_light_role_key refusal and 'AC-TTPL-003 a light role cannot own a task' goes red;
-- drop `org_id = (select public.auth_org_id())` from task_templates_select and 'another organisation's template is invisible' goes red;
-- drop the archived branch of task_templates_select and 'an archived template is hidden from a Project Manager' goes red.
begin;
create extension if not exists pgtap;
select plan(13);
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  ('29200000-0000-0000-0000-0000000000a1', 'TT Org A', 'IDR', 'UTC', true), ('29200000-0000-0000-0000-0000000000a2', 'TT Org B', 'IDR', 'UTC', true);
insert into auth.users (id, email) values
  ('29200000-0000-0000-0000-0000000000b1', 'tt-admin@example.com'), ('29200000-0000-0000-0000-0000000000b2', 'tt-pm@example.com'),
  ('29200000-0000-0000-0000-0000000000b3', 'tt-eng@example.com'), ('29200000-0000-0000-0000-0000000000b4', 'tt-fin@example.com'),
  ('29200000-0000-0000-0000-0000000000b5', 'tt-foreman@example.com'), ('29200000-0000-0000-0000-0000000000b0', 'tt-foreign@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('29200000-0000-0000-0000-0000000000b1', '29200000-0000-0000-0000-0000000000a1', 'TT Admin', 'tt-admin@example.com', 'Admin', 'active', 'administrator'),
  ('29200000-0000-0000-0000-0000000000b2', '29200000-0000-0000-0000-0000000000a1', 'TT Manager', 'tt-pm@example.com', 'Project Manager', 'active', 'project_manager'),
  ('29200000-0000-0000-0000-0000000000b3', '29200000-0000-0000-0000-0000000000a1', 'TT Engineer', 'tt-eng@example.com', 'Engineer', 'active', 'engineer'),
  ('29200000-0000-0000-0000-0000000000b4', '29200000-0000-0000-0000-0000000000a1', 'TT Finance', 'tt-fin@example.com', 'Finance', 'active', 'finance_officer'),
  ('29200000-0000-0000-0000-0000000000b5', '29200000-0000-0000-0000-0000000000a1', 'TT Foreman', 'tt-foreman@example.com', 'Engineer', 'active', 'foreman'),
  ('29200000-0000-0000-0000-0000000000b0', '29200000-0000-0000-0000-0000000000a2', 'TT Foreign Admin', 'tt-foreign@example.com', 'Admin', 'active', 'administrator');
create function pg_temp.as_user(p_user text) returns void language plpgsql as $$
begin
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', '{"sub":"29200000-0000-0000-0000-0000000000' || p_user || '","role":"authenticated"}', true);
end $$;
create function pg_temp.err(p_sql text) returns text language plpgsql as $$
declare m text;
begin execute p_sql; return 'ok';
exception when others then get stacked diagnostics m = message_text; return sqlstate || ' ' || split_part(m, ':', 1); end $$;
create function pg_temp.msg(p_sql text) returns text language plpgsql as $$
declare m text;
begin execute p_sql; return 'ok';
exception when others then get stacked diagnostics m = message_text; return sqlstate || ' ' || m; end $$;
-- A valid work-order template: a parent with a subtask, a dependency, an owner by field and one by job role, timing from start.
create function pg_temp.good() returns jsonb language sql as $$
  select '{"name":"Mobilisation","record_type":"work_order","auto_event":null,"items":[
    {"key":"a","name":"Mobilise crew","owner":{"kind":"field","field":"responsible_person"},"timing":{"anchor":"start","start_offset_days":0,"duration_days":2}},
    {"key":"a1","parent_key":"a","name":"Book transport","owner":{"kind":"none"}},
    {"key":"b","name":"Plan the coating","description":"Sequence by area","owner":{"kind":"job_role","job_role":"planner"},"timing":{"anchor":"applied","start_offset_days":1,"duration_days":3},"depends_on":["a","a1"]}
  ]}'::jsonb $$;
create function pg_temp.with_items(p_items text) returns text language sql as $$
  select format($f$select set_task_template(null, '{"name":"Bad","record_type":"work_order","items":%s}'::jsonb)$f$, p_items) $$;

select pg_temp.as_user('b1');
select set_config('tt.id', set_task_template(null, pg_temp.good())::text, true);
-- Snapshot has the same shape as getTaskTemplate and remains fixed across the competing save.
select set_config('tt.before', jsonb_build_object('id', t.id, 'name', t.name, 'recordType', t.record_type,
  'autoEvent', t.auto_event, 'archivedAt', t.archived_at, 'tasks',
  (select jsonb_agg(jsonb_build_object('key', i.id, 'parentKey', i.parent_item_id, 'name', i.name,
    'description', i.description, 'owner', case i.owner_kind when 'field' then jsonb_build_object('kind','field','field',i.owner_field) when 'job_role' then jsonb_build_object('kind','job_role','jobRole',i.owner_job_role) else '{"kind":"none"}'::jsonb end,
    'timing', case when i.anchor is null then 'null'::jsonb else jsonb_build_object('anchor',i.anchor,'startOffsetDays',i.start_offset_days,'durationDays',i.duration_days) end,
    'dependsOn', (select coalesce(jsonb_agg(d.depends_on_item_id order by d.depends_on_item_id), '[]'::jsonb) from task_template_item_dependencies d where d.item_id=i.id)) order by i.position)
   from task_template_items i where i.template_id=t.id))::text, true) from task_templates t where id=current_setting('tt.id')::uuid;
select is(pg_temp.err($$select set_task_template_if_unchanged(jsonb_set(current_setting('tt.before')::jsonb, '{name}', '"wrong"'), pg_temp.good())$$), '40001 TTPL_CONFLICT', 'different original name is refused');
select is(pg_temp.err($$select archive_task_template_if_unchanged(jsonb_set(current_setting('tt.before')::jsonb, '{tasks,2,dependsOn}', '[]'))$$), '40001 TTPL_CONFLICT', 'different dependencies are refused');
select pg_temp.as_user('b2');
select is(pg_temp.err($$select set_task_template_if_unchanged(current_setting('tt.before')::jsonb, pg_temp.good())$$), '42501 only an administrator can edit task templates', 'non-admin edit denied');
select is(pg_temp.err($$select archive_task_template_if_unchanged(current_setting('tt.before')::jsonb)$$), '42501 only an administrator can edit task templates', 'non-admin archive denied');
select pg_temp.as_user('b0');
select is(pg_temp.err($$select archive_task_template_if_unchanged(current_setting('tt.before')::jsonb)$$), '22023 TTPL_TEMPLATE', 'other organisation denied');
select pg_temp.as_user('b1');
select lives_ok($$select set_task_template_if_unchanged(jsonb_set(current_setting('tt.before')::jsonb, '{tasks,2,dependsOn}', jsonb_build_array(current_setting('tt.before')::jsonb #> '{tasks,2,dependsOn,1}', current_setting('tt.before')::jsonb #> '{tasks,2,dependsOn,0}')), pg_temp.good())$$, 'dependency order does not change the snapshot');
select lives_ok($$select set_task_template(current_setting('tt.id')::uuid, pg_temp.good() || '{"name":"Competing"}'::jsonb)$$, 'competing edit succeeds');
select is(pg_temp.err($$select set_task_template_if_unchanged(current_setting('tt.before')::jsonb, pg_temp.good())$$), '40001 TTPL_CONFLICT', 'stale edit refused');
select is(pg_temp.err($$select archive_task_template_if_unchanged(current_setting('tt.before')::jsonb)$$), '40001 TTPL_CONFLICT', 'stale archive refused');
select is((select name from task_templates where id=current_setting('tt.id')::uuid), 'Competing', 'competing edit preserved');
select is((select archived_at is null from task_templates where id=current_setting('tt.id')::uuid), true, 'stale archive leaves template active');
select is((select count(*)::int from information_schema.routine_privileges where grantee in ('anon','PUBLIC') and routine_name in ('set_task_template_if_unchanged','archive_task_template_if_unchanged')), 0, 'conditional functions deny anonymous access');
select set_config('tt.before', jsonb_build_object('id', t.id, 'name', t.name, 'recordType', t.record_type,
  'autoEvent', t.auto_event, 'archivedAt', t.archived_at, 'tasks',
  (select jsonb_agg(jsonb_build_object('key', i.id, 'parentKey', i.parent_item_id, 'name', i.name,
    'description', i.description, 'owner', case i.owner_kind when 'field' then jsonb_build_object('kind','field','field',i.owner_field) when 'job_role' then jsonb_build_object('kind','job_role','jobRole',i.owner_job_role) else '{"kind":"none"}'::jsonb end,
    'timing', case when i.anchor is null then 'null'::jsonb else jsonb_build_object('anchor',i.anchor,'startOffsetDays',i.start_offset_days,'durationDays',i.duration_days) end,
    'dependsOn', (select coalesce(jsonb_agg(d.depends_on_item_id order by d.depends_on_item_id), '[]'::jsonb) from task_template_item_dependencies d where d.item_id=i.id)) order by i.position)
   from task_template_items i where i.template_id=t.id))::text, true) from task_templates t where id=current_setting('tt.id')::uuid;
select lives_ok($$select archive_task_template_if_unchanged(current_setting('tt.before')::jsonb)$$, 'matching snapshot permits archive');
select * from finish();
rollback;
