-- 3242_payment_request_fast_track.test.sql. Migrations under test: 3242, and the fast track check of 3241.
-- A request moves to the fast track and back, one check approves it, and its withheld tax is chosen before the first payment.
-- MUTATION NOTES (break the line tagged in 3242; an assertion of the named section must go red; restore):
--   move ......... mut:pr_move_holder, pr_move_state, pr_move_reason, pr_move_off, pr_move_erp
--   first tax .... mut:pr_first_tax_role, pr_first_tax_erp, pr_first_tax_org, pr_first_tax_payer, pr_first_tax_fast, pr_first_tax_paid
--   bills ........ mut:pr_bills_role, pr_bills_estimate, pr_bills_fast, pr_bills_unpaid
begin;
create extension if not exists pgtap;
select no_plan();
\ir 3240_payment_request_fixture.inc
create function pg_temp.move(k text, h text, why text default 'The supplier waits') returns text language sql as $$ select format('select payment_request_move_route(%L, %L, %L) ->> ''opened_steps''', pg_temp.i(k), h, why) $$;
create function pg_temp.tax(b uuid, t text default null, a numeric default 0) returns text language sql as $$ select format('select payment_request_set_first_payment_tax(%L, %L, %L)::text', b, t, a) $$;
create function pg_temp.pay(k text, a numeric) returns text language sql as $$ select format('select (create_payment(%L, %L, null, null, null, %L)).status', r.procurement_id, r.bill_id, a) from pg_temp.req(k) r $$;
create function pg_temp.fast(u text) returns text language sql as $$
  select pg_temp.try(u, 'select string_agg(concat_ws('' '', x ->> ''number'', x ->> ''tax_confirmed'', x ->> ''estimated_withheld'', x ->> ''estimated_withheld_type''), '', '' order by x ->> ''number'') from jsonb_array_elements(payment_request_fast_track_bills()) x') $$;

-- ── move ───────────────────────────────────────────────────────────────────────────────────────────
do $$ begin perform pg_temp.purchase('p1'), pg_temp.request('r1', 'p1'), pg_temp.ask('pm', pg_temp.decide('r1', 'project')), pg_temp.ask('f1', pg_temp.decide('r1', 'documents')); end $$;
select is((select string_agg(k || ' ' || pg_temp.try(k, pg_temp.move('r1', 'fast_track')), ', ' order by k) from unnest(array['ad', 'e2', 'en', 'ex', 'f1', 'fu', 'fx', 'of', 'pm']) k),
  'ad 42501 PR_NOT_HOLDER, e2 P0002 request not found, en 42501 PR_NOT_HOLDER, ex ["fast_track"], f1 ["fast_track"], fu 42501 LIGHT_ACCOUNT, fx 42501 INACTIVE, of P0002 request not found, pm 42501 PR_NOT_HOLDER', 'move: the people who may do the fast track check');
select is(pg_temp.try('f1', pg_temp.move('r1', 'fast_track', ' ')), '23514 PR_REASON_REQUIRED', 'move: it needs a reason');
select is(pg_temp.try('f1', pg_temp.move('r1', 'urgent')), '23514 PR_BAD_STATE', 'move: a normal request is not moved to urgent');
select is(pg_temp.try('f1', pg_temp.move('r1', 'slow')), '22023 unknown handling', 'move: to a known route');
update payment_request_settings set fast_track_enabled = false where org_id = pg_temp.i('org');
select is(pg_temp.try('f1', pg_temp.move('r1', 'fast_track')), '23514 PR_FAST_OFF', 'move: not while the fast track is off');
update payment_request_settings set fast_track_enabled = true where org_id = pg_temp.i('org');
update organizations set payment_requests_enabled = false where id = pg_temp.i('org');
select is(pg_temp.try('f1', pg_temp.move('r1', 'fast_track')), 'P0001 PR_OFF', 'move: not while payment requests are off');
update organizations set payment_requests_enabled = true where id = pg_temp.i('org');
select is(pg_temp.ask('f1', pg_temp.move('r1', 'fast_track')), '["fast_track"]', 'move: the request goes to the fast track');
select is(pg_temp.steps('r1'), 'project done, documents done, tax not_used, fast_track waiting', 'move: earlier decisions stay and the waiting check is not used');
select is((pg_temp.req('r1')).handling || ': ' || (pg_temp.req('r1')).handling_reason, 'fast_track: The supplier waits', 'move: the request keeps the reason');
select is(pg_temp.notices('en', 'r1') || ' / ' || pg_temp.notices('ex', 'r1'), 'The route of your payment request changed / Payment request waiting for you, Payment request waiting for you', 'move: the requester and the new holders are told');
select is(pg_temp.ask('f2', pg_temp.move('r1', 'normal')), '["tax"]', 'move: back on the normal route only the open check is asked');
select is(pg_temp.steps('r1'), 'project done, documents done, tax waiting, fast_track not_used', 'move: the decisions from before still count');
select is((pg_temp.req('r1')).handling_reason, null, 'move: a normal request has no reason');
select is(pg_temp.ask('f2', pg_temp.decide('r1', 'tax')) || ' ' || pg_temp.ask('f3', pg_temp.decide('r1', 'finance')), 'waiting approved', 'move: and the request reaches its bill');
select is(pg_temp.try('f1', pg_temp.move('r1', 'fast_track')), '23514 PR_BAD_STATE', 'move: an approved request does not move');
do $$ begin perform pg_temp.purchase('p2'), pg_temp.request('r2', 'p2'); end $$;
select is(pg_temp.ask('f1', pg_temp.move('r2', 'fast_track')) || ' ' || pg_temp.ask('f1', pg_temp.move('r2', 'urgent')) || ' ' || pg_temp.steps('r2'), '["fast_track"] ["project"] project waiting, fast_track not_used', 'move: back before any decision starts at the project approval');
do $$ begin perform pg_temp.purchase('p2b'), pg_temp.request('r2b', 'p2b'); perform pg_temp.to_finance('r2b'); end $$;
select is(pg_temp.ask('f1', pg_temp.move('r2b', 'fast_track')) || ' ' || pg_temp.ask('f1', pg_temp.move('r2b', 'normal')) || ' ' || pg_temp.steps('r2b'), '["fast_track"] ["finance"] project done, documents done, tax done, finance waiting, fast_track not_used', 'move: and after every check at the Finance approval');
insert into external_domain_ownership (org_id, external_tier, domain) values (pg_temp.i('org'), 'erpnext', 'procurement');
insert into payment_request_erp_release (kind, ready) values ('erpnext', true) on conflict (kind) do update set ready = true;
select is(pg_temp.try('f1', pg_temp.move('r2', 'fast_track')), '23514 PR_FAST_ERP', 'move: not while a connected system owns purchases');
delete from external_domain_ownership where org_id = pg_temp.i('org');

-- ── the one check ──────────────────────────────────────────────────────────────────────────────────
do $$ begin perform pg_temp.purchase('p3'), pg_temp.request('r3', 'p3', '{"handling":"fast_track","amount":111,"tax":11}'); end $$;
select is((select string_agg(k || ' ' || pg_temp.try(k, pg_temp.decide('r3', 'fast_track')), ', ' order by k) from unnest(array['ad', 'en', 'ex', 'f1', 'fu', 'fx', 'of', 'pm']) k),
  'ad 42501 PR_NOT_HOLDER, en 42501 PR_SELF, ex approved, f1 approved, fu 42501 LIGHT_ACCOUNT, fx 42501 INACTIVE, of P0002 step not found, pm 42501 PR_NOT_HOLDER', 'check: an Executive or a Finance person approves alone');
select is(pg_temp.try('f1', pg_temp.decide('r3', 'fast_track', 'approve', null, 'pph23', 2)), '23514 PR_TAX_TYPE', 'check: it records no withheld tax');
select is(pg_temp.ask('f1', pg_temp.decide('r3', 'fast_track')), 'approved', 'check: the request is approved');
select is((select b.withheld_amount || ' ' || coalesce(b.withheld_pph_type, 'none') from procurement_invoices b where b.payment_request_id = pg_temp.i('r3')), '0.00 none', 'check: the bill has no withheld tax yet');
select is((pg_temp.req('r3')).fast_track_checker_id = pg_temp.i('f1') and (pg_temp.req('r3')).finance_approver_id is null and (pg_temp.req('r3')).tax_confirmed_at is null, true, 'check: the request names the checker and no chosen tax');
-- A purchase that is not approved yet takes its normal approval from the same person, or the check is refused.
do $$ begin perform pg_temp.purchase('p4', '{"status":"Requested","approver":null,"total":100}'), pg_temp.request('r4', 'p4', '{"made":true,"handling":"fast_track"}'); end $$;
select is(pg_temp.ask('f1', pg_temp.decide('r4', 'fast_track')) like '42501 approval routing%', true, 'check: a checker who may not approve the purchase is refused');
select is((select status::text from procurements where id = pg_temp.i('p4')) || ' ' || pg_temp.steps('r4'), 'Requested fast_track waiting', 'check: and nothing changed');
select is(pg_temp.ask('ex', pg_temp.decide('r4', 'fast_track')), 'approved', 'check: one who may approve it does both');
select is((select status || ' ' || (approved_by_id = pg_temp.i('ex')) from procurements where id = pg_temp.i('p4')) || ' ' || pg_temp.steps('r4'), 'Vendor Invoiced true fast_track done', 'check: the purchase has its approver, and the bill moved it on');
do $$ begin perform pg_temp.purchase('p5', '{"total":99}'), pg_temp.request('r5', 'p5', '{"handling":"fast_track"}'); end $$;
select is(pg_temp.try('ex', pg_temp.decide('r5', 'fast_track')), '23514 PR_ABOVE_APPROVED', 'check: the approved amount holds here too');
select is(pg_temp.ask('ex', pg_temp.decide('r5', 'fast_track', 'return', 'Too much')) || ' ' || (pg_temp.req('r5')).status, 'returned returned', 'check: it may return the request');

-- ── the withheld tax before the first payment ──────────────────────────────────────────────────────
select is(pg_temp.try('f2', pg_temp.pay('r3', 100)), '23514 PR_TAX_NOT_CHOSEN', 'first tax: no payment before the tax is chosen');
select is((select string_agg(k || ' ' || pg_temp.try(k, pg_temp.tax((pg_temp.req('r3')).bill_id, 'pph23', 2)), ', ' order by k) from unnest(array['ad', 'en', 'ex', 'f1', 'f2', 'fu', 'fx', 'of', 'pa', 'pm']) k),
  'ad ok, en 42501 not authorized, ex 42501 not authorized, f1 42501 PR_PAYER_APPROVER, f2 ok, fu 42501 LIGHT_ACCOUNT, fx 42501 INACTIVE, of P0002 bill not found, pa 42501 not authorized, pm 42501 not authorized', 'first tax: Finance or an Admin who may pay the bill');
select is(pg_temp.try('f2', pg_temp.tax((pg_temp.req('r3')).bill_id, 'pph23', 0)) || ', ' || pg_temp.try('f2', pg_temp.tax((pg_temp.req('r3')).bill_id, null, 3)), '23514 PR_TAX_TYPE, 23514 PR_TAX_TYPE', 'first tax: a type with its amount, or none');
select is(pg_temp.try('f2', pg_temp.tax((pg_temp.req('r1')).bill_id)), '23514 PR_BAD_STATE', 'first tax: not on a bill of the normal route');
select pg_temp.bill('d1', 'p3', 5) is not null as billed;
select is(pg_temp.try('f2', pg_temp.tax(pg_temp.i('d1'))), '23514 PR_BAD_STATE', 'first tax: not on a direct bill');
-- The switch goes off after the bill was made. The tax is chosen and the bill is paid, by the same people and with the same checks.
update organizations set payment_requests_enabled = false where id = pg_temp.i('org');
select is((select string_agg(k || ' ' || pg_temp.try(k, pg_temp.tax((pg_temp.req('r3')).bill_id, 'pph23', 2)), ', ' order by k) from unnest(array['ad', 'en', 'f1', 'f2', 'fu', 'of', 'pm']) k),
  'ad ok, en 42501 not authorized, f1 42501 PR_PAYER_APPROVER, f2 ok, fu 42501 LIGHT_ACCOUNT, of P0002 bill not found, pm 42501 not authorized', 'first tax, switch off: the same people choose it');
select is(pg_temp.try('f2', pg_temp.tax((pg_temp.req('r3')).bill_id, 'pph23', 0)) || ', ' || pg_temp.try('f2', pg_temp.tax((pg_temp.req('r1')).bill_id)), '23514 PR_TAX_TYPE, 23514 PR_BAD_STATE', 'first tax, switch off: every other check stays');
create function pg_temp.tax_then_pay(u text, k text) returns text language plpgsql as $$
declare v text; begin
  begin v := pg_temp.ask(u, pg_temp.tax((pg_temp.req(k)).bill_id, 'pph23', 2)) || ' ' || pg_temp.ask(u, pg_temp.pay(k, 50)); raise exception 'undo' using errcode = 'UNDO0';
  exception when sqlstate 'UNDO0' then return v; end;
end $$;
select is(pg_temp.try('f2', pg_temp.pay('r3', 50)) || ' > ' || pg_temp.tax_then_pay('f2', 'r3'), '23514 PR_TAX_NOT_CHOSEN > ok Scheduled', 'first tax, switch off: the bill is paid after the choice');
insert into external_domain_ownership (org_id, external_tier, domain) values (pg_temp.i('org'), 'erpnext', 'procurement');
update payment_request_erp_release set ready = false where kind = 'erpnext';
select is(pg_temp.try('f2', pg_temp.tax((pg_temp.req('r3')).bill_id, 'pph23', 2)), 'P0001 PR_ERP_OWNED', 'first tax, switch off: a connected system that is not released still refuses it');
update payment_request_erp_release set ready = true where kind = 'erpnext';
delete from external_domain_ownership where org_id = pg_temp.i('org');
update organizations set payment_requests_enabled = true where id = pg_temp.i('org');
select is(pg_temp.ask('f2', pg_temp.tax((pg_temp.req('r3')).bill_id, 'pph4_2', 3)) || ' ' || pg_temp.ask('f2', pg_temp.tax((pg_temp.req('r3')).bill_id, 'pph23', 2)), 'ok ok', 'first tax: it may change while nothing is paid');
select is((select b.withheld_amount || ' ' || b.withheld_pph_type from procurement_invoices b where b.payment_request_id = pg_temp.i('r3')) || ' ' || ((pg_temp.req('r3')).tax_confirmed_at is not null), '2.00 pph23 true', 'first tax: the bill holds it');
select is(pg_temp.ask('f2', pg_temp.pay('r3', 50)), 'Scheduled', 'first tax: then the bill is paid');
select is(pg_temp.try('f2', pg_temp.tax((pg_temp.req('r3')).bill_id)), '23514 PR_BAD_STATE', 'first tax: after a payment it is fixed');
select is(pg_temp.ask('f2', pg_temp.tax((pg_temp.req('r4')).bill_id)) || ' ' || ((pg_temp.req('r4')).tax_confirmed_at is not null), 'ok true', 'first tax: none is a choice too');

-- ── the unpaid fast track bills ────────────────────────────────────────────────────────────────────
update payment_requests set tax_confirmed_at = null where id = pg_temp.i('r4');
select is((select string_agg(k || ' ' || pg_temp.fast(k), '; ' order by k) from unnest(array['ad', 'en', 'ex', 'f1', 'fu', 'fx', 'of', 'pa', 'pm']) k),
  'ad N-r3 true 2.00 pph23, N-r4 false 2.00 pph23; en 42501 not authorized; ex N-r3 true 2.00 pph23, N-r4 false 2.00 pph23; f1 N-r3 true 2.00 pph23, N-r4 false 2.00 pph23; fu 42501 LIGHT_ACCOUNT; fx 42501 INACTIVE; of ok; pa 42501 not authorized; pm 42501 not authorized',
  'bills: Finance, Executive and Admin see them with the default tax of the supplier on the net');
update companies set default_pph_rate = null, default_pph_type = null where id = pg_temp.i('sup');
select is(pg_temp.fast('f1'), 'N-r3 true, N-r4 false', 'bills: no estimate without a default rate');
set local session_replication_role = replica;
insert into payments (org_id, procurement_id, invoice_id, status, amount, currency) values (pg_temp.i('org'), pg_temp.i('p3'), (pg_temp.req('r3')).bill_id, 'Paid', 108, 'IDR');
set local session_replication_role = origin;
select is(pg_temp.fast('f1'), 'N-r3 true, N-r4 false', 'bills: a bill that is paid in part stays');
update payments set amount = 109 where status = 'Paid' and invoice_id = (pg_temp.req('r3')).bill_id;
select is(pg_temp.fast('f1'), 'N-r4 false', 'bills: a paid bill leaves the list');
set local session_replication_role = replica;
update payments set amount = 100 where status = 'Paid' and invoice_id = (pg_temp.req('r3')).bill_id;
update procurement_invoices set deduction_amount = 9 where id = (pg_temp.req('r3')).bill_id;
set local session_replication_role = origin;
select is(pg_temp.fast('f1'), 'N-r4 false', 'bills: nothing is open when only a back-charge is left');
update organizations set payment_requests_enabled = false where id = pg_temp.i('org');
select is(pg_temp.fast('f1'), 'N-r4 false', 'bills: the list does not need payment requests to be on');

-- ── a purchase that was approved while its request was on the fast track ─────────────────────────────
-- Back on the normal route that approval is the project approval, while the purchase still states the facts of the request.
update organizations set payment_requests_enabled = true where id = pg_temp.i('org');
do $$ declare k text; begin foreach k in array array['same', 'more'] loop
  perform pg_temp.purchase('p-' || k, '{"status":"Requested","approver":null,"total":100}'), pg_temp.request('r-' || k, 'p-' || k, '{"made":true,"handling":"fast_track"}'); end loop; end $$;
set local session_replication_role = replica; update procurements set budget_category = null, total_value = case id when pg_temp.i('p-more') then 120 else 100 end where id in (pg_temp.i('p-same'), pg_temp.i('p-more')); set local session_replication_role = origin;
select is(pg_temp.ask('pm', format('select transition_procurement(%L, ''Approved'', ''Fine'')::text', pg_temp.i('p-' || k))) || ' ' || pg_temp.try('f1', format('select payment_request_move_route(%L, ''normal'', ''No hurry'') ->> ''handling''', pg_temp.i('r-' || k))), 'ok normal', 'moved back: ' || k)
  from unnest(array['same', 'more']) k;
do $$ declare k text; begin foreach k in array array['same', 'more'] loop perform pg_temp.ask('f1', format('select payment_request_move_route(%L, ''normal'', ''No hurry'') ->> ''handling''', pg_temp.i('r-' || k))); end loop; end $$;
select is(pg_temp.steps('r-same'), 'project done, documents waiting, tax waiting, fast_track not_used', 'moved back: the approval of the purchase counts');
select is(pg_temp.steps('r-more'), 'project waiting, fast_track not_used', 'moved back: an approval of another amount does not');
select * from finish();
rollback;
