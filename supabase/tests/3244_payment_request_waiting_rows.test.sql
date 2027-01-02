-- 3244_payment_request_waiting_rows.test.sql. Migration under test: 3244.
-- A request waits for each holder of its open steps, once. A payment list waits for the person it was sent to. The count, the Home list and the chips read this.
-- MUTATION NOTES (break the line tagged in 3244; the named assertion must go red; restore):
--   mut:pr_wait_off ..... 'nothing waits while payment requests are off'
--   mut:pr_wait_decide .. 'a holder who lost the role sees nothing'
--   mut:pr_wait_status .. 'a returned request waits for nobody'
--   mut:pr_wait_holder .. 'each request waits for the holders of its step' and 'and never for its requester'
--   mut:pr_wait_list .... 'a list waits for the person it was sent to'
--   mut:pr_wait_fast .... 'a fast track request comes first'
begin;
create extension if not exists pgtap;
select no_plan();
\ir 3240_payment_request_fixture.inc
create function pg_temp.waiting(u text) returns text language sql as $$ select pg_temp.try(u, 'select string_agg(title, '', '' order by n) from (select w.*, row_number() over () n from my_waiting_decisions() w) x where kind like ''payment_%''') $$;

do $$ begin perform pg_temp.purchase('p1'), pg_temp.request('r1', 'p1'), pg_temp.purchase('p2'), pg_temp.request('r2', 'p2'), pg_temp.ask('pm', pg_temp.decide('r2', 'project')); end $$;
update payment_request_steps set opened_at = now() - interval '2 days' where request_id = pg_temp.i('r1');
update payment_request_steps set opened_at = now() - interval '1 day' where request_id = pg_temp.i('r2');
select is((select string_agg(k || ' ' || pg_temp.waiting(k), '; ' order by k) from unnest(array['ad', 'en', 'ex', 'f1', 'fu', 'of', 'oe', 'pm', 'pm2']) k),
  'ad ok; en ok; ex N-r1 · Request r1; f1 N-r2 · Request r2; fu 42501 LIGHT_ACCOUNT; oe ok; of ok; pm N-r1 · Request r1; pm2 ok', 'each request waits for the holders of its step');
select is((select count(*)::int from payment_request_steps where request_id = pg_temp.i('r2') and status = 'waiting' and pg_temp.i('f1') = any (holder_ids)), 2, 'f1 holds two open steps of one request, which is one row');
update payment_request_steps set holder_ids = holder_ids || pg_temp.i('en') where request_id = pg_temp.i('r2');
update profiles set role = 'Finance' where id = pg_temp.i('en');
select is(pg_temp.waiting('en'), 'ok', 'and never for its requester');
update profiles set role = 'Engineer' where id = pg_temp.i('en');
do $$ begin perform pg_temp.purchase('p3'), pg_temp.request('r3', 'p3', '{"handling":"fast_track"}'); end $$;
select is(pg_temp.waiting('ex'), 'N-r3 · Request r3, N-r1 · Request r1', 'a fast track request comes first');
select is(pg_temp.ask('ex', 'select count(*) from my_waiting_decisions() where kind = ''payment_request'''), '2', 'the waiting count has both');
select is(pg_temp.ask('ex', 'select string_agg(e ->> ''kind'' || '' '' || (e -> ''row'' ->> ''title''), '', '' order by e -> ''row'' ->> ''title'') from jsonb_path_query(my_home_needs(), ''strict $.**?(@.kind == "payment_request" && exists(@.row))'') e'),
  'payment_request N-r1 · Request r1, payment_request N-r3 · Request r3', 'the Home list has both');
update profiles set role = 'Engineer' where id = pg_temp.i('ex');
select is(pg_temp.waiting('ex'), 'ok', 'a holder who lost the role sees nothing');
update profiles set role = 'Executive' where id = pg_temp.i('ex');
select pg_temp.ask('pm', pg_temp.decide('r1', 'project', 'return', 'Which order?'));
select is(pg_temp.waiting('pm'), 'ok', 'a decided request leaves the list');
select pg_temp.ask('f1', pg_temp.decide('r2', 'documents', 'return', 'Not readable'));
select is(pg_temp.waiting('f2'), 'N-r3 · Request r3', 'a returned request waits for nobody');

insert into payment_lists (org_id, title, status, created_by, decider_id, sender_id, sent_at) values
  (pg_temp.i('org'), 'Week 1', 'sent', pg_temp.i('f1'), pg_temp.i('ad'), pg_temp.i('f1'), now()), (pg_temp.i('org'), 'Week 2', 'decided', pg_temp.i('f1'), pg_temp.i('ad'), pg_temp.i('f1'), now()),
  (pg_temp.i('org'), 'Week 3', 'sent', pg_temp.i('f1'), pg_temp.i('f2'), pg_temp.i('f1'), now());
select is(pg_temp.waiting('ad') || ' / ' || pg_temp.waiting('f2') || ' / ' || pg_temp.waiting('f3'), 'Week 1 / N-r3 · Request r3 / N-r3 · Request r3', 'a list waits for the person it was sent to');
update organizations set payment_requests_enabled = false where id = pg_temp.i('org');
select is(pg_temp.waiting('ad') || ' ' || pg_temp.waiting('ex'), 'ok ok', 'nothing waits while payment requests are off');
select * from finish();
rollback;
