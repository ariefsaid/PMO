-- 3099_stock_item_quantities.test.sql — speed (#3757): the materials page reads one quantity per material. Migration under test: 3099.
-- The sums equal the rows get_stock_on_hand returns, for every role that reads it · one organisation only · who may call it.
begin;
create extension if not exists pgtap;
select * from no_plan();

insert into organizations (id, name, default_currency, default_timezone) values ('30990000-0000-0000-0000-00000000000a', 'IQ Org', 'IDR', 'UTC'), ('30990000-0000-0000-0000-00000000000b', 'IQ Other Org', 'IDR', 'UTC');
insert into auth.users (id, email) values ('30990000-0000-0000-0000-0000000000a1', 'iq-admin@example.com'), ('30990000-0000-0000-0000-0000000000a2', 'iq-keeper@example.com'),
  ('30990000-0000-0000-0000-0000000000a3', 'iq-gone@example.com'), ('30990000-0000-0000-0000-0000000000b1', 'iq-xadmin@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('30990000-0000-0000-0000-0000000000a1', '30990000-0000-0000-0000-00000000000a', 'IQ Admin', 'iq-admin@example.com', 'Admin', 'active'),
  ('30990000-0000-0000-0000-0000000000a2', '30990000-0000-0000-0000-00000000000a', 'IQ Keeper', 'iq-keeper@example.com', 'Engineer', 'active'),
  ('30990000-0000-0000-0000-0000000000a3', '30990000-0000-0000-0000-00000000000a', 'IQ Gone', 'iq-gone@example.com', 'Engineer', 'active'),
  ('30990000-0000-0000-0000-0000000000b1', '30990000-0000-0000-0000-00000000000b', 'IQ Other Admin', 'iq-xadmin@example.com', 'Admin', 'active');
create function public.iq_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
insert into projects (id, org_id, name, status, project_manager_id) values
  ('30990000-0000-0000-0000-0000000000c1', '30990000-0000-0000-0000-00000000000a', 'IQ Job', 'Ongoing Project', '30990000-0000-0000-0000-0000000000a1');
insert into stock_units (id, org_id, code, name, whole_only) values
  ('30990000-0000-0000-0000-0000000000d1', '30990000-0000-0000-0000-00000000000a', 'pc', 'Piece', false), ('30990000-0000-0000-0000-0000000000d3', '30990000-0000-0000-0000-00000000000b', 'pc', 'Piece', false);
insert into stock_tags (id, org_id, name) values ('30990000-0000-0000-0000-0000000000e1', '30990000-0000-0000-0000-00000000000a', 'Client supplied');
insert into stock_items (id, org_id, code, name, unit_id, tag_id) values
  ('30990000-0000-0000-0000-000000001001', '30990000-0000-0000-0000-00000000000a', 'ITEM-2', 'Pipe', '30990000-0000-0000-0000-0000000000d1', null),
  ('30990000-0000-0000-0000-000000001002', '30990000-0000-0000-0000-00000000000a', 'ITEM-9', 'Bag', '30990000-0000-0000-0000-0000000000d1', null),
  ('30990000-0000-0000-0000-000000001003', '30990000-0000-0000-0000-00000000000a', 'ITEM-10', 'Sand', '30990000-0000-0000-0000-0000000000d1', '30990000-0000-0000-0000-0000000000e1'),
  ('30990000-0000-0000-0000-000000001004', '30990000-0000-0000-0000-00000000000a', 'ZERO-1', 'Empty bin', '30990000-0000-0000-0000-0000000000d1', null),
  ('30990000-0000-0000-0000-000000001011', '30990000-0000-0000-0000-00000000000b', 'XPIPE', 'Other pipe', '30990000-0000-0000-0000-0000000000d3', null);
insert into stock_warehouses (id, org_id, code, name, kind, project_id) values
  ('30990000-0000-0000-0000-000000002001', '30990000-0000-0000-0000-00000000000a', 'CEN', 'Central', 'central', null),
  ('30990000-0000-0000-0000-000000002002', '30990000-0000-0000-0000-00000000000a', 'YARD-A', 'Yard', 'site', '30990000-0000-0000-0000-0000000000c1'),
  ('30990000-0000-0000-0000-000000002003', '30990000-0000-0000-0000-00000000000a', 'YARD-B', 'Yard', 'site', '30990000-0000-0000-0000-0000000000c1'),
  ('30990000-0000-0000-0000-000000002011', '30990000-0000-0000-0000-00000000000b', 'XCEN', 'Other central', 'central', null);

select iq_as('30990000-0000-0000-0000-0000000000a1');
select create_stock_document(jsonb_build_object('kind','receive','warehouse_id','30990000-0000-0000-0000-000000002001'), jsonb_build_array(
  jsonb_build_object('item_id','30990000-0000-0000-0000-000000001001','quantity',10,'unit_cost',5), jsonb_build_object('item_id','30990000-0000-0000-0000-000000001002','quantity',3,'unit_cost',4),
  jsonb_build_object('item_id','30990000-0000-0000-0000-000000001003','quantity',7.5,'unit_cost',2), jsonb_build_object('item_id','30990000-0000-0000-0000-000000001004','quantity',1,'unit_cost',1)), true);
select create_stock_document(jsonb_build_object('kind','receive','warehouse_id','30990000-0000-0000-0000-000000002002'), jsonb_build_array(
  jsonb_build_object('item_id','30990000-0000-0000-0000-000000001001','quantity',6,'unit_cost',5)), true);
select create_stock_document(jsonb_build_object('kind','receive','warehouse_id','30990000-0000-0000-0000-000000002003'), jsonb_build_array(
  jsonb_build_object('item_id','30990000-0000-0000-0000-000000001001','quantity',2,'unit_cost',5)), true);
select iq_as('30990000-0000-0000-0000-0000000000b1');
select create_stock_document(jsonb_build_object('kind','receive','warehouse_id','30990000-0000-0000-0000-000000002011'), jsonb_build_array(jsonb_build_object('item_id','30990000-0000-0000-0000-000000001011','quantity',5,'unit_cost',3)), true);
reset role;
update stock_balances set qty_on_hand = 0, value_on_hand = 0 where item_id = '30990000-0000-0000-0000-000000001004';   -- the empty bin: a zero balance, hidden unless asked for


create function public.iq_sum() returns jsonb language sql as $$
  select coalesce(jsonb_object_agg(x.id, x.q), '{}'::jsonb) from (select r->>'item_id' as id, trim_scale(sum((r->>'qty_on_hand')::numeric))::text as q
    from jsonb_array_elements(public.get_stock_on_hand(null, null, true)) r group by 1) x $$;

select iq_as('30990000-0000-0000-0000-0000000000a1');
select is(get_stock_item_quantities(), jsonb_build_object('30990000-0000-0000-0000-000000001001', '18', '30990000-0000-0000-0000-000000001002', '3',
  '30990000-0000-0000-0000-000000001003', '7.5', '30990000-0000-0000-0000-000000001004', '0'), 'one total per material over all locations, an empty bin as 0');
select is(get_stock_item_quantities(), iq_sum(), 'Admin: the totals equal the balances added up');
select iq_as('30990000-0000-0000-0000-0000000000a2');
select is(get_stock_item_quantities(), iq_sum(), 'Engineer: the totals equal the balances added up');
select iq_as('30990000-0000-0000-0000-0000000000b1');
select is(get_stock_item_quantities(), jsonb_build_object('30990000-0000-0000-0000-000000001011', '5'), 'another organisation reads only its own materials');
reset role;
update profiles set status = 'disabled' where id = '30990000-0000-0000-0000-0000000000a3';
select iq_as('30990000-0000-0000-0000-0000000000a3');
select throws_like('select get_stock_item_quantities()', '%not an active member%', 'a person who is no longer active is refused');
reset role;
select ok(not has_function_privilege('anon', 'public.get_stock_item_quantities()', 'execute'), 'a signed-out caller may not run it');
select * from finish();
rollback;
