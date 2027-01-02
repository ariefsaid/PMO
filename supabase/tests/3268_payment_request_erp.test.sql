-- 3268_payment_request_erp.test.sql. Migration under test: 3268.
-- A connected accounting system owns supplier bills: the facts that the push command carries, the link of the mirrored bill, and the release switch.
-- The release rows are turned on inside this transaction only.
-- MUTATION NOTES (break the line tagged in 3268; the named assertion must go red; restore):
--   mut:erp_facts_who ...... 'a Finance user who is not the approver is refused'
--   mut:erp_facts_admin .... 'an Admin gets the facts to send the bill again'
--   mut:erp_facts_org ...... 'an Admin of another organisation gets a missing id'
--   mut:erp_facts_state .... 'an Admin is refused before the Finance approval', 'an Admin is refused after the bill exists'
--   mut:erp_account_order .. 'with an order the bill takes the item of the order'
--   mut:erp_account_link ... 'and so it does with a linked order of the connected system'
--   mut:erp_account_purchase 'the approver gets the facts of the request, with the withheld tax of the last check'
--   mut:erp_account_owned .. 'PMO makes its own bill without an account of a connected system'
--   mut:erp_link_repeat .... 'a repeat of the same link changes nothing'
--   mut:erp_link_state ..... 'a request that does not wait for a bill is not linked'
--   mut:erp_link_purchase .. 'a bill of another purchase is not linked'
--   mut:erp_link_currency .. 'a bill in another currency is not linked'
--   mut:erp_link_total ..... 'a bill of another amount is not linked'
--   mut:erp_link_dead ...... 'a cancelled bill is not linked'
--   mut:erp_tax_vat ........ 'a request with VAT needs the input VAT account'
--   mut:erp_tax_withheld ... 'a request with withheld tax needs the account of its type'
--   mut:erp_tax_company .... 'the connection names its company'
--   mut:erp_bill_id ........ 'the id of a request is no direct bill and no direct key'
--   mut:erp_bill_linked .... 'the bill of a request is not written directly'
--   mut:erp_bill_released .. 'a request bill waits while the kind is not released'
--   mut:erp_bill_one ....... 'a purchase with a request takes no direct bill'
--   and in 3235: mut:erp_one_request and mut:erp_one_bill 'a purchase with a request takes no direct bill', mut:erp_one_linked 'a linked bill of the
--   connected system is the bill of the purchase', mut:erp_one_on_its_way 'a direct bill on its way is the bill of the purchase'
begin;
create extension if not exists pgtap;
select no_plan();

create function pg_temp.i(s text) returns uuid language sql immutable as $$ select ('32680000-0000-0000-0000-00000000' || s)::uuid $$;
create function pg_temp.act(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', case when u is null then '' else json_build_object('sub', u, 'role', 'authenticated')::text end, true) $$;
-- SQLSTATE and the code of the message, or ok.
create function pg_temp.st(q text) returns text language plpgsql as $$
begin execute q; return 'ok'; exception when others then return sqlstate || ' ' || split_part(sqlerrm, ':', 1); end $$;
create function pg_temp.facts(r text) returns text language sql as $$
  select pg_temp.st(format('select public.payment_request_erp_bill_facts(%L)', pg_temp.i(r))) $$;
-- The answer for one bill command: the code of the refusal, or ok.
create function pg_temp.bill(p_creates boolean, p_record text, p_key text, p_purchase text, p_request text default null) returns text language sql as $$
  select coalesce(split_part(public.payment_request_erp_bill_refusal(pg_temp.i('000a'), p_creates, pg_temp.i(p_record)::text, pg_temp.i(p_key)::text,
    pg_temp.i(p_purchase)::text, pg_temp.i(p_request)::text), ':', 1), 'ok') $$;
create function pg_temp.link(r text, b text) returns text language sql as $$
  select pg_temp.st(format('select public.payment_request_link_erp_bill(%L, %L)', pg_temp.i(r), pg_temp.i(b))) $$;

insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled, payment_requests_enabled) values
  (pg_temp.i('000a'), 'ERP Org', 'IDR', 'UTC', true, true), (pg_temp.i('000b'), 'ERP Other', 'IDR', 'UTC', true, true);
insert into auth.users (id, email) select pg_temp.i('00' || k), 'pre-' || k || '@example.com' from unnest(array['a1','a2','a3','a4','a5','a6','b1']) k;
insert into profiles (id, org_id, full_name, email, role, status) values
  (pg_temp.i('00a1'), pg_temp.i('000a'), 'Admin',        'pre-a1@example.com', 'Admin', 'active'),
  (pg_temp.i('00a2'), pg_temp.i('000a'), 'Approver',     'pre-a2@example.com', 'Finance', 'active'),
  (pg_temp.i('00a3'), pg_temp.i('000a'), 'Finance',      'pre-a3@example.com', 'Finance', 'active'),
  (pg_temp.i('00a4'), pg_temp.i('000a'), 'Requester',    'pre-a4@example.com', 'Engineer', 'active'),
  (pg_temp.i('00a5'), pg_temp.i('000a'), 'Engineer',     'pre-a5@example.com', 'Engineer', 'active'),
  (pg_temp.i('00a6'), pg_temp.i('000a'), 'Past checker', 'pre-a6@example.com', 'Project Manager', 'active'),
  (pg_temp.i('00b1'), pg_temp.i('000b'), 'Other Admin',  'pre-b1@example.com', 'Admin', 'active');
set local session_replication_role = replica;
insert into companies (id, org_id, name, type) values (pg_temp.i('0f01'), pg_temp.i('000a'), 'Supplier Alpha', 'Vendor');
insert into procurements (id, org_id, title, requested_by_id, status, total_value, currency, approved_by_id) values
  (pg_temp.i('0c01'), pg_temp.i('000a'), 'Pumps',  pg_temp.i('00a4'), 'Ordered', 1000, 'IDR', pg_temp.i('00a6')),
  (pg_temp.i('0c02'), pg_temp.i('000a'), 'Valves', pg_temp.i('00a4'), 'Ordered', 1000, 'IDR', pg_temp.i('00a6')),
  (pg_temp.i('0c0b'), pg_temp.i('000b'), 'Other',  pg_temp.i('00b1'), 'Ordered', 1000, 'IDR', null);
-- 1001 waits for its bill (net 100, VAT 11, withheld 2); 1002 waits too, tax in the amount and nothing withheld; 1003 still waits for approval.
insert into payment_requests (id, org_id, number, status, origin, requester_id, procurement_id, supplier_id, doc_kind, invoice_number, invoice_date, amount,
    tax_treatment, tax_amount, currency, description, handling, round, bill_state, finance_approver_id, sent_at) values
  (pg_temp.i('1001'), pg_temp.i('000a'), 'E-1', 'approved', 'native', pg_temp.i('00a4'), pg_temp.i('0c01'), pg_temp.i('0f01'), 'goods', 'INV-1', '2026-12-01', 100, 'exclusive', 11, 'IDR', 'First half of the pumps', 'normal', 2, 'to_push', pg_temp.i('00a2'), now()),
  (pg_temp.i('1002'), pg_temp.i('000a'), 'E-2', 'approved', 'native', pg_temp.i('00a1'), pg_temp.i('0c02'), pg_temp.i('0f01'), 'goods', 'INV-2', '2026-12-02', 111, 'inclusive', 11, 'IDR', 'Valves', 'normal', 1, 'to_push', pg_temp.i('00a2'), now()),
  (pg_temp.i('1003'), pg_temp.i('000a'), 'E-3', 'waiting',  'native', pg_temp.i('00a4'), pg_temp.i('0c02'), pg_temp.i('0f01'), 'goods', 'INV-3', '2026-12-03', 50, 'exclusive', 0, 'IDR', 'More valves', 'normal', 1, null, null, now());
insert into payment_request_steps (org_id, request_id, round, step, status, decided_by, decided_at, tax_type, tax_amount) values
  (pg_temp.i('000a'), pg_temp.i('1001'), 1, 'tax', 'done', pg_temp.i('00a6'), now(), 'pph4_2', 9),
  (pg_temp.i('000a'), pg_temp.i('1001'), 2, 'tax', 'done', pg_temp.i('00a6'), now(), 'pph23', 2),
  (pg_temp.i('000a'), pg_temp.i('1001'), 2, 'finance', 'done', pg_temp.i('00a2'), now(), null, null);
insert into payment_request_readers (org_id, request_id, user_id, reason) values
  (pg_temp.i('000a'), pg_temp.i('1001'), pg_temp.i('00a4'), 'requester'), (pg_temp.i('000a'), pg_temp.i('1001'), pg_temp.i('00a6'), 'decider');
insert into external_domain_ownership (org_id, external_tier, domain) values (pg_temp.i('000a'), 'erpnext', 'procurement');
insert into external_org_bindings (org_id, external_tier, site_url, secret_ref, config) values (pg_temp.i('000a'), 'erpnext', 'https://erp.example.com', 'test', '{"company": "Demo Company"}');
update organizations set input_vat_account = 'Input VAT - DC', pph23_payable_account = 'PPh 23 - DC' where id = pg_temp.i('000a');
-- Mirrored bills: amount is the total before the withheld tax, as the mirror stores it.
insert into procurement_invoices (id, org_id, procurement_id, status, amount, currency, tax_treatment, tax_amount, withheld_amount, erp_docstatus, erp_cancelled_at) values
  (pg_temp.i('0e01'), pg_temp.i('000a'), pg_temp.i('0c01'), 'Received', 111, 'IDR', 'inclusive', 11, 2, 1, null),
  (pg_temp.i('0e02'), pg_temp.i('000a'), pg_temp.i('0c02'), 'Received', 111, 'IDR', 'inclusive', 11, 2, 1, null),
  (pg_temp.i('0e03'), pg_temp.i('000a'), pg_temp.i('0c01'), 'Received', 111, 'USD', 'inclusive', 11, 2, 1, null),
  (pg_temp.i('0e04'), pg_temp.i('000a'), pg_temp.i('0c01'), 'Received', 1000, 'IDR', 'inclusive', 11, 2, 1, null),
  (pg_temp.i('0e05'), pg_temp.i('000a'), pg_temp.i('0c01'), 'Received', 111, 'IDR', 'inclusive', 11, 0, 1, null),
  (pg_temp.i('0e06'), pg_temp.i('000a'), pg_temp.i('0c01'), 'Received', 111, 'IDR', 'inclusive', 11, 2, 2, now()),
  (pg_temp.i('0e07'), pg_temp.i('000a'), pg_temp.i('0c01'), 'Received', 111, 'IDR', 'inclusive', 11, 2, 1, null),
  (pg_temp.i('0e08'), pg_temp.i('000a'), pg_temp.i('0c02'), 'Received', 111, 'IDR', 'inclusive', 11, 0, 1, null),
  (pg_temp.i('0e0b'), pg_temp.i('000b'), pg_temp.i('0c0b'), 'Received', 111, 'IDR', 'inclusive', 11, 2, 1, null);
set local session_replication_role = origin;

-- ── operator_set_payment_request_erp_ready ─────────────────────────────────────────────────────────
select pg_temp.act(pg_temp.i('00a2'));
set local role authenticated;
select is(pg_temp.facts('1001'), 'P0001 PR_ERP_OWNED', 'while the ERP kind is not released nobody creates a bill');
select is(pg_temp.st('select public.operator_set_payment_request_erp_ready(''erpnext'', true)'), '42501 permission denied for function operator_set_payment_request_erp_ready', 'a signed-in person cannot release an ERP kind');
reset role;
select pg_temp.act(null);
set local role service_role;
select is(pg_temp.st('select public.operator_set_payment_request_erp_ready(''sap'', true)'), '23514 unknown ERP kind or answer', 'another kind is refused');
select is(pg_temp.st('select public.operator_set_payment_request_erp_ready(null, true)'), '23514 unknown ERP kind or answer', 'a missing kind is refused');
select is(pg_temp.st('select public.operator_set_payment_request_erp_ready(''odoo'', null)'), '23514 unknown ERP kind or answer', 'a missing answer is refused');
select is(pg_temp.st('select public.operator_set_payment_request_erp_ready(''erpnext'', true)'), 'ok', 'the service role releases a kind');
reset role;
select is((select string_agg(kind || ' ' || ready || ' ' || (proved_at is not null), ', ' order by kind) from payment_request_erp_release), 'erpnext true true, odoo false false', 'one kind is released, with the time of its proof');
select public.operator_set_payment_request_erp_ready('erpnext', false);
select is((select ready || ' ' || (proved_at is not null) from payment_request_erp_release where kind = 'erpnext'), 'false false', 'a release can be taken back');
select public.operator_set_payment_request_erp_ready('erpnext', true);

-- ── payment_request_erp_bill_facts ─────────────────────────────────────────────────────────────────
select pg_temp.act(pg_temp.i('00a2'));
set local role authenticated;
select is(public.payment_request_erp_bill_facts(pg_temp.i('1001')), jsonb_build_object('request_id', pg_temp.i('1001'), 'procurement_id', pg_temp.i('0c01'), 'amount', 100.00,
  'tax_treatment', 'exclusive', 'tax_amount', 11.00, 'withheld_type', 'pph23', 'withheld_amount', 2.00, 'invoice_number', 'INV-1', 'invoice_date', '2026-12-01', 'currency', 'IDR',
  'description', 'First half of the pumps', 'expense_account', null), 'the approver gets the facts of the request, with the withheld tax of the last check');
select is(public.payment_request_erp_bill_facts(pg_temp.i('1002')) - array['request_id', 'procurement_id', 'description', 'invoice_number', 'invoice_date', 'currency'],
  '{"amount": 111.00, "tax_treatment": "inclusive", "tax_amount": 11.00, "withheld_type": null, "withheld_amount": 0, "expense_account": null}'::jsonb, 'a request without a tax check withholds nothing');
select pg_temp.act(pg_temp.i('00a1'));
select is(pg_temp.facts('1001'), 'ok', 'an Admin gets the facts to send the bill again');
select is(pg_temp.facts('1002'), 'ok', 'an Admin who is the requester may send it again too');
select is(pg_temp.facts('1003'), '23514 PR_BAD_STATE', 'an Admin is refused before the Finance approval');
-- The tax settings that the connected system needs are asked with the facts.
reset role;
update organizations set input_vat_account = null where id = pg_temp.i('000a');
select is(pg_temp.facts('1001') || ', ' || pg_temp.facts('1002'), '23514 PR_ERP_TAX_SETUP, 23514 PR_ERP_TAX_SETUP', 'a request with VAT needs the input VAT account');
update payment_requests set tax_amount = 0 where id = pg_temp.i('1002');
select is(pg_temp.facts('1002'), 'ok', 'a request without a tax needs no tax account');
update payment_requests set tax_amount = 11 where id = pg_temp.i('1002');
update organizations set input_vat_account = 'Input VAT - DC', pph23_payable_account = null, pph4_2_payable_account = 'PPh 4(2) - DC' where id = pg_temp.i('000a');
select is(pg_temp.facts('1001') || ', ' || pg_temp.facts('1002'), '23514 PR_ERP_TAX_SETUP, ok', 'a request with withheld tax needs the account of its type');
update organizations set pph23_payable_account = 'PPh 23 - DC' where id = pg_temp.i('000a');
update external_org_bindings set config = '{}' where org_id = pg_temp.i('000a');
select is(pg_temp.facts('1001'), '23514 PR_ERP_TAX_SETUP', 'the connection names its company');
update external_org_bindings set config = '{"company": "Demo Company"}' where org_id = pg_temp.i('000a');
set local role authenticated;
select pg_temp.act(pg_temp.i('00a3'));
select is(pg_temp.facts('1001'), '42501 PR_NOT_HOLDER', 'a Finance user who is not the approver is refused');
select pg_temp.act(pg_temp.i('00a4'));
select is(pg_temp.facts('1001'), '42501 PR_NOT_HOLDER', 'the requester is refused');
select pg_temp.act(pg_temp.i('00a6'));
select is(pg_temp.facts('1001'), '42501 PR_NOT_HOLDER', 'a past checker is refused');
select pg_temp.act(pg_temp.i('00a5'));
select is(pg_temp.facts('1001'), 'P0002 payment request not found', 'a person who may not read the request gets a missing id');
select is(pg_temp.facts('ffff'), 'P0002 payment request not found', 'a missing id answers the same');
reset role;
update payment_requests set finance_approver_id = pg_temp.i('00b1') where id = pg_temp.i('1002');
select pg_temp.act(pg_temp.i('00b1'));
set local role authenticated;
select is(pg_temp.facts('1001') || ', ' || pg_temp.facts('1002'), 'P0002 payment request not found, P0002 payment request not found', 'an Admin of another organisation gets a missing id');
reset role;
update payment_requests set finance_approver_id = pg_temp.i('00a2') where id = pg_temp.i('1002');

-- The purchase that a request made itself has no item of the connected system, so its bill goes to the account of the budget category.
create function pg_temp.account() returns text language plpgsql as $$
begin return coalesce(public.payment_request_erp_bill_facts(pg_temp.i('1002')) ->> 'expense_account', 'none'); exception when others then return sqlstate || ' ' || split_part(sqlerrm, ':', 1); end $$;
update payment_requests set purchase_made_by_request = true, budget_category = 'Materials' where id = pg_temp.i('1002');
select pg_temp.act(pg_temp.i('00a2'));
select is(pg_temp.account(), '23514 PR_ERP_NO_ACCOUNT', 'no bill is made while the category has no account');
insert into budget_category_account_map (org_id, category, erp_account, is_push_target) values (pg_temp.i('000a'), 'Materials', 'Materials account', true);
select is(pg_temp.account(), 'Materials account', 'the bill of a request without an order names the push account of the category');
set local session_replication_role = replica;
insert into purchase_orders (id, org_id, procurement_id, currency) values (pg_temp.i('0d02'), pg_temp.i('000a'), pg_temp.i('0c02'), 'IDR');
set local session_replication_role = origin;
select is(pg_temp.account(), 'none', 'with an order the bill takes the item of the order');
delete from purchase_orders where id = pg_temp.i('0d02');
set local session_replication_role = replica;
insert into erp_purchase_documents (id, org_id, erp_doctype, erp_name, erp_docstatus, erp_modified) values (pg_temp.i('0d03'), pg_temp.i('000a'), 'Purchase Order', 'PO-1', 1, '2026-12-01');
insert into procurement_erp_links (org_id, procurement_id, erp_purchase_document_id) values (pg_temp.i('000a'), pg_temp.i('0c02'), pg_temp.i('0d03'));
set local session_replication_role = origin;
select is(pg_temp.account(), 'none', 'and so it does with a linked order of the connected system');
delete from procurement_erp_links where erp_purchase_document_id = pg_temp.i('0d03');
update external_domain_ownership set domain = 'companies' where org_id = pg_temp.i('000a');
select is(pg_temp.account(), 'none', 'PMO makes its own bill without an account of a connected system');
update external_domain_ownership set domain = 'procurement' where org_id = pg_temp.i('000a');
update payment_requests set purchase_made_by_request = false where id = pg_temp.i('1002');
-- ── payment_request_erp_bill_refusal ───────────────────────────────────────────────────────────────
-- 0c03 has no request and two bills of its own; 0c04 has an approved request whose bill 0e41 exists, and a cancelled one; 0c05 is empty.
set local session_replication_role = replica;
insert into procurements (id, org_id, title, requested_by_id, status, total_value, currency, approved_by_id) select
  pg_temp.i(k), pg_temp.i('000a'), k, pg_temp.i('00a4'), 'Ordered', 1000, 'IDR', pg_temp.i('00a6') from unnest(array['0c03', '0c04', '0c05']) k;
insert into procurement_invoices (id, org_id, procurement_id, status, amount, currency, tax_treatment, tax_amount, withheld_amount, erp_docstatus) values
  (pg_temp.i('0e31'), pg_temp.i('000a'), pg_temp.i('0c03'), 'Received', 10, 'IDR', 'inclusive', 0, 0, 1),
  (pg_temp.i('0e41'), pg_temp.i('000a'), pg_temp.i('0c04'), 'Received', 10, 'IDR', 'inclusive', 0, 0, 1);
insert into payment_requests (id, org_id, number, status, origin, requester_id, procurement_id, supplier_id, doc_kind, invoice_number, invoice_date, amount, tax_treatment, tax_amount, currency, description, handling, round, bill_state, bill_id, finance_approver_id, sent_at) values
  (pg_temp.i('1004'), pg_temp.i('000a'), 'E-4', 'approved', 'native', pg_temp.i('00a4'), pg_temp.i('0c04'), pg_temp.i('0f01'), 'goods', 'INV-4', '2026-12-04', 10, 'inclusive', 0, 'IDR', 'Gaskets', 'normal', 1, 'done', pg_temp.i('0e41'), pg_temp.i('00a2'), now());
update procurement_invoices set payment_request_id = pg_temp.i('1004') where id = pg_temp.i('0e41');
set local session_replication_role = origin;
set local role authenticated;
select is(pg_temp.st($q$ select pg_temp.bill(true, '2001', '2001', '0c05') $q$), '42501 permission denied for function payment_request_erp_bill_refusal', 'a signed-in person does not ask for the dispatch');
reset role;
set local role service_role;
select is(pg_temp.bill(true, '2001', '2001', '0c05'), 'ok', 'a direct bill on a purchase without a request goes on');
select is(pg_temp.bill(true, '2001', '2001', '0c03'), 'ok', 'a purchase without a request may still be billed in parts');
select is(pg_temp.bill(false, '0e31', '2001', '0c03'), 'ok', 'a direct bill may be changed');
select is(pg_temp.bill(true, '1001', '2001', '0c05') || ' ' || pg_temp.bill(true, '2001', '1003', '0c05') || ' ' || pg_temp.bill(false, '1001', '2001', '0c05'), 'PR_BILL_LINKED PR_BILL_LINKED PR_BILL_LINKED', 'the id of a request is no direct bill and no direct key');
select is(pg_temp.bill(false, '0e41', '2001', '0c04') || ' ' || pg_temp.bill(true, '0e41', '2001', '0c04'), 'PR_BILL_LINKED PR_BILL_LINKED', 'the bill of a request is not written directly');
select is(pg_temp.bill(true, '2001', '2001', '0c04') || ' ' || pg_temp.bill(true, '2001', '2001', '0c01'), 'PR_ERP_ONE_BILL PR_ERP_ONE_BILL', 'a purchase with a request takes no direct bill');
select is(public.payment_request_erp_bill_refusal(pg_temp.i('000a'), true, 'not an id', 'a key', pg_temp.i('0c05')::text, null), null, 'a text that is no id names no request');
-- A request that waits with another one on its purchase, and a request with a purchase that has a bill.
select is(pg_temp.bill(true, '1002', '1002', '0c02', '1002'), 'PR_ERP_ONE_BILL', 'a request bill is one bill too');
reset role;
set local session_replication_role = replica;
update payment_requests set status = 'draft' where id = pg_temp.i('1003');
update procurement_invoices set procurement_id = pg_temp.i('0c03') where procurement_id = pg_temp.i('0c02');
set local session_replication_role = origin;
select is(pg_temp.bill(true, '1002', '1002', '0c02', '1002'), 'ok', 'the bill of the only request goes on');
-- A direct bill that is on its way to the connected system counts for a request, and a refused one does not.
set local session_replication_role = replica;
insert into external_command_outbox (org_id, domain, pmo_record_id, idempotency_key, external_tier, operation, state, payload) values
  (pg_temp.i('000a'), 'procurement', pg_temp.i('2001')::text, 'direct-bill-key-1', 'erpnext', 'create', 'pending', jsonb_build_object('erp_doc_kind', 'purchase-invoice', 'procurementId', pg_temp.i('0c02')));
select is(pg_temp.bill(true, '1002', '1002', '0c02', '1002'), 'PR_ERP_ONE_BILL', 'a direct bill on its way is the bill of the purchase');
update external_command_outbox set state = 'failed' where idempotency_key = 'direct-bill-key-1';
select is(pg_temp.bill(true, '1002', '1002', '0c02', '1002'), 'ok', 'a direct bill that failed is not');
update external_command_outbox set state = 'pending', pmo_record_id = pg_temp.i('1002')::text where idempotency_key = 'direct-bill-key-1';
select is(pg_temp.bill(true, '1002', '1002', '0c02', '1002'), 'ok', 'the stored command of the request itself is not another bill');
delete from external_command_outbox where idempotency_key = 'direct-bill-key-1';
-- So does a bill that was made in the connected system and linked to the purchase.
insert into erp_purchase_documents (id, org_id, erp_doctype, erp_name, erp_docstatus, erp_modified) values (pg_temp.i('7001'), pg_temp.i('000a'), 'Purchase Invoice', 'PINV-7', 1, '2026-12-01');
insert into procurement_erp_links (org_id, procurement_id, erp_purchase_document_id) values (pg_temp.i('000a'), pg_temp.i('0c02'), pg_temp.i('7001'));
select is(pg_temp.bill(true, '1002', '1002', '0c02', '1002'), 'PR_ERP_ONE_BILL', 'a linked bill of the connected system is the bill of the purchase');
delete from procurement_erp_links where erp_purchase_document_id = pg_temp.i('7001');
delete from erp_purchase_documents where id = pg_temp.i('7001');
update payment_request_erp_release set ready = false where kind = 'erpnext';
select is(pg_temp.bill(true, '1002', '1002', '0c02', '1002'), 'PR_ERP_OWNED', 'a request bill waits while the kind is not released');
select is(pg_temp.bill(true, '2001', '2001', '0c05'), 'ok', 'a direct bill does not ask for the release');
update payment_request_erp_release set ready = true where kind = 'erpnext';
update payment_requests set status = 'waiting' where id = pg_temp.i('1003');
update procurement_invoices set procurement_id = pg_temp.i('0c02') where id in (pg_temp.i('0e02'), pg_temp.i('0e08'));
delete from payment_requests where id = pg_temp.i('1004');
delete from procurement_invoices where id = pg_temp.i('0e41');
set local session_replication_role = origin;

-- ── payment_request_link_erp_bill ──────────────────────────────────────────────────────────────────
select pg_temp.act(null);
set local role service_role;
-- The dispatch writes who pressed it, as the service role.
insert into payment_request_events (org_id, request_id, kind, actor_id, data)
  select pg_temp.i('000a'), pg_temp.i('1001'), k, pg_temp.i('00a1'), '{}' from unnest(array['bill_sent', 'bill_sent_again']) k;
select is((select count(*)::int from payment_request_events where org_id = pg_temp.i('000a') and request_id = pg_temp.i('1001') and actor_id = pg_temp.i('00a1')
  and kind like 'bill_sent%'), 2, 'the history names the person who sent the bill and who sent it again');
select is(pg_temp.link('ffff', '0e01'), 'P0002 payment request not found', 'an unknown request is a missing id');
select is(pg_temp.link('1001', 'ffff'), '23514 PR_BILL_MISMATCH', 'an unknown bill is not linked');
select is(pg_temp.link('1003', '0e02'), '23514 PR_BAD_STATE', 'a request that does not wait for a bill is not linked');
select is(pg_temp.link('1001', '0e02'), '23514 PR_BILL_MISMATCH', 'a bill of another purchase is not linked');
select is(pg_temp.link('1001', '0e0b'), '23514 PR_BILL_MISMATCH', 'a bill of another organisation is not linked');
select is(pg_temp.link('1001', '0e03'), '23514 PR_BILL_MISMATCH', 'a bill in another currency is not linked');
select is(pg_temp.link('1001', '0e04'), '23514 PR_BILL_MISMATCH', 'a bill of another amount is not linked');
select is(pg_temp.link('1001', '0e05'), '23514 PR_BILL_MISMATCH', 'a bill without the withheld tax of the request is not linked');
select is(pg_temp.link('1001', '0e06'), '23514 PR_BILL_MISMATCH', 'a cancelled bill is not linked');
reset role;
select is((select count(*)::int from procurement_invoices where payment_request_id is not null), 0, 'a refusal links nothing');
select is((select count(*)::int from payment_requests where bill_id is not null or bill_state = 'done'), 0, 'and leaves each request as it was');
set local role service_role;
select is(pg_temp.link('1001', '0e01'), 'ok', 'the bill of the request is linked');
reset role;
select is((select bill_id::text || ' ' || bill_state || ' ' || status from payment_requests where id = pg_temp.i('1001')), pg_temp.i('0e01') || ' done approved', 'the request names its bill and waits no longer');
select is((select payment_request_id from procurement_invoices where id = pg_temp.i('0e01')), pg_temp.i('1001'), 'the bill names its request');
select is((select count(*)::int from payment_request_events where request_id = pg_temp.i('1001') and kind = 'bill_linked' and data ->> 'bill_id' = pg_temp.i('0e01')::text), 1, 'the history records the link');
create temp table before_repeat as select to_jsonb(r) as r, (select to_jsonb(i) from procurement_invoices i where i.id = r.bill_id) as i from payment_requests r where r.id = pg_temp.i('1001');
set local role service_role;
select is(pg_temp.link('1001', '0e01'), 'ok', 'the same link may be asked again');
reset role;
select is((select to_jsonb(r) from payment_requests r where r.id = pg_temp.i('1001')), (select r from before_repeat), 'a repeat of the same link changes nothing');
select is((select to_jsonb(i) from procurement_invoices i where i.id = pg_temp.i('0e01')), (select i from before_repeat), 'and leaves the bill as it was');
select is((select count(*)::int from payment_request_events where request_id = pg_temp.i('1001') and kind = 'bill_linked'), 1, 'and writes no second event');
set local role service_role;
select is(pg_temp.link('1001', '0e07'), '23514 PR_BAD_STATE', 'a request takes no second bill');
select is(pg_temp.link('1002', '0e01'), '23514 PR_BILL_MISMATCH', 'a bill of one request is not given to another');
select is(pg_temp.link('1002', '0e08'), 'ok', 'an amount that includes its tax is compared with the same total');
reset role;
select pg_temp.act(pg_temp.i('00a1'));
set local role authenticated;
select is(pg_temp.facts('1001'), '23514 PR_BAD_STATE', 'an Admin is refused after the bill exists');
select is(pg_temp.st(format('select public.payment_request_link_erp_bill(%L, %L)', pg_temp.i('1001'), pg_temp.i('0e01'))), '42501 permission denied for function payment_request_link_erp_bill', 'a signed-in person cannot link a bill');
reset role;

select * from finish();
rollback;
