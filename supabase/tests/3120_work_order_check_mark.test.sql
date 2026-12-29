-- 3120_work_order_check_mark.test.sql — #3847: the mark that makes a work-order task a check before issue.
-- Isolated orgs, UUID prefix 31200000-….
-- MUTATION: remove mut:woc_template_mark's line (or make it true) and a template case goes red; remove mut:woc_creator_mark's
-- line and 'the person who made the task changes the mark' goes red; add 'work_order_check' to k_assignee_allowed and
-- 'an assignee may not change the mark' goes red.
begin;
create extension if not exists pgtap;
select plan(17);

insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  ('31200000-0000-0000-0000-000000000001', 'Check Mark Org (3120)', 'IDR', 'UTC', true),
  ('31200000-0000-0000-0000-000000000002', 'Other Org (3120)', 'IDR', 'UTC', true);
insert into auth.users (id, email) values
  ('31200000-0000-0000-0000-0000000000a1', 'pm@check3120.example'), ('31200000-0000-0000-0000-0000000000a2', 'planner@check3120.example'),
  ('31200000-0000-0000-0000-0000000000a3', 'eng@check3120.example'), ('31200000-0000-0000-0000-0000000000a4', 'pm@other3120.example');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('31200000-0000-0000-0000-0000000000a1', '31200000-0000-0000-0000-000000000001', 'PM 3120', 'pm@check3120.example', 'Project Manager', 'active', 'project_control_manager'),
  ('31200000-0000-0000-0000-0000000000a2', '31200000-0000-0000-0000-000000000001', 'Planner 3120', 'planner@check3120.example', 'Engineer', 'active', 'planner'),
  ('31200000-0000-0000-0000-0000000000a3', '31200000-0000-0000-0000-000000000001', 'Engineer 3120', 'eng@check3120.example', 'Engineer', 'active', 'engineer'),
  ('31200000-0000-0000-0000-0000000000a4', '31200000-0000-0000-0000-000000000002', 'Other PM 3120', 'pm@other3120.example', 'Project Manager', 'active', 'project_manager');
insert into projects (id, org_id, name, status, currency, contract_value, tax_treatment, tax_amount) values
  ('31200000-0000-0000-0000-0000000000b1', '31200000-0000-0000-0000-000000000001', 'Check project', 'Ongoing Project', 'IDR', 90000000, 'exclusive', 0);
-- One template runs when a work order is captured; the other is applied by hand.
insert into task_templates (id, org_id, name, record_type, auto_event) values
  ('31200000-0000-0000-0000-0000000000d1', '31200000-0000-0000-0000-000000000001', 'Checks', 'work_order', 'work_order_captured'),
  ('31200000-0000-0000-0000-0000000000d2', '31200000-0000-0000-0000-000000000001', 'Site work', 'work_order', null);
insert into task_template_items (org_id, template_id, position, name, owner_kind) values
  ('31200000-0000-0000-0000-000000000001', '31200000-0000-0000-0000-0000000000d1', 1, 'Drawings checked', 'none'),
  ('31200000-0000-0000-0000-000000000001', '31200000-0000-0000-0000-0000000000d2', 1, 'Pour the slab', 'none');

select col_not_null('public', 'tasks', 'work_order_check', 'the mark is always true or false');
select col_default_is('public', 'tasks', 'work_order_check', 'false', 'a new task is a work task until someone marks it');
select is((select captured ->> 'work_order_check' from record_history_config where entity_type = 'task'), 'bool', 'a change of the mark is kept in the task history');

set local role authenticated;
set local request.jwt.claims = '{"sub":"31200000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into work_orders (id, project_id, title, order_value, tax_treatment, tax_amount) values
  ('31200000-0000-0000-0000-0000000000c1', '31200000-0000-0000-0000-0000000000b1', 'Order 3120', 0, 'exclusive', 0);
select is((select string_agg(name || ':' || work_order_check, ',') from tasks where work_order_id = '31200000-0000-0000-0000-0000000000c1'),
  'Drawings checked:true', 'the template that runs at capture makes checks');
select lives_ok($$select apply_task_template('31200000-0000-0000-0000-0000000000d2', '31200000-0000-0000-0000-0000000000c1')$$, 'a manager applies a work template to the Draft');
select is((select work_order_check from tasks where name = 'Pour the slab' and work_order_id = '31200000-0000-0000-0000-0000000000c1'), false,
  'a template applied by hand makes work tasks');

insert into tasks (id, project_id, name, status) values
  ('31200000-0000-0000-0000-0000000000e3', '31200000-0000-0000-0000-0000000000b1', 'Made by the manager', 'To Do');

-- The planner makes a work task on the Draft, then marks it.
set local request.jwt.claims = '{"sub":"31200000-0000-0000-0000-0000000000a2","role":"authenticated"}';
insert into tasks (id, project_id, work_order_id, name, status, assignee_id) values
  ('31200000-0000-0000-0000-0000000000e1', '31200000-0000-0000-0000-0000000000b1', '31200000-0000-0000-0000-0000000000c1', 'Order the pump', 'To Do', '31200000-0000-0000-0000-0000000000a3'),
  ('31200000-0000-0000-0000-0000000000e2', '31200000-0000-0000-0000-0000000000b1', null, 'Permit checked', 'To Do', null);
select is((select work_order_check from tasks where id = '31200000-0000-0000-0000-0000000000e1'), false, 'a planner''s work task is not a check');
select lives_ok($$update tasks set work_order_check = true, name = 'Pump order checked' where id = '31200000-0000-0000-0000-0000000000e1'$$,
  'the person who made the task changes the mark');
select lives_ok($$update tasks set work_order_check = true, work_order_id = '31200000-0000-0000-0000-0000000000c1' where id = '31200000-0000-0000-0000-0000000000e2'$$,
  'a planner links and marks their own task in one save');
select throws_ok($$update tasks set work_order_check = true where name = 'Pour the slab' and work_order_id = '31200000-0000-0000-0000-0000000000c1'$$,
  '42501', null, 'a planner may not change the mark on a task someone else made');
select throws_ok($$update tasks set work_order_check = true, work_order_id = '31200000-0000-0000-0000-0000000000c1' where id = '31200000-0000-0000-0000-0000000000e3'$$,
  '42501', null, 'nor link and mark such a task in one save');
select lives_ok($$update tasks set work_order_id = '31200000-0000-0000-0000-0000000000c1' where id = '31200000-0000-0000-0000-0000000000e3'$$,
  'but may still link it, as before');

set local request.jwt.claims = '{"sub":"31200000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select throws_ok($$update tasks set work_order_check = false where id = '31200000-0000-0000-0000-0000000000e1'$$,
  '42501', 'only the task status may be changed by its assignee', 'an assignee may not change the mark');

set local request.jwt.claims = '{"sub":"31200000-0000-0000-0000-0000000000a4","role":"authenticated"}';
update tasks set work_order_check = false where id = '31200000-0000-0000-0000-0000000000e1';
set local request.jwt.claims = '{"sub":"31200000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is((select work_order_check from tasks where id = '31200000-0000-0000-0000-0000000000e1'), true, 'another organisation cannot change the mark');
select lives_ok($$update tasks set work_order_check = false where name = 'Drawings checked' and work_order_id = '31200000-0000-0000-0000-0000000000c1'$$,
  'a manager takes the mark off a task they did not make');

-- What blocks an issue has not changed: open checks and open work tasks are both let through.
select lives_ok($$select transition_work_order('31200000-0000-0000-0000-0000000000c1', 'Issued')$$, 'a work order with open tasks is issued, as before');
select is((select status::text from work_orders where id = '31200000-0000-0000-0000-0000000000c1'), 'Issued', 'and it is Issued');

select * from finish();
rollback;
