-- 3045_task_manual_order.test.sql — QA PMO-009: the manual task order is all or nothing and manager-only.
-- Isolated orgs, UUID prefix 30450000-….
begin;
select plan(9);

insert into organizations (id, name) values
  ('30450000-0000-0000-0000-000000000001', 'Task Order Org (3045)'), ('30450000-0000-0000-0000-000000000002', 'Other Org (3045)');
insert into auth.users (id, email) values
  ('30450000-0000-0000-0000-0000000000a1', 'pm@order3045.example'), ('30450000-0000-0000-0000-0000000000a2', 'eng@order3045.example');
insert into profiles (id, org_id, full_name, email, role) values
  ('30450000-0000-0000-0000-0000000000a1', '30450000-0000-0000-0000-000000000001', 'PM 3045', 'pm@order3045.example', 'Project Manager'),
  ('30450000-0000-0000-0000-0000000000a2', '30450000-0000-0000-0000-000000000001', 'Engineer 3045', 'eng@order3045.example', 'Engineer');
insert into projects (id, org_id, code, name, status, project_manager_id, contract_value, budget, spent, tax_treatment, tax_amount) values
  ('30450000-0000-0000-0000-0000000000b1', '30450000-0000-0000-0000-000000000001', 'ORD', 'Order Project', 'Ongoing Project', '30450000-0000-0000-0000-0000000000a1', 0, 0, 0, null, null),
  ('30450000-0000-0000-0000-0000000000b2', '30450000-0000-0000-0000-000000000002', 'OTH', 'Other Project', 'Ongoing Project', null, 0, 0, 0, null, null);
insert into tasks (id, org_id, project_id, name, status, assignee_id) values
  ('30450000-0000-0000-0000-0000000000c1', '30450000-0000-0000-0000-000000000001', '30450000-0000-0000-0000-0000000000b1', 'One', 'To Do', '30450000-0000-0000-0000-0000000000a2'),
  ('30450000-0000-0000-0000-0000000000c2', '30450000-0000-0000-0000-000000000001', '30450000-0000-0000-0000-0000000000b1', 'Two', 'To Do', '30450000-0000-0000-0000-0000000000a2'),
  ('30450000-0000-0000-0000-0000000000c3', '30450000-0000-0000-0000-000000000001', '30450000-0000-0000-0000-0000000000b1', 'Three', 'To Do', null),
  ('30450000-0000-0000-0000-0000000000c9', '30450000-0000-0000-0000-000000000002', '30450000-0000-0000-0000-0000000000b2', 'Foreign', 'To Do', null);

select ok(not has_function_privilege('anon', 'public.reorder_tasks(uuid[])', 'execute'), 'anon may not call it');

set local role authenticated;
set local request.jwt.claims = '{"sub":"30450000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is(public.reorder_tasks(array['30450000-0000-0000-0000-0000000000c3','30450000-0000-0000-0000-0000000000c1','30450000-0000-0000-0000-0000000000c2']::uuid[]), 3, 'a manager reorders three tasks');
select is((select array_agg(name order by sort_order) from tasks where project_id = '30450000-0000-0000-0000-0000000000b1'),
  array['Three','One','Two'], 'the positions follow the order given');
select throws_ok($$select public.reorder_tasks(array['30450000-0000-0000-0000-0000000000c1','30450000-0000-0000-0000-0000000000c1']::uuid[])$$, '22023', null, 'a task named twice is refused');
select throws_ok($$select public.reorder_tasks('{}'::uuid[])$$, '22023', null, 'an empty order is refused');
select throws_ok($$select public.reorder_tasks(array['30450000-0000-0000-0000-0000000000c1','30450000-0000-0000-0000-0000000000c9']::uuid[])$$, '42501', null, 'a task of another organisation refuses the whole order');
select is((select array_agg(name order by sort_order) from tasks where project_id = '30450000-0000-0000-0000-0000000000b1'),
  array['Three','One','Two'], 'and nothing moved');

set local request.jwt.claims = '{"sub":"30450000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select throws_ok($$select public.reorder_tasks(array['30450000-0000-0000-0000-0000000000c2','30450000-0000-0000-0000-0000000000c1']::uuid[])$$, '42501', null, 'an assignee may not reorder, even their own tasks');

reset role;
select is((select count(*)::int from record_changes where entity_type = 'task' and record_id in ('30450000-0000-0000-0000-0000000000c1','30450000-0000-0000-0000-0000000000c2','30450000-0000-0000-0000-0000000000c3') and action = 'update'), 0,
  'a reorder writes no change history');

select * from finish();
rollback;
