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
select plan(29);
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
    {"key":"b","name":"Plan the coating","description":"Sequence by area","owner":{"kind":"job_role","job_role":"planner"},"timing":{"anchor":"applied","start_offset_days":1,"duration_days":3},"depends_on":["a"]}
  ]}'::jsonb $$;
create function pg_temp.with_items(p_items text) returns text language sql as $$
  select format($f$select set_task_template(null, '{"name":"Bad","record_type":"work_order","items":%s}'::jsonb)$f$, p_items) $$;

select has_table('public', 'task_templates', 'AC-TTPL-002 task_templates exists');
select is((select relforcerowsecurity from pg_class where oid = 'public.task_template_items'::regclass), true, 'AC-TTPL-002 template items force row security');
select is((select relforcerowsecurity from pg_class where oid = 'public.task_template_item_dependencies'::regclass), true, 'AC-TTPL-002 template dependencies force row security');
select is((select count(*)::int from information_schema.role_table_grants
            where grantee = 'authenticated' and table_name in ('task_templates','task_template_items','task_template_item_dependencies')
              and privilege_type in ('INSERT','UPDATE','DELETE')), 0, 'AC-TTPL-002 no client write grant on the template tables (NFR-TTPL-002)');
select is((select count(*)::int from information_schema.routine_privileges
            where grantee in ('anon','PUBLIC') and routine_name in ('set_task_template','archive_task_template')), 0, 'AC-TTPL-002 the save and archive functions are not anon-executable');

-- Who saves: an Admin only.
select pg_temp.as_user('b2');
select is(pg_temp.err($$select set_task_template(null, pg_temp.good())$$), '42501 only an administrator can edit task templates', 'AC-TTPL-002 a Project Manager cannot save');
select pg_temp.as_user('b3');
select is(pg_temp.err($$select set_task_template(null, pg_temp.good())$$), '42501 only an administrator can edit task templates', 'AC-TTPL-002 an Engineer cannot save');
select pg_temp.as_user('b4');
select is(pg_temp.err($$select set_task_template(null, pg_temp.good())$$), '42501 only an administrator can edit task templates', 'AC-TTPL-002 a Finance user cannot save');
select pg_temp.as_user('b1');
select lives_ok($$select set_config('tt.id', set_task_template(null, pg_temp.good())::text, true)$$, 'AC-TTPL-002 an Admin saves a template');
select is((select string_agg(i.name || '|' || coalesce(p.name, '-') || '|' || i.owner_kind || '|' || coalesce(i.owner_field, i.owner_job_role, '-')
                             || '|' || coalesce(i.anchor || i.start_offset_days || '/' || i.duration_days, '-'), ',' order by i.position)
             from task_template_items i left join task_template_items p on p.id = i.parent_item_id
            where i.template_id = current_setting('tt.id')::uuid),
  'Mobilise crew|-|field|responsible_person|start0/2,Book transport|Mobilise crew|none|-|-,Plan the coating|-|job_role|planner|applied1/3',
  'AC-TTPL-002 the Admin reads it back: order, subtask, owners and timing');
select is((select count(*)::int from task_template_item_dependencies d join task_template_items i on i.id = d.item_id
            join task_template_items o on o.id = d.depends_on_item_id
            where i.name = 'Plan the coating' and o.name = 'Mobilise crew' and i.template_id = current_setting('tt.id')::uuid), 1,
  'AC-TTPL-002 the dependency is saved between the template''s own tasks');
select is((select org_id::text from task_templates where id = current_setting('tt.id')::uuid), '29200000-0000-0000-0000-0000000000a1', 'AC-TTPL-002 the template is stamped with the Admin''s organisation');
-- A re-save replaces the items whole.
select lives_ok(format($$select set_task_template(%L, '{"name":"Mobilisation","record_type":"work_order","items":[{"key":"x","name":"Only task","owner":{"kind":"none"}}]}')$$, current_setting('tt.id')),
  'AC-TTPL-002 an Admin re-saves the template');
select is((select string_agg(name, ',') from task_template_items where template_id = current_setting('tt.id')::uuid), 'Only task', 'AC-TTPL-002 a re-save replaces the items');
select is(pg_temp.err($$select set_task_template(null, pg_temp.good())$$), '22023 TTPL_TEMPLATE', 'AC-TTPL-002 two active templates cannot share a name');

-- Organisation scope: a member reads active templates of their own organisation only.
select pg_temp.as_user('b0');
select is((select count(*)::int from task_templates), 0, 'AC-TTPL-002 another organisation''s template is invisible');
select is(pg_temp.err(format($$select archive_task_template(%L)$$, current_setting('tt.id'))), '22023 TTPL_TEMPLATE', 'AC-TTPL-002 another organisation''s Admin cannot archive it');
select is(pg_temp.err(format($$select set_task_template(%L, pg_temp.good())$$, current_setting('tt.id'))), '22023 TTPL_TEMPLATE', 'AC-TTPL-002 another organisation''s Admin cannot overwrite it');
select pg_temp.as_user('b3');
select is((select count(*)::int from task_templates) || '/' || (select count(*)::int from task_template_items), '1/1', 'AC-TTPL-002 an Engineer reads the organisation''s active templates');
select pg_temp.as_user('b5');
select is((select count(*)::int from task_templates), 0, 'AC-TTPL-002 a light account reads no templates');

-- Whole-payload validation: nothing written, the line named.
select pg_temp.as_user('b1');
select is(pg_temp.msg(pg_temp.with_items('[{"key":"a","name":"A","owner":{"kind":"none"},"depends_on":["a"]}]')),
  '22023 TTPL_TEMPLATE: line 1: a task cannot depend on itself', 'AC-TTPL-003 a dependency on itself is refused');
select is(pg_temp.msg(pg_temp.with_items('[{"key":"a","name":"A","owner":{"kind":"none"},"depends_on":["b"]},{"key":"b","name":"B","owner":{"kind":"none"},"depends_on":["a"]}]')),
  '22023 TTPL_TEMPLATE: line 1: these dependencies form a cycle', 'AC-TTPL-003 a cycle is refused');
select is(pg_temp.msg(pg_temp.with_items('[{"key":"a","name":"A","owner":{"kind":"none"}},{"key":"b","parent_key":"a","name":"B","owner":{"kind":"none"}},{"key":"c","parent_key":"b","name":"C","owner":{"kind":"none"}}]')),
  '22023 TTPL_TEMPLATE: line 3: a subtask can sit only under a top-level task', 'AC-TTPL-003 a subtask of a subtask is refused');
select is(pg_temp.msg(pg_temp.with_items('[{"key":"a","name":"A","owner":{"kind":"job_role","job_role":"foreman"}}]')),
  '22023 TTPL_TEMPLATE: line 1: the owner must be a person field of this record type or a job role', 'AC-TTPL-003 a light role cannot own a task');
select is(pg_temp.msg(pg_temp.with_items((select jsonb_agg(jsonb_build_object('key', 'k' || g, 'name', 'T' || g, 'owner', '{"kind":"none"}'::jsonb))::text from generate_series(1, 51) g))),
  '22023 TTPL_TEMPLATE: a template holds 1 to 50 tasks', 'AC-TTPL-003 51 tasks are refused');
select is(pg_temp.err(pg_temp.with_items('[{"key":"a","name":"A","owner":{"kind":"none"},"timing":{"anchor":"contract_date","start_offset_days":0,"duration_days":1}}]'))
          || ',' || pg_temp.err(pg_temp.with_items('[{"key":"a","name":"A","owner":{"kind":"field","field":"requester"}}]')),
  '22023 TTPL_TEMPLATE,22023 TTPL_TEMPLATE', 'AC-TTPL-003 an anchor or owner field not of the record type is refused');
select is((select count(*)::int from task_templates where name = 'Bad'), 0, 'AC-TTPL-003 a refused save writes nothing');

-- Archive: hidden from members, still readable to the Admin (FR-TTPL-007).
select archive_task_template(current_setting('tt.id')::uuid);
select pg_temp.as_user('b2');
select is((select count(*)::int from task_templates), 0, 'AC-TTPL-002 an archived template is hidden from a Project Manager');
select pg_temp.as_user('b1');
select is((select count(*)::int from task_templates where archived_at is not null), 1, 'AC-TTPL-002 an archived template stays readable to the Admin');
reset role;

select * from finish();
rollback;
