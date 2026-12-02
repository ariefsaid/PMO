-- imprest_requester_routes_batch.test.sql — N9: the batch who-next read answers exactly what the single read answers,
-- per caller role, per record, including an id the caller may not be told about.
-- Shipped code under test: supabase/migrations/2912_imprest_requester_routes.sql (wraps 1568).
begin;
create extension if not exists pgtap;
select plan(14);

insert into organizations (id, name, default_currency, default_timezone) values
  ('29120000-0000-0000-0000-00000000000a', 'BR Org',       'IDR', 'Asia/Jakarta'),
  ('29120000-0000-0000-0000-00000000000b', 'BR Other Org', 'IDR', 'UTC');
insert into auth.users (id, email) values
  ('29120000-0000-0000-0000-0000000000a1', 'br-admin@example.com'),
  ('29120000-0000-0000-0000-0000000000a2', 'br-cust@example.com'),
  ('29120000-0000-0000-0000-0000000000a3', 'br-fin@example.com'),
  ('29120000-0000-0000-0000-0000000000a4', 'br-author@example.com'),
  ('29120000-0000-0000-0000-0000000000a5', 'br-exec@example.com'),
  ('29120000-0000-0000-0000-0000000000a6', 'br-eng@example.com'),
  ('29120000-0000-0000-0000-0000000000a7', 'br-off@example.com'),
  ('29120000-0000-0000-0000-0000000000b1', 'br-xorg@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('29120000-0000-0000-0000-0000000000a1', '29120000-0000-0000-0000-00000000000a', 'BR Admin',  'br-admin@example.com',  'Admin',           'active'),
  ('29120000-0000-0000-0000-0000000000a2', '29120000-0000-0000-0000-00000000000a', 'BR Cust',   'br-cust@example.com',   'Finance',         'active'),
  ('29120000-0000-0000-0000-0000000000a3', '29120000-0000-0000-0000-00000000000a', 'BR Fin',    'br-fin@example.com',    'Finance',         'active'),
  ('29120000-0000-0000-0000-0000000000a4', '29120000-0000-0000-0000-00000000000a', 'BR Author', 'br-author@example.com', 'Project Manager', 'active'),
  ('29120000-0000-0000-0000-0000000000a5', '29120000-0000-0000-0000-00000000000a', 'BR Exec',   'br-exec@example.com',   'Executive',       'active'),
  ('29120000-0000-0000-0000-0000000000a6', '29120000-0000-0000-0000-00000000000a', 'BR Eng',    'br-eng@example.com',    'Engineer',        'active'),
  ('29120000-0000-0000-0000-0000000000a7', '29120000-0000-0000-0000-00000000000a', 'BR Off',    'br-off@example.com',    'Finance',         'disabled'),
  ('29120000-0000-0000-0000-0000000000b1', '29120000-0000-0000-0000-00000000000b', 'BR XOrg',   'br-xorg@example.com',   'Admin',           'active');
insert into projects (id, org_id, name, status, project_manager_id) values
  ('29120000-0000-0000-0000-0000000000c1', '29120000-0000-0000-0000-00000000000a', 'BR Site', 'Ongoing Project', '29120000-0000-0000-0000-0000000000a4');
insert into org_imprest_settings (org_id, procurement_limit, updated_by) values
  ('29120000-0000-0000-0000-00000000000a', 2000000, '29120000-0000-0000-0000-0000000000a1');
insert into spend_approvers (org_id, project_id, profile_id, min_amount) values
  ('29120000-0000-0000-0000-00000000000a', null, '29120000-0000-0000-0000-0000000000a5', null),
  ('29120000-0000-0000-0000-00000000000a', '29120000-0000-0000-0000-0000000000c1', '29120000-0000-0000-0000-0000000000a3', null);
insert into budget_versions (id, org_id, project_id, name, version, status) values
  ('29120000-0000-0000-0000-000000000f01', '29120000-0000-0000-0000-00000000000a', '29120000-0000-0000-0000-0000000000c1', 'v1', 1, 'Draft');
insert into budget_line_items (org_id, budget_version_id, category, budgeted_amount) values
  ('29120000-0000-0000-0000-00000000000a', '29120000-0000-0000-0000-000000000f01', 'Vehicle', 100000000);
update budget_versions set status = 'Active' where id = '29120000-0000-0000-0000-000000000f01';
insert into imprest_floats (id, org_id, project_id, custodian_id, float_amount, currency, created_by) values
  ('29120000-0000-0000-0000-0000000000d1', '29120000-0000-0000-0000-00000000000a', '29120000-0000-0000-0000-0000000000c1', '29120000-0000-0000-0000-0000000000a2', 500000000, 'IDR', '29120000-0000-0000-0000-0000000000a1');
insert into imprest_plans (id, org_id, float_id, month, status, author_id, submitted_at) values
  ('29120000-0000-0000-0000-000000000151', '29120000-0000-0000-0000-00000000000a', '29120000-0000-0000-0000-0000000000d1', '2027-01-01', 'Submitted', '29120000-0000-0000-0000-0000000000a4', now()),
  ('29120000-0000-0000-0000-000000000152', '29120000-0000-0000-0000-00000000000a', '29120000-0000-0000-0000-0000000000d1', '2027-02-01', 'Draft',     '29120000-0000-0000-0000-0000000000a4', null);
insert into imprest_plan_lines (plan_id, budget_category, planned_amount) values
  ('29120000-0000-0000-0000-000000000151', 'Vehicle', 1000000),
  ('29120000-0000-0000-0000-000000000152', 'Vehicle', 1000000);
insert into imprest_float_changes (id, org_id, float_id, proposed_amount, status, proposed_by) values
  ('29120000-0000-0000-0000-000000000161', '29120000-0000-0000-0000-00000000000a', '29120000-0000-0000-0000-0000000000d1', 600000000, 'Proposed', '29120000-0000-0000-0000-0000000000a3');
insert into imprest_replenishments (id, org_id, float_id, kind, number, status, amount, requested_by, approved_by) values
  ('29120000-0000-0000-0000-000000000171', '29120000-0000-0000-0000-00000000000a', '29120000-0000-0000-0000-0000000000d1', 'replenishment', 'BR-REP-1', 'Requested', 3500000, '29120000-0000-0000-0000-0000000000a2', null),
  ('29120000-0000-0000-0000-000000000172', '29120000-0000-0000-0000-00000000000a', '29120000-0000-0000-0000-0000000000d1', 'replenishment', 'BR-REP-2', 'Approved',  3500000, '29120000-0000-0000-0000-0000000000a2', '29120000-0000-0000-0000-0000000000a3');

create or replace function pg_temp.act_as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
-- Every kind/id the page can ask about, plus a Draft plan (empty), a malformed id, an unknown kind and a missing record.
create temp table ask (n int, kind text, id text);
insert into ask values
  (1, 'plan',          '29120000-0000-0000-0000-000000000151'),
  (2, 'plan',          '29120000-0000-0000-0000-000000000152'),
  (3, 'limit_change',  '29120000-0000-0000-0000-000000000161'),
  (4, 'replenishment', '29120000-0000-0000-0000-000000000171'),
  (5, 'replenishment', '29120000-0000-0000-0000-000000000172'),
  (6, 'plan',          'not-a-uuid'),
  (7, 'unknown_kind',  '29120000-0000-0000-0000-000000000151'),
  (8, 'plan',          '29120000-0000-0000-0000-0000000009ff');
grant all on ask to authenticated;
-- One answer per pair, in order: the batch text equals the single read called once per pair.
create or replace function pg_temp.batch_answers() returns text[] language sql as $$
  select array_agg(b.kind || '|' || b.record_id || '|' || b.route::text)
    from (select * from public.get_imprest_requester_routes(
            (select array_agg(kind order by n) from ask), (select array_agg(id order by n) from ask))) b
$$;
create or replace function pg_temp.single_answers() returns text[] language sql as $$
  select array_agg(kind || '|' || id || '|' || public.get_imprest_requester_route(kind, id)::text order by n) from ask
$$;

set local role authenticated;
select pg_temp.act_as('29120000-0000-0000-0000-0000000000a1');
select is(pg_temp.batch_answers(), pg_temp.single_answers(), 'N9 Admin: the batch equals the single read per pair');
select isnt((pg_temp.batch_answers())[1], null, 'N9 Admin: the Submitted plan is answered');
select is((select count(*)::int from public.get_imprest_requester_routes(
    (select array_agg(kind order by n) from ask), (select array_agg(id order by n) from ask))), 8, 'N9 one row per asked pair, a refused or unknown id included');
select is((select route->>'route_kind' from public.get_imprest_requester_routes(array['plan'], array['not-a-uuid'])), 'unavailable', 'N9 a malformed id is an empty answer, as the single read');
select pg_temp.act_as('29120000-0000-0000-0000-0000000000a2');
select is(pg_temp.batch_answers(), pg_temp.single_answers(), 'N9 Finance custodian: the batch equals the single read per pair');
select pg_temp.act_as('29120000-0000-0000-0000-0000000000a3');
select is(pg_temp.batch_answers(), pg_temp.single_answers(), 'N9 Finance approver: the batch equals the single read per pair');
select pg_temp.act_as('29120000-0000-0000-0000-0000000000a4');
select is(pg_temp.batch_answers(), pg_temp.single_answers(), 'N9 Project Manager: the batch equals the single read per pair');
select pg_temp.act_as('29120000-0000-0000-0000-0000000000a5');
select is(pg_temp.batch_answers(), pg_temp.single_answers(), 'N9 Executive: the batch equals the single read per pair');
select pg_temp.act_as('29120000-0000-0000-0000-0000000000a6');
select is(pg_temp.batch_answers(), pg_temp.single_answers(), 'N9 Engineer: the batch equals the single read per pair');
select is((select count(*)::int from public.get_imprest_requester_routes(array['plan'], array['29120000-0000-0000-0000-000000000151'])
            where route->>'route_kind' = 'unavailable'), 1, 'N9 a below-rank caller is told nothing, per row');
select pg_temp.act_as('29120000-0000-0000-0000-0000000000b1');
select is(pg_temp.batch_answers(), pg_temp.single_answers(), 'N9 other-org Admin: the batch equals the single read per pair');
select pg_temp.act_as('29120000-0000-0000-0000-0000000000a7');
select throws_ok($$ select * from public.get_imprest_requester_routes(array['plan'], array['29120000-0000-0000-0000-000000000151']) $$,
  '42501', null, 'N9 a disabled account is refused by the batch, as by the single read');
reset role;
select is(has_function_privilege('anon', 'public.get_imprest_requester_routes(text[],text[])', 'execute'), false, 'N9 anon cannot execute the batch');
select is((select prosecdef from pg_proc where oid = 'public.get_imprest_requester_routes(text[],text[])'::regprocedure), false, 'N9 the batch is SECURITY INVOKER');

select * from finish();
rollback;
