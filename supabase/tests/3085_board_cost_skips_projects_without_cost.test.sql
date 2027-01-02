-- 3085_board_cost_skips_projects_without_cost.test.sql
-- Proves: work_order_dashboard_costs(null) gives the same answer as naming every project; work_order_cost_projects() lists
-- only the caller's own projects with a document that names a work order, inside the caller's money scope, and refuses the
-- roles the cost read refuses; and every table the cost functions take a work order from is in its list.
begin;
create extension if not exists pgtap;
select plan(12);

insert into organizations (id, name, default_currency) values
  ('30850000-0000-0000-0000-00000000000a', 'Board Cost Org A', 'IDR'), ('30850000-0000-0000-0000-00000000000b', 'Board Cost Org B', 'IDR');
insert into auth.users (id, email) values
  ('30850000-0000-0000-0000-0000000000a1', 'bc-admin-a@example.com'), ('30850000-0000-0000-0000-0000000000a3', 'bc-pm-a@example.com'),
  ('30850000-0000-0000-0000-0000000000a4', 'bc-eng-a@example.com'), ('30850000-0000-0000-0000-0000000000b1', 'bc-admin-b@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('30850000-0000-0000-0000-0000000000a1', '30850000-0000-0000-0000-00000000000a', 'BC Admin', 'bc-admin-a@example.com', 'Admin', 'active'),
  ('30850000-0000-0000-0000-0000000000a3', '30850000-0000-0000-0000-00000000000a', 'BC PM', 'bc-pm-a@example.com', 'Project Manager', 'active'),
  ('30850000-0000-0000-0000-0000000000a4', '30850000-0000-0000-0000-00000000000a', 'BC Engineer', 'bc-eng-a@example.com', 'Engineer', 'active'),
  ('30850000-0000-0000-0000-0000000000b1', '30850000-0000-0000-0000-00000000000b', 'BC Admin B', 'bc-admin-b@example.com', 'Admin', 'active');
-- d1: a claim names its work order, managed by the PM. d2: no cost document. d3: a claim, managed by somebody else. d9: another organisation.
insert into projects (id, org_id, name, status, project_manager_id, currency) values
  ('30850000-0000-0000-0000-0000000000d1', '30850000-0000-0000-0000-00000000000a', 'BC One', 'Ongoing Project', '30850000-0000-0000-0000-0000000000a3', 'IDR'),
  ('30850000-0000-0000-0000-0000000000d2', '30850000-0000-0000-0000-00000000000a', 'BC Two', 'Ongoing Project', '30850000-0000-0000-0000-0000000000a3', 'IDR'),
  ('30850000-0000-0000-0000-0000000000d3', '30850000-0000-0000-0000-00000000000a', 'BC Three', 'Ongoing Project', '30850000-0000-0000-0000-0000000000a1', 'IDR'),
  ('30850000-0000-0000-0000-0000000000d9', '30850000-0000-0000-0000-00000000000b', 'BC Nine', 'Ongoing Project', null, 'IDR');
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency) values
  ('30850000-0000-0000-0000-000000000401', '30850000-0000-0000-0000-00000000000a', '30850000-0000-0000-0000-0000000000d1', 'BC-1', 'One', 'Issued', 1000, 'exclusive', 0, 'IDR'),
  ('30850000-0000-0000-0000-000000000402', '30850000-0000-0000-0000-00000000000a', '30850000-0000-0000-0000-0000000000d2', 'BC-2', 'Two', 'Issued', 1000, 'exclusive', 0, 'IDR'),
  ('30850000-0000-0000-0000-000000000403', '30850000-0000-0000-0000-00000000000a', '30850000-0000-0000-0000-0000000000d3', 'BC-3', 'Three', 'Issued', 1000, 'exclusive', 0, 'IDR'),
  ('30850000-0000-0000-0000-000000000409', '30850000-0000-0000-0000-00000000000b', '30850000-0000-0000-0000-0000000000d9', 'BC-9', 'Nine', 'Issued', 1000, 'exclusive', 0, 'IDR');
set local session_replication_role = replica; -- the claims are written past their approval steps: this file proves the read
insert into expense_claims (id, org_id, project_id, work_order_id, claimant_id, kind, status, title, currency, amount) values
  ('30850000-0000-0000-0000-000000000501', '30850000-0000-0000-0000-00000000000a', '30850000-0000-0000-0000-0000000000d1', '30850000-0000-0000-0000-000000000401', '30850000-0000-0000-0000-0000000000a4', 'claim', 'Approved', 'C1', 'IDR', 250),
  ('30850000-0000-0000-0000-000000000503', '30850000-0000-0000-0000-00000000000a', '30850000-0000-0000-0000-0000000000d3', '30850000-0000-0000-0000-000000000403', '30850000-0000-0000-0000-0000000000a4', 'claim', 'Approved', 'C3', 'IDR', 70),
  ('30850000-0000-0000-0000-000000000509', '30850000-0000-0000-0000-00000000000b', '30850000-0000-0000-0000-0000000000d9', '30850000-0000-0000-0000-000000000409', '30850000-0000-0000-0000-0000000000b1', 'claim', 'Approved', 'C9', 'IDR', 90);
set local session_replication_role = origin;

create function pg_temp.act_as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.board(p_ids uuid[]) returns jsonb language sql as $$
  select jsonb_agg(e order by e ->> 'workOrderId') from jsonb_array_elements(public.work_order_dashboard_costs(p_ids)) e;
$$;
set local role authenticated;

select pg_temp.act_as('30850000-0000-0000-0000-0000000000a1');
select is((select array_agg(project_id order by project_id) from public.work_order_cost_projects()),
  array['30850000-0000-0000-0000-0000000000d1', '30850000-0000-0000-0000-0000000000d3']::uuid[],
  'only the organisation''s own projects with a document on a work order are listed');
select is(pg_temp.board(null), pg_temp.board(array['30850000-0000-0000-0000-0000000000d1', '30850000-0000-0000-0000-0000000000d2', '30850000-0000-0000-0000-0000000000d3']::uuid[]),
  'every visible project gives the same answer as naming each project');
select is((select jsonb_object_agg(e ->> 'workOrderId', e ->> 'direct') from jsonb_array_elements(pg_temp.board(null)) e),
  '{"30850000-0000-0000-0000-000000000401":"250.00","30850000-0000-0000-0000-000000000402":"0.00","30850000-0000-0000-0000-000000000403":"70.00"}'::jsonb,
  'a project with no cost document still shows a direct cost of zero');

select pg_temp.act_as('30850000-0000-0000-0000-0000000000a3');
select is((select array_agg(project_id) from public.work_order_cost_projects()), array['30850000-0000-0000-0000-0000000000d1']::uuid[],
  'a Project Manager gets only the projects in their money scope');
select is(pg_temp.board(null), pg_temp.board(array['30850000-0000-0000-0000-0000000000d1', '30850000-0000-0000-0000-0000000000d2']::uuid[]),
  'a Project Manager''s board equals naming their own projects');
select throws_ok($$select public.work_order_dashboard_costs(array['30850000-0000-0000-0000-0000000000d3']::uuid[])$$,
  'P0002', 'project not found', 'naming a project outside the money scope is still refused');

select pg_temp.act_as('30850000-0000-0000-0000-0000000000b1');
select is((select array_agg(project_id) from public.work_order_cost_projects()), array['30850000-0000-0000-0000-0000000000d9']::uuid[],
  'another organisation sees only its own project');
select pg_temp.act_as('30850000-0000-0000-0000-0000000000a4');
select throws_ok('select * from public.work_order_cost_projects()', '42501', 'not authorized', 'an Engineer is refused');
reset role;
select ok(not has_function_privilege('anon', 'public.work_order_cost_projects()', 'execute'), 'a visitor who is not signed in cannot call it');

-- The list cannot fall behind: each table with a work order column that the cost functions read is in work_order_cost_projects.
create temp table named as
  select c.relname as t from pg_class c join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
    join pg_attribute a on a.attrelid = c.oid and a.attname = 'work_order_id' and not a.attisdropped
   where c.relkind = 'r' and exists (
     select 1 from pg_proc p where p.pronamespace = n.oid and p.prosrc ~ ('\mpublic\.' || c.relname || '\M')
       and p.proname in ('work_order_cost_amounts', 'work_order_cost_amounts_pre_labour', 'work_order_cost_amounts_unrounded', 'work_order_cost_amounts_from_finances',
         'work_order_cost_amounts_read', 'work_order_cost_amounts_unpriced',
         'labour_cost_priced_lines', 'labour_cost_class_lines', 'stock_issue_cost_lines_core', 'stock_issue_cost_lines_scoped'));
select ok((select count(*) from named) >= 9, 'the guard finds the tables the cost functions read');
-- procurements: the cost functions take the work order from its requests, orders, receipts and bills, never from the purchase itself.
-- sales_invoices: read only for the project's other income, which never carries a work order.
select is((select array_agg(t order by t) from named where t not in ('procurements', 'sales_invoices')
     and (select prosrc from pg_proc where oid = 'public.work_order_cost_projects()'::regprocedure) !~ ('\mpublic\.' || t || '\M')),
  null, 'every table the cost functions take a work order from is in the list');
select ok((select prosrc from pg_proc where oid = 'public.work_order_cost_projects()'::regprocedure) ~ '\mpublic\.attendance_days\M'
     and pg_get_viewdef('public.labour_cost_attendance_days'::regclass) ~ 'attendance_days',
  'the attendance days behind the labour view are in the list');

select * from finish();
rollback;
