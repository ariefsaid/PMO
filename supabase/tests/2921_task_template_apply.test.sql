-- 2921_task_template_apply.test.sql — applying a task template to a record creates one task group with its tasks (#3194).
-- Spec docs/specs/task-templates.spec.md (AC-TTPL-005..012). Ids 29210000-… (synthetic).
-- MUTATION (each goes red):
-- drop `and current_user = 'authenticated'` from guard_task_group_write (mut:ttpl_definer_path) and 'AC-TTPL-007 a planner applies' goes red;
-- delete the guard's refusal (or widen its admission) and 'AC-TTPL-008 a planner still cannot put a task in a group directly' goes red;
-- drop `or public.actor_holds_job_role('planner')` from apply_task_template (mut:ttpl_apply_roles) and 'AC-TTPL-007 a planner applies' goes red;
-- add 'Finance' to its access levels and 'AC-TTPL-007 a billing officer is refused' goes red;
-- drop `having count(*) = 1` from the job-role owner and 'AC-TTPL-005 two holders ... unassigned' goes red;
-- drop the duplicate check and the unique index and 'AC-TTPL-009 a second apply is refused' goes red;
-- drop the record-organisation check in the core and 'AC-TTPL-010 a foreign work order is refused' goes red.
begin;
create extension if not exists pgtap;
select plan(36);
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  ('29210000-0000-0000-0000-0000000000a1', 'TA Org A', 'IDR', 'UTC', true), ('29210000-0000-0000-0000-0000000000a2', 'TA Org B', 'IDR', 'UTC', true);
insert into auth.users (id, email) values
  ('29210000-0000-0000-0000-0000000000b1', 'ta-admin@example.com'), ('29210000-0000-0000-0000-0000000000b2', 'ta-exec@example.com'),
  ('29210000-0000-0000-0000-0000000000b3', 'ta-pm@example.com'), ('29210000-0000-0000-0000-0000000000b4', 'ta-planner@example.com'),
  ('29210000-0000-0000-0000-0000000000b5', 'ta-eng@example.com'), ('29210000-0000-0000-0000-0000000000b6', 'ta-billing@example.com'),
  ('29210000-0000-0000-0000-0000000000b7', 'ta-foreman@example.com'), ('29210000-0000-0000-0000-0000000000b8', 'ta-planner2@example.com'),
  ('29210000-0000-0000-0000-0000000000b0', 'ta-foreign@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('29210000-0000-0000-0000-0000000000b1', '29210000-0000-0000-0000-0000000000a1', 'TA Admin', 'ta-admin@example.com', 'Admin', 'active', 'administrator'),
  ('29210000-0000-0000-0000-0000000000b2', '29210000-0000-0000-0000-0000000000a1', 'TA Executive', 'ta-exec@example.com', 'Executive', 'active', 'executive'),
  ('29210000-0000-0000-0000-0000000000b3', '29210000-0000-0000-0000-0000000000a1', 'TA Manager', 'ta-pm@example.com', 'Project Manager', 'active', 'project_manager'),
  ('29210000-0000-0000-0000-0000000000b4', '29210000-0000-0000-0000-0000000000a1', 'TA Planner', 'ta-planner@example.com', 'Engineer', 'active', 'planner'),
  ('29210000-0000-0000-0000-0000000000b5', '29210000-0000-0000-0000-0000000000a1', 'TA Engineer', 'ta-eng@example.com', 'Engineer', 'active', 'engineer'),
  ('29210000-0000-0000-0000-0000000000b6', '29210000-0000-0000-0000-0000000000a1', 'TA Billing', 'ta-billing@example.com', 'Finance', 'active', 'billing_officer'),
  ('29210000-0000-0000-0000-0000000000b7', '29210000-0000-0000-0000-0000000000a1', 'TA Foreman', 'ta-foreman@example.com', 'Engineer', 'active', 'foreman'),
  ('29210000-0000-0000-0000-0000000000b0', '29210000-0000-0000-0000-0000000000a2', 'TA Foreign', 'ta-foreign@example.com', 'Project Manager', 'active', 'project_manager');
insert into projects (id, org_id, name, status, currency, contract_value, tax_treatment, tax_amount, project_manager_id, start_date) values
  ('29210000-0000-0000-0000-0000000000c1', '29210000-0000-0000-0000-0000000000a1', 'TA project', 'Ongoing Project', 'IDR', 90000000, 'exclusive', 0, '29210000-0000-0000-0000-0000000000b3', '2027-01-04'),
  ('29210000-0000-0000-0000-0000000000c2', '29210000-0000-0000-0000-0000000000a2', 'TA foreign project', 'Ongoing Project', 'IDR', 90000000, 'exclusive', 0, null, null);
insert into work_orders (id, org_id, project_id, wo_number, title, order_value, currency, tax_treatment, tax_amount, start_date, responsible_person_id) values
  ('29210000-0000-0000-0000-000000000031', '29210000-0000-0000-0000-0000000000a1', '29210000-0000-0000-0000-0000000000c1', 'WO-TA-1', 'TA pump skid', 0, 'IDR', 'exclusive', 0, '2026-12-10', '29210000-0000-0000-0000-0000000000b5'),
  ('29210000-0000-0000-0000-000000000032', '29210000-0000-0000-0000-0000000000a1', '29210000-0000-0000-0000-0000000000c1', null, 'TA no dates', 0, 'IDR', 'exclusive', 0, null, null),
  ('29210000-0000-0000-0000-000000000039', '29210000-0000-0000-0000-0000000000a2', '29210000-0000-0000-0000-0000000000c2', 'WO-TA-9', 'TA foreign', 0, 'IDR', 'exclusive', 0, null, null);
insert into procurements (id, org_id, project_id, code, title, requested_by_id) values
  ('29210000-0000-0000-0000-000000000041', '29210000-0000-0000-0000-0000000000a1', '29210000-0000-0000-0000-0000000000c1', 'PR-TA-1', 'TA valves', '29210000-0000-0000-0000-0000000000b5'),
  ('29210000-0000-0000-0000-000000000042', '29210000-0000-0000-0000-0000000000a1', null, 'PR-TA-2', 'TA office chairs', '29210000-0000-0000-0000-0000000000b5');
create function pg_temp.as_user(p_user text) returns void language plpgsql as $$
begin
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', '{"sub":"29210000-0000-0000-0000-0000000000' || p_user || '","role":"authenticated"}', true);
end $$;
create function pg_temp.err(p_sql text) returns text language plpgsql as $$
declare m text;
begin execute p_sql; return 'ok';
exception when others then get stacked diagnostics m = message_text; return sqlstate || ' ' || split_part(m, ':', 1); end $$;
create function pg_temp.msg(p_sql text) returns text language plpgsql as $$
declare m text;
begin execute p_sql; return 'ok';
exception when others then get stacked diagnostics m = message_text; return sqlstate || ' ' || m; end $$;

-- The Admin defines three templates through the save.
select pg_temp.as_user('b1');
select set_config('ta.wo', set_task_template(null, '{"name":"Mobilisation","record_type":"work_order","items":[
  {"key":"a","name":"Mobilise","owner":{"kind":"field","field":"responsible_person"},"timing":{"anchor":"start","start_offset_days":1,"duration_days":2}},
  {"key":"a1","parent_key":"a","name":"Transport","owner":{"kind":"job_role","job_role":"planner"},"timing":{"anchor":"applied","start_offset_days":0,"duration_days":0}},
  {"key":"b","name":"Inspect","owner":{"kind":"job_role","job_role":"quality_inspector"},"depends_on":["a"]}]}')::text, true);
select set_config('ta.pr', set_task_template(null, '{"name":"Quotes","record_type":"purchase","items":[
  {"key":"x","name":"Chase quote","owner":{"kind":"field","field":"requester"}}]}')::text, true);
select set_config('ta.pj', set_task_template(null, '{"name":"Kick-off","record_type":"project","items":[
  {"key":"k","name":"Kick-off meeting","owner":{"kind":"field","field":"project_manager"},"timing":{"anchor":"start","start_offset_days":-3,"duration_days":1}}]}')::text, true);
reset role;

select is(has_function_privilege('authenticated', 'public.task_template_apply_core(uuid, uuid, date)', 'execute'), false,
  'AC-TTPL-007 the apply core is not callable by a signed-in client');

-- A planner applies the work-order template.
select pg_temp.as_user('b4');
select is(pg_temp.err(format($$select set_config('ta.r1', apply_task_template(%L, '29210000-0000-0000-0000-000000000031')::text, true)$$, current_setting('ta.wo'))),
  'ok', 'AC-TTPL-007 a planner applies a template');
select is((current_setting('ta.r1')::jsonb - 'group_id')::text, '{"tasks": 3, "no_dates": 1, "group_name": "WO-TA-1: Mobilisation", "needs_owner": 1}',
  'AC-TTPL-005 the result names the group and counts tasks needing an owner or dates');
reset role;
select is((select name || '|' || work_order_id::text || '|' || source_template_name || '|' || (procurement_id is null)::text
             from task_groups where id = (current_setting('ta.r1')::jsonb ->> 'group_id')::uuid),
  'WO-TA-1: Mobilisation|29210000-0000-0000-0000-000000000031|Mobilisation|true', 'AC-TTPL-005 one group on the work order''s project, named after it, linked to it');
select is((select count(*)::int from tasks where task_group_id = (current_setting('ta.r1')::jsonb ->> 'group_id')::uuid
             and work_order_id = '29210000-0000-0000-0000-000000000031' and status = 'To Do' and project_id = '29210000-0000-0000-0000-0000000000c1'), 3,
  'AC-TTPL-005 every task is in the group, open, on the work order');
select is((select assignee_id::text || ' ' || start_date || ' ' || end_date from tasks where task_group_id = (current_setting('ta.r1')::jsonb ->> 'group_id')::uuid and name = 'Mobilise'),
  '29210000-0000-0000-0000-0000000000b5 2026-12-11 2026-12-13', 'AC-TTPL-005/006 the person-field task goes to the responsible person, start + 1, due + 2 days');
select is((select assignee_id::text || ' ' || (start_date = current_date)::text || ' ' || (end_date = current_date)::text
             from tasks where task_group_id = (current_setting('ta.r1')::jsonb ->> 'group_id')::uuid and name = 'Transport'),
  '29210000-0000-0000-0000-0000000000b4 true true', 'AC-TTPL-005 the job-role task goes to the one planner, timed from the day applied');
select is((select p.name from tasks t join tasks p on p.id = t.parent_task_id where t.task_group_id = (current_setting('ta.r1')::jsonb ->> 'group_id')::uuid and t.name = 'Transport'),
  'Mobilise', 'AC-TTPL-005 the subtask sits under its parent''s copy');
select is((select coalesce(assignee_id::text, 'none') || ' ' || coalesce(start_date::text, 'none') from tasks where task_group_id = (current_setting('ta.r1')::jsonb ->> 'group_id')::uuid and name = 'Inspect'),
  'none none', 'AC-TTPL-005/006 with no holder of the job role and no timing the task has no owner and no dates');
select is((select count(*)::int from task_dependencies d join tasks t on t.id = d.task_id join tasks o on o.id = d.depends_on_id
            where t.name = 'Inspect' and o.name = 'Mobilise' and t.task_group_id = (current_setting('ta.r1')::jsonb ->> 'group_id')::uuid
              and o.task_group_id = t.task_group_id), 1, 'AC-TTPL-005 the dependency joins the two copies');

-- AC-TTPL-008: the planner cannot write a task group or put a task in one directly.
select pg_temp.as_user('b4');
select is(pg_temp.err($$insert into task_groups (project_id, name) values ('29210000-0000-0000-0000-0000000000c1', 'Planner group')$$),
  '42501 new row violates row-level security policy for table "task_groups"', 'AC-TTPL-008 a planner still cannot create a task group directly');
select is(pg_temp.err(format($$insert into tasks (project_id, name, status, task_group_id) values ('29210000-0000-0000-0000-0000000000c1', 'Sneaky', 'To Do', %L)$$,
  current_setting('ta.r1')::jsonb ->> 'group_id')), '42501 only a manager may assign a task to a task group', 'AC-TTPL-008 a planner still cannot put a task in a group directly');

-- AC-TTPL-009: a second apply is refused naming the group; after archiving the group it is allowed.
select is(pg_temp.msg(format($$select apply_task_template(%L, '29210000-0000-0000-0000-000000000031')$$, current_setting('ta.wo'))),
  '23505 TTPL_APPLIED: this template was already applied as "WO-TA-1: Mobilisation"', 'AC-TTPL-009 a second apply is refused naming the group');
reset role;
update task_groups set archived_at = now() where id = (current_setting('ta.r1')::jsonb ->> 'group_id')::uuid;
select pg_temp.as_user('b3');
select is(pg_temp.err(format($$select apply_task_template(%L, '29210000-0000-0000-0000-000000000031')$$, current_setting('ta.wo'))), 'ok',
  'AC-TTPL-009/007 after archiving the group a Project Manager applies it again');

-- AC-TTPL-007: who may apply.
select pg_temp.as_user('b5');
select is(pg_temp.err(format($$select apply_task_template(%L, '29210000-0000-0000-0000-000000000032')$$, current_setting('ta.wo'))),
  '42501 only a manager or the planner may apply a task template', 'AC-TTPL-007 an Engineer without the planner role is refused');
select pg_temp.as_user('b6');
select is(pg_temp.err(format($$select apply_task_template(%L, '29210000-0000-0000-0000-000000000032')$$, current_setting('ta.wo'))),
  '42501 only a manager or the planner may apply a task template', 'AC-TTPL-007 a billing officer is refused');
select pg_temp.as_user('b7');
select is(pg_temp.err(format($$select apply_task_template(%L, '29210000-0000-0000-0000-000000000032')$$, current_setting('ta.wo'))),
  '42501 LIGHT_ACCOUNT', 'AC-TTPL-007 a light account is refused');
select pg_temp.as_user('b0');
select is(pg_temp.err(format($$select apply_task_template(%L, '29210000-0000-0000-0000-000000000032')$$, current_setting('ta.wo'))),
  '22023 TTPL_TEMPLATE', 'AC-TTPL-007 another organisation''s member cannot apply this organisation''s template');
select is((select count(*)::int from task_groups where project_id = '29210000-0000-0000-0000-0000000000c1' and work_order_id = '29210000-0000-0000-0000-000000000032'), 0,
  'AC-TTPL-007 a refused apply writes nothing');

-- AC-TTPL-005/006: two planners -> unassigned; a work order with no start or responsible person -> those tasks have no owner or dates.
reset role;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('29210000-0000-0000-0000-0000000000b8', '29210000-0000-0000-0000-0000000000a1', 'TA Planner 2', 'ta-planner2@example.com', 'Engineer', 'active', 'planner');
select pg_temp.as_user('b1');
select is(pg_temp.err(format($$select set_config('ta.r2', apply_task_template(%L, '29210000-0000-0000-0000-000000000032')::text, true)$$, current_setting('ta.wo'))), 'ok',
  'AC-TTPL-007 an Admin applies a template');
select is((current_setting('ta.r2')::jsonb ->> 'group_name') || ' ' || (current_setting('ta.r2')::jsonb ->> 'needs_owner') || ' ' || (current_setting('ta.r2')::jsonb ->> 'no_dates'),
  'TA no dates: Mobilisation 3 2', 'AC-TTPL-005 with two planners and an empty responsible person the tasks are unassigned and counted; the title labels a work order without a number');
reset role;
select is((select string_agg(t.name || ':' || coalesce(t.assignee_id::text, 'none') || ':' || coalesce(t.start_date::text, 'none'), ',' order by t.name)
             from tasks t where t.task_group_id = (current_setting('ta.r2')::jsonb ->> 'group_id')::uuid and t.name in ('Mobilise', 'Transport')),
  'Mobilise:none:none,Transport:none:' || current_date, 'AC-TTPL-006 an empty anchor gives no dates; the day-applied task still gets its date');

-- AC-TTPL-010: wrong record type, a foreign record, a purchase without a project.
select pg_temp.as_user('b3');
select is(pg_temp.err(format($$select apply_task_template(%L, '29210000-0000-0000-0000-000000000031')$$, current_setting('ta.pr'))), '22023 TTPL_RECORD',
  'AC-TTPL-010 a purchase template on a work order is refused');
select is(pg_temp.err(format($$select apply_task_template(%L, '29210000-0000-0000-0000-000000000039')$$, current_setting('ta.wo'))), '22023 TTPL_RECORD',
  'AC-TTPL-010 a foreign work order is refused');
select is(pg_temp.err(format($$select apply_task_template(%L, '29210000-0000-0000-0000-000000000042')$$, current_setting('ta.pr'))), '22023 TTPL_RECORD',
  'AC-TTPL-010 a purchase without a project is refused');
select is(pg_temp.msg(format($$select apply_task_template(%L, '29210000-0000-0000-0000-000000000039')$$, current_setting('ta.wo'))),
  pg_temp.msg(format($$select apply_task_template(%L, '29210000-0000-0000-0000-0000000000ff')$$, current_setting('ta.wo'))),
  'AC-TTPL-010 a foreign record and a missing one get the same refusal (no existence hint)');

-- AC-TTPL-011: a purchase template links the group, not the tasks; the purchase's own linked task still works.
select is(pg_temp.err(format($$select set_config('ta.r3', apply_task_template(%L, '29210000-0000-0000-0000-000000000041')::text, true)$$, current_setting('ta.pr'))), 'ok',
  'AC-TTPL-011 a Project Manager applies a purchase template');
reset role;
select is((select g.name || '|' || g.procurement_id::text || '|' || (g.work_order_id is null)::text from task_groups g where g.id = (current_setting('ta.r3')::jsonb ->> 'group_id')::uuid),
  'PR-TA-1: Quotes|29210000-0000-0000-0000-000000000041|true', 'AC-TTPL-011 the group carries the purchase link');
select is((select count(*)::int from tasks where task_group_id = (current_setting('ta.r3')::jsonb ->> 'group_id')::uuid and procurement_id is null
             and assignee_id = '29210000-0000-0000-0000-0000000000b5'), 1, 'AC-TTPL-011 no task carries the purchase link; the requester owns it');
select pg_temp.as_user('b3');
select is(pg_temp.err($$insert into tasks (project_id, name, status, procurement_id) values ('29210000-0000-0000-0000-0000000000c1', 'Approve valves', 'To Do', '29210000-0000-0000-0000-000000000041')$$),
  'ok', 'AC-TTPL-011 the purchase''s own record-linked task can still be created');

-- An Executive applies a project template: owner the project manager, timing from the project start.
select pg_temp.as_user('b2');
select is(pg_temp.err(format($$select set_config('ta.r4', apply_task_template(%L, '29210000-0000-0000-0000-0000000000c1')::text, true)$$, current_setting('ta.pj'))), 'ok',
  'AC-TTPL-007 an Executive applies a template');
reset role;
select is((select g.name || '|' || t.assignee_id::text || '|' || t.start_date || '|' || t.end_date || '|' || (g.work_order_id is null and t.work_order_id is null)::text
             from task_groups g join tasks t on t.task_group_id = g.id where g.id = (current_setting('ta.r4')::jsonb ->> 'group_id')::uuid),
  'TA project: Kick-off|29210000-0000-0000-0000-0000000000b3|2027-01-01|2027-01-02|true', 'AC-TTPL-005/006 a project template: the project manager owns it, start - 3, due + 1');

-- AC-TTPL-012: editing or archiving the template leaves created tasks unchanged; an archived template cannot be applied.
select set_config('ta.before', (select string_agg(t.name || ':' || coalesce(t.assignee_id::text, '-') || ':' || coalesce(t.end_date::text, '-'), ',' order by t.name)
  from tasks t where t.task_group_id = (current_setting('ta.r1')::jsonb ->> 'group_id')::uuid), true);
select pg_temp.as_user('b1');
select set_task_template(current_setting('ta.wo')::uuid, '{"name":"Mobilisation v2","record_type":"work_order","items":[{"key":"z","name":"Different","owner":{"kind":"none"}}]}');
select archive_task_template(current_setting('ta.wo')::uuid);
reset role;
select is((select string_agg(t.name || ':' || coalesce(t.assignee_id::text, '-') || ':' || coalesce(t.end_date::text, '-'), ',' order by t.name)
             from tasks t where t.task_group_id = (current_setting('ta.r1')::jsonb ->> 'group_id')::uuid)
          || '|' || (select name from task_groups where id = (current_setting('ta.r1')::jsonb ->> 'group_id')::uuid),
  current_setting('ta.before') || '|WO-TA-1: Mobilisation', 'AC-TTPL-012 editing and archiving the template leave the created tasks and the group name unchanged');
select is((select count(*)::int from task_dependencies d join tasks t on t.id = d.task_id where t.task_group_id = (current_setting('ta.r1')::jsonb ->> 'group_id')::uuid), 1,
  'AC-TTPL-012 the created dependency is unchanged');
select pg_temp.as_user('b3');
select is(pg_temp.err(format($$select apply_task_template(%L, '29210000-0000-0000-0000-000000000031')$$, current_setting('ta.wo'))), '22023 TTPL_TEMPLATE',
  'AC-TTPL-012 an archived template cannot be applied');
reset role;
select is((select prosecdef::text || ' ' || array_to_string(proconfig, ',') from pg_proc where proname = 'apply_task_template'),
  'true search_path=public, pg_temp', 'AC-TTPL-007 the apply function is a definer with a pinned search path');

select * from finish();
rollback;
