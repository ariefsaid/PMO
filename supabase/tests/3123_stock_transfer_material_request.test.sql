-- 3123_stock_transfer_material_request.test.sql. Migration under test: 3123_stock_transfer_material_request.sql.
-- #3866: a transfer names the approved material request it answers. The request belongs to the sender's organisation and to the work
-- order that the transfer names. It is stored, it never changes after sending, and the stock moves exactly as without it.
-- MUTATION NOTES (break the marked line in the migration; the named assertion must go red; restore):
--   mut:request_org ......... 'a request of another organisation is refused'
--   mut:request_status ...... 'a request that is not approved is refused'
--   mut:request_work_order .. 'a request of another work order is refused'
--   mut:request_fixed ....... 'the request cannot be changed after sending'
begin;
create extension if not exists pgtap;
select plan(18);

insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  ('31230000-0000-0000-0000-00000000000a', 'TR Org', 'IDR', 'UTC', true), ('31230000-0000-0000-0000-00000000000b', 'TR Other', 'IDR', 'UTC', true);
insert into auth.users (id, email) values
  ('31230000-0000-0000-0000-0000000000a1', 'tr-admin@example.com'), ('31230000-0000-0000-0000-0000000000a4', 'tr-keeper@example.com'), ('31230000-0000-0000-0000-0000000000b1', 'tr-other@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('31230000-0000-0000-0000-0000000000a1', '31230000-0000-0000-0000-00000000000a', 'TR Admin',  'tr-admin@example.com',  'Admin',    'active', null),
  ('31230000-0000-0000-0000-0000000000a4', '31230000-0000-0000-0000-00000000000a', 'TR Keeper', 'tr-keeper@example.com', 'Engineer', 'active', 'storekeeper'),
  ('31230000-0000-0000-0000-0000000000b1', '31230000-0000-0000-0000-00000000000b', 'TR Other',  'tr-other@example.com',  'Admin',    'active', null);
insert into projects (id, org_id, name, status) values
  ('31230000-0000-0000-0000-0000000000e1', '31230000-0000-0000-0000-00000000000a', 'TR Job', 'Ongoing Project'), ('31230000-0000-0000-0000-0000000000e2', '31230000-0000-0000-0000-00000000000b', 'TR Other job', 'Ongoing Project');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('31230000-0000-0000-0000-000000000401', '31230000-0000-0000-0000-00000000000a', '31230000-0000-0000-0000-0000000000e1', 'WO one',   'Issued', 0, 'exclusive', 0),
  ('31230000-0000-0000-0000-000000000402', '31230000-0000-0000-0000-00000000000a', '31230000-0000-0000-0000-0000000000e1', 'WO two',   'Issued', 0, 'exclusive', 0);
-- The other organisation's request names the first work order on purpose, so only the organisation line of the check can refuse it.
insert into material_requests (id, org_id, number, work_order_id, project_id, needed_by, status, created_by) values
  ('31230000-0000-0000-0000-000000000501', '31230000-0000-0000-0000-00000000000a', 'MRQ-TR-1', '31230000-0000-0000-0000-000000000401', '31230000-0000-0000-0000-0000000000e1', current_date, 'approved', '31230000-0000-0000-0000-0000000000a1'),
  ('31230000-0000-0000-0000-000000000502', '31230000-0000-0000-0000-00000000000a', 'MRQ-TR-2', '31230000-0000-0000-0000-000000000402', '31230000-0000-0000-0000-0000000000e1', current_date, 'approved', '31230000-0000-0000-0000-0000000000a1'),
  ('31230000-0000-0000-0000-000000000503', '31230000-0000-0000-0000-00000000000a', 'MRQ-TR-3', '31230000-0000-0000-0000-000000000401', '31230000-0000-0000-0000-0000000000e1', current_date, 'pending',  '31230000-0000-0000-0000-0000000000a1'),
  ('31230000-0000-0000-0000-000000000504', '31230000-0000-0000-0000-00000000000b', 'MRQ-TR-4', '31230000-0000-0000-0000-000000000401', '31230000-0000-0000-0000-0000000000e2', current_date, 'approved', '31230000-0000-0000-0000-0000000000b1');
insert into stock_units (id, org_id, code, name, whole_only) values ('31230000-0000-0000-0000-0000000000d1', '31230000-0000-0000-0000-00000000000a', 'pc', 'Piece', false);
insert into stock_items (id, org_id, code, name, unit_id) values
  ('31230000-0000-0000-0000-000000001001', '31230000-0000-0000-0000-00000000000a', 'TR-PIPE', 'Pipe', '31230000-0000-0000-0000-0000000000d1'),
  ('31230000-0000-0000-0000-000000001002', '31230000-0000-0000-0000-00000000000a', 'TR-BOLT', 'Bolt', '31230000-0000-0000-0000-0000000000d1');
insert into stock_warehouses (id, org_id, code, name, kind, project_id) values
  ('31230000-0000-0000-0000-000000002001', '31230000-0000-0000-0000-00000000000a', 'TR-CEN', 'Central', 'central', null),
  ('31230000-0000-0000-0000-000000002002', '31230000-0000-0000-0000-00000000000a', 'TR-S1', 'Site one', 'site', '31230000-0000-0000-0000-0000000000e1'),
  ('31230000-0000-0000-0000-000000002003', '31230000-0000-0000-0000-00000000000a', 'TR-CE2', 'Central two', 'central', null);
insert into stock_warehouse_keepers (org_id, warehouse_id, user_id) values
  ('31230000-0000-0000-0000-00000000000a', '31230000-0000-0000-0000-000000002001', '31230000-0000-0000-0000-0000000000a4'),
  ('31230000-0000-0000-0000-00000000000a', '31230000-0000-0000-0000-000000002002', '31230000-0000-0000-0000-0000000000a1');
update organizations set stock_transfer_mode = 'two_step' where id = '31230000-0000-0000-0000-00000000000a';

create function pg_temp.val(p_uid uuid, p_sql text) returns text language plpgsql as $$
declare v text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  execute p_sql into v;
  reset role;
  return coalesce(v, '<null>');
exception when others then
  reset role;
  return split_part(sqlerrm, ':', 1);
end $$;
-- The keeper of the central store sends 2 of an item; the header keys are optional.
create function pg_temp.send(p_wo text, p_request text, p_item text default '31230000-0000-0000-0000-000000001001', p_to text default '31230000-0000-0000-0000-000000002002')
  returns text language sql as $$
  select pg_temp.val('31230000-0000-0000-0000-0000000000a4', format($q$ select public.send_stock_transfer(jsonb_strip_nulls(jsonb_build_object(
    'warehouse_id', '31230000-0000-0000-0000-000000002001', 'to_warehouse_id', %L::text, 'work_order_id', %L::text, 'material_request_id', %L::text)),
    jsonb_build_array(jsonb_build_object('item_id', %L::text, 'quantity', 2)))::text $q$, p_to, p_wo, p_request, p_item)) $$;
create function pg_temp.receive(p_transfer text) returns text language sql as $$
  select pg_temp.val('31230000-0000-0000-0000-0000000000a1', format($q$ select public.receive_stock_transfer(%L::uuid,
    (select jsonb_agg(jsonb_build_object('line_id', l.id, 'counted', l.qty_sent, 'accepted', l.qty_sent)) from public.stock_transfer_lines l where l.transfer_id = %L::uuid))::text $q$, p_transfer, p_transfer)) $$;
-- The ledger rows of one transfer, by location kind and by the work order their document names.
create function pg_temp.legs(p_transfer text) returns text language sql as $$
  select string_agg(concat_ws(' ', w.kind, trim_scale(l.qty_delta), trim_scale(l.value_delta), (d.work_order_id is not null)::text), ', ' order by w.kind, l.qty_delta)
    from public.stock_ledger l join public.stock_documents d on d.id = l.document_id join public.stock_warehouses w on w.id = l.warehouse_id
   where d.two_step_id::text = p_transfer $$;

select matches(pg_temp.val('31230000-0000-0000-0000-0000000000a1', $$ select public.create_stock_document(
  jsonb_build_object('kind', 'receive', 'warehouse_id', '31230000-0000-0000-0000-000000002001'),
  jsonb_build_array(jsonb_build_object('item_id', '31230000-0000-0000-0000-000000001001', 'quantity', 100, 'unit_cost', 4),
                    jsonb_build_object('item_id', '31230000-0000-0000-0000-000000001002', 'quantity', 100, 'unit_cost', 4)), true)::text $$), '^[0-9a-f-]{36}$', 'fixture: the store holds stock');

select set_config('tr.t1', pg_temp.send('31230000-0000-0000-0000-000000000401', '31230000-0000-0000-0000-000000000501'), true);
select matches(current_setting('tr.t1'), '^[0-9a-f-]{36}$', 'the keeper sends a transfer that names a work order and its approved request');
select is((select work_order_id::text || ' ' || material_request_id::text from stock_transfers where id::text = current_setting('tr.t1')),
  '31230000-0000-0000-0000-000000000401 31230000-0000-0000-0000-000000000501', 'the transfer keeps both');
select set_config('tr.t2', pg_temp.send('31230000-0000-0000-0000-000000000401', null, '31230000-0000-0000-0000-000000001002'), true);
select matches(current_setting('tr.t2'), '^[0-9a-f-]{36}$', 'the request is optional');
select set_config('tr.t3', pg_temp.send(null, null), true);
select is((select coalesce(work_order_id::text, 'none') || ' ' || coalesce(material_request_id::text, 'none') from stock_transfers where id::text = current_setting('tr.t3')),
  'none none', 'a transfer without both is sent as before');

select is(pg_temp.send('31230000-0000-0000-0000-000000000401', '31230000-0000-0000-0000-000000000502'), 'STK_MATERIAL_REQUEST', 'a request of another work order is refused');
select is(pg_temp.send(null, '31230000-0000-0000-0000-000000000501'), 'STK_MATERIAL_REQUEST', 'a request without its work order is refused');
select is(pg_temp.send('31230000-0000-0000-0000-000000000401', '31230000-0000-0000-0000-000000000503'), 'STK_MATERIAL_REQUEST', 'a request that is not approved is refused');
select is(pg_temp.val('31230000-0000-0000-0000-0000000000a4', $$ select count(*)::text from material_requests where id = '31230000-0000-0000-0000-000000000504' $$), '0', 'fixture: the keeper cannot read the other organisation''s request');
select is(pg_temp.send('31230000-0000-0000-0000-000000000401', '31230000-0000-0000-0000-000000000504'), 'STK_MATERIAL_REQUEST', 'a request of another organisation is refused');
select is((select count(*)::int from stock_transfers where org_id = '31230000-0000-0000-0000-00000000000a'), 3, 'a refused request sends nothing');

select throws_like(format($$ update stock_transfers set material_request_id = '31230000-0000-0000-0000-000000000502' where id = %L $$, current_setting('tr.t1')),
  'STK_IMMUTABLE%', 'the request cannot be changed after sending');
select throws_like(format($$ update stock_transfers set material_request_id = null where id = %L $$, current_setting('tr.t1')),
  'STK_IMMUTABLE%', 'the request cannot be cleared after sending');

-- The same quantity of two items with the same cost, one transfer with the request and one without.
select is(pg_temp.receive(current_setting('tr.t1')) || pg_temp.receive(current_setting('tr.t2')), '', 'both transfers are received');
select is(pg_temp.legs(current_setting('tr.t1')), 'central -2 -8 false, site 2 8 true, transit -2 -8 true, transit 2 8 false', 'the transfer with the request posts its two legs as before');
select is(pg_temp.legs(current_setting('tr.t1')), pg_temp.legs(current_setting('tr.t2')), 'the stock moves the same with and without the request');
select is((select status from material_requests where id = '31230000-0000-0000-0000-000000000501'), 'approved', 'naming a request does not change the request');

-- Unchanged by 3123: the work order needs a destination with a project, because the receipt posts it on that destination.
select is(pg_temp.send('31230000-0000-0000-0000-000000000401', null, '31230000-0000-0000-0000-000000001001', '31230000-0000-0000-0000-000000002003'), 'COST_WO_NO_PROJECT', 'a work order on a transfer to a store without a project is still refused');

select * from finish();
rollback;
