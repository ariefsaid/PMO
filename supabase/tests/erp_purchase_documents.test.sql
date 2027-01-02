-- erp_purchase_documents.test.sql — 0335 (docs/specs/erp-purchases-readonly.spec.md).
-- Owns AC-EPR-002..006.
begin;
select plan(24);

insert into organizations (id, name, default_currency) values
  ('03350000-0000-0000-0000-00000000000a','EPR Org A','IDR'),
  ('03350000-0000-0000-0000-00000000000b','EPR Org B','IDR');
insert into auth.users (id, email) values
  ('03350000-0000-0000-0000-0000000000a1','epr-a@example.com'),
  ('03350000-0000-0000-0000-0000000000a2','epr-a-eng@example.com'),
  ('03350000-0000-0000-0000-0000000000b1','epr-b@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('03350000-0000-0000-0000-0000000000a1','03350000-0000-0000-0000-00000000000a','EPR A','epr-a@example.com','Project Manager','active'),
  ('03350000-0000-0000-0000-0000000000a2','03350000-0000-0000-0000-00000000000a','EPR A Eng','epr-a-eng@example.com','Engineer','active'),
  ('03350000-0000-0000-0000-0000000000b1','03350000-0000-0000-0000-00000000000b','EPR B','epr-b@example.com','Project Manager','active');
insert into projects (id, org_id, name, status) values
  ('03350000-0000-0000-0000-0000000000d1','03350000-0000-0000-0000-00000000000a','EPR P1','Ongoing Project'),
  ('03350000-0000-0000-0000-0000000000d2','03350000-0000-0000-0000-00000000000a','EPR P2','Ongoing Project');
insert into external_org_bindings (org_id, external_tier, site_url, secret_ref, config, activated_at) values
  ('03350000-0000-0000-0000-00000000000a','erpnext','https://erp.example.test','test-ref',
   '{"company":"Example Co","project_map":{"03350000-0000-0000-0000-0000000000d1":"ERP-A","03350000-0000-0000-0000-0000000000d2":"ERP-B"}}'::jsonb, now());
-- PINV-2 has no header project; its expense GL row carries ERP-A. A cancelled GL row on ERP-B must not count.
insert into erp_gl_entry_mirror (org_id, erp_name, account, project, voucher_type, voucher_no, debit, credit, is_cancelled, erp_modified) values
  ('03350000-0000-0000-0000-00000000000a','GLE-1','5100 - Expense','ERP-A','Purchase Invoice','PINV-2',100,0,false,'2026-01-01'),
  ('03350000-0000-0000-0000-00000000000a','GLE-2','5100 - Expense','ERP-B','Purchase Invoice','PINV-2',100,0,true,'2026-01-01');
-- AMENDED BY 0378: a document is recorded by PMO only while its procurement reference points at a live PMO record of
-- its kind, so the PMO-pushed fixture is a real vendor bill (it pointed at nothing before).
insert into procurements (id, org_id, title, requested_by_id, currency, total_value, status) values
  ('03350000-0000-0000-0000-0000000000f8','03350000-0000-0000-0000-00000000000a','PMO pushed','03350000-0000-0000-0000-0000000000a1','IDR',0,'Draft');
insert into procurement_invoices (id, procurement_id, org_id, status, amount, currency, tax_treatment, tax_amount) values
  ('03350000-0000-0000-0000-0000000000f9','03350000-0000-0000-0000-0000000000f8','03350000-0000-0000-0000-00000000000a','Received',5,'IDR','exclusive',0);
insert into external_refs (org_id, domain, pmo_record_id, external_tier, external_record_id) values
  ('03350000-0000-0000-0000-00000000000a','procurement','03350000-0000-0000-0000-0000000000f9','erpnext','PINV-PMO');

create temp table actuals_before as
  select * from project_mapped_actuals('03350000-0000-0000-0000-0000000000d1');

select is(
  upsert_erp_purchase_documents('03350000-0000-0000-0000-00000000000a', $$[
    {"erp_doctype":"Purchase Invoice","erp_name":"PINV-1","supplier_name":"Acme","grand_total":500,"outstanding_amount":500,
     "erp_status":"Unpaid","erp_docstatus":1,"erp_project":"ERP-B","erp_modified":"2026-02-01 10:00:00"},
    {"erp_doctype":"Purchase Invoice","erp_name":"PINV-2","supplier_name":"Beta","grand_total":100,"outstanding_amount":0,
     "erp_status":"Paid","erp_docstatus":1,"erp_modified":"2026-02-01 10:00:00"},
    {"erp_doctype":"Purchase Invoice","erp_name":"PINV-PMO","supplier_name":"Gamma","grand_total":10,"erp_docstatus":1,"erp_modified":"2026-02-01"},
    {"erp_doctype":"Purchase Order","erp_name":"PO-1","supplier_name":"Acme","grand_total":900,"erp_status":"To Bill",
     "erp_docstatus":1,"erp_project":"ERP-UNMAPPED","erp_modified":"2026-02-01"}]$$::jsonb),
  4, 'upsert writes a fresh batch');

-- AC-EPR-002 — older modified is ignored, newer replaces.
select upsert_erp_purchase_documents('03350000-0000-0000-0000-00000000000a',
  '[{"erp_doctype":"Purchase Invoice","erp_name":"PINV-1","grand_total":1,"erp_docstatus":1,"erp_modified":"2026-01-31"}]');
select is((select grand_total from erp_purchase_documents where erp_name='PINV-1'), 500.00::numeric(18,2),
  'AC-EPR-002 an older modified never overwrites the stored copy');
select upsert_erp_purchase_documents('03350000-0000-0000-0000-00000000000a',
  '[{"erp_doctype":"Purchase Invoice","erp_name":"PINV-1","supplier_name":"Acme","grand_total":500,"outstanding_amount":0,"erp_status":"Paid","erp_docstatus":1,"erp_project":"ERP-B","erp_modified":"2026-02-02"}]');
select is((select erp_status from erp_purchase_documents where erp_name='PINV-1'), 'Paid',
  'AC-EPR-002 a newer modified replaces the stored copy');

-- AC-EPR-003 — attribution: header project, GL-only project, unmapped, cancelled GL ignored.
select is((select project_ids from erp_purchase_documents where erp_name='PINV-1'),
  array['03350000-0000-0000-0000-0000000000d2']::uuid[], 'AC-EPR-003 header project maps to its PMO project');
select is((select project_ids from erp_purchase_documents where erp_name='PINV-2'),
  array['03350000-0000-0000-0000-0000000000d1']::uuid[], 'AC-EPR-003 a PI with no header project attributes through its live GL rows only');
select is((select project_ids from erp_purchase_documents where erp_name='PO-1'), '{}'::uuid[],
  'AC-EPR-003 an unmapped ERP project leaves the document unattributed');
update external_org_bindings set config = jsonb_set(config, '{project_map}',
  '{"03350000-0000-0000-0000-0000000000d1":"ERP-UNMAPPED"}'::jsonb)
  where org_id='03350000-0000-0000-0000-00000000000a';
select is(upsert_erp_purchase_documents('03350000-0000-0000-0000-00000000000a', '[]'), 0, 'an empty batch writes nothing');
select is((select project_ids from erp_purchase_documents where erp_name='PINV-2'), '{}'::uuid[],
  'AC-EPR-003 a remap clears stale attribution on the next call');
select is((select project_ids from erp_purchase_documents where erp_name='PO-1'),
  array['03350000-0000-0000-0000-0000000000d1']::uuid[], 'AC-EPR-003 a remap applies without a refetch');

-- AC-EPR-004 — PMO-pushed documents are flagged.
select ok((select pmo_owned from erp_purchase_documents where erp_name='PINV-PMO'), 'AC-EPR-004 a PI named by a procurement external_ref is pmo_owned');
select ok(not (select pmo_owned from erp_purchase_documents where erp_name='PINV-1'), 'AC-EPR-004 an ERP-native PI is not pmo_owned');

-- AC-EPR-005 — org isolation and no client writes.
set local role authenticated;
set local request.jwt.claims = '{"sub":"03350000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is((select count(*) from erp_purchase_documents), 4::bigint, 'AC-EPR-005 an org A Project Manager reads org A rows');
select throws_ok($$ update erp_purchase_documents set grand_total = 0 $$, '42501', null,
  'AC-EPR-005 a member cannot update the mirror');
select throws_ok($$ insert into erp_purchase_documents (erp_doctype, erp_name, erp_docstatus, erp_modified)
                    values ('Purchase Invoice','FORGED',1,'2026-01-01') $$, '42501', null,
  'AC-EPR-005 a member cannot insert into the mirror');
select throws_ok($$ delete from erp_purchase_documents $$, '42501', null,
  'AC-EPR-005 a member cannot delete from the mirror');
select throws_ok($$ select upsert_erp_purchase_documents('03350000-0000-0000-0000-00000000000a','[]') $$, '42501', null,
  'AC-EPR-005 a member cannot execute the upsert');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"03350000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is((select count(*) from erp_purchase_documents), 0::bigint, 'AC-EPR-005 an org B member reads none of org A');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"03350000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is((select count(*) from erp_purchase_documents), 0::bigint,
  'AC-EPR-005 an Engineer (no org-wide procurement view) reads no ERP purchases');
reset role;

delete from external_refs where org_id='03350000-0000-0000-0000-00000000000a'
 and domain='procurement' and pmo_record_id='03350000-0000-0000-0000-0000000000f9';
select is(upsert_erp_purchase_documents('03350000-0000-0000-0000-00000000000a','[]'),0,
 'AC-EPR-004 an ownership refresh does not insert documents');
select ok(not (select pmo_owned from erp_purchase_documents where erp_name='PINV-PMO'),
 'AC-EPR-004 removing a procurement reference restores native-document visibility');
select is(upsert_erp_purchase_documents('03350000-0000-0000-0000-00000000000a',
 '[{"erp_doctype":"Purchase Invoice","erp_name":"PINV-CANCELLED","grand_total":42,"erp_docstatus":2,"erp_modified":"2026-02-03"}]'),1,
 'AC-EPR-002 the mirror records a cancelled ERP document');
select is((select erp_docstatus::int from erp_purchase_documents where erp_name='PINV-CANCELLED'),2,
 'AC-EPR-002 the stored cancellation retains its ERP document status');
set local role authenticated;
set local request.jwt.claims = '{"sub":"03350000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is((select count(*) from erp_purchase_documents where erp_docstatus=1 and not pmo_owned),4::bigint,
 'AC-EPR-005 the visible native list includes released references and excludes cancellations');
reset role;

-- AC-EPR-006 — never part of actuals: unchanged, and nothing else reads the table.
select ok(
  not exists ((select * from project_mapped_actuals('03350000-0000-0000-0000-0000000000d1')
               except select * from actuals_before)
              union all
              (select * from actuals_before
               except select * from project_mapped_actuals('03350000-0000-0000-0000-0000000000d1')))
  and not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                   where n.nspname = 'public' and p.prosrc ilike '%erp_purchase_documents%'
                     and p.proname not in ('upsert_erp_purchase_documents','guard_procurement_erp_link_org',
                       'procurement_evidenced_step','procurement_gate_violation','procurement_ledger_held',
                       'refresh_erp_linked_purchase_total','link_erp_purchase_documents','unlink_erp_purchase_document',
                       'guard_procurement_document_record',
                       'procurement_payment_within_ceiling',
                       -- AMENDED BY 0362 (FR-PFE-006): reads linked ERP documents only as step evidence for its no-op.
                       'transition_procurement',
                       -- AMENDED BY 0363/0364: the guard names the link/mark RPCs in its allow-lists; reads no rows
                       'mark_erp_purchase_documents','stamp_erp_purchase_document_mark_org',
                       'api_client_request_guard',  -- names the link/mark RPCs in its allow-lists; reads no table
                       -- AMENDED BY 0372: the linked-documents total (0361 §4's basis, moved into one helper) — a commitment reader.
                       'erp_linked_documents_total',
                       -- AMENDED BY 0386: PMO + linked document basis and its refresh triggers.
                       'procurement_document_total','refresh_procurement_recorded_total',
                       'refresh_native_purchase_total_on_erp_document_update',
                       -- AMENDED BY 0475 (#1513 S5): linked ERP Purchase Invoices only block payment / a PO revision push; neither feeds actuals.
                       'subcontract_cap_exceptions','po_revision_push_refusal',
                       -- AMENDED BY 0507 (#1505 P7): the Odoo feed's writers list orders and bills here for visibility and mark them gone; the
                       -- recorded-by-PMO rule reads the flag. Neither feeds actuals (the page apply's linked-row update writes the mirror tables, not this one).
                       'apply_odoo_purchase_page','mark_odoo_purchase_census_seen','finish_odoo_purchase_census','erp_document_recorded_by_pmo',
                       -- AMENDED BY 0651: the set-based form of procurement_ledger_held (same guards, per id) — a commitment reader.
                       'procurement_ledger_held_many',
                       -- AMENDED BY 0765 (#1507 S6): the journal list EXCLUDES a move mirrored as a document, and the link column
                       -- reads nothing from it. Neither feeds actuals (erp_journal_cost_lines feeds the commitment via procurement_ledger_held, listed above).
                       'erp_journal_cost_lines','project_erp_journal_lines',
                       -- AMENDED BY 2797 (#1128): the same journal read for a set of vouchers, internal; it excludes mirrored documents exactly as above.
                       'erp_journal_cost_lines_for',
                       -- The record-only link guard protects source provenance; it does not feed actuals.
                       'linked_step_state','guard_record_only_erp_link',
                       -- AMENDED BY 0868: step and capture policies read link state, not amounts into actuals.
                       'record_only_step_refusal','captured_invoice_source_active',
                       -- AC-ROP-017 capture census, reconciliation and linking read source documents, not actuals.
                       'capture_history_apply_internal','purchase_capture_ledger_page','purchase_capture_source_page',
                       -- AC-ROP-021 private source evidence is a read-only capture input.
                       'capture_source_evidence',
                       -- AMENDED BY 0873: the capture revision hashes source rows into a fingerprint; it feeds no actuals.
                       'capture_revision',
                       -- AMENDED BY 3174: the witness of that fingerprint names row versions only; it reads no amount.
                       'capture_revision_witness',
                       -- AMENDED BY 0882: invoice assignment reads source documents to validate and claim a placement; it returns no amount to any actuals reader.
                       'capture_assignment_claim','capture_assignment_validate','capture_assignment_row','capture_assignment_batch',
                       -- AMENDED BY 0903: an order-family placement reads the order and its invoices to check and link the family; the amounts
                       -- it reports come from capture_assigned_gl and the commitment readers, never from the documents' faces as actuals.
                       -- The stage helper reads the linked invoices' ERP status to set a captured purchase's stage; no amount.
                       'capture_assignment_family','capture_family_stage',
                       -- AMENDED BY 3253: one balance rule reads a purchase's linked ERP invoice and payment documents. Payables, the purchase list, the
                       -- home totals and the supply-risk suggestion read that rule. It states what is owed, writes nothing and never feeds actuals.
                       'supplier_open_balances',
                       -- AMENDED BY 3235: the open amount of a bill is less the linked ERP payments of its purchase; the same kind of read.
                       'payment_list_open_amounts',
                       -- AMENDED BY 3023: the scoped purchase page reads the linked ERP document view for stage dates and totals; a stable
                       -- caller-scoped read that writes nothing and never feeds actuals.
                       'purchase_list_page',
                       -- AMENDED BY 3231: the purchase state rule of payment requests asks whether a linked ERP receipt or bill exists, as the gate
                       -- reader procurement_gate_violation above does; it returns no amount to any actuals reader.
                       'payment_request_purchase_state_refusal',
                       -- AMENDED BY 3235: a payment request asks whether its net fits the approved amount of the purchase, and a linked ERP bill is one
                       -- of the live bills of that purchase. An ERP purchase takes one bill, so one function asks whether a linked bill exists. Both only
                       -- refuse.
                       -- AMENDED BY 3352: purchase_bill_sums does that read now, for payment_request_live_bill_net and for the payment ceiling above.
                       'purchase_bill_sums','payment_request_erp_one_bill_refusal',
                       -- AMENDED BY 3241: the approval asks the same about the amount. It only refuses and feeds no actuals.
                       'payment_request_assert_bill_fits',
                       -- AMENDED BY 3241: the expense account of a request without an order is named only when the purchase has no linked ERP order. It
                       -- reads whether one exists and no amount.
                       'payment_request_erp_account'))
  and not exists (select 1 from pg_views where schemaname = 'public' and definition ilike '%erp_purchase_documents%'
                    and viewname not in ('erp_purchase_documents_linked','erp_purchase_orphans','erp_purchase_orphans_all')),
  'AC-EPR-006 (re-baselined by AC-PFE-005) ERP purchases never feed actuals; only named link/commitment readers and refresh triggers touch the table');

select * from finish();
rollback;
