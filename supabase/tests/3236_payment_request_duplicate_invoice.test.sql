-- 3236_payment_request_duplicate_invoice.test.sql. Migration under test: 3236_payment_request_duplicate_invoice.sql.
-- One supplier invoice is entered once (REQ-10, INV-4). The table of the rule is data, and each row is asked of the predicate and of the real
-- function, so the two cannot differ.
-- MUTATION NOTES (break the line tagged in 3236; the named assertion must go red; restore):
--   mut:duplicate_active ..... 'a direct bill is accepted while the switch is off'
--   mut:duplicate_lock ....... scripts/test-payment-request-concurrency.sh, 'one of two sends at the same moment is refused'
--   mut:duplicate_case ....... 'the letter case and the spaces do not count'
--   mut:duplicate_name ....... 'a supplier without a record is known by its name'
--   mut:duplicate_live ....... 'a voided bill does not count'
--   mut:duplicate_no_supplier  'a bill of the same purchase without a supplier counts'
--   mut:duplicate_closed ..... 'a bill on a rejected purchase does not count'
--   mut:duplicate_named ...... 'the refusal names the request only to a reader'
--   mut:direct_bill_checked .. 'a direct bill for an invoice that a request holds is refused'
--   mut:direct_bill_import ... 'an import key that a person gives frees nothing'
begin;
create extension if not exists pgtap;
select no_plan();
\ir 3232_payment_request_fixture.inc
-- The answer for an invoice: ok, event when the matching request got one, or the code.
create function pg_temp.ask(p_number text, p_route text, p_purchase uuid default null, p_supplier uuid default pg_temp.i('d1'), p_name text default null, u text default 'a4') returns text language plpgsql as $$
declare n bigint := (select count(*) from payment_request_events where kind = 'direct_bill_recorded');
begin
  perform pg_temp.act(pg_temp.i(u));
  perform payment_request_assert_no_duplicate_invoice(pg_temp.i('0a'), p_supplier, p_name, p_number, p_purchase, p_route);
  perform pg_temp.act(null);
  return case when (select count(*) from payment_request_events where kind = 'direct_bill_recorded') > n then 'allow_event' else 'ignore' end;
exception when check_violation then perform pg_temp.act(null); return case when sqlerrm like 'PR\_DUPLICATE\_INVOICE:%' then 'block' else sqlerrm end;
end $$;
create function pg_temp.request(p_state text, p_number text, p_purchase uuid default null, p_supplier uuid default pg_temp.i('d1'), p_name text default null, u text default 'a5') returns uuid language sql as $$
  insert into payment_requests (org_id, requester_id, status, number, sent_at, round, doc_kind, amount, tax_treatment, currency, description, supplier_id, new_supplier_name, invoice_number, procurement_id, bill_state)
  values (pg_temp.i('0a'), pg_temp.i(u), p_state, 'N-' || p_number, now(), 1, 'goods', 1, 'inclusive', 'IDR', 'x', p_supplier, p_name, p_number, p_purchase, case when p_state = 'approved' then 'to_push' end) returning id $$;
create function pg_temp.bill(p_number text, p_purchase uuid) returns uuid language plpgsql as $$ declare v uuid; begin
  set local session_replication_role = replica;
  insert into procurement_invoices (org_id, procurement_id, status, amount, currency, tax_treatment, tax_amount, reference_number) values (pg_temp.i('0a'), p_purchase, 'Received', 1, 'IDR', 'inclusive', 0, p_number) returning id into v;
  set local session_replication_role = origin; return v; end $$;

-- ── the table of the rule ──────────────────────────────────────────────────────────────────────────
create temp table rule (kind text, state text, route text, same boolean, want text, n serial);
insert into rule (kind, state, route, same, want)
select 'request', s, r, same, case when s in ('waiting', 'returned', 'approved') then 'block' when r = 'request' then 'ignore' else 'allow_event' end
  from unnest(array['draft', 'waiting', 'returned', 'approved', 'rejected', 'cancelled']) s cross join unnest(array['request', 'direct_bill']) r cross join unnest(array[true, false]) same
union all select 'bill', 'live', r, same, 'block' from unnest(array['request', 'direct_bill']) r cross join unnest(array[true, false]) same;
select is(payment_request_duplicate_blocks(kind, state, route, same), want, format('the predicate: a %s %s, route %s, same purchase %s', state, kind, route, same)) from rule order by n;
select case when kind = 'request' then pg_temp.request(state, 'T' || n, case when same then pg_temp.i('c1') else pg_temp.i('c2') end) else pg_temp.bill('T' || n, case when same then pg_temp.i('c1') else pg_temp.i('c2') end) end from rule;
select is(pg_temp.ask('t' || n, route, pg_temp.i('c1')), want, format('the function: a %s %s, route %s, same purchase %s', state, kind, route, same)) from rule order by n;

-- ── what is the same invoice ───────────────────────────────────────────────────────────────────────
select pg_temp.request('waiting', 'KW/Jan-7', p_supplier => pg_temp.i('d1'), u => 'a6');
select is(pg_temp.ask(' kw/JAN-7 ', 'request'), 'block', 'the letter case and the spaces do not count');
select is(pg_temp.ask('KW/Jan-7', 'request', null, pg_temp.i('d2')), 'ignore', 'another supplier may use the number');
select is(pg_temp.ask('KW/Jan-7', 'request', null, null, ' supplier alpha '), 'block', 'a supplier without a record is known by its name');
select is(pg_temp.ask('KW/Jan-7', 'request', null, null, 'Supplier New'), 'ignore', 'another name is another supplier');
select pg_temp.request('waiting', 'NEW-1', null, null, 'Supplier Alpha');
select is(pg_temp.ask('new-1', 'request'), 'block', 'a request from before the supplier had a record is found by its name');
select is(pg_temp.ask(null, 'request') || pg_temp.ask('  ', 'request'), 'ignoreignore', 'without a number nothing is compared');
insert into payment_requests (org_id, status, origin, supplier_id, invoice_number) values (pg_temp.i('0a'), 'imported', 'imported', pg_temp.i('d1'), 'IMP-1');
select is(pg_temp.ask('IMP-1', 'request'), 'ignore', 'an imported request is history and does not count');
create temp table b as select pg_temp.bill('VOID-1', pg_temp.i('c1')) as id, pg_temp.bill('ERP-1', pg_temp.i('c1')) as erp;
select is(pg_temp.ask('VOID-1', 'request'), 'block', 'a bill counts');
set local session_replication_role = replica;
update procurement_invoices set voided_at = now(), erp_cancelled_at = now(), void_reason = 'Twice' where id = (select id from b); update procurement_invoices set erp_docstatus = 2 where id = (select erp from b);
set local session_replication_role = origin;
select is(pg_temp.ask('VOID-1', 'request'), 'ignore', 'a voided bill does not count');
select is(pg_temp.ask('ERP-1', 'request'), 'ignore', 'a bill cancelled in the ERP does not count');
-- A bill counts while its purchase is open.
select pg_temp.bill('CLOSED-1', pg_temp.i('c9')), pg_temp.bill('CLOSED-2', pg_temp.i('c8'));
select is(pg_temp.ask('CLOSED-1', 'request') || ' ' || pg_temp.ask('CLOSED-1', 'direct_bill'), 'ignore ignore', 'a bill on a rejected purchase does not count');
select is(pg_temp.ask('CLOSED-2', 'request'), 'block', 'a bill on an ordered purchase counts');
set local session_replication_role = replica; update procurements set status = 'Cancelled' where id = pg_temp.i('c8'); set local session_replication_role = origin;
select is(pg_temp.ask('CLOSED-2', 'request'), 'ignore', 'and no longer when that purchase is cancelled');
-- One rule says what one supplier invoice is. The check and the unique index both ask it.
select is((select string_agg(x.k, ', ' order by x.k) from (select 'check' as k, prosrc as src from pg_proc where proname = 'payment_request_assert_no_duplicate_invoice'
  union all select 'index', pg_get_indexdef('public.payment_requests_open_invoice_uq'::regclass)) x where x.src like '%payment_request_invoice_key(%'), 'check, index', 'the check and the unique index ask one function');
select is(payment_request_invoice_key(pg_temp.i('d1'), 'Any name', ' KW/Jan-7 '), payment_request_invoice_key(pg_temp.i('d1'), null, 'kw/jan-7'), 'a supplier with a record is known by it, in any letter case of the number');
select is(payment_request_invoice_key(null, ' Supplier New ', 'A'), payment_request_invoice_key(null, 'supplier new', 'a'), 'a supplier without a record is known by its name there too');
select is((select string_agg(pg_temp.detail(k, format('select payment_request_assert_no_duplicate_invoice(%L, %L, null, ''KW/Jan-7'', null, ''request'')', pg_temp.i('0a'), pg_temp.i('d1')))::text, ' ' order by k) from unnest(array['a4', 'a5', 'a6']) k),
  '{"number": "N-KW/Jan-7"} {"number": "N-KW/Jan-7"}', 'the refusal names the request only to a reader');

-- A purchase without a supplier: its own bills count for a request on it, and the bills of another such purchase do not.
set local session_replication_role = replica;
update procurements set vendor_id = null where id in (pg_temp.i('c3'), pg_temp.i('c5'));
set local session_replication_role = origin;
select pg_temp.bill('NS-1', pg_temp.i('c3')) is not null as billed;
select is(pg_temp.ask('ns-1', 'request', pg_temp.i('c3')) || ' ' || pg_temp.ask('ns-1', 'request', pg_temp.i('c5')), 'block ignore', 'a bill of the same purchase without a supplier counts');

-- ── a bill that is recorded without a request ──────────────────────────────────────────────────────
create function pg_temp.direct(u text, p_number text, c text default 'c1', p_key text default null, p_batch uuid default null) returns text language sql as $$
  select pg_temp.as(u, format('select (create_procurement_invoice(%L, ''Received'', ''2027-01-02'', %L, 1, p_import_key => %L, p_import_batch_id => %L, p_tax_treatment => ''inclusive'', p_tax_amount => 0)).reference_number', pg_temp.i(c), p_number, p_key, p_batch)) $$;
select is(pg_temp.direct('a4', 'kw/jan-7'), '23514 PR_DUPLICATE_INVOICE:', 'a direct bill for an invoice that a request holds is refused');
select is(pg_temp.direct('a4', 'FREE-1'), 'FREE-1', 'a direct bill for another invoice is accepted');
select is(pg_temp.direct('a4', 'free-1'), '23514 PR_DUPLICATE_INVOICE:', 'a second direct bill for it is refused');
select is(pg_temp.direct('a4', null), null, 'a direct bill without a number is accepted');
select is(pg_temp.direct('a1', 'KW/Jan-7', 'c1', 'import:1') || ' ' || pg_temp.direct('a1', 'KW/Jan-7', 'c1', 'import:1', gen_random_uuid()), '23514 PR_DUPLICATE_INVOICE: 23514 PR_DUPLICATE_INVOICE:', 'an import key that a person gives frees nothing');
create temp table run as select pg_temp.as('a1', 'select start_procurement_import_run()')::uuid as id, gen_random_uuid() as other;
insert into procurement_import_runs (id, org_id, identity_version) select other, pg_temp.i('0b'), 2 from run;
select is(pg_temp.direct('a1', 'KW/Jan-7', 'c1', 'import:1', other), '23514 PR_DUPLICATE_INVOICE:', 'nor does an import run of another organisation') from run;
select is(pg_temp.direct('a1', 'KW/Jan-7', 'c1', null, id), '23514 PR_DUPLICATE_INVOICE:', 'nor does a run without a key') from run;
select is(pg_temp.direct('a1', 'KW/Jan-7', 'c1', 'import:1', id), 'KW/Jan-7', 'the history import keeps its own rule') from run;
select is(pg_temp.direct(p.k, 'WHO-' || p.k), '42501 ' || case when p.job = 'field_user' then 'LIGHT_ACCOUNT:' when p.status = 'active' then 'not' else 'your' end, 'the rights on a bill are unchanged, refused: ' || p.name)
  from who p where p.k in ('a5', 'a6', 'a7', 'a8', 'ae', 'b1', 'b4') order by p.k;
select is(pg_temp.as(u, format('select payment_request_assert_no_duplicate_invoice(%L, null, ''x'', ''y'', null, ''request'')::text', pg_temp.i('0a'))), '42501 permission', 'no client calls the check: ' || u) from unnest(array['a1', 'a4', 'a5']) u;
update organizations set payment_requests_enabled = false where id = pg_temp.i('0a');
select is(pg_temp.direct('a4', 'KW/Jan-7'), 'KW/Jan-7', 'a direct bill is accepted while the switch is off');

select * from finish();
rollback;
