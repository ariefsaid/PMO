-- 2879_stock_on_hand_page.test.sql — speed (#3014, #1130): get_stock_on_hand_page(p_warehouse_id, p_include_zero, p_search, p_tag, p_page, p_page_size). Migration under test: 2879.
-- AC-STK-032 the page holds exactly the rows, quantities and values get_stock_on_hand holds (same rows, same figures) · the screen's order (item code, numeric: ITEM-9 before ITEM-10) ·
-- search by code, name or tag word · tag filter · paging with the page pulled back when past the end · the summary of the WHOLE filtered set (count of balances, items, locations,
-- central, value, tag options, location names two locations share) · AC-STK-020 cost keys only for a cost reader · AC-STK-031 tenancy · who may call it.
-- Mutation check: mut:page_org (remove the org filter: the two-organisation cases go red) · mut:page_cost (v_cost := true: the Engineer cases go red) ·
-- mut:hide_all (stock_can_see_cost() returns false while the organisation hides prices: the 3223 Admin, Executive, Finance and Project Manager cases go red) ·
-- mut:page_tag (drop the tag filter: the tag case goes red) · mut:page_search (drop the search filter: the search cases go red).
begin;
create extension if not exists pgtap;
select * from no_plan();

insert into organizations (id, name, default_currency, default_timezone) values ('28790000-0000-0000-0000-00000000000a', 'OP Org', 'IDR', 'UTC'), ('28790000-0000-0000-0000-00000000000b', 'OP Other Org', 'IDR', 'UTC');
insert into auth.users (id, email) values ('28790000-0000-0000-0000-0000000000a1', 'op-admin@example.com'), ('28790000-0000-0000-0000-0000000000a2', 'op-keeper@example.com'),
  ('28790000-0000-0000-0000-0000000000a3', 'op-gone@example.com'), ('28790000-0000-0000-0000-0000000000b1', 'op-xadmin@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('28790000-0000-0000-0000-0000000000a1', '28790000-0000-0000-0000-00000000000a', 'OP Admin', 'op-admin@example.com', 'Admin', 'active'),
  ('28790000-0000-0000-0000-0000000000a2', '28790000-0000-0000-0000-00000000000a', 'OP Keeper', 'op-keeper@example.com', 'Engineer', 'active'),
  ('28790000-0000-0000-0000-0000000000a3', '28790000-0000-0000-0000-00000000000a', 'OP Gone', 'op-gone@example.com', 'Engineer', 'active'),
  ('28790000-0000-0000-0000-0000000000b1', '28790000-0000-0000-0000-00000000000b', 'OP Other Admin', 'op-xadmin@example.com', 'Admin', 'active');
create function public.op_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
insert into projects (id, org_id, name, status, project_manager_id) values
  ('28790000-0000-0000-0000-0000000000c1', '28790000-0000-0000-0000-00000000000a', 'OP Job', 'Ongoing Project', '28790000-0000-0000-0000-0000000000a1');
insert into stock_units (id, org_id, code, name, whole_only) values
  ('28790000-0000-0000-0000-0000000000d1', '28790000-0000-0000-0000-00000000000a', 'pc', 'Piece', false), ('28790000-0000-0000-0000-0000000000d3', '28790000-0000-0000-0000-00000000000b', 'pc', 'Piece', false);
insert into stock_tags (id, org_id, name) values ('28790000-0000-0000-0000-0000000000e1', '28790000-0000-0000-0000-00000000000a', 'Client supplied');
insert into stock_items (id, org_id, code, name, unit_id, tag_id) values
  ('28790000-0000-0000-0000-000000001001', '28790000-0000-0000-0000-00000000000a', 'ITEM-2', 'Pipe', '28790000-0000-0000-0000-0000000000d1', null),
  ('28790000-0000-0000-0000-000000001002', '28790000-0000-0000-0000-00000000000a', 'ITEM-9', 'Bag', '28790000-0000-0000-0000-0000000000d1', null),
  ('28790000-0000-0000-0000-000000001003', '28790000-0000-0000-0000-00000000000a', 'ITEM-10', 'Sand', '28790000-0000-0000-0000-0000000000d1', '28790000-0000-0000-0000-0000000000e1'),
  ('28790000-0000-0000-0000-000000001004', '28790000-0000-0000-0000-00000000000a', 'ZERO-1', 'Empty bin', '28790000-0000-0000-0000-0000000000d1', null),
  ('28790000-0000-0000-0000-000000001011', '28790000-0000-0000-0000-00000000000b', 'XPIPE', 'Other pipe', '28790000-0000-0000-0000-0000000000d3', null);
insert into stock_warehouses (id, org_id, code, name, kind, project_id) values
  ('28790000-0000-0000-0000-000000002001', '28790000-0000-0000-0000-00000000000a', 'CEN', 'Central', 'central', null),
  ('28790000-0000-0000-0000-000000002002', '28790000-0000-0000-0000-00000000000a', 'YARD-A', 'Yard', 'site', '28790000-0000-0000-0000-0000000000c1'),
  ('28790000-0000-0000-0000-000000002003', '28790000-0000-0000-0000-00000000000a', 'YARD-B', 'Yard', 'site', '28790000-0000-0000-0000-0000000000c1'),
  ('28790000-0000-0000-0000-000000002011', '28790000-0000-0000-0000-00000000000b', 'XCEN', 'Other central', 'central', null);

select op_as('28790000-0000-0000-0000-0000000000a1');
select create_stock_document(jsonb_build_object('kind','receive','warehouse_id','28790000-0000-0000-0000-000000002001'), jsonb_build_array(
  jsonb_build_object('item_id','28790000-0000-0000-0000-000000001001','quantity',10,'unit_cost',5), jsonb_build_object('item_id','28790000-0000-0000-0000-000000001002','quantity',3,'unit_cost',4),
  jsonb_build_object('item_id','28790000-0000-0000-0000-000000001003','quantity',7.5,'unit_cost',2), jsonb_build_object('item_id','28790000-0000-0000-0000-000000001004','quantity',1,'unit_cost',1)), true);
select create_stock_document(jsonb_build_object('kind','receive','warehouse_id','28790000-0000-0000-0000-000000002002'), jsonb_build_array(
  jsonb_build_object('item_id','28790000-0000-0000-0000-000000001001','quantity',6,'unit_cost',5)), true);
select create_stock_document(jsonb_build_object('kind','receive','warehouse_id','28790000-0000-0000-0000-000000002003'), jsonb_build_array(
  jsonb_build_object('item_id','28790000-0000-0000-0000-000000001001','quantity',2,'unit_cost',5)), true);
select op_as('28790000-0000-0000-0000-0000000000b1');
select create_stock_document(jsonb_build_object('kind','receive','warehouse_id','28790000-0000-0000-0000-000000002011'), jsonb_build_array(jsonb_build_object('item_id','28790000-0000-0000-0000-000000001011','quantity',5,'unit_cost',3)), true);
reset role;
update stock_balances set qty_on_hand = 0, value_on_hand = 0 where item_id = '28790000-0000-0000-0000-000000001004';   -- the empty bin: a zero balance, hidden unless asked for

create function public.op_pg(p_wh uuid, p_zero boolean, p_q text, p_tag text, p_page int, p_size int) returns jsonb language sql as $$ select public.get_stock_on_hand_page(p_wh, p_zero, p_q, p_tag, p_page, p_size) $$;
create function public.op_codes(p jsonb) returns text language sql as $$ select coalesce(string_agg(r->>'item_code' || '@' || (r->>'warehouse_code'), ',' order by ord), '') from jsonb_array_elements(p->'rows') with ordinality t(r, ord) $$;

-- AC-STK-032 same rows, same figures as get_stock_on_hand (the page of 200 holds the whole set; the tag word is the only added key)
select op_as('28790000-0000-0000-0000-0000000000a1');
select is((select jsonb_agg(r - 'tag_name' order by r->>'item_id', r->>'warehouse_id') from jsonb_array_elements(op_pg(null, false, null, null, 1, 200)->'rows') r),
          (select jsonb_agg(r order by r->>'item_id', r->>'warehouse_id') from jsonb_array_elements(get_stock_on_hand(null, null, false)) r),
          'AC-STK-032 the page holds exactly the rows, quantities, averages and values the full read holds (an Admin, cost included)');
select is((select jsonb_agg(r - 'tag_name' order by r->>'item_id', r->>'warehouse_id') from jsonb_array_elements(op_pg(null, true, null, null, 1, 200)->'rows') r),
          (select jsonb_agg(r order by r->>'item_id', r->>'warehouse_id') from jsonb_array_elements(get_stock_on_hand(null, null, true)) r),
          'AC-STK-032 and the same with zero balances shown');
select is((select jsonb_agg(r - 'tag_name' order by r->>'item_id', r->>'warehouse_id') from jsonb_array_elements(op_pg('28790000-0000-0000-0000-000000002002', false, null, null, 1, 200)->'rows') r),
          (select jsonb_agg(r order by r->>'item_id', r->>'warehouse_id') from jsonb_array_elements(get_stock_on_hand('28790000-0000-0000-0000-000000002002', null, false)) r),
          'AC-STK-032 and for one location');
select is(op_pg(null, false, null, null, 1, 200)->>'total', '5', 'AC-STK-032 the total counts the five stocked balances (the zero one is hidden)');
select is(op_pg(null, true, null, null, 1, 200)->>'total', '6', 'AC-STK-032 and the sixth when zero balances are shown');

-- the screen's order: item code first with numbers compared as numbers, then location code
select is(op_codes(op_pg(null, false, null, null, 1, 200)), 'ITEM-2@CEN,ITEM-2@YARD-A,ITEM-2@YARD-B,ITEM-9@CEN,ITEM-10@CEN',
          'C18 item first, then location; ITEM-9 sorts before ITEM-10');

-- paging
select is(op_codes(op_pg(null, false, null, null, 1, 2)), 'ITEM-2@CEN,ITEM-2@YARD-A', 'the first page of two');
select is(op_codes(op_pg(null, false, null, null, 2, 2)), 'ITEM-2@YARD-B,ITEM-9@CEN', 'the second page of two');
select is(op_pg(null, false, null, null, 2, 2)->>'total', '5', 'every page carries the total of the whole filtered set');
select is(op_codes(op_pg(null, false, null, null, 99, 2)), 'ITEM-10@CEN', 'a page past the end is pulled back to the last page');
select is(op_pg(null, false, null, null, 99, 2)->>'page', '3', 'and says which page it served');
select is(op_pg(null, false, null, null, 0, 2)->>'page', '1', 'page 0 is page 1');

-- search: code, name or tag word, any case; the count before the search stays in all_total (mut:page_search)
select is(op_codes(op_pg(null, false, 'item-1', null, 1, 25)), 'ITEM-10@CEN', 'search finds a code, any case');
select is(op_codes(op_pg(null, false, ' BAG ', null, 1, 25)), 'ITEM-9@CEN', 'search finds a name, trimmed');
select is(op_codes(op_pg(null, false, 'client', null, 1, 25)), 'ITEM-10@CEN', 'search finds an item by its tag word');
select is(op_pg(null, false, 'item-1', null, 1, 25)->>'total', '1', 'the total follows the search');
select is(op_pg(null, false, 'item-1', null, 1, 25)->>'all_total', '5', 'while all_total keeps the count before it');
select is(op_pg(null, false, '%', null, 1, 25)->>'total', '0', 'a percent sign is text, not a wildcard');

-- tag filter and the tag word on the row (mut:page_tag)
select is(op_codes(op_pg(null, false, null, 'Client supplied', 1, 25)), 'ITEM-10@CEN', 'the tag filter keeps only that tag''s items');
select is(op_pg(null, false, null, 'Client supplied', 1, 25)->'rows'->0->>'tag_name', 'Client supplied', 'a tagged row carries its tag word');
select is(op_pg(null, false, null, null, 1, 25)->'rows'->0 ? 'tag_name', false, 'an ordinary row carries none');
select is(op_pg(null, false, 'pipe', null, 1, 25)->'tags', '["Client supplied"]'::jsonb, 'the tag options come from the whole warehouse-and-zero set, not from the search');

-- the summary is of the whole filtered set, not of the page
select is((op_pg(null, false, null, null, 1, 2)->>'items') || '/' || (op_pg(null, false, null, null, 1, 2)->>'warehouses') || '/' || (op_pg(null, false, null, null, 1, 2)->>'central'), '3/3/3',
          'items, locations and central balances are counted over the whole filtered set (page size 2 shows 2 rows)');
select is(op_pg(null, false, null, null, 1, 2)->>'total_value', (select trim_scale(sum((r->>'value_on_hand')::numeric))::text from jsonb_array_elements(get_stock_on_hand(null, null, false)) r),
          'the value total is the sum of the whole filtered set''s value column');
select is(op_pg(null, false, 'pipe', null, 1, 2)->>'total_value', '90', 'and follows the search (18 pipes at 5)');
select is(op_pg(null, false, null, null, 1, 25)->'shared_names', '["Yard"]'::jsonb, 'two locations named Yard: the screen will say their codes');

-- AC-STK-020 cost keys only for a cost reader (mut:page_cost)
select op_as('28790000-0000-0000-0000-0000000000a2');
select is(op_pg(null, false, null, null, 1, 25)->'rows'->0 ? 'value_on_hand', false, 'AC-STK-020 an Engineer gets no value on a row');
select is(op_pg(null, false, null, null, 1, 25)->'rows'->0 ? 'avg_cost', false, 'AC-STK-020 nor an average cost');
select is(op_pg(null, false, null, null, 1, 25)->'total_value', 'null'::jsonb, 'AC-STK-020 nor a value total');
select is(op_pg(null, false, null, null, 1, 25)->>'total', '5', 'AC-STK-020 yet the same five balances');

-- 3015 the page comes through the item-code index, and every role gets the same rows (only the cost keys differ)
select ok(exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'stock_items_org_code_natural_idx'), '3015 the stock_items (org_id, code) natural-order index exists');
select is(op_codes(op_pg(null, false, null, null, 2, 2)), 'ITEM-2@YARD-B,ITEM-9@CEN', '3015 the Engineer''s page 2 (size 2) holds the same pairs as the Admin''s page 2');
select is(op_codes(op_pg(null, false, 'item-1', null, 1, 25)), 'ITEM-10@CEN', '3015 the Engineer''s search finds the Admin''s code');
select is(op_codes(op_pg(null, false, null, 'Client supplied', 1, 25)), 'ITEM-10@CEN', '3015 the Engineer''s tag filter finds the Admin''s code');

-- 3223 the organisation hides prices from requesters: the four roles that may see cost keep the whole page, values included (mut:hide_all)
reset role;
insert into auth.users (id, email) values ('28790000-0000-0000-0000-0000000000a4', 'op-exec@example.com'), ('28790000-0000-0000-0000-0000000000a5', 'op-fin@example.com'), ('28790000-0000-0000-0000-0000000000a6', 'op-pm@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('28790000-0000-0000-0000-0000000000a4', '28790000-0000-0000-0000-00000000000a', 'OP Executive', 'op-exec@example.com', 'Executive', 'active'),
  ('28790000-0000-0000-0000-0000000000a5', '28790000-0000-0000-0000-00000000000a', 'OP Finance', 'op-fin@example.com', 'Finance', 'active'),
  ('28790000-0000-0000-0000-0000000000a6', '28790000-0000-0000-0000-00000000000a', 'OP Project Manager', 'op-pm@example.com', 'Project Manager', 'active');
select op_as('28790000-0000-0000-0000-0000000000a1');
select set_config('op.open_page', op_pg(null, false, null, null, 1, 25)::text, true);   -- the Admin's page while prices are open
select is(get_hide_prices_enabled(), false, '3223 prices start open');
select is(set_hide_prices_enabled(true), true, '3223 the Admin hides prices from requesters');
select op_as('28790000-0000-0000-0000-0000000000a1');
select is(get_hide_prices_enabled(), true, '3223 Admin: prices are hidden in this organisation');
select is(op_pg(null, false, null, null, 1, 25)->>'total_value', '117', '3223 Admin: the value total still shows');
select is((select count(*)::int from jsonb_array_elements(op_pg(null, false, null, null, 1, 25)->'rows') r where r ? 'value_on_hand' and r ? 'avg_cost'), 5, '3223 Admin: all five rows carry a value and an average cost');
select is(op_pg(null, false, null, null, 1, 25), current_setting('op.open_page')::jsonb, '3223 Admin: the page equals the Admin''s page while prices were open');
select op_as('28790000-0000-0000-0000-0000000000a4');
select is(get_hide_prices_enabled(), true, '3223 Executive: prices are hidden in this organisation');
select is(op_pg(null, false, null, null, 1, 25)->>'total_value', '117', '3223 Executive: the value total still shows');
select is((select count(*)::int from jsonb_array_elements(op_pg(null, false, null, null, 1, 25)->'rows') r where r ? 'value_on_hand' and r ? 'avg_cost'), 5, '3223 Executive: all five rows carry a value and an average cost');
select is(op_pg(null, false, null, null, 1, 25), current_setting('op.open_page')::jsonb, '3223 Executive: the page equals the Admin''s page while prices were open');
select op_as('28790000-0000-0000-0000-0000000000a5');
select is(get_hide_prices_enabled(), true, '3223 Finance: prices are hidden in this organisation');
select is(op_pg(null, false, null, null, 1, 25)->>'total_value', '117', '3223 Finance: the value total still shows');
select is((select count(*)::int from jsonb_array_elements(op_pg(null, false, null, null, 1, 25)->'rows') r where r ? 'value_on_hand' and r ? 'avg_cost'), 5, '3223 Finance: all five rows carry a value and an average cost');
select is(op_pg(null, false, null, null, 1, 25), current_setting('op.open_page')::jsonb, '3223 Finance: the page equals the Admin''s page while prices were open');
select op_as('28790000-0000-0000-0000-0000000000a6');
select is(get_hide_prices_enabled(), true, '3223 Project Manager: prices are hidden in this organisation');
select is(op_pg(null, false, null, null, 1, 25)->>'total_value', '117', '3223 Project Manager: the value total still shows');
select is((select count(*)::int from jsonb_array_elements(op_pg(null, false, null, null, 1, 25)->'rows') r where r ? 'value_on_hand' and r ? 'avg_cost'), 5, '3223 Project Manager: all five rows carry a value and an average cost');
select is(op_pg(null, false, null, null, 1, 25), current_setting('op.open_page')::jsonb, '3223 Project Manager: the page equals the Admin''s page while prices were open');
select op_as('28790000-0000-0000-0000-0000000000a2');
select is(op_pg(null, false, null, null, 1, 25)->'total_value', 'null'::jsonb, '3223 the Engineer gets no value total with prices hidden');
select is((select count(*)::int from jsonb_array_elements(op_pg(null, false, null, null, 1, 25)->'rows') r where r ? 'value_on_hand' or r ? 'avg_cost'), 0, '3223 nor a cost on any row');
select is(op_pg(null, false, null, null, 1, 25)->>'total', '5', '3223 yet the same five balances');

-- AC-STK-031 tenancy (mut:page_org)
select op_as('28790000-0000-0000-0000-0000000000b1');
select is(op_codes(op_pg(null, false, null, null, 1, 25)), 'XPIPE@XCEN', 'AC-STK-031 the other organisation reads only its own balance');
select is(op_pg(null, false, null, null, 1, 25)->>'all_total', '1', 'AC-STK-031 and counts only its own');
select is(op_pg('28790000-0000-0000-0000-000000002002', false, null, null, 1, 25)->>'total', '0', 'AC-STK-031 asking for our location by id returns nothing');
select is(op_pg(null, false, 'pipe', null, 1, 25)->>'total', '1', 'AC-STK-031 a search never reaches our items (only its own "Other pipe")');
select is(op_pg(null, false, null, null, 1, 25)->'tags', '[]'::jsonb, 'AC-STK-031 nor our tag words');
select is(op_pg(null, false, null, null, 1, 25)->'shared_names', '[]'::jsonb, 'AC-STK-031 nor our location names');

-- who may call it
reset role;
set local role anon;
select throws_ok($$ select get_stock_on_hand_page() $$, '42501', null, 'the anonymous role cannot call it');
reset role;
update profiles set status = 'disabled' where id = '28790000-0000-0000-0000-0000000000a3';
select op_as('28790000-0000-0000-0000-0000000000a3');
select throws_like($$ select get_stock_on_hand_page() $$, '%not an active member%', 'an offboarded account is refused');
select * from finish();
rollback;
