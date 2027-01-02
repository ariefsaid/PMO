-- 3241_payment_request_detail_facts.test.sql. Functions under test: payment_request_detail (3235) and payment_request_detail_checks (3241).
-- The facts that the request page shows to the people who check: the tax number of the supplier, what was received, why a fast track holder cannot
-- approve, the state of the bill in a connected system, who chose the tax, and a received value that is missing.
-- MUTATION NOTES (break the line tagged in 3235 or 3241; an assertion of the named section must go red; restore):
--   tax number ......... mut:detail_tax_number
--   received items ..... mut:pr_received_items_live, pr_received_items_viewer
--   fast track ......... mut:pr_fast_blocked_holder, pr_fast_blocked_waiting, pr_fast_blocked_approver
--   connected system ... mut:pr_push_mirror, pr_push_prices
--   tax choice ......... mut:pr_tax_choice_last
--   received value ..... mut:pr_value_missing
begin;
create extension if not exists pgtap;
select no_plan();
\ir 3240_payment_request_fixture.inc
-- One part of the detail as this person reads it.
create function pg_temp.part(u text, k text, p text[]) returns text language sql as $$
  select pg_temp.try(u, format('select coalesce(payment_request_detail(%L) #>> %L, ''-'')', pg_temp.i(k), p)) $$;
create function pg_temp.parts(us text[], k text, p text[]) returns text language sql as $$
  select string_agg(u || ' ' || pg_temp.part(u, k, p), ', ' order by u) from unnest(us) u $$;

-- ── the tax number of the supplier ─────────────────────────────────────────────────────────────────
do $$ begin perform pg_temp.purchase('p1'), pg_temp.request('r1', 'p1'), pg_temp.purchase('p2', '{"supplier":"sup2"}'), pg_temp.request('r2', 'p2', '{"supplier":"sup2"}'); end $$;
select is(pg_temp.parts(array['ad', 'en', 'ex', 'f1', 'pm'], 'r1', '{request,supplier_tax_number}'), 'ad 01.234, en -, ex 01.234, f1 01.234, pm 01.234', 'tax number: the roles that read it on the company page read it here');
select is(pg_temp.parts(array['en', 'f1'], 'r1', '{request,supplier_has_tax_number}'), 'en true, f1 true', 'tax number: every reader learns that there is one');
select is(pg_temp.part('f1', 'r2', '{request,supplier_tax_number}') || ' ' || pg_temp.part('f1', 'r2', '{request,supplier_has_tax_number}'), '- false', 'tax number: null when none is recorded');
insert into company_tax_numbers (company_id, org_id, tax_number) values (pg_temp.i('sup'), pg_temp.i('org'), '09.876');
select is(pg_temp.part('f1', 'r1', '{request,supplier_tax_number}'), '09.876', 'tax number: the number of the company page comes before the number of a connected system');
insert into org_features (org_id, feature_key, enabled) values (pg_temp.i('org'), 'crm', false) on conflict (org_id, feature_key) do update set enabled = false;
select is(pg_temp.part('f1', 'r1', '{request,supplier_tax_number}'), '-', 'tax number: hidden while companies are off, as on the company page');
update org_features set enabled = true where org_id = pg_temp.i('org') and feature_key = 'crm';

-- ── received items ─────────────────────────────────────────────────────────────────────────────────
insert into org_three_way_match_settings (org_id, enabled, enabled_at, updated_by) values (pg_temp.i('org'), true, now() - interval '1 day', pg_temp.i('ad')) on conflict (org_id) do update set enabled = true, enabled_at = now() - interval '1 day';
insert into procurement_items (id, org_id, procurement_id, name, quantity, rate) values
  (pg_temp.i('it1'), pg_temp.i('org'), pg_temp.i('p1'), 'Pipe', 10, 50), (pg_temp.i('it2'), pg_temp.i('org'), pg_temp.i('p1'), 'Valve', 4, 20);
set local session_replication_role = replica;
insert into procurement_receipts (id, org_id, procurement_id, status, erp_docstatus, erp_cancelled_at) values
  (pg_temp.i('g1'), pg_temp.i('org'), pg_temp.i('p1'), 'Partial', null, null), (pg_temp.i('g2'), pg_temp.i('org'), pg_temp.i('p1'), 'Partial', null, null), (pg_temp.i('g3'), pg_temp.i('org'), pg_temp.i('p1'), 'Partial', 2, now()),
  (pg_temp.i('g4'), pg_temp.i('org'), pg_temp.i('p1'), 'Partial', null, null);
insert into procurement_receipt_lines (org_id, receipt_id, item_id, quantity, recorded_by) select pg_temp.i('org'), pg_temp.i(g), pg_temp.i('it1'), q, pg_temp.i('f1') from (values ('g1', 3), ('g2', 2), ('g3', 5), ('g4', 4)) v(g, q);
set local session_replication_role = origin;
create function pg_temp.received(u text) returns text language sql as $$
  select pg_temp.try(u, format('select coalesce((select string_agg(i.name || '' '' || trim_scale((x ->> ''quantity'')::numeric), '', '' order by i.name) from jsonb_array_elements(payment_request_detail(%L) -> ''received_items'') x join procurement_items i on i.id = (x ->> ''item_id'')::uuid), ''-'')', pg_temp.i('r1'))) $$;
select pg_temp.ask('pm', pg_temp.decide('r1', 'project')) as opened;
select is(pg_temp.received('f1'), 'Pipe 9, Valve 0', 'received items: each item of the purchase with its live receipts, and 0 without one');
select is(pg_temp.received('en') || pg_temp.received('pm') || pg_temp.received('ad'), '---', 'received items: only for the person who enters the lines');
-- A receipt that the purchasing user reversed counts no more, as in the three-way match.
set local session_replication_role = replica;
insert into order_receiving_requests (id, org_id, po_id, receiver_id, warehouse_id, receipt_date, counted_lines, receipt_id) values (pg_temp.i('rq'), pg_temp.i('org'), pg_temp.i('po'), pg_temp.i('f1'), pg_temp.i('wh'), '2027-01-01', '[]', pg_temp.i('g4'));
insert into order_receiving_reversals (request_id, org_id, stock_document_id, reason, reversed_by) values (pg_temp.i('rq'), pg_temp.i('org'), pg_temp.i('sd'), 'Wrong count', pg_temp.i('ad'));
set local session_replication_role = origin;
select is(pg_temp.received('f1'), 'Pipe 5, Valve 0', 'received items: a reversed receipt counts no more');

-- ── the fast track ─────────────────────────────────────────────────────────────────────────────────
create function pg_temp.blocked(us text[], k text) returns text language sql as $$ select pg_temp.parts(us, k, '{may,fast_track_blocked}') $$;
do $$ begin perform pg_temp.purchase('p3'), pg_temp.request('r3', 'p3', '{"handling":"fast_track"}'),
  pg_temp.purchase('p4', '{"status":"Requested","approver":null}'), pg_temp.request('r4', 'p4', '{"handling":"fast_track","made":true,"amount":1000}'); end $$;
select is(pg_temp.blocked(array['ex', 'f1', 'en', 'ad'], 'r3'), 'ad -, en -, ex -, f1 -', 'fast track: no reason while the holder can approve, and none for a person who holds no step');
select is(pg_temp.blocked(array['ex', 'f1'], 'r4'), 'ex -, f1 needs_purchase_approver', 'fast track: a purchase that waits for its approval needs a person who may approve it');
select is((select string_agg(k || ' ' || left(pg_temp.try(k, pg_temp.decide('r4', 'fast_track')), 21), ', ' order by k) from unnest(array['ex', 'f1']) k), 'ex approved, f1 42501 approval routin', 'fast track: and the decision answers the same');
do $$ begin perform pg_temp.purchase('p9', '{"status":"Requested","approver":null}'), pg_temp.request('r9', 'p9', '{"handling":"fast_track"}'); end $$;
select is(pg_temp.blocked(array['ex', 'f1'], 'r9'), 'ex purchase_waiting, f1 purchase_waiting', 'fast track: a purchase that the request does not approve needs its own approval first');
select is(left(pg_temp.try('ex', pg_temp.decide('r9', 'fast_track')), 32), '23514 PR_GATE: awaiting_approval', 'fast track: and the decision answers the same for it');
-- A route that is open to every approver names its default approvers only, and accepts the others too: 3269_payment_request_whole_path, 'three: the Executive decides it'.
update procurements set status = 'Cancelled' where id = pg_temp.i('p3');
update payment_requests set status = 'waiting' where id = pg_temp.i('r3');
update payment_request_steps set status = 'waiting' where request_id = pg_temp.i('r3');
select is(pg_temp.blocked(array['ex'], 'r3'), 'ex purchase_closed', 'fast track: the purchase is closed');
do $$ begin perform pg_temp.purchase('p5'), pg_temp.request('r5', 'p5', '{"handling":"fast_track"}'); end $$;
update payment_request_steps set holder_ids = holder_ids || array[pg_temp.i('pm')] where request_id = pg_temp.i('r5');
select is(pg_temp.blocked(array['pm'], 'r5'), 'pm not_eligible', 'fast track: a role or a setting changed after the step opened');
insert into external_domain_ownership (org_id, external_tier, domain) values (pg_temp.i('org'), 'erpnext', 'procurement');
insert into payment_request_erp_release (kind, ready) values ('erpnext', true) on conflict (kind) do update set ready = true;
select is(pg_temp.blocked(array['ex'], 'r5'), 'ex erp_owned', 'fast track: a connected system owns purchases');
delete from external_domain_ownership where org_id = pg_temp.i('org');
update organizations set payment_requests_enabled = false where id = pg_temp.i('org');
select is(pg_temp.blocked(array['ex'], 'r5'), 'ex paused', 'fast track: payment requests are paused');
update organizations set payment_requests_enabled = true where id = pg_temp.i('org');
update payment_request_steps set holder_ids = holder_ids || array[pg_temp.i('en')] where request_id = pg_temp.i('r5');
select is(pg_temp.blocked(array['en'], 'r5'), 'en own_request', 'fast track: a person never checks an own request');

-- ── who chose the tax ──────────────────────────────────────────────────────────────────────────────
create function pg_temp.choice(u text, k text) returns text language sql as $$
  select concat_ws(' ', pg_temp.part(u, k, '{tax_choice,withheld_type}'), pg_temp.part(u, k, '{tax_choice,withheld_amount}'), pg_temp.part(u, k, '{tax_choice,by_name}'), (pg_temp.part(u, k, '{tax_choice,at}') <> '-')::text) $$;
select is(pg_temp.part('f1', 'r5', '{tax_choice}'), '-', 'tax choice: none before the tax is chosen');
select is(pg_temp.ask('ex', pg_temp.decide('r5', 'fast_track')), 'approved', 'tax choice: a fast track bill');
select pg_temp.ask('f1', format('select payment_request_set_first_payment_tax(%L, ''pph23'', 2)::text', (pg_temp.req('r5')).bill_id)) = 'ok' as first;
select is(pg_temp.choice('f1', 'r5'), 'pph23 2 Person f1 true', 'tax choice: the person who pays a fast track bill');
select pg_temp.ask('f2', format('select payment_request_set_first_payment_tax(%L, ''pph4_2'', 3)::text', (pg_temp.req('r5')).bill_id)) = 'ok' as second;
select is(pg_temp.choice('f1', 'r5'), 'pph4_2 3 Person f2 true', 'tax choice: the last choice counts');
do $$ begin perform pg_temp.purchase('p6'), pg_temp.request('r6', 'p6', '{"amount":110,"tax":10}'), pg_temp.to_finance('r6', 'pph23', 2); end $$;
select is(pg_temp.choice('en', 'r6'), 'pph23 2.00 Person f2 true', 'tax choice: the person of the tax check, for every reader');

-- ── the bill in a connected system ─────────────────────────────────────────────────────────────────
insert into external_domain_ownership (org_id, external_tier, domain) values (pg_temp.i('org'), 'erpnext', 'procurement');
select is(pg_temp.part('f1', 'r6', '{bill_push}'), '-', 'connected system: no state before the approval');
select is(pg_temp.ask('f3', pg_temp.decide('r6', 'finance')), 'approved', 'connected system: approved');
create function pg_temp.push(u text) returns text language sql as $$
  select concat_ws(' / ', pg_temp.part(u, 'r6', '{bill_push,state}'), pg_temp.part(u, 'r6', '{bill_push,message}'), pg_temp.part(u, 'r6', '{bill_push,request_total}'), pg_temp.part(u, 'r6', '{bill_push,bill_total}')) $$;
select is(pg_temp.push('f1'), 'waiting / - / - / -', 'connected system: the bill is on its way');
insert into external_command_outbox (org_id, domain, pmo_record_id, idempotency_key, external_tier, operation, state, last_error)
values (pg_temp.i('org'), 'procurement', pg_temp.i('r6')::text, pg_temp.i('r6')::text, 'erpnext', 'create', 'failed', 'Supplier is disabled');
select is(pg_temp.push('f1'), 'not_created / Supplier is disabled / - / -', 'connected system: not created, with the message of that system');
select is(pg_temp.push('en'), 'not_created / - / - / -', 'connected system: a reader who may not read its commands gets no message');
update external_command_outbox set state = 'held' where pmo_record_id = pg_temp.i('r6')::text;
select is(pg_temp.push('f1'), 'waiting / - / - / -', 'connected system: an unknown result is not called a failure');
set local session_replication_role = replica;
insert into procurement_invoices (id, org_id, procurement_id, status, amount, currency, tax_treatment, tax_amount, withheld_amount, erp_docstatus) values (pg_temp.i('r6'), pg_temp.i('org'), pg_temp.i('p6'), 'Received', 120, 'IDR', 'inclusive', 10, 2, 1);
set local session_replication_role = origin;
select is(pg_temp.push('f1'), 'amount_differs / - / 108.00 / 118.00', 'connected system: both amounts when they differ, after the withheld tax');
update projects set project_manager_id = pg_temp.i('e2') where id = pg_temp.i('prj');
do $$ begin perform payment_request_refresh_readers(pg_temp.i('r6')); end $$;
update organizations set hide_prices_from_requesters = true where id = pg_temp.i('org');
select is(pg_temp.push('e2'), 'amount_differs / - / - / -', 'connected system: the amounts follow the price rule of the request');
update organizations set hide_prices_from_requesters = false where id = pg_temp.i('org');
update projects set project_manager_id = pg_temp.i('pm') where id = pg_temp.i('prj');
set local session_replication_role = replica;
update procurement_invoices set amount = 110 where id = pg_temp.i('r6');
set local session_replication_role = origin;
select is(pg_temp.push('f1'), 'waiting / - / - / -', 'connected system: equal amounts wait for the link');
delete from external_domain_ownership where org_id = pg_temp.i('org');

-- ── the received value that is missing ─────────────────────────────────────────────────────────────
do $$ begin perform pg_temp.purchase('p8'), pg_temp.request('r8', 'p8'); end $$;
select is(pg_temp.part('pm', 'r8', '{received_value_missing}'), 'false', 'received value: no note while the skip rule is off');
update payment_request_settings set skip_project_approval = true where org_id = pg_temp.i('org');
select is(pg_temp.part('pm', 'r8', '{received_value_missing}'), 'true', 'received value: the skip rule is on and nothing is recorded');
insert into procurement_items (id, org_id, procurement_id, name, quantity, rate) values (pg_temp.i('it8'), pg_temp.i('org'), pg_temp.i('p8'), 'Pipe', 10, 5);
set local session_replication_role = replica;
insert into procurement_receipts (id, org_id, procurement_id, status) values (pg_temp.i('g8'), pg_temp.i('org'), pg_temp.i('p8'), 'Partial');
insert into procurement_receipt_lines (org_id, receipt_id, item_id, quantity, recorded_by) values (pg_temp.i('org'), pg_temp.i('g8'), pg_temp.i('it8'), 1, pg_temp.i('f1'));
set local session_replication_role = origin;
select is(pg_temp.part('pm', 'r8', '{received_value_missing}'), 'false', 'received value: no note when a value is recorded');
do $$ begin perform pg_temp.purchase('p10'), pg_temp.request('r10', 'p10'); end $$;
select pg_temp.ask('pm', pg_temp.decide('r10', 'project')) as decided;
select is(pg_temp.part('pm', 'r10', '{received_value_missing}'), 'false', 'received value: no note after the project approval');

select is((select coalesce(string_agg(p.proname, ', '), '') from pg_proc p where p.pronamespace = 'public'::regnamespace
            and p.proname in ('payment_request_supplier_tax_number', 'payment_request_supplier_has_tax_number', 'payment_request_received_items', 'payment_request_bill_push', 'payment_request_detail_checks')
            and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('service_role', p.oid, 'execute'))), '', 'no role calls an internal part');
select * from finish();
rollback;
