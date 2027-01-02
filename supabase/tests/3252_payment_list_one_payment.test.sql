-- 3252_payment_list_one_payment.test.sql. Migrations under test: 3251 and 3252.
-- One amount is paid once, whoever pays it and where. A planned payment of the bill is settled. The person pays the amount that they saw and that was
-- decided. A payment outside the list ends the line and the list, and Finance takes an unpaid line out of a decided list.
-- MUTATION NOTES (break the tagged line; an assertion of the named section must go red; restore):
--   planned .... mut:pay_settles (3252)
--   seen ....... mut:pay_changed (3252)
--   decided .... mut:pl_rest_decided (3251), pay_over (3252)
--   elsewhere .. mut:pl_ends_payment, pl_ends_claim, pl_finish_line (3251)
--   taken out .. mut:pl_remove_comment, pl_remove_unpaid, pl_remove_last (3251)
begin;
create extension if not exists pgtap;
select no_plan();
\ir 3240_payment_request_fixture.inc
create function pg_temp.line(s text) returns payment_list_lines language sql as $$ select l from payment_list_lines l where l.source_id = pg_temp.i(s) order by l.active desc, l.created_at desc limit 1 $$;
-- What is left to pay of a line, as the person reads it on the list.
create function pg_temp.seen(s text) returns numeric language plpgsql as $$
declare v numeric; begin perform pg_temp.act('f1');
  select (x ->> 'open_amount')::numeric into v from jsonb_array_elements(payment_list_detail((pg_temp.line(s)).list_id) -> 'lines') x where x ->> 'id' = (pg_temp.line(s)).id::text;
  perform pg_temp.act(null); return v; end $$;
create function pg_temp.pay_sql(s text, amount numeric, seen numeric, r text default 'TRF') returns text language sql as $$
  select format('select (payment_list_record_payment(%L, ''2027-02-01'', %L, %L, %L) - ''payment_id'')::text', (pg_temp.line(s)).id, r, amount, seen) $$;
create function pg_temp.pay(s text, amount numeric, u text default 'f1') returns text language sql as $$ select pg_temp.ask(u, pg_temp.pay_sql(s, amount, pg_temp.seen(s))) $$;
create function pg_temp.out(s text, comment text default 'The supplier withdrew it') returns text language sql as $$ select format('select payment_list_remove(%L, %L)::text', (pg_temp.line(s)).id, comment) $$;
create function pg_temp.plan(p text, s text, amount numeric) returns text language sql as $$ select format('select (create_payment(%L, %L, null, null, null, %L)).status', pg_temp.i(p), pg_temp.i(s), amount) $$;
create function pg_temp.pays(s text) returns text language sql as $$
  select coalesce(string_agg(concat_ws(' ', status, amount, date, reference_number), ', ' order by status, amount), 'none') from payments where invoice_id = pg_temp.i(s) $$;
create function pg_temp.list_status(s text) returns text language sql as $$ select status from payment_lists where id = (pg_temp.line(s)).list_id $$;
create function pg_temp.status_of(p_title text) returns text language sql as $$ select status from payment_lists where title = p_title $$;
-- Each step of the list that the line stands on, after the decision.
create function pg_temp.after(s text) returns text language sql as $$
  select string_agg(e.kind || coalesce(' (' || e.comment || ')', ''), ', ' order by e.at, e.id) from payment_list_events e where e.list_id = (pg_temp.line(s)).list_id and e.kind in ('line_paid', 'line_removed', 'done') $$;
-- A list k with these bills and claims, decided by the Executive.
create function pg_temp.ready(k text, bills text[], claims text[] default '{}') returns void language plpgsql as $$
declare v uuid; v_items jsonb; begin
  v := pg_temp.ask('f2', format('select payment_list_create(%L)', k))::uuid;
  select jsonb_agg(jsonb_build_object('source_kind', x.kind, 'source_id', pg_temp.i(x.s))) into v_items from (select 'bill' as kind, unnest(bills) as s union all select 'claim', unnest(claims)) x;
  perform pg_temp.ask('f2', format('select payment_list_add_items(%L, %L)', v, v_items)), pg_temp.ask('f2', format('select payment_list_send(%L, %L)', v, pg_temp.i('ex'))), pg_temp.ask('ex', format('select payment_list_mark_rest_pay(%L)', v));
end $$;
do $$ begin perform pg_temp.purchase('p' || n, '{"status":"Vendor Invoiced"}'), pg_temp.bill('a' || n, 'p' || n, 100, '{"date":"2027-01-01"}'), pg_temp.bill('b' || n, 'p' || n, 60, '{"date":"2027-01-02"}') from generate_series(1, 9) n; end $$;

-- ── planned ────────────────────────────────────────────────────────────────────────────────────────
do $$ begin perform pg_temp.ready('One', array['a1', 'b1']), pg_temp.ask('f1', pg_temp.plan('p1', 'a1', 100)); end $$;
select is(pg_temp.pay('a1', 100)::jsonb, '{"line_open_amount": 0, "list_status": "ready"}', 'planned: a bill with a Scheduled payment is paid from the list');
select is(pg_temp.pays('a1'), 'Paid 100.00 2027-02-01 TRF', 'planned: by that payment, and by no second one');
select is((select payment_id from pg_temp.line('a1')), (select id from payments where invoice_id = pg_temp.i('a1')), 'planned: the line names it');
do $$ begin perform pg_temp.ask('f1', pg_temp.plan('p1', 'b1', 60)); end $$;
select is(pg_temp.pay('b1', 20) || ' ' || pg_temp.pays('b1'), '{"list_status": "ready", "line_open_amount": 40.00} Paid 20.00 2027-02-01 TRF', 'planned: a part settles the planned payment for that part');
do $$ begin perform pg_temp.ready('Two', array['a2']), pg_temp.ask('f1', pg_temp.plan('p2', 'a2', 30)), pg_temp.ask('f1', pg_temp.plan('p2', 'a2', 25)); end $$;
update payments set created_at = created_at - interval '1 day' where invoice_id = pg_temp.i('a2') and amount = 30;
select is(pg_temp.pay('a2', 100)::jsonb ->> 'list_status', 'done', 'planned: two planned payments of one bill are both settled');
select is(pg_temp.pays('a2'), 'Paid 30.00 2027-02-01 TRF, Paid 70.00 2027-02-01 TRF', 'planned: the last one takes what is left');

-- ── seen ───────────────────────────────────────────────────────────────────────────────────────────
do $$ begin perform pg_temp.ready('Three', array['a3', 'b3']); end $$;
select is(pg_temp.ask('f1', pg_temp.pay_sql('a3', 40, 100))::jsonb ->> 'line_open_amount', '60.00', 'seen: a part is paid');
select is(pg_temp.ask('f1', pg_temp.pay_sql('a3', 40, 100)), '23514 PR_LIST_CHANGED', 'seen: the same call again is refused, because the open amount changed');
select is(pg_temp.pays('a3'), 'Paid 40.00 2027-02-01 TRF', 'seen: and there is one payment');
select is(pg_temp.ask('f1', pg_temp.pay_sql('a3', 60, null)), '22023 a payment needs the open amount that the person saw', 'seen: the amount is required');
select is(pg_temp.ask('f1', pg_temp.pay_sql('a3', 60, 60))::jsonb ->> 'line_open_amount', '0.00', 'seen: the new amount is accepted');

-- ── decided ────────────────────────────────────────────────────────────────────────────────────────
do $$ begin perform pg_temp.ready('Four', array['a4', 'b4']); end $$;
select is((select decided_amount from pg_temp.line('a4')), 100.00, 'decided: the line keeps the open amount of the decision');
set local session_replication_role = replica;
update procurement_invoices set amount = 150 where id = pg_temp.i('a4');
update procurement_invoices set amount = 45 where id = pg_temp.i('b4');
set local session_replication_role = origin;
select is(pg_temp.seen('a4') || ' ' || pg_temp.seen('b4'), '100.00 45.00', 'decided: a bill that grew stays payable for that amount, and a bill that shrank for what is open');
select is(pg_temp.pay('a4', 100.01), '23514 PR_BILL_OVER_OPEN', 'decided: no payment of the line goes above it');
select is(pg_temp.pay('a4', 70)::jsonb ->> 'line_open_amount', '30.00', 'decided: a part leaves the rest of the decision');
select is(pg_temp.pay('a4', 30.01), '23514 PR_BILL_OVER_OPEN', 'decided: and the next payment stays within it');
select is(pg_temp.pay('a4', 30)::jsonb ->> 'line_open_amount', '0.00', 'decided: the decided amount is paid');
select is((select active from pg_temp.line('a4')) || ' ' || payment_request_bill_open_amount(pg_temp.i('a4')), 'false 50.00', 'decided: the line ends, and the rest of the bill is free for another list');

-- ── elsewhere ──────────────────────────────────────────────────────────────────────────────────────
set local session_replication_role = replica;
insert into expense_claims (id, org_id, claimant_id, title, claim_number, currency, amount, status, project_id, approved_by_id, submitted_at) values (pg_temp.i('c1'), pg_temp.i('org'), pg_temp.i('en'), 'Taxi', 'EXP-1', 'IDR', 40, 'Approved', pg_temp.i('prj'), pg_temp.i('pm'), now());
set local session_replication_role = origin;
do $$ begin perform pg_temp.ready('Five', array['a5', 'b5'], array['c1']); end $$;
do $$ begin perform pg_temp.ask('f1', format('select transition_procurement(%L, ''Paid'')::text', pg_temp.i('p5'))); end $$;
select is((select string_agg(k || ' ' || (pg_temp.line(k)).active, ', ' order by k) from unnest(array['a5', 'b5', 'c1']) k) || ', ' || pg_temp.list_status('a5'), 'a5 false, b5 false, c1 true, ready', 'elsewhere: one payment for the purchase ends both lines');
do $$ begin perform pg_temp.ask('f1', format('select transition_expense_claim(%L, ''Paid'', null, ''TRF'')::text', pg_temp.i('c1'))); end $$;
select is((select active from pg_temp.line('c1')) || ' ' || pg_temp.list_status('c1') || ' ' || pg_temp.after('c1'), 'false done done', 'elsewhere: the claim ends its line, and the list finishes with its last line');
-- The mirror of a connected system records the payment without a signed-in person.
do $$ begin perform pg_temp.ready('Six', array['a6']); end $$;
insert into payments (org_id, procurement_id, invoice_id, status, amount, currency) values (pg_temp.i('org'), pg_temp.i('p6'), pg_temp.i('a6'), 'Paid', 99, 'IDR');
select is((select active from pg_temp.line('a6')) || ' ' || pg_temp.list_status('a6') || ' ' || pg_temp.seen('a6'), 'true ready 1.00', 'elsewhere: a part leaves the line with what is open');
insert into payments (org_id, procurement_id, invoice_id, status, amount, currency) values (pg_temp.i('org'), pg_temp.i('p6'), pg_temp.i('a6'), 'Paid', 1, 'IDR');
select is((select active from pg_temp.line('a6')) || ' ' || pg_temp.list_status('a6'), 'false done', 'elsewhere: and the last part ends the line and the list');
do $$ begin perform pg_temp.ready('Seven', array['a7', 'b7']), pg_temp.pay('a7', 100), pg_temp.pay('b7', 60); end $$;
select is(pg_temp.after('a7'), 'line_paid, line_paid, done', 'elsewhere: a list that pays its own lines ends after the last payment');

-- ── taken out ──────────────────────────────────────────────────────────────────────────────────────
do $$ begin perform pg_temp.ready('Eight', array['a8', 'b8']); end $$;
select is(pg_temp.ask('f1', pg_temp.out('a8', null)) || ', ' || pg_temp.ask('f1', pg_temp.out('a8', '  ')), '23514 PR_COMMENT_REQUIRED, 23514 PR_COMMENT_REQUIRED', 'taken out: a decided list asks for the reason');
select is((select string_agg(u || ' ' || pg_temp.try(u, pg_temp.out('a8')), ', ' order by u) from unnest(array['ad', 'ex', 'en']) u), 'ad 42501 only Finance changes payment lists, en 42501 only Finance changes payment lists, ex 42501 only Finance changes payment lists', 'taken out: by Finance only');
select is(pg_temp.ask('f1', pg_temp.out('a8', ' The supplier withdrew it ')) || ' ' || pg_temp.list_status('b8'), 'ok ready', 'taken out: Finance takes an unpaid line out of a decided list');
select is(pg_temp.after('a8'), 'line_removed (The supplier withdrew it)', 'taken out: the history keeps the reason');
select is((select row(active, decision, decided_amount)::text from pg_temp.line('a8')), '(f,,)', 'taken out: the line is off the list');
do $$ begin perform pg_temp.ready('Nine', array['a8']); end $$;
select is(pg_temp.list_status('a8') || ' ' || (select title from payment_lists where id = (pg_temp.line('a8')).list_id), 'ready Nine', 'taken out: and the bill goes on another list');
do $$ begin perform pg_temp.pay('b8', 10); end $$;
select is(pg_temp.ask('f1', pg_temp.out('b8')), '23514 PR_LIST_STATE', 'taken out: a line with a payment stays');
select is(pg_temp.ask('f1', pg_temp.out('a8')) || ' ' || pg_temp.status_of('Nine'), 'ok done', 'taken out: the last line ends the list');
select is(pg_temp.ask('f1', pg_temp.out('a7')), '23514 PR_LIST_STATE', 'taken out: nothing leaves a list that is done');
select * from finish();
rollback;
