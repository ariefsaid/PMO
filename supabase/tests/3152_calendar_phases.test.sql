-- 3152_calendar_phases.test.sql
-- calendar_phases(from, to) returns, for each role, exactly the phases that the calendar read before in two steps: the project picker's
-- list, then get_projects_milestone_dates() for those projects. The last day is left out, as in calendar_tasks_compact().
-- A second organisation sees none of them.
begin;
select plan(16);

-- The two-step read that this replaces, as the caller sees it. The statuses are the project picker's (ACTIVE_PROJECT_STATUSES in the app).
create or replace function pg_temp.two_step(p_from date, p_to date) returns jsonb
language sql stable as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'project_id', d.project_id, 'name', d.name, 'target_date', d.target_date, 'done', d.done,
           'project_name', p.name, 'project_short_name', p.short_name) order by d.target_date, d.id), '[]'::jsonb)
    from public.get_projects_milestone_dates(array(
           select x.id from public.projects x
            where x.archived_at is null and x.status in ('Won, Pending KoM', 'Ongoing Project', 'On Hold', 'Close Out', 'Internal Project')), p_from, p_to) d
    join public.projects p on p.id = d.project_id
   where d.target_date < p_to;
$$;
grant execute on function pg_temp.two_step(date, date) to authenticated;
create or replace function pg_temp.names(p_from date, p_to date) returns text
language sql stable as $$ select string_agg(e->>'name', ',' order by e->>'name') from jsonb_array_elements(public.calendar_phases(p_from, p_to)::jsonb) e where e->>'name' like 'CP %' $$;
grant execute on function pg_temp.names(date, date) to authenticated;

insert into organizations (id, name) values ('31520000-0000-0000-0000-000000000002', 'CP Org B');
insert into auth.users (id, email) values ('31520000-0000-0000-0000-0000000000b1', 'cp-b-admin@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('31520000-0000-0000-0000-0000000000b1', '31520000-0000-0000-0000-000000000002', 'CP B Admin', 'cp-b-admin@example.com', 'Admin', 'active');
insert into projects (id, org_id, name, status, archived_at) values
  ('31520000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000001', 'CP open', 'Ongoing Project', null),
  ('31520000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-000000000001', 'CP archived', 'Ongoing Project', now()),
  ('31520000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-000000000001', 'CP not won', 'Leads', null);
insert into project_milestones (id, org_id, project_id, name, sort_order, target_date, input_pct) values
  ('31520000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000001', '31520000-0000-0000-0000-0000000000c1', 'CP first day', 1, '2031-03-01', 100),
  ('31520000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-000000000001', '31520000-0000-0000-0000-0000000000c1', 'CP last day', 2, '2031-03-31', null),
  ('31520000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-000000000001', '31520000-0000-0000-0000-0000000000c1', 'CP next day', 3, '2031-04-01', null),
  ('31520000-0000-0000-0000-0000000000a4', '00000000-0000-0000-0000-000000000001', '31520000-0000-0000-0000-0000000000c1', 'CP day before', 4, '2031-02-28', null),
  ('31520000-0000-0000-0000-0000000000a5', '00000000-0000-0000-0000-000000000001', '31520000-0000-0000-0000-0000000000c1', 'CP no date', 5, null, null),
  ('31520000-0000-0000-0000-0000000000a6', '00000000-0000-0000-0000-000000000001', '31520000-0000-0000-0000-0000000000c2', 'CP of archived', 1, '2031-03-10', null),
  ('31520000-0000-0000-0000-0000000000a7', '00000000-0000-0000-0000-000000000001', '31520000-0000-0000-0000-0000000000c3', 'CP of not won', 1, '2031-03-10', null);

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}';
select ok(jsonb_array_length(public.calendar_phases('2000-01-01', '2030-01-01')::jsonb) > 0, 'Admin: the seed holds dated phases');
select is(public.calendar_phases('2000-01-01', '2100-01-01')::jsonb, pg_temp.two_step('2000-01-01', '2100-01-01'), 'Admin: equals the two-step read');
select is(public.calendar_phases('2025-09-01', '2025-10-06')::jsonb, pg_temp.two_step('2025-09-01', '2025-10-06'), 'Admin: one month equals the two-step read');
select is(pg_temp.names('2031-03-01', '2031-04-01'), 'CP first day,CP last day', 'only the visible days; no phase of an archived project or a deal not won yet');
select is((select jsonb_agg(e->'done' order by e->>'target_date') from jsonb_array_elements(public.calendar_phases('2031-03-01', '2031-04-01')::jsonb) e where e->>'name' like 'CP %'),
  '[true, false]'::jsonb, 'each phase says whether it is done');
select is((select distinct e->>'project_name' from jsonb_array_elements(public.calendar_phases('2031-03-01', '2031-04-01')::jsonb) e where e->>'name' like 'CP %'),
  'CP open', 'each phase names its project');
select is(public.calendar_phases('2032-01-01', '2032-02-01')::jsonb, '[]'::jsonb, 'an empty month is an empty list');
select is(public.calendar_phases(null, null)::jsonb, '[]'::jsonb, 'without a window the read returns nothing, never every phase');

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is(public.calendar_phases('2000-01-01', '2100-01-01')::jsonb, pg_temp.two_step('2000-01-01', '2100-01-01'), 'Executive: equals the two-step read');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(public.calendar_phases('2000-01-01', '2100-01-01')::jsonb, pg_temp.two_step('2000-01-01', '2100-01-01'), 'Project Manager: equals the two-step read');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select is(public.calendar_phases('2000-01-01', '2100-01-01')::jsonb, pg_temp.two_step('2000-01-01', '2100-01-01'), 'Finance: equals the two-step read');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
select is(public.calendar_phases('2000-01-01', '2100-01-01')::jsonb, pg_temp.two_step('2000-01-01', '2100-01-01'), 'Engineer: equals the two-step read');
select is(pg_temp.names('2031-03-01', '2031-04-01'), 'CP first day,CP last day', 'Engineer: sees the phases');

set local request.jwt.claims = '{"sub":"31520000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is(public.calendar_phases('2000-01-01', '2100-01-01')::jsonb, '[]'::jsonb, 'second organisation: none of the first organisation''s phases');

reset role;
set local role anon;
select throws_ok($$ select public.calendar_phases('2000-01-01', '2100-01-01') $$, '42501', null, 'signed out: refused');
reset role;
select is((select prosecdef from pg_proc where oid = 'public.calendar_phases(date, date)'::regprocedure), false, 'security invoker');

select * from finish();
rollback;
