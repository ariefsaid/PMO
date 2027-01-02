-- 3263_payment_request_import_functions.test.sql. Migration under test: 3263_payment_request_import_functions.sql.
-- An Admin loads earlier requests: each row has an answer, a second save adds nothing, and no figure of the organisation changes.
-- MUTATION NOTES (break the tagged line in 3263; the named assertion must go red; restore):
--   mut:im_lists ............ 'the approvers and the links of a row are lists'
--   mut:im_limit ............ 'a file goes in calls of 1 to 500 rows'
--   mut:im_repeat / other_call / blank / long / status / date / project / amount / zero / currency / number .. 'every row is answered with its reason'
--   mut:im_stored ........... 'a second save of the same rows answers unchanged for each'
--   mut:im_project_org / number_org / key_org .. 'the records of another organisation play no part'
--   mut:im_supplier ......... 'a supplier is set by its exact name'
--   mut:im_entered* ......... 'an open row that was entered by hand is left out'
--   mut:im_ahead ............ 'a number that the counter has not reached is a warning'
--   mut:im_requester* ....... 'the requester of an open row'
--   mut:im_preview_role / save_role .. 'only an Admin imports'
--   mut:im_hosts ............ 'an allowed host is a name'
--   mut:im_batch_org ........ 'a batch of another organisation is not found'
--   mut:im_left_out / keep_loaded .... 'the batch keeps the outcome of each source row'
begin;
create extension if not exists pgtap;
select no_plan();

create function pg_temp.i(s text) returns uuid language sql immutable as $$ select ('32630000-0000-0000-0000-00000000' || s)::uuid $$;
-- The SQLSTATE of a statement, with the code of a payment request refusal, or ok. A statement that succeeds stays.
create function pg_temp.st(q text) returns text language plpgsql as $$
begin execute q; return 'ok'; exception when others then return sqlstate || case when sqlerrm ~ '^PR_' then ' ' || split_part(sqlerrm, ':', 1) else '' end; end $$;
create function pg_temp.act(u text) returns void language sql as $$
  select set_config('request.jwt.claims', case when u is null then '' else json_build_object('sub', pg_temp.i(u), 'role', 'authenticated')::text end, true) $$;

-- ── people, organisations, purchases, bills and claims ─────────────────────────────────────────────
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  (pg_temp.i('000a'), 'PL Org', 'IDR', 'Asia/Jakarta', true), (pg_temp.i('000b'), 'PL Other', 'IDR', 'UTC', true);
update organizations set payment_requests_enabled = true where id in (pg_temp.i('000a'), pg_temp.i('000b'));
insert into auth.users (id, email) select pg_temp.i('00' || k), 'pl3263-' || k || '@example.com' from unnest(array['a1','a2','a3','a4','a5','a6','a7','a8','a9','b1']) k;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role)
select pg_temp.i('00' || k), pg_temp.i(o), n, 'pl3263-' || k || '@example.com', r::user_role, s::profile_status, b from (values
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
insert into payment_requests (id, org_id, number, status, origin, requester_id, supplier_id, new_supplier_name, invoice_number, doc_kind, amount, tax_treatment, currency, description, round, sent_at) values
  (pg_temp.i('0902'), pg_temp.i('000a'), 'REQ-2', 'waiting', 'native', pg_temp.i('00a5'), pg_temp.i('0f01'), null, 'HAND-1', 'goods', 10, 'inclusive', 'IDR', 'A hose', 1, now()),
  (pg_temp.i('0903'), pg_temp.i('000a'), null, 'draft', 'native', pg_temp.i('00a5'), null, 'New Supplier', 'HAND-2', 'goods', 10, 'inclusive', 'IDR', 'A hose', 0, null),
  (pg_temp.i('0904'), pg_temp.i('000a'), 'REQ-4', 'cancelled', 'native', pg_temp.i('00a5'), pg_temp.i('0f01'), null, 'HAND-3', 'goods', 10, 'inclusive', 'IDR', 'A hose', 1, now()),
  (pg_temp.i('090b'), pg_temp.i('000b'), 'OLD-0001', 'waiting', 'native', pg_temp.i('00b1'), null, 'X', null, 'goods', 10, 'inclusive', 'IDR', 'A hose', 1, now());
insert into payment_request_settings (org_id, number_prefix, next_number) values (pg_temp.i('000a'), 'REQ-', 50) on conflict (org_id) do update set number_prefix = 'REQ-', next_number = 50;
insert into companies (id, org_id, name, type) values (pg_temp.i('0f02'), pg_temp.i('000a'), 'Twin', 'Vendor'), (pg_temp.i('0f03'), pg_temp.i('000a'), 'twin', 'Vendor'), (pg_temp.i('0f04'), pg_temp.i('000b'), 'Supplier Beta', 'Vendor');
set local session_replication_role = origin;
-- A row of the file: the given cells over a complete row.
create function pg_temp.r(i int, c jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('n', i + 1, 'source_row_id', 'H-' || i, 'request_number', 'OLD-' || i, 'status', 'Paid', 'requested_on', '2026-03-02', 'requester_name', 'Person One', 'supplier_name', 'Supplier Alpha',
    'amount', '100', 'currency', 'IDR', 'description', 'Rental of lifting equipment') || c $$;
create function pg_temp.pre(u text, rows jsonb) returns text language sql volatile as $$ select pg_temp.run(u, format('select payment_request_import_preview(%L)', rows)) $$;
create function pg_temp.sav(u text, rows jsonb, b uuid default pg_temp.i('0101'), h text[] default '{}') returns text language sql volatile as $$ select pg_temp.run(u, format('select payment_request_import_save(%L, %L, %L)', rows, b, h)) $$;
create function pg_temp.short(j text) returns text language sql as $$
  select string_agg((a ->> 'n') || ' ' || (a ->> 'case') || coalesce(' ' || (a ->> 'reason'), '') || coalesce(' ' || (a ->> 'warning'), ''), ', ' order by n)
    from jsonb_array_elements(case when jsonb_typeof(j::jsonb) = 'object' then j::jsonb -> 'rows' else j::jsonb end) with ordinality x(a, n) $$;
insert into projects (id, org_id, name, code, status) values (pg_temp.i('0a0b'), pg_temp.i('000b'), 'Other site', 'P-9', 'Ongoing Project');

-- ── one answer for each row ────────────────────────────────────────────────────────────────────────
select is(pg_temp.short(pg_temp.pre('00a1', jsonb_build_array(pg_temp.r(7, c)))), '8 ' || w, 'every row is answered with its reason: ' || why) from (values
  ('{}'::jsonb, 'new', 'a complete row'), ('{"source_row_id": " "}', 'refused required_blank', 'no source row id'), ('{"request_number": null}', 'refused required_blank', 'no number'), ('{"status": ""}', 'refused required_blank', 'no status'),
  ('{"requested_on": ""}', 'refused required_blank', 'no day'), ('{"requester_name": ""}', 'refused required_blank', 'no requester'), ('{"supplier_name": ""}', 'refused required_blank', 'no supplier'), ('{"amount": ""}', 'refused required_blank', 'no amount'),
  ('{"currency": ""}', 'refused required_blank', 'no currency'), ('{"description": ""}', 'refused required_blank', 'no description'),
  ('{"status": "Lunas"}', 'new', 'Lunas'), ('{"status": "DITOLAK"}', 'new', 'Ditolak'), ('{"status": "Dibatalkan"}', 'new', 'Dibatalkan'), ('{"status": "menunggu"}', 'new', 'Menunggu'), ('{"status": "Cancelled"}', 'new', 'Cancelled'),
  ('{"status": "Rejected"}', 'new', 'Rejected'), ('{"status": "Maybe"}', 'refused status_unknown', 'another status'),
  ('{"requested_on": "2026-02-30"}', 'refused date_unreadable', 'a day that does not exist'), ('{"requested_on": "tomorrow"}', 'refused date_unreadable', 'a word for a day'), ('{"paid_on": "1/2"}', 'refused date_unreadable', 'a bad payment day'),
  ('{"decided_on": "x"}', 'refused date_unreadable', 'a bad decision day'), ('{"invoice_date": "x"}', 'refused date_unreadable', 'a bad invoice day'),
  ('{"project_code": "P-1"}', 'new', 'a known project'), ('{"project_code": "P-7"}', 'refused project_unknown', 'an unknown project'), ('{"project_code": "P-9"}', 'refused project_unknown', 'a project of another organisation'),
  ('{"amount": "0"}', 'refused amount_invalid', 'zero'), ('{"amount": "-5"}', 'refused amount_invalid', 'below zero'), ('{"amount": "1,5"}', 'refused amount_invalid', 'a comma'), ('{"amount": "1.005"}', 'refused amount_invalid', 'three decimals'),
  ('{"amount": "NaN"}', 'refused amount_invalid', 'no number'), ('{"amount": 12.5}', 'new', 'a number cell'), ('{"tax_amount": "x"}', 'refused amount_invalid', 'a bad tax amount'),
  ('{"currency": "RUPIAH"}', 'refused currency_invalid', 'a currency name'), ('{"currency": "usd"}', 'new', 'a currency in small letters'),
  (jsonb_build_object('description', repeat('x', 201)), 'refused text_too_long', 'a long description'), (jsonb_build_object('request_number', repeat('x', 61)), 'refused text_too_long', 'a long number'),
  (jsonb_build_object('document_links', jsonb_build_array('https://a.example/' || repeat('x', 2000))), 'refused text_too_long', 'a long address'),
  ('{"request_number": "REQ-2"}', 'refused number_taken', 'a number in use'), ('{"request_number": "OLD-0001"}', 'new', 'a number that another organisation uses'),
  ('{"request_number": "REQ-49"}', 'new', 'a number below the counter'), ('{"request_number": "REQ-0050"}', 'new number_ahead_of_counter', 'a number that the counter has not reached is a warning'),
  ('{"status": "Open", "invoice_number": " hand-1 "}', 'left_out already_entered', 'an open row that was entered by hand as a request'),
  ('{"status": "Open", "invoice_number": "HAND-2", "supplier_name": "new supplier"}', 'left_out already_entered', 'an open row that was entered by hand as a draft'),
  ('{"status": "Open", "invoice_number": "HAND-2"}', 'new', 'the same number of another supplier'), ('{"status": "Open", "invoice_number": "HAND-3"}', 'new', 'a cancelled request does not stand in the way'),
  ('{"status": "Open", "invoice_number": "INV-0e01"}', 'left_out already_entered', 'an open row that was entered by hand as a bill'), ('{"status": "Open", "invoice_number": "INV-0e05"}', 'new', 'a voided bill does not stand in the way'),
  ('{"status": "Paid", "invoice_number": "HAND-1"}', 'new', 'a closed row is history and is loaded')) x(c, w, why);
select is(pg_temp.short(pg_temp.pre('00a1', jsonb_build_array(pg_temp.r(0), pg_temp.r(1, '{"source_row_id": "H-0"}'), pg_temp.r(2, '{"request_number": "OLD-0"}')))), '1 new, 2 refused duplicate_in_file, 3 refused number_taken', 'a repeated key and a repeated number in one file');
select is((select count(*)::int from payment_requests where origin = 'imported') + (select count(*)::int from payment_request_import_batches), 0, 'the preview writes nothing');
select is(pg_temp.run('00a1', format('select %s(%L)', f, j)), '22023', f || ' takes 1 to 500 rows, each with its number') from unnest(array['payment_request_import_preview', 'payment_request_import_save']) f
  cross join (values ('[]'::jsonb), ('{}'), (null), ('[{"source_row_id": "x"}]'), ((select jsonb_agg(pg_temp.r(g)) from generate_series(0, 500) g))) x(j);
select is(pg_temp.pre('00a1', jsonb_build_array(pg_temp.r(0, jsonb_build_object(k, 'one text')))), '22023', 'the approvers and the links of a row are lists: ' || k) from unnest(array['approver_names', 'document_links']) k;

savepoint cancelled_in_the_other_system;
set local session_replication_role = replica;
update procurement_invoices set erp_docstatus = 2 where id = pg_temp.i('0e01');
set local session_replication_role = origin;
select is(pg_temp.short(pg_temp.pre('00a1', jsonb_build_array(pg_temp.r(0, '{"status": "Open", "invoice_number": "INV-0e01"}')))), '1 new', 'a bill that the other system cancelled does not stand in the way');
rollback to savepoint cancelled_in_the_other_system;

-- ── the save ───────────────────────────────────────────────────────────────────────────────────────
create temp table figures as select (select count(*) from procurement_invoices) as bills, (select count(*) from payments) as payments, (select count(*) from procurements) as purchases, (select count(*) from companies) as companies,
  (select count(*) from profiles) as people, (select sum(total_value) from procurements) as cost, (select next_number from payment_request_settings where org_id = pg_temp.i('000a')) as next_number, (select count(*) from notifications) as notices;
create temp table f as select jsonb_build_array(
  pg_temp.r(0, '{"project_code": "P-1", "supplier_name": "supplier alpha", "invoice_number": "OLD-INV", "invoice_date": "2026-03-01", "tax_amount": "9.5", "approver_names": ["Person Two ", " Person Three"], "decided_on": "2026-03-03", "paid_on": "2026-03-04",
                 "document_links": ["https://files.example.test/a.pdf", " https://files.example.test/b.pdf", "https://files.example.test/a.pdf"]}'),
  pg_temp.r(1, '{"status": "Open", "requester_name": "REQUESTER", "supplier_name": "Supplier Beta"}'), pg_temp.r(2, '{"status": "Open", "requester_name": "Nobody Here", "currency": "usd"}'),
  pg_temp.r(3, '{"status": "Open", "invoice_number": "HAND-1", "amount": "10"}'), pg_temp.r(4, '{"amount": "zero"}'), pg_temp.r(5, '{"supplier_name": "Twin", "status": "Ditolak"}'), pg_temp.r(6, '{"source_row_id": "H-0"}')) as rows;
create temp table seen as select pg_temp.short(pg_temp.pre('00a1', rows)) as answer from f;
select is(pg_temp.short(pg_temp.sav('00a1', rows, h => array['Files.Example.Test', ' files.example.test'])), '1 new, 2 new, 3 new, 4 left_out already_entered, 5 refused amount_invalid, 6 new, 7 refused duplicate_in_file', 'each good row is saved on its own') from f;
select is((select answer from seen), '1 new, 2 new, 3 new, 4 left_out already_entered, 5 refused amount_invalid, 6 new, 7 refused duplicate_in_file', 'the preview gave the same answers');
select is((select string_agg(concat_ws(' ', number, status, imported_status, coalesce(right(requester_id::text, 4), 'no requester'), coalesce(right(supplier_id::text, 4), 'no supplier'), new_supplier_name, amount, currency), ', ' order by number) from payment_requests where origin = 'imported'),
  'OLD-0 imported paid no requester 0f01 100.00 IDR, OLD-1 draft open 00a5 no supplier Supplier Beta 100.00 IDR, OLD-2 draft open 00a1 0f01 100.00 USD, OLD-5 imported rejected no requester no supplier 100.00 IDR',
  'a closed row is a record, an open row is a draft. The requester is the one member with that name or the Admin, and a supplier is set by its exact name');
select is((select jsonb_build_object('project', right(project_id::text, 4), 'people', imported_people, 'who', imported_requester_name, 'supplier', imported_supplier_name, 'tax', tax_amount, 'invoice', invoice_number, 'day', invoice_date,
    'sent', (sent_at at time zone 'Asia/Jakarta')::text, 'created', created_at = sent_at, 'key', import_key, 'batch', right(import_batch_id::text, 4), 'bill', bill_id, 'purchase', procurement_id) from payment_requests where number = 'OLD-0'),
  '{"project": "0a01", "people": {"approver_names": ["Person Two", "Person Three"], "decided_on": "2026-03-03", "paid_on": "2026-03-04"}, "who": "Person One", "supplier": "supplier alpha", "tax": 9.50, "invoice": "OLD-INV", "day": "2026-03-01",
    "sent": "2026-03-02 00:00:00", "created": true, "key": "H-0", "batch": "0101", "bill": null, "purchase": null}'::jsonb, 'the record keeps the dates, the people and the amounts of its source');
select is((select count(*)::int from payment_requests where number = 'OLD-1' and sent_at is null and round = 0), 1, 'an open row is not sent yet');
select is((select string_agg(url || ' ' || state, ', ' order by url) from payment_request_import_links), 'https://files.example.test/a.pdf pending, https://files.example.test/b.pdf pending', 'each address is kept once and waits for its check');
select is((select string_agg(right(user_id::text, 4) || ' ' || reason, ', ' order by user_id) from payment_request_readers where org_id = pg_temp.i('000a')), '00a1 requester, 00a5 requester', 'the requester of a draft reads it');
select is((select count(*)::int from payment_request_events where kind = 'imported' and actor_id = pg_temp.i('00a1')), 4, 'each loaded request has its event');
select is((select string_agg(concat_ws(' ', n, outcome, reason, coalesce(source_amount::text, 'no amount'), currency, project_code), ', ' order by n) from payment_request_import_rows where batch_id = pg_temp.i('0101')),
  '1 loaded 100.00 IDR P-1, 2 loaded 100.00 IDR, 3 loaded 100.00 USD, 4 left_out already_entered 10.00 IDR, 5 refused amount_invalid no amount IDR, 6 loaded 100.00 IDR, 7 refused duplicate_in_file 100.00 IDR', 'the batch keeps the outcome of each source row');
select is((select allowed_hosts from payment_request_import_batches where id = pg_temp.i('0101')), array['files.example.test'], 'the batch keeps the allowed hosts');
select is((select row(f.*)::text from figures f), (select row((select count(*) from procurement_invoices), (select count(*) from payments), (select count(*) from procurements), (select count(*) from companies), (select count(*) from profiles),
  (select sum(total_value) from procurements), (select next_number from payment_request_settings where org_id = pg_temp.i('000a')), (select count(*) from notifications))::text),
  'no bill, payment, purchase, supplier, person, cost or notice was made, and the counter did not move');

-- ── sent again ─────────────────────────────────────────────────────────────────────────────────────
create temp table size as select (select count(*) from payment_requests) as a, (select count(*) from payment_request_import_links) as b, (select count(*) from payment_request_events) as c, (select count(*) from payment_request_import_batches) as d;
select is(pg_temp.short(pg_temp.sav('00a1', rows, h => array['other.example.test'])), '1 unchanged, 2 unchanged, 3 unchanged, 4 left_out already_entered, 5 refused amount_invalid, 6 unchanged, 7 refused duplicate_in_file', 'a second save of the same rows answers unchanged for each') from f;
select is((select row(s.*)::text from size s), (select row((select count(*) from payment_requests), (select count(*) from payment_request_import_links), (select count(*) from payment_request_events), (select count(*) from payment_request_import_batches))::text), 'and adds nothing');
select is((select string_agg(outcome, ' ' order by n) from payment_request_import_rows where batch_id = pg_temp.i('0101')), 'loaded loaded loaded left_out refused loaded refused', 'a call that is sent again keeps the outcome of the first');
select is((select allowed_hosts from payment_request_import_batches where id = pg_temp.i('0101')), array['files.example.test'], 'and the hosts of the first');
select is(pg_temp.short(pg_temp.sav('00a1', jsonb_build_array(pg_temp.r(4), pg_temp.r(8, '{"source_row_id": "H-5"}')))), '5 new, 9 refused duplicate_in_file', 'the next call of a file: a corrected row is loaded, and a key of an earlier call is a repeat in the file');
select is((select count(*)::int from payment_request_import_batches), 1, 'several calls of one file are one import');
select is(pg_temp.short(pg_temp.sav('00a1', rows, pg_temp.i('0102'))), '1 unchanged, 2 unchanged, 3 unchanged, 4 left_out already_entered, 5 unchanged, 6 unchanged, 7 refused duplicate_in_file', 'the same file in a new import adds nothing') from f;
select is((select string_agg(outcome, ' ' order by n) from payment_request_import_rows where batch_id = pg_temp.i('0102')), 'unchanged unchanged unchanged left_out unchanged unchanged refused', 'and its rows say so');
create temp table alone as select (pg_temp.sav('00a1', jsonb_build_array(pg_temp.r(20)), null)::jsonb ->> 'batch_id')::uuid as id;
select is((select id from alone), (select id from payment_request_import_batches where id not in (pg_temp.i('0101'), pg_temp.i('0102'))), 'a call without a batch id starts an import');
select is(pg_temp.short(pg_temp.pre('00a1', jsonb_build_array(pg_temp.r(50, '{"status": "Open", "invoice_number": "OLD-INV"}')))), '51 new', 'a record of the history is not entered by hand');
-- Two members with one name: nobody is chosen.
update profiles set full_name = 'Requester' where id = pg_temp.i('00a3');
select pg_temp.sav('00a1', jsonb_build_array(pg_temp.r(30, '{"status": "Open", "requester_name": "Requester"}'), pg_temp.r(31, '{"status": "Open", "requester_name": "Finance left"}'), pg_temp.r(32, '{"status": "Open", "requester_name": "Other"}')));
select is((select string_agg(right(requester_id::text, 4), ' ' order by number) from payment_requests where number in ('OLD-30', 'OLD-31', 'OLD-32')), '00a1 00a1 00a1', 'two members with one name, a disabled member and a person of another organisation are not chosen');

-- ── who ────────────────────────────────────────────────────────────────────────────────────────────
select is(pg_temp.pre(u, rows) || ' ' || pg_temp.sav(u, rows), '42501 42501', 'only an Admin imports: not ' || u) from f cross join unnest(array['00a2', '00a3', '00a4', '00a5', '00a8', '00a9', '00b1']) u;
update profiles set role = 'Admin' where id = pg_temp.i('00b1');
select is(pg_temp.sav('00b1', rows), 'P0002', 'a batch of another organisation is not found') from f;
select is(pg_temp.short(pg_temp.pre('00b1', jsonb_build_array(pg_temp.r(0)))), '1 new', 'the records of another organisation play no part');
select is(pg_temp.sav('00a1', jsonb_build_array(pg_temp.r(40)), pg_temp.i('0103'), array[h]), '22023', 'an allowed host is a name: not ' || h) from unnest(array['https://files.example.test', 'files.example.test/x', '*.example.test', 'localhost', 'a b.test']) h;
update organizations set payment_requests_enabled = false where id = pg_temp.i('000a');
select is(pg_temp.sav('00a1', rows), 'P0001 PR_OFF', 'nothing is imported while payment requests are off') from f;
select is(pg_temp.short(pg_temp.pre('00a1', jsonb_build_array(pg_temp.r(41)))), '42 new', 'the preview still answers');
select is(pg_temp.run('00a1', q), '42501', 'a direct write is refused: ' || q) from unnest(array['insert into payment_request_import_batches default values returning 1', 'delete from payment_request_import_rows returning 1', 'update payment_request_import_links set state = ''reached'' returning 1']) q;
select is(has_function_privilege('authenticated', f, 'execute'), false, 'a client cannot call ' || f) from unnest(array['public.payment_request_import_rows_judged(uuid,jsonb,uuid)', 'public.payment_request_import_store(uuid,uuid,jsonb,uuid,uuid,text)']) f;

select * from finish();
rollback;
