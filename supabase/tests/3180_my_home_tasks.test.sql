-- 3180_my_home_tasks.test.sql: a home reads exact task counts and only the rows it draws (#2970), by the rules My Tasks uses.
-- The volume part gives one person 5,000 finished tasks: no home answer may grow with them.
begin;
create extension if not exists pgtap;
select plan(35);

insert into organizations (id, name, default_currency, default_timezone) values
  ('31800000-0000-0000-0000-00000000000a', 'MHT Org', 'IDR', 'UTC'),
  ('31800000-0000-0000-0000-00000000000b', 'MHT Other', 'IDR', 'UTC');
insert into auth.users (id, email)
select ('31800000-0000-0000-0000-0000000000' || k)::uuid, 'mht-' || k || '@example.com' from unnest(array['a1','a2','a3','b1']) k;
insert into profiles (id, org_id, full_name, email, role, status) values
  ('31800000-0000-0000-0000-0000000000a1', '31800000-0000-0000-0000-00000000000a', 'Ani Engineer', 'mht-a1@example.com', 'Engineer', 'active'),
  ('31800000-0000-0000-0000-0000000000a2', '31800000-0000-0000-0000-00000000000a', 'Budi Manager', 'mht-a2@example.com', 'Project Manager', 'active'),
  ('31800000-0000-0000-0000-0000000000a3', '31800000-0000-0000-0000-00000000000a', 'Citra Idle',   'mht-a3@example.com', 'Engineer', 'active'),
  ('31800000-0000-0000-0000-0000000000b1', '31800000-0000-0000-0000-00000000000b', 'Other Admin',  'mht-b1@example.com', 'Admin', 'active');
insert into projects (id, org_id, name, short_name, code, status, project_manager_id) values
  ('31800000-0000-0000-0000-000000000011', '31800000-0000-0000-0000-00000000000a', 'North River Contract', 'Jetty', 'MHT-1', 'Ongoing Project', '31800000-0000-0000-0000-0000000000a2'),
  ('31800000-0000-0000-0000-000000000012', '31800000-0000-0000-0000-00000000000a', 'Tank', null, 'MHT-2', 'Ongoing Project', '31800000-0000-0000-0000-0000000000a2'),
  ('31800000-0000-0000-0000-000000000013', '31800000-0000-0000-0000-00000000000a', 'Not Managed', null, 'MHT-3', 'Ongoing Project', null);

-- The home's day is Wednesday 2026-06-10, so its week ends on Sunday 2026-06-14.
insert into tasks (id, org_id, project_id, name, status, end_date, archived_at, assignee_id, created_at)
select ('31800000-0000-0000-0000-0000000000' || k)::uuid, '31800000-0000-0000-0000-00000000000a',
       case p when 'J' then '31800000-0000-0000-0000-000000000011'::uuid when 'T' then '31800000-0000-0000-0000-000000000012'::uuid
              when 'N' then '31800000-0000-0000-0000-000000000013'::uuid end,
       'Task ' || k, s::task_status, d::date, case when a then now() end,
       case when mine then '31800000-0000-0000-0000-0000000000a1'::uuid end, '2026-01-01'::timestamptz + make_interval(mins => m)
  from (values
    ('41', null, 'To Do',       null,         false, true,  1),
    ('42', 'J',  'In Progress', '2026-06-14', false, true,  2),
    ('43', 'T',  'To Do',       '2026-06-09', false, true,  3),
    ('44', 'J',  'Blocked',     '2026-06-10', false, true,  4),
    ('45', 'T',  'Done',        '2026-05-01', false, true,  5),
    ('46', 'J',  'To Do',       '2026-06-15', false, true,  6),
    ('47', 'J',  'To Do',       '2026-06-01', false, true,  7),
    ('48', 'J',  'Blocked',     '2026-06-02', true,  true,  8),
    ('49', 'J',  'To Do',       '2026-06-01', false, false, 9),
    ('50', 'N',  'To Do',       '2026-06-01', false, false, 10)) v(k, p, s, d, a, mine, m);
update tasks set tombstoned_at = now() where id = '31800000-0000-0000-0000-000000000047';

create function pg_temp.act(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub":"31800000-0000-0000-0000-0000000000' || p_user || '","role":"authenticated"}', true) $$;
create function pg_temp.run(p_user text, p_call text) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform pg_temp.act(p_user);
  execute 'set local role authenticated';
  execute 'select ' || p_call into v;
  execute 'reset role';
  return v;
end $$;
create function pg_temp.home(p_user text, p_day text default '2026-06-10') returns jsonb language sql as $$
  select pg_temp.run(p_user, format('public.my_home_tasks(%L::date)', p_day)) $$;
create function pg_temp.page(p_user text, p_args text default '') returns jsonb language sql as $$
  select pg_temp.run(p_user, 'public.my_tasks_page(' || concat_ws(', ', 'p_today => ''2026-06-10''', nullif(p_args, '')) || ')') $$;
create function pg_temp.ids(p jsonb) returns text language sql as $$
  select coalesce(string_agg(right(r ->> 'id', 2), ',' order by n), '') from jsonb_array_elements(p) with ordinality x(r, n) $$;

-- The one rule for open, late and due.
select is((select array_agg(public.task_is_open(s) order by s) from unnest(enum_range(null::task_status)) s),
  (select array_agg(s <> 'Done' order by s) from unnest(enum_range(null::task_status)) s), 'MHT-01 every status but Done is open');
select is(public.task_is_late('To Do', '2026-06-09', '2026-06-10'), true, 'MHT-01 an open task is late the day after its due date');
select is(public.task_is_late('To Do', '2026-06-10', '2026-06-10'), false, 'MHT-01 a task due today is not late');
select is(public.task_is_late('Done', '2026-06-09', '2026-06-10'), false, 'MHT-01 a finished task is never late');
select is(public.task_is_late('To Do', null, '2026-06-10'), false, 'MHT-01 a task without a due date is never late');
select is(public.task_is_due_by('Blocked', '2026-06-10', '2026-06-10'), true, 'MHT-01 due by a day counts that day');
select is(public.task_is_due_by('Done', '2026-06-10', '2026-06-10'), false, 'MHT-01 a finished task is not due');
select is(public.task_is_due_by('To Do', null, '2026-06-10'), false, 'MHT-01 a task without a due date is not due');

select is(pg_temp.home('a1') - 'rows' - 'next', '{"today": "2026-06-10", "late": 2, "due_today": 1, "projects": {}}'::jsonb,
  'MHT-02 the counts: an archived late task counts, as in My Tasks; one removed at its source does not');
select is(pg_temp.ids(pg_temp.home('a1') -> 'rows'), '48,43,42,44', 'MHT-02 the rows: late by due date, then this week in list order');
select is(pg_temp.ids(pg_temp.home('a1') -> 'next'), '41,48,43,44,42', 'MHT-02 what comes next: undated first, then by due date, five at most');
select is(pg_temp.home('a1') -> 'rows' -> 1, '{"id": "31800000-0000-0000-0000-000000000043", "name": "Task 43", "end_date": "2026-06-09", "project": {"name": "Tank", "short_name": null}, "project_id": "31800000-0000-0000-0000-000000000012"}'::jsonb,
  'MHT-02 a row holds only what the home draws');
select is(pg_temp.ids(pg_temp.home('a1', '2026-06-14') -> 'rows'), '48,43,44,42', 'MHT-02 on Sunday the week ends that day');
select is(pg_temp.ids(pg_temp.home('a1', '2026-06-15') -> 'rows'), '48,43,44,42,46', 'MHT-02 on Monday a new week starts');
select is(pg_temp.home('a1', null), pg_temp.home('a1', public.org_today('31800000-0000-0000-0000-00000000000a')::text), 'MHT-02 without a day, the organisation''s day decides');

select is(pg_temp.home('a1') -> 'late', pg_temp.page('a1') -> 'late', 'MHT-03 the home and My Tasks count the same late tasks');
select is(pg_temp.home('a1') -> 'rows' -> 0 ->> 'id', pg_temp.page('a1') -> 'rows' -> 0 ->> 'id', 'MHT-03 and name the same first late task');
select is(jsonb_array_length(pg_temp.home('a1') -> 'rows')::text, pg_temp.page('a1', 'p_due_by => ''2026-06-14''') ->> 'total', 'MHT-03 and the same tasks due by the end of the week');

select is(pg_temp.home('a2') -> 'projects', '{"31800000-0000-0000-0000-000000000011": 1, "31800000-0000-0000-0000-000000000012": 1}'::jsonb,
  'MHT-04 a manager gets the late count of each project they manage, whoever does the task, without archived tasks');
select is(pg_temp.home('a2') - 'projects', '{"today": "2026-06-10", "late": 0, "due_today": 0, "rows": [], "next": []}'::jsonb, 'MHT-04 and none of the engineer''s tasks as their own');
select is(pg_temp.home('a3'), '{"today": "2026-06-10", "late": 0, "due_today": 0, "rows": [], "next": [], "projects": {}}'::jsonb, 'MHT-05 a colleague with no tasks reads none of hers');
select is(pg_temp.home('b1'), '{"today": "2026-06-10", "late": 0, "due_today": 0, "rows": [], "next": [], "projects": {}}'::jsonb, 'MHT-05 another organisation reads nothing');
-- A manager named on another organisation's project (which the database refuses, so its check is off here) reads nothing there.
set local session_replication_role = replica;
update projects set project_manager_id = '31800000-0000-0000-0000-0000000000b1' where id = '31800000-0000-0000-0000-000000000013';
set local session_replication_role = origin;
select is(pg_temp.home('b1') -> 'projects', '{}'::jsonb, 'MHT-05 the row rules decide, not the manager name on the project');
select is((select prosecdef from pg_proc where oid = 'public.my_home_tasks(date)'::regprocedure), false, 'MHT-05 the read runs as the caller');
select ok(not has_function_privilege('anon', 'public.my_home_tasks(date)', 'execute'), 'MHT-05 a visitor cannot call it');

-- Volume: 5,000 finished tasks for the engineer, on a managed project.
create temp table before_volume as
select pg_temp.home('a1') as engineer, pg_temp.home('a2') as manager, pg_temp.run('a1', 'public.my_home()') -> 'tasks' as phone,
       pg_temp.run('a1', 'public.my_home_needs()') #> '{sources,myTasks}' as engineer_needs,
       pg_temp.run('a2', 'public.my_home_needs()') #> '{sources,projectTasks}' as manager_needs;
insert into tasks (org_id, project_id, name, status, end_date, assignee_id, created_at)
select '31800000-0000-0000-0000-00000000000a', '31800000-0000-0000-0000-000000000011', 'Bulk ' || i, 'Done', '2020-01-01'::date + i,
       '31800000-0000-0000-0000-0000000000a1', '2025-01-01'::timestamptz + make_interval(mins => i)
  from generate_series(1, 5000) i;
select is(pg_temp.page('a1') ->> 'done', '5001', 'MHT-06 the person has 5,001 finished tasks');
select is(pg_temp.home('a1'), (select engineer from before_volume), 'MHT-06 and the engineer''s home answer is the same');
select is(pg_temp.home('a2'), (select manager from before_volume), 'MHT-06 the manager''s too');
select is(pg_temp.run('a1', 'public.my_home()') -> 'tasks', (select phone from before_volume), 'MHT-06 the phone home''s too');
select is(pg_temp.ids((select phone from before_volume)), '47,43,44,42,46', 'MHT-06 which lists the same open tasks as before, soonest first');
select is(pg_temp.run('a1', 'public.my_home_needs()') #> '{sources,myTasks}', (select engineer_needs from before_volume), 'MHT-06 the waiting list carries no finished task of the engineer');
select is(pg_temp.run('a2', 'public.my_home_needs()') #> '{sources,projectTasks}', (select manager_needs from before_volume), 'MHT-06 nor of the manager''s projects');

-- Volume: 2,000 open tasks, all late.
insert into tasks (org_id, project_id, name, status, end_date, assignee_id, created_at)
select '31800000-0000-0000-0000-00000000000a', '31800000-0000-0000-0000-000000000012', 'Late ' || i, 'To Do', '2020-01-01'::date + i % 500,
       '31800000-0000-0000-0000-0000000000a1', '2026-02-01'::timestamptz + make_interval(mins => i)
  from generate_series(1, 2000) i;
select is(pg_temp.home('a1') -> 'late', '2002'::jsonb, 'MHT-07 the late count stays exact at 2,002');
select is(jsonb_array_length(pg_temp.home('a1') -> 'rows') + jsonb_array_length(pg_temp.home('a1') -> 'next'), 10, 'MHT-07 and each list holds five rows');
select is(pg_temp.home('a2') #> '{projects,31800000-0000-0000-0000-000000000012}', '2001'::jsonb, 'MHT-07 the manager''s project count is exact');

select * from finish();
rollback;
