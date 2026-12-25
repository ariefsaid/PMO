-- 3048_list_orders_to_receive.test.sql — the hub read returns only orders with quantity left to receive, plus their total, for the callers
-- search_receiving_orders() serves, and returns no price.
-- MUTATION NOTES (each run against the function with the one condition removed): drop the complete-receipt-without-lines test ... the PO-9 assertions go red; make it ignore the status ... the PO-10 assertion goes red;
--   drop actor_sees_spend ... the Operational Manager assertion goes red; drop assert_is_active_member ... the inactive assertion; drop assert_not_light ... the light assertion; drop not is_subcontract / not record_only / po.status / erp_docstatus ... the PO-12, 13, 14, 15 assertions.
-- MUTATION NOTES (earlier): drop the quantity-left exists ........ the fully received and no-line assertions go red; drop the org filter ... the org B assertions go red;
--   drop the caller gate ........ the Engineer assertion goes red; drop the settings check ........ the switched-off assertion goes red;
--   drop the cancelled-receipt filter ........ the cancelled receipt assertion goes red.
begin;
create extension if not exists pgtap;
select no_plan();
insert into organizations (id, name, default_currency, built_in_roles_enabled) values
 ('30480000-0000-0000-0000-000000000001', 'Hub org', 'IDR', true),
 ('30480000-0000-0000-0000-000000000002', 'Other hub org', 'IDR', true);
insert into auth.users (id, email) values
 ('30480000-0000-0000-0000-0000000000a1', 'lot-admin@example.com'),
 ('30480000-0000-0000-0000-0000000000a2', 'lot-store@example.com'),
 ('30480000-0000-0000-0000-0000000000a3', 'lot-eng@example.com'),
 ('30480000-0000-0000-0000-0000000000a5', 'lot-keeper@example.com'),
 ('30480000-0000-0000-0000-0000000000a6', 'lot-fin@example.com'),
 ('30480000-0000-0000-0000-0000000000a7', 'lot-opm@example.com'),
 ('30480000-0000-0000-0000-0000000000a8', 'lot-off@example.com'),
 ('30480000-0000-0000-0000-0000000000a9', 'lot-light@example.com'),
 ('30480000-0000-0000-0000-0000000000b1', 'lot-other-admin@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
 ('30480000-0000-0000-0000-0000000000a1', '30480000-0000-0000-0000-000000000001', 'Admin', 'lot-admin@example.com', 'Admin', 'active', null),
 ('30480000-0000-0000-0000-0000000000a2', '30480000-0000-0000-0000-000000000001', 'Storekeeper', 'lot-store@example.com', 'Engineer', 'active', 'storekeeper'),
 ('30480000-0000-0000-0000-0000000000a3', '30480000-0000-0000-0000-000000000001', 'Engineer', 'lot-eng@example.com', 'Engineer', 'active', null),
 ('30480000-0000-0000-0000-0000000000a5', '30480000-0000-0000-0000-000000000001', 'Keeper', 'lot-keeper@example.com', 'Engineer', 'active', null),
 ('30480000-0000-0000-0000-0000000000a6', '30480000-0000-0000-0000-000000000001', 'Finance', 'lot-fin@example.com', 'Finance', 'active', null),
 ('30480000-0000-0000-0000-0000000000a7', '30480000-0000-0000-0000-000000000001', 'Operational manager', 'lot-opm@example.com', 'Project Manager', 'active', 'operational_manager'),
 ('30480000-0000-0000-0000-0000000000a8', '30480000-0000-0000-0000-000000000001', 'Disabled', 'lot-off@example.com', 'Admin', 'disabled', null),
 ('30480000-0000-0000-0000-0000000000a9', '30480000-0000-0000-0000-000000000001', 'Light', 'lot-light@example.com', 'Admin', 'active', 'foreman'),
 ('30480000-0000-0000-0000-0000000000b1', '30480000-0000-0000-0000-000000000002', 'Other admin', 'lot-other-admin@example.com', 'Admin', 'active', null);
insert into companies (id, org_id, name, type) values
 ('30480000-0000-0000-0000-0000000000c9', '30480000-0000-0000-0000-000000000001', 'Vendor A', 'Vendor'),
 ('30480000-0000-0000-0000-0000000000d9', '30480000-0000-0000-0000-000000000002', 'Vendor B', 'Vendor');
insert into stock_warehouses (id, org_id, code, name, kind) values
 ('30480000-0000-0000-0000-0000000000f1', '30480000-0000-0000-0000-000000000001', 'LOT-WH', 'Hub warehouse', 'central');
insert into stock_warehouse_keepers (org_id, warehouse_id, user_id) values
 ('30480000-0000-0000-0000-000000000001', '30480000-0000-0000-0000-0000000000f1', '30480000-0000-0000-0000-0000000000a5');
insert into order_receiving_settings (org_id, enabled) values
 ('30480000-0000-0000-0000-000000000001', true), ('30480000-0000-0000-0000-000000000002', true)
  on conflict (org_id) do update set enabled = true;
-- Org A orders 1..6, org B order 7. n=1 none received, 2 part received, 3 fully received, 4 fully received but the receipt cancelled,
-- 5 no lines at all, 6 two lines (one full, one open), 8 fully received but the receipt was reversed.
insert into procurements (id, org_id, title, status, requested_by_id, currency, vendor_id)
select ('30480000-0000-0000-0000-00000000f' || lpad(n::text, 3, '0'))::uuid, '30480000-0000-0000-0000-000000000001', 'Purchase ' || n, 'Ordered',
       '30480000-0000-0000-0000-0000000000a1', 'IDR', '30480000-0000-0000-0000-0000000000c9' from generate_series(1, 6) n;
insert into procurements (id, org_id, title, status, requested_by_id, currency, vendor_id) values
 ('30480000-0000-0000-0000-00000000f007', '30480000-0000-0000-0000-000000000002', 'Other org purchase', 'Ordered', '30480000-0000-0000-0000-0000000000b1', 'IDR', '30480000-0000-0000-0000-0000000000d9');
insert into purchase_orders (id, org_id, procurement_id, amount, status, po_number)
select ('30480000-0000-0000-0000-00000000a' || lpad(n::text, 3, '0'))::uuid, case when n = 7 then '30480000-0000-0000-0000-000000000002'::uuid else '30480000-0000-0000-0000-000000000001'::uuid end,
       ('30480000-0000-0000-0000-00000000f' || lpad(n::text, 3, '0'))::uuid, 10, 'Issued', 'PO-' || n from generate_series(1, 7) n;
insert into procurement_items (id, org_id, procurement_id, name, quantity, rate)
select ('30480000-0000-0000-0000-00000000b' || lpad(n::text, 3, '0'))::uuid, case when n = 7 then '30480000-0000-0000-0000-000000000002'::uuid else '30480000-0000-0000-0000-000000000001'::uuid end,
       ('30480000-0000-0000-0000-00000000f' || lpad(n::text, 3, '0'))::uuid, 'Line ' || n, 10, 2 from generate_series(1, 7) n where n <> 5;
insert into procurement_items (id, org_id, procurement_id, name, quantity, rate) values
 ('30480000-0000-0000-0000-00000000b061', '30480000-0000-0000-0000-000000000001', '30480000-0000-0000-0000-00000000f006', 'Second line 6', 5, 2);
insert into procurement_receipts (id, org_id, procurement_id, status, erp_cancelled_at) values
 ('30480000-0000-0000-0000-00000000c002', '30480000-0000-0000-0000-000000000001', '30480000-0000-0000-0000-00000000f002', 'Partial', null),
 ('30480000-0000-0000-0000-00000000c003', '30480000-0000-0000-0000-000000000001', '30480000-0000-0000-0000-00000000f003', 'Complete', null),
 ('30480000-0000-0000-0000-00000000c004', '30480000-0000-0000-0000-000000000001', '30480000-0000-0000-0000-00000000f004', 'Complete', now()),
 ('30480000-0000-0000-0000-00000000c006', '30480000-0000-0000-0000-000000000001', '30480000-0000-0000-0000-00000000f006', 'Partial', null);
insert into procurement_receipt_lines (receipt_id, item_id, org_id, quantity, recorded_by) values
 ('30480000-0000-0000-0000-00000000c002', '30480000-0000-0000-0000-00000000b002', '30480000-0000-0000-0000-000000000001', 4, '30480000-0000-0000-0000-0000000000a1'),
 ('30480000-0000-0000-0000-00000000c003', '30480000-0000-0000-0000-00000000b003', '30480000-0000-0000-0000-000000000001', 10, '30480000-0000-0000-0000-0000000000a1'),
 ('30480000-0000-0000-0000-00000000c004', '30480000-0000-0000-0000-00000000b004', '30480000-0000-0000-0000-000000000001', 10, '30480000-0000-0000-0000-0000000000a1'),
 ('30480000-0000-0000-0000-00000000c006', '30480000-0000-0000-0000-00000000b006', '30480000-0000-0000-0000-000000000001', 10, '30480000-0000-0000-0000-0000000000a1');
-- Order 8: fully received through a receiving request that was then reversed, so the goods are owed again.
insert into procurements (id, org_id, title, status, requested_by_id, currency, vendor_id) values
 ('30480000-0000-0000-0000-00000000f008', '30480000-0000-0000-0000-000000000001', 'Purchase 8', 'Ordered', '30480000-0000-0000-0000-0000000000a1', 'IDR', '30480000-0000-0000-0000-0000000000c9');
insert into purchase_orders (id, org_id, procurement_id, amount, status, po_number) values
 ('30480000-0000-0000-0000-00000000a008', '30480000-0000-0000-0000-000000000001', '30480000-0000-0000-0000-00000000f008', 10, 'Issued', 'PO-8');
insert into procurement_items (id, org_id, procurement_id, name, quantity, rate) values
 ('30480000-0000-0000-0000-00000000b008', '30480000-0000-0000-0000-000000000001', '30480000-0000-0000-0000-00000000f008', 'Line 8', 10, 2);
insert into procurement_receipts (id, org_id, procurement_id, status) values
 ('30480000-0000-0000-0000-00000000c008', '30480000-0000-0000-0000-000000000001', '30480000-0000-0000-0000-00000000f008', 'Complete');
insert into procurement_receipt_lines (receipt_id, item_id, org_id, quantity, recorded_by) values
 ('30480000-0000-0000-0000-00000000c008', '30480000-0000-0000-0000-00000000b008', '30480000-0000-0000-0000-000000000001', 10, '30480000-0000-0000-0000-0000000000a1');
insert into order_receiving_requests (id, org_id, po_id, receiver_id, warehouse_id, receipt_date, counted_lines, receipt_id) values
 ('30480000-0000-0000-0000-00000000d008', '30480000-0000-0000-0000-000000000001', '30480000-0000-0000-0000-00000000a008', '30480000-0000-0000-0000-0000000000a1',
  '30480000-0000-0000-0000-0000000000f1', current_date, '[]'::jsonb, '30480000-0000-0000-0000-00000000c008');
insert into stock_documents (id, org_id, number, kind, status, warehouse_id, occurred_on, created_by, posted_by, posted_at, reason) values
 ('30480000-0000-0000-0000-00000000e008', '30480000-0000-0000-0000-000000000001', 'LOT-REV-8', 'adjustment', 'Posted', '30480000-0000-0000-0000-0000000000f1', current_date,
  '30480000-0000-0000-0000-0000000000a1', '30480000-0000-0000-0000-0000000000a1', now(), 'Receipt reversed');
insert into order_receiving_reversals (request_id, org_id, stock_document_id, reason, reversed_by) values
 ('30480000-0000-0000-0000-00000000d008', '30480000-0000-0000-0000-000000000001', '30480000-0000-0000-0000-00000000e008', 'Wrong goods', '30480000-0000-0000-0000-0000000000a1');
insert into projects (id, org_id, name, status) values
 ('30480000-0000-0000-0000-0000000000e1', '30480000-0000-0000-0000-000000000001', 'Hub project', 'Ongoing Project');
-- Orders 9..16 in org A, each with one open line (ordered 10, none counted) unless the case says otherwise.
-- 9 a live Complete receipt without lines, 10 a Partial receipt without lines, 11 a Complete receipt without lines cancelled in the accounting system,
-- 12 a subcontract, 13 record-only, 14 order status Closed (an order that is no longer open; there is no Cancelled order status), 15 an order from the accounting system, 16 a project purchase (visible to an Operational Manager).
insert into procurements (id, org_id, title, status, requested_by_id, currency, vendor_id, is_subcontract, record_only, project_id)
select ('30480000-0000-0000-0000-00000000f' || lpad(n::text, 3, '0'))::uuid, '30480000-0000-0000-0000-000000000001', 'Purchase ' || n, 'Ordered',
       '30480000-0000-0000-0000-0000000000a1', 'IDR', '30480000-0000-0000-0000-0000000000c9', n = 12, false,
       case when n = 16 then '30480000-0000-0000-0000-0000000000e1'::uuid end
  from generate_series(9, 16) n;
insert into purchase_orders (id, org_id, procurement_id, amount, status, po_number, erp_docstatus)
select ('30480000-0000-0000-0000-00000000a' || lpad(n::text, 3, '0'))::uuid, '30480000-0000-0000-0000-000000000001',
       ('30480000-0000-0000-0000-00000000f' || lpad(n::text, 3, '0'))::uuid, 10, case when n = 14 then 'Closed' else 'Issued' end, 'PO-' || n, case when n = 15 then 1 end
  from generate_series(9, 16) n;
insert into procurement_items (id, org_id, procurement_id, name, quantity, rate)
select ('30480000-0000-0000-0000-00000000b' || lpad(n::text, 3, '0'))::uuid, '30480000-0000-0000-0000-000000000001',
       ('30480000-0000-0000-0000-00000000f' || lpad(n::text, 3, '0'))::uuid, 'Line ' || n, 10, 2 from generate_series(9, 16) n;
update procurements set record_only = true where id = '30480000-0000-0000-0000-00000000f013';
insert into procurement_receipts (id, org_id, procurement_id, status, erp_cancelled_at) values
 ('30480000-0000-0000-0000-00000000c009', '30480000-0000-0000-0000-000000000001', '30480000-0000-0000-0000-00000000f009', 'Complete', null),
 ('30480000-0000-0000-0000-00000000c010', '30480000-0000-0000-0000-000000000001', '30480000-0000-0000-0000-00000000f010', 'Partial', null),
 ('30480000-0000-0000-0000-00000000c011', '30480000-0000-0000-0000-000000000001', '30480000-0000-0000-0000-00000000f011', 'Complete', now());
create function pg_temp.act(p text) returns void language sql as $$ select set_config('request.jwt.claims', json_build_object('sub', '30480000-0000-0000-0000-0000000000' || p, 'role', 'authenticated')::text, true) $$;

select is(has_function_privilege('anon', 'public.list_orders_to_receive(integer)', 'execute'), false, 'anon cannot execute the read');
select is(has_function_privilege('public', 'public.list_orders_to_receive(integer)', 'execute'), false, 'public cannot execute the read');
select is(has_function_privilege('authenticated', 'public.list_orders_to_receive(integer)', 'execute'), true, 'authenticated can execute the read');
select is(pg_get_function_result('public.list_orders_to_receive(integer)'::regprocedure),
  'TABLE(id uuid, number text, title text, project_name text, supplier_name text, total_count bigint)', 'the read returns names and a count only, no price');
set local role authenticated;

select pg_temp.act('a1');
select is((select array_agg(number order by number) from list_orders_to_receive(25)), array['PO-1', 'PO-10', 'PO-11', 'PO-16', 'PO-2', 'PO-4', 'PO-6', 'PO-8'], 'only orders with quantity left appear: none received, part received, cancelled receipt, one open line, reversed receipt, partial and cancelled receipts without lines, a project purchase');
select is((select count(*)::int from list_orders_to_receive(25) where number = 'PO-3'), 0, 'a fully received order is absent');
select is((select count(*)::int from list_orders_to_receive(25) where number = 'PO-5'), 0, 'an order with no lines is absent');
select is((select count(*)::int from list_orders_to_receive(25) where number = 'PO-2'), 1, 'a partly received order is present');
select is((select count(*)::int from list_orders_to_receive(25) where number = 'PO-4'), 1, 'an order whose only receipt was cancelled still has quantity left');
select is((select count(*)::int from list_orders_to_receive(25) where number = 'PO-6'), 1, 'an order with one open line among received lines is present');
select is((select count(*)::int from list_orders_to_receive(2)), 2, 'the limit caps the rows returned');
select is((select distinct total_count from list_orders_to_receive(2)), 8::bigint, 'the total counts every order with quantity left, not only the returned rows');
select is((select count(*)::int from list_orders_to_receive()), 5, 'the default limit returns up to five rows');
select is((select count(*)::int from list_orders_to_receive(25) where number in ('PO-9', 'PO-12', 'PO-13', 'PO-14', 'PO-15')), 0, 'a complete receipt without lines, a subcontract, a record-only purchase, a closed order and an accounting-system order are all absent');
select is((select count(*)::int from list_orders_to_receive(25) where number = 'PO-9'), 0, 'a live Complete receipt without lines takes the order out');
select is((select count(*)::int from list_orders_to_receive(25) where number = 'PO-10'), 1, 'a Partial receipt without lines keeps the order listed');
select is((select count(*)::int from list_orders_to_receive(25) where number = 'PO-11'), 1, 'a Complete receipt cancelled in the accounting system keeps the order listed');
select is((select count(*)::int from list_orders_to_receive(25) where number = 'PO-12'), 0, 'a subcontract is absent');
select is((select count(*)::int from list_orders_to_receive(25) where number = 'PO-13'), 0, 'a record-only purchase is absent');
select is((select count(*)::int from list_orders_to_receive(25) where number = 'PO-14'), 0, 'a closed order is absent');
select is((select count(*)::int from list_orders_to_receive(25) where number = 'PO-15'), 0, 'an order from the accounting system is absent');
select is((select count(*)::int from list_orders_to_receive(25) where number = 'PO-8'), 1, 'a fully received order whose receipt was reversed is listed again');
select is((select project_name is null and supplier_name = 'Vendor A' from list_orders_to_receive(25) where number = 'PO-1'), true, 'the supplier name is returned and an order without a project has none');
select is((select count(*)::int from list_orders_to_receive(25) where id not in (select id from search_receiving_orders(null, 0, null))), 0, 'every row is also a row of the receiving search, so no caller sees more');
select throws_ok($$select * from list_orders_to_receive(0)$$, '22023', null, 'a zero limit is refused');
select throws_ok($$select * from list_orders_to_receive(26)$$, '22023', null, 'a limit over 25 is refused');

-- A Finance purchaser reads the same list.
select pg_temp.act('a6');
select is((select array_agg(number order by number) from list_orders_to_receive(25)), array['PO-1', 'PO-10', 'PO-11', 'PO-16', 'PO-2', 'PO-4', 'PO-6', 'PO-8'], 'a Finance user reads the orders with quantity left');

-- A caller who is not a purchaser is refused: no right, a storekeeper, and a warehouse keeper alike.
select pg_temp.act('a3');
select throws_ok($$select * from list_orders_to_receive(25)$$, '42501', null, 'a caller with no receiving right is refused');
select pg_temp.act('a2');
select throws_ok($$select * from list_orders_to_receive(25)$$, '42501', null, 'a storekeeper who is not a purchaser is refused');
select pg_temp.act('a5');
select throws_ok($$select * from list_orders_to_receive(25)$$, '42501', null, 'a warehouse keeper who is not a purchaser is refused');

-- An Operational Manager sees only the purchase that belongs to a project, never the overhead purchases.
select pg_temp.act('a7');
select is((select string_agg(number, ',') from list_orders_to_receive(25)), 'PO-16', 'an Operational Manager reads only the project purchase (the spend rule)');
-- An inactive member and a light account are refused.
select pg_temp.act('a8');
select throws_ok($$select * from list_orders_to_receive(25)$$, null, null, 'an inactive member is refused');
select pg_temp.act('a9');
select throws_ok($$select * from list_orders_to_receive(25)$$, '42501', null, 'a light account is refused');

-- Another organisation sees only its own order.
select pg_temp.act('b1');
select is((select string_agg(number, ',') from list_orders_to_receive(25)), 'PO-7', 'organisation B sees only its own order');
select is((select distinct total_count from list_orders_to_receive(25)), 1::bigint, 'organisation B total counts only its own order');

-- Order receiving switched off gives nothing.
reset role;
update order_receiving_settings set enabled = false where org_id = '30480000-0000-0000-0000-000000000001';
set local role authenticated;
select pg_temp.act('a1');
select is((select count(*)::int from list_orders_to_receive(25)), 0, 'with order receiving switched off the read gives nothing');
select * from finish();
rollback;
