-- 2945_stock_wo_transfer_paper.test.sql — #3141 (spec docs/specs/stock-work-order-transfer.spec.md § Paper before posting). Migrations under test: 2945, 2946.
-- AC-WOT-020 the staged paper posts the move and sits on both halves · 021 only the uploader stages under their own segment, own org ·
-- 022 the move refuses another user's or another org's staged paper, and nothing is left behind · 023 a staged paper reads only to its uploader
-- until linked, then to readers of the document, never to another org.
-- Mutation checks (break the marked line, expect the named AC red, restore): mut:pend_insert_user (021) · mut:pend_insert_org (021) ·
-- mut:pend_link_owner (022) · mut:pend_link_org (022) · mut:pend_read (023: make it `true`) · mut:wotp_link (020: link only v_iss).
begin;
create extension if not exists pgtap;
select * from no_plan();

insert into organizations (id, name, default_currency, default_timezone) values ('31410000-0000-0000-0000-00000000000a', 'WTP Org', 'IDR', 'UTC'), ('31410000-0000-0000-0000-00000000000b', 'WTP Other Org', 'IDR', 'UTC');
update organizations set stock_wo_transfers = true, stock_proof_timing = 'before_posting' where id = '31410000-0000-0000-0000-00000000000a';
insert into auth.users (id, email) values ('31410000-0000-0000-0000-0000000000a1', 'wtp-admin@example.com'), ('31410000-0000-0000-0000-0000000000a2', 'wtp-keeper@example.com'),
  ('31410000-0000-0000-0000-0000000000a4', 'wtp-keeper2@example.com'), ('31410000-0000-0000-0000-0000000000b1', 'wtp-other@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('31410000-0000-0000-0000-0000000000a1', '31410000-0000-0000-0000-00000000000a', 'WTP Admin', 'wtp-admin@example.com', 'Admin', 'active'),
  ('31410000-0000-0000-0000-0000000000a2', '31410000-0000-0000-0000-00000000000a', 'WTP Keeper', 'wtp-keeper@example.com', 'Engineer', 'active'),
  ('31410000-0000-0000-0000-0000000000a4', '31410000-0000-0000-0000-00000000000a', 'WTP Keeper Two', 'wtp-keeper2@example.com', 'Engineer', 'active'),
  ('31410000-0000-0000-0000-0000000000b1', '31410000-0000-0000-0000-00000000000b', 'WTP Other Admin', 'wtp-other@example.com', 'Admin', 'active');
insert into companies (id, org_id, name, type) values ('31410000-0000-0000-0000-0000000000f1', '31410000-0000-0000-0000-00000000000a', 'WTP Client', 'Client');
insert into projects (id, org_id, name, status, contract_value, tax_treatment, tax_amount, client_id, project_manager_id) values
  ('31410000-0000-0000-0000-0000000000c1', '31410000-0000-0000-0000-00000000000a', 'WTP Job', 'Ongoing Project', 1000000, 'exclusive', 0, '31410000-0000-0000-0000-0000000000f1', '31410000-0000-0000-0000-0000000000a1');
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) values
  ('31410000-0000-0000-0000-0000000000e1', '31410000-0000-0000-0000-00000000000a', '31410000-0000-0000-0000-0000000000c1', 'W-1', 'Slab', 'm3', 50, 1000);
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('31410000-0000-0000-0000-000000000401', '31410000-0000-0000-0000-00000000000a', '31410000-0000-0000-0000-0000000000c1', 'WTP WO A', 'Issued', 10000, 'exclusive', 0),
  ('31410000-0000-0000-0000-000000000402', '31410000-0000-0000-0000-00000000000a', '31410000-0000-0000-0000-0000000000c1', 'WTP WO B', 'Issued', 10000, 'exclusive', 0);
insert into stock_units (id, org_id, code, name, whole_only) values ('31410000-0000-0000-0000-0000000000d1', '31410000-0000-0000-0000-00000000000a', 'pc', 'Piece', false);
insert into stock_items (id, org_id, code, name, unit_id) values ('31410000-0000-0000-0000-000000001001', '31410000-0000-0000-0000-00000000000a', 'PIPE', 'Pipe', '31410000-0000-0000-0000-0000000000d1');
insert into stock_warehouses (id, org_id, code, name, kind, project_id) values
  ('31410000-0000-0000-0000-000000002001', '31410000-0000-0000-0000-00000000000a', 'CEN', 'Central', 'central', null),
  ('31410000-0000-0000-0000-000000002002', '31410000-0000-0000-0000-00000000000a', 'SITE1', 'Site one', 'site', '31410000-0000-0000-0000-0000000000c1');
insert into stock_warehouse_keepers (org_id, warehouse_id, user_id) values ('31410000-0000-0000-0000-00000000000a', '31410000-0000-0000-0000-000000002002', '31410000-0000-0000-0000-0000000000a2'),
  ('31410000-0000-0000-0000-00000000000a', '31410000-0000-0000-0000-000000002002', '31410000-0000-0000-0000-0000000000a4');

create function public.wtp_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function public.wtp_move(p_paper text) returns uuid language sql as $$
  select public.post_stock_wo_transfer(jsonb_build_object('warehouse_id','31410000-0000-0000-0000-000000002002','from_work_order_id','31410000-0000-0000-0000-000000000401',
    'to_work_order_id','31410000-0000-0000-0000-000000000402','paper_path',p_paper,'paper_label','Signed transfer'),
    jsonb_build_array(jsonb_build_object('item_id','31410000-0000-0000-0000-000000001001','quantity',2)), null) $$;
create function public.wtp_count() returns int language sql security definer as $$ select count(*)::int from public.stock_wo_transfers where org_id = '31410000-0000-0000-0000-00000000000a' $$;
create function public.wtp_files(p_wot uuid) returns text language sql security definer as $$
  select string_agg(d.kind || ':' || d.status || ':' || f.file_path, ',' order by d.kind) from public.stock_documents d
    join public.stock_document_files f on f.document_id = d.id where d.wo_transfer_id = p_wot $$;
create function public.wtp_seen(p_name text) returns int language sql as $$ select count(*)::int from storage.objects where bucket_id = 'stock-documents' and name = p_name $$;

-- ── setup (Admin): stock at the site, issued to work order A; then issues need their signed document ─────────
select wtp_as('31410000-0000-0000-0000-0000000000a1');
select public.create_stock_document(jsonb_build_object('kind','receive','warehouse_id','31410000-0000-0000-0000-000000002001'),
  jsonb_build_array(jsonb_build_object('item_id','31410000-0000-0000-0000-000000001001','quantity',20,'unit_cost',4)), true);
select public.create_stock_document(jsonb_build_object('kind','transfer','warehouse_id','31410000-0000-0000-0000-000000002001','to_warehouse_id','31410000-0000-0000-0000-000000002002'),
  jsonb_build_array(jsonb_build_object('item_id','31410000-0000-0000-0000-000000001001','quantity',10)), true);
select set_config('wtp.i0', public.create_stock_document(jsonb_build_object('kind','issue','warehouse_id','31410000-0000-0000-0000-000000002002','project_id','31410000-0000-0000-0000-0000000000c1'),
  jsonb_build_array(jsonb_build_object('item_id','31410000-0000-0000-0000-000000001001','quantity',8,'boq_item_id','31410000-0000-0000-0000-0000000000e1')), true)::text, true);
select public.set_cost_attribution('stock_document', array[current_setting('wtp.i0')::uuid], '31410000-0000-0000-0000-000000000401', null);
reset role;
update organizations set stock_handover_scope = 'transfers_and_issues' where id = '31410000-0000-0000-0000-00000000000a';

-- ── AC-WOT-021 staging: own org, own user segment only ──────────────────────────────────────────────────────
select wtp_as('31410000-0000-0000-0000-0000000000a2');
select lives_ok($$ insert into storage.objects (bucket_id, name) values ('stock-documents', '31410000-0000-0000-0000-00000000000a/pending/31410000-0000-0000-0000-0000000000a2/31410000-0000-0000-0000-000000005001/signed.pdf') $$,
  'AC-WOT-021 the storekeeper stages the signed paper under their own pending path');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('stock-documents', '31410000-0000-0000-0000-00000000000a/pending/31410000-0000-0000-0000-0000000000a4/31410000-0000-0000-0000-000000005002/signed.pdf') $$,
  '42501', null, 'AC-WOT-021 a storekeeper cannot stage under another user''s segment');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('stock-documents', '31410000-0000-0000-0000-00000000000b/pending/31410000-0000-0000-0000-0000000000a2/31410000-0000-0000-0000-000000005003/signed.pdf') $$,
  '42501', null, 'AC-WOT-021 a storekeeper cannot stage under another organisation');
reset role;
-- another user's and another org's staged papers, present in the bucket
insert into storage.objects (bucket_id, name) values
  ('stock-documents', '31410000-0000-0000-0000-00000000000a/pending/31410000-0000-0000-0000-0000000000a4/31410000-0000-0000-0000-000000005004/theirs.pdf'),
  ('stock-documents', '31410000-0000-0000-0000-00000000000b/pending/31410000-0000-0000-0000-0000000000a2/31410000-0000-0000-0000-000000005005/cross.pdf');

-- ── AC-WOT-023 before linking only the uploader reads it ────────────────────────────────────────────────────
select wtp_as('31410000-0000-0000-0000-0000000000a4');
select is(wtp_seen('31410000-0000-0000-0000-00000000000a/pending/31410000-0000-0000-0000-0000000000a2/31410000-0000-0000-0000-000000005001/signed.pdf'), 0, 'AC-WOT-023 another user in the org cannot read a staged paper');
reset role;
select wtp_as('31410000-0000-0000-0000-0000000000a2');
select is(wtp_seen('31410000-0000-0000-0000-00000000000a/pending/31410000-0000-0000-0000-0000000000a2/31410000-0000-0000-0000-000000005001/signed.pdf'), 1, 'AC-WOT-023 the uploader reads their staged paper');

-- ── AC-WOT-022 another user's or another org's paper is refused, nothing left behind ────────────────────────
select throws_ok($$ select wtp_move(null) $$, 'P0001', 'STK_PAPER_REQUIRED: attach the signed handover document before posting this issue', 'AC-WOT-022 without the paper the move is refused (the bug as reported)');
select throws_ok($$ select wtp_move('31410000-0000-0000-0000-00000000000a/pending/31410000-0000-0000-0000-0000000000a4/31410000-0000-0000-0000-000000005004/theirs.pdf') $$,
  'P0001', 'STK_FILE_MISSING: upload the attachment before linking it', 'AC-WOT-022 another user''s staged paper is refused');
select throws_ok($$ select wtp_move('31410000-0000-0000-0000-00000000000b/pending/31410000-0000-0000-0000-0000000000a2/31410000-0000-0000-0000-000000005005/cross.pdf') $$,
  'P0001', 'STK_FILE_MISSING: upload the attachment before linking it', 'AC-WOT-022 a paper staged under another organisation is refused');
select throws_ok($$ select wtp_move('31410000-0000-0000-0000-00000000000a/pending/31410000-0000-0000-0000-0000000000a2/31410000-0000-0000-0000-000000005009/never.pdf') $$,
  'P0001', 'STK_FILE_MISSING: upload the attachment before linking it', 'AC-WOT-022 a path with no uploaded object is refused');
select is(wtp_count(), 0, 'AC-WOT-022 a refused move leaves no transfer behind');

-- ── AC-WOT-020 with the staged paper the move posts, the paper on both halves ───────────────────────────────
select set_config('wtp.m1', wtp_move('31410000-0000-0000-0000-00000000000a/pending/31410000-0000-0000-0000-0000000000a2/31410000-0000-0000-0000-000000005001/signed.pdf')::text, true);
select is(wtp_files(current_setting('wtp.m1')::uuid),
  'issue:Posted:31410000-0000-0000-0000-00000000000a/pending/31410000-0000-0000-0000-0000000000a2/31410000-0000-0000-0000-000000005001/signed.pdf,'
  || 'return:Posted:31410000-0000-0000-0000-00000000000a/pending/31410000-0000-0000-0000-0000000000a2/31410000-0000-0000-0000-000000005001/signed.pdf',
  'AC-WOT-020 the storekeeper moves with the signed paper; both halves post and carry it');
-- a direct link of someone else's staged paper to a document is refused too
select throws_ok($$ insert into stock_document_files (document_id, file_path) select d.id, '31410000-0000-0000-0000-00000000000a/pending/31410000-0000-0000-0000-0000000000a4/31410000-0000-0000-0000-000000005004/theirs.pdf'
  from stock_documents d where d.wo_transfer_id = current_setting('wtp.m1')::uuid and d.kind = 'issue' $$,
  'P0001', 'STK_FILE_MISSING: upload the attachment before linking it', 'AC-WOT-022 linking another user''s staged paper directly is refused');
reset role;

-- ── AC-WOT-023 once linked, readers of the document read it; another organisation never does ────────────────
select wtp_as('31410000-0000-0000-0000-0000000000a1');
select is(wtp_seen('31410000-0000-0000-0000-00000000000a/pending/31410000-0000-0000-0000-0000000000a2/31410000-0000-0000-0000-000000005001/signed.pdf'), 1, 'AC-WOT-023 an Admin reads the linked paper');
reset role;
select wtp_as('31410000-0000-0000-0000-0000000000b1');
select is(wtp_seen('31410000-0000-0000-0000-00000000000a/pending/31410000-0000-0000-0000-0000000000a2/31410000-0000-0000-0000-000000005001/signed.pdf'), 0, 'AC-WOT-023 another organisation cannot read it');
select is(wtp_seen('31410000-0000-0000-0000-00000000000b/pending/31410000-0000-0000-0000-0000000000a2/31410000-0000-0000-0000-000000005005/cross.pdf'), 0, 'AC-WOT-023 an unlinked paper in its own org reads only to the user segment it names');
reset role;

select * from finish();
rollback;
