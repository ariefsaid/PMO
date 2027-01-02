-- 3269_payment_request_whole_path.test.sql. Migrations under test: 3230 to 3253 together. It adds no migration.
-- Three payment requests go from a draft to the paid line of a payment list, each with the function that the app calls and with no stand-in:
--   1. a payment without an order, returned twice on its way, 2. a request on a received order whose approval is skipped,
--   3. a fast track that was moved, whose tax is chosen while payment requests are switched off.
-- A fourth request leaves the fast track again and is cancelled.
-- Each person signs in as a client. Only the set-up of the organisation, the upload to the bucket and the receipt of the goods are made by the database owner.
begin;
create extension if not exists pgtap;
select no_plan();
\ir 3232_payment_request_fixture.inc
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and (p.proname like 'payment\_request\_%' or p.proname like 'payment\_list\_%')
            and p.proname not like '%erp%' and p.prosrc like '%PR_NOT_BUILT%'), 0, 'every function of the path is built');

create temp table m (k text primary key, v text);
create function pg_temp.g(p_k text) returns text language sql as $$ select v from m where k = p_k $$;
create function pg_temp.keep(p_k text, p_v text) returns text language sql as $$ insert into m values (p_k, p_v) on conflict (k) do update set v = excluded.v returning v $$;
create function pg_temp.r(p_k text) returns uuid language sql as $$ select v::uuid from m where k = p_k $$;
-- The steps of the current round, as the requester reads them: step, status, and who holds a waiting step.
create function pg_temp.steps(p_k text) returns text language sql as $$
  select string_agg(s.step || ' ' || s.status || case when s.status = 'waiting' then ' ' || (select string_agg(right(h::text, 2), ',' order by h) from unnest(s.holder_ids) h) else '' end, ', '
                    order by array_position(array['fast_track', 'project', 'documents', 'tax', 'finance'], s.step))
    from payment_request_steps s join payment_requests r on r.id = s.request_id where r.id = pg_temp.r(p_k) and s.round = r.round $$;
create function pg_temp.decide(u text, p_k text, p_step text, p_decision text default 'approve', p_comment text default null, p_type text default null, p_tax numeric default null) returns text language sql as $$
  select pg_temp.as(u, format('select payment_request_decide(%L, %L, %L, %L, %L, %L) ->> ''status''', (select s.id from payment_request_steps s join payment_requests r on r.id = s.request_id
    where r.id = pg_temp.r(p_k) and s.round = r.round and s.step = p_step and s.status = 'waiting'), p_decision, payment_request_step_seen(pg_temp.r(p_k), p_step), p_comment, p_type, p_tax)) $$;
-- What waits for a person: the kinds of the waiting list, and the number in the menu.
create function pg_temp.waits(u text) returns text language sql as $$
  select pg_temp.as(u, 'select coalesce(string_agg(w.kind, '','' order by w.kind), ''nothing'') from my_waiting_decisions() w') || ' ' || pg_temp.as(u, 'select my_waiting_for_you_count()::text') $$;
-- Every required document of a request gets one uploaded file.
create function pg_temp.files(u text, p_k text) returns text language sql as $$
  select string_agg(coalesce(pg_temp.as(u, format('select (payment_request_attach(%L, %L, ''scan.pdf'', 1, ''application/pdf'', %L) is not null)::text', pg_temp.r(p_k), pg_temp.upload(pg_temp.r(p_k), 'f' || d.n), array[d.id])), 'null'), ' ')
    from (select x.id, row_number() over (order by x.id) as n from payment_request_documents x where x.request_id = pg_temp.r(p_k)) d $$;
create function pg_temp.line(u text, p_k text) returns jsonb language sql as $$
  select x from jsonb_array_elements(pg_temp.as(u, format('select payment_list_detail(%L)::text', pg_temp.r('list')))::jsonb -> 'lines') x where x ->> 'request_id' = pg_temp.g(p_k) $$;

-- What the detail says that a person may do now: the keys that are true, and decide with the step that the person holds.
create function pg_temp.may(u text, p_k text) returns text language sql as $$
  select coalesce(string_agg(case key when 'decide_step_id' then 'decide ' || (select s.step from payment_request_steps s where s.id::text = value #>> '{}') else key end, ', ' order by key), 'nothing')
    from jsonb_each(pg_temp.as(u, format('select (payment_request_detail(%L) -> ''may'')::text', pg_temp.r(p_k)))::jsonb) where value not in ('false', 'null') $$;

-- The organisation: an Admin lists the documents. The supplier has a tax number. The purchases of the fixture that wait for somebody are closed, so that each
-- number below counts this path only.
select is(pg_temp.as('a1', format('select (payment_required_document_save(%L, %L) is not null)::text', 'goods', n)), 'true', 'set-up: the Admin asks for ' || n) from unnest(array['Supplier invoice', 'Delivery note']) n;
update companies set erp_tax_id = '01.234.567.8-901.000' where id = pg_temp.i('d1');
set local session_replication_role = replica; update procurements set status = 'Cancelled' where id in (pg_temp.i('c2'), pg_temp.i('c6'), pg_temp.i('c8')); set local session_replication_role = origin;

-- ── 1. a payment without an order ──────────────────────────────────────────────────────────────────
select pg_temp.keep('one', pg_temp.draft('a5', '{"amount": 1000, "invoice_number": "PATH-1"}')::text);
select is(pg_temp.fact(pg_temp.r('one'), 'status') || ' ' || pg_temp.waits('a3'), 'draft nothing 0', 'one: a draft waits for nobody');
select is(pg_temp.send('a5', pg_temp.r('one')), '23514 PR_MISSING_DOCUMENT:', 'one: it is not sent without its documents');
select matches(pg_temp.files('a5', 'one'), '^true true$', 'one: the requester adds them');
select matches(pg_temp.send('a5', pg_temp.r('one')), '^[0-9]{4}$', 'one: and sends it');
select is((select status::text || ' ' || total_value::int || ' ' || right(requested_by_id::text, 2) from procurements where id = pg_temp.fact(pg_temp.r('one'), 'procurement_id')::uuid), 'Requested 1000 a5', 'one: the send made the purchase');
select is(pg_temp.steps('one'), 'project waiting a3', 'one: the project manager decides first');
select is(pg_temp.waits('a3') || ', ' || pg_temp.waits('a4'), 'payment_request 1, nothing 1', 'one: one row waits for the project manager, and Finance, who may approve the purchase, keeps that row');
select is(pg_temp.may('a3', 'one') || ' / ' || pg_temp.may('a5', 'one') || ' / ' || pg_temp.may('a4', 'one'), 'decide project / cancel / link_order, set_reference', 'one: each person is offered what they may do');
select is(pg_temp.decide('a5', 'one', 'project') || ', ' || pg_temp.decide('a4', 'one', 'project'), '42501 PR_SELF:, 42501 PR_NOT_HOLDER:', 'one: nobody else decides it');
select is(pg_temp.decide('a3', 'one', 'project', 'return', 'The amount is too high'), 'returned', 'one: the project manager returns it');
select is(pg_temp.as('a5', format('select payment_request_save_draft(''{"amount": 900}'', %L) ->> ''status''', pg_temp.r('one'))), 'returned', 'one: the requester corrects the amount');
select matches(pg_temp.send('a5', pg_temp.r('one')), '^[0-9]{4}$', 'one: and sends it again');
select is(pg_temp.steps('one') || ' ' || (select total_value::int from procurements where id = pg_temp.fact(pg_temp.r('one'), 'procurement_id')::uuid), 'project waiting a3 900', 'one: the approval is asked for the new amount');
select is(pg_temp.decide('a3', 'one', 'project'), 'waiting', 'one: the project manager approves');
select is((select status::text || ' ' || approved_total_value::int from procurements where id = pg_temp.fact(pg_temp.r('one'), 'procurement_id')::uuid), 'Approved 900', 'one: which approves the purchase');
select is(pg_temp.steps('one'), 'project done, documents waiting a4,aa, tax waiting a4,aa', 'one: both checks open together');
select is(pg_temp.decide('a4', 'one', 'documents'), 'waiting', 'one: the documents are complete');
select is(pg_temp.decide('aa', 'one', 'tax', 'return', 'Which service is this?'), 'returned', 'one: the tax check returns a question');
select matches(pg_temp.send('a5', pg_temp.r('one')), '^[0-9]{4}$', 'one: the requester answers and sends it unchanged');
select is(pg_temp.steps('one'), 'tax waiting a4,aa', 'one: only the returned check is asked again');
select is(pg_temp.decide('aa', 'one', 'tax', 'approve', null, 'pph23', 18), 'waiting', 'one: the tax is withheld');
select is((select string_agg(e.kind, ', ' order by e.at, e.id) from payment_request_events e where e.request_id = pg_temp.r('one') and e.kind in ('sent', 'sent_again', 'step_returned', 'step_approved')),
  'sent, step_returned, sent_again, step_approved, step_approved, step_returned, sent_again, step_approved', 'one: the history names each of them');
select is(pg_temp.steps('one'), 'tax done, finance waiting a4,aa', 'one: Finance decides last');
select is(pg_temp.decide('a4', 'one', 'finance'), 'approved', 'one: Finance approves');
select is((select count(*) || ' ' || sum(i.amount)::int from procurement_invoices i where i.id = pg_temp.fact(pg_temp.r('one'), 'bill_id')::uuid), '1 900', 'one: the approval made one bill');
select is((select string_agg(pg_temp.waits(k), ', ' order by k) from unnest(array['a3', 'a4', 'aa']) k), 'nothing 0, nothing 0, nothing 0', 'one: nothing waits');

-- ── 2. a request on a received order ───────────────────────────────────────────────────────────────
-- c1 is approved for 1,000 and its goods came in full. The setting skips the approval of a request that the receipt covers.
select is(pg_temp.as('a1', 'select (set_payment_request_settings(p_skip_project_approval => true, p_fast_track_enabled => true) is not null)::text'), 'true', 'two: the Admin turns on the skip rule and the fast track');
set local session_replication_role = replica;
insert into procurement_items (id, org_id, procurement_id, name, quantity, rate) values (pg_temp.i('e1'), pg_temp.i('0a'), pg_temp.i('c1'), 'Pump', 10, 100);
insert into procurement_receipts (id, org_id, procurement_id, status) values (pg_temp.i('e2'), pg_temp.i('0a'), pg_temp.i('c1'), 'Complete');
insert into procurement_receipt_lines (receipt_id, item_id, org_id, quantity, recorded_by) values (pg_temp.i('e2'), pg_temp.i('e1'), pg_temp.i('0a'), 10, pg_temp.i('a9'));
set local session_replication_role = origin;
select pg_temp.keep('two', pg_temp.draft('a5', jsonb_build_object('procurement_id', pg_temp.i('c1'), 'amount', 400, 'invoice_number', 'PATH-2'))::text), pg_temp.files('a5', 'two');
select matches(pg_temp.send('a5', pg_temp.r('two')), '^[0-9]{4}$', 'two: the requester sends a request on a received order');
select is(pg_temp.steps('two') || ' / ' || pg_temp.waits('a3'), 'project skipped, documents waiting a4,aa, tax waiting a4,aa / nothing 0', 'two: the project manager is not asked again');
select is(pg_temp.decide('a4', 'two', 'documents') || ' ' || pg_temp.decide('a4', 'two', 'tax') || ' ' || pg_temp.decide('a4', 'two', 'finance'), 'waiting waiting 42501 PR_SECOND_PERSON:', 'two: one person does not decide every step');
select is(pg_temp.decide('aa', 'two', 'finance'), 'approved', 'two: a second person of Finance approves');
select pg_temp.keep('more', pg_temp.draft('a5', jsonb_build_object('procurement_id', pg_temp.i('c1'), 'amount', 601, 'invoice_number', 'PATH-3'))::text), pg_temp.files('a5', 'more');
select is(pg_temp.send('a5', pg_temp.r('more')), '23514 PR_ABOVE_APPROVED:', 'two: a request above what is left of the order is refused');

-- ── 3. a fast track ────────────────────────────────────────────────────────────────────────────────
select pg_temp.keep('three', pg_temp.draft('a6', '{"amount": 200, "invoice_number": "PATH-4"}')::text), pg_temp.files('a6', 'three');
select matches(pg_temp.send('a6', pg_temp.r('three')), '^[0-9]{4}$', 'three: another member sends a request');
select is(pg_temp.as('a4', format('select payment_request_move_route(%L, ''fast_track'', ''The supplier stops work'') ->> ''handling''', pg_temp.r('three'))), 'fast_track', 'three: Finance moves it to the fast track');
select is(pg_temp.may('a2', 'three') || ' / ' || pg_temp.may('a3', 'three'), 'decide fast_track, move_route / nothing', 'three: the Executive decides it or moves it back');
select is(pg_temp.steps('three'), 'fast_track waiting a2,a4,aa, project not_used', 'three: one decision is left');
select is(pg_temp.waits('a2') || ', ' || pg_temp.waits('a3'), 'payment_request 1, nothing 1', 'three: the Executive sees the request once, and the project manager still sees the purchase');
select is(pg_temp.decide('a4', 'three', 'fast_track'), 'approved', 'three: one person approves');
update organizations set payment_requests_enabled = false where id = pg_temp.i('0a');
select is(pg_temp.may('aa', 'three') || ' / ' || pg_temp.may('a1', 'three') || ' / ' || pg_temp.may('a4', 'three') || ' / ' || pg_temp.may('a6', 'three'), 'set_first_payment_tax / set_first_payment_tax / nothing / nothing',
  'three: while payment requests are off, a person who may pay the bill chooses its tax and nothing else is offered');
select is(pg_temp.as('aa', format('select payment_request_set_first_payment_tax(%L, ''pph23'', 4)::text', pg_temp.fact(pg_temp.r('three'), 'bill_id'))), '', 'three: the tax is chosen while payment requests are off');
update organizations set payment_requests_enabled = true where id = pg_temp.i('0a');

-- A fast track that is returned and sent again on the normal route asks for the checks that the fast track replaced, and not for the approval that stands.
select pg_temp.keep('four', pg_temp.draft('a6', '{"amount": 150, "invoice_number": "PATH-5"}')::text), pg_temp.files('a6', 'four');
select matches(pg_temp.send('a6', pg_temp.r('four')) || ' ' || pg_temp.decide('a3', 'four', 'project') || ' ' || pg_temp.as('a4', format('select payment_request_move_route(%L, ''fast_track'', ''Urgent'') ->> ''handling''', pg_temp.r('four'))) || ' ' ||
  pg_temp.decide('a2', 'four', 'fast_track', 'return', 'This can wait'), '^[0-9]{4} waiting fast_track returned$', 'four: the fast track check returns a request that was approved before');
select is(pg_temp.as('a6', format('select payment_request_save_draft(''{"handling": "normal"}'', %L) ->> ''status''', pg_temp.r('four'))), 'returned', 'four: the requester takes the normal route');
select matches(pg_temp.send('a6', pg_temp.r('four')), '^[0-9]{4}$', 'four: and sends it again');
select is(pg_temp.steps('four'), 'documents waiting a4,aa, tax waiting a4,aa', 'four: both checks are asked, and the approval is not repeated');
select is(pg_temp.as('a6', format('select payment_request_cancel(%L) ->> ''status''', pg_temp.r('four'))), 'cancelled', 'four: the requester cancels it');

-- ── the payment list ───────────────────────────────────────────────────────────────────────────────
select pg_temp.keep('list', pg_temp.as('aa', 'select payment_list_create(''Week 1'', ''2027-01-08'')::text'));
select is(pg_temp.as('aa', format('select count(*)::text from jsonb_array_elements(payment_list_candidates(%L) -> ''rows'') x where x ->> ''request_id'' = any (%L)', pg_temp.r('list'), array[pg_temp.g('one'), pg_temp.g('two'), pg_temp.g('three')])), '3', 'list: the three bills can be chosen');
select is(pg_temp.as('aa', format('select payment_list_add_items(%L, %L) ->> ''added''', pg_temp.r('list'), (select jsonb_agg(jsonb_build_object('source_kind', 'bill', 'source_id', pg_temp.fact(pg_temp.r(k), 'bill_id')) order by k) from unnest(array['one', 'two', 'three']) k))), '3', 'list: Finance adds them');
select is(pg_temp.as('aa', format('select payment_list_send(%L, %L) ->> ''status''', pg_temp.r('list'), pg_temp.i('a2'))), 'sent', 'list: and sends the list to the Executive');
select is(pg_temp.waits('a2'), 'payment_list 1', 'list: which waits for that person');
select is(pg_temp.as('aa', format('select payment_list_record_payment(%L, ''2027-01-08'', ''TRF-1'', 900, 900) ->> ''list_status''', pg_temp.line('aa', 'one') ->> 'id')), '23514 PR_LIST_NOT_DECIDED:', 'list: no line is paid before the decision');
select is(pg_temp.as('a2', format('select payment_list_decide(%L, ''pay'') ->> ''status''', pg_temp.line('a2', 'one') ->> 'id')), 'sent', 'list: the Executive marks one line');
select is(pg_temp.as('a2', format('select (payment_list_mark_rest_pay(%L) is not null)::text', pg_temp.r('list'))), 'true', 'list: and then the rest');
select is((select status from payment_lists where id = pg_temp.r('list')) || ' ' || pg_temp.waits('a2'), 'ready nothing 0', 'list: which makes the list ready, and nothing waits for that person');
select is((select string_agg(k || ' ' || case when pg_temp.line('a4', k) is null then 'no line' else coalesce(left(pg_temp.line('a4', k) ->> 'pay_refusal', 17), 'pays') end, ', ' order by k) from unnest(array['one', 'two', 'three']) k),
  'one PR_PAYER_APPROVER, three PR_PAYER_APPROVER, two pays', 'list: the person whose approval made a bill does not pay it');
select is((select string_agg(k || ' ' || case when pg_temp.line('aa', k) is null then 'no line' else coalesce(left(pg_temp.line('aa', k) ->> 'pay_refusal', 17), 'pays') end, ', ' order by k) from unnest(array['one', 'two', 'three']) k),
  'one pays, three pays, two PR_PAYER_APPROVER', 'list: and the other person of Finance pays the rest');
create function pg_temp.pay(u text, p_k text) returns text language sql as $$
  select pg_temp.as(u, format('select (payment_list_record_payment(%L, ''2027-01-08'', %L, %s, %s) is not null)::text', x ->> 'id', 'TRF-' || p_k, x ->> 'open_amount', x ->> 'open_amount')) from pg_temp.line(u, p_k) x $$;
select is(pg_temp.pay('aa', 'one') || ' ' || pg_temp.pay('a4', 'two') || ' ' || pg_temp.pay('aa', 'three'), 'true true true', 'list: the three lines are paid');
select is((select string_agg(concat_ws(' ', k, left(x ->> 'paid_at', 10), x ->> 'reference', (x ->> 'paid_amount')::numeric::int, (x ->> 'open_amount')::numeric::int, (select y.status from payments y where y.id = (select l.payment_id from payment_list_lines l where l.id = (x ->> 'id')::uuid))), ', ' order by k)
             from unnest(array['one', 'two', 'three']) k, pg_temp.line('aa', k) x),
  'one 2027-01-08 TRF-one 882 0 Paid, three 2027-01-08 TRF-three 196 0 Paid, two 2027-01-08 TRF-two 400 0 Paid', 'list: each line shows its payment, which is the amount without the withheld tax');
select is((select status from payment_lists where id = pg_temp.r('list')), 'done', 'list: and the list is done');
select is((select string_agg(pg_temp.told('Your payment request was paid', pg_temp.r(k)), ' ' order by k) from unnest(array['one', 'two', 'three']) k), 'a5 a6 a5', 'list: each requester hears it once');
select is(pg_temp.as('a5', format('select payment_request_detail(%L) ->> ''paid_amount''', pg_temp.r('one')))::numeric::int, 882, 'list: and reads it on the request');
select is(pg_temp.as('b1', format('select payment_list_detail(%L)::text', pg_temp.r('list'))) || ', ' || pg_temp.as('b1', format('select payment_request_detail(%L)::text', pg_temp.r('one'))), 'P0002 payment, P0002 payment', 'another organisation sees neither');
select * from finish();
rollback;
