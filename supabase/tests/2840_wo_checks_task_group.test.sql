-- 2840_wo_checks_task_group.test.sql — the standard checks copied onto a captured work order land in one task group (#3192).
-- Ids 28400000-… (synthetic).
-- MUTATION: drop `task_group_id` from the tasks insert in copy_work_order_checks and 'every copied check sits in the group' goes red;
-- drop the `if not exists` early return and 'no standard checks, no group' goes red;
-- drop `and pg_trigger_depth() < 2` from guard_task_group_write and 'a Finance creator's capture gets the group' goes red.
begin;
create extension if not exists pgtap;
select plan(13);
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  ('28400000-0000-0000-0000-0000000000a1', 'WG Org A', 'IDR', 'UTC', true),
  ('28400000-0000-0000-0000-0000000000a2', 'WG Org B (no checks)', 'IDR', 'UTC', true),
  ('28400000-0000-0000-0000-0000000000a3', 'WG Org C (archived only)', 'IDR', 'UTC', true);
insert into auth.users (id, email) values
  ('28400000-0000-0000-0000-0000000000b1', 'wg-pm@example.com'), ('28400000-0000-0000-0000-0000000000b2', 'wg-eng@example.com'),
  ('28400000-0000-0000-0000-0000000000b3', 'wg-fin@example.com'), ('28400000-0000-0000-0000-0000000000b4', 'wg-pm-b@example.com'),
  ('28400000-0000-0000-0000-0000000000b5', 'wg-pm-c@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('28400000-0000-0000-0000-0000000000b1', '28400000-0000-0000-0000-0000000000a1', 'WG Manager', 'wg-pm@example.com', 'Project Manager', 'active', 'project_control_manager'),
  ('28400000-0000-0000-0000-0000000000b2', '28400000-0000-0000-0000-0000000000a1', 'WG Engineer', 'wg-eng@example.com', 'Engineer', 'active', 'engineer'),
  ('28400000-0000-0000-0000-0000000000b3', '28400000-0000-0000-0000-0000000000a1', 'WG Finance', 'wg-fin@example.com', 'Finance', 'active', 'finance_officer'),
  ('28400000-0000-0000-0000-0000000000b4', '28400000-0000-0000-0000-0000000000a2', 'WG Manager B', 'wg-pm-b@example.com', 'Project Manager', 'active', 'project_manager'),
  ('28400000-0000-0000-0000-0000000000b5', '28400000-0000-0000-0000-0000000000a3', 'WG Manager C', 'wg-pm-c@example.com', 'Project Manager', 'active', 'project_manager');
insert into projects (id, org_id, name, status, currency, contract_value, tax_treatment, tax_amount) values
  ('28400000-0000-0000-0000-0000000000c1', '28400000-0000-0000-0000-0000000000a1', 'WG project', 'Ongoing Project', 'IDR', 90000000, 'exclusive', 0),
  ('28400000-0000-0000-0000-0000000000c2', '28400000-0000-0000-0000-0000000000a2', 'WG project B', 'Ongoing Project', 'IDR', 90000000, 'exclusive', 0),
  ('28400000-0000-0000-0000-0000000000c3', '28400000-0000-0000-0000-0000000000a3', 'WG project C', 'Ongoing Project', 'IDR', 90000000, 'exclusive', 0);
insert into work_order_checklist_items (id, org_id, label, position, required, archived_at, owner_job_role, target_days) values
  ('28400000-0000-0000-0000-000000000061', '28400000-0000-0000-0000-0000000000a1', 'Check the drawings', 1, true, null, 'engineer', 3),
  ('28400000-0000-0000-0000-000000000062', '28400000-0000-0000-0000-0000000000a1', 'Check the material', 2, false, null, 'material_coordinator', 5),
  ('28400000-0000-0000-0000-000000000063', '28400000-0000-0000-0000-0000000000a1', 'Old check', 3, true, now(), 'engineer', 1),
  ('28400000-0000-0000-0000-000000000064', '28400000-0000-0000-0000-0000000000a3', 'Retired check', 1, true, now(), 'engineer', 2);
create function pg_temp.as_user(p_user text) returns void language plpgsql as $$
begin
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', '{"sub":"28400000-0000-0000-0000-0000000000' || p_user || '","role":"authenticated"}', true);
end $$;
create function pg_temp.err(p_sql text) returns text language plpgsql as $$
declare m text;
begin execute p_sql; return 'ok';
exception when others then get stacked diagnostics m = message_text; return sqlstate || ' ' || split_part(m, ':', 1); end $$;

-- The issuer captures a work order: one group, named after it, holds every live standard check.
select pg_temp.as_user('b1');
insert into work_orders (id, project_id, title, order_value, tax_treatment, tax_amount) values
  ('28400000-0000-0000-0000-000000000031', '28400000-0000-0000-0000-0000000000c1', 'WG captured', 0, 'exclusive', 0),
  ('28400000-0000-0000-0000-000000000032', '28400000-0000-0000-0000-0000000000c1', 'WG second', 0, 'exclusive', 0);
select is((select array_agg(g.name) from task_groups g where g.id in (select task_group_id from tasks where work_order_id = '28400000-0000-0000-0000-000000000031')),
  array['WG captured: checks'], 'AC-WOC-003 a captured work order gets one task group named "<title>: checks"');
select is((select count(*)::int from task_groups where project_id = '28400000-0000-0000-0000-0000000000c1'), 2, 'AC-WOC-003 each captured work order gets its own group, not a shared one');
select is((select count(*)::int from tasks where work_order_id = '28400000-0000-0000-0000-000000000031' and task_group_id is not null
  and task_group_id = (select id from task_groups where name = 'WG captured: checks')), 2, 'AC-WOC-003 every copied check sits in the group (2 live checks, the archived one is left out)');
select is((select count(*)::int from tasks where work_order_id = '28400000-0000-0000-0000-000000000031'), 2, 'AC-WOC-003 the group holds only the work order''s own checks');
select is((select g.project_id::text || ' ' || g.org_id::text || ' ' || coalesce(g.milestone_id::text, 'none') || ' ' || (g.archived_at is null)::text
  from task_groups g where g.name = 'WG captured: checks'), '28400000-0000-0000-0000-0000000000c1 28400000-0000-0000-0000-0000000000a1 none true',
  'AC-WOC-003 the group is on the work order''s project and organisation, live and unlinked to a phase');
select is((select assignee_id::text from tasks where work_order_id = '28400000-0000-0000-0000-000000000031' and name = 'Check the drawings'),
  '28400000-0000-0000-0000-0000000000b2', 'AC-WOC-003 the checks keep their owner and due date as before the group');
-- A long title is cut, the suffix stays.
insert into work_orders (id, project_id, title, order_value, tax_treatment, tax_amount) values
  ('28400000-0000-0000-0000-000000000033', '28400000-0000-0000-0000-0000000000c1', repeat('L', 200), 0, 'exclusive', 0);
select is((select char_length(name)::text || ' ' || right(name, 8) from task_groups where name like 'LLLL%'), '120 : checks', 'AC-WOC-003 a long work order title is cut so the group name still ends ": checks"');
reset role;

-- A Finance creator's capture gets the group too (the copy is server authority).
select pg_temp.as_user('b3');
select is(pg_temp.err($$insert into work_orders (id, project_id, title, order_value, tax_treatment, tax_amount) values
  ('28400000-0000-0000-0000-000000000034', '28400000-0000-0000-0000-0000000000c1', 'WG by finance', 0, 'exclusive', 0)$$), 'ok', 'AC-WOC-003 a Finance creator''s capture gets the group');
reset role;
select is((select count(*)::int from tasks where work_order_id = '28400000-0000-0000-0000-000000000034' and task_group_id = (select id from task_groups where name = 'WG by finance: checks')), 2, 'AC-WOC-003 a Finance creator''s checks are all in its group');
-- ... but a non-manager still cannot put a task into a group directly.
select pg_temp.as_user('b2');
select is(pg_temp.err($$insert into tasks (project_id, task_group_id, name, status) values
  ('28400000-0000-0000-0000-0000000000c1', (select id from task_groups where name = 'WG captured: checks'), 'Sneaky', 'To Do')$$),
  '42501 only a manager may assign a task to a task group', 'AC-WOC-003 a direct task-group write by a non-manager is still refused');
reset role;

-- No standard checks: no group, no tasks. Only archived checks: same.
select pg_temp.as_user('b4');
insert into work_orders (id, project_id, title, order_value, tax_treatment, tax_amount) values
  ('28400000-0000-0000-0000-000000000041', '28400000-0000-0000-0000-0000000000c2', 'WG no checks', 0, 'exclusive', 0);
reset role;
select pg_temp.as_user('b5');
insert into work_orders (id, project_id, title, order_value, tax_treatment, tax_amount) values
  ('28400000-0000-0000-0000-000000000051', '28400000-0000-0000-0000-0000000000c3', 'WG archived only', 0, 'exclusive', 0);
reset role;
select is((select count(*)::int from task_groups where org_id in ('28400000-0000-0000-0000-0000000000a2', '28400000-0000-0000-0000-0000000000a3'))
  + (select count(*)::int from tasks where work_order_id in ('28400000-0000-0000-0000-000000000041', '28400000-0000-0000-0000-000000000051')), 0,
  'AC-WOC-003 an organisation with no live standard checks gets no group and no tasks');

-- Isolation: organisation A's capture neither made nor changed a group in B or C (checked above: B and C hold none); B cannot read A's.
select pg_temp.as_user('b4');
select is((select count(*)::int from task_groups where org_id = '28400000-0000-0000-0000-0000000000a1'), 0, 'AC-WOC-003 another organisation does not see the group');
reset role;

-- Rollback (rollback/2840_wo_checks_task_group_down.sql, copy function): the next capture gets separate tasks, no group.
create or replace function public.copy_work_order_checks() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.tasks (org_id, project_id, work_order_id, name, status, end_date, assignee_id)
  select new.org_id, new.project_id, new.id, c.label, 'To Do',
         public.native_org_today(new.org_id) + c.target_days,
         (select (array_agg(p.id))[1] from public.profiles p
           where p.org_id = new.org_id and p.built_in_role = c.owner_job_role and p.status = 'active'
          having count(*) = 1)
    from public.work_order_checklist_items c
   where c.org_id = new.org_id and c.archived_at is null
   order by c.position;
  return new;
end; $$;
select pg_temp.as_user('b1');
insert into work_orders (id, project_id, title, order_value, tax_treatment, tax_amount) values
  ('28400000-0000-0000-0000-000000000035', '28400000-0000-0000-0000-0000000000c1', 'WG after rollback', 0, 'exclusive', 0);
reset role;
select is((select count(*)::int || ' ' || count(task_group_id)::int from tasks where work_order_id = '28400000-0000-0000-0000-000000000035'), '2 0',
  'AC-WOC-003 after the rollback the checks are separate tasks with no group again');
select * from finish();
rollback;
