-- 3264_payment_request_import_result.test.sql. Migration under test: 3264_payment_request_import_result.sql.
-- The result of an import: every source row, the links that were not reached and the totals of each project.
-- MUTATION NOTES (break the tagged line in 3264; the named assertion must go red; restore):
--   mut:ir_role ............. 'only an Admin reads an import'
--   mut:ir_org .............. 'an import of another organisation is not found'
--   mut:ir_last ............. 'without an import named, the newest import of the organisation answers'
--   mut:ir_links ............ 'a link that did not open is listed with its address and its reason'
--   mut:ir_currency ......... 'the totals of the file stand beside the stored totals'
begin;
create extension if not exists pgtap;
select no_plan();

create function pg_temp.i(s text) returns uuid language sql immutable as $$ select ('32640000-0000-0000-0000-00000000' || s)::uuid $$;
-- The SQLSTATE of a statement, with the code of a payment request refusal, or ok. A statement that succeeds stays.
create function pg_temp.st(q text) returns text language plpgsql as $$
begin execute q; return 'ok'; exception when others then return sqlstate || case when sqlerrm ~ '^PR_' then ' ' || split_part(sqlerrm, ':', 1) else '' end; end $$;
create function pg_temp.act(u text) returns void language sql as $$
  select set_config('request.jwt.claims', case when u is null then '' else json_build_object('sub', pg_temp.i(u), 'role', 'authenticated')::text end, true) $$;

-- ── people, organisations, purchases, bills and claims ─────────────────────────────────────────────
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  (pg_temp.i('000a'), 'PL Org', 'IDR', 'Asia/Jakarta', true), (pg_temp.i('000b'), 'PL Other', 'IDR', 'UTC', true);
update organizations set payment_requests_enabled = true where id in (pg_temp.i('000a'), pg_temp.i('000b'));
insert into auth.users (id, email) select pg_temp.i('00' || k), 'pl3264-' || k || '@example.com' from unnest(array['a1','a2','a3','a4','a5','a6','a7','a8','a9','b1']) k;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role)
select pg_temp.i('00' || k), pg_temp.i(o), n, 'pl3264-' || k || '@example.com', r::user_role, s::profile_status, b from (values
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
create function pg_temp.res(u text, b text default '0101') returns text language sql volatile as $$ select pg_temp.run(u, format('select payment_request_import_result(%L)', pg_temp.i(b))) $$;
create function pg_temp.last(u text) returns text language sql volatile as $$ select pg_temp.run(u, 'select payment_request_import_result(null)') $$;
select is(pg_temp.last('00a1')::jsonb, '{"batch_id": null, "created_at": null, "created_by_name": null, "rows": [], "links": [], "totals": []}', 'an organisation that imported nothing has no last import');
select pg_temp.sav('00a1', jsonb_build_array(pg_temp.r(0, '{"project_code": "P-1", "document_links": ["https://files.example.test/a.pdf", "https://10.0.0.1/b.pdf", "https://files.example.test/c.pdf"]}'), pg_temp.r(1, '{"project_code": "P-1", "amount": "50.25"}'),
  pg_temp.r(2, '{"project_code": "P-1", "currency": "USD"}'), pg_temp.r(3), pg_temp.r(4, '{"project_code": "P-7", "amount": "30"}'), pg_temp.r(5, '{"project_code": "P-1", "status": "Open", "invoice_number": "HAND-1", "amount": "20"}')));
update payment_request_import_links set state = 'reached', checked_at = now() where url like '%/a.pdf';
update payment_request_import_links set state = 'not_reached', reason = 'private_address', checked_at = now() where url like '%/b.pdf';
select is((select string_agg(concat_ws(' ', r ->> 'n', r ->> 'source_row_id', r ->> 'outcome', r ->> 'reason', case when r ->> 'request_id' is null then 'no request' end), ', ' order by o) from jsonb_array_elements(pg_temp.res('00a1')::jsonb -> 'rows') with ordinality x(r, o)),
  '1 H-0 loaded, 2 H-1 loaded, 3 H-2 loaded, 4 H-3 loaded, 5 H-4 refused project_unknown no request, 6 H-5 left_out already_entered no request', 'every source row is loaded or has its reason');
select is(pg_temp.res('00a1')::jsonb -> 'links', jsonb_build_array(jsonb_build_object('request_id', (select id from payment_requests where number = 'OLD-0' and org_id = pg_temp.i('000a')), 'number', 'OLD-0', 'url', 'https://10.0.0.1/b.pdf', 'reason', 'private_address')),
  'a link that did not open is listed with its address and its reason');
select is(pg_temp.res('00a1')::jsonb -> 'totals', '[{"project_code": "P-1", "currency": "IDR", "source_amount": 170.25, "stored_amount": 150.25}, {"project_code": "P-1", "currency": "USD", "source_amount": 100.00, "stored_amount": 100.00},
  {"project_code": "P-7", "currency": "IDR", "source_amount": 30.00, "stored_amount": 0}, {"project_code": null, "currency": "IDR", "source_amount": 100.00, "stored_amount": 100.00}]',
  'the totals of the file stand beside the stored totals for each project and currency');
select pg_temp.sav('00a1', jsonb_build_array(pg_temp.r(0), pg_temp.r(3)), pg_temp.i('0102'));
select is((select string_agg(t ->> 'stored_amount', ' ') from jsonb_array_elements(pg_temp.res('00a1', '0102')::jsonb -> 'totals') t), '200.00', 'the rows of a file that was imported before hold their stored amounts');
select is(pg_temp.short(pg_temp.sav('00a1', jsonb_build_array(pg_temp.r(5, '{"source_row_id": "H-0"}'), pg_temp.r(3)), pg_temp.i('0102'))), '6 refused duplicate_in_file, 4 unchanged', 'a later call of the same file does not take a known row under another row number, and the same row sent again stays unchanged');
select is((select string_agg(t ->> 'stored_amount', ' ') from jsonb_array_elements(pg_temp.res('00a1', '0102')::jsonb -> 'totals') t), '200.00', 'and the stored amount of a known row counts once');
select is(pg_temp.res(u), '42501', 'only an Admin reads an import: not ' || u) from unnest(array['00a2', '00a3', '00a4', '00a5', '00a8', '00a9']) u;
select is(pg_temp.res('00a1', '0fff'), 'P0002', 'an unknown import is not found');
update payment_request_import_batches set created_at = '2026-05-01 03:00+00' where id = pg_temp.i('0101');
update payment_request_import_batches set created_at = '2026-05-02 03:00+00' where id = pg_temp.i('0102');
select is((select concat_ws(' ', right(j ->> 'batch_id', 4), (j ->> 'created_at')::timestamptz at time zone 'UTC', j ->> 'created_by_name', jsonb_array_length(j -> 'rows')) from (select pg_temp.last('00a1')::jsonb as j) x),
  '0102 2026-05-02 03:00:00 Admin 3', 'without an import named, the newest import of the organisation answers with its time, its person and its rows');
select is(pg_temp.res('00a1') ::jsonb ->> 'created_by_name', 'Admin', 'a named import has its person too');
select is(pg_temp.last(u), '42501', 'only an Admin reads the last import: not ' || u) from unnest(array['00a2', '00a3', '00a4', '00a5', '00a8', '00a9']) u;
update profiles set role = 'Admin' where id = pg_temp.i('00b1');
select is(pg_temp.last('00b1')::jsonb -> 'batch_id', 'null', 'the last import of another organisation stays there');
select is(pg_temp.res('00b1'), 'P0002', 'an import of another organisation is not found');
update organizations set payment_requests_enabled = false where id = pg_temp.i('000a');
select is(jsonb_array_length(pg_temp.res('00a1')::jsonb -> 'rows'), 6, 'the result stays readable while payment requests are off');

select * from finish();
rollback;
