-- 2890_calendar_tasks_window.test.sql
-- calendar_tasks() returns, for each role, exactly the rows, columns and order of the paged table read it replaces
-- (tasks with the assignee and project embeds, under the caller's own row rules). A second organisation sees none of them.
begin;
select plan(13);

-- The table read the calendar made before, as the caller sees it.
create or replace function pg_temp.plain(p_from date, p_to date, p_project uuid default null) returns jsonb
language sql stable as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id, 'name', t.name, 'status', t.status, 'project_id', t.project_id,
    'start_date', t.start_date, 'end_date', t.end_date, 'assignee_id', t.assignee_id, 'created_by', t.created_by,
    'assignee', (select jsonb_build_object('full_name', a.full_name) from public.profiles a where a.id = t.assignee_id),
    'project', (select jsonb_build_object('name', p.name, 'short_name', p.short_name) from public.projects p where p.id = t.project_id)
  ) order by t.end_date, t.id), '[]'::jsonb)
    from public.tasks t
   where t.end_date >= p_from and t.end_date < p_to and t.tombstoned_at is null and t.archived_at is null
     and (p_project is null or t.project_id = p_project);
$$;
grant execute on function pg_temp.plain(date, date, uuid) to authenticated;

insert into organizations (id, name) values ('28900000-0000-0000-0000-000000000002', 'CT Org B');
insert into auth.users (id, email) values ('28900000-0000-0000-0000-0000000000b1', 'ct-b-admin@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('28900000-0000-0000-0000-0000000000b1', '28900000-0000-0000-0000-000000000002', 'B Admin', 'ct-b-admin@example.com', 'Admin', 'active');

-- One archived and one tombstoned task in the window: neither is listed.
update tasks set archived_at = now() where id = (select id from tasks where end_date >= '2025-09-01' order by id limit 1);
update tasks set tombstoned_at = now() where id = (select id from tasks where end_date >= '2025-09-01' and archived_at is null order by id desc limit 1);

set local role authenticated;

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}';
select ok(jsonb_array_length(public.calendar_tasks('2000-01-01', '2100-01-01')) > 0, 'Admin: the seed window is not empty');
select is(public.calendar_tasks('2000-01-01', '2100-01-01'), pg_temp.plain('2000-01-01', '2100-01-01'), 'Admin: equals the table read');
select is(public.calendar_tasks('2025-09-01', '2025-10-01'), pg_temp.plain('2025-09-01', '2025-10-01'), 'Admin: a month window equals the table read');
select is(public.calendar_tasks('2000-01-01', '2100-01-01', '41000000-0000-0000-0000-000000000001'),
  pg_temp.plain('2000-01-01', '2100-01-01', '41000000-0000-0000-0000-000000000001'), 'Admin: one project equals the table read');
select ok(not exists (select 1 from jsonb_array_elements(public.calendar_tasks('2000-01-01', '2100-01-01')) e
  join tasks t on t.id = (e->>'id')::uuid where t.archived_at is not null or t.tombstoned_at is not null), 'archived and tombstoned tasks are left out');

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is(public.calendar_tasks('2000-01-01', '2100-01-01'), pg_temp.plain('2000-01-01', '2100-01-01'), 'Executive: equals the table read');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(public.calendar_tasks('2000-01-01', '2100-01-01'), pg_temp.plain('2000-01-01', '2100-01-01'), 'Project Manager: equals the table read');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select is(public.calendar_tasks('2000-01-01', '2100-01-01'), pg_temp.plain('2000-01-01', '2100-01-01'), 'Finance: equals the table read');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
select is(public.calendar_tasks('2000-01-01', '2100-01-01'), pg_temp.plain('2000-01-01', '2100-01-01'), 'Engineer: equals the table read');
select ok(jsonb_array_length(public.calendar_tasks('2000-01-01', '2100-01-01')) > 0, 'Engineer: sees tasks');

set local request.jwt.claims = '{"sub":"28900000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is(public.calendar_tasks('2000-01-01', '2100-01-01'), '[]'::jsonb, 'second organisation: none of the first organisation''s tasks');

reset role;
set local role anon;
select throws_ok($$ select public.calendar_tasks('2000-01-01', '2100-01-01') $$, '42501', null, 'signed out: refused');
reset role;
select is((select prosecdef from pg_proc where oid = 'public.calendar_tasks(date, date, uuid)'::regprocedure), false, 'security invoker');

select * from finish();
rollback;
