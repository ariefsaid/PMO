-- 2873_stock_reserved_figures_only.test.sql — speed (#3014): get_stock_free_reserved(p_warehouse_id, p_item_id, p_reserved_only). Migration under test: 2873.
-- AC-RSV-017 the stock screen reads only the pairs that hold a reservation and takes every other pair's figures from on hand: the reserved-only reply is exactly the
-- default reply's rows that have holders (so the screen shows what it showed) · AC-RSV-015 tenancy in both modes · AC-RSV-007 off reads nothing in both modes ·
-- who may call it is unchanged (no anon, an offboarded account refused).
-- Mutation check (1317/2873 marker mut:rsv_org: remove ALL org filters of the read, the res, unreserved-pair, balance and final-join ones; the two-organisation cases go red) ·
-- mut:rsv_only (the `not p_reserved_only` line: the reserved-only cases go red).
begin;
create extension if not exists pgtap;
select * from no_plan();

insert into organizations (id, name, default_currency, default_timezone) values ('28730000-0000-0000-0000-00000000000a', 'RF Org', 'IDR', 'UTC'), ('28730000-0000-0000-0000-00000000000b', 'RF Other Org', 'IDR', 'UTC');
update organizations set stock_reservations = true where id in ('28730000-0000-0000-0000-00000000000a', '28730000-0000-0000-0000-00000000000b');
insert into auth.users (id, email) values ('28730000-0000-0000-0000-0000000000a1', 'rf-admin@example.com'), ('28730000-0000-0000-0000-0000000000a2', 'rf-keeper@example.com'),
  ('28730000-0000-0000-0000-0000000000a3', 'rf-gone@example.com'), ('28730000-0000-0000-0000-0000000000b1', 'rf-xadmin@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('28730000-0000-0000-0000-0000000000a1', '28730000-0000-0000-0000-00000000000a', 'RF Admin', 'rf-admin@example.com', 'Admin', 'active'),
  ('28730000-0000-0000-0000-0000000000a2', '28730000-0000-0000-0000-00000000000a', 'RF Keeper', 'rf-keeper@example.com', 'Engineer', 'active'),
  ('28730000-0000-0000-0000-0000000000a3', '28730000-0000-0000-0000-00000000000a', 'RF Gone', 'rf-gone@example.com', 'Engineer', 'active'),
  ('28730000-0000-0000-0000-0000000000b1', '28730000-0000-0000-0000-00000000000b', 'RF Other Admin', 'rf-xadmin@example.com', 'Admin', 'active');
create function public.rf_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
insert into projects (id, org_id, name, status, project_manager_id) values
  ('28730000-0000-0000-0000-0000000000c1', '28730000-0000-0000-0000-00000000000a', 'RF Job', 'Ongoing Project', '28730000-0000-0000-0000-0000000000a1'),
  ('28730000-0000-0000-0000-0000000000c2', '28730000-0000-0000-0000-00000000000b', 'RF Other Job', 'Ongoing Project', '28730000-0000-0000-0000-0000000000b1');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('28730000-0000-0000-0000-000000000401', '28730000-0000-0000-0000-00000000000a', '28730000-0000-0000-0000-0000000000c1', 'RF WO A', 'Issued', 10000, 'exclusive', 0),
  ('28730000-0000-0000-0000-000000000402', '28730000-0000-0000-0000-00000000000a', '28730000-0000-0000-0000-0000000000c1', 'RF WO B', 'Issued', 10000, 'exclusive', 0),
  ('28730000-0000-0000-0000-000000000411', '28730000-0000-0000-0000-00000000000b', '28730000-0000-0000-0000-0000000000c2', 'RF WO other org', 'Issued', 10000, 'exclusive', 0);
insert into stock_units (id, org_id, code, name, whole_only) values
  ('28730000-0000-0000-0000-0000000000d1', '28730000-0000-0000-0000-00000000000a', 'pc', 'Piece', false), ('28730000-0000-0000-0000-0000000000d3', '28730000-0000-0000-0000-00000000000b', 'pc', 'Piece', false);
insert into stock_items (id, org_id, code, name, unit_id) values
  ('28730000-0000-0000-0000-000000001001', '28730000-0000-0000-0000-00000000000a', 'PIPE', 'Pipe', '28730000-0000-0000-0000-0000000000d1'),
  ('28730000-0000-0000-0000-000000001002', '28730000-0000-0000-0000-00000000000a', 'BAG', 'Bag', '28730000-0000-0000-0000-0000000000d1'),
  ('28730000-0000-0000-0000-000000001003', '28730000-0000-0000-0000-00000000000a', 'SAND', 'Sand', '28730000-0000-0000-0000-0000000000d1'),
  ('28730000-0000-0000-0000-000000001011', '28730000-0000-0000-0000-00000000000b', 'XPIPE', 'Other pipe', '28730000-0000-0000-0000-0000000000d3');
insert into stock_warehouses (id, org_id, code, name, kind, project_id) values
  ('28730000-0000-0000-0000-000000002001', '28730000-0000-0000-0000-00000000000a', 'CEN', 'Central', 'central', null),
  ('28730000-0000-0000-0000-000000002002', '28730000-0000-0000-0000-00000000000a', 'SITE1', 'Site one', 'site', '28730000-0000-0000-0000-0000000000c1'),
  ('28730000-0000-0000-0000-000000002011', '28730000-0000-0000-0000-00000000000b', 'XCEN', 'Other central', 'central', null);
create function public.rf_n(p_sql text) returns bigint language plpgsql security definer as $$ declare n bigint; begin execute p_sql into n; return n; end $$;
-- the reads, as whoever is signed in
create function public.rf_all() returns jsonb language sql as $$ select public.get_stock_free_reserved(null, null) $$;
create function public.rf_held() returns jsonb language sql as $$ select public.get_stock_free_reserved(null, null, true) $$;
create function public.rf_pick(p_item text, p_only boolean) returns jsonb language sql as $$
  select r from jsonb_array_elements(public.get_stock_free_reserved(null, null, p_only)) r where r->>'item_id' = p_item $$;

select rf_as('28730000-0000-0000-0000-0000000000a1');
select create_stock_document(jsonb_build_object('kind','receive','warehouse_id','28730000-0000-0000-0000-000000002002'), jsonb_build_array(
  jsonb_build_object('item_id','28730000-0000-0000-0000-000000001001','quantity',10,'unit_cost',5), jsonb_build_object('item_id','28730000-0000-0000-0000-000000001003','quantity',7.5,'unit_cost',2)), true);
select create_stock_document(jsonb_build_object('kind','receive','warehouse_id','28730000-0000-0000-0000-000000002001'), jsonb_build_array(jsonb_build_object('item_id','28730000-0000-0000-0000-000000001002','quantity',3,'unit_cost',4)), true);
select reserve_stock('28730000-0000-0000-0000-000000000401', '28730000-0000-0000-0000-000000001001', '28730000-0000-0000-0000-000000002002', 4);
select reserve_stock('28730000-0000-0000-0000-000000000402', '28730000-0000-0000-0000-000000001001', '28730000-0000-0000-0000-000000002002', 2);
select reserve_stock('28730000-0000-0000-0000-000000000401', '28730000-0000-0000-0000-000000001002', '28730000-0000-0000-0000-000000002001', 3);
select rf_as('28730000-0000-0000-0000-0000000000b1');
select create_stock_document(jsonb_build_object('kind','receive','warehouse_id','28730000-0000-0000-0000-000000002011'), jsonb_build_array(jsonb_build_object('item_id','28730000-0000-0000-0000-000000001011','quantity',5,'unit_cost',3)), true);
select reserve_stock('28730000-0000-0000-0000-000000000411', '28730000-0000-0000-0000-000000001011', '28730000-0000-0000-0000-000000002011', 2);

-- AC-RSV-017 reserved-only is the default reply's rows that have holders, and nothing else
select rf_as('28730000-0000-0000-0000-0000000000a2');
select is(jsonb_array_length(rf_all()), 3, 'AC-RSV-017 the default read still lists every stocked pair (pipe and bag reserved, sand not)');
select is(jsonb_array_length(rf_held()), 2, 'AC-RSV-017 reserved-only lists only the two pairs that hold a reservation');
select is(rf_held(), (select coalesce(jsonb_agg(r), '[]'::jsonb) from jsonb_array_elements(rf_all()) r where jsonb_array_length(r->'reservations') > 0),
          'AC-RSV-017 and they are exactly the default rows that have holders, in the same order');
select is((rf_pick('28730000-0000-0000-0000-000000001001', true)->>'reserved_qty') || '/' || (rf_pick('28730000-0000-0000-0000-000000001001', true)->>'free_qty') || '/' || (rf_pick('28730000-0000-0000-0000-000000001001', true)->>'qty_on_hand'),
          '6/4/10', 'AC-RSV-017 a reserved pair reads 6 reserved, 4 free of 10');
select is(jsonb_array_length(rf_pick('28730000-0000-0000-0000-000000001001', true)->'reservations'), 2, 'AC-RSV-017 with both holding work orders');
select is(rf_pick('28730000-0000-0000-0000-000000001003', true), null::jsonb, 'AC-RSV-017 reserved-only has no row for the pair nobody reserved');
select is((rf_pick('28730000-0000-0000-0000-000000001003', false)->>'qty_on_hand') || '/' || (rf_pick('28730000-0000-0000-0000-000000001003', false)->>'reserved_qty') || '/' || (rf_pick('28730000-0000-0000-0000-000000001003', false)->>'free_qty') || '/' || (rf_pick('28730000-0000-0000-0000-000000001003', false)->>'short_by') || '/' || jsonb_array_length(rf_pick('28730000-0000-0000-0000-000000001003', false)->'reservations'),
          '7.5/0/7.5/0/0', 'AC-RSV-017 the default read reads the unreserved pair all free: the figure the screen now works out itself');
select is(jsonb_array_length(get_stock_free_reserved('28730000-0000-0000-0000-000000002002', null, true)), 1, 'AC-RSV-017 reserved-only still filters by location');
select is(jsonb_array_length(get_stock_free_reserved(null, '28730000-0000-0000-0000-000000001002', true)), 1, 'AC-RSV-017 and by item');
select is(rf_pick('28730000-0000-0000-0000-000000001001', true) ? 'item_code', false, 'AC-RSV-017 the columns no screen read (names, codes, unit) are no longer sent');
-- a quantity on hand below what is reserved reads short, never negative
reset role;
update stock_balances set qty_on_hand = 1 where item_id = '28730000-0000-0000-0000-000000001002' and warehouse_id = '28730000-0000-0000-0000-000000002001';
select rf_as('28730000-0000-0000-0000-0000000000a2');
select is((rf_pick('28730000-0000-0000-0000-000000001002', true)->>'reserved_qty') || '/' || (rf_pick('28730000-0000-0000-0000-000000001002', true)->>'free_qty') || '/' || (rf_pick('28730000-0000-0000-0000-000000001002', true)->>'short_by'),
          '3/0/2', 'AC-RSV-003 on hand 1 against 3 reserved reads free 0, short by 2 (reserved-only)');

-- AC-RSV-015 tenancy, both modes (mut:rsv_org)
select rf_as('28730000-0000-0000-0000-0000000000b1');
select is(jsonb_array_length(rf_held()), 1, 'AC-RSV-015 the other organisation''s reserved-only read returns exactly its own one row');
select is(rf_held()->0->>'item_id', '28730000-0000-0000-0000-000000001011', 'AC-RSV-015 and that row is its own item');
select is(jsonb_array_length(rf_all()), 1, 'AC-RSV-015 its default read is its own one row too');
select is(jsonb_array_length(get_stock_free_reserved(null, '28730000-0000-0000-0000-000000001001', true)), 0, 'AC-RSV-015 asking for our item by id returns nothing (reserved-only)');
select is(jsonb_array_length(get_stock_free_reserved('28730000-0000-0000-0000-000000002002', null, false)), 0, 'AC-RSV-015 nor our location by id (default)');
select is((select count(*) from jsonb_array_elements(rf_held()) r, jsonb_array_elements(r->'reservations') x where x->>'work_order_id' in ('28730000-0000-0000-0000-000000000401', '28730000-0000-0000-0000-000000000402')), 0::bigint, 'AC-RSV-015 no work order of ours is named');
select rf_as('28730000-0000-0000-0000-0000000000a2');
select is((select count(*) from jsonb_array_elements(rf_held()) r where r->>'item_id' = '28730000-0000-0000-0000-000000001011'), 0::bigint, 'AC-RSV-015 our reserved-only read shows none of theirs');

-- who may call it
reset role;
set local role anon;
select throws_ok($$ select get_stock_free_reserved(null, null, true) $$, '42501', null, 'the anonymous role cannot call it');
reset role;
update profiles set status = 'disabled' where id = '28730000-0000-0000-0000-0000000000a3';
select rf_as('28730000-0000-0000-0000-0000000000a3');
select throws_like($$ select get_stock_free_reserved(null, null, true) $$, '%not an active member%', 'an offboarded account is refused, both modes carry the guard');

-- AC-RSV-007 off reads nothing in both modes
select rf_as('28730000-0000-0000-0000-0000000000a1');
select is(set_stock_reservations(false), false, 'AC-RSV-007 an Admin turns it off');
select is(rf_all(), '[]'::jsonb, 'AC-RSV-007 the default read is empty while off');
select is(rf_held(), '[]'::jsonb, 'AC-RSV-007 and so is reserved-only');
select * from finish();
rollback;
