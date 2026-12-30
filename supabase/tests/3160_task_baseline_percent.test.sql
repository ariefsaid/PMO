-- 3160_task_baseline_percent.test.sql — #1574: task baseline dates and percent complete.
-- Isolated orgs, UUID prefix 31600000-….
-- MUTATION: make mut:tb_role always pass and every "may not change the baseline" case goes red; remove mut:tb_org and the
-- other-organisation function case goes red; remove 'percent_complete' from k_assignee_allowed and 'the assignee sets the
-- percent' goes red; remove mut:tp_parent and 'a task with subtasks refuses a percent' goes red.
begin;
create extension if not exists pgtap;
select plan(59);

insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  ('31600000-0000-0000-0000-000000000001', 'Baseline Org (3160)', 'IDR', 'UTC', true),
  ('31600000-0000-0000-0000-000000000002', 'Other Org (3160)', 'IDR', 'UTC', true);
insert into auth.users (id, email)
  select ('31600000-0000-0000-0000-0000000000' || k)::uuid, k || '@baseline3160.example'
    from unnest(array['a1','a2','a3','a4','a5','a6','a7','a8','a9','e1','e2']) k;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('31600000-0000-0000-0000-0000000000a1', '31600000-0000-0000-0000-000000000001', 'Admin 3160',    'a1@baseline3160.example', 'Admin', 'active', null),
  ('31600000-0000-0000-0000-0000000000a2', '31600000-0000-0000-0000-000000000001', 'PM 3160',       'a2@baseline3160.example', 'Project Manager', 'active', null),
  ('31600000-0000-0000-0000-0000000000a3', '31600000-0000-0000-0000-000000000001', 'Exec 3160',     'a3@baseline3160.example', 'Executive', 'active', null),
  ('31600000-0000-0000-0000-0000000000a4', '31600000-0000-0000-0000-000000000001', 'Finance 3160',  'a4@baseline3160.example', 'Finance', 'active', null),
  ('31600000-0000-0000-0000-0000000000a5', '31600000-0000-0000-0000-000000000001', 'Creator 3160',  'a5@baseline3160.example', 'Engineer', 'active', null),
  ('31600000-0000-0000-0000-0000000000a6', '31600000-0000-0000-0000-000000000001', 'Assignee 3160', 'a6@baseline3160.example', 'Engineer', 'active', null),
  ('31600000-0000-0000-0000-0000000000a7', '31600000-0000-0000-0000-000000000001', 'Planner 3160',  'a7@baseline3160.example', 'Engineer', 'active', 'planner'),
  ('31600000-0000-0000-0000-0000000000a8', '31600000-0000-0000-0000-000000000001', 'Foreman 3160',  'a8@baseline3160.example', 'Engineer', 'active', 'foreman'),
  ('31600000-0000-0000-0000-0000000000a9', '31600000-0000-0000-0000-000000000001', 'Left PM 3160',  'a9@baseline3160.example', 'Project Manager', 'disabled', null),
  ('31600000-0000-0000-0000-0000000000e1', '31600000-0000-0000-0000-000000000002', 'Other Admin',   'e1@baseline3160.example', 'Admin', 'active', null),
  ('31600000-0000-0000-0000-0000000000e2', '31600000-0000-0000-0000-000000000002', 'Other PM',      'e2@baseline3160.example', 'Project Manager', 'active', null);
insert into projects (id, org_id, name, status) values
  ('31600000-0000-0000-0000-0000000000b1', '31600000-0000-0000-0000-000000000001', 'Baseline project', 'Ongoing Project'),
  ('31600000-0000-0000-0000-0000000000b2', '31600000-0000-0000-0000-000000000001', 'Connected project', 'Ongoing Project'),
  ('31600000-0000-0000-0000-0000000000b9', '31600000-0000-0000-0000-000000000002', 'Foreign project', 'Ongoing Project');
-- b1: a parent (c1) with two dated leaves (c2, c3), one with only a due date (c4), one undated (c5), one archived (c6).
insert into tasks (id, org_id, project_id, name, status, parent_task_id, start_date, end_date, assignee_id, created_by, archived_at) values
  ('31600000-0000-0000-0000-0000000000c1', '31600000-0000-0000-0000-000000000001', '31600000-0000-0000-0000-0000000000b1', 'Parent', 'To Do', null, '2027-01-01', '2027-12-01', null, null, null),
  ('31600000-0000-0000-0000-0000000000c2', '31600000-0000-0000-0000-000000000001', '31600000-0000-0000-0000-0000000000b1', 'Leaf two', 'In Progress', '31600000-0000-0000-0000-0000000000c1', '2027-03-02', '2027-03-05', '31600000-0000-0000-0000-0000000000a6', '31600000-0000-0000-0000-0000000000a5', null),
  ('31600000-0000-0000-0000-0000000000c3', '31600000-0000-0000-0000-000000000001', '31600000-0000-0000-0000-0000000000b1', 'Leaf three', 'To Do', '31600000-0000-0000-0000-0000000000c1', '2027-03-10', '2027-03-26', '31600000-0000-0000-0000-0000000000a8', null, null),
  ('31600000-0000-0000-0000-0000000000c4', '31600000-0000-0000-0000-000000000001', '31600000-0000-0000-0000-0000000000b1', 'Due only', 'To Do', null, null, '2027-04-09', '31600000-0000-0000-0000-0000000000a4', null, null),
  ('31600000-0000-0000-0000-0000000000c5', '31600000-0000-0000-0000-000000000001', '31600000-0000-0000-0000-0000000000b1', 'No dates', 'To Do', null, null, null, '31600000-0000-0000-0000-0000000000a8', null, null),
  ('31600000-0000-0000-0000-0000000000c6', '31600000-0000-0000-0000-000000000001', '31600000-0000-0000-0000-0000000000b1', 'Archived', 'To Do', null, '2027-05-01', '2027-05-02', null, null, now()),
  ('31600000-0000-0000-0000-0000000000c7', '31600000-0000-0000-0000-000000000001', '31600000-0000-0000-0000-0000000000b2', 'Connected', 'To Do', null, '2027-03-02', '2027-03-05', null, null, null),
  ('31600000-0000-0000-0000-0000000000c9', '31600000-0000-0000-0000-000000000002', '31600000-0000-0000-0000-0000000000b9', 'Foreign', 'To Do', null, '2027-03-02', '2027-03-05', null, null, null);

create function pg_temp.act(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '31600000-0000-0000-0000-0000000000' || p_user, 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp.act(text) to authenticated;

-- ── columns, grants, history ─────────────────────────────────────────────────────────────────────────────
select is((select array_agg(column_name::text || ':' || data_type order by column_name::text) from information_schema.columns
            where table_schema = 'public' and table_name = 'tasks' and column_name in ('baseline_start', 'baseline_end', 'percent_complete') and is_nullable = 'YES'),
  array['baseline_end:date', 'baseline_start:date', 'percent_complete:smallint'], 'three nullable columns: two dates and a whole number');
select ok((select captured ?& array['baseline_start', 'baseline_end', 'percent_complete'] from record_history_config where entity_type = 'task'),
  'a change of the baseline or the percent is kept in the task history');
select ok(not has_function_privilege('anon', 'public.set_project_baseline(uuid)', 'execute')
      and not has_function_privilege('anon', 'public.clear_project_baseline(uuid)', 'execute'), 'anon may call neither function');
select ok(not (select bool_or(prosecdef) from pg_proc where proname in ('set_project_baseline', 'clear_project_baseline')),
  'both functions run as the caller, so the access rules judge every row');

-- ── an Admin and a Project Manager may set, replace and clear ────────────────────────────────────────────
set local role authenticated;
select pg_temp.act('a2');
select is(public.set_project_baseline('31600000-0000-0000-0000-0000000000b1'), 3, 'a Project Manager saves the baseline of the three dated leaves');
select is((select array_agg(name || ' ' || baseline_start || ' ' || baseline_end order by name) from tasks
            where project_id = '31600000-0000-0000-0000-0000000000b1' and baseline_start is not null),
  array['Due only 2027-04-09 2027-04-09', 'Leaf three 2027-03-10 2027-03-26', 'Leaf two 2027-03-02 2027-03-05'],
  'the plan holds the dates; a task with one date holds that day; the parent, the undated and the archived task hold none');
select is((select count(*)::int from tasks where project_id = '31600000-0000-0000-0000-0000000000b1' and baseline_start is not null
            and baseline_set_by = '31600000-0000-0000-0000-0000000000a2' and baseline_set_at is not null), 3, 'the database stamps who set it and when');
update tasks set end_date = '2027-03-12' where id = '31600000-0000-0000-0000-0000000000c2';
select is((select baseline_end from tasks where id = '31600000-0000-0000-0000-0000000000c2'), '2027-03-05'::date, 'a later change of the dates does not move the baseline');
select pg_temp.act('a1');
select is(public.set_project_baseline('31600000-0000-0000-0000-0000000000b1'), 3, 'an Admin replaces the baseline');
select is((select baseline_end || ' ' || (baseline_set_by = '31600000-0000-0000-0000-0000000000a1') from tasks where id = '31600000-0000-0000-0000-0000000000c2'), '2027-03-12 true',
  'the new plan and its author replace the old ones');
select is((select count(*)::int from tasks where project_id = '31600000-0000-0000-0000-0000000000b1' and baseline_set_by = '31600000-0000-0000-0000-0000000000a1'), 3,
  'a task whose dates did not change carries the new author too');
select lives_ok($$update tasks set baseline_start = '2027-03-01', baseline_end = '2027-03-06' where id = '31600000-0000-0000-0000-0000000000c2'$$, 'an Admin may change the columns directly');
select throws_ok($$update tasks set baseline_start = null where id = '31600000-0000-0000-0000-0000000000c2'$$, '23514', null, 'one baseline date alone is refused');
select throws_ok($$update tasks set baseline_end = '2027-02-01' where id = '31600000-0000-0000-0000-0000000000c2'$$, '23514', null, 'a baseline end before its start is refused');
update tasks set baseline_set_by = '31600000-0000-0000-0000-0000000000a3' where id = '31600000-0000-0000-0000-0000000000c2';
select is((select baseline_set_by from tasks where id = '31600000-0000-0000-0000-0000000000c2'), '31600000-0000-0000-0000-0000000000a1'::uuid, 'nobody can name another author');

-- ── everyone else is refused, by the function and by a direct write ──────────────────────────────────────
-- Exec, Finance (assignee), the creator, the assignee, a planner, a foreman (assignee), a PM who left; then another organisation.
select pg_temp.act('a3');
select throws_ok($$select public.set_project_baseline('31600000-0000-0000-0000-0000000000b1')$$, '42501', 'only an Admin or a Project Manager can set a baseline', 'an Executive may not set the baseline');
select throws_ok($$select public.clear_project_baseline('31600000-0000-0000-0000-0000000000b1')$$, '42501', 'only an Admin or a Project Manager can set a baseline', 'an Executive may not clear the baseline');
select throws_ok($$update tasks set baseline_end = '2027-06-01' where id = '31600000-0000-0000-0000-0000000000c2'$$, '42501', null, 'an Executive may not change the baseline of a task they may edit');
select throws_ok($$insert into tasks (org_id, project_id, name, baseline_start, baseline_end) values ('31600000-0000-0000-0000-000000000001', '31600000-0000-0000-0000-0000000000b1', 'Sneak', '2027-01-01', '2027-01-02')$$,
  '42501', null, 'an Executive may not create a task with a baseline');
select pg_temp.act('a4');
select throws_ok($$select public.set_project_baseline('31600000-0000-0000-0000-0000000000b1')$$, '42501', null, 'Finance may not set the baseline');
select throws_ok($$update tasks set baseline_end = '2027-06-01' where id = '31600000-0000-0000-0000-0000000000c4'$$, '42501', null, 'Finance may not change the baseline of its own task');
select pg_temp.act('a5');
select throws_ok($$select public.set_project_baseline('31600000-0000-0000-0000-0000000000b1')$$, '42501', null, 'an Engineer may not set the baseline');
select throws_ok($$update tasks set baseline_end = '2027-06-01' where id = '31600000-0000-0000-0000-0000000000c2'$$, '42501', null, 'the creator of a task may not change its baseline');
select throws_ok($$insert into tasks (org_id, project_id, name, baseline_start, baseline_end) values ('31600000-0000-0000-0000-000000000001', '31600000-0000-0000-0000-0000000000b1', 'Sneak', '2027-01-01', '2027-01-02')$$,
  '42501', null, 'an Engineer may not create a task with a baseline');
select lives_ok($$update tasks set end_date = '2027-03-13' where id = '31600000-0000-0000-0000-0000000000c2'$$, 'the creator still changes the dates');
select pg_temp.act('a6');
select throws_ok($$update tasks set baseline_end = '2027-06-01' where id = '31600000-0000-0000-0000-0000000000c2'$$, '42501', null, 'the assignee may not change the baseline');
select pg_temp.act('a7');
select throws_ok($$select public.set_project_baseline('31600000-0000-0000-0000-0000000000b1')$$, '42501', null, 'a planner may not set the baseline');
select throws_ok($$update tasks set baseline_end = '2027-06-01' where id = '31600000-0000-0000-0000-0000000000c2'$$, '42501', null, 'a planner may not change the baseline of a task');
select pg_temp.act('a8');
select throws_ok($$select public.set_project_baseline('31600000-0000-0000-0000-0000000000b1')$$, '42501', null, 'a light account may not set the baseline');
select throws_ok($$update tasks set baseline_end = '2027-06-01' where id = '31600000-0000-0000-0000-0000000000c3'$$, '42501', null, 'a light account may not change the baseline of its own task');
select pg_temp.act('a9');
select throws_ok($$select public.set_project_baseline('31600000-0000-0000-0000-0000000000b1')$$, '42501', null, 'a Project Manager who left may not set the baseline');
select pg_temp.act('e1');
select throws_ok($$select public.set_project_baseline('31600000-0000-0000-0000-0000000000b1')$$, '42501', null, 'an Admin of another organisation may not set the baseline');
select throws_ok($$select public.clear_project_baseline('31600000-0000-0000-0000-0000000000b1')$$, '42501', null, 'an Admin of another organisation may not clear the baseline');
with w as (update tasks set baseline_end = '2027-06-01' where id = '31600000-0000-0000-0000-0000000000c2' returning 1) select is((select count(*)::int from w), 0, 'an Admin of another organisation reaches no row');
select pg_temp.act('e2');
select throws_ok($$select public.set_project_baseline('31600000-0000-0000-0000-0000000000b1')$$, '42501', null, 'a Project Manager of another organisation may not set the baseline');
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok($$select public.set_project_baseline('31600000-0000-0000-0000-0000000000b1')$$, '42501', null, 'a visitor who is not signed in may not set the baseline');
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select throws_ok($$update tasks set baseline_end = '2027-06-01' where id = '31600000-0000-0000-0000-0000000000c2'$$, '42501', null, 'a server key names no Admin or Project Manager, so it may not change the baseline');
reset role;
-- The access rules do not judge the table owner, so this case reaches the trigger's own organisation rule.
select pg_temp.act('e1');
select throws_ok($$update tasks set baseline_end = '2027-06-01' where id = '31600000-0000-0000-0000-0000000000c2'$$, '42501', null, 'the trigger itself refuses an Admin of another organisation');
select is((select baseline_start || ' ' || baseline_end from tasks where id = '31600000-0000-0000-0000-0000000000c2'), '2027-03-01 2027-03-06', 'after every refusal the baseline is unchanged');

-- ── percent complete ─────────────────────────────────────────────────────────────────────────────────────
set local role authenticated;
select pg_temp.act('a6');
select lives_ok($$update tasks set percent_complete = 40 where id = '31600000-0000-0000-0000-0000000000c2'$$, 'the assignee sets the percent of their own task');
select throws_ok($$update tasks set percent_complete = 101 where id = '31600000-0000-0000-0000-0000000000c2'$$, '23514', null, 'more than 100 is refused');
select throws_ok($$update tasks set percent_complete = -1 where id = '31600000-0000-0000-0000-0000000000c2'$$, '23514', null, 'less than 0 is refused');
with w as (update tasks set percent_complete = 10 where id = '31600000-0000-0000-0000-0000000000c5' returning 1) select is((select count(*)::int from w), 0, 'an assignee reaches no other task');
select pg_temp.act('a8');
select lives_ok($$update tasks set percent_complete = 30 where id = '31600000-0000-0000-0000-0000000000c5'$$, 'a light account sets the percent of its own task, as it sets the status');
select throws_ok($$update tasks set name = 'x' where id = '31600000-0000-0000-0000-0000000000c5'$$, '42501', null, 'and still nothing else');
select pg_temp.act('a3');
select lives_ok($$update tasks set percent_complete = 100 where id = '31600000-0000-0000-0000-0000000000c2'$$, 'an Executive sets the percent of any task');
select is((select status::text from tasks where id = '31600000-0000-0000-0000-0000000000c2'), 'In Progress', '100 percent does not make a task Done');
update tasks set percent_complete = 20 where id = '31600000-0000-0000-0000-0000000000c2';
select pg_temp.act('a6');
update tasks set percent_complete = 40 where id = '31600000-0000-0000-0000-0000000000c2';
update tasks set status = 'Done' where id = '31600000-0000-0000-0000-0000000000c2';
select is((select percent_complete::int from tasks where id = '31600000-0000-0000-0000-0000000000c2'), 100, 'marking a task Done sets 100');
update tasks set status = 'In Progress' where id = '31600000-0000-0000-0000-0000000000c2';
select is((select percent_complete from tasks where id = '31600000-0000-0000-0000-0000000000c2'), null, 'a reopened task does not keep the 100 that Done gave it');
update tasks set status = 'Done' where id = '31600000-0000-0000-0000-0000000000c2';
select is((select percent_complete from tasks where id = '31600000-0000-0000-0000-0000000000c2'), null, 'Done adds no number where none was typed: it already counts as 100');
update tasks set status = 'In Progress' where id = '31600000-0000-0000-0000-0000000000c2';
select pg_temp.act('a2');
select throws_ok($$update tasks set percent_complete = 50 where id = '31600000-0000-0000-0000-0000000000c1'$$, '23514', null, 'a task with subtasks refuses a percent');
update tasks set status = 'Done' where id = '31600000-0000-0000-0000-0000000000c1';
select is((select percent_complete from tasks where id = '31600000-0000-0000-0000-0000000000c1'), null, 'a task with subtasks stores no percent when it is marked Done');
update tasks set percent_complete = 60 where id = '31600000-0000-0000-0000-0000000000c5';
insert into tasks (org_id, project_id, name, parent_task_id) values ('31600000-0000-0000-0000-000000000001', '31600000-0000-0000-0000-0000000000b1', 'New child', '31600000-0000-0000-0000-0000000000c5');
select is((select percent_complete from tasks where id = '31600000-0000-0000-0000-0000000000c5'), null, 'a task that gets its first subtask loses its own percent');

-- ── clear, and a connected project ───────────────────────────────────────────────────────────────────────
select is(public.clear_project_baseline('31600000-0000-0000-0000-0000000000b1'), 3, 'a Project Manager clears the baseline');
select is((select count(*)::int from tasks where project_id = '31600000-0000-0000-0000-0000000000b1' and num_nonnulls(baseline_start, baseline_end, baseline_set_at, baseline_set_by) > 0), 0, 'no part of the baseline stays');
reset role;
insert into external_domain_ownership (org_id, external_tier, domain) values ('31600000-0000-0000-0000-000000000001', 'clickup', 'tasks');
insert into external_project_bindings (org_id, project_id, external_tier, external_container_id) values
  ('31600000-0000-0000-0000-000000000001', '31600000-0000-0000-0000-0000000000b2', 'clickup', 'list-3160');
set local role authenticated;
select pg_temp.act('a1');
select is(public.set_project_baseline('31600000-0000-0000-0000-0000000000b2'), 1, 'the baseline is the plan of the phases, so a project with a connected task list has one too');
select throws_ok($$update tasks set percent_complete = 10 where id = '31600000-0000-0000-0000-0000000000c7'$$, '42501', null, 'the connected system owns the progress of its tasks');
select pg_temp.act('a3');
select throws_ok($$update tasks set baseline_end = '2027-06-01' where id = '31600000-0000-0000-0000-0000000000c7'$$, '42501', null, 'an Executive may not change a connected task''s baseline either');

-- ── a person who set a baseline can still be deleted ─────────────────────────────────────────────────────
reset role;
select set_config('request.jwt.claims', '', true);
delete from profiles where id = '31600000-0000-0000-0000-0000000000a1';
select is((select baseline_start || ' ' || coalesce(baseline_set_by::text, 'none') from tasks where id = '31600000-0000-0000-0000-0000000000c7'), '2027-03-02 none', 'deleting the author keeps the baseline and drops the name');

select * from finish();
rollback;
