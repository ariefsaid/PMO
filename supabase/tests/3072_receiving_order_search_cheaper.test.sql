-- 3072: the order search for receiving returns nothing while receiving is off, and the same orders as before while it is on.
begin;
create extension if not exists pgtap;
select plan(5);
insert into organizations (id, name, default_currency, built_in_roles_enabled) values
 ('30720000-0000-0000-0000-000000000001', '3072 org', 'IDR', true);
insert into auth.users (id, email) values
 ('30720000-0000-0000-0000-0000000000a1', '3072-admin@example.test'), ('30720000-0000-0000-0000-0000000000a2', '3072-opm@example.test');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
 ('30720000-0000-0000-0000-0000000000a1', '30720000-0000-0000-0000-000000000001', 'Admin', '3072-admin@example.test', 'Admin', 'active', null),
 ('30720000-0000-0000-0000-0000000000a2', '30720000-0000-0000-0000-000000000001', 'Manager', '3072-opm@example.test', 'Project Manager', 'active', 'operational_manager');
insert into projects (id, org_id, name, status) values ('30720000-0000-0000-0000-0000000000e1', '30720000-0000-0000-0000-000000000001', 'Alpha', 'Ongoing Project');
insert into procurements (id, org_id, title, status, requested_by_id, currency, project_id)
select ('30720000-0000-0000-0000-00000000f' || lpad(n::text, 3, '0'))::uuid, '30720000-0000-0000-0000-000000000001', 'Purchase ' || n, 'Ordered',
       '30720000-0000-0000-0000-0000000000a1', 'IDR', case when n <= 3 then '30720000-0000-0000-0000-0000000000e1'::uuid end
  from generate_series(1, 6) n;
insert into purchase_orders (id, org_id, procurement_id, amount, status, po_number)
select ('30720000-0000-0000-0000-00000000a' || lpad(n::text, 3, '0'))::uuid, '30720000-0000-0000-0000-000000000001',
       ('30720000-0000-0000-0000-00000000f' || lpad(n::text, 3, '0'))::uuid, 10, 'Issued', 'PO-' || n
  from generate_series(1, 6) n;
select set_config('request.jwt.claims', '{"sub":"30720000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*)::int from search_receiving_orders(null, 0, null)), 0, 'with receiving off the search returns nothing');
reset role;
insert into order_receiving_settings (org_id, enabled) values ('30720000-0000-0000-0000-000000000001', true) on conflict (org_id) do update set enabled = true;
set local role authenticated;
select is((select count(*)::int from search_receiving_orders(null, 0, null)), 6, 'with receiving on a purchaser sees every order');
select is((select count(*)::int from search_receiving_orders('purchase 4', 0, null)), 1, 'the literal search still narrows the list');
select set_config('request.jwt.claims', '{"sub":"30720000-0000-0000-0000-0000000000a2","role":"authenticated"}', true);
select is((select count(*)::int from search_receiving_orders(null, 0, null)), 3,
  'an operational manager sees the orders of a project, as before');
select is((select count(*)::int from search_receiving_orders(null, 0, '30720000-0000-0000-0000-00000000a004')), 0,
  'an operational manager does not see another person''s order that has no project');
select * from finish();
rollback;
