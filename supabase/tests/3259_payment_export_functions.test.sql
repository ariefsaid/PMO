-- 3259_payment_export_functions.test.sql. Migration under test: 3259_payment_export_functions.sql.
-- The export of a period and the counts of a month. MUTATION NOTES (break the tagged line in 3259; the named assertion must go red; restore):
--   mut:ex_role ............. 'only Finance and an Admin export'
--   mut:ex_request .......... 'a request that was never sent is not in the export'
--   mut:ex_bill / payment ... 'the export has one row for each request, bill and payment of the period'
--   mut:ex_period ........... 'the first and the last day belong to the period'
--   mut:ex_page ............. 'the pages hold every row once'
--   mut:ex_imported / direct / no_bill ... 'the route of each row'
--   mut:ex_file_version / file_bill / file_payment ... 'a request row', 'a bill row' and 'a payment row' have the live files of the record
--   mut:kr_role ............. 'only Finance, an Executive and an Admin read the counts'
--   mut:kr_bill / paid / month / origin .. 'one payment with a request and one without'
--   mut:kr_document ......... 'a paid request with a missing document is counted'
begin;
create extension if not exists pgtap;
select no_plan();

create function pg_temp.i(s text) returns uuid language sql immutable as $$ select ('32590000-0000-0000-0000-00000000' || s)::uuid $$;
-- The SQLSTATE of a statement, with the code of a payment request refusal, or ok. A statement that succeeds stays.
create function pg_temp.st(q text) returns text language plpgsql as $$
begin execute q; return 'ok'; exception when others then return sqlstate || case when sqlerrm ~ '^PR_' then ' ' || split_part(sqlerrm, ':', 1) else '' end; end $$;
create function pg_temp.act(u text) returns void language sql as $$
  select set_config('request.jwt.claims', case when u is null then '' else json_build_object('sub', pg_temp.i(u), 'role', 'authenticated')::text end, true) $$;

-- ── people, organisations, purchases, bills and claims ─────────────────────────────────────────────
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  (pg_temp.i('000a'), 'PL Org', 'IDR', 'Asia/Jakarta', true), (pg_temp.i('000b'), 'PL Other', 'IDR', 'UTC', true);
update organizations set payment_requests_enabled = true where id in (pg_temp.i('000a'), pg_temp.i('000b'));
insert into auth.users (id, email) select pg_temp.i('00' || k), 'pl3259-' || k || '@example.com' from unnest(array['a1','a2','a3','a4','a5','a6','a7','a8','a9','b1']) k;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role)
select pg_temp.i('00' || k), pg_temp.i(o), n, 'pl3259-' || k || '@example.com', r::user_role, s::profile_status, b from (values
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

insert into company_tax_numbers (company_id, org_id, tax_number) values (pg_temp.i('0f01'), pg_temp.i('000a'), '01.234.567.8-901.000') on conflict (company_id) do update set tax_number = excluded.tax_number;
set local session_replication_role = replica;
update procurements set budget_category = 'Labor' where id = pg_temp.i('0c03');
delete from payments where org_id = pg_temp.i('000a');
update payment_requests set sent_at = '2026-01-31 18:00+00', requester_id = pg_temp.i('00a5'), budget_category = 'Materials' where id = pg_temp.i('0901');       -- 1 February in Jakarta
insert into payment_requests (id, org_id, number, status, origin, requester_id, project_id, doc_kind, amount, tax_treatment, currency, description, round, sent_at, created_at, imported_supplier_name, import_key) values
  (pg_temp.i('0902'), pg_temp.i('000a'), 'OLD-1', 'imported', 'imported', null, pg_temp.i('0a01'), null, 15, null, 'IDR', 'An old request', 0, null, '2026-02-03', 'Old Supplier', 'k1'),
  (pg_temp.i('0903'), pg_temp.i('000a'), null, 'draft', 'native', pg_temp.i('00a5'), null, null, null, null, null, null, 0, null, '2026-02-03', null, null),
  (pg_temp.i('0904'), pg_temp.i('000a'), 'OLD-2', 'draft', 'imported', pg_temp.i('00a5'), null, null, 20, null, 'IDR', 'An open old request', 0, null, '2026-02-03', null, 'k2');
update procurement_invoices set invoice_date = '2026-02-02' where id in (pg_temp.i('0e04'), pg_temp.i('0e05'));
update procurement_invoices set invoice_date = null, created_at = '2026-02-05 03:00+00' where id = pg_temp.i('0e01');
update procurement_invoices set vi_number = 'VI-4', withheld_amount = 2 where id = pg_temp.i('0e04');
insert into payments (id, org_id, procurement_id, invoice_id, pay_number, reference_number, status, date, amount, currency, recorded_by_id) values
  (pg_temp.i('0d01'), pg_temp.i('000a'), pg_temp.i('0c03'), pg_temp.i('0e04'), 'PAY-1', 'TRX-1', 'Paid', '2026-02-10', 78, 'IDR', pg_temp.i('00a4')),
  (pg_temp.i('0d02'), pg_temp.i('000a'), pg_temp.i('0c01'), pg_temp.i('0e01'), 'PAY-2', null, 'Paid', '2026-02-28', 100, 'IDR', pg_temp.i('00a4')),
  (pg_temp.i('0d03'), pg_temp.i('000a'), pg_temp.i('0c01'), pg_temp.i('0e02'), 'PAY-3', null, 'Scheduled', '2026-02-11', 50, 'IDR', pg_temp.i('00a4')),
  (pg_temp.i('0d05'), pg_temp.i('000a'), pg_temp.i('0c01'), pg_temp.i('0e02'), 'PAY-4', null, 'Paid', '2026-03-01', 50, 'IDR', pg_temp.i('00a4')),
  (pg_temp.i('0d0b'), pg_temp.i('000b'), pg_temp.i('0c0b'), null, 'PAY-9', null, 'Paid', '2026-02-10', 30, 'IDR', null);
insert into payment_request_files (id, org_id, request_id, path, name, size, mime, replaces_file_id) values
  (pg_temp.i('0501'), pg_temp.i('000a'), pg_temp.i('0901'), 'x/1', 'old.pdf', 1, 'application/pdf', null), (pg_temp.i('0502'), pg_temp.i('000a'), pg_temp.i('0901'), 'x/2', 'invoice.pdf', 1, 'application/pdf', pg_temp.i('0501'));
insert into procurement_invoice_files (org_id, invoice_id, title, file_path, archived_at) values (pg_temp.i('000a'), pg_temp.i('0e04'), null, 'org/a/bill.pdf', null), (pg_temp.i('000a'), pg_temp.i('0e04'), 'gone.pdf', 'x', now());
insert into payment_files (org_id, payment_id, title, file_path) values (pg_temp.i('000a'), pg_temp.i('0d01'), 'proof.pdf', 'x');
insert into accounting_references (org_id, entity_type, entity_id, reference) values (pg_temp.i('000a'), 'bill', pg_temp.i('0e04'), 'GL-4'), (pg_temp.i('000a'), 'payment', pg_temp.i('0e04'), 'WRONG');
set local session_replication_role = origin;

-- ── the export ─────────────────────────────────────────────────────────────────────────────────────
create function pg_temp.ex(u text, a date, b date, c jsonb default null) returns text language sql volatile as $$ select pg_temp.run(u, format('select payment_export_rows(%L, %L, %L)', a, b, c)) $$;
create function pg_temp.short(j text) returns text language sql as $$ select string_agg(concat_ws(' ', r ->> 'date', r ->> 'entity', right(r ->> 'id', 4), r ->> 'route'), ', ' order by n) from jsonb_array_elements(j::jsonb -> 'rows') with ordinality x(r, n) $$;
select is(pg_temp.short(pg_temp.ex('00a4', '2026-02-01', '2026-02-28')),
  '2026-02-01 request 0901 request, 2026-02-02 bill 0e04 request, 2026-02-03 request 0902 imported, 2026-02-05 bill 0e01 direct, 2026-02-10 payment 0d01 request, 2026-02-28 payment 0d02 direct',
  'the export has one row for each request, bill and payment of the period with its route. A request that was never sent, a closed bill and a scheduled payment are not in it');
select is(pg_temp.ex('00a1', '2026-02-01', '2026-02-28'), pg_temp.ex('00a4', '2026-02-01', '2026-02-28'), 'an Admin exports the same');
select is(pg_temp.short(pg_temp.ex('00a4', '2026-02-10', '2026-02-10')), '2026-02-10 payment 0d01 request', 'the first and the last day belong to the period');
create function pg_temp.row(id text) returns jsonb language sql volatile as $$ select r - 'id' from jsonb_array_elements(pg_temp.ex('00a4', '2026-02-01', '2026-02-28')::jsonb -> 'rows') r where r ->> 'id' = pg_temp.i(id)::text $$;
insert into org_payment_channel_settings (org_id, enabled, enabled_at, updated_by) values (pg_temp.i('000a'), true, now(), pg_temp.i('00a1')) on conflict (org_id) do update set enabled = true;
set local session_replication_role = replica;
update payment_requests set payment_channel_id = (select id from org_payment_channels where org_id = pg_temp.i('000a') and name = 'Bank one') where id = pg_temp.i('0901');
set local session_replication_role = origin;
select is(pg_temp.row('0901'), '{"route": "request", "entity": "request", "number": "REQ-1", "date": "2026-02-01", "project_name": "Site 3", "supplier_name": "Supplier Alpha", "procurement_code": "PL-0c03", "request_number": "REQ-1",
  "invoice_number": null, "description": "A pump", "amount": 80.00, "tax_amount": 0.00, "withheld_amount": null, "currency": "IDR", "status": "approved", "requester_name": "Requester", "recorded_by_name": null,
  "payment_channel_name": "Bank one", "accounting_reference": null, "supplier_tax_number": "01.234.567.8-901.000", "budget_category": "Materials", "file_names": ["invoice.pdf"]}'::jsonb,
  'a request row has its supplier with the tax number, its project, category, requester and channel, and the newest version of each file');
select is(pg_temp.row('0e04'), '{"route": "request", "entity": "bill", "number": "VI-4", "date": "2026-02-02", "project_name": "Site 3", "supplier_name": "Supplier Alpha", "procurement_code": "PL-0c03", "request_number": "REQ-1",
  "invoice_number": "INV-0e04", "description": "From a request", "amount": 80.00, "tax_amount": 0.00, "withheld_amount": 2.00, "currency": "IDR", "status": "Received", "requester_name": "Requester", "recorded_by_name": null,
  "payment_channel_name": null, "accounting_reference": "GL-4", "supplier_tax_number": "01.234.567.8-901.000", "budget_category": "Labor", "file_names": ["bill.pdf"]}'::jsonb,
  'a bill row has its tax, its withheld tax, its accounting reference, the category of its purchase and its own live files');
select is(pg_temp.row('0d01'), '{"route": "request", "entity": "payment", "number": "PAY-1", "date": "2026-02-10", "project_name": "Site 3", "supplier_name": "Supplier Alpha", "procurement_code": "PL-0c03", "request_number": "REQ-1",
  "invoice_number": "INV-0e04", "description": "From a request", "amount": 78.00, "tax_amount": null, "withheld_amount": null, "currency": "IDR", "status": "Paid", "requester_name": "Requester", "recorded_by_name": "Finance",
  "payment_channel_name": null, "accounting_reference": null, "supplier_tax_number": "01.234.567.8-901.000", "budget_category": "Labor", "file_names": ["proof.pdf"]}'::jsonb,
  'a payment row has its bill, the person who recorded it and its own files');
select is((select jsonb_build_array(r -> 'supplier_tax_number', r -> 'budget_category', r -> 'file_names') from pg_temp.row('0902') r), '[null, null, []]', 'a record without these facts has them empty');
set local session_replication_role = replica;
delete from company_tax_numbers where company_id = pg_temp.i('0f01');
update companies set erp_tax_id = ' 99.000 ' where id = pg_temp.i('0f01');
set local session_replication_role = origin;
select is(pg_temp.row('0901') ->> 'supplier_tax_number', '99.000', 'the tax number of the connected system stands in for a missing one');
update org_payment_channel_settings set enabled = false where org_id = pg_temp.i('000a');
select is(pg_temp.row('0901') -> 'payment_channel_name', 'null', 'an organisation without payment channels exports no channel');
select is(pg_temp.row('0902') ->> 'supplier_name', 'Old Supplier', 'a record of the history keeps the supplier name of its source');
select is(pg_temp.ex(u, '2026-02-01', '2026-02-28'), '42501', 'only Finance and an Admin export: not ' || u) from unnest(array['00a2', '00a3', '00a5', '00a8', '00a9']) u;
select is(pg_temp.short(pg_temp.ex('00b1', '2026-02-01', '2026-02-28')), '2026-02-10 payment 0d0b direct', 'another organisation exports only its own records');
select is(pg_temp.ex('00a4', a, b), '22023', 'a period has a first and a last day') from (values ('2026-02-02'::date, '2026-02-01'::date), (null, '2026-02-01'), ('2026-02-01', null)) x(a, b);
set local session_replication_role = replica;
update payments set invoice_id = null where id = pg_temp.i('0d01');
set local session_replication_role = origin;
select is(pg_temp.short(pg_temp.ex('00a4', '2026-02-10', '2026-02-10')), '2026-02-10 payment 0d01 request', 'a payment without a bill has the route of its purchase');

-- ── the counts ─────────────────────────────────────────────────────────────────────────────────────
create function pg_temp.kr(u text, m date default '2026-02-15') returns text language sql volatile as $$ select pg_temp.run(u, format('select payment_request_kr_counts(%L)', m)) $$;
select is(pg_temp.kr('00a2')::jsonb, jsonb_build_object('month', '2026-02-01', 'from_request', 1, 'direct', 1, 'paid_without_document', 0, 'direct_payments', jsonb_build_array(jsonb_build_object('payment_id', pg_temp.i('0d02'),
  'procurement_id', pg_temp.i('0c01'), 'recorded_by', 'Finance', 'job_role', 'Finance', 'paid_on', '2026-02-28', 'amount', 100.00, 'currency', 'IDR'))), 'one payment with a request and one without: 1 of 2, and no missing document');
select is((pg_temp.kr('00a4', '2026-03-31')::jsonb - 'direct_payments'), '{"month": "2026-03-01", "from_request": 0, "direct": 1, "paid_without_document": 0}', 'the next month has its own count');
set local session_replication_role = replica;
insert into payment_required_documents (id, org_id, kind, name) select pg_temp.i('0401'), pg_temp.i('000a'), 'goods', 'Tax invoice';
insert into payment_request_documents (id, org_id, request_id, required_document_id, name) values (pg_temp.i('0301'), pg_temp.i('000a'), pg_temp.i('0901'), pg_temp.i('0401'), 'Tax invoice');
insert into payment_request_document_files (id, org_id, document_id, file_id) values (pg_temp.i('0201'), pg_temp.i('000a'), pg_temp.i('0301'), pg_temp.i('0502'));
select is(pg_temp.kr('00a4')::jsonb ->> 'paid_without_document', '0', 'a paid request with its document is complete');
update payment_request_document_files set unlinked_at = now() where id = pg_temp.i('0201');
select is(pg_temp.kr('00a4')::jsonb ->> 'paid_without_document', '1', 'a paid request with a missing document is counted');
update payment_requests set origin = 'imported' where id = pg_temp.i('0901');
set local session_replication_role = origin;
select is(pg_temp.kr('00a1')::jsonb - 'direct_payments', '{"month": "2026-02-01", "from_request": 0, "direct": 1, "paid_without_document": 0}', 'a request of the history counts on neither side');
select is(pg_temp.kr(u), '42501', 'only Finance, an Executive and an Admin read the counts: not ' || u) from unnest(array['00a3', '00a5', '00a8', '00a9']) u;
select is(pg_temp.kr('00b1')::jsonb - 'direct_payments', '{"month": "2026-02-01", "from_request": 0, "direct": 1, "paid_without_document": 0}', 'another organisation counts only its own payments');
select is(pg_temp.kr('00a4', null), '22023', 'the counts need a month');

-- ── more rows than one page ────────────────────────────────────────────────────────────────────────
set local session_replication_role = replica;
insert into procurement_invoices (org_id, procurement_id, status, invoice_date, amount, currency, tax_treatment, tax_amount)
select pg_temp.i('000a'), pg_temp.i('0c01'), 'Received', '2026-05-01'::date + n % 3, 1, 'IDR', 'inclusive', 0 from generate_series(1, 1500) n;
insert into payments (org_id, procurement_id, status, date, amount, currency) select pg_temp.i('000a'), pg_temp.i('0c01'), 'Paid', '2026-05-01'::date + n % 3, 1, 'IDR' from generate_series(1, 700) n;
set local session_replication_role = origin;
create function pg_temp.walk() returns text language plpgsql as $$
declare c jsonb; j jsonb; ids text[] := '{}'; pages int := 0; begin
  loop
    j := pg_temp.ex('00a4', '2026-05-01', '2026-05-31', c)::jsonb;
    ids := ids || array(select r ->> 'id' from jsonb_array_elements(j -> 'rows') r); pages := pages + 1; c := nullif(j -> 'next_cursor', 'null'); exit when c is null or pages > 9;
  end loop;
  return format('%s pages, %s rows, %s records', pages, cardinality(ids), (select count(distinct u) from unnest(ids) u)); end $$;
select is(pg_temp.walk(), '3 pages, 2200 rows, 2200 records', 'the pages hold every row once');

select * from finish();
rollback;
