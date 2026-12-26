-- 3100_leave_and_material_once_per_read.test.sql — speed (#3757): the leave list asks who decides once per read. Migrations under test: 3100 and 3101.
-- For every kind of person, the new answer equals the one-request functions it replaces: line manager, HR manager, Admin, the person,
-- the one who entered it, a stranger, a light account, an inactive member and another organisation.
begin;
create extension if not exists pgtap;
select * from no_plan();
insert into organizations (id, name, default_currency, leave_requests_enabled) values ('31000000-0000-0000-0000-00000000000a', 'LO Org', 'IDR', true), ('31000000-0000-0000-0000-00000000000b', 'LO No HR', 'IDR', true);
insert into auth.users (id, email) select ('31000000-0000-0000-0000-0000000000' || k)::uuid, 'lo-' || k || '@example.com' from unnest(array['a1','a2','a3','a4','a5','a6','a7','b1','b2']) k;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('31000000-0000-0000-0000-0000000000a1', '31000000-0000-0000-0000-00000000000a', 'LO Admin',    'lo-a1@example.com', 'Admin', 'active', null),
  ('31000000-0000-0000-0000-0000000000a2', '31000000-0000-0000-0000-00000000000a', 'LO Manager',  'lo-a2@example.com', 'Project Manager', 'active', null),
  ('31000000-0000-0000-0000-0000000000a3', '31000000-0000-0000-0000-00000000000a', 'LO HR',       'lo-a3@example.com', 'Engineer', 'active', 'hr_manager'),
  ('31000000-0000-0000-0000-0000000000a4', '31000000-0000-0000-0000-00000000000a', 'LO Worker',   'lo-a4@example.com', 'Engineer', 'active', null),
  ('31000000-0000-0000-0000-0000000000a5', '31000000-0000-0000-0000-00000000000a', 'LO Stranger', 'lo-a5@example.com', 'Engineer', 'active', null),
  ('31000000-0000-0000-0000-0000000000a6', '31000000-0000-0000-0000-00000000000a', 'LO Gone',     'lo-a6@example.com', 'Admin', 'disabled', null),
  ('31000000-0000-0000-0000-0000000000a7', '31000000-0000-0000-0000-00000000000a', 'LO Foreman',  'lo-a7@example.com', 'Engineer', 'active', 'foreman'),
  ('31000000-0000-0000-0000-0000000000b1', '31000000-0000-0000-0000-00000000000b', 'LO B Admin',  'lo-b1@example.com', 'Admin', 'active', null),
  ('31000000-0000-0000-0000-0000000000b2', '31000000-0000-0000-0000-00000000000b', 'LO B Admin 2','lo-b2@example.com', 'Admin', 'active', null);
insert into people (id, org_id, kind, name, profile_id, manager_id) values
  ('31000000-0000-0000-0000-000000000f01', '31000000-0000-0000-0000-00000000000a', 'own', 'Managed worker', '31000000-0000-0000-0000-0000000000a4', '31000000-0000-0000-0000-0000000000a2'),
  ('31000000-0000-0000-0000-000000000f02', '31000000-0000-0000-0000-00000000000a', 'own', 'No manager', null, null),
  ('31000000-0000-0000-0000-000000000f03', '31000000-0000-0000-0000-00000000000a', 'own', 'Manager is gone', null, '31000000-0000-0000-0000-0000000000a6'),
  ('31000000-0000-0000-0000-000000000f04', '31000000-0000-0000-0000-00000000000a', 'own', 'The HR manager', '31000000-0000-0000-0000-0000000000a3', null),
  ('31000000-0000-0000-0000-000000000f05', '31000000-0000-0000-0000-00000000000b', 'own', 'Other company', '31000000-0000-0000-0000-0000000000b1', null);
insert into leave_types (id, org_id, name) values ('31000000-0000-0000-0000-0000000000e1', '31000000-0000-0000-0000-00000000000a', 'Annual'), ('31000000-0000-0000-0000-0000000000e2', '31000000-0000-0000-0000-00000000000b', 'Annual');
insert into leave_requests (id, org_id, person_id, leave_type_id, start_date, end_date, status, entered_by) values
  ('31000000-0000-0000-0000-000000000c01', '31000000-0000-0000-0000-00000000000a', '31000000-0000-0000-0000-000000000f01', '31000000-0000-0000-0000-0000000000e1', '2026-12-01', '2026-12-02', 'Pending', '31000000-0000-0000-0000-0000000000a4'),
  ('31000000-0000-0000-0000-000000000c02', '31000000-0000-0000-0000-00000000000a', '31000000-0000-0000-0000-000000000f01', '31000000-0000-0000-0000-0000000000e1', '2026-12-03', '2026-12-04', 'Pending', '31000000-0000-0000-0000-0000000000a2'),
  ('31000000-0000-0000-0000-000000000c03', '31000000-0000-0000-0000-00000000000a', '31000000-0000-0000-0000-000000000f02', '31000000-0000-0000-0000-0000000000e1', '2026-12-05', '2026-12-06', 'Pending', '31000000-0000-0000-0000-0000000000a5'),
  ('31000000-0000-0000-0000-000000000c04', '31000000-0000-0000-0000-00000000000a', '31000000-0000-0000-0000-000000000f03', '31000000-0000-0000-0000-0000000000e1', '2026-12-07', '2026-12-08', 'Approved', '31000000-0000-0000-0000-0000000000a3'),
  ('31000000-0000-0000-0000-000000000c05', '31000000-0000-0000-0000-00000000000a', '31000000-0000-0000-0000-000000000f04', '31000000-0000-0000-0000-0000000000e1', '2026-12-09', '2026-12-10', 'Pending', '31000000-0000-0000-0000-0000000000a3'),
  ('31000000-0000-0000-0000-000000000c06', '31000000-0000-0000-0000-00000000000b', '31000000-0000-0000-0000-000000000f05', '31000000-0000-0000-0000-0000000000e2', '2026-12-09', '2026-12-10', 'Pending', '31000000-0000-0000-0000-0000000000b1');

create function pg_temp.act_as(p uuid) returns void language sql as $$ select set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true) $$;
create temp table every as select id from leave_requests where id::text like '31000000-0000-0000-0000-000000000c0%';
grant select on every to authenticated;
-- the answer of the one-request functions, and of the new one, for the same requests
create function pg_temp.one_by_one() returns text language sql as $$
  select string_agg(right(e.id::text, 2) || ':' || leave_authority_for_request(e.id) || ':' || leave_waiting_names(e.id)::text, ' ' order by e.id) from every e $$;
create function pg_temp.together() returns text language sql as $$
  select string_agg(right(e.id::text, 2) || ':' || coalesce(g.can_decide, false) || ':' || coalesce(g.waiting_names, '{}')::text, ' ' order by e.id)
    from every e left join leave_request_rulings(array(select id from every)) g on g.request_id = e.id $$;
create function pg_temp.rule_ids() returns text language sql as $$ select string_agg(right(x::text, 2), ' ' order by x) from rule_decides_leave_requests() x $$;
create function pg_temp.decides() returns text language sql as $$ select string_agg(right(e.id::text, 2), ' ' order by e.id) from every e where leave_authority_for_request(e.id) $$;
create function pg_temp.seen() returns text language sql as $$ select string_agg(right(id::text, 2), ' ' order by id) from leave_requests $$;
set local role authenticated;
do $$ begin perform pg_temp.act_as('31000000-0000-0000-0000-0000000000a1'); end $$;
select is(pg_temp.together(), pg_temp.one_by_one(), 'Admin: same deciders and names'); select is(pg_temp.rule_ids(), pg_temp.decides(), 'Admin: the read rule holds the same requests');
do $$ begin perform pg_temp.act_as('31000000-0000-0000-0000-0000000000a2'); end $$;
select is(pg_temp.together(), pg_temp.one_by_one(), 'line manager: same deciders and names'); select is(pg_temp.rule_ids(), '01', 'line manager: decides the managed worker''s request, not the one they entered');
select is(pg_temp.seen(), '01 02', 'line manager: sees the request they decide and the one they entered');
do $$ begin perform pg_temp.act_as('31000000-0000-0000-0000-0000000000a3'); end $$;
select is(pg_temp.together(), pg_temp.one_by_one(), 'HR manager: same deciders and names'); select is(pg_temp.rule_ids(), '02 03', 'HR manager: decides where no line manager can');
do $$ begin perform pg_temp.act_as('31000000-0000-0000-0000-0000000000a4'); end $$;
select is(pg_temp.together(), pg_temp.one_by_one(), 'the worker: same deciders and names'); select is(pg_temp.seen(), '01 02', 'the worker: sees only their own requests');
do $$ begin perform pg_temp.act_as('31000000-0000-0000-0000-0000000000a5'); end $$;
select is(pg_temp.together(), pg_temp.one_by_one(), 'a colleague: same deciders and names'); select is(pg_temp.seen(), '03', 'a colleague: sees only the request they entered');
do $$ begin perform pg_temp.act_as('31000000-0000-0000-0000-0000000000a7'); end $$;
select is(pg_temp.together(), pg_temp.one_by_one(), 'light account: same empty answer'); select is(pg_temp.rule_ids(), null, 'light account: decides nothing');
do $$ begin perform pg_temp.act_as('31000000-0000-0000-0000-0000000000a6'); end $$;
select is(pg_temp.rule_ids(), null, 'inactive member: decides nothing'); select is(pg_temp.seen(), null, 'inactive member: sees nothing, without an error');
select throws_ok($$ select * from leave_request_rulings(array(select id from every)) $$, '42501', null, 'inactive member: the direct call is refused');
do $$ begin perform pg_temp.act_as('31000000-0000-0000-0000-0000000000b2'); end $$;
select is(pg_temp.together(), pg_temp.one_by_one(), 'another organisation: same deciders and names'); select is(pg_temp.seen(), '06', 'another organisation: sees only its own request');
reset role;
select ok(not has_function_privilege('anon', 'public.leave_request_rulings(uuid[])', 'execute') and not has_function_privilege('anon', 'public.rule_decides_leave_requests()', 'execute'), 'a visitor who is not signed in may call neither function');
select ok(pg_get_expr(polqual, polrelid) !~ 'leave_authority_for_request', 'the read rule of leave requests has no check per request') from pg_policy where polname = 'leave_requests_select' and polrelid = 'leave_requests'::regclass;
select ok(pg_get_expr(polqual, polrelid) ~ 'SELECT (public\.)?actor_may_see_billing_steps', 'the read rule of billing steps asks once whether the person sees all steps') from pg_policy where polname = 'work_order_billing_steps_select' and polrelid = 'work_order_billing_steps'::regclass;
select ok(pg_get_functiondef('public.work_order_material_progress(uuid,jsonb)'::regprocedure) !~ 'mrq_plan_quantity\(', 'the material progress reads the plan of all items together');
select * from finish();
rollback;
