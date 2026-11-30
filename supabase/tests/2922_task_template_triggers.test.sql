-- 2922_task_template_triggers.test.sql — templates applied on their own when a work order is captured or a project is
-- created, and the standard checks list becoming one "Checks" template (#3194). Spec AC-TTPL-013..015. Ids 29220000-… (synthetic).
-- The copy-on-capture cases of 2680 and 2845 (#3192) moved here: behaviour kept (same tasks, owners and due dates, in one
-- group), path changed (through the migrated template), plus a start date equal to the capture day (FR-TTPL-042).
-- MUTATION: drop the `exception when others` block in apply_auto_task_templates and 'AC-TTPL-014 a failing template does
-- not stop the project being saved' goes red; drop `c.archived_at is null` from task_template_migrate_checks and 'AC-TTPL-015
-- its tasks match the live lines' goes red; drop the trigger's `when (new.status = 'Draft')` and 'AC-TTPL-013 an Issued
-- insert is not a capture' goes red.
begin;
create extension if not exists pgtap;
select plan(19);
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  ('29220000-0000-0000-0000-0000000000a1', 'TG Org A', 'IDR', 'UTC', true), ('29220000-0000-0000-0000-0000000000a2', 'TG Org B (no checks)', 'IDR', 'UTC', true),
  ('29220000-0000-0000-0000-0000000000a3', 'TG Org C (project template)', 'IDR', 'UTC', true);
insert into auth.users (id, email) values
  ('29220000-0000-0000-0000-0000000000b1', 'tg-pm@example.com'), ('29220000-0000-0000-0000-0000000000b2', 'tg-eng@example.com'),
  ('29220000-0000-0000-0000-0000000000b3', 'tg-fin@example.com'), ('29220000-0000-0000-0000-0000000000b4', 'tg-pm-b@example.com'),
  ('29220000-0000-0000-0000-0000000000b5', 'tg-pm-c@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('29220000-0000-0000-0000-0000000000b1', '29220000-0000-0000-0000-0000000000a1', 'TG Manager', 'tg-pm@example.com', 'Project Manager', 'active', 'project_control_manager'),
  ('29220000-0000-0000-0000-0000000000b2', '29220000-0000-0000-0000-0000000000a1', 'TG Engineer', 'tg-eng@example.com', 'Engineer', 'active', 'engineer'),
  ('29220000-0000-0000-0000-0000000000b3', '29220000-0000-0000-0000-0000000000a1', 'TG Finance', 'tg-fin@example.com', 'Finance', 'active', 'finance_officer'),
  ('29220000-0000-0000-0000-0000000000b4', '29220000-0000-0000-0000-0000000000a2', 'TG Manager B', 'tg-pm-b@example.com', 'Project Manager', 'active', 'project_manager'),
  ('29220000-0000-0000-0000-0000000000b5', '29220000-0000-0000-0000-0000000000a3', 'TG Manager C', 'tg-pm-c@example.com', 'Project Manager', 'active', 'project_manager');
insert into projects (id, org_id, name, status, currency, contract_value, tax_treatment, tax_amount) values
  ('29220000-0000-0000-0000-0000000000c1', '29220000-0000-0000-0000-0000000000a1', 'TG project', 'Ongoing Project', 'IDR', 90000000, 'exclusive', 0),
  ('29220000-0000-0000-0000-0000000000c2', '29220000-0000-0000-0000-0000000000a2', 'TG project B', 'Ongoing Project', 'IDR', 90000000, 'exclusive', 0);
insert into work_order_checklist_items (id, org_id, label, position, required, archived_at, owner_job_role, target_days) values
  ('29220000-0000-0000-0000-000000000061', '29220000-0000-0000-0000-0000000000a1', 'Check the drawings', 1, true, null, 'engineer', 3),
  ('29220000-0000-0000-0000-000000000062', '29220000-0000-0000-0000-0000000000a1', 'Check the material', 2, false, null, 'material_coordinator', 5),
  ('29220000-0000-0000-0000-000000000063', '29220000-0000-0000-0000-0000000000a1', 'Old check', 3, true, now(), 'engineer', 1);
create function pg_temp.as_user(p_user text) returns void language plpgsql as $$
begin
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', '{"sub":"29220000-0000-0000-0000-0000000000' || p_user || '","role":"authenticated"}', true);
end $$;
create function pg_temp.err(p_sql text) returns text language plpgsql as $$
declare m text;
begin execute p_sql; return 'ok';
exception when others then get stacked diagnostics m = message_text; return sqlstate || ' ' || split_part(m, ':', 1); end $$;

-- The old copy path is gone: one mechanism.
select hasnt_trigger('public', 'work_orders', 'work_orders_zz_copy_checks', 'AC-TTPL-015 the old copy-on-capture trigger is retired');
select is((select count(*)::int from pg_proc where pronamespace = 'public'::regnamespace and proname in ('copy_work_order_checks', 'set_work_order_check_template')), 0,
  'AC-TTPL-015 the old copy and editor functions are retired');
select is(has_function_privilege('authenticated', 'public.apply_auto_task_templates()', 'execute')
          or has_function_privilege('authenticated', 'public.task_template_migrate_checks()', 'execute'), false,
  'AC-TTPL-013 the trigger and migration functions are not client-callable');

-- AC-TTPL-015: the migration step makes one "Checks" template from the live lines; an organisation with none gets nothing.
select is(task_template_migrate_checks() >= 1, true, 'AC-TTPL-015 the migration step creates templates');
select is((select string_agg(name || '|' || record_type || '|' || auto_event, ',') from task_templates where org_id = '29220000-0000-0000-0000-0000000000a1'),
  'Checks|work_order|work_order_captured', 'AC-TTPL-015 the organisation with a list has one "Checks" template triggered on capture');
select is((select string_agg(i.name || '|' || i.owner_kind || '|' || coalesce(i.owner_job_role, '-') || '|' || i.anchor || i.start_offset_days || '/' || i.duration_days, ',' order by i.position)
             from task_template_items i join task_templates t on t.id = i.template_id where t.org_id = '29220000-0000-0000-0000-0000000000a1'),
  'Check the drawings|job_role|engineer|applied0/3,Check the material|job_role|material_coordinator|applied0/5', 'AC-TTPL-015 its tasks match the live lines: role and days, in order');
select is((select count(*)::int from task_templates where org_id = '29220000-0000-0000-0000-0000000000a2'), 0, 'AC-TTPL-015 an organisation with no list gets no template');
select is(task_template_migrate_checks(), 0, 'AC-TTPL-015 running the step again creates nothing');

-- AC-TTPL-013: an Engineer captures a Draft; its group and tasks exist with owners and dates (2680/2845 expectations kept).
select pg_temp.as_user('b2');
select is(pg_temp.err($$insert into work_orders (id, project_id, wo_number, title, order_value, tax_treatment, tax_amount) values
  ('29220000-0000-0000-0000-000000000031', '29220000-0000-0000-0000-0000000000c1', 'WO-TG-1', 'TG captured', 0, 'exclusive', 0)$$), 'ok',
  'AC-TTPL-013 an Engineer captures a Draft');
reset role;
select is((select string_agg(g.name, ',') from task_groups g where g.work_order_id = '29220000-0000-0000-0000-000000000031'), 'WO-TG-1: Checks',
  'AC-TTPL-013 the capture gets one group "<work order>: Checks" linked to it');
select is((select string_agg(t.name || ':' || coalesce(t.assignee_id::text, 'none') || ':' || (t.start_date - current_date) || ':' || (t.end_date - current_date), ',' order by t.name)
             from tasks t join task_groups g on g.id = t.task_group_id where g.work_order_id = '29220000-0000-0000-0000-000000000031' and t.work_order_id = g.work_order_id),
  'Check the drawings:29220000-0000-0000-0000-0000000000b2:0:3,Check the material:none:0:5',
  'AC-TTPL-015 the same tasks, owners and due dates as before, in the group, starting the capture day');
select pg_temp.as_user('b3');
select is(pg_temp.err($$insert into work_orders (id, project_id, title, order_value, tax_treatment, tax_amount) values
  ('29220000-0000-0000-0000-000000000034', '29220000-0000-0000-0000-0000000000c1', 'TG by finance', 0, 'exclusive', 0)$$), 'ok', 'AC-TTPL-013 a Finance creator captures a Draft');
reset role;
select is((select count(*)::int from tasks t join task_groups g on g.id = t.task_group_id where g.work_order_id = '29220000-0000-0000-0000-000000000034' and g.name = 'TG by finance: Checks'), 2,
  'AC-TTPL-013 the template applies as server authority whoever captured it');
insert into work_orders (id, project_id, title, order_value, tax_treatment, tax_amount, status) values
  ('29220000-0000-0000-0000-000000000035', '29220000-0000-0000-0000-0000000000c1', 'TG imported issued', 0, 'exclusive', 0, 'Issued');
select is((select count(*)::int from task_groups where work_order_id = '29220000-0000-0000-0000-000000000035'), 0, 'AC-TTPL-013 an Issued insert is not a capture');
select pg_temp.as_user('b4');
insert into work_orders (id, project_id, title, order_value, tax_treatment, tax_amount) values
  ('29220000-0000-0000-0000-000000000041', '29220000-0000-0000-0000-0000000000c2', 'TG no checks', 0, 'exclusive', 0);
reset role;
select is((select count(*)::int from task_groups where org_id = '29220000-0000-0000-0000-0000000000a2')
          + (select count(*)::int from tasks where work_order_id = '29220000-0000-0000-0000-000000000041'), 0,
  'AC-TTPL-013 an organisation with no triggered template gets no group and no tasks');
select pg_temp.as_user('b4');
select is((select count(*)::int from task_groups where org_id = '29220000-0000-0000-0000-0000000000a1'), 0, 'AC-TTPL-013 another organisation does not see the group');
reset role;

-- AC-TTPL-014: a project template triggered on creation; a failing one does not stop the project being saved.
insert into task_templates (id, org_id, name, record_type, auto_event) values
  ('29220000-0000-0000-0000-000000000071', '29220000-0000-0000-0000-0000000000a3', 'Kick-off', 'project', 'project_created'),
  ('29220000-0000-0000-0000-000000000072', '29220000-0000-0000-0000-0000000000a3', 'Broken', 'project', 'project_created');
insert into task_template_items (org_id, template_id, position, name, owner_kind, owner_field) values
  ('29220000-0000-0000-0000-0000000000a3', '29220000-0000-0000-0000-000000000071', 1, 'Kick-off meeting', 'field', 'project_manager'),
  ('29220000-0000-0000-0000-0000000000a3', '29220000-0000-0000-0000-000000000072', 1, 'TG boom', 'none', null);
-- The broken template's task cannot be written (a constraint that exists only inside this test).
alter table tasks add constraint tg_test_boom check (name <> 'TG boom');
select is(pg_temp.err($$insert into projects (id, org_id, name, status, currency, contract_value, tax_treatment, tax_amount, project_manager_id) values
  ('29220000-0000-0000-0000-0000000000c3', '29220000-0000-0000-0000-0000000000a3', 'TG project C', 'Ongoing Project', 'IDR', 90000000, 'exclusive', 0, '29220000-0000-0000-0000-0000000000b5')$$),
  'ok', 'AC-TTPL-014 a failing template does not stop the project being saved');
select is((select string_agg(g.name || ':' || t.name || ':' || t.assignee_id::text, ',') from task_groups g join tasks t on t.task_group_id = g.id
            where g.project_id = '29220000-0000-0000-0000-0000000000c3'),
  'TG project C: Kick-off:Kick-off meeting:29220000-0000-0000-0000-0000000000b5', 'AC-TTPL-014 the project template''s group exists, owned by the project manager');
select is((select count(*)::int from task_groups where project_id = '29220000-0000-0000-0000-0000000000c3' and source_template_id = '29220000-0000-0000-0000-000000000072'), 0,
  'AC-TTPL-014 the failing template left nothing half-made');

select * from finish();
rollback;
