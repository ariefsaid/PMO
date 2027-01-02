-- 3231_payment_request_billing_officer.test.sql. Migrations under test: the Billing Officer lines of 3231, 3235, 3241, 3242, 3251 and 3370.
-- The Billing Officer has the access level of Finance and runs billing steps only (2895). The job role holds no step of a payment request, takes over no
-- request, links no order, moves no route, chooses no tax, reads no fast track bills, and does not create, change, send, recall, decide or pay a payment list. It asks for a
-- payment as every member does. Each refusal stands beside the answer that a Finance member gets for the same statement.
-- MUTATION NOTES (break the line tagged; an assertion of the named section must go red; restore):
--   steps .... mut:pr_hold_billing (3231), holder_active (3235)
--   refused .. mut:pr_billing_refused (3231), pr_take_billing, pr_link_billing (3241), pr_first_tax_billing (3242), pl_*_billing (3251), pr_bills_billing (3370)
begin;
create extension if not exists pgtap;
select no_plan();
\ir 3240_payment_request_fixture.inc
insert into person values ('bo', 'org', 'Finance', 'active', 'billing_officer');
insert into auth.users (id, email) values (pg_temp.i('bo'), 'pr3240-bo@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values (pg_temp.i('bo'), pg_temp.i('org'), 'Person bo', 'pr3240-bo@example.com', 'Finance', 'active', 'billing_officer');
create function pg_temp.names(ids uuid[]) returns text language sql as $$ select coalesce(string_agg(p.k, ' ' order by p.k), '') from person p where pg_temp.i(p.k) = any (ids) $$;
select is(billing_officer_key_held(pg_temp.i('bo')) and not billing_officer_key_held(pg_temp.i('f1')), true, 'the job role is the one that 2895 reads');

-- ── holds no step ──────────────────────────────────────────────────────────────────────────────────
do $$ begin perform pg_temp.purchase('p1'), pg_temp.request('r1', 'p1'); end $$;
select is(payment_request_person_may_hold(pg_temp.i('bo')), false, 'steps: the Billing Officer may hold none');
select is((select string_agg(s || ': ' || pg_temp.names(payment_request_step_holders(pg_temp.i('r1'), s)), ', ' order by s) from unnest(array['documents', 'tax', 'finance', 'fast_track']) s),
  'documents: f1 f2 f3, fast_track: ex f1 f2 f3, finance: f1 f2 f3, tax: f1 f2 f3', 'steps: the default holders leave the Billing Officer out');
select is(pg_temp.try('ad', format('select payment_request_step_people_save(''documents'', %L::uuid[])', array[pg_temp.i('bo')])), '23514 PR_CANNOT_HOLD', 'steps: an Admin cannot name the Billing Officer');
insert into payment_request_step_people (org_id, step, user_id) values (pg_temp.i('org'), 'tax', pg_temp.i('bo')), (pg_temp.i('org'), 'tax', pg_temp.i('f2'));
select is(pg_temp.names(payment_request_step_holders(pg_temp.i('r1'), 'tax')), 'f2', 'steps: a named person who became Billing Officer holds the step no more');
delete from payment_request_step_people where org_id = pg_temp.i('org');
update projects set project_manager_id = pg_temp.i('bo') where id = pg_temp.i('prj');
insert into spend_approvers (org_id, project_id, profile_id) values (pg_temp.i('org'), pg_temp.i('prj'), pg_temp.i('bo'));
select is(pg_temp.names(payment_request_project_holders(pg_temp.i('r1'))), 'ex pm', 'steps: a Billing Officer who manages the project or is its approver does not hold the project approval');
update projects set project_manager_id = pg_temp.i('pm') where id = pg_temp.i('prj');
update payment_request_steps set holder_ids = holder_ids || pg_temp.i('bo') where request_id = pg_temp.i('r1');
select is(pg_temp.try('bo', pg_temp.decide('r1', 'project')) || ', ' || pg_temp.try('bo', pg_temp.decide('r1', 'project', 'return', 'Why?')), '42501 PR_NOT_HOLDER, 42501 PR_NOT_HOLDER', 'steps: a holder who became Billing Officer decides nothing');

-- ── is refused ─────────────────────────────────────────────────────────────────────────────────────
-- q1 is a no-order request that was returned, and o1 the order for it. r3 is a paid-later fast track request. l1 is a draft list with a line, l2 a sent one.
do $$ begin
  perform pg_temp.purchase('q1', '{"total":100}'), pg_temp.request('r2', 'q1', '{"made":true}'), pg_temp.purchase('o1'),
    pg_temp.purchase('p3'), pg_temp.request('r3', 'p3', '{"handling":"fast_track"}'), pg_temp.ask('f1', pg_temp.decide('r3', 'fast_track')),
    pg_temp.purchase('p4'), pg_temp.bill('b4', 'p4', 40), pg_temp.purchase('p5'), pg_temp.bill('b5', 'p5', 50), pg_temp.bill('b6', 'p5', 60), pg_temp.bill('b7', 'p5', 70),
    pg_temp.purchase('p6', '{"by":"e2"}'), pg_temp.request('r6', 'p6', '{"by":"e2"}'), pg_temp.ask('pm', pg_temp.decide('r6', 'project', 'return', 'Which one?'));
  update profiles set status = 'disabled' where id = pg_temp.i('e2');
  insert into payment_lists (id, org_id, title, created_by) values (pg_temp.i('l1'), pg_temp.i('org'), 'Draft', pg_temp.i('f1')), (pg_temp.i('l2'), pg_temp.i('org'), 'Sent', pg_temp.i('f1')), (pg_temp.i('l3'), pg_temp.i('org'), 'Ready', pg_temp.i('f1'));
  insert into payment_list_lines (id, org_id, list_id, source_kind, source_id, position, decision) values (pg_temp.i('n1'), pg_temp.i('org'), pg_temp.i('l1'), 'bill', pg_temp.i('b5'), 1, null),
    (pg_temp.i('n2'), pg_temp.i('org'), pg_temp.i('l2'), 'bill', pg_temp.i('b6'), 1, null), (pg_temp.i('n3'), pg_temp.i('org'), pg_temp.i('l3'), 'bill', pg_temp.i('b7'), 1, 'pay');
  update payment_lists set status = 'sent', sender_id = pg_temp.i('f1'), decider_id = pg_temp.i('ex'), sent_at = now() where id = pg_temp.i('l2');
  update payment_lists set status = 'ready', sender_id = pg_temp.i('f1'), decider_id = pg_temp.i('ex'), sent_at = now(), decided_at = now() where id = pg_temp.i('l3');
end $$;
create temp table step (n int, what text, sentence text, q text, finance text);
insert into step values
  (1, 'takes over no request', 'takes over payment requests', format('select payment_request_take_over(%L)::text', pg_temp.i('r6')), 'ok'),
  (2, 'links no order', 'links orders to payment requests', format('select payment_request_link_order(%L, %L) ->> ''previous_purchase''', pg_temp.i('r2'), pg_temp.i('o1')), 'cancelled'),
  (3, 'chooses no tax', 'chooses the withheld tax of a payment', format('select payment_request_set_first_payment_tax(%L)::text', (pg_temp.req('r3')).bill_id), 'ok'),
  (4, 'makes no payment list', 'makes payment lists', 'select (payment_list_create(''Week'') is not null)::text', 'true'),
  (5, 'adds no purchase to a list', 'changes payment lists', format('select payment_list_add_from_purchases(%L, %L::uuid[]) ->> ''added''', pg_temp.i('l1'), array[pg_temp.i('p4')]), '1'),
  (6, 'adds no bill to a list', 'changes payment lists', format('select payment_list_add_items(%L, %L) ->> ''added''', pg_temp.i('l1'), jsonb_build_array(jsonb_build_object('source_kind', 'bill', 'source_id', pg_temp.i('b4')))), '1'),
  (7, 'removes no line', 'changes payment lists', format('select payment_list_remove(%L)::text', pg_temp.i('n1')), 'ok'),
  (8, 'moves no line', 'changes payment lists', format('select payment_list_move(%L, 1)::text', pg_temp.i('n1')), 'ok'),
  (9, 'sets no date', 'changes payment lists', format('select payment_list_set_date(%L, ''2027-02-01'')::text', pg_temp.i('n1')), 'ok'),
  (12, 'sets no planned date of a list', 'changes payment lists', format('select payment_list_set_planned_date(%L, ''2027-02-01'')::text', pg_temp.i('l1')), 'ok'),
  (10, 'sends no list', 'sends payment lists', format('select payment_list_send(%L, %L) ->> ''status''', pg_temp.i('l1'), pg_temp.i('ex')), 'sent'),
  (11, 'recalls no list', 'recalls payment lists', format('select payment_list_recall(%L) ->> ''status''', pg_temp.i('l2')), 'recalled'),
  (13, 'reads no fast track bills', 'reads the fast track bills', 'select jsonb_array_length(payment_request_fast_track_bills())::text', '1');
select is(pg_temp.try('bo', s.q), '42501 the Billing Officer runs billing steps; Finance ' || s.sentence, 'refused: the Billing Officer ' || s.what) from step s order by s.n;
select is(pg_temp.try('f2', s.q), s.finance, 'and Finance does it: ' || s.what) from step s order by s.n;
select is(pg_temp.try('bo', format('select payment_request_move_route(%L, ''fast_track'', ''Now'') ->> ''handling''', pg_temp.i('r1'))) || ', ' ||
          pg_temp.try('f2', format('select payment_request_move_route(%L, ''fast_track'', ''Now'') ->> ''handling''', pg_temp.i('r1'))), '42501 PR_NOT_HOLDER, fast_track', 'refused: the Billing Officer moves no route');
select is((select string_agg(k || ': ' || coalesce((select string_agg(key, ', ' order by key) from jsonb_each(pg_temp.try(k, format('select (payment_request_detail(%L) -> ''may'')::text', pg_temp.i('r2')))::jsonb)
             where value = 'true' and key in ('take_over', 'link_order', 'move_route', 'set_first_payment_tax')), 'none'), ' / ' order by k) from unnest(array['bo', 'f2']) k), 'bo: none / f2: link_order, move_route', 'refused: and the detail does not offer it');
create function pg_temp.why(u text, q text) returns text language plpgsql as $$
declare d text; begin perform pg_temp.act(u); execute q; return null;
exception when others then get stacked diagnostics d = pg_exception_detail; perform pg_temp.act(null); return d; end $$;
select is(pg_temp.why('bo', (select q from step where n = 4)), 'billing-officer-steps-only', 'refused: with the detail that the app already words');
-- A list is decided by the person it was sent to, and that person is never a Billing Officer.
select is(pg_temp.why('f1', format('select payment_list_send(%L, %L)', pg_temp.i('l1'), pg_temp.i('bo'))), '{"reason": "role"}', 'refused: a list is not sent to the Billing Officer');
set local session_replication_role = replica; update profiles set role = 'Executive' where id = pg_temp.i('bo'); set local session_replication_role = origin;
select is(pg_temp.why('f1', format('select payment_list_send(%L, %L)', pg_temp.i('l1'), pg_temp.i('bo'))), '{"reason": "role"}', 'refused: the job role decides that, whatever the access level says');
set local session_replication_role = replica; update profiles set role = 'Finance' where id = pg_temp.i('bo'); set local session_replication_role = origin;
update payment_lists set decider_id = pg_temp.i('bo') where id = pg_temp.i('l2');
select is(pg_temp.try('bo', format('select payment_list_decide(%L, ''pay'') ->> ''status''', pg_temp.i('n2'))) || ', ' || pg_temp.try('bo', format('select payment_list_mark_rest_pay(%L) ->> ''status''', pg_temp.i('l2'))),
  '42501 PR_LIST_DECIDER, 42501 PR_LIST_DECIDER', 'refused: the Billing Officer decides no list');
select is(pg_temp.try('bo', format('select payment_list_record_payment(%L, ''2027-02-01'', ''TRF-1'', 70, 70) ->> ''list_status''', pg_temp.i('n3'))) like '42501 the Billing Officer runs billing steps; Finance %', true, 'refused: the Billing Officer pays no line');
select is(pg_temp.try('f2', format('select (payment_list_record_payment(%L, ''2027-02-01'', ''TRF-1'', 70, 70) is not null)::text', pg_temp.i('n3'))), 'true', 'and Finance pays it');

-- ── asks for a payment as every member ─────────────────────────────────────────────────────────────
create temp table own as select pg_temp.ask('bo', format('select payment_request_save_draft(%L) ->> ''id''', jsonb_build_object('project_id', pg_temp.i('prj'), 'supplier_id', pg_temp.i('sup'), 'doc_kind', 'service',
  'invoice_number', 'BO-1', 'invoice_date', '2027-01-02', 'amount', 10, 'tax_treatment', 'inclusive', 'description', 'A visa'))) as id;
select is(pg_temp.ask('bo', format('select payment_request_send(%L) ->> ''status''', (select id from own))), 'waiting', 'own request: the Billing Officer sends one');
select is(pg_temp.try('bo', format('select payment_request_cancel(%L) ->> ''status''', (select id from own))), 'cancelled', 'own request: and may cancel it');
select * from finish();
rollback;
