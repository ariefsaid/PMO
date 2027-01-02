-- 3237_payment_request_direct_bill_event.test.sql. Migration under test: 3237_payment_request_direct_bill_event.sql.
-- A closed or unsent request tells in its history that its supplier invoice was recorded as a direct bill.
-- MUTATION NOTES (break the line tagged in 3237; the named assertion must go red; restore):
--   mut:direct_event .... 'the history of the draft holds one event with the person and the purchase'
begin;
create extension if not exists pgtap;
select no_plan();
\ir 3232_payment_request_fixture.inc
create temp table r as select pg_temp.draft('a5', '{"invoice_number": "INV-9"}') as draft, pg_temp.draft('a5', '{"invoice_number": "INV-8"}') as other;
create function pg_temp.events(p uuid) returns text language sql as $$
  select coalesce(string_agg(right(actor_id::text, 2) || ' ' || right(data ->> 'procurement_id', 2), ', '), '') from payment_request_events where request_id = p and kind = 'direct_bill_recorded' $$;
create function pg_temp.direct(p_number text, p_tax numeric) returns text language sql as $$
  select pg_temp.as('a4', format('select (create_procurement_invoice(%L, ''Received'', ''2027-01-02'', %L, 5, p_tax_treatment => ''inclusive'', p_tax_amount => %s)).reference_number', pg_temp.i('c1'), p_number, p_tax)) $$;
select is(pg_temp.direct('inv-9', -1), '23514 new', 'a bill that is refused for another reason');
select is(pg_temp.events(draft), '', 'leaves no event') from r;
select is(pg_temp.direct('inv-9', 0), 'inv-9', 'a draft does not stop a direct bill');
select is(pg_temp.events(draft), 'a4 c1', 'the history of the draft holds one event with the person and the purchase') from r;
select is(pg_temp.events(other), '', 'another request gets no event') from r;
select is(pg_temp.as('a5', format('select count(*)::text from jsonb_array_elements(payment_request_detail(%L)->''events'') e where e->>''kind'' = ''direct_bill_recorded'' and e->>''actor_name'' = ''Finance''', draft)), '1', 'the requester reads it in the request') from r;
select is(pg_temp.send('a5', draft), '23514 PR_DUPLICATE_INVOICE:', 'the draft is refused when it is sent after the bill') from r;
select is(pg_temp.as(u, format('select payment_request_direct_bill_event(%L, %L)::text', draft, pg_temp.i('c1'))), '42501 permission', 'no client writes the event: ' || u) from r cross join unnest(array['a1', 'a4', 'a5']) u;
select * from finish();
rollback;
