-- 2934_stock_count_external_ref.test.sql — #3140: a count carries the client's joint-count form number (stock_documents.external_ref).
-- Migration under test: 2934_stock_count_external_ref.sql.
begin;
create extension if not exists pgtap;
select * from no_plan();

insert into organizations (id, name, default_currency, default_timezone) values ('29340000-0000-0000-0000-00000000000a', 'XR Org', 'IDR', 'UTC');
insert into auth.users (id, email) values ('29340000-0000-0000-0000-0000000000a1', 'xr-admin@example.com');
insert into organizations (id, name, default_currency, default_timezone) values ('29340000-0000-0000-0000-00000000000b', 'XR Org B', 'IDR', 'UTC');
insert into auth.users (id, email) values ('29340000-0000-0000-0000-0000000000a2', 'xr-eng@example.com'), ('29340000-0000-0000-0000-0000000000b1', 'xr-foreign@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('29340000-0000-0000-0000-0000000000a1', '29340000-0000-0000-0000-00000000000a', 'XR Admin', 'xr-admin@example.com', 'Admin', 'active'),
  ('29340000-0000-0000-0000-0000000000a2', '29340000-0000-0000-0000-00000000000a', 'XR Engineer', 'xr-eng@example.com', 'Engineer', 'active'),
  ('29340000-0000-0000-0000-0000000000b1', '29340000-0000-0000-0000-00000000000b', 'XR Foreign', 'xr-foreign@example.com', 'Admin', 'active');
insert into stock_units (id, org_id, code, name, whole_only) values ('29340000-0000-0000-0000-0000000000d1', '29340000-0000-0000-0000-00000000000a', 'pc', 'Piece', false);
insert into stock_items (id, org_id, code, name, unit_id) values ('29340000-0000-0000-0000-000000001001', '29340000-0000-0000-0000-00000000000a', 'BOLT', 'Bolt', '29340000-0000-0000-0000-0000000000d1');
insert into stock_warehouses (id, org_id, code, name, kind) values ('29340000-0000-0000-0000-000000002001', '29340000-0000-0000-0000-00000000000a', 'CEN', 'Central', 'central');

create function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
select pg_temp.act_as('29340000-0000-0000-0000-0000000000a1');

create temp table doc(id uuid);
grant all on doc to authenticated;
insert into doc select create_stock_document(
  jsonb_build_object('kind','count','warehouse_id','29340000-0000-0000-0000-000000002001','external_ref','  JC-2026/117  '),
  jsonb_build_array(jsonb_build_object('item_id','29340000-0000-0000-0000-000000001001','counted_quantity',0)), false);

select is((select external_ref from stock_documents where id = (select id from doc)), 'JC-2026/117', 'AC-XR-001 a count saves the client form number, trimmed');

select save_stock_draft((select id from doc),
  jsonb_build_object('warehouse_id','29340000-0000-0000-0000-000000002001','external_ref','JC-2026/118'),
  jsonb_build_array(jsonb_build_object('item_id','29340000-0000-0000-0000-000000001001','counted_quantity',0)));
select is((select external_ref from stock_documents where id = (select id from doc)), 'JC-2026/118', 'AC-XR-002 saving the draft changes it');

select save_stock_draft((select id from doc),
  jsonb_build_object('warehouse_id','29340000-0000-0000-0000-000000002001'),
  jsonb_build_array(jsonb_build_object('item_id','29340000-0000-0000-0000-000000001001','counted_quantity',0)));
select is((select external_ref from stock_documents where id = (select id from doc)), 'JC-2026/118', 'AC-XR-003 a save that does not name the field keeps it');

select save_stock_draft((select id from doc),
  jsonb_build_object('warehouse_id','29340000-0000-0000-0000-000000002001','external_ref',''),
  jsonb_build_array(jsonb_build_object('item_id','29340000-0000-0000-0000-000000001001','counted_quantity',0)));
select is((select external_ref from stock_documents where id = (select id from doc)), null, 'AC-XR-004 an emptied field clears it');

select throws_ok($$
  select create_stock_document(
    jsonb_build_object('kind','count','warehouse_id','29340000-0000-0000-0000-000000002001','external_ref', repeat('x', 81)),
    jsonb_build_array(jsonb_build_object('item_id','29340000-0000-0000-0000-000000001001','counted_quantity',0)), false)
$$, '23514', null, 'AC-XR-005 a reference over 80 characters is refused');

-- another organisation and a member who keeps no store are refused (org scope and keeper rule carried through the restated bodies)
select pg_temp.act_as('29340000-0000-0000-0000-0000000000b1');
select throws_ok($$select save_stock_draft((select id from doc), jsonb_build_object('warehouse_id','29340000-0000-0000-0000-000000002001','external_ref','X'),
  jsonb_build_array(jsonb_build_object('item_id','29340000-0000-0000-0000-000000001001','counted_quantity',0)))$$, 'P0001', null,
  'AC-XR-006 another organisation cannot edit the draft');
select throws_ok($$select create_stock_document(jsonb_build_object('kind','count','warehouse_id','29340000-0000-0000-0000-000000002001','external_ref','X'),
  jsonb_build_array(jsonb_build_object('item_id','29340000-0000-0000-0000-000000001001','counted_quantity',0)), false)$$, null, null,
  'AC-XR-007 another organisation cannot count in this warehouse');
reset role;
select pg_temp.act_as('29340000-0000-0000-0000-0000000000a2');
select throws_ok($$select create_stock_document(jsonb_build_object('kind','count','warehouse_id','29340000-0000-0000-0000-000000002001','external_ref','X'),
  jsonb_build_array(jsonb_build_object('item_id','29340000-0000-0000-0000-000000001001','counted_quantity',0)), false)$$, null, null,
  'AC-XR-008 a member who is neither keeper nor Admin cannot count');
select throws_ok($$select save_stock_draft((select id from doc), jsonb_build_object('warehouse_id','29340000-0000-0000-0000-000000002001','external_ref','X'),
  jsonb_build_array(jsonb_build_object('item_id','29340000-0000-0000-0000-000000001001','counted_quantity',0)))$$, '42501', null,
  'AC-XR-009 only the author edits the draft');

select * from finish();
rollback;
