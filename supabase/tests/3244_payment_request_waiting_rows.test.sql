-- 3244_payment_request_waiting_rows.test.sql. Migration under test: 3244.
-- A request waits for each holder of its open steps, once. A payment list waits for the person it was sent to. The count, the Home list and the chips read this.
-- MUTATION NOTES (break the line tagged in 3244; the named assertion must go red; restore):
--   mut:pr_wait_off ..... 'nothing waits while payment requests are off'
--   mut:pr_wait_decide .. 'a holder who lost the role sees nothing'
--   mut:pr_wait_status .. 'a returned request waits for nobody'
--   mut:pr_wait_holder .. 'a new project manager sees the request, and the earlier one does not'
--   mut:pr_wait_list .... 'a list waits for the person it was sent to'
--   mut:pr_one_row_approves . 'one row: a purchase that the request does not approve keeps its own row'
--   mut:pr_wait_rank .... 'a fast track request comes first' and 'urgent first, fast track next, then the rest from the oldest'
--   mut:pr_wait_amount .. the section 'the facts of a waiting request'
--   mut:pr_one_row_step, pr_one_row_count, pr_one_row_list, pr_one_row_home .. the section 'one row for one decision'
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
-- The earlier manager is no approver of the project or of the purchase, so nothing else makes that person a holder (3235).
set local session_replication_role = replica; update procurements set approved_by_id = pg_temp.i('ex') where id = pg_temp.i('p1'); set local session_replication_role = origin;
delete from spend_approvers where org_id = pg_temp.i('org') and profile_id = pg_temp.i('pm');
update projects set project_manager_id = pg_temp.i('pm2') where id = pg_temp.i('prj');
select is(pg_temp.waiting('pm2') || ' / ' || pg_temp.waiting('pm'), 'N-r1 · Request r1 / ok', 'a new project manager sees the request, and the earlier one does not');
insert into spend_approvers (org_id, project_id, profile_id) values (pg_temp.i('org'), pg_temp.i('prj'), pg_temp.i('pm'));
update projects set project_manager_id = pg_temp.i('pm') where id = pg_temp.i('prj');
update payment_request_steps set holder_ids = holder_ids || pg_temp.i('en') where request_id = pg_temp.i('r2');
update profiles set role = 'Finance' where id = pg_temp.i('en');
select is(pg_temp.waiting('en'), 'ok', 'and never for its requester');
update profiles set role = 'Engineer' where id = pg_temp.i('en');
do $$ begin perform pg_temp.purchase('p3'), pg_temp.request('r3', 'p3', '{"handling":"fast_track"}'); end $$;
select is(pg_temp.waiting('ex'), 'N-r3 · Request r3, N-r1 · Request r1', 'a fast track request comes first');
-- The order of the request list (payment_request_rank), and another kind has the place of a normal request.
do $$ begin perform pg_temp.purchase('p4'), pg_temp.request('r4', 'p4', '{"handling":"urgent"}'); end $$;
insert into payment_lists (org_id, title, status, created_by, decider_id, sender_id, sent_at) values (pg_temp.i('org'), 'Week 0', 'sent', pg_temp.i('f1'), pg_temp.i('ex'), pg_temp.i('f1'), now() - interval '3 days');
select is(pg_temp.waiting('ex'), 'N-r4 · Request r4, N-r3 · Request r3, Week 0, N-r1 · Request r1', 'urgent first, fast track next, then the rest from the oldest');
update payment_requests set status = 'cancelled' where id = pg_temp.i('r4'); delete from payment_lists where title = 'Week 0' and org_id = pg_temp.i('org');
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
  (pg_temp.i('org'), 'Week 1', 'sent', pg_temp.i('f1'), pg_temp.i('ad'), pg_temp.i('f1'), now()), (pg_temp.i('org'), 'Week 2', 'ready', pg_temp.i('f1'), pg_temp.i('ad'), pg_temp.i('f1'), now()),
  (pg_temp.i('org'), 'Week 3', 'sent', pg_temp.i('f1'), pg_temp.i('f2'), pg_temp.i('f1'), now());
select is(pg_temp.waiting('ad') || ' / ' || pg_temp.waiting('f2') || ' / ' || pg_temp.waiting('f3'), 'Week 1 / N-r3 · Request r3 / N-r3 · Request r3', 'a list waits for the person it was sent to');
update organizations set payment_requests_enabled = false where id = pg_temp.i('org');
select is(pg_temp.waiting('ad') || ' ' || pg_temp.waiting('ex'), 'ok ok', 'nothing waits while payment requests are off');
update organizations set payment_requests_enabled = true where id = pg_temp.i('org');

-- ── one row for one decision ───────────────────────────────────────────────────────────────────────
-- Everything before is closed. na is a no-order request, nf one on the fast track, and their purchases wait for approval by pm or ex.
update payment_lists set status = 'done' where org_id = pg_temp.i('org');
update payment_requests set status = 'cancelled' where org_id = pg_temp.i('org');
update payment_request_steps set status = 'cancelled' where org_id = pg_temp.i('org') and status = 'waiting';
create function pg_temp.seen(u text) returns text language sql as $$
  select concat_ws(' | ', 'count ' || pg_temp.try(u, 'select my_waiting_for_you_count()'),
    'list ' || pg_temp.try(u, 'with i as materialized (select approvals_inbox() b), k as (select x ->> ''title'' as t from i, jsonb_array_elements(b -> ''decisions'') x
        union all select p ->> ''title'' from i, jsonb_array_elements(b -> ''procurements'') p join lateral (select 1 from jsonb_array_elements(b -> ''procurementRoutes'') r
          where r ->> ''procurement_id'' = p ->> ''id'' and r -> ''approvers'' @> jsonb_build_array(jsonb_build_object(''id'', auth.uid()))) r on true) select string_agg(t, '', '' order by t) from k'),
    'home ' || pg_temp.try(u, 'select string_agg(e -> ''row'' ->> ''title'', '', '' order by e -> ''row'' ->> ''title'') from jsonb_path_query(my_home_needs(), ''strict $.**?((@.kind == "payment_request" || @.kind == "procurement") && exists(@.row))'') e')) $$;
do $$ begin perform pg_temp.purchase('na', '{"status":"Requested","approver":null,"total":100}'), pg_temp.request('ra', 'na', '{"made":true}'); end $$;
select is(pg_temp.seen('pm'), 'count 1 | list N-ra · Request ra | home N-ra · Request ra', 'one row: the holder of the project step sees the request and not its purchase');
select is(pg_temp.seen('ex'), 'count 1 | list N-ra · Request ra | home N-ra · Request ra', 'one row: each holder does');
do $$ begin perform pg_temp.purchase('nf', '{"status":"Requested","approver":null,"total":100}'), pg_temp.request('rf', 'nf', '{"made":true,"handling":"fast_track"}'); end $$;
select is(pg_temp.seen('ex'), 'count 2 | list N-ra · Request ra, N-rf · Request rf | home N-ra · Request ra, N-rf · Request rf', 'one row: the holder of the fast track step too');
select is(pg_temp.seen('pm'), 'count 2 | list N-ra · Request ra, Purchase nf | home N-ra · Request ra, Purchase nf', 'one row: a person who sees only the purchase keeps the purchase');
-- The decision on a request approves only the purchase that the request made for its own amount. Another purchase keeps its own row.
do $$ begin perform pg_temp.purchase('nt', '{"status":"Requested","approver":null,"total":250}'), pg_temp.request('rt', 'nt', '{"made":true}'), pg_temp.purchase('no', '{"status":"Requested","approver":null,"total":100}'), pg_temp.request('ro', 'no'); end $$;
select is(pg_temp.seen('ex'), 'count 6 | list N-ra · Request ra, N-rf · Request rf, N-ro · Request ro, N-rt · Request rt, Purchase no, Purchase nt | home N-ra · Request ra, N-rf · Request rf, N-ro · Request ro, N-rt · Request rt, Purchase no, Purchase nt', 'one row: a purchase that the request does not approve keeps its own row');
set local session_replication_role = replica; update procurements set status = 'Cancelled' where id in (pg_temp.i('nt'), pg_temp.i('no')); set local session_replication_role = origin;
update payment_requests set status = 'cancelled' where id in (pg_temp.i('rt'), pg_temp.i('ro'));
-- A documents check decides on other things than the purchase, so its holder keeps the purchase.
update payment_request_steps set holder_ids = array[pg_temp.i('ex')] where request_id = pg_temp.i('ra') and step = 'project';
insert into payment_request_steps (org_id, request_id, round, step, holder_ids) values (pg_temp.i('org'), pg_temp.i('ra'), 1, 'documents', array[pg_temp.i('pm')]);
insert into payment_request_step_people (org_id, step, user_id) values (pg_temp.i('org'), 'documents', pg_temp.i('pm'));
select is(pg_temp.seen('pm'), 'count 3 | list N-ra · Request ra, Purchase na, Purchase nf | home N-ra · Request ra, Purchase na, Purchase nf', 'one row: the holder of a check keeps the purchase');
update payment_request_steps set status = 'not_used' where request_id = pg_temp.i('ra') and step = 'documents';
delete from payment_request_step_people where org_id = pg_temp.i('org');
update payment_request_steps set holder_ids = array[pg_temp.i('ex'), pg_temp.i('pm')] where request_id = pg_temp.i('ra') and step = 'project';
update organizations set payment_requests_enabled = false where id = pg_temp.i('org');
select is(pg_temp.seen('ex'), 'count 2 | list Purchase na, Purchase nf | home Purchase na, Purchase nf', 'one row: while payment requests are off no request waits, so the purchases do');
update organizations set payment_requests_enabled = true where id = pg_temp.i('org');
-- The purchase page still approves, and that closes the project step.
select is(pg_temp.ask('pm', format('select transition_procurement(%L, ''Approved'', ''Fine'')::text', pg_temp.i('na'))) || ' ' || pg_temp.steps('ra'), 'ok project done, documents waiting, tax waiting', 'one row: an approval on the purchase page closes the project step');
select is(pg_temp.seen('pm') || ' / ' || pg_temp.seen('ex'), 'count 1 | list Purchase nf | home Purchase nf / count 1 | list N-rf · Request rf | home N-rf · Request rf', 'one row: and both rows of it are gone');
select is(pg_temp.try('ex', 'select string_agg(coalesce(x.purchase_id::text, ''none''), '', '') from my_waiting_decisions() x where x.record_id = ' || quote_literal(pg_temp.i('rf'))), pg_temp.i('nf')::text, 'one row: the request names the purchase that its holder decides with it');

-- ── the facts of a waiting request ─────────────────────────────────────────────────────────────────
-- The same four facts stand in the list, in the Approvals read and in the Home read. The amount is what the supplier bills, tax included.
create function pg_temp.facts(u text) returns text language sql as $$
  select concat_ws(' | ', 'list ' || pg_temp.try(u, 'select string_agg(concat_ws('', '', x.requester_name, coalesce(trim_scale(x.amount)::text, ''no amount''), x.currency, coalesce(x.project_name, ''no project'')), ''; '') from my_waiting_decisions() x where x.kind = ''payment_request'''),
    'inbox ' || pg_temp.try(u, 'select string_agg(concat_ws('', '', x ->> ''requester_name'', coalesce(trim_scale((x ->> ''amount'')::numeric)::text, ''no amount''), x ->> ''currency'', coalesce(x ->> ''project_name'', ''no project'')), ''; '') from jsonb_array_elements(approvals_inbox() -> ''decisions'') x where x ->> ''kind'' = ''payment_request'''),
    'home ' || pg_temp.try(u, 'select string_agg(concat_ws('', '', e -> ''row'' ->> ''requesterName'', coalesce(trim_scale((e -> ''row'' ->> ''amount'')::numeric)::text, ''no amount''), e -> ''row'' ->> ''currency'', coalesce(e -> ''row'' ->> ''projectName'', ''no project'')), ''; '') from jsonb_path_query(my_home_needs(), ''strict $.**?(@.kind == "payment_request" && exists(@.row))'') e')) $$;
update payment_requests set amount = 100, tax_treatment = 'exclusive', tax_amount = 11 where id = pg_temp.i('rf');
create function pg_temp.same(f text) returns text language sql as $$ select format('list %1$s | inbox %1$s | home %1$s', f) $$;
select is(pg_temp.facts('ex'), pg_temp.same((select concat_ws(', ', p.full_name, '111', r.currency, j.name) from payment_requests r join profiles p on p.id = r.requester_id join projects j on j.id = r.project_id where r.id = pg_temp.i('rf'))),
  'facts: the requester, the amount with its tax and the project');
update payment_requests set amount = 111, tax_treatment = 'inclusive' where id = pg_temp.i('rf');
select matches(pg_temp.facts('ex'), '^list [^|]*, 111, .* home [^|]*, 111, ', 'facts: an amount that includes its tax is not counted twice');
-- Without the price right only a person whose decision the request records reads its amount.
delete from payment_request_readers where request_id = pg_temp.i('rf') and user_id = pg_temp.i('ex') and reason in ('holder', 'decider');
set local session_replication_role = replica;
update organizations set hide_prices_from_requesters = true where id = pg_temp.i('org');
update profiles set built_in_role = 'executive' where id = pg_temp.i('ex');
delete from built_in_role_capabilities where role_key = 'executive' and capability = 'sees_prices';
set local session_replication_role = origin;
select matches(pg_temp.facts('ex'), '^list [^|]*, no amount, .* home [^|]*, no amount, ', 'facts: a person without the price right reads no amount');
select is(pg_temp.try('pm', 'select count(*) filter (where kind <> ''payment_request'' and num_nonnulls(requester_name, amount, currency, project_name, purchase_id) > 0) from my_waiting_decisions()'), '0', 'facts: the other kinds carry none');
select is(has_function_privilege('anon', 'public.my_waiting_decisions()', 'execute'), false, 'a visitor does not read the list');
select * from finish();
rollback;
