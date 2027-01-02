-- 3241_payment_request_decide.test.sql. Migration under test: 3241.
-- A request is checked, returned, approved and turned into exactly one bill. Two people decide, the requester never does, and the approved amount holds.
-- MUTATION NOTES (break the line tagged in 3241; an assertion of the named section must go red; restore):
--   who decides ...... mut:pr_decide_on, pr_self, pr_decide_state, pr_holder
--   the page ......... mut:pr_decide_seen, pr_seen_purchase, pr_seen_decider
--   the normal route . mut:pr_both_checks, pr_check_off, pr_return_comment, pr_tax_pair, pr_no_tax_number, pr_finance_last
--   the one bill ..... mut:pr_one_bill, pr_missing_document, pr_needs_supplier, pr_second_person, pr_gate, pr_currency, pr_subcontract, pr_inv6_approval, pr_inv6_amount, pr_decide_closed,
--                      pr_bill_supplier, pr_decide_duplicate, pr_approves_purchase
--   return ........... mut:pr_facts_reopen, pr_facts_tax_file
--   received ......... mut:pr_received_live, pr_skip_setting, pr_skip_approved, pr_skip_bills, pr_skip_requests, pr_skip_again, pr_skip_finance, pr_project_first
--   match lines ...... mut:pr_lines_state, pr_lines_holder, pr_lines_match_off, pr_lines_item, pr_lines_changed
--   take over ........ mut:pr_take_role, pr_take_state, pr_take_active, pr_take_steps
--   link order ....... mut:pr_link_role, pr_link_state, pr_link_org, pr_link_mismatch, pr_link_approved, pr_link_erp_one (the approval asks the same with pr_decide_erp_one), pr_link_facts. mut:cancel_used_purchase, cancel_other_request (3235): 'link and cancel: ...'
--   similar bills .... mut:pr_similar_viewer
--   prices ........... mut:pr_order_prices, pr_lines_prices. pr_order_own: 'the order comparison leaves the own bill out'
--   the send ......... mut:pr_send_no_approver: 'a request that nobody can decide is refused' (3235). mut:pr_may_decide: 'the detail names the step that the caller may decide' (3269)
-- mut:pr_lock_purchase is proved by scripts/test-payment-request-concurrency.sh.
begin;
create extension if not exists pgtap;
select no_plan();
\ir 3240_payment_request_fixture.inc
create function pg_temp.events(k text) returns text language sql as $$ select string_agg(e.kind, ', ' order by e.at, e.kind) from payment_request_events e where e.request_id = pg_temp.i(k) $$;
create function pg_temp.bills(k text) returns int language sql as $$ select count(*)::int from procurement_invoices where payment_request_id = pg_temp.i(k) $$;
create function pg_temp.linkq(k text, p text) returns text language sql as $$ select format('select payment_request_link_order(%L, %L) ->> ''previous_purchase''', pg_temp.i(k), pg_temp.i(p)) $$;

-- ── who decides ────────────────────────────────────────────────────────────────────────────────────
do $$ begin perform pg_temp.purchase('p1'), pg_temp.request('r1', 'p1'); end $$;
select is((select string_agg(k || ' ' || pg_temp.try(k, pg_temp.decide('r1', 'project')), ', ' order by k) from unnest(array['ad', 'ex', 'pm', 'pm2', 'f1']) k),
  'ad waiting, ex waiting, f1 42501 PR_NOT_HOLDER, pm waiting, pm2 P0002 step not found', 'who decides: the approvers of the project, or an Admin');
select is((select string_agg(k || ' ' || pg_temp.try(k, pg_temp.decide('r1', 'project')), ', ' order by k) from unnest(array['e2', 'en', 'fu', 'fx', 'oa', 'of', 'pa']) k),
  'e2 P0002 step not found, en 42501 PR_SELF, fu 42501 LIGHT_ACCOUNT, fx 42501 INACTIVE, oa P0002 step not found, of P0002 step not found, pa P0002 step not found', 'who decides: nobody else');
update organizations set payment_requests_enabled = false where id = pg_temp.i('org');
select is(pg_temp.try('pm', pg_temp.decide('r1', 'project')), 'P0001 PR_OFF', 'who decides: nobody while payment requests are off');
update organizations set payment_requests_enabled = true where id = pg_temp.i('org');
select is(pg_temp.try('pm', pg_temp.decide('r1', 'project', 'maybe')), '22023 unknown decision', 'who decides: a decision is approve or return');
select is(pg_temp.try('pm', format('update payment_request_steps set status = ''done'' where request_id = %L', pg_temp.i('r1'))), '42501 permission denied for table payment_request_steps', 'who decides: nobody writes a step directly');
select is(pg_temp.try('f1', format('update payment_requests set status = ''approved'' where id = %L', pg_temp.i('r1'))), '42501 permission denied for table payment_requests', 'who decides: nobody writes a request directly');
-- A holder who lost the role is refused although the step still names them. A person named on the job but without the level holds nothing.
update profiles set role = 'Engineer' where id = pg_temp.i('ex');
select is(pg_temp.try('ex', pg_temp.decide('r1', 'project')), '42501 PR_NOT_HOLDER', 'who decides: a holder who lost the role is refused');
update profiles set role = 'Executive' where id = pg_temp.i('ex');
-- The Admin on the project step leaves an audit event; on another step the Admin is no holder.
do $$ begin perform pg_temp.purchase('p2'), pg_temp.request('r2', 'p2'), pg_temp.ask('ad', pg_temp.decide('r2', 'project')); end $$;
select is((select count(*)::int from audit_events where action = 'payment_request.break_glass' and entity_id = pg_temp.i('r2') and actor_id = pg_temp.i('ad')), 1, 'who decides: the Admin on the project step leaves an audit event');
select is(pg_temp.try('ad', pg_temp.decide('r2', 'documents')), '42501 PR_NOT_HOLDER', 'who decides: the Admin does not take another step');

-- The holders of today decide. A manager who left the project reads the request no more (3245). The list on the step is for the notices and for reading.
do $$ begin perform pg_temp.purchase('p20', '{"approver":"ex"}'), pg_temp.request('r20', 'p20'); end $$;
delete from spend_approvers where profile_id = pg_temp.i('pm');
update projects set project_manager_id = pg_temp.i('pm2') where id = pg_temp.i('prj');
select is((select string_agg(k || ' ' || pg_temp.try(k, pg_temp.decide('r20', 'project')), ', ' order by k) from unnest(array['pm', 'pm2']) k), 'pm P0002 step not found, pm2 waiting', 'who decides: the new project manager, and not the one before');
select is((select string_agg(k || ' ' || pg_temp.try(k, format('select (payment_request_detail(%L) #>> ''{may,decide_step_id}'' is not null)::text', pg_temp.i('r20'))), ', ' order by k) from unnest(array['pm', 'pm2']) k), 'pm P0002 payment request not found, pm2 true', 'who decides: the page says the same');
update projects set project_manager_id = pg_temp.i('pm') where id = pg_temp.i('prj');
insert into spend_approvers (org_id, project_id, profile_id) values (pg_temp.i('org'), pg_temp.i('prj'), pg_temp.i('pm'));
update profiles set role = 'Project Manager' where id = pg_temp.i('f1');
select is(pg_temp.try('f1', pg_temp.decide('r2', 'documents')), '42501 PR_NOT_HOLDER', 'who decides: a person who moved to another job role does not');
update profiles set role = 'Finance' where id = pg_temp.i('f1');

-- ── a decision belongs to the page ─────────────────────────────────────────────────────────────────
-- What the page of this person names for a waiting step, and the decision that carries it.
create function pg_temp.page(u text, k text, s text) returns text language sql as $$
  select nullif(pg_temp.try(u, format('select x ->> ''seen'' from jsonb_array_elements(payment_request_detail(%L) -> ''steps'') x where x ->> ''step'' = %L and x ->> ''status'' = ''waiting''', pg_temp.i(k), s)), 'ok') $$;
create function pg_temp.decide_seen(k text, s text, p_seen text, d text default 'approve', c text default null) returns text language sql as $$
  select format('select payment_request_decide(%L, %L, %L, %L) ->> ''status''', (select x.id from payment_request_steps x where x.request_id = pg_temp.i(k) and x.step = s and x.status = 'waiting'), d, p_seen, c) $$;
create temp table page (k text primary key, seen text);
select is((select string_agg(k || ' ' || (pg_temp.page(k, 'r20', 'project') is not null), ', ' order by k) from unnest(array['ad', 'en', 'ex', 'pm']) k), 'ad true, en false, ex true, pm true', 'page: a waiting step names what was seen, to the people who may decide it');
insert into page values ('first', pg_temp.page('pm', 'r20', 'project'));
select is(pg_temp.try('pm', pg_temp.decide_seen('r20', 'project', (select seen from page))), 'waiting', 'page: a decision on the values of the page is stored');
select is(pg_temp.try('pm', pg_temp.decide_seen('r20', 'project', null)), '23514 PR_CHANGED', 'page: a decision names what was seen');
update payment_requests set amount = 101 where id = pg_temp.i('r20');
select is(pg_temp.try('pm', pg_temp.decide_seen('r20', 'project', (select seen from page))) || ', ' || pg_temp.try('pm', pg_temp.decide_seen('r20', 'project', (select seen from page), 'return', 'Too much')), '23514 PR_CHANGED, 23514 PR_CHANGED', 'page: another amount refuses an approval and a return');
select is(pg_temp.try('pm', pg_temp.decide_seen('r20', 'project', pg_temp.page('pm', 'r20', 'project'))), 'waiting', 'page: the request that is read again is decided');
update payment_requests set amount = 100 where id = pg_temp.i('r20');
-- The purchase behind the project step and the fast track step: approved total, supplier and status.
create function pg_temp.purchase_moves(k text, p text, u text, s text, change text) returns text language plpgsql as $$
declare q text := pg_temp.decide_seen(k, s, pg_temp.page(u, k, s)); v text;
begin
  begin
    set local session_replication_role = replica;
    execute format('update procurements set %s where id = %L', change, pg_temp.i(p));
    set local session_replication_role = origin;
    v := pg_temp.ask(u, q);
    raise exception 'undo' using errcode = 'UNDO0';
  exception when sqlstate 'UNDO0' then return v; end;
end $$;
do $$ begin perform pg_temp.purchase('p21'), pg_temp.request('r21', 'p21', '{"handling":"fast_track"}'); end $$;
select is(pg_temp.purchase_moves(k, 'p' || right(k, 2), 'ex', s, c), '23514 PR_CHANGED', format('page: %s refuses the %s decision', c, s)) from (values ('r20', 'project'), ('r21', 'fast_track')) v(k, s)
  cross join unnest(array['approved_total_value = 2000', format('vendor_id = %L', pg_temp.i('sup2')), 'status = ''Ordered''']) c order by k, c;
select is(pg_temp.purchase_moves('r2', 'p2', 'f1', 'documents', 'status = ''Ordered'''), 'waiting', 'page: a purchase that moves on does not refuse the documents check');
-- A check that waited through a return and a new amount is the same step with other values.
do $$ begin perform pg_temp.purchase('p22'), pg_temp.request('r22', 'p22'), pg_temp.ask('pm', pg_temp.decide('r22', 'project')); end $$;
insert into page values ('tax', pg_temp.page('f2', 'r22', 'tax')), ('tax step', (select id::text from payment_request_steps where request_id = pg_temp.i('r22') and step = 'tax'));
do $$ begin perform pg_temp.ask('f1', pg_temp.decide('r22', 'documents', 'return', 'Wrong amount')); update payment_requests set amount = 900 where id = pg_temp.i('r22'); perform pg_temp.resend('r22'), pg_temp.ask('pm', pg_temp.decide('r22', 'project')); end $$;
select is((select id::text from payment_request_steps where request_id = pg_temp.i('r22') and step = 'tax' and status = 'waiting'), (select seen from page where k = 'tax step'), 'page: a check that waited keeps its step after a new amount');
select is(pg_temp.ask('f2', pg_temp.decide_seen('r22', 'tax', (select seen from page where k = 'tax'))) || ' ' || pg_temp.steps('r22'), '23514 PR_CHANGED project done, documents waiting, tax waiting', 'page: and the page with the old amount decides nothing');

-- ── the normal route ───────────────────────────────────────────────────────────────────────────────
select is(pg_temp.steps('r1'), 'project waiting', 'route: the project approval is first');
select is(pg_temp.ask('pm', replace(pg_temp.decide('r1', 'project'), '->> ''status''', '-> ''opened_steps''')),
  '["documents", "tax"]', 'route: the project approval opens both checks at once');
select is(pg_temp.try('pm', pg_temp.decide('r1', 'project')), '23514 PR_BAD_STATE', 'route: a decided step takes no second decision');
select is(pg_temp.ask('f1', pg_temp.decide('r1', 'documents')), 'waiting', 'route: the documents check is done');
select is(pg_temp.steps('r1'), 'project done, documents done, tax waiting', 'route: Finance waits for both checks');
select is((select string_agg(pg_temp.try('f2', pg_temp.decide('r1', 'tax', 'approve', null, x.t, x.a)), ', ' order by x.n) from (values (1, 'pph23', null), (2, null, 5), (3, 'pph23', 0), (4, 'pph23', 101), (5, 'pph21', 5), (6, 'pph23', 1.005)) x(n, t, a)),
  '23514 PR_TAX_TYPE, 23514 PR_TAX_TYPE, 23514 PR_TAX_TYPE, 23514 PR_TAX_TYPE, 23514 PR_TAX_TYPE, 23514 PR_TAX_TYPE', 'route: a withheld tax is a type with its amount');
select is(pg_temp.ask('f2', pg_temp.decide('r1', 'tax', 'approve', null, 'pph23', 2)), 'waiting', 'route: the tax check records the withheld tax');
select is(pg_temp.try('f1', pg_temp.decide('r1', 'finance', 'approve', null, 'pph23', 2)), '23514 PR_TAX_TYPE', 'route: only the tax check records it');
select is(pg_temp.notices('en', 'r1'), '', 'route: the requester hears nothing yet');
select is(pg_temp.ask('f3', replace(pg_temp.decide('r1', 'finance'), '->> ''status''', '- ''bill_id''')),
  format('{"status": "approved", "bill_state": "done", "request_id": "%s", "opened_steps": []}', pg_temp.i('r1')), 'route: the Finance approval approves the request');
select is(pg_temp.events('r1'), 'step_approved, step_approved, step_approved, step_approved, approved', 'route: the history names every decision');
select is(pg_temp.notices('en', 'r1'), 'Your payment request was approved', 'route: the requester is told');
select is((select string_agg(p.k, ' ' order by p.k) from payment_request_readers x join person p on pg_temp.i(p.k) = x.user_id where x.request_id = pg_temp.i('r1') and x.reason = 'decider'), 'f1 f2 f3 pm', 'route: the people who decided stay readers');
-- A check that is off is not used. A check that waits stays when the setting changes.
update payment_request_settings set documents_check_on = false where org_id = pg_temp.i('org');
select is(pg_temp.try('f1', pg_temp.decide('r2', 'documents')), 'waiting', 'route: a check that waits stays when it is turned off');
do $$ begin perform pg_temp.purchase('p3'), pg_temp.request('r3', 'p3'), pg_temp.ask('pm', pg_temp.decide('r3', 'project')); end $$;
select is(pg_temp.steps('r3'), 'project done, documents not_used, tax waiting', 'route: a check that is off is not used');
update payment_request_settings set tax_check_on = false, documents_check_on = false where org_id = pg_temp.i('org');
do $$ begin perform pg_temp.purchase('p4'), pg_temp.request('r4', 'p4'), pg_temp.ask('pm', pg_temp.decide('r4', 'project')); end $$;
select is(pg_temp.steps('r4'), 'project done, documents not_used, tax not_used, finance waiting', 'route: with both checks off the Finance approval follows the project');
update payment_request_settings set tax_check_on = true, documents_check_on = true where org_id = pg_temp.i('org');
select is(pg_temp.ask('f1', pg_temp.decide('r4', 'finance')), 'approved', 'route: and the project approver is the second person');
-- A supplier without a tax number needs a comment.
do $$ begin perform pg_temp.purchase('p5', '{"supplier":"sup2"}'), pg_temp.request('r5', 'p5', '{"supplier":"sup2"}'), pg_temp.ask('pm', pg_temp.decide('r5', 'project')); end $$;
select is(pg_temp.try('f2', pg_temp.decide('r5', 'tax')), '23514 PR_COMMENT_REQUIRED', 'route: a supplier without a tax number needs a comment');
select is(pg_temp.try('f2', pg_temp.decide('r5', 'tax', 'approve', 'No tax number')), 'waiting', 'route: with a comment it passes');
-- Finance never closes a request while an earlier step is open.
insert into payment_request_steps (org_id, request_id, round, step, holder_ids) values (pg_temp.i('org'), pg_temp.i('r5'), 1, 'finance', array[pg_temp.i('f1')]);
select is(pg_temp.try('f1', pg_temp.decide('r5', 'finance')), '23514 PR_BAD_STATE', 'route: the Finance approval waits for every earlier step');

-- ── the one bill ───────────────────────────────────────────────────────────────────────────────────
select is((select to_jsonb(x) from (select b.status, b.invoice_date, b.reference_number, b.amount, b.tax_treatment, b.tax_amount, b.withheld_amount, b.withheld_pph_type, b.currency,
    b.procurement_id = pg_temp.i('p1') as on_purchase, b.vi_number is not null as numbered, b.id = (pg_temp.req('r1')).bill_id as linked from procurement_invoices b where b.payment_request_id = pg_temp.i('r1')) x),
  '{"status":"Received","invoice_date":"2027-01-01","reference_number":"INV-r1","amount":100.00,"tax_treatment":"inclusive","tax_amount":0.00,"withheld_amount":2.00,"withheld_pph_type":"pph23","currency":"IDR","on_purchase":true,"numbered":true,"linked":true}'::jsonb,
  'bill: it holds the facts of the request and the withheld tax of the check');
select is((pg_temp.req('r1')).finance_approver_id, pg_temp.i('f3'), 'bill: the request names who approved');
select is(pg_temp.try('f2', pg_temp.decide('r1', 'finance')), '23514 PR_BAD_STATE', 'bill: a second approval is refused');
select throws_ok(format('select payment_request_make_bill(%L)', pg_temp.i('r1')), '23514', 'PR_BAD_STATE: this request takes no bill', 'bill: an approved request takes no second bill');
select is(pg_temp.bills('r1'), 1, 'bill: there is exactly one');
select throws_ok(format('insert into procurement_invoices (org_id, procurement_id, status, amount, tax_treatment, tax_amount, currency, payment_request_id) values (%L, %L, ''Received'', 1, ''inclusive'', 0, ''IDR'', %L)', pg_temp.i('org'), pg_temp.i('p1'), pg_temp.i('r1')), '23505', null, 'bill: the table takes no second one');

-- Each request below stands before its Finance approval. f1 checked the documents and f2 the tax.
create function pg_temp.ready(k text, p jsonb default '{}', c jsonb default '{}') returns text language plpgsql as $$
begin
  perform pg_temp.purchase('p-' || k, p);
  perform pg_temp.request(k, 'p-' || k, c);
  return pg_temp.to_finance(k);
end $$;
select is(pg_temp.ready('b1'), 'waiting, waiting, waiting', 'bill: a request stands before its Finance approval');
update payment_request_document_files set unlinked_at = now() where document_id = pg_temp.i('b1-d2');
select is(pg_temp.try('f3', pg_temp.decide('b1', 'finance')), '23514 PR_MISSING_DOCUMENT', 'bill: each required document has a file');
select is(pg_temp.ask('f3', pg_temp.decide('b1', 'finance')) || ' ' || pg_temp.steps('b1') || ' ' || pg_temp.bills('b1'), '23514 PR_MISSING_DOCUMENT project done, documents done, tax done, finance waiting 0', 'bill: a refusal leaves the request waiting without a bill');
-- A bill that cannot be stored takes the whole approval back.
select pg_temp.file('b1', 'd2', 'f9');
create function pg_temp.no_bill() returns trigger language plpgsql as $$ begin raise exception 'BROKEN: no bill today' using errcode = 'XX000'; end $$;
create trigger zzz_no_bill before insert on procurement_invoices for each row execute function pg_temp.no_bill();
select is(pg_temp.ask('f3', pg_temp.decide('b1', 'finance')) || ' ' || (pg_temp.req('b1')).status || ' ' || pg_temp.steps('b1') || ' ' || pg_temp.bills('b1'), 'XX000 BROKEN waiting project done, documents done, tax done, finance waiting 0', 'bill: an approval that fails in the middle leaves the request waiting');
drop trigger zzz_no_bill on procurement_invoices;
select is(pg_temp.try('f3', pg_temp.decide('b1', 'finance')), 'approved', 'bill: and it can be given again');
select pg_temp.ready('b2') is not null as ready;
update payment_requests set supplier_id = null, new_supplier_name = 'Somebody' where id = pg_temp.i('b2');
select is(pg_temp.try('f3', pg_temp.decide('b2', 'finance')), '23514 PR_NEEDS_SUPPLIER', 'bill: the supplier has a record');
-- The approved amount: direct bills and the net of this request together.
select pg_temp.ready('b3', '{"total":1000}', '{"amount":610,"tax":10}') is not null as ready;
select pg_temp.bill('d3', 'p-b3', 440, '{"tax":40}') is not null as billed;
select is(pg_temp.try('f3', pg_temp.decide('b3', 'finance')), 'approved', 'bill: 400 and 600 net fit an approved total of 1,000');
update procurement_invoices set tax_amount = 39.99 where id = pg_temp.i('d3');
select is(pg_temp.try('f3', pg_temp.decide('b3', 'finance')), '23514 PR_ABOVE_APPROVED', 'bill: one cent more does not fit');
update payment_requests set tax_treatment = 'exclusive' where id = pg_temp.i('b3');
update procurement_invoices set tax_amount = 40 where id = pg_temp.i('d3');
select is(pg_temp.try('f3', pg_temp.decide('b3', 'finance')), '23514 PR_ABOVE_APPROVED', 'bill: an exclusive tax is not taken off the amount');
-- The state of the purchase.
select pg_temp.ready('b4') is not null as ready;
update payment_requests set currency = 'USD' where id = pg_temp.i('b4');
select is(pg_temp.try('f3', pg_temp.decide('b4', 'finance')), '23514 PR_CURRENCY', 'bill: the currencies are the same');
update payment_requests set currency = 'IDR' where id = pg_temp.i('b4');
select pg_temp.subcontract('p-b4');
select is(pg_temp.try('f3', pg_temp.decide('b4', 'finance')), '23514 PR_SUBCONTRACT_CAPTURE', 'bill: a subcontract bill goes through its own capture');
select pg_temp.subcontract('p-b4', false);
set local session_replication_role = replica;
update procurements set approved_by_id = null where id = pg_temp.i('p-b4');
set local session_replication_role = origin;
select is(pg_temp.try('f3', pg_temp.decide('b4', 'finance')), '23514 PR_GATE: awaiting_approval', 'bill: the purchase has an approver');
set local session_replication_role = replica;
update procurements set approved_by_id = pg_temp.i('pm') where id = pg_temp.i('p-b4');
set local session_replication_role = origin;
update organizations set procurement_gates = '{"receipt_before_invoice": true}' where id = pg_temp.i('org');
select is(pg_temp.try('f3', pg_temp.decide('b4', 'finance')), '23514 PR_GATE: gate_receipt_before_invoice', 'bill: the purchase rules of the organisation hold');
update organizations set procurement_gates = '{}' where id = pg_temp.i('org');
select is(pg_temp.try('f3', pg_temp.decide('b4', 'finance')), 'approved', 'bill: the same request passes when its purchase is right');
set local session_replication_role = replica;
update procurements set status = 'Cancelled' where id in (pg_temp.i('p-b4'), pg_temp.i('p2'));
set local session_replication_role = origin;
select is(pg_temp.try('f1', pg_temp.decide('r2', 'documents')), '23514 PR_GATE: purchase_closed', 'bill: a closed purchase stops a check too');
select is(pg_temp.try('f1', pg_temp.decide('r2', 'documents', 'return', 'The purchase is closed')), 'returned', 'bill: a return still works on a closed purchase');

-- The supplier of the bill is the supplier of the request.
select pg_temp.ready('b5') is not null as ready;
set local session_replication_role = replica;
update procurements set vendor_id = pg_temp.i('sup2') where id = pg_temp.i('p-b5');
set local session_replication_role = origin;
select is(pg_temp.try('f3', pg_temp.decide('b5', 'finance')), '23514 PR_ORDER_MISMATCH', 'bill: a purchase with another supplier takes no bill of this request');
set local session_replication_role = replica;
update procurements set vendor_id = null where id = pg_temp.i('p-b5');
set local session_replication_role = origin;
select is(pg_temp.try('f3', pg_temp.decide('b5', 'finance')), 'approved', 'bill: a purchase without a supplier takes it');
-- The invoice is entered once, asked again at the moment of the bill. A bill from a connected system or an import does not pass the check of a direct bill.
select pg_temp.bill('d5', 'p-b5', 100, '{"ref":" inv-B5 "}') is not null as billed;
select is(pg_temp.try('f3', pg_temp.decide('b5', 'finance')), '23514 PR_DUPLICATE_INVOICE', 'bill: an invoice that a bill of the same purchase without a supplier has is refused');
delete from procurement_invoices where id = pg_temp.i('d5');
select pg_temp.ready('b6') is not null as ready;
select pg_temp.purchase('p-d') is not null as live;   -- a bill counts while its purchase is open
select pg_temp.bill('d6', 'p-d', 100, '{"ref":"INV-b6"}') is not null as billed;
select is(pg_temp.try('f3', pg_temp.decide('b6', 'finance')), '23514 PR_DUPLICATE_INVOICE', 'bill: so is one that another bill of the supplier has');
do $$ begin perform pg_temp.purchase('p-b7'), pg_temp.request('b7', 'p-b7', '{"handling":"fast_track"}'), pg_temp.bill('d7', 'p-d', 100, '{"ref":"INV-b7"}'); end $$;
select is(pg_temp.try('ex', pg_temp.decide('b7', 'fast_track')), '23514 PR_DUPLICATE_INVOICE', 'bill: the fast track check asks it too');
set local session_replication_role = replica;
update procurement_invoices set voided_at = now(), voided_by = pg_temp.i('f1'), void_reason = 'Entered twice', erp_cancelled_at = now() where id in (pg_temp.i('d6'), pg_temp.i('d7'));
set local session_replication_role = origin;
select is(pg_temp.try('f3', pg_temp.decide('b6', 'finance')), 'approved', 'bill: a voided bill does not count');

-- Two people decide (the requester counts for nothing). A skipped project step stands on a received value that covers the request.
create function pg_temp.receive(k text, q numeric) returns void language plpgsql as $$
begin
  set local session_replication_role = replica;
  insert into procurement_items (id, org_id, procurement_id, name, quantity, rate) values (pg_temp.i('it-' || k), pg_temp.i('org'), pg_temp.i(k), 'Pipe', 10, 100);
  insert into procurement_receipts (id, org_id, procurement_id, status) values (pg_temp.i('gr-' || k), pg_temp.i('org'), pg_temp.i(k), 'Partial');
  insert into procurement_receipt_lines (receipt_id, item_id, org_id, quantity, recorded_by) values (pg_temp.i('gr-' || k), pg_temp.i('it-' || k), pg_temp.i('org'), q, pg_temp.i('pm'));
  set local session_replication_role = origin;
end $$;
create function pg_temp.solo(k text, who_project text, who_docs text, who_tax text) returns text language plpgsql as $$
begin
  perform pg_temp.purchase('p-' || k, '{"project":null}'), pg_temp.request(k, 'p-' || k, '{"open":false}');
  if who_project = 'skip' then perform pg_temp.receive('p-' || k, 1); end if;
  insert into payment_request_steps (org_id, request_id, round, step, status, decided_by, decided_at, holder_ids)
  select pg_temp.i('org'), pg_temp.i(k), 1, x.step, case x.who when 'skip' then 'skipped' when 'off' then 'not_used' else 'done' end, case when x.who not in ('skip', 'off') then pg_temp.i(x.who) end, now(), '{}'
    from (values ('project', who_project), ('documents', who_docs), ('tax', who_tax)) x(step, who);
  insert into payment_request_steps (org_id, request_id, round, step, holder_ids) values (pg_temp.i('org'), pg_temp.i(k), 1, 'finance', array[pg_temp.i('f1')]);
  perform payment_request_refresh_readers(pg_temp.i(k));
  return pg_temp.try('f1', pg_temp.decide(k, 'finance'));
end $$;
select is(pg_temp.solo('s1', 'f1', 'f1', 'f1'), '42501 PR_SECOND_PERSON', 'bill: one person for every step is refused');
select is(pg_temp.solo('s2', 'skip', 'f1', 'f1'), '42501 PR_SECOND_PERSON', 'bill: a skipped step has no second person');
select is(pg_temp.solo('s3', 'skip', 'off', 'off'), '42501 PR_SECOND_PERSON', 'bill: nor have checks that are off');
select is(pg_temp.solo('s4', 'en', 'f1', 'f1'), '42501 PR_SECOND_PERSON', 'bill: the requester is not the second person');
select is(pg_temp.solo('s5', 'skip', 'off', 'f2'), 'approved', 'bill: one other person is enough');
select is(pg_temp.solo('s6', 'pm', 'f1', 'f1'), 'approved', 'bill: also when it is the project approver');

-- A no-order purchase: the decision on the project step approves the purchase, with its own rules.
do $$ begin perform pg_temp.purchase('p6', '{"status":"Requested","approver":null,"total":100}'), pg_temp.request('r6', 'p6', '{"made":true}'); end $$;
select is(pg_temp.ask('pm', pg_temp.decide('r6', 'project')), 'waiting', 'bill: the project approval of a no-order request');
select is((select status || ' ' || (approved_by_id = pg_temp.i('pm')) || ' ' || approved_total_value from procurements where id = pg_temp.i('p6')), 'Approved true 100.00', 'bill: approves its purchase');
select is(pg_temp.steps('r6'), 'project done, documents waiting, tax waiting', 'bill: and opens the checks once');
do $$ begin perform pg_temp.purchase('p7', '{"status":"Requested","approver":null,"total":100,"by":"pm"}'), pg_temp.request('r7', 'p7', '{"made":true}'); end $$;
select is(pg_temp.try('pm', pg_temp.decide('r7', 'project')), '42501 PR_NOT_HOLDER', 'bill: the person who raised the purchase does not hold its approval');
update payment_request_steps set holder_ids = holder_ids || pg_temp.i('pm') where request_id = pg_temp.i('r7');
select is(pg_temp.try('pm', pg_temp.decide('r7', 'project')), '42501 PR_NOT_HOLDER', 'bill: nor when the list of the step names that person');
do $$ begin perform pg_temp.purchase('p7a', '{"status":"Requested","approver":null,"total":100,"by":"ad"}'), pg_temp.request('r7a', 'p7a', '{"made":true}'); end $$;
select is(pg_temp.try('ad', pg_temp.decide('r7a', 'project')) like '42501 separation of duties%', true, 'bill: the Admin who raised the purchase does not approve it here either');

-- The purchase of the request, for the amount of the request, is the only one that this decision approves. Any other purchase waits for its own approval.
create function pg_temp.gate(k text, p jsonb, c jsonb, s text) returns text language plpgsql as $$
declare v text; begin
  perform pg_temp.purchase('p-' || k, '{"status":"Requested","approver":null}'::jsonb || p), pg_temp.request(k, 'p-' || k, c);
  v := pg_temp.ask('ex', pg_temp.decide(k, s));
  return v || ', purchase ' || (select status from procurements where id = pg_temp.i('p-' || k)) || ', ' || pg_temp.steps(k);
end $$;
select is(pg_temp.gate('g1', '{"total":250}', '{"made":true}', 'project'), '23514 PR_GATE: awaiting_approval, purchase Requested, project waiting', 'bill: a purchase with another total waits for its own approval');
select is(pg_temp.gate('g2', '{"total":100}', '{}', 'project'), '23514 PR_GATE: awaiting_approval, purchase Requested, project waiting', 'bill: so does a purchase that the request did not make');
select is(pg_temp.gate('g3', '{"total":250}', '{"made":true,"handling":"fast_track"}', 'fast_track'), '23514 PR_GATE: awaiting_approval, purchase Requested, fast_track waiting', 'bill: and the fast track check has the same rule for another total');
select is(pg_temp.gate('g4', '{"total":100}', '{"handling":"fast_track"}', 'fast_track'), '23514 PR_GATE: awaiting_approval, purchase Requested, fast_track waiting', 'bill: and for a purchase that the request did not make');
select is(pg_temp.gate('g5', '{"total":100}', '{"made":true}', 'project'), 'waiting, purchase Approved, project done, documents waiting, tax waiting', 'bill: the purchase of the request with its amount is approved');

-- ── return and send again ──────────────────────────────────────────────────────────────────────────
do $$ begin perform pg_temp.purchase('p8'), pg_temp.request('r8', 'p8'), pg_temp.ask('pm', pg_temp.decide('r8', 'project')), pg_temp.ask('f2', pg_temp.decide('r8', 'tax')); end $$;
select is(pg_temp.try('f1', pg_temp.decide('r8', 'documents', 'return', ' ')), '23514 PR_COMMENT_REQUIRED', 'return: it needs a comment');
select is(pg_temp.ask('f1', pg_temp.decide('r8', 'documents', 'return', 'The invoice is not readable')), 'returned', 'return: the documents check returns the request');
select is(pg_temp.steps('r8'), 'project done, documents returned, tax done', 'return: the other decisions stay');
select is((select title || ': ' || body from notifications where owner_id = pg_temp.i('en') and metadata #>> '{entity,id}' = pg_temp.i('r8')::text), 'Your payment request was returned: The invoice is not readable', 'return: the requester reads the comment');
select is(pg_temp.try('f1', pg_temp.decide('r8', 'documents')), '23514 PR_BAD_STATE', 'return: a returned request takes no decision');
do $$ begin perform pg_temp.file('r8', 'd1', 'f3'), pg_temp.resend('r8'); end $$;
select is(pg_temp.steps('r8'), 'project done, documents waiting, tax done', 'return: a new invoice file repeats the documents check only');
do $$ begin perform pg_temp.ask('f1', pg_temp.decide('r8', 'documents')), pg_temp.ask('f3', pg_temp.decide('r8', 'finance', 'return', 'Wrong amount')); update payment_requests set amount = 120 where id = pg_temp.i('r8'); perform pg_temp.resend('r8'); end $$;
select is(pg_temp.steps('r8'), 'project waiting, documents done, tax done, finance returned', 'return: a new amount repeats the project approval first');
select pg_temp.ask('pm', pg_temp.decide('r8', 'project'));
select is(pg_temp.steps('r8'), 'project done, documents waiting, tax waiting, finance returned', 'return: and then both checks');
select is(pg_temp.ask('f1', pg_temp.decide('r8', 'documents')) || ' ' || pg_temp.ask('f2', pg_temp.decide('r8', 'tax')) || ' ' || pg_temp.ask('f3', pg_temp.decide('r8', 'finance')) || ' ' || pg_temp.bills('r8'), 'waiting waiting approved 1', 'return: the request reaches its one bill');
select pg_temp.ready('r9') is not null as ready;
do $$ begin perform pg_temp.ask('f3', pg_temp.decide('r9', 'finance', 'return', 'A question')), pg_temp.resend('r9'); end $$;
select is(pg_temp.steps('r9'), 'project done, documents done, tax done, finance waiting', 'return: nothing changed, so only the Finance approval is asked again');
select is(pg_temp.try('f3', pg_temp.decide('r9', 'finance')), 'approved', 'return: the decisions of an earlier round count');
do $$ begin perform pg_temp.ask('f3', pg_temp.decide('r9', 'finance', 'return', 'New tax invoice')), pg_temp.file('r9', 'd2', 'f3'), pg_temp.resend('r9'); end $$;
select is(pg_temp.steps('r9'), 'project done, documents waiting, tax waiting, finance returned', 'return: a new tax file repeats the tax check too');
-- The facts of each step.
create function pg_temp.facts(change text) returns text language plpgsql as $$
declare v_before jsonb; v text;
begin
  select jsonb_object_agg(s, payment_request_step_facts(pg_temp.i('r9'), s)) into v_before from unnest(array['project', 'documents', 'tax', 'finance']) s;
  begin
    execute 'update payment_requests set ' || change || ' where id = ' || quote_literal(pg_temp.i('r9'));
    select string_agg(s, ' ' order by s) into v from unnest(array['project', 'documents', 'tax', 'finance']) s where payment_request_step_facts(pg_temp.i('r9'), s) <> v_before ->> s;
    raise exception 'undo' using errcode = 'UNDO0';
  exception when sqlstate 'UNDO0' then return coalesce(v, ''); end;
end $$;
select is((select string_agg(c || ' > ' || pg_temp.facts(c), '; ' order by n) from unnest(array['amount = 99', 'budget_category = ''Labor''', 'invoice_number = ''X''', 'invoice_date = ''2026-12-01''', 'tax_amount = 9', 'tax_treatment = ''exclusive''', 'supplier_id = null, new_supplier_name = ''Y''', 'description = ''Z''', 'amount = 100.000', 'procurement_id = null']) with ordinality t(c, n)),
  'amount = 99 > documents finance project tax; budget_category = ''Labor'' > finance project; invoice_number = ''X'' > documents finance; invoice_date = ''2026-12-01'' > documents finance; tax_amount = 9 > finance project tax; tax_treatment = ''exclusive'' > finance project tax; supplier_id = null, new_supplier_name = ''Y'' > finance project tax; description = ''Z'' > ; amount = 100.000 > ; procurement_id = null > documents finance project', 'return: each step decides on its own facts');

-- ── received value and the skipped project approval ────────────────────────────────────────────────
select pg_temp.purchase('p10') is not null as purchase;
set local session_replication_role = replica;
insert into procurement_items (id, org_id, procurement_id, name, quantity, rate) values (pg_temp.i('it1'), pg_temp.i('org'), pg_temp.i('p10'), 'Pipe', 10, 50), (pg_temp.i('it2'), pg_temp.i('org'), pg_temp.i('p10'), 'Valve', 5, 100),
  (pg_temp.i('itx'), pg_temp.i('org'), pg_temp.i('p1'), 'Elsewhere', 5, 100);
insert into procurement_receipts (id, org_id, procurement_id, status, erp_docstatus) values (pg_temp.i('gr1'), pg_temp.i('org'), pg_temp.i('p10'), 'Partial', null), (pg_temp.i('gr2'), pg_temp.i('org'), pg_temp.i('p10'), 'Partial', 2);
insert into procurement_receipt_lines (receipt_id, item_id, org_id, quantity, recorded_by) values (pg_temp.i('gr1'), pg_temp.i('it1'), pg_temp.i('org'), 4, pg_temp.i('pm')), (pg_temp.i('gr1'), pg_temp.i('it2'), pg_temp.i('org'), 2, pg_temp.i('pm')), (pg_temp.i('gr2'), pg_temp.i('it2'), pg_temp.i('org'), 3, pg_temp.i('pm'));
set local session_replication_role = origin;
select is(payment_request_received_value(pg_temp.i('p10')), 400::numeric, 'received: quantity times rate over the live receipts');
select is(payment_request_received_value(pg_temp.i('p1')), 0::numeric, 'received: a purchase without receipt lines answers 0');
select pg_temp.request('r10', 'p10', '{"amount":400}') is not null as request;
select is(pg_temp.steps('r10'), 'project waiting', 'received: the setting is off, so the project approval stays');
update payment_request_settings set skip_project_approval = true where org_id = pg_temp.i('org');
select is(payment_request_project_covered(pg_temp.i('r10')), true, 'received: 400 received covers 400');
update payment_requests set status = 'cancelled' where id = pg_temp.i('r10');
select pg_temp.request('r11', 'p10', '{"amount":300}') is not null as request;
select is(pg_temp.steps('r11'), 'project skipped, documents waiting, tax waiting', 'received: a covered request skips the project approval');
select is(pg_temp.events('r11'), 'step_skipped', 'received: and its history says so');
select pg_temp.request('r12', 'p10', '{"amount":101}') is not null as request;
select is(pg_temp.steps('r12'), 'project waiting', 'received: another open request takes its part first');
update payment_requests set amount = 100 where id = pg_temp.i('r12');
select is(payment_request_project_covered(pg_temp.i('r12')), true, 'received: the part that is left is covered');
update payment_requests set currency = 'USD' where id = pg_temp.i('r12');
select is(payment_request_project_covered(pg_temp.i('r12')), false, 'received: a request in another currency skips nothing');
update payment_requests set currency = 'IDR' where id = pg_temp.i('r12');
select pg_temp.bill('d10', 'p10', 1) is not null as billed;
select is(payment_request_project_covered(pg_temp.i('r12')), false, 'received: a live bill takes its part too');
delete from procurement_invoices where id = pg_temp.i('d10');
set local session_replication_role = replica;
update procurements set approved_by_id = null where id = pg_temp.i('p10');
select is(payment_request_project_covered(pg_temp.i('r12')), false, 'received: an unapproved purchase skips nothing');
update procurements set approved_by_id = pg_temp.i('pm') where id = pg_temp.i('p10');
set local session_replication_role = origin;
update payment_request_settings set skip_project_approval = false where org_id = pg_temp.i('org');

-- A skipped project approval holds while the received value covers the request. Each send and the Finance approval compare it again.
update payment_request_settings set skip_project_approval = true where org_id = pg_temp.i('org');
create function pg_temp.skipped(k text) returns text language plpgsql as $$
begin
  perform pg_temp.purchase('p-' || k), pg_temp.receive('p-' || k, 4);
  perform pg_temp.request(k, 'p-' || k, '{"amount":300}');
  return pg_temp.steps(k);
end $$;
create function pg_temp.sendq(k text) returns text language sql as $$ select format('select payment_request_send(%L) ->> ''status''', pg_temp.i(k)) $$;
select is(pg_temp.skipped('k1'), 'project skipped, documents waiting, tax waiting', 'received: 400 received covers 300');
do $$ begin perform pg_temp.ask('f2', pg_temp.decide('k1', 'tax')), pg_temp.ask('f1', pg_temp.decide('k1', 'documents', 'return', 'Not readable')); end $$;
select is(pg_temp.ask('en', pg_temp.sendq('k1')) || ' ' || pg_temp.steps('k1'), 'waiting project skipped, documents waiting, tax done', 'received: a new send keeps the skip while the value covers the request');
do $$ begin perform pg_temp.ask('f1', pg_temp.decide('k1', 'documents', 'return', 'Still not readable')), pg_temp.bill('dk1', 'p-k1', 100.01); end $$;
select is(pg_temp.ask('en', pg_temp.sendq('k1')) || ' ' || pg_temp.steps('k1'), 'waiting project waiting, documents returned, tax done', 'received: a new send opens the project approval when the value no longer covers the request');
select is(pg_temp.skipped('k2') || ' | ' || pg_temp.to_finance('k2') || ' ' || pg_temp.steps('k2'), 'project skipped, documents waiting, tax waiting | waiting, waiting project skipped, documents done, tax done, finance waiting', 'received: a covered request reaches the Finance approval');
select is(pg_temp.try('f3', pg_temp.decide('k2', 'finance')), 'approved', 'received: which approves it while the value covers it');
update payment_request_settings set skip_project_approval = false where org_id = pg_temp.i('org');
select is(pg_temp.try('f3', pg_temp.decide('k2', 'finance')), 'approved', 'received: also after the setting is turned off');
update payment_request_settings set skip_project_approval = true where org_id = pg_temp.i('org');
select pg_temp.bill('dk2', 'p-k2', 100.01) is not null as billed;
select is(pg_temp.ask('f3', format('select payment_request_decide(%L, ''approve'', %L) - ''request_id''', (select id from payment_request_steps where request_id = pg_temp.i('k2') and step = 'finance'), payment_request_step_seen(pg_temp.i('k2'), 'finance')))::jsonb,
  '{"status": "waiting", "bill_id": null, "bill_state": null, "opened_steps": ["project"]}'::jsonb, 'received: the Finance approval opens the project approval when the value no longer covers it');
select is(pg_temp.steps('k2') || ' ' || pg_temp.bills('k2'), 'project waiting, documents done, tax done, finance cancelled 0', 'received: the checks stay, and no bill is made');
select is(pg_temp.notices('pm', 'k2'), 'Payment request waiting for you', 'received: the project approver is told');
select is(pg_temp.ask('pm', pg_temp.decide('k2', 'project')) || ' ' || pg_temp.ask('f3', pg_temp.decide('k2', 'finance')) || ' ' || pg_temp.bills('k2'), 'waiting approved 1', 'received: after the project approval the Finance approval makes the bill');
-- A return by Finance needs no comparison.
select pg_temp.skipped('k3') is not null and pg_temp.to_finance('k3') is not null and pg_temp.bill('dk3', 'p-k3', 100.01) is not null as ready;
select is(pg_temp.ask('f3', pg_temp.decide('k3', 'finance', 'return', 'A question')), 'returned', 'received: Finance returns a request that is no longer covered');
update payment_request_settings set skip_project_approval = false where org_id = pg_temp.i('org');

-- ── match lines ────────────────────────────────────────────────────────────────────────────────────
-- Saves item lines, by a person who has read the request as it is now, or as p_seen says.
create function pg_temp.lines_step(k text) returns text language sql as $$ select case when pg_temp.steps(k) ~ 'documents (waiting|done|returned)' then 'documents' else 'finance' end $$;
create function pg_temp.lines(k text, l text, p_seen text default null) returns text language sql as $$
  select format('select case when payment_request_record_match_lines(%L, %L, %L) is not null then ''ok'' end', pg_temp.i(k), l, coalesce(p_seen, payment_request_step_seen(pg_temp.i(k), pg_temp.lines_step(k)))) $$;
create function pg_temp.line(item text, q numeric, r numeric) returns text language sql as $$ select jsonb_build_array(jsonb_build_object('item_id', pg_temp.i(item), 'quantity', q, 'rate', r))::text $$;
select is(pg_temp.try('f1', pg_temp.lines('r11', pg_temp.line('it1', 4, 50))), '23514 PR_MATCH_OFF', 'lines: refused while item matching is off');
insert into org_three_way_match_settings (org_id, enabled, enabled_at, updated_by) values (pg_temp.i('org'), true, now(), pg_temp.i('ad'));
select is((select string_agg(k || ' ' || pg_temp.try(k, pg_temp.lines('r11', pg_temp.line('it1', 4, 50))), ', ' order by k) from unnest(array['ad', 'e2', 'en', 'ex', 'f1', 'fu', 'fx', 'of', 'pm']) k),
  'ad 42501 PR_NOT_HOLDER, e2 P0002 request not found, en 42501 PR_NOT_HOLDER, ex 42501 PR_NOT_HOLDER, f1 ok, fu 42501 LIGHT_ACCOUNT, fx 42501 INACTIVE, of P0002 request not found, pm 42501 PR_NOT_HOLDER', 'lines: a holder of the documents step records them');
select is(pg_temp.try('f1', pg_temp.lines('r11', pg_temp.line('itx', 4, 50))), '23514 PR_MATCH_LINE', 'lines: an item of another purchase is refused');
select is(pg_temp.try('f1', pg_temp.lines('r11', '[{"item_id":"x"}]')), '23514 PR_MATCH_LINE', 'lines: unreadable lines are refused');
insert into page values ('no lines', pg_temp.page('f1', 'r11', 'documents'));
insert into page values ('saved', pg_temp.ask('f1', format('select payment_request_record_match_lines(%L, %L, %L)', pg_temp.i('r11'), pg_temp.line('it1', 6, 50), (select seen from page where k = 'no lines'))));
select is((select seen from page where k = 'saved'), pg_temp.page('f1', 'r11', 'documents'), 'lines: the first save answers the text for the decision that follows');
select is(pg_temp.try('f2', pg_temp.lines('r11', pg_temp.line('it1', 5, 50), (select seen from page where k = 'no lines'))), '23514 PR_CHANGED', 'lines: a save from an older copy is refused');
select is(pg_temp.try('f2', pg_temp.decide_seen('r11', 'documents', (select seen from page where k = 'no lines'))), '23514 PR_CHANGED', 'lines: so is a decision that did not see them');
select is(pg_temp.try('f2', pg_temp.lines('r11', pg_temp.line('it1', 5, 50))), 'ok', 'lines: a save from the current copy is stored');
select is(pg_temp.try('f1', format('insert into payment_request_match_lines (org_id, request_id, item_id, quantity, rate) values (%L, %L, %L, 1, 1)', pg_temp.i('org'), pg_temp.i('r11'), pg_temp.i('it2'))), '42501 permission denied for table payment_request_match_lines', 'lines: nobody writes the table directly');
select is(pg_temp.to_finance('r11') || ', ' || pg_temp.ask('f3', pg_temp.decide('r11', 'finance')), 'waiting, waiting, approved', 'lines: the request is approved');
select is((select l.quantity || ' x ' || l.rate || ' ' || (m.recorded_by = pg_temp.i('f1')) from procurement_bill_match_lines l join procurement_bill_matches m using (invoice_id) where l.invoice_id = (pg_temp.req('r11')).bill_id), '6.000 x 50.00 true', 'lines: they are the lines of the bill, by the person who entered them');
select is(purchase_has_held_bill(pg_temp.i('p10')), true, 'lines: more than was received holds the bill');
select is(pg_temp.try('f2', format('select id from create_payment(%L, %L, null, null, null, 300)', pg_temp.i('p10'), (pg_temp.req('r11')).bill_id)) like 'MH001%', true, 'lines: and the hold stops a payment as before');
select is(pg_temp.try('f1', pg_temp.lines('r11', pg_temp.line('it1', 4, 50))), '23514 PR_BAD_STATE', 'lines: an approved request takes no lines');
-- The documents check is off: the Finance holder records them.
update payment_request_settings set documents_check_on = false where org_id = pg_temp.i('org');
do $$ begin perform pg_temp.ask('pm', pg_temp.decide('r12', 'project')); end $$;
select is(pg_temp.try('f1', pg_temp.lines('r12', pg_temp.line('it1', 1, 50))), '42501 PR_NOT_HOLDER', 'lines: with the documents check off nobody records before the Finance step opens');
do $$ begin perform pg_temp.ask('f2', pg_temp.decide('r12', 'tax')); end $$;
select is(pg_temp.try('f1', pg_temp.lines('r12', pg_temp.line('it1', 1, 50))), 'ok', 'lines: then the Finance holder does');
update payment_request_settings set documents_check_on = true where org_id = pg_temp.i('org');
update org_three_way_match_settings set enabled = false, enabled_at = null where org_id = pg_temp.i('org');

-- ── take over ──────────────────────────────────────────────────────────────────────────────────────
create function pg_temp.takeq(k text) returns text language sql as $$ select format('select payment_request_take_over(%L)::text', pg_temp.i(k)) $$;
do $$ begin perform pg_temp.purchase('p13'), pg_temp.request('r13', 'p13', '{"by":"e2"}'); end $$;
select is(pg_temp.try('f1', pg_temp.takeq('r13')), '23514 PR_BAD_STATE', 'take over: only a returned request');
select pg_temp.ask('pm', pg_temp.decide('r13', 'project', 'return', 'Add the order'));
select is(pg_temp.try('f1', pg_temp.takeq('r13')), '23514 PR_REQUESTER_ACTIVE', 'take over: not while the requester is active');
update profiles set status = 'disabled' where id = pg_temp.i('e2');
select is((select string_agg(k || ' ' || pg_temp.try(k, pg_temp.takeq('r13')), ', ' order by k) from unnest(array['ad', 'en', 'ex', 'f1', 'fu', 'fx', 'of', 'pa', 'pm']) k),
  'ad 42501 not authorized, en P0002 request not found, ex 42501 not authorized, f1 ok, fu 42501 LIGHT_ACCOUNT, fx 42501 INACTIVE, of P0002 request not found, pa P0002 request not found, pm 42501 not authorized', 'take over: Finance only');
select is(pg_temp.ask('f1', pg_temp.takeq('r13')), 'ok', 'take over: a Finance person takes the request of a person who left');
select is((pg_temp.req('r13')).requester_id, pg_temp.i('f1'), 'take over: the caller is the requester');
select is((select data from payment_request_events where request_id = pg_temp.i('r13') and kind = 'taken_over'), jsonb_build_object('from', pg_temp.i('e2'), 'to', pg_temp.i('f1')), 'take over: the history names both people');
do $$ begin perform pg_temp.resend('r13'), pg_temp.ask('pm', pg_temp.decide('r13', 'project')); end $$;
select is(pg_temp.try('f1', pg_temp.decide('r13', 'documents')), '42501 PR_SELF', 'take over: the new requester decides nothing on it');
-- Each step that the new requester decided opens again for another person. The decisions of the others stay.
do $$ begin perform pg_temp.purchase('p16'), pg_temp.request('r16', 'p16', '{"by":"e2"}'), pg_temp.ask('pm', pg_temp.decide('r16', 'project')), pg_temp.ask('f1', pg_temp.decide('r16', 'documents')), pg_temp.ask('f2', pg_temp.decide('r16', 'tax')),
  pg_temp.ask('f3', pg_temp.decide('r16', 'finance', 'return', 'A question')), pg_temp.ask('f1', pg_temp.takeq('r16')); end $$;
select is(pg_temp.ask('f1', pg_temp.sendq('r16')) || ' ' || pg_temp.steps('r16'), 'waiting project done, documents waiting, tax done, finance returned', 'take over: a check that the new requester decided opens again');
select is((select pg_temp.i('f1') = any (s.holder_ids) or not pg_temp.i('f2') = any (s.holder_ids) from payment_request_steps s where s.request_id = pg_temp.i('r16') and s.status = 'waiting'), false, 'take over: for another person');
select is(pg_temp.ask('f2', pg_temp.decide('r16', 'documents')) || ' ' || pg_temp.ask('f3', pg_temp.decide('r16', 'finance')), 'waiting approved', 'take over: and the request goes on');
-- The approver of the purchase takes the request over, and the senior approver is the other person who can decide.
insert into spend_approvers (org_id, project_id, profile_id) values (pg_temp.i('org'), null, pg_temp.i('ex'));
do $$ begin perform pg_temp.purchase('p17', '{"project":null,"approver":"f1"}'), pg_temp.request('r17', 'p17', '{"by":"e2"}');
  perform pg_temp.ask('f1', pg_temp.decide('r17', 'project')), pg_temp.ask('f2', pg_temp.decide('r17', 'documents', 'return', 'Not readable')), pg_temp.ask('f1', pg_temp.takeq('r17')); end $$;
select is(pg_temp.ask('f1', pg_temp.sendq('r17')) || ' ' || pg_temp.steps('r17'), 'waiting project waiting, documents returned, tax waiting', 'take over: so does the project approval that the new requester gave');
delete from spend_approvers where org_id = pg_temp.i('org') and project_id is null and profile_id = pg_temp.i('ex');
update profiles set status = 'active' where id = pg_temp.i('e2');

-- ── link the real order ────────────────────────────────────────────────────────────────────────────
do $$ begin
  perform pg_temp.purchase('q1', '{"status":"Requested","approver":null,"total":100}'), pg_temp.request('l1', 'q1', '{"made":true}'), pg_temp.ask('pm', pg_temp.decide('l1', 'project'));
  perform pg_temp.purchase('o1', '{"status":"Ordered","total":100}'), pg_temp.purchase('o2', '{"supplier":"sup2"}'), pg_temp.purchase('o3', '{"project":"prj2"}'), pg_temp.purchase('o4', '{"status":"Requested","approver":null}'),
    pg_temp.purchase('o5', '{"total":99}'), pg_temp.purchase('o6', '{"currency":"USD"}'), pg_temp.purchase('o7', '{"org":"other"}');
end $$;
select is((select string_agg(k || ' ' || pg_temp.try(k, pg_temp.linkq('l1', 'o1')), ', ' order by k) from unnest(array['ad', 'en', 'ex', 'f1', 'fu', 'fx', 'of', 'pa', 'pm']) k),
  'ad 42501 not authorized, en 42501 not authorized, ex 42501 not authorized, f1 cancelled, fu 42501 LIGHT_ACCOUNT, fx 42501 INACTIVE, of P0002 request not found, pa P0002 request not found, pm 42501 not authorized', 'link: Finance only');
select is((select string_agg(o || ' ' || pg_temp.try('f1', pg_temp.linkq('l1', o)), ', ' order by o) from unnest(array['o2', 'o3', 'o4', 'o5', 'o6', 'o7', 'q1']) o),
  'o2 23514 PR_ORDER_MISMATCH, o3 23514 PR_ORDER_MISMATCH, o4 23514 PR_ORDER_NOT_APPROVED, o5 23514 PR_ABOVE_APPROVED, o6 23514 PR_CURRENCY, o7 P0002 order not found, q1 23514 PR_BAD_STATE', 'link: the order has the supplier, the project, the approval and the money');
select is(pg_temp.ask('f1', pg_temp.linkq('l1', 'o1')), 'cancelled', 'link: the purchase that the request made is cancelled');
select is((select status::text from procurements where id = pg_temp.i('q1')) || ' ' || ((pg_temp.req('l1')).procurement_id = pg_temp.i('o1')) || ' ' || (pg_temp.req('l1')).purchase_made_by_request || ' ' || (pg_temp.req('l1')).status, 'Cancelled true false waiting', 'link: and the request stays open on the order');
select is(pg_temp.steps('l1'), 'project done, documents waiting, tax waiting', 'link: the decisions stay');
select is(pg_temp.try('f1', pg_temp.linkq('l1', 'o5')), '23514 PR_BAD_STATE', 'link: a request on a real order does not move again');
select is(pg_temp.ask('f1', pg_temp.decide('l1', 'documents')) || ' ' || pg_temp.ask('f2', pg_temp.decide('l1', 'tax')) || ' ' || pg_temp.ask('f3', pg_temp.decide('l1', 'finance')), 'waiting waiting approved', 'link: the order takes the bill');
select is((select procurement_id from procurement_invoices where payment_request_id = pg_temp.i('l1')), pg_temp.i('o1'), 'link: on the order');
-- A purchase with a receipt stays.
do $$ begin perform pg_temp.purchase('q2', '{"total":100}'), pg_temp.request('l2', 'q2', '{"made":true}'), pg_temp.purchase('o8', '{"total":100}'); end $$;
set local session_replication_role = replica;
insert into procurement_receipts (id, org_id, procurement_id, status) values (pg_temp.i('gr3'), pg_temp.i('org'), pg_temp.i('q2'), 'Partial');
set local session_replication_role = origin;
select is(pg_temp.try('f1', pg_temp.linkq('l2', 'o8')), 'kept', 'link: a purchase with a record of its own stays');
update payment_requests set supplier_id = null, new_supplier_name = 'Somebody' where id = pg_temp.i('l2');
select is(pg_temp.try('f1', pg_temp.linkq('l2', 'o8')), '23514 PR_NEEDS_SUPPLIER', 'link: the supplier has a record');
update payment_requests set supplier_id = pg_temp.i('sup'), new_supplier_name = null where id = pg_temp.i('l2');
-- The project approval moves with the request while it was given on the facts that the request has now.
create function pg_temp.linked(k text, a numeric) returns text language plpgsql as $$
begin
  perform pg_temp.purchase('q-' || k, '{"status":"Requested","approver":null,"total":100}'), pg_temp.purchase('o-' || k), pg_temp.request(k, 'q-' || k, '{"made":true}'), pg_temp.to_finance(k);
  perform pg_temp.ask('f3', pg_temp.decide(k, 'finance', 'return', 'Look again'));
  update payment_requests set amount = a where id = pg_temp.i(k);
  perform pg_temp.ask('f1', pg_temp.linkq(k, 'o-' || k));
  return pg_temp.ask('en', pg_temp.sendq(k)) || ' ' || pg_temp.steps(k);
end $$;
select is(pg_temp.linked('l3', 100), 'waiting project done, documents waiting, tax done, finance returned', 'link: the same facts keep the project approval, and the documents are checked on the new order');
select is(pg_temp.linked('l4', 90), 'waiting project waiting, documents done, tax done, finance returned', 'link: a changed amount asks for the project approval again');
-- The purchase that the request made goes only when a cancellation of the request would cancel it too. Finance does both here, on a returned request.
create function pg_temp.leaves(k text, change text) returns text language plpgsql as $$
declare q uuid := pg_temp.i('q-' || k);
begin
  perform pg_temp.purchase('q-' || k, '{"total":100}'), pg_temp.purchase('o-' || k), pg_temp.request(k, 'q-' || k, '{"made":true}'), pg_temp.ask('pm', pg_temp.decide(k, 'project', 'return', 'Look again'));
  set local session_replication_role = replica;
  execute replace(change, ':q', quote_literal(q));
  set local session_replication_role = origin;
  return pg_temp.try('f1', pg_temp.linkq(k, 'o-' || k)) || ' ' || pg_temp.try('f1', format('select payment_request_cancel(%L) ->> ''purchase''', pg_temp.i(k)));
end $$;
select is(pg_temp.leaves('u' || n, q), a || ' ' || a, 'link and cancel: ' || why) from (values
  (1, 'cancelled', 'an unused purchase goes', 'select 1'),
  (2, 'kept', 'a purchase with an order number stays', 'update procurements set po_number = ''PO-1'' where id = :q'),
  (3, 'kept', 'a purchase with an order stays', format('insert into purchase_orders (org_id, procurement_id, currency) values (%L, :q, ''IDR'')', pg_temp.i('org'))),
  (4, 'kept', 'a purchase with a receipt stays', format('insert into procurement_receipts (org_id, procurement_id, status) values (%L, :q, ''Partial'')', pg_temp.i('org'))),
  (5, 'kept', 'a purchase with a bill stays', format('insert into procurement_invoices (org_id, procurement_id, status, amount, currency, tax_treatment, tax_amount) values (%L, :q, ''Received'', 1, ''IDR'', ''inclusive'', 0)', pg_temp.i('org'))),
  (6, 'kept', 'a purchase with a payment stays', format('insert into payments (org_id, procurement_id, status, amount, currency) values (%L, :q, ''Scheduled'', 1, ''IDR'')', pg_temp.i('org'))),
  (7, 'kept', 'a purchase with a record in the connected system stays', format('insert into procurement_erp_links (org_id, procurement_id, erp_purchase_document_id) values (%L, :q, gen_random_uuid())', pg_temp.i('org'))),
  (8, 'kept', 'a purchase with another open request stays', format('insert into payment_requests (org_id, number, status, requester_id, procurement_id, doc_kind, amount, tax_treatment, currency, description, round, sent_at) values (%L, ''N-other'', ''waiting'', %L, :q, ''goods'', 1, ''inclusive'', ''IDR'', ''Another'', 1, now())', pg_temp.i('org'), pg_temp.i('en'))),
  (9, 'kept', 'a purchase that is closed stays as it is', 'update procurements set status = ''Cancelled'' where id = :q')) x(n, a, why, q) order by n;

-- ── a connected system ─────────────────────────────────────────────────────────────────────────────
select pg_temp.ready('e1') is not null as ready;
insert into external_domain_ownership (org_id, external_tier, domain) values (pg_temp.i('org'), 'erpnext', 'procurement');
select is(pg_temp.try('f3', pg_temp.decide('e1', 'finance')), 'P0001 PR_ERP_OWNED', 'connected system: refused until its kind is released');
insert into payment_request_erp_release (kind, ready) values ('erpnext', true) on conflict (kind) do update set ready = true;
select pg_temp.bill('d8', 'o8', 1) is not null as billed;
select is(pg_temp.try('f1', pg_temp.linkq('l2', 'o8')), '23514 PR_ERP_ONE_BILL', 'connected system: an order with a bill takes no second one');
do $$ begin perform pg_temp.purchase('o9', '{"total":100}'), pg_temp.request('l9', 'o9'); end $$;
select is(pg_temp.try('f1', pg_temp.linkq('l2', 'o9')), '23514 PR_ERP_ONE_BILL', 'connected system: an order with an open request takes no second one');
-- No bill is made here, so these rules are asked by the approval alone.
select pg_temp.subcontract('p-e1');
select is(pg_temp.try('f3', pg_temp.decide('e1', 'finance')), '23514 PR_SUBCONTRACT_CAPTURE', 'connected system: a subcontract bill goes through its own capture');
select pg_temp.subcontract('p-e1', false);
update organizations set procurement_gates = '{"receipt_before_invoice": true}' where id = pg_temp.i('org');
select is(pg_temp.try('f3', pg_temp.decide('e1', 'finance')), '23514 PR_GATE: gate_receipt_before_invoice', 'connected system: the purchase rules of the organisation hold');
update organizations set procurement_gates = '{}' where id = pg_temp.i('org');
-- One purchase takes one bill, and each place that leads to a bill asks the same question.
select pg_temp.bill('e1b', 'p-e1', 1) is not null as billed;
select is(pg_temp.try('f3', pg_temp.decide('e1', 'finance')), '23514 PR_ERP_ONE_BILL', 'connected system: a purchase that has its bill takes no approval for a second one');
set local session_replication_role = replica; delete from procurement_invoices where id = pg_temp.i('e1b'); set local session_replication_role = origin;
select is(pg_temp.ask('f3', pg_temp.decide('e1', 'finance')), 'approved', 'connected system: the approval is stored');
select is((pg_temp.req('e1')).bill_state || ' ' || pg_temp.bills('e1'), 'to_push 0', 'connected system: and the bill waits for that system');
delete from external_domain_ownership where org_id = pg_temp.i('org');

-- ── similar bills ──────────────────────────────────────────────────────────────────────────────────
do $$ begin perform pg_temp.purchase('p14'), pg_temp.purchase('p15', '{"supplier":"sup2"}'), pg_temp.request('r14', 'p14'), pg_temp.ask('pm', pg_temp.decide('r14', 'project')),
  pg_temp.bill('m1', 'p14', 100, '{"date":"2027-01-01"}'), pg_temp.bill('m2', 'p14', 100, '{"date":"2027-01-01","ref":"INV-7"}'), pg_temp.bill('m3', 'p14', 101, '{"date":"2027-01-01"}'), pg_temp.bill('m4', 'p15', 100, '{"date":"2027-01-01"}'), pg_temp.bill('m5', 'p14', 100, '{"date":"2026-12-31"}'); end $$;
create function pg_temp.similar(u text) returns text language plpgsql as $$
declare v text; begin perform pg_temp.act(u); select string_agg(x ->> 'number', ' ') into v from jsonb_array_elements(payment_request_similar_bills(pg_temp.i('r14'))) x; perform pg_temp.act(null); return coalesce(v, '-'); end $$;
select is((select string_agg(k || ' ' || pg_temp.similar(k), ', ' order by k) from unnest(array['ad', 'en', 'f1', 'of', 'pm']) k), 'ad -, en -, f1 VI-m1, of -, pm -', 'similar bills: Finance sees the bill without a number that has the supplier, amount and date');
select is(pg_temp.try('f1', pg_temp.decide('r14', 'documents')), 'waiting', 'similar bills: they never stop a decision');
-- The screen reads them with the request. A person who is named for the documents check sees them also without the Finance level.
select pg_temp.ask('ad', format('select payment_request_step_people_save(''documents'', %L::uuid[])', array[pg_temp.i('pm2')]));
create function pg_temp.shown(u text) returns text language sql as $$
  select pg_temp.try(u, format('select coalesce((select string_agg(x ->> ''number'', '' '') from jsonb_array_elements(payment_request_detail(%L) -> ''similar_bills'') x), ''-'')', pg_temp.i('r14'))) $$;
select is((select string_agg(k || ' ' || pg_temp.shown(k), ', ' order by k) from unnest(array['ad', 'en', 'ex', 'f1', 'of', 'pm', 'pm2']) k),
  'ad -, en -, ex -, f1 VI-m1, of P0002 payment request not found, pm -, pm2 VI-m1', 'similar bills: the request shows them to Finance and to the holder of the documents check');
select is(pg_temp.try('f1', format('select payment_request_detail(%L) -> ''similar_bills'' -> 0', pg_temp.i('r14')))::jsonb,
  jsonb_build_object('kind', 'bill', 'id', pg_temp.i('m1'), 'procurement_id', pg_temp.i('p14'), 'number', 'VI-m1', 'supplier_name', 'Supplier One', 'invoice_number', null,
    'invoice_date', '2027-01-01', 'amount', 100.00, 'currency', 'IDR'), 'similar bills: each has the facts of SimilarBill in contract.ts');
-- The prices of the purchase stay hidden from a holder who may not see prices. The amounts of the request and its item lines do not.
insert into procurement_items (id, org_id, procurement_id, name, quantity, rate) select pg_temp.i('hp-item'), pg_temp.i('org'), (pg_temp.req('r14')).procurement_id, 'Pipe', 1, 50;
insert into payment_request_match_lines (org_id, request_id, item_id, quantity, rate, recorded_by) values (pg_temp.i('org'), pg_temp.i('r14'), pg_temp.i('hp-item'), 1, 50, pg_temp.i('f1'));
update projects set project_manager_id = pg_temp.i('fu') where id = (pg_temp.req('r14')).project_id;
update profiles set built_in_role = null where id = pg_temp.i('fu');
-- A new project manager names the holders again (3245), so the extra holder comes after.
update payment_request_steps set holder_ids = holder_ids || array[pg_temp.i('e2')] where request_id = pg_temp.i('r14') and step = 'documents';
do $$ begin perform payment_request_refresh_readers(pg_temp.i('r14')); end $$;
create function pg_temp.hidden(u text) returns text language plpgsql as $$
declare d jsonb; begin perform pg_temp.act(u); d := payment_request_detail(pg_temp.i('r14')); perform pg_temp.act(null);
  return concat_ws(' ', 'amount', coalesce(d #>> '{request,amount}', '-'), 'line', coalesce(d #>> '{match_lines,0,rate}', '-'), 'similar', jsonb_array_length(d -> 'similar_bills'), coalesce(d #>> '{similar_bills,0,amount}', '-'), 'order', coalesce(d #>> '{order_comparison,approved_total}', '-')); end $$;
select is(pg_temp.hidden('e2'), 'amount 100.00 line 50 similar 1 100.00 order 1000.00', 'prices: a holder reads the order and the similar bill while prices are not hidden');
update organizations set hide_prices_from_requesters = true where id = pg_temp.i('org');
select is(pg_temp.hidden('e2'), 'amount 100.00 line 50 similar 1 - order -', 'prices: a holder who may not see prices reads the amounts of the request only');
select is(pg_temp.hidden('en'), 'amount 100.00 line 50 similar 0 - order -', 'prices: so does the requester');
select is(pg_temp.hidden('fu'), 'amount - line - similar 0 - order -', 'prices: another reader who may not see prices reads no amount');
select is(pg_temp.hidden('f1'), 'amount 100.00 line 50 similar 1 100.00 order 1000.00', 'prices: Finance reads all of them');
update organizations set hide_prices_from_requesters = false where id = pg_temp.i('org');

select is((select coalesce(string_agg(p.proname, ', '), '') from pg_proc p where p.pronamespace = 'public'::regnamespace
            and p.proname in ('payment_request_lock', 'payment_request_current_steps', 'payment_request_net', 'payment_request_live_bill_net', 'payment_request_erp_one_bill_refusal', 'payment_request_project_covered', 'payment_request_received_covers', 'payment_request_open_next',
                              'payment_request_assert_tax', 'payment_request_assert_bill_fits', 'payment_request_similar_bills', 'payment_request_requested_by', 'payment_request_cancel_unused_purchase')
            and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('service_role', p.oid, 'execute'))), '', 'no role calls an internal part');
select is((select x #>> '{order_comparison,billed_total}' || ' ' || (x #>> '{order_comparison,this_request}') from (select pg_temp.act('f1'), payment_request_detail(pg_temp.i('r1')) as x) y), '0.00 100.00', 'the order comparison leaves the own bill out');
select pg_temp.act(null);
select * from finish();
rollback;
