-- 3094_phase_dates_done.test.sql
-- get_projects_milestone_dates returns the same rows as before plus `done`: the phase's effective % (input %, else the
-- share of leaf tasks Done, else 0) is at least 100, counting a task linked directly or through an active task group.
-- A second organisation sees none of the first organisation's phases.
begin;
select plan(15);

insert into organizations (id, name) values ('30940000-0000-0000-0000-000000000002', 'PD Org B');
insert into auth.users (id, email) values ('30940000-0000-0000-0000-0000000000b1', 'pd-b-admin@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('30940000-0000-0000-0000-0000000000b1', '30940000-0000-0000-0000-000000000002', 'PD B Admin', 'pd-b-admin@example.com', 'Admin', 'active');

-- p1 phases: A done by input 100, B done by all tasks Done, C open (one of two tasks Done), D done through a task group,
-- E has no tasks and no input (0 %), F has no date (never listed), G done by an archived task only being ignored.
insert into project_milestones (id, org_id, project_id, name, sort_order, target_date, input_pct) values
  ('30940000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001', 'PD A', 1, '2031-03-01', 100),
  ('30940000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001', 'PD B', 2, '2031-03-02', null),
  ('30940000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001', 'PD C', 3, '2031-03-03', null),
  ('30940000-0000-0000-0000-0000000000a4', '00000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001', 'PD D', 4, '2031-03-04', null),
  ('30940000-0000-0000-0000-0000000000a5', '00000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001', 'PD E', 5, '2031-03-05', null),
  ('30940000-0000-0000-0000-0000000000a6', '00000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001', 'PD F', 6, null, 100);
insert into task_groups (id, org_id, project_id, name, milestone_id) values
  ('30940000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001', 'PD group', '30940000-0000-0000-0000-0000000000a4');
insert into tasks (id, org_id, project_id, name, status, end_date, milestone_id, task_group_id) values
  (gen_random_uuid(), '00000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001', 'pd b1', 'Done', '2031-03-02', '30940000-0000-0000-0000-0000000000a2', null),
  (gen_random_uuid(), '00000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001', 'pd c1', 'Done', '2031-03-03', '30940000-0000-0000-0000-0000000000a3', null),
  (gen_random_uuid(), '00000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001', 'pd c2', 'To Do', '2031-03-03', '30940000-0000-0000-0000-0000000000a3', null),
  (gen_random_uuid(), '00000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001', 'pd d1', 'Done', '2031-03-04', null, '30940000-0000-0000-0000-0000000000d1');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}';

create or replace function pg_temp.done_of(p_name text) returns boolean language sql stable as $$
  select d.done from public.get_projects_milestone_dates(array['41000000-0000-0000-0000-000000000001'::uuid], '2031-03-01', '2031-03-31') d where d.name = p_name;
$$;
grant execute on function pg_temp.done_of(text) to authenticated;

select is(pg_temp.done_of('PD A'), true, 'input 100 % is done');
select is(pg_temp.done_of('PD B'), true, 'every leaf task Done is done');
select is(pg_temp.done_of('PD C'), false, 'half the tasks Done is not done');
select is(pg_temp.done_of('PD D'), true, 'a task counted through an active group makes the phase done');
select is(pg_temp.done_of('PD E'), false, 'no tasks and no input is 0 %, not done');
select is((select count(*)::int from public.get_projects_milestone_dates(array['41000000-0000-0000-0000-000000000001'::uuid]) where name = 'PD F'), 0, 'a phase with no date is not listed');

-- Same rows as the table the function reads (id, project, name, date), in the same order.
select is(
  (select jsonb_agg(jsonb_build_object('id', d.id, 'project_id', d.project_id, 'name', d.name, 'target_date', d.target_date))
     from public.get_projects_milestone_dates(array['41000000-0000-0000-0000-000000000001'::uuid]) d),
  (select jsonb_agg(jsonb_build_object('id', m.id, 'project_id', m.project_id, 'name', m.name, 'target_date', m.target_date) order by m.target_date, m.sort_order)
     from public.project_milestones m where m.project_id = '41000000-0000-0000-0000-000000000001' and m.target_date is not null),
  'same rows and order as before');

select is(
  (select done from public.get_projects_milestone_dates(array['41000000-0000-0000-0000-000000000001'::uuid], '2031-03-01', '2031-03-31') where name = 'PD C'),
  (select effective_pct >= 100 from public.get_project_milestones('41000000-0000-0000-0000-000000000001') where name = 'PD C'),
  'done agrees with the milestone progress read');

-- The window is applied inside the function, both ends inclusive; a p_ids-only call returns every dated phase.
select is((select array_agg(name order by target_date) from public.get_projects_milestone_dates(array['41000000-0000-0000-0000-000000000001'::uuid], '2031-03-02', '2031-03-04') where name like 'PD %'),
  array['PD B','PD C','PD D'], 'a window returns only the phases inside it, both edge days included');
select is((select count(*)::int from public.get_projects_milestone_dates(array['41000000-0000-0000-0000-000000000001'::uuid], '2031-03-02', null) where name like 'PD %'), 4, 'an open end is no bound');
select is((select count(*)::int from public.get_projects_milestone_dates(array['41000000-0000-0000-0000-000000000001'::uuid]) where name like 'PD %'), 5, 'p_ids only returns all dated phases');
select is((select count(done)::int from public.get_projects_milestone_dates(array['41000000-0000-0000-0000-000000000001'::uuid])), 0, 'without a date the read counts no task and leaves done empty');

set local request.jwt.claims = '{"sub":"30940000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is((select count(*)::int from public.get_projects_milestone_dates(array['41000000-0000-0000-0000-000000000001'::uuid])), 0, 'second organisation: none of the first organisation''s phases');

reset role;
set local role anon;
select throws_ok($$ select * from public.get_projects_milestone_dates(array['41000000-0000-0000-0000-000000000001'::uuid]) $$, '42501', null, 'signed out: refused');
reset role;
select is((select prosecdef from pg_proc where oid = 'public.get_projects_milestone_dates(uuid[], date, date)'::regprocedure), false, 'security invoker');

select * from finish();
rollback;
