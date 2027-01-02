-- 3247_payment_request_release_ready.test.sql. Migrations under test: 3247, and the rollback files of 3240 to 3247.
-- The checks are released and no organisation is turned on by that. The rollback turns payment requests off first, with an audit event, and keeps the data.
-- 3247_payment_request_rollback.inc is a copy of those rollback files, in the order in which they run. Change both together.
begin;
create extension if not exists pgtap;
select no_plan();
\ir 3240_payment_request_fixture.inc
select is((select checks_ready from payment_request_release), true, 'the checks are released');
do $$ begin perform pg_temp.purchase('p1'), pg_temp.request('r1', 'p1'), pg_temp.to_finance('r1'), pg_temp.ask('f3', pg_temp.decide('r1', 'finance')), pg_temp.request('r2', 'p1'); end $$;
create temp table kept as select (select count(*) from payment_requests) r, (select count(*) from payment_request_steps) s, (select count(*) from payment_request_events) e, (select count(*) from procurement_invoices) b, (select count(*) from audit_events) a;
create temp table on_before as select id from organizations where payment_requests_enabled;
\ir 3247_payment_request_rollback.inc
select is((select checks_ready from payment_request_release), false, 'rollback: the checks are not released');
select is((select count(*)::int from organizations where payment_requests_enabled), 0, 'rollback: payment requests are off in every organisation');
select is((select count(*) from audit_events) - (select a from kept), (select count(*) from on_before), 'rollback: with one audit event for each');
select is((select count(*) from audit_events a join on_before o on o.id = a.org_id where a.detail::text like '%payment_requests_enabled%' and a.created_at = now()) >= 2, true, 'rollback: that names the switch');
select is((select row((select count(*) from payment_requests), (select count(*) from payment_request_steps), (select count(*) from payment_request_events), (select count(*) from procurement_invoices))::text), (select row(r, s, e, b)::text from kept), 'rollback: the requests, their history and their bills stay');
select is((select string_agg(tgname, ', ') from pg_trigger where tgname in ('payment_request_payment_guard', 'payment_request_purchase_event', 'payment_request_manager_event')), null, 'rollback: the triggers are gone');
select is((select prosrc like '%PR_NOT_BUILT%' from pg_proc where oid = 'public.payment_request_decide(uuid,text,text,text,text,numeric)'::regprocedure), true, 'rollback: a decision is refused again');
select is(pg_temp.try('f1', format('select (create_payment(%L, %L, null, null, null, 100)).status', pg_temp.i('p1'), (pg_temp.req('r1')).bill_id)), 'Scheduled', 'rollback: the bill that was made is paid as any bill');
select is(pg_temp.try('f1', format('select transition_procurement(%L, ''Paid'')::text', pg_temp.i('p1'))), 'ok', 'rollback: and its purchase takes the Paid step');
select is(pg_temp.try('f1', 'select count(*) from my_waiting_decisions()'), '0', 'rollback: the waiting list answers');
select * from finish();
rollback;
