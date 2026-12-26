-- 3098: an Operational Manager sees the purchases and claims of a project and the ones they raised, in the tables and in the purchase views.
-- The check runs once per read: a call for every row took 3.3 seconds to list the orders of 5,000 purchases.
begin;
create extension if not exists pgtap;
select plan(8);
select is_empty($$select tablename, policyname from pg_policies where schemaname = 'public' and cmd in ('SELECT', 'ALL')
    and qual ~ 'actor_sees_spend\((?!NULL)'$$, 'no read rule calls the spend check for every row');
select is_empty($$select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'v'
    and pg_get_viewdef(oid) ~ 'actor_sees_(procurement|spend)\((?!NULL)'$$, 'no view calls it for every row');
insert into organizations (id, name, default_currency) values ('30980000-0000-0000-0000-00000000000a', '3098 A', 'IDR');
insert into auth.users (id, email) select ('30980000-0000-0000-0000-0000000000a' || n)::uuid, '3098-' || n || '@example.test' from generate_series(1, 2) n;
set local session_replication_role = replica;  -- plain rows: the write rules of these tables have their own tests
insert into profiles (id, org_id, full_name, email, role, built_in_role, status)
  select ('30980000-0000-0000-0000-0000000000a' || n)::uuid, '30980000-0000-0000-0000-00000000000a', 'Person ' || n, '3098-' || n || '@example.test', r::user_role, b, 'active'
    from (values (1, 'Admin', null), (2, 'Executive', 'operational_manager')) x(n, r, b);
insert into projects (id, org_id, name, status, currency, pmo_project_number) values
  ('30980000-0000-0000-0000-0000000000d1', '30980000-0000-0000-0000-00000000000a', 'A project', 'Ongoing Project', 'IDR', '3098-1');
-- 1: for the project. 2: no project, raised by the Admin. 3: no project, raised by the Operational Manager.
insert into procurements (id, org_id, title, project_id, requested_by_id, status, total_value, currency)
  select ('30980000-0000-0000-0000-0000000000c' || n)::uuid, '30980000-0000-0000-0000-00000000000a', 'Purchase ' || n, p::uuid, r::uuid, 'Ordered', 400, 'IDR'
    from (values (1, '30980000-0000-0000-0000-0000000000d1', '30980000-0000-0000-0000-0000000000a1'), (2, null, '30980000-0000-0000-0000-0000000000a1'),
                 (3, null, '30980000-0000-0000-0000-0000000000a2')) x(n, p, r);
insert into purchase_orders (id, org_id, procurement_id, po_number, currency)
  select ('30980000-0000-0000-0000-0000000000b' || n)::uuid, '30980000-0000-0000-0000-00000000000a', ('30980000-0000-0000-0000-0000000000c' || n)::uuid, 'PO-' || n, 'IDR' from generate_series(1, 3) n;
insert into procurement_items (org_id, procurement_id, name, quantity, rate)
  select '30980000-0000-0000-0000-00000000000a', ('30980000-0000-0000-0000-0000000000c' || n)::uuid, 'Item ' || n, 1, 1 from generate_series(1, 3) n;
insert into expense_claims (id, org_id, title, project_id, claimant_id, currency)
  select ('30980000-0000-0000-0000-0000000000e' || n)::uuid, '30980000-0000-0000-0000-00000000000a', 'Claim ' || n, p::uuid, r::uuid, 'IDR'
    from (values (1, '30980000-0000-0000-0000-0000000000d1', '30980000-0000-0000-0000-0000000000a1'), (2, null, '30980000-0000-0000-0000-0000000000a1'),
                 (3, null, '30980000-0000-0000-0000-0000000000a2')) x(n, p, r);
set local session_replication_role = origin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"30980000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select results_eq('select title from procurements order by 1', array['Purchase 1', 'Purchase 3'], 'an Operational Manager sees project purchases and their own, and no other office purchase');
select results_eq('select title from procurements_masked order by 1', array['Purchase 1', 'Purchase 3'], 'the purchase view gives the same purchases');
select results_eq('select po_number from purchase_orders_masked order by 1', array['PO-1', 'PO-3'], 'the order view gives the orders of those purchases');
select results_eq('select name from procurement_items_masked order by 1', array['Item 1', 'Item 3'], 'the item view gives the items of those purchases');
select results_eq('select title from expense_claims order by 1', array['Claim 1', 'Claim 3'], 'the same holds for claims');
set local request.jwt.claims = '{"sub":"30980000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is((select count(*)::int from procurements), 3, 'an Admin still sees every purchase');
select * from finish();
rollback;
