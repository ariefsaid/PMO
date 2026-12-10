-- 2974_receipt_photos_shortfall_reason_manifest.test.sql (#3103). Migration under test: 2974.
-- AC-3103-01 photo rule default and Admin-only setter · 02 waived photos at receive, one photo still refused, send keeps both
-- AC-3103-03 shortfall reason list · 04 manifest number on a delivery note (keeper only, own organisation).
-- Mutation checks: mut:photos_admin (01) · mut:photos_rule (01, 02) · mut:reason_list (03) · mut:manifest_keeper (04).
begin;
create extension if not exists pgtap;
select * from no_plan();

insert into organizations (id, name, default_currency, default_timezone) values
  ('29740000-0000-0000-0000-00000000000a', 'TST Org', 'IDR', 'UTC'),
  ('29740000-0000-0000-0000-00000000000b', 'TST Other Org', 'IDR', 'UTC');
insert into auth.users (id, email) values
  ('29740000-0000-0000-0000-0000000000a1', 'tst-admin@example.com'),
  ('29740000-0000-0000-0000-0000000000a2', 'tst-src@example.com'),
  ('29740000-0000-0000-0000-0000000000a3', 'tst-dst@example.com'),
  ('29740000-0000-0000-0000-0000000000a4', 'tst-plain@example.com'),
  ('29740000-0000-0000-0000-0000000000b1', 'tst-other-admin@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('29740000-0000-0000-0000-0000000000a1', '29740000-0000-0000-0000-00000000000a', 'TST Admin', 'tst-admin@example.com', 'Admin', 'active'),
  ('29740000-0000-0000-0000-0000000000a2', '29740000-0000-0000-0000-00000000000a', 'TST Source Keeper', 'tst-src@example.com', 'Engineer', 'active'),
  ('29740000-0000-0000-0000-0000000000a3', '29740000-0000-0000-0000-00000000000a', 'TST Dest Keeper', 'tst-dst@example.com', 'Engineer', 'active'),
  ('29740000-0000-0000-0000-0000000000a4', '29740000-0000-0000-0000-00000000000a', 'TST Plain Member', 'tst-plain@example.com', 'Engineer', 'active'),
  ('29740000-0000-0000-0000-0000000000b1', '29740000-0000-0000-0000-00000000000b', 'TST Other Admin', 'tst-other-admin@example.com', 'Admin', 'active');
insert into companies (id, org_id, name, type) values
  ('29740000-0000-0000-0000-0000000000f1', '29740000-0000-0000-0000-00000000000a', 'TST Client', 'Client');
insert into projects (id, org_id, name, status, contract_value, tax_treatment, tax_amount, client_id, project_manager_id) values
  ('29740000-0000-0000-0000-0000000000c1', '29740000-0000-0000-0000-00000000000a', 'TST Job One', 'Ongoing Project', 1000000, 'exclusive', 0, '29740000-0000-0000-0000-0000000000f1', '29740000-0000-0000-0000-0000000000a1'),
  ('29740000-0000-0000-0000-0000000000c2', '29740000-0000-0000-0000-00000000000a', 'TST Job Two', 'Ongoing Project', 1000000, 'exclusive', 0, '29740000-0000-0000-0000-0000000000f1', '29740000-0000-0000-0000-0000000000a1');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('29740000-0000-0000-0000-000000000401', '29740000-0000-0000-0000-00000000000a', '29740000-0000-0000-0000-0000000000c1', 'TST WO one', 'Issued', 10000, 'exclusive', 0),
  ('29740000-0000-0000-0000-000000000403', '29740000-0000-0000-0000-00000000000a', '29740000-0000-0000-0000-0000000000c2', 'TST WO other job', 'Issued', 10000, 'exclusive', 0);
insert into stock_units (id, org_id, code, name, whole_only) values
  ('29740000-0000-0000-0000-0000000000d1', '29740000-0000-0000-0000-00000000000a', 'pc', 'Piece', false);
insert into stock_tags (id, org_id, name, zero_cost, paper_required) values
  ('29740000-0000-0000-0000-000000003001', '29740000-0000-0000-0000-00000000000a', 'Client supplied', true, false),
  ('29740000-0000-0000-0000-000000003002', '29740000-0000-0000-0000-00000000000a', 'Plain tag', false, false);
insert into stock_items (id, org_id, code, name, unit_id, tag_id, needs_quality_check) values
  ('29740000-0000-0000-0000-000000001001', '29740000-0000-0000-0000-00000000000a', 'PIPE', 'Pipe', '29740000-0000-0000-0000-0000000000d1', null, false),
  ('29740000-0000-0000-0000-000000001002', '29740000-0000-0000-0000-00000000000a', 'FREE', 'Free issue valve', '29740000-0000-0000-0000-0000000000d1', '29740000-0000-0000-0000-000000003001', false),
  ('29740000-0000-0000-0000-000000001003', '29740000-0000-0000-0000-00000000000a', 'QC', 'Checked valve', '29740000-0000-0000-0000-0000000000d1', null, true),
  ('29740000-0000-0000-0000-000000001004', '29740000-0000-0000-0000-00000000000a', 'CONF', 'Confirmed item', '29740000-0000-0000-0000-0000000000d1', '29740000-0000-0000-0000-000000003002', false);
insert into stock_warehouses (id, org_id, code, name, kind, project_id) values
  ('29740000-0000-0000-0000-000000002001', '29740000-0000-0000-0000-00000000000a', 'CEN',   'Central', 'central', null),
  ('29740000-0000-0000-0000-000000002002', '29740000-0000-0000-0000-00000000000a', 'SITE1', 'Site one', 'site', '29740000-0000-0000-0000-0000000000c1'),
  ('29740000-0000-0000-0000-000000002003', '29740000-0000-0000-0000-00000000000a', 'YARD1', 'Yard one', 'yard', '29740000-0000-0000-0000-0000000000c1');
insert into stock_warehouse_keepers (org_id, warehouse_id, user_id) values
  ('29740000-0000-0000-0000-00000000000a', '29740000-0000-0000-0000-000000002001', '29740000-0000-0000-0000-0000000000a2'),
  ('29740000-0000-0000-0000-00000000000a', '29740000-0000-0000-0000-000000002002', '29740000-0000-0000-0000-0000000000a3');

create function public.tst_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
-- one-step receive / transfer through the shipped RPC
create function public.tst_rcv(p_wh uuid, p_item uuid, p_qty numeric, p_cost numeric) returns uuid language sql as $$
  select public.create_stock_document(jsonb_build_object('kind','receive','warehouse_id',p_wh),
    jsonb_build_array(jsonb_build_object('item_id',p_item,'quantity',p_qty,'unit_cost',p_cost)), true) $$;
create function public.tst_xfer(p_from uuid, p_to uuid, p_item uuid, p_qty numeric, p_post boolean default true) returns uuid language sql as $$
  select public.create_stock_document(jsonb_build_object('kind','transfer','warehouse_id',p_from,'to_warehouse_id',p_to),
    jsonb_build_array(jsonb_build_object('item_id',p_item,'quantity',p_qty)), p_post) $$;
-- two-step send of one item
create function public.tst_send(p_from uuid, p_to uuid, p_item uuid, p_qty numeric, p_extra jsonb default '{}') returns uuid language sql as $$
  select public.send_stock_transfer(jsonb_build_object('warehouse_id',p_from,'to_warehouse_id',p_to) || p_extra,
    jsonb_build_array(jsonb_build_object('item_id',p_item,'quantity',p_qty))) $$;
-- receive one-line transfer: counted / accepted (rejected derived) / optional reason, quality, confirmation
create function public.tst_recv(p_transfer uuid, p_counted numeric, p_accepted numeric, p_extra jsonb default '{}', p_conf jsonb default null) returns void language sql as $$
  select public.receive_stock_transfer(p_transfer,
    (select jsonb_agg(jsonb_build_object('line_id', l.id, 'counted', p_counted, 'accepted', p_accepted) || p_extra) from public.stock_transfer_lines l where l.transfer_id = p_transfer), p_conf) $$;
create function public.tst_bal(p_wh uuid, p_item uuid) returns text language sql security definer as $$
  select coalesce((select qty_on_hand::text || '/' || value_on_hand::text from public.stock_balances where warehouse_id = p_wh and item_id = p_item), 'none') $$;
create function public.tst_transit(p_transfer uuid, p_item uuid) returns text language sql security definer as $$
  select public.tst_bal(t.transit_warehouse_id, p_item) from public.stock_transfers t where t.id = p_transfer $$;
create function public.tst_line(p_transfer uuid) returns uuid language sql security definer as $$
  select l.id from public.stock_transfer_lines l where l.transfer_id = p_transfer order by l.line_no limit 1 $$;
-- total quantity and value of an item over EVERY location (conservation)
create function public.tst_total(p_item uuid) returns text language sql security definer as $$
  select coalesce(sum(qty_on_hand), 0)::text || '/' || coalesce(sum(value_on_hand), 0)::text from public.stock_balances where item_id = p_item $$;

update organizations set stock_transfer_mode = 'two_step' where id = '29740000-0000-0000-0000-00000000000a';
insert into stock_tags (id, org_id, name, zero_cost, paper_required, proof_required) values
  ('29740000-0000-0000-0000-000000003004', '29740000-0000-0000-0000-00000000000a', 'Either tag', false, false, 'either');
update stock_tags set proof_required = 'paper' where id = '29740000-0000-0000-0000-000000003001';
update stock_tags set proof_required = 'confirmation' where id = '29740000-0000-0000-0000-000000003002';
insert into stock_items (id, org_id, code, name, unit_id, tag_id) values
  ('29740000-0000-0000-0000-000000001005', '29740000-0000-0000-0000-00000000000a', 'EITH', 'Either item', '29740000-0000-0000-0000-0000000000d1', '29740000-0000-0000-0000-000000003004');
insert into stock_warehouse_keepers (org_id, warehouse_id, user_id) values ('29740000-0000-0000-0000-00000000000a', '29740000-0000-0000-0000-000000002002', '29740000-0000-0000-0000-0000000000a2');
create function public.tst_tr(p_n text) returns uuid language sql as $$ select current_setting('tst.' || p_n)::uuid $$;
-- A confirmation payload whose photo objects are uploaded (security definer: the fixture plays the client's upload).
create function public.tst_conf(p_t uuid, p_type text, p_kind text, p_name text default null, p_stage text default 'receive') returns jsonb
  language plpgsql security definer set search_path = public, storage as $$
declare v_id uuid := gen_random_uuid(); v_base text := '29740000-0000-0000-0000-00000000000a/' || p_t || '/' || v_id || '/';
begin
  if p_type = 'in_app' then
    insert into storage.objects (bucket_id, name) values ('stock-handover', v_base || 'goods.jpg'), ('stock-handover', v_base || 'person.jpg');
  else
    insert into storage.objects (bucket_id, name) values ('stock-handover', v_base || 'paper.jpg');
  end if;
  return jsonb_build_object('id', v_id, 'stage', p_stage, 'proof_type', p_type, 'signer_kind', p_kind)
    || case when p_name is not null then jsonb_build_object('signer_name', p_name) else '{}'::jsonb end
    || case when p_type = 'in_app' then jsonb_build_object('goods_photo_path', v_base || 'goods.jpg', 'signer_photo_path', v_base || 'person.jpg')
            else jsonb_build_object('paper_photo_path', v_base || 'paper.jpg') end;
end $$;
select tst_as('29740000-0000-0000-0000-0000000000a1');
select tst_rcv('29740000-0000-0000-0000-000000002001', '29740000-0000-0000-0000-000000001004', 50, 3);
select tst_rcv('29740000-0000-0000-0000-000000002001', '29740000-0000-0000-0000-000000001002', 50, 0);
select tst_rcv('29740000-0000-0000-0000-000000002001', '29740000-0000-0000-0000-000000001005', 50, 2);
select tst_rcv('29740000-0000-0000-0000-000000002001', '29740000-0000-0000-0000-000000001001', 50, 4);
reset role;

-- the two-photo-less in-app payload (what a phone sends when the photos are waived)
create function public.tst_bare(p_stage text default 'receive') returns jsonb language sql as $$
  select jsonb_build_object('id', gen_random_uuid(), 'stage', p_stage, 'proof_type', 'in_app', 'signer_kind', 'account') $$;

-- ── AC-3103-01 default and setter ───────────────────────────────────────────────────────────────
select is((select stock_receipt_photos_required from organizations where id = '29740000-0000-0000-0000-00000000000a'), true, 'AC-3103-01 the photo rule defaults to required');
select tst_as('29740000-0000-0000-0000-0000000000a2');
select throws_ok($$ select set_stock_receipt_photos_required(false) $$, '42501', 'STK_FORBIDDEN: only an Admin changes the receipt photo rule', 'AC-3103-01 a non-Admin cannot change the rule');
select set_config('tst.r1', tst_send('29740000-0000-0000-0000-000000002001', '29740000-0000-0000-0000-000000002002', '29740000-0000-0000-0000-000000001001', 4)::text, false);
select set_config('tst.r2', tst_send('29740000-0000-0000-0000-000000002001', '29740000-0000-0000-0000-000000002002', '29740000-0000-0000-0000-000000001001', 2)::text, false);
select set_config('tst.r3', tst_send('29740000-0000-0000-0000-000000002001', '29740000-0000-0000-0000-000000002002', '29740000-0000-0000-0000-000000001001', 2)::text, false);
reset role;
select tst_as('29740000-0000-0000-0000-0000000000a3');
select throws_ok($$ select tst_recv(tst_tr('r1'), 4, 4, '{}', tst_bare()) $$, 'P0001', 'STK_PHOTOS_REQUIRED: attach both photos to confirm this handover', 'AC-3103-01 required: a receipt with no photo is refused');
reset role;

-- ── AC-3103-02 waived at receive ────────────────────────────────────────────────────────────────
select tst_as('29740000-0000-0000-0000-0000000000a1');
select is(set_stock_receipt_photos_required(false), false, 'AC-3103-02 the Admin waives the photos');
select is((select count(*)::int from audit_events where action = 'stock.receipt_photos_required' and org_id = '29740000-0000-0000-0000-00000000000a'), 1, 'AC-3103-02 the change is audited');
reset role;
select tst_as('29740000-0000-0000-0000-0000000000a3');
select throws_ok($$ select tst_recv(tst_tr('r1'), 4, 4, '{}', tst_conf(tst_tr('r1'), 'in_app', 'account') - 'signer_photo_path') $$, 'P0001', 'STK_PHOTOS_REQUIRED: attach both photos to confirm this handover', 'AC-3103-02 one photo alone is still refused');
select lives_ok($$ select tst_recv(tst_tr('r1'), 4, 4, '{}', tst_bare()) $$, 'AC-3103-02 waived: the receipt confirms with no photo');
reset role;
select is((select goods_photo_path is null and signer_photo_path is null and proof_type = 'in_app' from stock_handover_confirmations where transfer_id = tst_tr('r1')), true, 'AC-3103-02 the confirmation records no photo');
select tst_as('29740000-0000-0000-0000-0000000000a2');
select throws_ok($$ select record_stock_handover(tst_tr('r2'), tst_bare('send')) $$, 'P0001', 'STK_PHOTOS_REQUIRED: attach both photos to confirm this handover', 'AC-3103-02 the send stage keeps both photos');
reset role;
select tst_as('29740000-0000-0000-0000-0000000000b1');
select is(set_stock_receipt_photos_required(true), true, 'AC-3103-02 another organisation''s Admin changes only their own rule');
reset role;
select is((select stock_receipt_photos_required from organizations where id = '29740000-0000-0000-0000-00000000000a'), false, 'AC-3103-02 so this organisation keeps its waiver');

-- ── AC-3103-03 shortfall reason list ────────────────────────────────────────────────────────────
select tst_as('29740000-0000-0000-0000-0000000000a3');
select tst_recv(tst_tr('r2'), 1, 1);
select tst_recv(tst_tr('r3'), 1, 1);
reset role;
select tst_as('29740000-0000-0000-0000-0000000000a3');
select throws_ok($$ select resolve_stock_transfer_shortfall(tst_line(tst_tr('r2')), 'returned', null, 'nonsense') $$, 'P0001', 'STK_INVALID: pick a shortfall reason from the list', 'AC-3103-03 a reason outside the list is refused');
select lives_ok($$ select resolve_stock_transfer_shortfall(tst_line(tst_tr('r2')), 'returned', 'two crates split', 'damaged') $$, 'AC-3103-03 a keeper resolves with a listed reason');
reset role;
select is((select short_reason_code || '/' || short_reason from stock_transfer_lines where id = tst_line(tst_tr('r2'))), 'damaged/two crates split', 'AC-3103-03 the code and the detail are stored');
select tst_as('29740000-0000-0000-0000-0000000000a3');
select throws_ok($$ select resolve_stock_transfer_shortfall(tst_line(tst_tr('r3')), 'written_off', null, 'lost_in_transit') $$, '42501', 'STK_FORBIDDEN: only an Admin writes a shortfall off', 'AC-3103-03 a keeper still cannot write off');
reset role;
select tst_as('29740000-0000-0000-0000-0000000000a1');
select lives_ok($$ select resolve_stock_transfer_shortfall(tst_line(tst_tr('r3')), 'written_off', null, 'lost_in_transit') $$, 'AC-3103-03 a write-off takes a listed reason with no typed text');
reset role;

-- ── AC-3103-04 manifest number ──────────────────────────────────────────────────────────────────
select tst_as('29740000-0000-0000-0000-0000000000a2');
select set_config('tst.doc', tst_xfer('29740000-0000-0000-0000-000000002001', '29740000-0000-0000-0000-000000002002', '29740000-0000-0000-0000-000000001001', 1, false)::text, false);
reset role;
insert into material_requests (id, org_id, number, work_order_id, project_id, needed_by, status, created_by, transfer_document_id)
values ('29740000-0000-0000-0000-000000007001', '29740000-0000-0000-0000-00000000000a', 'MRQ-3103', '29740000-0000-0000-0000-000000000401', '29740000-0000-0000-0000-0000000000c1', current_date, 'approved', '29740000-0000-0000-0000-0000000000a1', tst_tr('doc'));
select tst_as('29740000-0000-0000-0000-0000000000a3');
select throws_ok($$ select mrq_set_manifest_number('29740000-0000-0000-0000-000000007001', 'MAN-1') $$, 'P0001', 'STK_NOT_KEEPER: you do not keep this warehouse', 'AC-3103-04 a member who does not keep the source cannot set it');
reset role;
select tst_as('29740000-0000-0000-0000-0000000000b1');
select throws_ok($$ select mrq_set_manifest_number('29740000-0000-0000-0000-000000007001', 'MAN-1') $$, 'P0001', 'MRQ_NOT_FOUND: the request is not in your organisation', 'AC-3103-04 another organisation cannot reach the request');
reset role;
select tst_as('29740000-0000-0000-0000-0000000000a2');
select lives_ok($$ select mrq_set_manifest_number('29740000-0000-0000-0000-000000007001', '  MAN-77  ') $$, 'AC-3103-04 the source keeper sets the manifest number');
reset role;
select is((select manifest_number from material_requests where id = '29740000-0000-0000-0000-000000007001'), 'MAN-77', 'AC-3103-04 it is stored trimmed');
select tst_as('29740000-0000-0000-0000-0000000000a2');
select lives_ok($$ select mrq_set_manifest_number('29740000-0000-0000-0000-000000007001', '') $$, 'AC-3103-04 an empty value clears it');
reset role;
select is((select manifest_number from material_requests where id = '29740000-0000-0000-0000-000000007001'), null, 'AC-3103-04 cleared');
select * from finish();
rollback;
