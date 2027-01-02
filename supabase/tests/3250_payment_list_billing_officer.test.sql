-- 3250_payment_list_billing_officer.test.sql. Migrations under test: the Billing Officer lines of 3235, 3250, 3253, 3258 and 3259.
-- The Billing Officer has the access level of Finance and reads no payment (2895). So that job role reads no payment list, sets and imports no accounting
-- reference, exports no payment, reads no count and cancels only an own request. Each refusal stands beside the answer that a Finance member gets.
-- MUTATION NOTES (break the tagged line; the named assertion must go red; restore):
--   mut:pl_role_billing (3250) ........... 'refused: the Billing Officer' opens no picker, sets no reference, exports nothing
--   mut:read_index_billing, read_detail_billing (3253) ... 'refused: the Billing Officer' reads no lists, opens no list
--   mut:pl_sec_billing (3250) ............ 'tables: the Billing Officer reads no row'
--   mut:cancel_billing (3235) ............ 'cancel: the Billing Officer cancels no request of another person'
--   mut:pl_role_prices (3250), ex_prices, kr_prices (3259) ... 'prices: ...'
begin;
create extension if not exists pgtap;
select no_plan();
\ir 3240_payment_request_fixture.inc
insert into person values ('bo', 'org', 'Finance', 'active', 'billing_officer');
insert into auth.users (id, email) values (pg_temp.i('bo'), 'pr3240-bo@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values (pg_temp.i('bo'), pg_temp.i('org'), 'Person bo', 'pr3240-bo@example.com', 'Finance', 'active', 'billing_officer');
do $$ begin
  perform pg_temp.purchase('p1'), pg_temp.bill('b1', 'p1', 40), pg_temp.purchase('p2'), pg_temp.request('r2', 'p2'), pg_temp.ask('pm', pg_temp.decide('r2', 'project', 'return', 'Which one?'));
  insert into payment_lists (id, org_id, title, created_by) values (pg_temp.i('l1'), pg_temp.i('org'), 'Draft', pg_temp.i('f1'));
  insert into payment_list_lines (id, org_id, list_id, source_kind, source_id, position) values (pg_temp.i('n1'), pg_temp.i('org'), pg_temp.i('l1'), 'bill', pg_temp.i('b1'), 1);
  insert into payment_list_events (org_id, list_id, kind) values (pg_temp.i('org'), pg_temp.i('l1'), 'created');
end $$;
create temp table step (n int, what text, sentence text, q text, finance text);
insert into step values
  (1, 'reads no lists', 'reads payment lists', 'select jsonb_array_length(payment_list_index() -> ''rows'')', '1'),
  (2, 'opens no list', 'reads payment lists', format('select payment_list_detail(%L) #>> ''{list,title}''', pg_temp.i('l1')), 'Draft'),
  (3, 'opens no picker', 'changes payment lists', format('select jsonb_array_length(payment_list_candidates(%L) -> ''rows'')', pg_temp.i('l1')), '0'),
  (4, 'sets no reference', 'sets accounting references', format('select accounting_reference_set(''bill'', %L, ''GL-1'')::text', pg_temp.i('b1')), 'ok'),
  (5, 'previews no file', 'imports accounting references', 'select accounting_reference_import_preview(''[{"n": 1, "request_number": "X", "accounting_reference": "GL-1"}]'') #>> ''{0,reason}''', 'number_unknown'),
  (6, 'saves no file', 'imports accounting references', 'select accounting_reference_import_save(''[{"n": 1, "request_number": "X", "accounting_reference": "GL-1"}]'') #>> ''{0,reason}''', 'number_unknown'),
  (7, 'exports nothing', 'exports payments', 'select (payment_export_rows(''2026-01-01'', ''2028-01-01'') ? ''rows'')::text', 'true'),
  (8, 'reads no counts', 'reads the payment counts', 'select payment_request_kr_counts(''2027-01-01'') ->> ''direct''', '0');
select is(pg_temp.try('bo', s.q), '42501 the Billing Officer runs billing steps; Finance ' || s.sentence, 'refused: the Billing Officer ' || s.what) from step s order by s.n;
select is(pg_temp.try('f2', s.q), s.finance, 'and Finance gets the answer: ' || s.what) from step s order by s.n;
select is((select string_agg(k || ' ' || pg_temp.try(k, 'select (select count(*) from payment_lists) || '' '' || (select count(*) from payment_list_lines) || '' '' || (select count(*) from payment_list_events) || '' '' || (select count(*) from payments)'), ', ' order by k)
            from unnest(array['bo', 'f2']) k), 'bo 0 0 0 0, f2 1 1 1 0', 'tables: the Billing Officer reads no row of a payment list, as of a payment');

-- ── cancel ─────────────────────────────────────────────────────────────────────────────────────────
select is((select string_agg(k || ' ' || pg_temp.try(k, format('select payment_request_cancel(%L) ->> ''status''', pg_temp.i('r2'))), ', ' order by k) from unnest(array['bo', 'f2', 'en']) k),
  'bo 42501 not authorized, en cancelled, f2 cancelled', 'cancel: the Billing Officer cancels no request of another person');
update payment_requests set requester_id = pg_temp.i('bo') where id = pg_temp.i('r2');
select is(pg_temp.try('bo', format('select payment_request_cancel(%L) ->> ''status''', pg_temp.i('r2'))), 'cancelled', 'cancel: and cancels an own request');

-- ── prices ─────────────────────────────────────────────────────────────────────────────────────────
-- Finance is never in the group from whom prices are hidden, so the rule is shown with the function that answers it.
create function pg_temp.hidden(q text) returns text language plpgsql as $$
declare r text; begin
  create or replace function public.actor_may_see_prices_now() returns boolean language sql stable security definer set search_path = public, pg_temp as 'select false';
  r := pg_temp.try('f2', q); raise exception using errcode = 'ZZ001', message = r;
exception when sqlstate 'ZZ001' then return sqlerrm; end $$;
select is(pg_temp.hidden(s.q), '42501 not authorized: your organisation hides prices from you', 'prices: a person from whom prices are hidden ' || s.what) from step s where s.n in (7, 8);
select is(has_function_privilege(r, f, 'execute'), false, r || ' cannot call ' || f) from unnest(array['anon', 'authenticated']) r, unnest(array['public.payment_request_require_role(text[],text)', 'public.payment_request_require_prices()']) f;
select * from finish();
rollback;
