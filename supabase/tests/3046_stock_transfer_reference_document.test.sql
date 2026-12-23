-- 3046_stock_transfer_reference_document.test.sql. Migration under test: 3046_stock_transfer_reference_document.sql.
-- QA PMO-014: a transfer names the letter it follows. The sender may name only an Issued or Approved document they can open in their
-- own organisation; its number and title stay on the transfer; the link never changes, and empties when an Admin deletes the document.
-- MUTATION NOTES (break the marked line in the migration; the named assertion must go red; restore):
--   mut:ref_org ....... 'a document of another organisation is refused'
--   mut:ref_status .... 'a Draft document is refused'
--   mut:ref_category .. 'a document in a category hidden from the sender is refused'
--   mut:ref_fixed ..... 'the reference cannot be changed after sending'
--   mut:ref_unlink .... 'an Admin can delete a document that a transfer names'
begin;
create extension if not exists pgtap;
select plan(13);

insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  ('30460000-0000-0000-0000-00000000000a', 'RD Org', 'IDR', 'UTC', true), ('30460000-0000-0000-0000-00000000000b', 'RD Other', 'IDR', 'UTC', true);
insert into auth.users (id, email) values
  ('30460000-0000-0000-0000-0000000000a1', 'rd-admin@example.com'), ('30460000-0000-0000-0000-0000000000a4', 'rd-keeper@example.com'), ('30460000-0000-0000-0000-0000000000b1', 'rd-other@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('30460000-0000-0000-0000-0000000000a1', '30460000-0000-0000-0000-00000000000a', 'RD Admin',  'rd-admin@example.com',  'Admin',    'active', null),
  ('30460000-0000-0000-0000-0000000000a4', '30460000-0000-0000-0000-00000000000a', 'RD Keeper', 'rd-keeper@example.com', 'Engineer', 'active', 'storekeeper'),
  ('30460000-0000-0000-0000-0000000000b1', '30460000-0000-0000-0000-00000000000b', 'RD Other',  'rd-other@example.com',  'Admin',    'active', null);
insert into projects (id, org_id, name, status) values
  ('30460000-0000-0000-0000-0000000000e1', '30460000-0000-0000-0000-00000000000a', 'RD Job', 'Ongoing Project'), ('30460000-0000-0000-0000-0000000000e2', '30460000-0000-0000-0000-00000000000b', 'RD Other job', 'Ongoing Project');
insert into document_categories (id, org_id, name, sort_order) values
  ('30460000-0000-0000-0000-000000000071', '30460000-0000-0000-0000-00000000000a', 'RD letters', 900), ('30460000-0000-0000-0000-000000000072', '30460000-0000-0000-0000-00000000000a', 'RD contracts', 901), ('30460000-0000-0000-0000-000000000073', '30460000-0000-0000-0000-00000000000b', 'RD letters', 900);
insert into document_category_roles (category_id, org_id, role) values
  ('30460000-0000-0000-0000-000000000071', '30460000-0000-0000-0000-00000000000a', 'Admin'), ('30460000-0000-0000-0000-000000000071', '30460000-0000-0000-0000-00000000000a', 'Engineer'), ('30460000-0000-0000-0000-000000000072', '30460000-0000-0000-0000-00000000000a', 'Admin'),
  ('30460000-0000-0000-0000-000000000073', '30460000-0000-0000-0000-00000000000b', 'Admin'), ('30460000-0000-0000-0000-000000000073', '30460000-0000-0000-0000-00000000000b', 'Engineer');
insert into project_documents (id, org_id, project_id, code, title, category_id, status, author_id) values
  ('30460000-0000-0000-0000-000000000081', '30460000-0000-0000-0000-00000000000a', '30460000-0000-0000-0000-0000000000e1', 'SK-014', 'Pipe move order', '30460000-0000-0000-0000-000000000071', 'Issued',   '30460000-0000-0000-0000-0000000000a1'),
  ('30460000-0000-0000-0000-000000000082', '30460000-0000-0000-0000-00000000000a', '30460000-0000-0000-0000-0000000000e1', 'SK-015', 'Unfinished',      '30460000-0000-0000-0000-000000000071', 'Draft',    '30460000-0000-0000-0000-0000000000a1'),
  ('30460000-0000-0000-0000-000000000083', '30460000-0000-0000-0000-00000000000a', '30460000-0000-0000-0000-0000000000e1', 'SK-016', 'Contract letter', '30460000-0000-0000-0000-000000000072', 'Approved', '30460000-0000-0000-0000-0000000000a1'),
  ('30460000-0000-0000-0000-000000000084', '30460000-0000-0000-0000-00000000000b', '30460000-0000-0000-0000-0000000000e2', 'SK-017', 'Other org',       '30460000-0000-0000-0000-000000000073', 'Issued',   '30460000-0000-0000-0000-0000000000b1');
insert into stock_units (id, org_id, code, name, whole_only) values ('30460000-0000-0000-0000-0000000000d1', '30460000-0000-0000-0000-00000000000a', 'pc', 'Piece', false);
insert into stock_items (id, org_id, code, name, unit_id) values ('30460000-0000-0000-0000-000000001001', '30460000-0000-0000-0000-00000000000a', 'RD-PIPE', 'Pipe', '30460000-0000-0000-0000-0000000000d1');
insert into stock_warehouses (id, org_id, code, name, kind, project_id) values
  ('30460000-0000-0000-0000-000000002001', '30460000-0000-0000-0000-00000000000a', 'RD-CEN', 'Central', 'central', null), ('30460000-0000-0000-0000-000000002002', '30460000-0000-0000-0000-00000000000a', 'RD-S1', 'Site one', 'site', '30460000-0000-0000-0000-0000000000e1');
insert into stock_warehouse_keepers (org_id, warehouse_id, user_id) values
  ('30460000-0000-0000-0000-00000000000a', '30460000-0000-0000-0000-000000002001', '30460000-0000-0000-0000-0000000000a4'), ('30460000-0000-0000-0000-00000000000a', '30460000-0000-0000-0000-000000002002', '30460000-0000-0000-0000-0000000000a4');
update organizations set stock_transfer_mode = 'two_step' where id = '30460000-0000-0000-0000-00000000000a';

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
create function pg_temp.send(p_doc text) returns text language sql as $$
  select pg_temp.val('30460000-0000-0000-0000-0000000000a4', format($q$ select public.send_stock_transfer(jsonb_strip_nulls(jsonb_build_object(
    'warehouse_id', '30460000-0000-0000-0000-000000002001', 'to_warehouse_id', '30460000-0000-0000-0000-000000002002', 'reference_document_id', %L::text)),
    '[{"item_id": "30460000-0000-0000-0000-000000001001", "quantity": 1}]'::jsonb)::text $q$, p_doc)) $$;

select matches(pg_temp.val('30460000-0000-0000-0000-0000000000a1', $$ select public.create_stock_document(
  jsonb_build_object('kind', 'receive', 'warehouse_id', '30460000-0000-0000-0000-000000002001'),
  jsonb_build_array(jsonb_build_object('item_id', '30460000-0000-0000-0000-000000001001', 'quantity', 100, 'unit_cost', 4)), true)::text $$), '^[0-9a-f-]{36}$', 'fixture: the store holds stock');

select set_config('rd.t1', pg_temp.send('30460000-0000-0000-0000-000000000081'), true);
select matches(current_setting('rd.t1'), '^[0-9a-f-]{36}$', 'the keeper sends a transfer that names an Issued letter');
select is((select reference_document_id::text || ' ' || reference_label from stock_transfers where id::text = current_setting('rd.t1')),
  '30460000-0000-0000-0000-000000000081 SK-014 · Pipe move order', 'the transfer keeps the link and the number and title of the letter');
select set_config('rd.t2', pg_temp.send(null), true);
select is((select coalesce(reference_document_id::text, 'none') || ' ' || coalesce(reference_label, 'none') from stock_transfers where id::text = current_setting('rd.t2')),
  'none none', 'the reference is optional');

select is(pg_temp.send('30460000-0000-0000-0000-000000000082'), 'STK_REFERENCE_DOCUMENT', 'a Draft document is refused');
select is(pg_temp.val('30460000-0000-0000-0000-0000000000a4', $$ select count(*)::text from project_documents where id = '30460000-0000-0000-0000-000000000083' $$), '0', 'fixture: the keeper cannot open the contract letter');
select is(pg_temp.send('30460000-0000-0000-0000-000000000083'), 'STK_REFERENCE_DOCUMENT', 'a document in a category hidden from the sender is refused');
select is(pg_temp.send('30460000-0000-0000-0000-000000000084'), 'STK_REFERENCE_DOCUMENT', 'a document of another organisation is refused');
select is((select count(*)::int from stock_transfers where org_id = '30460000-0000-0000-0000-00000000000a'), 2, 'a refused reference sends nothing');

select throws_like(format($$ update stock_transfers set reference_document_id = '30460000-0000-0000-0000-000000000083' where id = %L $$, current_setting('rd.t1')),
  'STK_IMMUTABLE%', 'the reference cannot be changed after sending');
select throws_like(format($$ update stock_transfers set reference_document_id = null where id = %L $$, current_setting('rd.t1')),
  'STK_IMMUTABLE%', 'the reference cannot be cleared while the document exists');

select is(pg_temp.val('30460000-0000-0000-0000-0000000000a1', $$ with d as (delete from project_documents where id = '30460000-0000-0000-0000-000000000081' returning 1) select count(*)::text from d $$), '1',
  'an Admin can delete a document that a transfer names');
select is((select coalesce(reference_document_id::text, 'none') || ' ' || reference_label from stock_transfers where id::text = current_setting('rd.t1')),
  'none SK-014 · Pipe move order', 'after the delete the link is empty and the number and title stay');

select * from finish();
rollback;
