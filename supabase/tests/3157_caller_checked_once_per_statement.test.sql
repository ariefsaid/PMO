-- 3157 (#3071): four reads ask who the caller is once per statement, not once per row, and still give the same rows per role and organisation.
begin;
create extension if not exists pgtap;
select plan(16);

insert into organizations (id, name, default_currency) values
  ('31570000-0000-0000-0000-00000000000a', '3157 org', 'IDR'), ('31570000-0000-0000-0000-00000000000b', '3157 other', 'IDR');
insert into auth.users (id, email) values
  ('31570000-0000-0000-0000-0000000000a1', '3157-admin@example.test'), ('31570000-0000-0000-0000-0000000000a2', '3157-eng@example.test'),
  ('31570000-0000-0000-0000-0000000000b1', '3157-other@example.test');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('31570000-0000-0000-0000-0000000000a1', '31570000-0000-0000-0000-00000000000a', 'A Admin', '3157-admin@example.test', 'Admin', 'active'),
  ('31570000-0000-0000-0000-0000000000a2', '31570000-0000-0000-0000-00000000000a', 'A Engineer', '3157-eng@example.test', 'Engineer', 'active'),
  ('31570000-0000-0000-0000-0000000000b1', '31570000-0000-0000-0000-00000000000b', 'B Admin', '3157-other@example.test', 'Admin', 'active');
insert into projects (id, org_id, name, status, currency) values
  ('31570000-0000-0000-0000-0000000000d1', '31570000-0000-0000-0000-00000000000a', 'One', 'Ongoing Project', 'IDR'),
  ('31570000-0000-0000-0000-0000000000d2', '31570000-0000-0000-0000-00000000000a', 'Two', 'Ongoing Project', 'IDR');
insert into order_receiving_settings (org_id, enabled) values
  ('31570000-0000-0000-0000-00000000000a', true), ('31570000-0000-0000-0000-00000000000b', true) on conflict (org_id) do update set enabled = true;

set local session_replication_role = replica;
insert into people (org_id, code, name, profile_id) values
  ('31570000-0000-0000-0000-00000000000a', 'E1', 'Engineer person', '31570000-0000-0000-0000-0000000000a2'),
  ('31570000-0000-0000-0000-00000000000a', 'W1', 'Worker person', null);
insert into procurements (id, org_id, title, project_id, requested_by_id, status, total_value, currency) values
  ('31570000-0000-0000-0000-0000000000f1', '31570000-0000-0000-0000-00000000000a', 'Purchase', '31570000-0000-0000-0000-0000000000d1', '31570000-0000-0000-0000-0000000000a1', 'Ordered', 1000, 'IDR');
insert into purchase_orders (org_id, procurement_id, amount, status, po_number, currency) values
  ('31570000-0000-0000-0000-00000000000a', '31570000-0000-0000-0000-0000000000f1', 1000, 'Issued', 'PO-1', 'IDR');
insert into budget_versions (id, org_id, project_id, version, name, status, currency) values
  ('31570000-0000-0000-0000-0000000000e1', '31570000-0000-0000-0000-00000000000a', '31570000-0000-0000-0000-0000000000d1', 1, 'V1', 'Active', 'IDR');
insert into budget_line_items (org_id, budget_version_id, category, budgeted_amount) values
  ('31570000-0000-0000-0000-00000000000a', '31570000-0000-0000-0000-0000000000e1', 'Materials', 300);
set local session_replication_role = origin;

create function pg_temp.act_as(p_uid text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true) $$;
-- How often a statement runs the three caller functions.
create function pg_temp.caller_calls() returns bigint language sql volatile as $$
  select coalesce(sum(calls), 0)::bigint from pg_stat_xact_user_functions
   where (schemaname, funcname) in (('public', 'auth_org_id'), ('public', 'actor_may_enter_leave_for_others')) $$;
create function pg_temp.calls_of(p_sql text) returns bigint language plpgsql volatile as $$
declare v_from bigint := pg_temp.caller_calls();
begin
  execute p_sql;
  return pg_temp.caller_calls() - v_from;
end $$;
create temp table few (k text primary key, sql text, calls bigint);
insert into few (k, sql) values
  ('delivery', $$select count(*) from public.get_projects_delivery(array['31570000-0000-0000-0000-0000000000d1', '31570000-0000-0000-0000-0000000000d2']::uuid[])$$),
  ('leave', 'select count(*) from public.leave_requestable_people()'),
  ('receiving', 'select count(*) from public.search_receiving_orders()'),
  ('budget', $$select count(*) from public.get_budget_comparison('31570000-0000-0000-0000-0000000000d1')$$);
grant all on few to authenticated;
set local track_functions = 'all';
-- An index on the organisation hides the per-row call in a small table; a large organisation's rows are read by a full scan.
set local enable_indexscan = off; set local enable_bitmapscan = off; set local enable_indexonlyscan = off;

-- ── the same rows for two roles, and none for another organisation ──
select pg_temp.act_as('31570000-0000-0000-0000-0000000000a1');
set local role authenticated;
select results_eq($$select committed_spend, budget from get_projects_delivery(array['31570000-0000-0000-0000-0000000000d1']::uuid[])$$,
  $$values (1000::numeric, 300::numeric)$$, 'an Admin reads the commitment and the budget of the project');
select results_eq('select name, is_self from leave_requestable_people()', $$values ('Engineer person', false), ('Worker person', false)$$,
  'an Admin may request leave for everyone');
select results_eq('select number from search_receiving_orders()', $$values ('PO-1')$$, 'an Admin finds the order to receive');
select results_eq($$select category::text, budget_total, recorded from get_budget_comparison('31570000-0000-0000-0000-0000000000d1')$$,
  $$values ('Materials', 300::numeric, 0::numeric)$$, 'an Admin reads the budget and the recorded cost');
update few set calls = pg_temp.calls_of(sql);

select pg_temp.act_as('31570000-0000-0000-0000-0000000000a2');
select results_eq($$select committed_spend from get_projects_delivery(array['31570000-0000-0000-0000-0000000000d1']::uuid[])$$,
  $$values (null::numeric)$$, 'an Engineer reads the project without its commitment');
select results_eq('select name, is_self from leave_requestable_people()', $$values ('Engineer person', true)$$,
  'an Engineer may request leave only for themselves');
select is((select count(*)::int from search_receiving_orders()), 0, 'an Engineer finds no order to receive');
select is((select count(*)::int from get_budget_comparison('31570000-0000-0000-0000-0000000000d1') where recorded is not null), 0,
  'an Engineer reads no recorded cost');

select pg_temp.act_as('31570000-0000-0000-0000-0000000000b1');
select is((select count(*)::int from get_projects_delivery(array['31570000-0000-0000-0000-0000000000d1']::uuid[])), 0,
  'another organisation reads no delivery row');
select is((select count(*)::int from leave_requestable_people()), 0, 'another organisation reads no person');
select is((select count(*)::int from search_receiving_orders()), 0, 'another organisation finds no order');
select is((select count(*)::int from get_budget_comparison('31570000-0000-0000-0000-0000000000d1')), 0, 'another organisation reads no budget');
reset role;

-- ── 300 more rows in each filtered table do not add caller checks ──
-- The budget read also calls cost helpers that read purchases, so it is counted before the purchases are added.
set local session_replication_role = replica;
insert into budget_line_items (org_id, budget_version_id, category, budgeted_amount)
  select '31570000-0000-0000-0000-00000000000a', '31570000-0000-0000-0000-0000000000e1', 'Materials', 1 from generate_series(1, 300) n;
set local session_replication_role = origin;
select pg_temp.act_as('31570000-0000-0000-0000-0000000000a1');
set local role authenticated;
select cmp_ok(pg_temp.calls_of(sql) - calls, '<', 50::bigint, k || ': 300 more rows do not add a caller check for each row') from few where k = 'budget';
reset role;
set local session_replication_role = replica;
insert into people (org_id, code, name) select '31570000-0000-0000-0000-00000000000a', 'M' || n, 'More ' || n from generate_series(1, 300) n;
insert into procurements (id, org_id, title, project_id, requested_by_id, status, total_value, currency)
  select md5('3157-' || n)::uuid, '31570000-0000-0000-0000-00000000000a', 'More ' || n, '31570000-0000-0000-0000-0000000000d2',
         '31570000-0000-0000-0000-0000000000a1', 'Cancelled', 1, 'IDR' from generate_series(1, 300) n;
insert into purchase_orders (org_id, procurement_id, amount, status, po_number, currency)
  select '31570000-0000-0000-0000-00000000000a', md5('3157-' || n)::uuid, 1, 'Issued', 'MORE-' || n, 'IDR' from generate_series(1, 300) n;
set local session_replication_role = origin;
analyze people, procurements, purchase_orders;

select pg_temp.act_as('31570000-0000-0000-0000-0000000000a1');
set local role authenticated;
select cmp_ok(pg_temp.calls_of(sql) - calls, '<', 50::bigint, k || ': 300 more rows do not add a caller check for each row') from few where k <> 'budget' order by k;
select * from finish();
rollback;
