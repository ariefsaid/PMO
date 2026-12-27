-- 3117_calendar_tasks_compact.test.sql
-- calendar_tasks_compact() carries, for each role, exactly the tasks and names that calendar_tasks() returns. 2890 proves that
-- calendar_tasks() equals the table read under the caller's own row rules. A second organisation sees none of them.
begin;
select plan(13);

-- The compact answer written out again in the shape and order of calendar_tasks().
create or replace function pg_temp.full(p_from date, p_to date, p_project uuid default null) returns jsonb
language sql stable as $$
  with c as materialized (select public.calendar_tasks_compact(p_from, p_to, p_project)::jsonb as v)
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t->0, 'name', t->1, 'status', t->2, 'project_id', t->3, 'start_date', t->4, 'end_date', t->5, 'assignee_id', t->6, 'created_by', t->7,
    'assignee', (select jsonb_build_object('full_name', a->1) from jsonb_array_elements(c.v->'people') a where a->0 = t->6),
    'project', (select jsonb_build_object('name', p->1, 'short_name', p->2) from jsonb_array_elements(c.v->'projects') p where p->0 = t->3),
    'milestone_name', (select m->1 from jsonb_array_elements(c.v->'phases') m where m->0 = t->8)
  ) order by (t->>5)::date, (t->>0)::uuid), '[]'::jsonb)
    from c, jsonb_array_elements(c.v->'tasks') t;
$$;
grant execute on function pg_temp.full(date, date, uuid) to authenticated;

insert into organizations (id, name) values ('31170000-0000-0000-0000-000000000002', 'CT Org B');
insert into auth.users (id, email) values ('31170000-0000-0000-0000-0000000000b1', 'ctc-b-admin@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('31170000-0000-0000-0000-0000000000b1', '31170000-0000-0000-0000-000000000002', 'B Admin', 'ctc-b-admin@example.com', 'Admin', 'active');

-- 3094: one task linked straight to a phase, one through its task group, one with neither.
insert into project_milestones (id, org_id, project_id, name, sort_order) values
  ('31170000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001', 'CT direct phase', 90),
  ('31170000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001', 'CT group phase', 91);
insert into task_groups (id, org_id, project_id, name, milestone_id) values
  ('31170000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001', 'CT group', '31170000-0000-0000-0000-0000000000c2');
-- One archived and one tombstoned task in the window: neither is listed. Chosen before this test adds its own tasks, so it never picks one of them.
update tasks set archived_at = now() where id = (select id from tasks where end_date >= '2025-09-01' order by id limit 1);
update tasks set tombstoned_at = now() where id = (select id from tasks where end_date >= '2025-09-01' and archived_at is null order by id desc limit 1);

insert into tasks (id, org_id, project_id, name, status, end_date, milestone_id, task_group_id) values
  ('31170000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001', 'CT direct', 'To Do', '2031-01-05', '31170000-0000-0000-0000-0000000000c1', null),
  ('31170000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001', 'CT grouped', 'To Do', '2031-01-06', null, '31170000-0000-0000-0000-0000000000d1'),
  ('31170000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001', 'CT loose', 'To Do', '2031-01-07', null, null);

set local role authenticated;

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}';
select is(pg_temp.full('2000-01-01', '2100-01-01'), public.calendar_tasks('2000-01-01', '2100-01-01'), 'Admin: the same tasks and names');
select ok(jsonb_array_length(pg_temp.full('2000-01-01', '2100-01-01')) > 0, 'Admin: the seed window is not empty');
select is(pg_temp.full('2025-09-01', '2025-10-01'), public.calendar_tasks('2025-09-01', '2025-10-01'), 'Admin: one month');
select is(pg_temp.full('2000-01-01', '2100-01-01', '41000000-0000-0000-0000-000000000001'),
  public.calendar_tasks('2000-01-01', '2100-01-01', '41000000-0000-0000-0000-000000000001'), 'Admin: one project');
select is((select jsonb_agg(e->'milestone_name' order by e->>'name') from jsonb_array_elements(pg_temp.full('2031-01-01', '2031-02-01')) e where e->>'name' like 'CT %'),
  '["CT direct phase", "CT group phase", null]'::jsonb, 'direct phase, phase through the task group, no phase');

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is(pg_temp.full('2000-01-01', '2100-01-01'), public.calendar_tasks('2000-01-01', '2100-01-01'), 'Executive: the same tasks and names');

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(pg_temp.full('2000-01-01', '2100-01-01'), public.calendar_tasks('2000-01-01', '2100-01-01'), 'Project Manager: the same tasks and names');

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select is(pg_temp.full('2000-01-01', '2100-01-01'), public.calendar_tasks('2000-01-01', '2100-01-01'), 'Finance: the same tasks and names');

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
select is(pg_temp.full('2000-01-01', '2100-01-01'), public.calendar_tasks('2000-01-01', '2100-01-01'), 'Engineer: the same tasks and names');

set local request.jwt.claims = '{"sub":"31170000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is(public.calendar_tasks_compact('2000-01-01', '2100-01-01')::jsonb, '{"tasks": [], "projects": [], "people": [], "phases": []}'::jsonb,
  'second organisation: no task and no name of the first organisation');

reset role;
set local role anon;
select throws_ok($$ select public.calendar_tasks_compact('2000-01-01', '2100-01-01') $$, '42501', null, 'signed out: refused');
reset role;
select is((select prosecdef from pg_proc where oid = 'public.calendar_tasks_compact(date, date, uuid)'::regprocedure), false, 'security invoker');
select is((select provolatile::text from pg_proc where oid = 'public.calendar_tasks_compact(date, date, uuid)'::regprocedure), 's', 'stable: a read');

select * from finish();
rollback;
