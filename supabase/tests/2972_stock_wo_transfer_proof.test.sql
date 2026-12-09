-- 2972_stock_wo_transfer_proof.test.sql — #3141. Migration under test: 2972.
-- Proves the move can take the signed paper before it posts: a draft move saves the two halves without a ledger row, the issue
-- half is refused without the paper under handover scope 'transfers_and_issues' + timing 'before_posting', the paper on the draft
-- issue lets the move post, and an abandoned draft is discarded without leaving a half move.
begin;
create extension if not exists pgtap;
select * from no_plan();

insert into organizations (id, name, default_currency, default_timezone) values
  ('31410000-0000-0000-0000-00000000000a', 'WOT Paper Org', 'IDR', 'UTC');
insert into auth.users (id, email) values
  ('31410000-0000-0000-0000-0000000000a1', 'wot-paper-admin@example.com'),
  ('31410000-0000-0000-0000-0000000000a2', 'wot-paper-keeper@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('31410000-0000-0000-0000-0000000000a1', '31410000-0000-0000-0000-00000000000a', 'WOT Paper Admin', 'wot-paper-admin@example.com', 'Admin', 'active'),
  ('31410000-0000-0000-0000-0000000000a2', '31410000-0000-0000-0000-00000000000a', 'WOT Paper Keeper', 'wot-paper-keeper@example.com', 'Engineer', 'active');
insert into companies (id, org_id, name, type) values
  ('31410000-0000-0000-0000-0000000000f1', '31410000-0000-0000-0000-00000000000a', 'WOT Paper Client', 'Client');
insert into projects (id, org_id, name, status, contract_value, tax_treatment, tax_amount, client_id, project_manager_id) values
  ('31410000-0000-0000-0000-0000000000c1', '31410000-0000-0000-0000-00000000000a', 'WOT Paper Job', 'Ongoing Project', 1000000, 'exclusive', 0,
   '31410000-0000-0000-0000-0000000000f1', '31410000-0000-0000-0000-0000000000a1');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('31410000-0000-0000-0000-000000000401', '31410000-0000-0000-0000-00000000000a', '31410000-0000-0000-0000-0000000000c1', 'WOT Paper A', 'Issued', 10000, 'exclusive', 0),
  ('31410000-0000-0000-0000-000000000402', '31410000-0000-0000-0000-00000000000a', '31410000-0000-0000-0000-0000000000c1', 'WOT Paper B', 'Issued', 10000, 'exclusive', 0);
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) values
  ('31410000-0000-0000-0000-0000000000e1', '31410000-0000-0000-0000-00000000000a', '31410000-0000-0000-0000-0000000000c1', 'W-1', 'Slab', 'm3', 50, 1000);
insert into stock_units (id, org_id, code, name, whole_only) values
  ('31410000-0000-0000-0000-0000000000d1', '31410000-0000-0000-0000-00000000000a', 'pc', 'Piece', false);
insert into stock_items (id, org_id, code, name, unit_id) values
  ('31410000-0000-0000-0000-000000001001', '31410000-0000-0000-0000-00000000000a', 'PIPE', 'Pipe', '31410000-0000-0000-0000-0000000000d1');
insert into stock_warehouses (id, org_id, code, name, kind, project_id) values
  ('31410000-0000-0000-0000-000000002001', '31410000-0000-0000-0000-00000000000a', 'SITE1', 'Site one', 'site', '31410000-0000-0000-0000-0000000000c1');
insert into stock_warehouse_keepers (org_id, warehouse_id, user_id) values
  ('31410000-0000-0000-0000-00000000000a', '31410000-0000-0000-0000-000000002001', '31410000-0000-0000-0000-0000000000a2');

create function public.wotp_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function public.wotp_rcv(p_wh uuid, p_item uuid, p_qty numeric, p_cost numeric) returns uuid language sql as $$
  select public.create_stock_document(jsonb_build_object('kind','receive','warehouse_id',p_wh),
    jsonb_build_array(jsonb_build_object('item_id',p_item,'quantity',p_qty,'unit_cost',p_cost)), true) $$;
create function public.wotp_issue(p_wh uuid, p_item uuid, p_qty numeric, p_wo uuid) returns uuid language plpgsql as $$
declare d uuid;
begin
  d := public.create_stock_document(jsonb_build_object('kind','issue','warehouse_id',p_wh,'project_id','31410000-0000-0000-0000-0000000000c1'),
    jsonb_build_array(jsonb_build_object('item_id',p_item,'quantity',p_qty,'boq_item_id','31410000-0000-0000-0000-0000000000e1')), true);
  perform public.set_cost_attribution('stock_document', array[d], p_wo, null);
  return d;
end $$;
create function public.wotp_draft(p_wh uuid, p_from uuid, p_to uuid, p_item uuid, p_qty numeric, p_req uuid default null) returns jsonb language sql as $$
  select public.create_stock_wo_transfer_draft(
    jsonb_build_object('warehouse_id',p_wh,'from_work_order_id',p_from,'to_work_order_id',p_to),
    jsonb_build_array(jsonb_build_object('item_id',p_item,'quantity',p_qty)), p_req) $$;
create function public.wotp_ledger_count() returns int language sql security definer as $$ select count(*)::int from public.stock_ledger $$;
create function public.wotp_ledger_item(p_item uuid) returns int language sql security definer as $$ select count(*)::int from public.stock_ledger where item_id = p_item $$;
-- post one half through the ordinary document path, then make the deferred pair check run now
create function public.wotp_post_one(p_doc uuid) returns void language plpgsql as $$
begin
  perform public.post_stock_document(p_doc);
  set constraints all immediate;
end $$;

-- ── setup ────────────────────────────────────────────────────────────────────────────────────────
select wotp_as('31410000-0000-0000-0000-0000000000a1');
select set_stock_wo_transfers(true);
select wotp_rcv('31410000-0000-0000-0000-000000002001', '31410000-0000-0000-0000-000000001001', 10, 4);
select wotp_issue('31410000-0000-0000-0000-000000002001', '31410000-0000-0000-0000-000000001001', 6, '31410000-0000-0000-0000-000000000401');
-- The organisation now needs the signed paper before an issue posts (after the setup issue).
select set_stock_handover_scope('transfers_and_issues');
select set_stock_proof_timing('before_posting');

-- ── the draft writes the move and both halves, without a ledger row ────────────────────────────────
select wotp_as('31410000-0000-0000-0000-0000000000a2');
create temp table wotp_ledger_before as select wotp_ledger_count() as n;
create temp table wotp_one as select wotp_draft('31410000-0000-0000-0000-000000002001', '31410000-0000-0000-0000-000000000401', '31410000-0000-0000-0000-000000000402', '31410000-0000-0000-0000-000000001001', 2, '31410000-0000-0000-0000-0000000000f2') as r;
select is((select count(*)::int from stock_wo_transfers), 1, 'the draft move exists');
select is((select posted_at from stock_wo_transfers), null::timestamptz, 'the draft move has no posted_at');
select is((select count(*)::int from stock_documents where wo_transfer_id = ((select r->>'transfer_id' from wotp_one))::uuid), 2, 'the draft owns both halves');
select is((select string_agg(distinct status, ',') from stock_documents where wo_transfer_id = ((select r->>'transfer_id' from wotp_one))::uuid), 'Draft', 'both halves are Draft');
select is(wotp_ledger_count(), (select n from wotp_ledger_before), 'a draft writes no ledger row');
select lives_ok('set constraints all immediate', 'the pair check accepts a draft move');
set constraints all deferred;

-- ── a draft half cannot be posted on its own ─────────────────────────────────────────────────────
select throws_ok(
  format('select wotp_post_one(%L)',
    (select d.id from stock_documents d where d.wo_transfer_id = (select (r->>'transfer_id')::uuid from wotp_one) and d.kind = 'return')),
  'P0001', 'STK_WOT_INCOMPLETE: a work-order transfer needs its posted return and its posted issue, equal and at one location',
  'posting one draft half alone is refused at commit');
select is((select count(*)::int from stock_documents where wo_transfer_id = (select (r->>'transfer_id')::uuid from wotp_one) and status = 'Posted'), 0,
  'the refused half post left both halves Draft');

-- ── the paper is required on the issue half before the move posts ────────────────────────────────
select throws_ok(
  format('select post_stock_wo_transfer_draft(%L)', (select (r->>'transfer_id')::uuid from wotp_one)),
  'P0001', 'STK_PAPER_REQUIRED: attach the signed handover document before posting this issue',
  'without the paper the move is refused, as the ticket reports');

-- ── the paper on the draft issue lets the move post ──────────────────────────────────────────────
insert into storage.objects (bucket_id, name) values ('stock-documents',
  '31410000-0000-0000-0000-00000000000a/' || (select r->>'issue_document_id' from wotp_one) || '/' ||
  '31410000-0000-0000-0000-0000000000f1' || '/signed.jpg');
select lives_ok(
  format('select post_stock_wo_transfer_draft(%L, %L::jsonb)',
    (select (r->>'transfer_id')::uuid from wotp_one),
    jsonb_build_object('id', '31410000-0000-0000-0000-0000000000f1',
      'file_path', '31410000-0000-0000-0000-00000000000a/' || (select r->>'issue_document_id' from wotp_one) || '/' ||
        '31410000-0000-0000-0000-0000000000f1' || '/signed.jpg')),
  'with the paper attached the move posts');
select is((select posted_at is not null from stock_wo_transfers), true, 'the move is no longer a draft');
select is((select count(*)::int from stock_documents where wo_transfer_id = ((select r->>'transfer_id' from wotp_one))::uuid and status = 'Posted'), 2, 'both halves are Posted');
select is((select count(*)::int from stock_document_files where document_id = ((select r->>'issue_document_id' from wotp_one))::uuid), 1, 'one paper is recorded on the issue half');
select is(wotp_ledger_item('31410000-0000-0000-0000-000000001001'), 4, 'the posted move wrote the return and the issue');
select lives_ok(
  format('select post_stock_wo_transfer_draft(%L)', (select (r->>'transfer_id')::uuid from wotp_one)),
  'posting the same move again is a replay, not a second move');

select is((wotp_draft('31410000-0000-0000-0000-000000002001', '31410000-0000-0000-0000-000000000401',
  '31410000-0000-0000-0000-000000000402', '31410000-0000-0000-0000-000000001001', 2,
  '31410000-0000-0000-0000-0000000000f2')->>'posted')::boolean, true,
  'retrying the original request reports that the move was already posted');

-- ── an abandoned draft is discarded whole ────────────────────────────────────────────────────────
create temp table wotp_two as select wotp_draft('31410000-0000-0000-0000-000000002001', '31410000-0000-0000-0000-000000000401', '31410000-0000-0000-0000-000000000402', '31410000-0000-0000-0000-000000001001', 1) as r;
select lives_ok(
  format('select discard_stock_wo_transfer_draft(%L)', (select (r->>'transfer_id')::uuid from wotp_two)),
  'an unposted draft can be discarded');
select is((select count(*)::int from stock_wo_transfers where id = (select (r->>'transfer_id')::uuid from wotp_two)), 0, 'the discarded move is gone');
select is((select count(*)::int from stock_documents where wo_transfer_id = (select (r->>'transfer_id')::uuid from wotp_two)), 0, 'its halves are gone');

select * from finish();
rollback;
