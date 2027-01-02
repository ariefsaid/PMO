-- 3245_payment_request_purchase_events.test.sql. Migration under test: 3245.
-- A decision on the purchase itself reaches its requests: approved, rejected and cancelled.
-- MUTATION NOTES (break the line tagged in 3245; the named assertion must go red; restore):
--   mut:pr_event_internal ... 'the decision on the request writes the project step once'
--   mut:pr_event_open ....... 'an approved request keeps its state'
--   mut:pr_event_own ........ 'an existing purchase that is rejected leaves its request alone'
--                             and 'a returned request is not rejected: it stays with its requester'
--   mut:pr_event_requester .. 'an approval by the requester does not count as the project approval'
--   mut:pr_event_manager .... 'a new project manager holds the waiting project step'
begin;
create extension if not exists pgtap;
select no_plan();
\ir 3240_payment_request_fixture.inc
create function pg_temp.go(p text, s text, n text default null) returns text language sql as $$ select format('select transition_procurement(%L, %L, %L)::text', pg_temp.i(p), s, n) $$;
create function pg_temp.state(k text) returns text language sql as $$ select (pg_temp.req(k)).status || ': ' || pg_temp.steps(k) $$;
create function pg_temp.made(k text) returns void language sql as $$
  select pg_temp.purchase('p-' || k, '{"status":"Requested","approver":null,"total":100}'), pg_temp.request(k, 'p-' || k, '{"made":true}'); $$;

do $$ begin perform pg_temp.purchase('p-a', '{"status":"Requested","approver":null,"total":100}'), pg_temp.request('a', 'p-a', '{"made":true}'); end $$;
select is(pg_temp.ask('pm', pg_temp.go('p-a', 'Approved', 'Fine')) || ' ' || pg_temp.state('a'), 'ok waiting: project done, documents waiting, tax waiting', 'the approval of the purchase is the project approval');
select is((select decided_by = pg_temp.i('pm') and comment = 'Fine' and facts_hash is not null from payment_request_steps where request_id = pg_temp.i('a') and step = 'project'), true, 'by the person who approved it');
select is(pg_temp.notices('f1', 'a'), 'Payment request waiting for you, Payment request waiting for you', 'and the holders of both checks are told');
select is(pg_temp.try('pm', pg_temp.decide('a', 'project')), '23514 PR_BAD_STATE', 'the project step takes no second decision');

do $$ begin perform pg_temp.purchase('p-b', '{"status":"Requested","approver":null,"total":100}'), pg_temp.request('b', 'p-b', '{"made":true}'), pg_temp.ask('pm', pg_temp.decide('b', 'project')); end $$;
select is((select string_agg(kind || ' ' || coalesce(data ->> 'source', 'request'), ', ') from payment_request_events where request_id = pg_temp.i('b')) || ' ' || (select count(*) from payment_request_steps where request_id = pg_temp.i('b')), 'step_approved request 3', 'the decision on the request writes the project step once');

do $$ begin perform pg_temp.purchase('p-c', '{"status":"Requested","approver":null,"total":100}'), pg_temp.request('c', 'p-c', '{"made":true}'); end $$;
select is(pg_temp.ask('pm', pg_temp.go('p-c', 'Rejected', 'Not needed')) || ' ' || pg_temp.state('c'), 'ok rejected: project cancelled', 'a rejected purchase rejects the request it was made for');
select is((select title || ': ' || body from notifications where owner_id = pg_temp.i('en') and metadata #>> '{entity,id}' = pg_temp.i('c')::text), 'Your payment request was rejected: Not needed', 'and the requester reads why');
select is((select string_agg(kind || ' ' || (data ->> 'reason'), ', ') from payment_request_events where request_id = pg_temp.i('c')), 'rejected purchase_rejected', 'the history names the reason');

do $$ begin perform pg_temp.purchase('p-d', '{"total":1000}'), pg_temp.request('d', 'p-d'), pg_temp.request('d2', 'p-d'), pg_temp.request('d3', 'p-d'), pg_temp.ask('pm', pg_temp.decide('d2', 'project', 'return', 'Which order?')),
  pg_temp.to_finance('d3'), pg_temp.ask('f3', pg_temp.decide('d3', 'finance')); end $$;
select is(pg_temp.ask('pm', pg_temp.go('p-d', 'Cancelled')), 'ok', 'an existing purchase is cancelled');
select is(pg_temp.state('d') || ' / ' || pg_temp.state('d2'), 'cancelled: project cancelled / cancelled: project returned', 'its waiting and returned requests are cancelled');
select is(pg_temp.state('d3') || ' ' || (select voided_at is null from procurement_invoices where payment_request_id = pg_temp.i('d3')), 'approved: project done, documents done, tax done, finance done true', 'an approved request keeps its state');
select is(pg_temp.notices('en', 'd'), 'Your payment request was cancelled', 'the requester is told');

do $$ begin perform pg_temp.purchase('p-e', '{"status":"Requested","approver":null}'), pg_temp.request('e', 'p-e'), pg_temp.ask('pm', pg_temp.go('p-e', 'Rejected', 'No')); end $$;
select is(pg_temp.state('e'), 'waiting: project waiting', 'an existing purchase that is rejected leaves its request alone');

do $$ begin perform pg_temp.made('h'), pg_temp.ask('pm', pg_temp.decide('h', 'project', 'return', 'Which site?')), pg_temp.ask('pm', pg_temp.go('p-h', 'Rejected', 'No')); end $$;
select is((select status::text from procurements where id = pg_temp.i('p-h')) || ' ' || pg_temp.state('h'), 'Rejected returned: project returned', 'a returned request is not rejected: it stays with its requester');

do $$ begin perform pg_temp.purchase('p-f', '{"status":"Requested","approver":null,"total":100}'), pg_temp.request('f', 'p-f', '{"made":true,"by":"pm"}'), pg_temp.ask('pm', pg_temp.go('p-f', 'Approved')); end $$;
select is((select status::text from procurements where id = pg_temp.i('p-f')) || ' ' || pg_temp.state('f'), 'Approved waiting: project waiting', 'an approval by the requester does not count as the project approval');

do $$ begin perform pg_temp.purchase('p-g', '{"status":"Requested","approver":null,"total":100}'), pg_temp.request('g', 'p-g', '{"made":true,"handling":"fast_track"}'), pg_temp.ask('pm', pg_temp.go('p-g', 'Approved')); end $$;
select is(pg_temp.state('g'), 'waiting: fast_track waiting', 'a fast track request keeps its one check');
select is(pg_temp.ask('f1', pg_temp.decide('g', 'fast_track')), 'approved', 'which then needs no approval of the purchase');
do $$ begin insert into spend_approvers (org_id, project_id, profile_id) values (pg_temp.i('org'), pg_temp.i('prj2'), pg_temp.i('ex'));
  perform pg_temp.purchase('p-m', '{"approver":null,"project":"prj2"}'), pg_temp.request('m', 'p-m'); update projects set project_manager_id = pg_temp.i('pm') where id = pg_temp.i('prj2'); end $$;
select is((select pg_temp.i('pm') = any (holder_ids) and not pg_temp.i('pm2') = any (holder_ids) from payment_request_steps where request_id = pg_temp.i('m') and step = 'project'), true, 'a new project manager holds the waiting project step');
select is(pg_temp.notices('pm', 'm'), 'Payment request waiting for you', 'and is told');

select is(has_function_privilege('authenticated', 'public.payment_request_purchase_event()', 'execute') or has_function_privilege('service_role', 'public.payment_request_purchase_event()', 'execute'), false, 'no role calls the trigger function');
select * from finish();
rollback;
