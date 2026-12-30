-- 3179_stock_on_hand_views.test.sql (#2995): get_stock_on_hand_page also takes the location type, the below-reorder view and a sort, and returns the site
-- count and the total of each view. Migration under test: 3179. The older arguments are proven in 2879_stock_on_hand_page.test.sql.
-- The organisation holds 6,000 balances, past the 5,000-row stop of get_stock_on_hand, so no case can pass on a full read.
-- Mutation check: mut:page_kind (drop the type filter) · mut:page_below (drop the below-level view) · mut:page_never (drop the never-stocked pairs) ·
-- mut:page_sort_cost (sort by value for everybody): the matching cases go red.
begin;
create extension if not exists pgtap;
select * from no_plan();

insert into organizations (id, name, default_currency, default_timezone) values ('31790000-0000-0000-0000-00000000000a', 'SV Org', 'IDR', 'UTC'), ('31790000-0000-0000-0000-00000000000b', 'SV Other Org', 'IDR', 'UTC');
insert into auth.users (id, email) values ('31790000-0000-0000-0000-0000000000a1', 'sv-admin@example.com'), ('31790000-0000-0000-0000-0000000000a2', 'sv-engineer@example.com'), ('31790000-0000-0000-0000-0000000000b1', 'sv-other@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('31790000-0000-0000-0000-0000000000a1', '31790000-0000-0000-0000-00000000000a', 'SV Admin', 'sv-admin@example.com', 'Admin', 'active'),
  ('31790000-0000-0000-0000-0000000000a2', '31790000-0000-0000-0000-00000000000a', 'SV Engineer', 'sv-engineer@example.com', 'Engineer', 'active'),
  ('31790000-0000-0000-0000-0000000000b1', '31790000-0000-0000-0000-00000000000b', 'SV Other', 'sv-other@example.com', 'Admin', 'active');
insert into stock_units (id, org_id, code, name, whole_only) values ('31790000-0000-0000-0000-0000000000d1', '31790000-0000-0000-0000-00000000000a', 'pc', 'Piece', false);
insert into stock_tags (id, org_id, name) values ('31790000-0000-0000-0000-0000000000e1', '31790000-0000-0000-0000-00000000000a', 'Client supplied'), ('31790000-0000-0000-0000-0000000000e2', '31790000-0000-0000-0000-00000000000a', 'Rare');
create function pg_temp.item(n int) returns uuid language sql immutable as $$ select ('31790000-0000-0000-0001-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.wh(n int) returns uuid language sql immutable as $$ select ('31790000-0000-0000-0002-' || lpad(n::text, 12, '0'))::uuid $$;
-- Items 1 to 3000 are held in two locations each. Item 2990 alone is Rare: by code it stands on a late page. Item 3001 was never stocked.
insert into stock_items (id, org_id, code, name, unit_id, tag_id)
  select pg_temp.item(n), '31790000-0000-0000-0000-00000000000a', 'ITEM-' || n, 'Item ' || n, '31790000-0000-0000-0000-0000000000d1',
         case when n = 2990 then '31790000-0000-0000-0000-0000000000e2'::uuid when n % 10 = 1 then '31790000-0000-0000-0000-0000000000e1'::uuid end
    from generate_series(1, 3002) n;
insert into stock_warehouses (id, org_id, code, name, kind) values
  (pg_temp.wh(1), '31790000-0000-0000-0000-00000000000a', 'CEN', 'Central', 'central'), (pg_temp.wh(2), '31790000-0000-0000-0000-00000000000a', 'YARD', 'Harbour yard', 'yard'),
  (pg_temp.wh(3), '31790000-0000-0000-0000-00000000000a', 'VEN', 'Coating shop', 'vendor'), (pg_temp.wh(4), '31790000-0000-0000-0000-00000000000a', 'OLD', 'Closed store', 'central');
-- Quantity n at 5 each; the vendor holds items 1 to 100 instead of the yard, and item 5 has run out in the central store.
insert into stock_balances (org_id, item_id, warehouse_id, qty_on_hand, value_on_hand)
  select '31790000-0000-0000-0000-00000000000a'::uuid, pg_temp.item(n), pg_temp.wh(1), case when n = 5 then 0 else n end, case when n = 5 then 0 else n * 5 end from generate_series(1, 3000) n
  union all
  select '31790000-0000-0000-0000-00000000000a'::uuid, pg_temp.item(n), pg_temp.wh(case when n <= 100 then 3 else 2 end), n, n * 5 from generate_series(1, 3000) n;
-- Levels: item 3 and item 5 are at or below theirs, item 9 is above its level, item 3001 (tagged) was never stocked,
-- and a level in a closed store or on an archived item is on nobody's list.
insert into stock_reorder_levels (org_id, item_id, warehouse_id, reorder_level, reorder_quantity, set_by)
  select '31790000-0000-0000-0000-00000000000a', pg_temp.item(i), pg_temp.wh(w), l, q, '31790000-0000-0000-0000-0000000000a1'
    from (values (3, 1, 3, 40), (5, 1, 2, null), (9, 1, 8, 20), (3001, 2, 10, null), (3, 4, 10, null), (3002, 1, 10, null)) v(i, w, l, q);
update stock_warehouses set archived_at = now() where id = pg_temp.wh(4);
update stock_items set archived_at = now() where id = pg_temp.item(3002);
analyze stock_items; analyze stock_balances;

create function pg_temp.as_user(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"sub":"31790000-0000-0000-0000-0000000000' || p_user || '","role":"authenticated"}', true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.pairs(p jsonb) returns text language sql as $$ select coalesce(string_agg(r->>'item_code' || '@' || (r->>'warehouse_code'), ',' order by n), '') from jsonb_array_elements(p->'rows') with ordinality t(r, n) $$;

select pg_temp.as_user('a1');

-- The full read stops at this size; the page read answers.
select throws_like($$ select get_stock_on_hand(null, null, false) $$, 'STK_TOO_MANY%', 'the full read refuses this organisation');
select is(get_stock_on_hand_page(p_page_size => 50)->>'total', '5999', 'the page read counts all of its stocked balances');

-- The first page of 50 in the default order: item code by number, then location code.
select is(pg_temp.pairs(get_stock_on_hand_page(p_page_size => 50)),
  (select string_agg('ITEM-' || n || '@' || w, ',' order by n, w) from generate_series(1, 26) n cross join (values ('CEN'), ('VEN')) v(w) where (n, w) not in ((5, 'CEN'), (26, 'VEN'))),
  'the first page of 50 holds the same rows in the same order as before');
select is(pg_temp.pairs(get_stock_on_hand_page(null, false, null, null, 1, 50)), pg_temp.pairs(get_stock_on_hand_page(p_page_size => 50, p_sort => 'item', p_kind => null, p_below => false)), 'an older app that sends six arguments gets the same page');
select is(pg_temp.pairs(get_stock_on_hand_page(p_page_size => 50, p_sort => 'no such column', p_sort_dir => 'sideways')), pg_temp.pairs(get_stock_on_hand_page(p_page_size => 50)), 'an unknown sort is the default order');

-- An item on a late page, by its tag.
select is(pg_temp.pairs(get_stock_on_hand_page(p_tag => 'Rare')), 'ITEM-2990@CEN,ITEM-2990@YARD', 'a tag finds the item that stands on a late page');
select is(get_stock_on_hand_page(p_page_size => 50)->'tags', '["Client supplied", "Rare"]'::jsonb, 'page 1 offers the tag that only a late page shows');
select is(get_stock_on_hand_page(p_page => 90, p_page_size => 50)->'tags', '["Client supplied", "Rare"]'::jsonb, 'and so does a later page');

-- Totals do not depend on the page.
select is(get_stock_on_hand_page(p_page => 90, p_page_size => 50) - 'rows' - 'page', get_stock_on_hand_page(p_page_size => 50) - 'rows' - 'page', 'every total on page 90 equals the total on page 1');
select is(get_stock_on_hand_page(p_page => 2, p_page_size => 1, p_below => true) - 'rows' - 'page', get_stock_on_hand_page(p_page_size => 50, p_below => true) - 'rows' - 'page', 'and in the below-level view');
select is(get_stock_on_hand_page()->>'total_value', '45014975', 'the value is the value of the full set');   -- 2 x 5 x (1 + ... + 3000) - 25

-- The location type (mut:page_kind) and the site count.
select is(get_stock_on_hand_page(p_kind => 'vendor')->>'total', '100', 'the type filter counts every balance of the type');
select is(pg_temp.pairs(get_stock_on_hand_page(p_kind => 'yard', p_page_size => 2)), 'ITEM-101@YARD,ITEM-102@YARD', 'and shows only that type');
select is(get_stock_on_hand_page(p_kind => 'yard')->>'all_total', '5999', 'all_total stays the count before the filters');
select is(get_stock_on_hand_page(p_kind => 'yard')->'tags', '["Client supplied", "Rare"]'::jsonb, 'the tag choices are not narrowed by the type');
select is(get_stock_on_hand_page(p_kind => 'submarine')->>'total', '0', 'an unknown type matches nothing');
select is((get_stock_on_hand_page()->>'central') || '/' || (get_stock_on_hand_page()->>'site'), '2999/2900', 'site counts site, yard and staging: neither the central nor the vendor balances');

-- Below the reorder level (mut:page_below, mut:page_never).
select is(pg_temp.pairs(get_stock_on_hand_page(p_below => true)), 'ITEM-3@CEN,ITEM-5@CEN,ITEM-3001@YARD', 'the below-level view: at the level, run out, and never stocked');
select is((select string_agg(r->>'item_code' || '@' || (r->>'warehouse_code') || '=' || (r->>'qty_on_hand') || '/' || (r->>'reorder_level') || '/' || coalesce(r->>'reorder_quantity', '-'), ',' order by r->>'item_code') from jsonb_array_elements(get_stock_on_hand_page(p_below => true)->'rows') r),
  (select string_agg(r->>'item_code' || '@' || (r->>'warehouse_code') || '=' || (r->>'qty_on_hand') || '/' || (r->>'reorder_level') || '/' || coalesce(r->>'reorder_quantity', '-'), ',' order by r->>'item_code') from jsonb_array_elements(get_stock_below_reorder()) r),
  'the same pairs, quantities and levels as the reorder worklist');
select is((get_stock_on_hand_page(p_below => true)->'rows'->2) - 'item_id' - 'warehouse_id',
  '{"item_code":"ITEM-3001","item_name":"Item 3001","unit_code":"pc","whole_only":false,"warehouse_code":"YARD","warehouse_name":"Harbour yard","warehouse_kind":"yard","qty_on_hand":"0","reorder_level":"10","reorder_quantity":null,"tag_name":"Client supplied"}'::jsonb,
  'a never-stocked pair shows 0 and its tag, and no value or average for it');
select is(get_stock_on_hand_page(p_below => true)->'tags', '["Client supplied"]'::jsonb, 'its tag is a choice');
select is(pg_temp.pairs(get_stock_on_hand_page(p_below => true, p_tag => 'Client supplied')), 'ITEM-3001@YARD', 'the tag finds it');
select is(pg_temp.pairs(get_stock_on_hand_page(p_below => true, p_search => 'item-5')), 'ITEM-5@CEN', 'search works in the below-level view');
select is(pg_temp.pairs(get_stock_on_hand_page(p_below => true, p_warehouse_id => pg_temp.wh(2))), 'ITEM-3001@YARD', 'and so does one location');
select is(pg_temp.pairs(get_stock_on_hand_page(p_below => true, p_include_zero => true)), 'ITEM-3@CEN,ITEM-5@CEN,ITEM-3001@YARD', 'zero balances do not widen it');
select is(get_stock_on_hand_page(p_search => 'item-3001')->>'total', '0', 'outside that view a never-stocked pair is not a balance');
select is(get_stock_on_hand_page()->'rows'->0 ? 'reorder_level', false, 'and rows carry no level');

-- The total of each view, whichever view is open.
select is(get_stock_on_hand_page()->'views', '{"all":5999,"zero":6000,"below":3}'::jsonb, 'the total of each view');
select is(get_stock_on_hand_page(p_below => true)->'views', '{"all":5999,"zero":6000,"below":3}'::jsonb, 'the same totals from the below-level view');
select is(get_stock_on_hand_page(p_include_zero => true)->'views', '{"all":5999,"zero":6000,"below":3}'::jsonb, 'and from the zero view');
select is(get_stock_on_hand_page(p_search => 'item-5', p_kind => 'central')->'views',
  jsonb_build_object('all', get_stock_on_hand_page(p_search => 'item-5', p_kind => 'central')->'total', 'zero', get_stock_on_hand_page(p_search => 'item-5', p_kind => 'central', p_include_zero => true)->'total',
                     'below', get_stock_on_hand_page(p_search => 'item-5', p_kind => 'central', p_below => true)->'total'), 'each view total is the total that view shows under the same filters');

-- Sort.
select is(pg_temp.pairs(get_stock_on_hand_page(p_sort => 'item', p_sort_dir => 'desc', p_page_size => 2)), 'ITEM-3000@CEN,ITEM-3000@YARD', 'item code, last first');
select is(pg_temp.pairs(get_stock_on_hand_page(p_sort => 'quantity', p_sort_dir => 'asc', p_page_size => 3)), 'ITEM-1@CEN,ITEM-1@VEN,ITEM-2@CEN', 'quantity, smallest first');
select is(pg_temp.pairs(get_stock_on_hand_page(p_sort => 'warehouse', p_page_size => 2)), 'ITEM-1@CEN,ITEM-2@CEN', 'location, by name');
select is(pg_temp.pairs(get_stock_on_hand_page(p_sort => 'warehouse', p_sort_dir => 'desc', p_page_size => 2)), 'ITEM-101@YARD,ITEM-102@YARD', 'location, last name first');
select is(pg_temp.pairs(get_stock_on_hand_page(p_sort => 'value', p_sort_dir => 'desc', p_page_size => 2)), 'ITEM-3000@CEN,ITEM-3000@YARD', 'a cost reader sorts by value');
select is(pg_temp.pairs(get_stock_on_hand_page(p_below => true, p_sort => 'value', p_sort_dir => 'desc')), 'ITEM-3@CEN,ITEM-5@CEN,ITEM-3001@YARD', 'a pair without a value comes last');

-- A role that sees no cost: no key says that a value exists, and the order does not tell it either (mut:page_sort_cost).
select pg_temp.as_user('a2');
select is((select count(*)::int from jsonb_array_elements((get_stock_on_hand_page()->'rows') || (get_stock_on_hand_page(p_below => true)->'rows')) r where r ? 'value_on_hand' or r ? 'avg_cost'), 0, 'an Engineer gets no cost key on any row');
select is(get_stock_on_hand_page(p_below => true)->'total_value', 'null'::jsonb, 'nor a value total');
select is(get_stock_on_hand_page(p_sort => 'value', p_sort_dir => 'desc', p_page_size => 50), get_stock_on_hand_page(p_page_size => 50), 'a sort by value answers an Engineer exactly as the default order');
select is(get_stock_on_hand_page(p_sort => 'average', p_sort_dir => 'desc', p_page_size => 50), get_stock_on_hand_page(p_page_size => 50), 'and so does a sort by average cost');
select is(get_stock_on_hand_page()->'views', '{"all":5999,"zero":6000,"below":3}'::jsonb, 'the Engineer reads the same counts');

-- Another organisation.
select pg_temp.as_user('b1');
select is(get_stock_on_hand_page(p_below => true)->>'total', '0', 'another organisation sees none of these levels');
select is(get_stock_on_hand_page()->'views', '{"all":0,"zero":0,"below":0}'::jsonb, 'nor their counts');
reset role;
select is((select count(*)::int from pg_proc where pronamespace = 'public'::regnamespace and proname = 'get_stock_on_hand_page'), 1, 'one function answers both the older and the newer call');
select is(has_function_privilege('anon', (select oid from pg_proc where proname = 'get_stock_on_hand_page'), 'execute'), false, 'the anonymous role cannot call it');
select * from finish();
rollback;
