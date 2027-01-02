-- 3243_payment_request_payer_guard.test.sql. Migration under test: 3243.
-- The requester and the approver do not pay the bill of a payment request, by any way to record a payment. A bill that nobody requested is paid as before.
-- People: en requests, pm approves the project, f1 checks the documents, f2 the tax, f3 gives the Finance approval. f1 and f2 may pay.
-- MUTATION NOTES (break the line tagged in 3243; an assertion of the named section must go red; restore):
--   refusal ....... mut:pr_payer_requester (and both arms of payment_request_requested_by in 3241), pr_payer_approver, pr_payer_null_bill, pr_payer_tax, pr_payer_pending
--   create ........ mut:pr_payer_trigger
--   open amount ... mut:pr_over_open, pr_over_planned, pr_over_scope
--   paid step ..... mut:pr_paid_branch, pr_paid_open, pr_keeps_open, pr_step_guards, pr_step_scheduled, pr_step_bills, pr_step_refuse
begin;
create extension if not exists pgtap;
select no_plan();
\ir 3240_payment_request_fixture.inc
-- A purchase with an approved request k by this person, and its bill.
create function pg_temp.approved(k text, who text default 'en', p jsonb default '{}') returns text language plpgsql as $$
begin
  perform pg_temp.purchase('p-' || k, p), pg_temp.request(k, 'p-' || k, jsonb_build_object('by', who));
  perform pg_temp.to_finance(k);
  return pg_temp.ask('f3', pg_temp.decide(k, 'finance'));
end $$;
create function pg_temp.pay(p text, b uuid, a numeric) returns text language sql as $$ select format('select (create_payment(%L, %L, null, null, null, %L)).status', pg_temp.i(p), b, a) $$;
create function pg_temp.paid(p text) returns text language sql as $$ select format('select transition_procurement(%L, ''Paid'')::text', pg_temp.i(p)) $$;
create function pg_temp.b(k text) returns uuid language sql as $$ select bill_id from payment_requests where id = pg_temp.i(k) $$;
-- The payments of a purchase: the request or "direct" or "none", the status and the amount.
create function pg_temp.pays(p text) returns text language sql as $$
  select coalesce(string_agg(x.v, ', ' order by x.v), '') from (select concat_ws(' ', case when y.invoice_id is null then 'none' else coalesce(r.number, 'direct') end, y.status, y.amount) as v
    from payments y left join procurement_invoices i on i.id = y.invoice_id left join payment_requests r on r.id = i.payment_request_id where y.procurement_id = pg_temp.i(p)) x $$;
create function pg_temp.refusal(p text, b uuid, u text) returns text language sql as $$ select coalesce(split_part(payment_request_payer_refusal(pg_temp.i(p), b, pg_temp.i(u)), ':', 1), 'ok') $$;
-- Turns a purchase to Paid and answers the result, the purchase and its payments. Everything is taken back.
create function pg_temp.step(u text, p text) returns text language plpgsql as $$
declare v text;
begin
  begin
    v := pg_temp.ask(u, pg_temp.paid(p));
    v := concat_ws(' | ', v, (select status from procurements where id = pg_temp.i(p)), nullif(pg_temp.pays(p), ''));
    raise exception 'undo' using errcode = 'UNDO0';
  exception when sqlstate 'UNDO0' then null; end;
  reset role; perform pg_temp.act(null);
  return v;
end $$;

-- ── refusal ────────────────────────────────────────────────────────────────────────────────────────
select is(pg_temp.approved('r1'), 'approved', 'refusal: a request with its bill');
select pg_temp.bill('d1', 'p-r1', 40) is not null as billed;
select is((select string_agg(u || ' ' || pg_temp.refusal('p-r1', pg_temp.b('r1'), u), ', ' order by u) from unnest(array['ad', 'en', 'f1', 'f2', 'f3', 'pm']) u),
  'ad ok, en PR_PAYER_REQUESTER, f1 ok, f2 ok, f3 PR_PAYER_APPROVER, pm ok', 'refusal: the requester and the Finance approver, and nobody else');
select is((select string_agg(u || ' ' || pg_temp.refusal('p-r1', null, u), ', ' order by u) from unnest(array['en', 'f1', 'f3']) u), 'en PR_PAYER_REQUESTER, f1 ok, f3 PR_PAYER_APPROVER', 'refusal: a payment without a bill covers the requested bill too');
select is(pg_temp.refusal('p-r1', pg_temp.i('d1'), 'en') || ' ' || pg_temp.refusal('p-r1', pg_temp.i('d1'), 'f3'), 'ok ok', 'refusal: a direct bill has none of these rules');
update organizations set payment_requests_enabled = false where id = pg_temp.i('org');
select is(pg_temp.refusal('p-r1', pg_temp.b('r1'), 'f3'), 'PR_PAYER_APPROVER', 'refusal: the rule stays when payment requests are off');
update organizations set payment_requests_enabled = true where id = pg_temp.i('org');
do $$ begin perform pg_temp.purchase('p-t1'), pg_temp.request('t1', 'p-t1', '{"handling":"fast_track"}'), pg_temp.ask('f1', pg_temp.decide('t1', 'fast_track')); end $$;
select is((select string_agg(u || ' ' || pg_temp.refusal('p-t1', pg_temp.b('t1'), u), ', ' order by u) from unnest(array['en', 'f1', 'f2']) u), 'en PR_PAYER_REQUESTER, f1 PR_PAYER_APPROVER, f2 PR_TAX_NOT_CHOSEN', 'refusal: a fast track bill also waits for its tax');
update payment_requests set tax_confirmed_at = now() where id = pg_temp.i('t1');
select is(pg_temp.refusal('p-t1', pg_temp.b('t1'), 'f2'), 'ok', 'refusal: and then it is paid');
-- A request that two people took over: everybody who requested it stays barred from its bill.
do $$ begin
  perform pg_temp.purchase('p-h1'), pg_temp.request('h1', 'p-h1', '{"by":"f1"}'), pg_temp.ask('pm', pg_temp.decide('h1', 'project', 'return', 'Look again'));
  update profiles set status = 'disabled' where id = pg_temp.i('f1');
  perform pg_temp.ask('f2', format('select payment_request_take_over(%L)::text', pg_temp.i('h1')));
  update profiles set status = 'disabled' where id = pg_temp.i('f2');
  perform pg_temp.ask('f3', format('select payment_request_take_over(%L)::text', pg_temp.i('h1'))), pg_temp.bill('b-h1', 'p-h1', 100);
  update profiles set status = 'active' where id in (pg_temp.i('f1'), pg_temp.i('f2'));
  update procurement_invoices set payment_request_id = pg_temp.i('h1') where id = pg_temp.i('b-h1');
  update payment_requests set status = 'approved', bill_id = pg_temp.i('b-h1'), bill_state = 'done', finance_approver_id = pg_temp.i('ex') where id = pg_temp.i('h1');
end $$;
select is((select string_agg(u || ' ' || pg_temp.refusal('p-h1', pg_temp.i('b-h1'), u) || ' ' || pg_temp.refusal('p-h1', null, u), ', ' order by u) from unnest(array['ad', 'ex', 'f1', 'f2', 'f3']) u),
  'ad ok ok, ex PR_PAYER_APPROVER PR_PAYER_APPROVER, f1 PR_PAYER_REQUESTER PR_PAYER_REQUESTER, f2 PR_PAYER_REQUESTER PR_PAYER_REQUESTER, f3 PR_PAYER_REQUESTER PR_PAYER_REQUESTER', 'refusal: every earlier requester, as the requester');
select is(pg_temp.try('f1', format('select (create_payment(%L, %L, null, null, null, 100)).status', pg_temp.i('p-h1'), pg_temp.i('b-h1'))), '42501 PR_PAYER_REQUESTER', 'refusal: an earlier requester who is active again records no payment');
-- An approved request that waits for the connected system.
do $$ begin perform pg_temp.purchase('p-w1'), pg_temp.request('w1', 'p-w1', '{"open":false}'), pg_temp.bill('d2', 'p-w1', 100), pg_temp.bill('d3', 'p-w1', 100); end $$;
update payment_requests set status = 'approved', bill_state = 'to_push', finance_approver_id = pg_temp.i('f3') where id = pg_temp.i('w1');
set local session_replication_role = replica;
update procurement_invoices set erp_docstatus = 1 where id = pg_temp.i('d3');
set local session_replication_role = origin;
select is(pg_temp.refusal('p-w1', null, 'f1') || ' ' || pg_temp.refusal('p-w1', pg_temp.i('d3'), 'f1') || ' ' || pg_temp.refusal('p-w1', pg_temp.i('d2'), 'f1'), 'PR_BILL_PENDING PR_BILL_PENDING ok', 'refusal: a bill that is on its way is not paid unseen');
select is(has_function_privilege('service_role', 'public.payment_request_payer_refusal(uuid,uuid,uuid)', 'execute') and not has_function_privilege('authenticated', 'public.payment_request_payer_refusal(uuid,uuid,uuid)', 'execute'), true, 'refusal: the service role asks it, a person does not');

-- ── create_payment and direct writes ───────────────────────────────────────────────────────────────
select is(pg_temp.try('f3', pg_temp.pay('p-r1', pg_temp.b('r1'), 100)), '42501 PR_PAYER_APPROVER', 'create: the approver does not pay the bill');
select is(pg_temp.try('f3', pg_temp.pay('p-r1', null, 100)), '42501 PR_PAYER_APPROVER', 'create: nor the purchase as a whole');
select is(pg_temp.try('f3', pg_temp.pay('p-r1', pg_temp.i('d1'), 40)), 'Scheduled', 'create: but the direct bill beside it');
select is(pg_temp.try('f1', pg_temp.pay('p-r1', pg_temp.b('r1'), 100)), 'Scheduled', 'create: another Finance person pays the bill');
select is(pg_temp.try('ad', pg_temp.pay('p-r1', pg_temp.b('r1'), 100)), 'Scheduled', 'create: an Admin who had no part in it does too');
select is((select string_agg(u || ' ' || pg_temp.try(u, pg_temp.pay('p-r1', pg_temp.b('r1'), 100)), ', ' order by u) from unnest(array['en', 'fu', 'fx', 'of', 'pa']) u),
  'en 42501 not authorized, fu 42501 LIGHT_ACCOUNT, fx 42501 INACTIVE, of 42501 not authorized, pa 42501 not authorized', 'create: everybody else is refused as before');
select is(pg_temp.approved('r2', 'ad'), 'approved', 'create: a request by the Admin');
select is(pg_temp.try('ad', pg_temp.pay('p-r2', pg_temp.b('r2'), 100)), '42501 PR_PAYER_REQUESTER', 'create: the Admin is not exempt');
select is(pg_temp.try('f1', format('insert into payments (procurement_id, invoice_id, status, amount) values (%L, %L, ''Paid'', 1)', pg_temp.i('p-r1'), pg_temp.b('r1'))), '42501 permission denied for table payments', 'create: nobody writes a payment directly');
-- A write without a signed-in person is the mirror of the connected system.
select lives_ok(format('insert into payments (org_id, procurement_id, invoice_id, status, amount, currency) values (%L, %L, %L, ''Scheduled'', 1, ''IDR'')', pg_temp.i('org'), pg_temp.i('p-r1'), pg_temp.b('r1')), 'create: the mirror of a connected system passes');
delete from payments where procurement_id = pg_temp.i('p-r1');

-- ── the open amount of a bill ──────────────────────────────────────────────────────────────────────
select is(pg_temp.try('f3', pg_temp.pay('p-r1', pg_temp.i('d1'), 40.01)), '23514 PR_BILL_OVER_OPEN', 'open amount: money for a direct bill never pays the requested bill beside it');
select is(pg_temp.try('f1', pg_temp.pay('p-r1', pg_temp.b('r1'), 100.01)), '23514 PR_BILL_OVER_OPEN', 'open amount: nor the other way');
do $$ begin perform pg_temp.ask('f1', pg_temp.pay('p-r1', pg_temp.b('r1'), 70)); end $$;
select is(pg_temp.try('f1', pg_temp.pay('p-r1', pg_temp.b('r1'), 30.01)) || ' ' || pg_temp.try('f1', pg_temp.pay('p-r1', pg_temp.b('r1'), 30)), '23514 PR_BILL_OVER_OPEN Scheduled', 'open amount: what is planned for a bill counts');
set local session_replication_role = replica;
update payments set amount = 101 where procurement_id = pg_temp.i('p-r1');
set local session_replication_role = origin;
select is(pg_temp.step('f1', 'p-r1'), '23514 PR_BILL_OVER_OPEN | Vendor Invoiced | N-r1 Scheduled 101.00', 'open amount: a planned payment above it does not become Paid');
delete from payments where procurement_id = pg_temp.i('p-r1');

-- ── the Paid step ──────────────────────────────────────────────────────────────────────────────────
-- Purchase p-r1 has the requested bill (100) and the direct bill d1 (40). pm approved the purchase, so pm never pays it.
select is(pg_temp.step('f1', 'p-r1'), 'ok | Paid | none Paid 140.00', 'paid step: a person who may pay every bill records one payment for the purchase');
select is(pg_temp.step('f3', 'p-r1'), 'ok | Vendor Invoiced | direct Paid 40.00', 'paid step: the approver of the request pays the direct bill only, and the other bill keeps the purchase open');
select is(pg_temp.step('en', 'p-r1'), '42501 not authorized for transition Vendor Invoiced -> Paid | Vendor Invoiced', 'paid step: the requester has no right to it, as before');
select is(pg_temp.step('pm', 'p-r1'), '42501 separation of duties: approver cannot pay own procurement | Vendor Invoiced', 'paid step: the approver of the purchase is refused, as before');
select is(pg_temp.approved('r3'), 'approved', 'paid step: a purchase with only the requested bill');
select is(pg_temp.step('f3', 'p-r3'), '42501 PR_PAYER_APPROVER | Vendor Invoiced', 'paid step: the approver may pay nothing and is refused');
select is(pg_temp.step('f1', 'p-r3'), 'ok | Paid | N-r3 Paid 100.00', 'paid step: another person pays it, and the payment names the bill');
-- Scheduled payments on both bills.
do $$ begin perform pg_temp.ask('f1', pg_temp.pay('p-r1', pg_temp.i('d1'), 40)), pg_temp.ask('f1', pg_temp.pay('p-r1', pg_temp.b('r1'), 100)); end $$;
select is(pg_temp.step('f3', 'p-r1'), 'ok | Vendor Invoiced | direct Paid 40.00, N-r1 Scheduled 100.00', 'paid step: of the scheduled payments only the direct one becomes Paid, and the purchase stays open for the other');
select is(pg_temp.step('f1', 'p-r1'), 'ok | Paid | direct Paid 40.00, N-r1 Paid 100.00', 'paid step: a person who may pay both pays both');
delete from payments where procurement_id = pg_temp.i('p-r1') and invoice_id = pg_temp.b('r1');
select is(pg_temp.step('f3', 'p-r1'), 'ok | Vendor Invoiced | direct Paid 40.00', 'paid step: with only the direct bill scheduled it is paid, and the purchase stays open');
select is(pg_temp.step('f1', 'p-r1'), 'ok | Paid | direct Paid 40.00, N-r1 Paid 100.00', 'paid step: a bill without a payment is paid beside the scheduled one before the purchase is Paid');
-- The approver pays first and another person ends the purchase.
do $$ begin perform pg_temp.ask('f3', pg_temp.paid('p-r1')); end $$;
select is(pg_temp.step('f3', 'p-r1'), '42501 PR_PAYER_APPROVER | Vendor Invoiced | direct Paid 40.00', 'paid step: the approver has nothing more to pay');
select is(pg_temp.step('f1', 'p-r1'), 'ok | Paid | direct Paid 40.00, N-r1 Paid 100.00', 'paid step: another person pays the rest and the purchase is Paid');
select is((select string_agg(to_status::text, ' ') from procurement_status_events where procurement_id = pg_temp.i('p-r1') and to_status = 'Paid'), null, 'paid step: an open purchase has no Paid event');
delete from payments where procurement_id = pg_temp.i('p-r1');
do $$ begin perform pg_temp.ask('f1', pg_temp.pay('p-r1', pg_temp.b('r1'), 100)); end $$;
select is(pg_temp.step('f3', 'p-r1'), '42501 PR_PAYER_APPROVER | Vendor Invoiced | N-r1 Scheduled 100.00', 'paid step: with only the requested bill scheduled the approver is refused');
set local session_replication_role = replica;
update payments set status = 'Paid' where procurement_id = pg_temp.i('p-r1');
set local session_replication_role = origin;
select is(pg_temp.step('f3', 'p-r1'), '42501 PR_PAYER_APPROVER | Vendor Invoiced | N-r1 Paid 100.00', 'paid step: with nothing scheduled the approver does not close the purchase');
select is(pg_temp.step('f1', 'p-r1'), 'ok | Paid | N-r1 Paid 100.00', 'paid step: another person does');
-- The withheld tax and an exclusive tax are in the amount.
do $$ begin perform pg_temp.purchase('p-r4'), pg_temp.request('r4', 'p-r4', '{"treatment":"exclusive","tax":11}'), pg_temp.to_finance('r4', 'pph23', 2), pg_temp.ask('f3', pg_temp.decide('r4', 'finance')), pg_temp.bill('d4', 'p-r4', 40); end $$;
select is(pg_temp.step('f1', 'p-r4'), 'ok | Paid | none Paid 149.00', 'paid step: 100 plus 11 less 2, and 40');
select is(pg_temp.step('f3', 'p-r4'), 'ok | Vendor Invoiced | direct Paid 40.00', 'paid step: and the direct bill alone for the approver');
-- A back-charge is not owed to the supplier, and a part that is paid is not paid again.
set local session_replication_role = replica;
update procurement_invoices set deduction_amount = 9 where id = pg_temp.b('r4');
update procurement_invoices set deduction_amount = 5 where id = pg_temp.i('d4');
set local session_replication_role = origin;
select is(pg_temp.step('f1', 'p-r4'), 'ok | Paid | none Paid 135.00', 'paid step: one payment for the purchase is less the back-charges');
select is(pg_temp.step('f3', 'p-r4'), 'ok | Vendor Invoiced | direct Paid 35.00', 'paid step: and so is the payment of one bill');
-- A fast track bill without its tax.
update payment_requests set tax_confirmed_at = null where id = pg_temp.i('t1');
select is(pg_temp.step('f2', 'p-t1'), '23514 PR_TAX_NOT_CHOSEN | Vendor Invoiced', 'paid step: a fast track bill waits for its tax');
-- The Project Administrator requested one bill and may record the payment of the other.
select is(pg_temp.approved('r5', 'pa'), 'approved', 'paid step: a request by the Project Administrator');
select is(pg_temp.step('pa', 'p-r5'), '42501 PR_PAYER_REQUESTER | Vendor Invoiced', 'paid step: who does not pay that bill');
select pg_temp.bill('d5', 'p-r5', 40) is not null as billed;
select is(pg_temp.step('pa', 'p-r5'), 'ok | Vendor Invoiced | direct Paid 40.00', 'paid step: and pays the direct bill beside it');
-- The bill of an approved request is on its way from the connected system.
select is(pg_temp.step('f1', 'p-w1'), 'ok | Vendor Invoiced | direct Paid 100.00', 'paid step: a bill that is not here yet keeps the purchase open');
-- The guards of the purchase stop the person also while the purchase stays open.
set local session_replication_role = replica;
update procurements set approved_total_value = 20 where id = pg_temp.i('p-r5');
set local session_replication_role = origin;
select is(pg_temp.step('pa', 'p-r5'), '23514 PR_ABOVE_APPROVED | Vendor Invoiced', 'paid step: a purchase with bills above its approved amount is not paid in part');

-- ── a purchase without a request ───────────────────────────────────────────────────────────────────
do $$ begin perform pg_temp.purchase('q1', '{"status":"Vendor Invoiced"}'), pg_temp.bill('d6', 'q1', 60), pg_temp.bill('d7', 'q1', 40); end $$;
select is(pg_temp.step('f3', 'q1') || ' / ' || pg_temp.step('pa', 'q1'), 'ok | Paid | none Paid 100.00 / ok | Paid | none Paid 100.00', 'no request: Finance and the Project Administrator pay as before');
select is(pg_temp.try('pa', format('select (create_procurement_invoice(%L, ''Received'', current_date, ''INV-Q'', 10, null, null, null, ''exclusive'', 0)).status', pg_temp.purchase('q3', '{"status":"Received"}'))), 'Received', 'no request: the Project Administrator records a direct bill as before');
select is(pg_temp.try('f3', pg_temp.pay('q1', pg_temp.i('d7'), 50)), 'Scheduled', 'no request: a payment of a bill keeps the limit of its purchase');
select pg_temp.purchase('q2', '{"status":"Ordered","total":70}') is not null as purchase;
select is(pg_temp.step('f3', 'q2'), 'ok | Paid | none Paid 70.00', 'no request: a purchase without a bill is paid as before');

select is((select count(*) || coalesce(string_agg(p.proname, ', ') filter (where has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('service_role', p.oid, 'execute')), '') from pg_proc p where p.pronamespace = 'public'::regnamespace
            and p.proname in ('payment_request_payment_guard', 'payment_request_purchase_has_bill', 'payment_request_pay_step', 'payment_request_keeps_purchase_open', 'payment_request_pay_refusal', 'payment_request_raise_refusal')), '6', 'no role calls an internal part');
select * from finish();
rollback;
