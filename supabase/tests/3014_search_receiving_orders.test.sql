-- 3014_search_receiving_orders.test.sql — the paged order search for receiving returns exactly the orders list_receiving_orders() returns,
-- for the same callers, with a literal search, a stable page and a saved-id lookup.
-- MUTATION NOTES: drop the actor_sees_spend line .......... the set-equality assertions go red; use LIKE instead of position ... the literal assertions go red;
--   drop the org filter ........ the org B assertions go red; drop the caller gate ......... the Engineer assertion goes red.
begin;
create extension if not exists pgtap;
select no_plan();
insert into organizations (id, name, default_currency, built_in_roles_enabled) values
 ('30140000-0000-0000-0000-000000000001', 'Receiving org', 'IDR', true),
 ('30140000-0000-0000-0000-000000000002', 'Other receiving org', 'IDR', true);
insert into auth.users (id, email) values
 ('30140000-0000-0000-0000-0000000000a1', 'sro-admin@example.com'),
 ('30140000-0000-0000-0000-0000000000a2', 'sro-keeper@example.com'),
 ('30140000-0000-0000-0000-0000000000a3', 'sro-eng@example.com'),
 ('30140000-0000-0000-0000-0000000000a4', 'sro-inactive@example.com'),
 ('30140000-0000-0000-0000-0000000000b1', 'sro-other-admin@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
 ('30140000-0000-0000-0000-0000000000a1', '30140000-0000-0000-0000-000000000001', 'Admin', 'sro-admin@example.com', 'Admin', 'active', null),
 ('30140000-0000-0000-0000-0000000000a2', '30140000-0000-0000-0000-000000000001', 'Keeper', 'sro-keeper@example.com', 'Engineer', 'active', 'storekeeper'),
 ('30140000-0000-0000-0000-0000000000a3', '30140000-0000-0000-0000-000000000001', 'Engineer', 'sro-eng@example.com', 'Engineer', 'active', null),
 ('30140000-0000-0000-0000-0000000000a4', '30140000-0000-0000-0000-000000000001', 'Inactive', 'sro-inactive@example.com', 'Admin', 'disabled', null),
 ('30140000-0000-0000-0000-0000000000b1', '30140000-0000-0000-0000-000000000002', 'Other admin', 'sro-other-admin@example.com', 'Admin', 'active', null);
insert into companies (id, org_id, name, type) values
 ('30140000-0000-0000-0000-0000000000c9', '30140000-0000-0000-0000-000000000001', 'Vendor A', 'Vendor'),
 ('30140000-0000-0000-0000-0000000000d9', '30140000-0000-0000-0000-000000000002', 'Vendor B', 'Vendor');
insert into order_receiving_settings (org_id, enabled) values
 ('30140000-0000-0000-0000-000000000001', true), ('30140000-0000-0000-0000-000000000002', true)
  on conflict (org_id) do update set enabled = true;
-- 30 orders in org A (more than one page), with literal special characters and two orders sharing one number; one in org B.
insert into procurements (id, org_id, title, status, requested_by_id, currency, vendor_id)
select ('30140000-0000-0000-0000-00000000f' || lpad(n::text, 3, '0'))::uuid, '30140000-0000-0000-0000-000000000001', case n when 3 then 'Cable tray 6 m' when 4 then 'Cable tray 9 m' else 'Purchase ' || n end, 'Ordered',
       '30140000-0000-0000-0000-0000000000a1', 'IDR', '30140000-0000-0000-0000-0000000000c9'
  from generate_series(1, 30) n;
insert into procurements (id, org_id, title, status, requested_by_id, currency, vendor_id) values
 ('30140000-0000-0000-0000-00000000e001', '30140000-0000-0000-0000-000000000002', 'Other org purchase', 'Ordered', '30140000-0000-0000-0000-0000000000b1', 'IDR', '30140000-0000-0000-0000-0000000000d9');
insert into projects (id, org_id, name, status) values
 ('30140000-0000-0000-0000-0000000000e1', '30140000-0000-0000-0000-000000000001', 'Alpha Tower', 'Ongoing Project'),
 ('30140000-0000-0000-0000-0000000000e2', '30140000-0000-0000-0000-000000000002', 'Beta Secret', 'Ongoing Project');
-- order 3 names a project of its own organisation; order 6 points at another organisation's project (a bad association).
update procurements set project_id = '30140000-0000-0000-0000-0000000000e1' where id = '30140000-0000-0000-0000-00000000f003';
update procurements set project_id = '30140000-0000-0000-0000-0000000000e2' where id = '30140000-0000-0000-0000-00000000f006';
insert into purchase_orders (id, org_id, procurement_id, amount, status, po_number)
select ('30140000-0000-0000-0000-00000000a' || lpad(n::text, 3, '0'))::uuid, '30140000-0000-0000-0000-000000000001',
       ('30140000-0000-0000-0000-00000000f' || lpad(n::text, 3, '0'))::uuid, 10, 'Issued',
       case n when 1 then 'PO_50%' when 2 then 'PO\X' when 3 then 'PO-DUP' when 4 then 'PO-DUP' when 5 then 'POX50Y' else 'PO-' || lpad(n::text, 3, '0') end
  from generate_series(1, 30) n;
insert into purchase_orders (id, org_id, procurement_id, amount, status, po_number) values
 ('30140000-0000-0000-0000-00000000ae01', '30140000-0000-0000-0000-000000000002', '30140000-0000-0000-0000-00000000e001', 10, 'Issued', 'PO-OTHER');
create function pg_temp.act(p text) returns void language sql as $$ select set_config('request.jwt.claims', json_build_object('sub', '30140000-0000-0000-0000-0000000000' || p, 'role', 'authenticated')::text, true) $$;

select is(has_function_privilege('anon', 'public.search_receiving_orders(text,integer,uuid)', 'execute'), false, 'anon cannot execute the order search');
select is(has_function_privilege('authenticated', 'public.search_receiving_orders(text,integer,uuid)', 'execute'), true, 'authenticated can execute the order search');
set local role authenticated;

-- A purchaser: the first page holds 25 rows plus the 26th, the second page the rest; no row repeats; together they equal the list read.
select pg_temp.act('a1');
select is((select count(*)::int from search_receiving_orders(null, 0, null)), 26, 'the first page returns 25 rows and the extra row that says there is more');
select is((select count(*)::int from search_receiving_orders(null, 25, null)), 5, 'the next page returns the rest');
select is((select count(distinct s.id)::int from (select * from search_receiving_orders(null, 0, null) limit 25) s), 25, 'a page holds no repeated order');
select is((select count(distinct x.id)::int from (select * from (select * from search_receiving_orders(null, 0, null) limit 25) a union all select * from search_receiving_orders(null, 25, null)) x), 30,
  'two pages together are 30 different orders, none lost or repeated at the boundary');
select is((select array_agg(x.id order by x.id) from (select * from (select * from search_receiving_orders(null, 0, null) limit 25) a union select * from search_receiving_orders(null, 25, null)) x),
  (select array_agg((e->>'id')::uuid order by (e->>'id')::uuid) from jsonb_array_elements(list_receiving_orders()) e), 'the pages hold exactly the orders list_receiving_orders returns');
-- literal search: percent, underscore and backslash are ordinary characters
select is((select count(*)::int from search_receiving_orders('50%', 0, null)), 1, 'a percent sign matches only a number that contains it');
select is((select number from search_receiving_orders('50%', 0, null)), 'PO_50%', 'the percent search finds PO_50% and not POX50Y');
select is((select count(*)::int from search_receiving_orders('po_', 0, null)), 1, 'an underscore is literal: it matches PO_50% only');
select is((select count(*)::int from search_receiving_orders('\x', 0, null)), 1, 'a backslash is literal');
select is((select count(*)::int from search_receiving_orders('pO-dUp', 0, null)), 2, 'the search ignores case, and two orders with one number both stay');
select is((select count(*)::int from search_receiving_orders('no-such-number', 0, null)), 0, 'a search with no match returns nothing');
select is((select count(*)::int from search_receiving_orders('cable tray', 0, null)), 2, 'a search by the purchase name finds both look-alike orders');
select is((select number || '|' || title from search_receiving_orders('6 m', 0, null)), 'PO-DUP|Cable tray 6 m', 'the title tells the two orders with one number apart');
select is((select title from search_receiving_orders(null, 0, '30140000-0000-0000-0000-00000000a004')), 'Cable tray 9 m', 'the saved-id lookup returns the title');
-- saved id: one row, independent of the search text and the offset
select is((select number from search_receiving_orders('zzz', 99, '30140000-0000-0000-0000-00000000a003')), 'PO-DUP', 'a saved order is found whatever the search text and offset');
select is((select count(*)::int from search_receiving_orders(null, 0, '30140000-0000-0000-0000-00000000a003')), 1, 'the saved-id lookup returns one row');
select is((select count(*)::int from search_receiving_orders(null, 0, '30140000-0000-0000-0000-00000000ae01')), 0, 'another organisation''s order id returns nothing');
select throws_ok($$select * from search_receiving_orders(null, -1, null)$$, '22023', null, 'a negative offset is refused');
select throws_ok($$select * from search_receiving_orders(repeat('x', 201), 0, null)$$, '22023', null, 'an over-long search text is refused');

-- The storekeeper without purchasing scope sees exactly what the list read shows them.
select pg_temp.act('a2');
select is((select count(*)::int from (select * from search_receiving_orders(null, 0, null) limit 25) a) + (select count(*)::int from search_receiving_orders(null, 25, null)),
  (select jsonb_array_length(list_receiving_orders())), 'a storekeeper without purchasing scope sees as many orders as the list read shows');
-- An Engineer with no receiving role gets nothing, as the list read does.
select pg_temp.act('a3');
select is((select count(*)::int from search_receiving_orders(null, 0, null)), 0, 'a caller with no receiving role gets no orders');
select is((select count(*)::int from search_receiving_orders(null, 0, '30140000-0000-0000-0000-00000000a003')), 0, 'a caller with no receiving role cannot look up an order by id');
-- An inactive caller is refused.
select pg_temp.act('a4');
select throws_ok($$select * from search_receiving_orders(null, 0, null)$$, null, null, 'an inactive member is refused');
-- Another organisation sees only its own order, and never organisation A's.
select pg_temp.act('b1');
select is((select string_agg(number, ',') from search_receiving_orders(null, 0, null)), 'PO-OTHER', 'organisation B sees only its own order');
select is((select count(*)::int from search_receiving_orders('PO-', 0, '30140000-0000-0000-0000-00000000a003')), 0, 'organisation B cannot look up an organisation A order');
-- Project and supplier names: names only, own organisation only, searchable, and saved identity carries them.
select pg_temp.act('a1');
select is((select project_name || '|' || supplier_name from search_receiving_orders(null, 0, '30140000-0000-0000-0000-00000000a003')), 'Alpha Tower|Vendor A', 'the order carries its project and supplier names');
select is((select count(*)::int from search_receiving_orders('alpha tower', 0, null)), 1, 'the project name is searched');
select is((select count(*)::int from search_receiving_orders('vendor a', 0, null)), 26, 'the supplier name is searched (every order matches, so the first page is full)');
select is((select project_name is null from search_receiving_orders(null, 0, '30140000-0000-0000-0000-00000000a006')), true, 'another organisation''s project name is never returned');
select is((select count(*)::int from search_receiving_orders('beta secret', 0, null)) + (select count(*)::int from search_receiving_orders('vendor b', 0, null)), 0, 'another organisation''s names are not searchable');
select pg_temp.act('a2');
select is((select project_name from search_receiving_orders(null, 0, '30140000-0000-0000-0000-00000000a003')), 'Alpha Tower', 'a storekeeper without purchasing scope sees the project name of an order they may receive');
select * from finish();
rollback;
