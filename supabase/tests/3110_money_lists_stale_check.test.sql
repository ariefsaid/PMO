-- 3110_money_lists_stale_check.test.sql (#3798). Migration under test: 3110_money_lists_stale_check.sql.
-- Seven functions replace a whole money list. Each refuses a copy that is older than the saved list, keeps the saved list, and still
-- accepts a caller that sends no opened copy (OD-SAV-1).
begin;
create extension if not exists pgtap;
select plan(45);
create function pg_temp.act_as(p text) returns void language sql as $f$ select set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true) $f$;

insert into organizations (id, name, default_currency, default_timezone) values ('31100000-0000-0000-0000-000000000001', 'Stale Org', 'IDR', 'UTC');
insert into auth.users (id, email) values ('31100000-0000-0000-0000-0000000000a1', 'ml-fin1@example.invalid'), ('31100000-0000-0000-0000-0000000000a2', 'ml-fin2@example.invalid');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('31100000-0000-0000-0000-0000000000a1', '31100000-0000-0000-0000-000000000001', 'ML Fin1', 'ml-fin1@example.invalid', 'Finance', 'active'), ('31100000-0000-0000-0000-0000000000a2', '31100000-0000-0000-0000-000000000001', 'ML Fin2', 'ml-fin2@example.invalid', 'Finance', 'active');
insert into companies (id, org_id, name, type) values ('31100000-0000-0000-0000-000000000051', '31100000-0000-0000-0000-000000000001', 'ML Client', 'Client');
insert into projects (id, org_id, name, status, contract_value, tax_treatment, tax_amount, currency, client_id) values ('31100000-0000-0000-0000-0000000000c1', '31100000-0000-0000-0000-000000000001', 'ML P', 'Ongoing Project', 100000, 'exclusive', 0, 'IDR', '31100000-0000-0000-0000-000000000051');
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) values
  ('31100000-0000-0000-0000-0000000000e1', '31100000-0000-0000-0000-000000000001', '31100000-0000-0000-0000-0000000000c1', 'L1', 'One', 'm', 100, 10), ('31100000-0000-0000-0000-0000000000e2', '31100000-0000-0000-0000-000000000001', '31100000-0000-0000-0000-0000000000c1', 'L2', 'Two', 'm', 100, 10);
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount, currency) values
  ('31100000-0000-0000-0000-0000000000f1', '31100000-0000-0000-0000-000000000001', '31100000-0000-0000-0000-0000000000c1', 'ML W1', 'Issued', 1000, 'exclusive', 0, 'IDR'), ('31100000-0000-0000-0000-0000000000f2', '31100000-0000-0000-0000-000000000001', '31100000-0000-0000-0000-0000000000c1', 'ML W2', 'Issued', 1000, 'exclusive', 0, 'IDR');
insert into work_order_lines (org_id, work_order_id, boq_item_id, quantity) values ('31100000-0000-0000-0000-000000000001', '31100000-0000-0000-0000-0000000000f1', '31100000-0000-0000-0000-0000000000e1', 50), ('31100000-0000-0000-0000-000000000001', '31100000-0000-0000-0000-0000000000f1', '31100000-0000-0000-0000-0000000000e2', 50);
insert into procurements (id, org_id, title, project_id, requested_by_id, status, total_value, approved_total_value, budget_category, currency, is_subcontract) values
  ('31100000-0000-0000-0000-000000000101', '31100000-0000-0000-0000-000000000001', 'ML draft order', '31100000-0000-0000-0000-0000000000c1', '31100000-0000-0000-0000-0000000000a1', 'Ordered', 5000, 5000, 'Subcontractors', 'IDR', true),
  ('31100000-0000-0000-0000-000000000105', '31100000-0000-0000-0000-000000000001', 'ML issued order', '31100000-0000-0000-0000-0000000000c1', '31100000-0000-0000-0000-0000000000a1', 'Ordered', 5000, 5000, 'Subcontractors', 'IDR', true),
  ('31100000-0000-0000-0000-000000000103', '31100000-0000-0000-0000-000000000001', 'ML goods', '31100000-0000-0000-0000-0000000000c1', '31100000-0000-0000-0000-0000000000a1', 'Received', 5000, 5000, 'Materials', 'IDR', false);
insert into purchase_orders (id, org_id, procurement_id, po_number, status, date, currency) values ('31100000-0000-0000-0000-000000000102', '31100000-0000-0000-0000-000000000001', '31100000-0000-0000-0000-000000000101', 'PO-ML-1', 'Draft', '2026-12-01', 'IDR'), ('31100000-0000-0000-0000-000000000104', '31100000-0000-0000-0000-000000000001', '31100000-0000-0000-0000-000000000105', 'PO-ML-2', 'Issued', '2026-12-01', 'IDR');
insert into purchase_order_lines (po_id, revision, boq_item_id, quantity, rate, unit) values ('31100000-0000-0000-0000-000000000104', 1, '31100000-0000-0000-0000-0000000000e1', 50, 10, 'm'), ('31100000-0000-0000-0000-000000000104', 1, '31100000-0000-0000-0000-0000000000e2', 50, 10, 'm');
insert into purchase_order_revisions (po_id, procurement_id, revision, status, total, issued_by, issue_basis) values ('31100000-0000-0000-0000-000000000104', '31100000-0000-0000-0000-000000000105', 1, 'Issued', 1000, '31100000-0000-0000-0000-0000000000a1', 'standard');
insert into procurement_items (id, org_id, procurement_id, name, quantity, rate) values ('31100000-0000-0000-0000-000000000111', '31100000-0000-0000-0000-000000000001', '31100000-0000-0000-0000-000000000103', 'Pipe', 10, 100), ('31100000-0000-0000-0000-000000000112', '31100000-0000-0000-0000-000000000001', '31100000-0000-0000-0000-000000000103', 'Valve', 10, 100);
insert into procurement_receipts (id, org_id, procurement_id, gr_number, status, receipt_date) values ('31100000-0000-0000-0000-000000000121', '31100000-0000-0000-0000-000000000001', '31100000-0000-0000-0000-000000000103', 'GR-ML-1', 'Complete', '2026-12-02');
insert into procurement_invoices (id, org_id, procurement_id, vi_number, status, invoice_date, amount, currency, tax_treatment, tax_amount) values ('31100000-0000-0000-0000-000000000131', '31100000-0000-0000-0000-000000000001', '31100000-0000-0000-0000-000000000103', 'VI-ML-1', 'Received', '2026-12-03', 1000, 'IDR', 'exclusive', 0);
create temp table s (k text primary key, v text);
grant all on s to authenticated;
create function pg_temp.g(p text) returns text language sql as $f$ select v from s where k = p $f$;

set local role authenticated;
select pg_temp.act_as('31100000-0000-0000-0000-0000000000a1');

-- order lines
select lives_ok($q$select set_subcontract_po_lines('31100000-0000-0000-0000-000000000102', '[{"boq_item_id":"31100000-0000-0000-0000-0000000000e1","quantity":1,"rate":10,"unit":"m"}]'::jsonb)$q$, 'order lines: a first save with no opened copy works');
insert into s select 'order lines', (select array_agg(id)::text from purchase_order_lines_masked where po_id = '31100000-0000-0000-0000-000000000102');
select pg_temp.act_as('31100000-0000-0000-0000-0000000000a2');
select set_subcontract_po_lines('31100000-0000-0000-0000-000000000102', '[{"boq_item_id":"31100000-0000-0000-0000-0000000000e1","quantity":1,"rate":10,"unit":"m"},{"boq_item_id":"31100000-0000-0000-0000-0000000000e2","quantity":2,"rate":10,"unit":"m"}]'::jsonb);
select pg_temp.act_as('31100000-0000-0000-0000-0000000000a1');
select throws_ok($q$select set_subcontract_po_lines('31100000-0000-0000-0000-000000000102', '[{"boq_item_id":"31100000-0000-0000-0000-0000000000e1","quantity":3,"rate":10,"unit":"m"}]'::jsonb, p_expected_line_ids => pg_temp.g('order lines')::uuid[])$q$, 'SAV02', null, 'order lines: a save from the older copy is refused');
select is((select count(*)::int from purchase_order_lines_masked where po_id = '31100000-0000-0000-0000-000000000102'), 2, 'order lines: the colleague''s lines are still there');
select lives_ok($q$select set_subcontract_po_lines('31100000-0000-0000-0000-000000000102', '[{"boq_item_id":"31100000-0000-0000-0000-0000000000e1","quantity":3,"rate":10,"unit":"m"}]'::jsonb, p_expected_line_ids => (select array_agg(id) from purchase_order_lines_masked where po_id = '31100000-0000-0000-0000-000000000102'))$q$, 'order lines: a save from the current copy works');
select is((select count(*)::int from purchase_order_lines_masked where po_id = '31100000-0000-0000-0000-000000000102'), 1, 'order lines: and replaces the list');
select lives_ok($q$select set_subcontract_po_lines('31100000-0000-0000-0000-000000000102', '[{"boq_item_id":"31100000-0000-0000-0000-0000000000e1","quantity":3,"rate":10,"unit":"m"}]'::jsonb)$q$, 'order lines: a caller that sends no opened copy is not checked');

-- work order acceptance
select lives_ok($q$select prepare_work_order_acceptance('31100000-0000-0000-0000-0000000000f1', '2026-12-05', false, '[{"boq_item_id":"31100000-0000-0000-0000-0000000000e1","quantity":1}]'::jsonb, p_note => 'work order acceptance')$q$, 'work order acceptance: a first save with no opened copy works');
insert into s select 'work order acceptance', (select prepared_at::text from work_order_acceptances where note = 'work order acceptance');
-- one transaction has one now(), so the colleague's later save time is set here
select pg_temp.act_as('31100000-0000-0000-0000-0000000000a2');
select prepare_work_order_acceptance('31100000-0000-0000-0000-0000000000f1', '2026-12-05', false, '[{"boq_item_id":"31100000-0000-0000-0000-0000000000e1","quantity":1},{"boq_item_id":"31100000-0000-0000-0000-0000000000e2","quantity":2}]'::jsonb, p_note => 'work order acceptance', p_acceptance_id => (select id from work_order_acceptances where note = 'work order acceptance'));
select pg_temp.act_as('31100000-0000-0000-0000-0000000000a1');
reset role;
set local session_replication_role = replica;
update work_order_acceptances set prepared_at = prepared_at + interval '1 microsecond' where note = 'work order acceptance';
set local session_replication_role = origin;
set local role authenticated;
select throws_ok($q$select prepare_work_order_acceptance('31100000-0000-0000-0000-0000000000f1', '2026-12-05', false, '[{"boq_item_id":"31100000-0000-0000-0000-0000000000e1","quantity":3}]'::jsonb, p_note => 'work order acceptance', p_acceptance_id => (select id from work_order_acceptances where note = 'work order acceptance'), p_expected_prepared_at => pg_temp.g('work order acceptance')::timestamptz)$q$, 'SAV02', null, 'work order acceptance: a save from the older copy is refused');
select is((select count(*)::int from work_order_acceptance_lines where acceptance_id = (select id from work_order_acceptances where note = 'work order acceptance')), 2, 'work order acceptance: the colleague''s lines are still there');
select lives_ok($q$select prepare_work_order_acceptance('31100000-0000-0000-0000-0000000000f1', '2026-12-05', false, '[{"boq_item_id":"31100000-0000-0000-0000-0000000000e1","quantity":3}]'::jsonb, p_note => 'work order acceptance', p_acceptance_id => (select id from work_order_acceptances where note = 'work order acceptance'), p_expected_prepared_at => (select prepared_at from work_order_acceptances where note = 'work order acceptance'))$q$, 'work order acceptance: a save from the current copy works');
select is((select count(*)::int from work_order_acceptance_lines where acceptance_id = (select id from work_order_acceptances where note = 'work order acceptance')), 1, 'work order acceptance: and replaces the list');
select lives_ok($q$select prepare_work_order_acceptance('31100000-0000-0000-0000-0000000000f1', '2026-12-05', false, '[{"boq_item_id":"31100000-0000-0000-0000-0000000000e1","quantity":3}]'::jsonb, p_note => 'work order acceptance', p_acceptance_id => (select id from work_order_acceptances where note = 'work order acceptance'))$q$, 'work order acceptance: a caller that sends no opened copy is not checked');

-- subcontract acceptance
select lives_ok($q$select prepare_subcontract_acceptance('31100000-0000-0000-0000-000000000104', '2026-12-05', '[{"boq_item_id":"31100000-0000-0000-0000-0000000000e1","quantity":1}]'::jsonb, p_note => 'subcontract acceptance')$q$, 'subcontract acceptance: a first save with no opened copy works');
insert into s select 'subcontract acceptance', (select prepared_at::text from subcontract_acceptances where note = 'subcontract acceptance');
-- one transaction has one now(), so the colleague's later save time is set here
select pg_temp.act_as('31100000-0000-0000-0000-0000000000a2');
select prepare_subcontract_acceptance('31100000-0000-0000-0000-000000000104', '2026-12-05', '[{"boq_item_id":"31100000-0000-0000-0000-0000000000e1","quantity":1},{"boq_item_id":"31100000-0000-0000-0000-0000000000e2","quantity":2}]'::jsonb, p_note => 'subcontract acceptance', p_acceptance_id => (select id from subcontract_acceptances where note = 'subcontract acceptance'));
select pg_temp.act_as('31100000-0000-0000-0000-0000000000a1');
reset role;
set local session_replication_role = replica;
update subcontract_acceptances set prepared_at = prepared_at + interval '1 microsecond' where note = 'subcontract acceptance';
set local session_replication_role = origin;
set local role authenticated;
select throws_ok($q$select prepare_subcontract_acceptance('31100000-0000-0000-0000-000000000104', '2026-12-05', '[{"boq_item_id":"31100000-0000-0000-0000-0000000000e1","quantity":3}]'::jsonb, p_note => 'subcontract acceptance', p_acceptance_id => (select id from subcontract_acceptances where note = 'subcontract acceptance'), p_expected_prepared_at => pg_temp.g('subcontract acceptance')::timestamptz)$q$, 'SAV02', null, 'subcontract acceptance: a save from the older copy is refused');
select is((select count(*)::int from subcontract_acceptance_lines where acceptance_id = (select id from subcontract_acceptances where note = 'subcontract acceptance')), 2, 'subcontract acceptance: the colleague''s lines are still there');
select lives_ok($q$select prepare_subcontract_acceptance('31100000-0000-0000-0000-000000000104', '2026-12-05', '[{"boq_item_id":"31100000-0000-0000-0000-0000000000e1","quantity":3}]'::jsonb, p_note => 'subcontract acceptance', p_acceptance_id => (select id from subcontract_acceptances where note = 'subcontract acceptance'), p_expected_prepared_at => (select prepared_at from subcontract_acceptances where note = 'subcontract acceptance'))$q$, 'subcontract acceptance: a save from the current copy works');
select is((select count(*)::int from subcontract_acceptance_lines where acceptance_id = (select id from subcontract_acceptances where note = 'subcontract acceptance')), 1, 'subcontract acceptance: and replaces the list');
select lives_ok($q$select prepare_subcontract_acceptance('31100000-0000-0000-0000-000000000104', '2026-12-05', '[{"boq_item_id":"31100000-0000-0000-0000-0000000000e1","quantity":3}]'::jsonb, p_note => 'subcontract acceptance', p_acceptance_id => (select id from subcontract_acceptances where note = 'subcontract acceptance'))$q$, 'subcontract acceptance: a caller that sends no opened copy is not checked');

-- receipt lines
select lives_ok($q$select record_receipt_match_lines('31100000-0000-0000-0000-000000000121', '[{"item_id":"31100000-0000-0000-0000-000000000111","quantity":1}]'::jsonb)$q$, 'receipt lines: a first save with no opened copy works');
insert into s select 'receipt lines', (select coalesce(jsonb_agg(jsonb_build_object('item_id', item_id, 'quantity', quantity::text)), '[]') from procurement_receipt_lines where receipt_id = '31100000-0000-0000-0000-000000000121')::text;
select pg_temp.act_as('31100000-0000-0000-0000-0000000000a2');
select count(*) from record_receipt_match_lines('31100000-0000-0000-0000-000000000121', '[{"item_id":"31100000-0000-0000-0000-000000000111","quantity":1},{"item_id":"31100000-0000-0000-0000-000000000112","quantity":2}]'::jsonb);
select pg_temp.act_as('31100000-0000-0000-0000-0000000000a1');
select throws_ok($q$select record_receipt_match_lines('31100000-0000-0000-0000-000000000121', '[{"item_id":"31100000-0000-0000-0000-000000000111","quantity":3}]'::jsonb, p_expected_lines => pg_temp.g('receipt lines')::jsonb)$q$, 'SAV02', null, 'receipt lines: a save from the older copy is refused');
select is((select count(*)::int from procurement_receipt_lines where receipt_id = '31100000-0000-0000-0000-000000000121'), 2, 'receipt lines: the colleague''s lines are still there');
select lives_ok($q$select record_receipt_match_lines('31100000-0000-0000-0000-000000000121', '[{"item_id":"31100000-0000-0000-0000-000000000111","quantity":3}]'::jsonb, p_expected_lines => (select coalesce(jsonb_agg(jsonb_build_object('item_id', item_id, 'quantity', quantity::text)), '[]') from procurement_receipt_lines where receipt_id = '31100000-0000-0000-0000-000000000121'))$q$, 'receipt lines: a save from the current copy works');
select is((select count(*)::int from procurement_receipt_lines where receipt_id = '31100000-0000-0000-0000-000000000121'), 1, 'receipt lines: and replaces the list');
select lives_ok($q$select record_receipt_match_lines('31100000-0000-0000-0000-000000000121', '[{"item_id":"31100000-0000-0000-0000-000000000111","quantity":3}]'::jsonb)$q$, 'receipt lines: a caller that sends no opened copy is not checked');
select throws_ok($q$select record_receipt_match_lines('31100000-0000-0000-0000-000000000121', '[{"item_id":"31100000-0000-0000-0000-000000000111","quantity":4}]'::jsonb, '[]')$q$, 'SAV02', null, 'receipt lines: an opened list that was empty is checked too');

-- bill lines
select lives_ok($q$select record_bill_match_lines('31100000-0000-0000-0000-000000000131', '[{"item_id":"31100000-0000-0000-0000-000000000111","quantity":1,"rate":100}]'::jsonb)$q$, 'bill lines: a first save with no opened copy works');
insert into s select 'bill lines', (select coalesce(jsonb_agg(jsonb_build_object('item_id', item_id, 'quantity', quantity::text, 'rate', rate::text)), '[]') from procurement_bill_match_lines where invoice_id = '31100000-0000-0000-0000-000000000131')::text;
select pg_temp.act_as('31100000-0000-0000-0000-0000000000a2');
select record_bill_match_lines('31100000-0000-0000-0000-000000000131', '[{"item_id":"31100000-0000-0000-0000-000000000111","quantity":1,"rate":100},{"item_id":"31100000-0000-0000-0000-000000000112","quantity":2,"rate":100}]'::jsonb) is not null;
select pg_temp.act_as('31100000-0000-0000-0000-0000000000a1');
select throws_ok($q$select record_bill_match_lines('31100000-0000-0000-0000-000000000131', '[{"item_id":"31100000-0000-0000-0000-000000000111","quantity":3,"rate":100}]'::jsonb, p_expected_lines => pg_temp.g('bill lines')::jsonb)$q$, 'SAV02', null, 'bill lines: a save from the older copy is refused');
select is((select count(*)::int from procurement_bill_match_lines where invoice_id = '31100000-0000-0000-0000-000000000131'), 2, 'bill lines: the colleague''s lines are still there');
select lives_ok($q$select record_bill_match_lines('31100000-0000-0000-0000-000000000131', '[{"item_id":"31100000-0000-0000-0000-000000000111","quantity":3,"rate":100}]'::jsonb, p_expected_lines => (select coalesce(jsonb_agg(jsonb_build_object('item_id', item_id, 'quantity', quantity::text, 'rate', rate::text)), '[]') from procurement_bill_match_lines where invoice_id = '31100000-0000-0000-0000-000000000131'))$q$, 'bill lines: a save from the current copy works');
select is((select count(*)::int from procurement_bill_match_lines where invoice_id = '31100000-0000-0000-0000-000000000131'), 1, 'bill lines: and replaces the list');
select lives_ok($q$select record_bill_match_lines('31100000-0000-0000-0000-000000000131', '[{"item_id":"31100000-0000-0000-0000-000000000111","quantity":3,"rate":100}]'::jsonb)$q$, 'bill lines: a caller that sends no opened copy is not checked');
select throws_ok($q$select record_bill_match_lines('31100000-0000-0000-0000-000000000131', '[{"item_id":"31100000-0000-0000-0000-000000000111","quantity":4,"rate":100}]'::jsonb, '[]')$q$, 'SAV02', null, 'bill lines: an opened list that was empty is checked too');

-- journal
select lives_ok($q$select save_journal_draft(null, 'fee', '2026-12-05', 'ML journal', '[{"account":"6100","debit":"1","credit":"0"},{"account":"1100","debit":"0","credit":"1"}]'::jsonb)$q$, 'journal: a first save with no opened copy works');
insert into s select 'journal', (select updated_at::text from journal_entries where id = (select id from journal_entries where memo like 'ML journal%'));
select pg_temp.act_as('31100000-0000-0000-0000-0000000000a2');
select save_journal_draft((select id from journal_entries where memo like 'ML journal%'), 'fee', '2026-12-05', 'ML journal of a colleague', '[{"account":"6100","debit":"2","credit":"0"},{"account":"1100","debit":"0","credit":"2"}]'::jsonb);
select pg_temp.act_as('31100000-0000-0000-0000-0000000000a1');
reset role;
set local session_replication_role = replica;
update journal_entries set updated_at = updated_at + interval '1 microsecond' where id = (select id from journal_entries where memo like 'ML journal%');
set local session_replication_role = origin;
set local role authenticated;
select throws_ok($q$select save_journal_draft((select id from journal_entries where memo like 'ML journal%'), 'fee', '2026-12-05', 'ML journal', '[{"account":"6100","debit":"3","credit":"0"},{"account":"1100","debit":"0","credit":"3"}]'::jsonb, p_expected_updated_at => pg_temp.g('journal')::timestamptz)$q$, 'SAV02', null, 'journal: a save from the older copy is refused');
select is((select sum(debit)::int from journal_entry_lines where journal_id = (select id from journal_entries where memo like 'ML journal%')), 2, 'journal: the colleague''s lines are still there');
select lives_ok($q$select save_journal_draft((select id from journal_entries where memo like 'ML journal%'), 'fee', '2026-12-05', 'ML journal', '[{"account":"6100","debit":"3","credit":"0"},{"account":"1100","debit":"0","credit":"3"}]'::jsonb, p_expected_updated_at => (select updated_at from journal_entries where id = (select id from journal_entries where memo like 'ML journal%')))$q$, 'journal: a save from the current copy works');
select is((select sum(debit)::int from journal_entry_lines where journal_id = (select id from journal_entries where memo like 'ML journal%')), 3, 'journal: and replaces the list');
select lives_ok($q$select save_journal_draft((select id from journal_entries where memo like 'ML journal%'), 'fee', '2026-12-05', 'ML journal', '[{"account":"6100","debit":"3","credit":"0"},{"account":"1100","debit":"0","credit":"3"}]'::jsonb)$q$, 'journal: a caller that sends no opened copy is not checked');

-- shared cost split
select lives_ok($q$select set_shared_cost_split('31100000-0000-0000-0000-0000000000c1', '[{"work_order_id":"31100000-0000-0000-0000-0000000000f1","percent":"50"},{"work_order_id":"31100000-0000-0000-0000-0000000000f2","percent":"50"}]'::jsonb)$q$, 'shared cost split: a first save with no opened copy works');
insert into s select 'shared cost split', (select coalesce(jsonb_agg(jsonb_build_object('work_order_id', work_order_id, 'percent', trim_scale(percent)::text)), '[]') from project_shared_cost_splits where project_id = '31100000-0000-0000-0000-0000000000c1')::text;
select pg_temp.act_as('31100000-0000-0000-0000-0000000000a2');
select set_shared_cost_split('31100000-0000-0000-0000-0000000000c1', '[{"work_order_id":"31100000-0000-0000-0000-0000000000f1","percent":"10"},{"work_order_id":"31100000-0000-0000-0000-0000000000f2","percent":"90"}]'::jsonb);
select pg_temp.act_as('31100000-0000-0000-0000-0000000000a1');
select throws_ok($q$select set_shared_cost_split('31100000-0000-0000-0000-0000000000c1', '[{"work_order_id":"31100000-0000-0000-0000-0000000000f1","percent":"60"},{"work_order_id":"31100000-0000-0000-0000-0000000000f2","percent":"40"}]'::jsonb, p_expected_split => pg_temp.g('shared cost split')::jsonb)$q$, 'SAV02', null, 'shared cost split: a save from the older copy is refused');
select is((select percent::int from project_shared_cost_splits where work_order_id = '31100000-0000-0000-0000-0000000000f1'), 10, 'shared cost split: the colleague''s lines are still there');
select lives_ok($q$select set_shared_cost_split('31100000-0000-0000-0000-0000000000c1', '[{"work_order_id":"31100000-0000-0000-0000-0000000000f1","percent":"60"},{"work_order_id":"31100000-0000-0000-0000-0000000000f2","percent":"40"}]'::jsonb, p_expected_split => (select coalesce(jsonb_agg(jsonb_build_object('work_order_id', work_order_id, 'percent', trim_scale(percent)::text)), '[]') from project_shared_cost_splits where project_id = '31100000-0000-0000-0000-0000000000c1'))$q$, 'shared cost split: a save from the current copy works');
select is((select percent::int from project_shared_cost_splits where work_order_id = '31100000-0000-0000-0000-0000000000f1'), 60, 'shared cost split: and replaces the list');
select lives_ok($q$select set_shared_cost_split('31100000-0000-0000-0000-0000000000c1', '[{"work_order_id":"31100000-0000-0000-0000-0000000000f1","percent":"60"},{"work_order_id":"31100000-0000-0000-0000-0000000000f2","percent":"40"}]'::jsonb)$q$, 'shared cost split: a caller that sends no opened copy is not checked');

reset role;
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in
            ('set_subcontract_po_lines', 'prepare_work_order_acceptance', 'prepare_subcontract_acceptance', 'record_bill_match_lines', 'record_receipt_match_lines', 'save_journal_draft', 'set_shared_cost_split')
            and p.prosecdef and p.prosrc like '%SAV_CHANGED%' and has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute')),
          7, 'one form of each function, with the check, for signed-in people only');
select * from finish();
rollback;
