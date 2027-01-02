-- 3258_accounting_reference_functions.test.sql. Migration under test: 3258_accounting_reference_functions.sql.
-- Finance and an Admin set the number of the accounting system, one by one or from a file. MUTATION NOTES (break the tagged line in 3258; restore):
--   mut:ar_equal ............ 'an equal reference writes no event'
--   mut:ar_event ............ 'each change writes an event with the old and the new reference'
--   mut:ar_rows_limit ....... 'a file goes in calls of at most 500 rows'
--   mut:ar_rows_org ......... 'a number of another organisation is unknown'
--   mut:ar_one_payment ...... 'a request with two payments has no single payment'
--   mut:ar_pay_number ....... 'each part payment of a request takes its reference by the payment number'
--   mut:ar_pay_live / pay_request ... 'a payment that is not paid, a cancelled one, one without a request and one of another organisation have no known number'
--   mut:ar_pay_single ....... 'a payment number that stands on two payments names no single one'
--   mut:ar_kind / number / target / repeated / blank / long ... 'every row is answered with its case and its code'
--   mut:ar_case ............. 'a second save of the same rows answers unchanged for each'
--   mut:ar_set_role / preview_role / save_role ... 'only Finance and an Admin ...'
--   mut:ar_set_request / set_bill / set_payment .. 'a record of another organisation is not found'
--   mut:ar_target_bill ...... 'a closed bill is no longer the bill of its request'
--   mut:ar_target_payment ... 'a payment that was taken back is no payment of the request'
--   mut:ar_history .......... 'the history keeps each change of the request, its bills and their payments'
--   mut:ar_purchase_org ..... 'a purchase of another organisation gives no reference'
--   mut:ar_purchase_reader .. 'a reader of the request sees the references of its bill and its payments on the purchase'
--   mut:ar_purchase_role .... 'Finance and an Admin see every reference of a purchase'
begin;
create extension if not exists pgtap;
select no_plan();

create function pg_temp.i(s text) returns uuid language sql immutable as $$ select ('32580000-0000-0000-0000-00000000' || s)::uuid $$;
-- The SQLSTATE of a statement, with the code of a payment request refusal, or ok. A statement that succeeds stays.
create function pg_temp.st(q text) returns text language plpgsql as $$
begin execute q; return 'ok'; exception when others then return sqlstate || case when sqlerrm ~ '^PR_' then ' ' || split_part(sqlerrm, ':', 1) else '' end; end $$;
create function pg_temp.act(u text) returns void language sql as $$
  select set_config('request.jwt.claims', case when u is null then '' else json_build_object('sub', pg_temp.i(u), 'role', 'authenticated')::text end, true) $$;

-- ── people, organisations, purchases, bills and claims ─────────────────────────────────────────────
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  (pg_temp.i('000a'), 'PL Org', 'IDR', 'Asia/Jakarta', true), (pg_temp.i('000b'), 'PL Other', 'IDR', 'UTC', true);
update organizations set payment_requests_enabled = true where id in (pg_temp.i('000a'), pg_temp.i('000b'));
insert into auth.users (id, email) select pg_temp.i('00' || k), 'pl3258-' || k || '@example.com' from unnest(array['a1','a2','a3','a4','a5','a6','a7','a8','a9','b1']) k;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role)
select pg_temp.i('00' || k), pg_temp.i(o), n, 'pl3258-' || k || '@example.com', r::user_role, s::profile_status, b from (values
  ('a1', '000a', 'Admin',           'Admin',           'active',   null), ('a2', '000a', 'Executive',   'Executive', 'active',   null),
  ('a3', '000a', 'Project Manager', 'Project Manager', 'active',   null), ('a4', '000a', 'Finance',     'Finance',   'active',   null),
  ('a5', '000a', 'Requester',       'Engineer',        'active',   null), ('a6', '000a', 'Finance two', 'Finance',   'active',   null),
  ('a7', '000a', 'Executive two',   'Executive',       'active',   null), ('a8', '000a', 'Field',       'Engineer',  'active',   'field_user'),
  ('a9', '000a', 'Finance left',    'Finance',         'disabled', null), ('b1', '000b', 'Other',       'Finance',   'active',   null)) x(k, o, n, r, s, b);
insert into projects (id, org_id, name, code, status) select pg_temp.i('0a0' || n), pg_temp.i('000a'), 'Site ' || n, 'P-' || n, 'Ongoing Project' from generate_series(1, 3) n;
insert into companies (id, org_id, name, type) values (pg_temp.i('0f01'), pg_temp.i('000a'), 'Supplier Alpha', 'Vendor');
insert into org_payment_channels (id, org_id, name, sort_order) values (pg_temp.i('0b01'), pg_temp.i('000a'), 'Bank one', 1), (pg_temp.i('0b02'), pg_temp.i('000a'), 'Bank two', 2);
set local session_replication_role = replica;
insert into procurements (id, org_id, code, title, requested_by_id, project_id, vendor_id, payment_channel_id, status, total_value, approved_total_value, approved_by_id, pr_number, currency)
select pg_temp.i(k), pg_temp.i(o), 'PL-' || k, t, pg_temp.i('00a5'), case when j is not null then pg_temp.i(j) end, case when o = '000a' then pg_temp.i('0f01') end,
       case when ch is not null then pg_temp.i(ch) end, s::procurement_status, v, v, pg_temp.i('00a3'), 'PR-' || k, c from (values
  ('0c01', '000a', 'Two bills',      '0a01', '0b01', 'Vendor Invoiced', 300, 'IDR'), ('0c02', '000a', 'In dollars',    '0a02', '0b02', 'Vendor Invoiced', 60,  'USD'),
  ('0c03', '000a', 'From a request', '0a03', null,   'Vendor Invoiced', 80,  'IDR'), ('0c04', '000a', 'Closed bills',  '0a01', null,   'Paid',            300, 'IDR'),
  ('0c05', '000a', 'Paid in part',   '0a01', '0b01', 'Paid',            200, 'IDR'), ('0c06', '000a', 'No project',    null,   '0b02', 'Vendor Invoiced', 70,  'IDR'),
  ('0c0b', '000b', 'Other',          null,   null,   'Vendor Invoiced', 100, 'IDR')) x(k, o, t, j, ch, s, v, c);
insert into payment_requests (id, org_id, number, status, origin, requester_id, procurement_id, project_id, supplier_id, doc_kind, amount, tax_treatment, tax_amount, currency, description,
                              handling, round, bill_id, sent_at, purchase_made_by_request)
values (pg_temp.i('0901'), pg_temp.i('000a'), 'REQ-1', 'approved', 'native', pg_temp.i('00a7'), pg_temp.i('0c03'), pg_temp.i('0a03'), pg_temp.i('0f01'), 'goods', 80, 'inclusive', 0, 'IDR', 'A pump',
        'normal', 1, pg_temp.i('0e04'), now(), false);
insert into procurement_invoices (id, org_id, procurement_id, reference_number, status, invoice_date, amount, currency, tax_treatment, tax_amount, withheld_amount, deduction_amount, voided_at, erp_cancelled_at, void_reason, voided_by, payment_request_id)
select pg_temp.i(k), pg_temp.i(o), pg_temp.i(p), 'INV-' || k, 'Received', d::date, a, c, tt, t, w, dd, case when vo then now() end, case when vo then now() end, case when vo then 'Wrong bill' end, case when vo then pg_temp.i('00a4') end, case when rq then pg_temp.i('0901') end from (values
  ('0e01', '000a', '0c01', '2026-01-01', 100, 'IDR', 'inclusive', 0,   0, 0,  false, false), ('0e02', '000a', '0c01', '2026-01-02', 200, 'IDR', 'inclusive', 0, 0, 0, false, false),
  ('0e03', '000a', '0c02', '2026-01-03', 50,  'USD', 'exclusive', 5.5, 1, 0,  false, false), ('0e04', '000a', '0c03', '2026-01-04', 80,  'IDR', 'inclusive', 0, 0, 0, false, true),
  ('0e05', '000a', '0c04', '2026-01-05', 90,  'IDR', 'inclusive', 0,   0, 0,  true,  false), ('0e06', '000a', '0c04', '2026-01-06', 10,  'IDR', 'inclusive', 0, 0, 0, false, false),
  ('0e07', '000a', '0c05', '2026-01-07', 100, 'IDR', 'inclusive', 0,   0, 0,  false, false), ('0e08', '000a', '0c05', '2026-01-08', 100, 'IDR', 'inclusive', 0, 0, 0, false, false),
  ('0e09', '000a', '0c06', '2026-01-09', 70,  'IDR', 'inclusive', 0,   0, 20, false, false), ('0e0b', '000b', '0c0b', '2026-01-01', 100, 'IDR', 'inclusive', 0, 0, 0, false, false)
  ) x(k, o, p, d, a, c, tt, t, w, dd, vo, rq);
insert into payments (id, org_id, procurement_id, invoice_id, status, date, amount, currency) values
  (pg_temp.i('0d06'), pg_temp.i('000a'), pg_temp.i('0c04'), pg_temp.i('0e06'), 'Paid', '2026-01-10', 10, 'IDR'),
  (pg_temp.i('0d07'), pg_temp.i('000a'), pg_temp.i('0c05'), null, 'Paid', '2026-01-10', 120, 'IDR');
insert into expense_claims (id, org_id, claimant_id, title, claim_number, currency, amount, status, project_id, approved_by_id, submitted_at) values
  (pg_temp.i('0801'), pg_temp.i('000a'), pg_temp.i('00a5'), 'Taxi',       'EXP-1', 'IDR', 40, 'Approved',  pg_temp.i('0a01'), pg_temp.i('00a3'), '2026-01-02'),
  (pg_temp.i('0802'), pg_temp.i('000a'), pg_temp.i('00a5'), 'Lunch',      'EXP-2', 'IDR', 15, 'Submitted', null,              null,              '2026-01-02');
set local session_replication_role = origin;

-- A statement of a person, as the client role. The answer of a function is kept as text.
create function pg_temp.run(u text, q text) returns text language plpgsql as $$
declare r text; begin
  perform pg_temp.act(u); set local role authenticated;
  begin execute q into r; exception when others then r := sqlstate || case when sqlerrm ~ '^PR_' then ' ' || split_part(sqlerrm, ':', 1) else '' end; end;
  reset role; return r; end $$;
create function pg_temp.why(u text, q text) returns text language plpgsql as $$
declare d text; begin perform pg_temp.act(u); set local role authenticated; execute q; reset role; return 'ok';
exception when others then get stacked diagnostics d = pg_exception_detail; reset role; return d; end $$;

set local session_replication_role = replica;
insert into payments (id, org_id, procurement_id, invoice_id, status, date, amount, currency) values (pg_temp.i('0d04'), pg_temp.i('000a'), pg_temp.i('0c03'), pg_temp.i('0e04'), 'Paid', '2026-01-12', 30, 'IDR'),
  (pg_temp.i('0d0b'), pg_temp.i('000b'), pg_temp.i('0c0b'), null, 'Paid', '2026-01-12', 30, 'IDR');
insert into payment_requests (id, org_id, number, status, origin, requester_id, doc_kind, amount, tax_treatment, currency, description, round, sent_at) values
  (pg_temp.i('0902'), pg_temp.i('000a'), 'REQ-2', 'waiting', 'native', pg_temp.i('00a5'), 'goods', 10, 'inclusive', 'IDR', 'A hose', 1, now()),
  (pg_temp.i('090b'), pg_temp.i('000b'), 'REQ-B', 'waiting', 'native', pg_temp.i('00b1'), 'goods', 10, 'inclusive', 'IDR', 'A hose', 1, now());
set local session_replication_role = origin;
create function pg_temp.events() returns text language sql as $$ select coalesce(string_agg(entity_type || ' ' || coalesce(old_reference, '-') || ' > ' || coalesce(new_reference, '-') || ' ' || right(actor_id::text, 2), ', ' order by at), 'none')
  from accounting_reference_events where org_id = pg_temp.i('000a') $$;

-- ── one by one ─────────────────────────────────────────────────────────────────────────────────────
create function pg_temp.set_ref(u text, k text, id text, r text) returns text language sql volatile as $$ select pg_temp.run(u, format('select accounting_reference_set(%L, %L, %L)', k, pg_temp.i(id), r)) $$;
select is(pg_temp.set_ref('00a4', 'bill', '0e01', ' GL-1 '), '', 'Finance sets the reference of a bill');
select is(pg_temp.set_ref('00a1', 'bill', '0e01', 'GL-2'), '', 'an Admin changes it');
select is(pg_temp.set_ref('00a4', 'bill', '0e01', 'GL-2'), '', 'the same reference is accepted');
select is(pg_temp.events(), 'bill - > GL-1 a4, bill GL-1 > GL-2 a1', 'each change writes an event with the old and the new reference, and an equal reference writes no event');
select is(pg_temp.set_ref('00a4', 'bill', '0e01', '  '), '', 'a blank reference removes it');
select is((select count(*)::int from accounting_references where org_id = pg_temp.i('000a')), 0, 'the reference is gone');
select is(pg_temp.events(), 'bill - > GL-1 a4, bill GL-1 > GL-2 a1, bill GL-2 > - a4', 'the removal is in the history');
select is(pg_temp.set_ref('00a4', k, id, 'X'), '', 'a reference for a ' || k) from (values ('request', '0901'), ('payment', '0d06')) x(k, id);
select is(pg_temp.set_ref('00a4', k, id, 'X'), 'P0002', 'a record of another organisation is not found: ' || k) from (values ('request', '090b'), ('bill', '0e0b'), ('payment', '0d0b'), ('request', '0fff')) x(k, id);
select is(pg_temp.set_ref('00a4', 'order', '0e01', 'X'), '22023', 'another kind of record takes no reference');
select is(pg_temp.set_ref('00a4', 'bill', '0e01', repeat('x', 61)), '22023', 'a reference has at most 60 characters');

-- ── from a file ────────────────────────────────────────────────────────────────────────────────────
create function pg_temp.file(u text, f text, rows jsonb) returns text language sql volatile as $$ select pg_temp.run(u, format('select %I(%L)', 'accounting_reference_import_' || f, rows)) $$;
create function pg_temp.short(j text) returns text language sql as $$ select string_agg((a ->> 'n') || ' ' || (a ->> 'case') || coalesce(' ' || (a ->> 'reason'), ''), ', ' order by n) from jsonb_array_elements(j::jsonb) with ordinality x(a, n) $$;
create temp table f (rows jsonb);
insert into f values ('[{"n": 1, "request_number": " REQ-2 ", "accounting_reference": "GL-20"}, {"n": 2, "request_number": "REQ-1", "accounting_reference": "GL-10", "entity": "request"},
  {"n": 3, "request_number": "REQ-1", "accounting_reference": "GL-11", "entity": "Bill"}, {"n": 4, "request_number": "REQ-1", "accounting_reference": "GL-12", "entity": "payment"},
  {"n": 5, "request_number": "REQ-9", "accounting_reference": "GL-13"}, {"n": 6, "request_number": "REQ-B", "accounting_reference": "GL-13"}, {"n": 7, "request_number": "REQ-2", "accounting_reference": "GL-99"},
  {"n": 8, "request_number": "REQ-2", "accounting_reference": "GL-14", "entity": "order"}, {"n": 9, "request_number": "REQ-2", "accounting_reference": "GL-14", "entity": "bill"},
  {"n": 10, "request_number": "REQ-9", "accounting_reference": "GL-14", "entity": "order"}]');
select is(pg_temp.short(pg_temp.file('00a4', 'preview', rows)), '1 new, 2 changed, 3 new, 4 new, 5 refused number_unknown, 6 refused number_unknown, 7 refused repeated_in_file, 8 refused entity_unknown, 9 refused entity_unknown, 10 refused entity_unknown',
  'every row is answered with its case and its reason, and a number of another organisation is unknown') from f;
select is((select string_agg(entity_type || ' ' || reference, ', ' order by entity_type) from accounting_references where org_id = pg_temp.i('000a')), 'payment X, request X', 'the preview writes nothing');
select is(pg_temp.short(pg_temp.file('00a4', 'preview', '[{"n": 8, "request_number": "REQ-2", "accounting_reference": " "}, {"n": 9, "request_number": "REQ-1", "accounting_reference": null}]')), '8 refused reference_blank, 9 refused reference_blank', 'a blank reference in a file is refused and removes nothing');
select is(pg_temp.short(pg_temp.file('00a4', 'preview', jsonb_build_array(jsonb_build_object('n', 4, 'request_number', 'REQ-2', 'accounting_reference', repeat('x', 61))))), '4 refused reference_too_long', 'a long reference is refused');
create temp table before as select pg_temp.short(pg_temp.file('00a4', 'preview', rows)) as answer from f;
select is(pg_temp.short(pg_temp.file('00a4', 'save', rows)), (select answer from before), 'the save answers as the preview did') from f;
select is((select string_agg(entity_type || ' ' || right(entity_id::text, 4) || ' ' || reference, ', ' order by reference) from accounting_references where org_id = pg_temp.i('000a')),
  'request 0901 GL-10, bill 0e04 GL-11, payment 0d04 GL-12, request 0902 GL-20, payment 0d06 X', 'each good row is saved on its own record');
create temp table n as select count(*) as c from accounting_reference_events;
select is(pg_temp.short(pg_temp.file('00a4', 'save', rows)), '1 unchanged, 2 unchanged, 3 unchanged, 4 unchanged, 5 refused number_unknown, 6 refused number_unknown, 7 refused repeated_in_file, 8 refused entity_unknown, 9 refused entity_unknown, 10 refused entity_unknown',
  'a second save of the same rows answers unchanged for each') from f;
select is((select count(*) from accounting_reference_events), (select c from n), 'and adds nothing');
set local session_replication_role = replica;
insert into payments (id, org_id, procurement_id, invoice_id, pay_number, status, date, amount, currency, erp_cancelled_at) values
  (pg_temp.i('0d11'), pg_temp.i('000a'), pg_temp.i('0c03'), pg_temp.i('0e04'), 'PAY-11', 'Paid', '2026-01-13', 20, 'IDR', null), (pg_temp.i('0d12'), pg_temp.i('000a'), pg_temp.i('0c03'), null, 'PAY-12', 'Paid', '2026-01-14', 20, 'IDR', null),
  (pg_temp.i('0d13'), pg_temp.i('000a'), pg_temp.i('0c03'), pg_temp.i('0e04'), 'PAY-13', 'Scheduled', '2026-01-15', 5, 'IDR', null), (pg_temp.i('0d14'), pg_temp.i('000a'), pg_temp.i('0c03'), pg_temp.i('0e04'), 'PAY-14', 'Paid', '2026-01-15', 5, 'IDR', now()),
  (pg_temp.i('0d15'), pg_temp.i('000a'), pg_temp.i('0c04'), pg_temp.i('0e06'), 'PAY-15', 'Paid', '2026-01-15', 5, 'IDR', null), (pg_temp.i('0d16'), pg_temp.i('000b'), pg_temp.i('0c0b'), null, 'PAY-16', 'Paid', '2026-01-15', 5, 'IDR', null),
  (pg_temp.i('0d17'), pg_temp.i('000a'), pg_temp.i('0c03'), pg_temp.i('0e04'), 'PAY-17', 'Paid', '2026-01-15', 5, 'IDR', null), (pg_temp.i('0d18'), pg_temp.i('000a'), pg_temp.i('0c03'), pg_temp.i('0e04'), 'PAY-17', 'Paid', '2026-01-15', 5, 'IDR', null);
set local session_replication_role = origin;
select is(pg_temp.short(pg_temp.file('00a4', 'preview', '[{"n": 1, "request_number": "REQ-1", "accounting_reference": "GL-12", "entity": "payment"}]')), '1 refused entity_unknown', 'a request with two payments has no single payment');
create function pg_temp.pay(n int, number text, ref text, kind text default 'payment') returns jsonb language sql as $$ select jsonb_build_object('n', n, 'request_number', number, 'accounting_reference', ref, 'entity', kind) $$;
select is(pg_temp.short(pg_temp.file('00a4', 'save', jsonb_build_array(pg_temp.pay(1, 'PAY-11', 'GL-31'), pg_temp.pay(2, ' PAY-12 ', 'GL-32')))), '1 new, 2 new', 'each part payment of a request takes its reference by the payment number');
select is((select string_agg(right(entity_id::text, 4) || ' ' || reference, ', ' order by reference) from accounting_references where entity_type = 'payment' and reference like 'GL-3%'), '0d11 GL-31, 0d12 GL-32', 'and the reference stands on that payment');
select is(pg_temp.short(pg_temp.file('00a4', 'preview', jsonb_build_array(pg_temp.pay(1, 'PAY-13', 'G'), pg_temp.pay(2, 'PAY-14', 'G'), pg_temp.pay(3, 'PAY-15', 'G'), pg_temp.pay(4, 'PAY-16', 'G'), pg_temp.pay(5, 'PAY-11', 'G', 'bill')))),
  '1 refused number_unknown, 2 refused number_unknown, 3 refused number_unknown, 4 refused number_unknown, 5 refused number_unknown', 'a payment that is not paid, a cancelled one, one without a request and one of another organisation have no known number');
select is(pg_temp.short(pg_temp.file('00a4', 'preview', jsonb_build_array(pg_temp.pay(1, 'PAY-17', 'G')))), '1 refused entity_unknown', 'a payment number that stands on two payments names no single one');
savepoint one_payment;
set local session_replication_role = replica;
delete from payments where procurement_id = pg_temp.i('0c03') and id <> pg_temp.i('0d11');
set local session_replication_role = origin;
select is(pg_temp.short(pg_temp.file('00a4', 'preview', jsonb_build_array(pg_temp.pay(1, 'REQ-1', 'G'), pg_temp.pay(2, 'PAY-11', 'H')))), '1 changed, 2 refused repeated_in_file', 'one payment named by its request and by its own number is there twice');
rollback to savepoint one_payment;
select is(pg_temp.file('00a4', c, j), '22023', 'a file goes in calls of 1 to 500 rows, each with its number: ' || left(coalesce(j::text, 'none'), 30)) from unnest(array['preview', 'save']) c
  cross join (values ('[]'::jsonb), ('{}'), (null), ('[{"request_number": "REQ-1"}]'), ((select jsonb_agg(jsonb_build_object('n', g, 'request_number', 'REQ-1')) from generate_series(1, 501) g))) x(j);

-- ── who ────────────────────────────────────────────────────────────────────────────────────────────
select is(pg_temp.set_ref(u, 'bill', '0e01', 'X'), '42501', 'only Finance and an Admin set a reference: not ' || u) from unnest(array['00a2', '00a3', '00a5', '00a8', '00a9']) u;
select is(pg_temp.set_ref('00b1', 'bill', '0e01', 'X'), 'P0002', 'Finance of another organisation does not find the bill');
select is(pg_temp.file(u, c, rows), '42501', format('only Finance and an Admin import references: %s not %s', c, u)) from f cross join unnest(array['00a2', '00a3', '00a5', '00a8', '00a9']) u cross join unnest(array['preview', 'save']) c;
select is(pg_temp.short(pg_temp.file('00a1', 'preview', rows)), pg_temp.short(pg_temp.file('00a4', 'preview', rows)), 'an Admin previews too') from f;
select is(pg_temp.short(pg_temp.file('00b1', 'save', '[{"n": 1, "request_number": "REQ-1", "accounting_reference": "Z"}]')), '1 refused number_unknown', 'Finance of another organisation changes nothing here');
update organizations set payment_requests_enabled = false where id = pg_temp.i('000a');
select is(pg_temp.set_ref('00a4', 'bill', '0e01', 'X') || ' ' || (select pg_temp.file('00a4', 'save', rows) from f), 'P0001 PR_OFF P0001 PR_OFF', 'no reference changes while payment requests are off');
select is(left(pg_temp.short((select pg_temp.file('00a4', 'preview', rows) from f)), 11), '1 unchanged', 'the preview still answers');
select is(pg_temp.run('00a4', q), '42501', 'a direct write is refused: ' || q) from unnest(array['delete from accounting_references returning 1', 'insert into accounting_reference_events default values returning 1']) q;
select is(has_function_privilege('authenticated', f, 'execute'), false, 'a client cannot call ' || f) from unnest(array['public.accounting_reference_store(uuid,text,uuid,text)', 'public.accounting_reference_rows(uuid,jsonb)']) f;

-- ── what the request and the purchase answer ───────────────────────────────────────────────────────
update organizations set payment_requests_enabled = true where id = pg_temp.i('000a');
delete from accounting_references; delete from accounting_reference_events;
delete from payments where procurement_id = pg_temp.i('0c03') and id <> pg_temp.i('0d04');
create function pg_temp.req(u text, k text default '0901') returns jsonb language plpgsql volatile as $$
declare a text := pg_temp.run(u, format('select payment_request_detail(%L) -> ''references''', pg_temp.i(k))); begin return case when a ~ '^[0-9A-Z]{5}$' then to_jsonb(a) else a::jsonb end; end $$;
-- The references of a purchase as the purchase page reads them, through the table and through the view without prices.
create function pg_temp.buy(u text, p text, src text default 'procurements') returns text language sql volatile as $$
  select pg_temp.run(u, format($q$select coalesce(string_agg((r ->> 'entity_type') || ' ' || right(r ->> 'entity_id', 4) || ' ' || (r ->> 'reference'), ', ' order by r ->> 'entity_type', r ->> 'entity_id'), 'none')
    from %I x left join lateral jsonb_array_elements(x.%I) r on true where x.id = %L$q$, src, replace(src, 'procurements', 'procurement_accounting_references'), pg_temp.i(p))) $$;
select is(pg_temp.req('00a4'), jsonb_build_object('request', null, 'bill', null, 'payments', jsonb_build_array(jsonb_build_object('payment_id', pg_temp.i('0d04'), 'reference', null)), 'events', '[]'::jsonb),
  'a request without a reference names its payment and nothing else');
select is(pg_temp.req('00a5', '0902'), '{"request": null, "bill": null, "payments": [], "events": []}', 'a request without a bill has no reference');
select pg_temp.set_ref('00a4', 'request', '0901', 'RQ-1'), pg_temp.set_ref('00a4', 'bill', '0e04', 'GL-4'), pg_temp.set_ref('00a1', 'payment', '0d04', 'PY-4'), pg_temp.set_ref('00a1', 'payment', '0d04', ''), pg_temp.set_ref('00a4', 'payment', '0d04', 'PY-5'),
  pg_temp.set_ref('00a4', 'bill', '0e01', 'GL-1'), pg_temp.set_ref('00a4', 'payment', '0d07', 'PY-7');
select is(pg_temp.req(u) - 'events', jsonb_build_object('request', 'RQ-1', 'bill', 'GL-4', 'payments', jsonb_build_array(jsonb_build_object('payment_id', pg_temp.i('0d04'), 'reference', 'PY-5'))),
  'each reader of the request sees the reference of the request, its bill and its payment: ' || u) from unnest(array['00a1', '00a4', '00a7']) u;
select is(pg_temp.req('00b1'), '"P0002"', 'a person of another organisation does not find the request');
select is((select string_agg(concat_ws(' ', e ->> 'entity_type', coalesce(e ->> 'old_reference', '-'), coalesce(e ->> 'new_reference', '-'), e ->> 'actor_name'), ', ' order by o) from jsonb_array_elements(pg_temp.req('00a7') -> 'events') with ordinality x(e, o)),
  'request - RQ-1 Finance, bill - GL-4 Finance, payment - PY-4 Admin, payment PY-4 - Admin, payment - PY-5 Finance', 'the history keeps each change of the request, its bills and their payments, oldest first');

select is(pg_temp.buy(u, '0c03', s), 'bill 0e04 GL-4, payment 0d04 PY-5', 'Finance, an Admin and a reader of the request see the references of the purchase: ' || u || ' ' || s)
  from unnest(array['00a1', '00a4', '00a7']) u, unnest(array['procurements', 'procurements_masked']) s;
select is(pg_temp.buy('00a5', '0c03'), 'none', 'a reader of the purchase who may not read its request sees no reference');
select is(pg_temp.buy('00a4', '0c01') || ', ' || pg_temp.buy('00a4', '0c05'), 'bill 0e01 GL-1, payment 0d07 PY-7', 'Finance sees the reference of a bill and a payment without a request');
select is(pg_temp.buy('00a5', '0c01'), 'none', 'a bill without a request shows its reference to nobody else');
select is(pg_temp.run('00b1', format('select procurement_accounting_references(jsonb_populate_record(null::procurements, %L))', jsonb_build_object('id', pg_temp.i('0c03')))), '[]', 'a purchase of another organisation gives no reference');
select is((pg_temp.run(u, format('select count(*) from procurements where id = %L', pg_temp.i('0c03')))), '0', 'a person who is refused by the function reads no purchase: ' || u) from unnest(array['00a8', '00a9']) u;
select is(pg_temp.run('00a8', format('select %s(jsonb_populate_record(null::%I, %L))', fn, src, jsonb_build_object('id', pg_temp.i('0c03')))), '42501', 'a field account is refused by the column itself: ' || fn)
  from (values ('procurement_accounting_references', 'procurements'), ('procurement_accounting_references_masked', 'procurements_masked')) x(fn, src);
set local session_replication_role = replica;
update payments set erp_cancelled_at = now() where id = pg_temp.i('0d04');
select is(pg_temp.req('00a4') -> 'payments', '[]', 'a payment that was taken back is no payment of the request');
update procurement_invoices set erp_cancelled_at = now() where id = pg_temp.i('0e04');
select is(pg_temp.req('00a4') -> 'bill', 'null', 'a closed bill is no longer the bill of its request');
select is(jsonb_array_length(pg_temp.req('00a4') -> 'events'), 5, 'the history of a closed bill stays');
set local session_replication_role = origin;

select * from finish();
rollback;
