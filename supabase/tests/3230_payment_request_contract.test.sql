-- 3230_payment_request_contract.test.sql. Migrations under test: 3230, 3231, 3238, 3239, 3248, 3249, 3256, 3257, 3261, 3262, 3266 and 3267.
-- The contract of the payment request epic: each table and column, each rule a constraint holds, each function with its parameters, answer type and
-- grants, and the shared helpers. A function that is not built yet refuses with PR_NOT_BUILT. The file holds for the finished epic too: a built
-- function keeps its signature, grants and guard calls and is proved in the file of its part, and a table is readable only when it has a policy.
-- MUTATION NOTES (break the line tagged in 3231; the named assertion must go red; restore):
--   mut:pr_off ............ 'an organisation with the switch off is refused with PR_OFF'
--   mut:pr_erp ............ 'an ERP-owned organisation is refused with PR_ERP_OWNED while its kind is not released'
--   mut:pr_hold_active .... 'a disabled Finance member may not hold a step'
--   mut:pr_hold_org ....... 'a person of another organisation may not hold a step'
--   mut:pr_hold_role ...... 'a job role alone may not hold a step'
--   mut:pr_hold_light ..... 'a field account may not hold a step, whatever its access level'
--   mut:pr_state_org ...... 'a purchase of another organisation than the request refuses for every caller'
--   mut:pr_state_caller ... 'a caller whose gates cannot be read is refused, also when the purchase would pass'
--   mut:pr_state_closed / requested / order / request / receipt / payment .... 'the purchase state rule gives the expected answer'
begin;
create extension if not exists pgtap;
select no_plan();

create function pg_temp.i(s text) returns uuid language sql immutable as $$ select ('32300000-0000-0000-0000-00000000' || s)::uuid $$;
-- The SQLSTATE of a statement, or ok. A statement that succeeds stays.
create function pg_temp.st(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate; end $$;
create function pg_temp.act(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', case when u is null then '' else json_build_object('sub', u, 'role', 'authenticated')::text end, true) $$;

-- ── tables and columns ─────────────────────────────────────────────────────────────────────────────
create temp table pr_table (t text primary key, cols text not null, has_org boolean not null default true);
insert into pr_table values
  ('payment_request_release', 'id checks_ready', false),
  ('payment_request_erp_release', 'kind ready proved_at', false),
  ('payment_request_settings', 'org_id fast_track_enabled skip_project_approval documents_check_on tax_check_on number_prefix number_width next_number', true),
  ('payment_required_documents', 'id org_id kind name min_amount note tax_document sort archived_at created_at', true),
  ('payment_requests', 'id org_id number status origin requester_id project_id procurement_id purchase_made_by_request supplier_id new_supplier_name doc_kind invoice_number no_number_kind invoice_date amount tax_treatment tax_amount currency budget_category payment_channel_id description wanted_payment_date handling handling_reason round bill_id bill_state fast_track_checker_id finance_approver_id tax_confirmed_at client_request_id sent_at created_at updated_at import_key import_batch_id imported_at imported_requester_name imported_supplier_name imported_status imported_people', true),
  ('payment_request_documents', 'id org_id request_id required_document_id name note tax_document sort', true),
  ('payment_request_files', 'id org_id request_id path name size mime uploaded_by uploaded_at replaces_file_id', true),
  ('payment_request_document_files', 'id org_id document_id file_id linked_at unlinked_at', true),
  ('payment_request_steps', 'id org_id request_id round step status holder_ids opened_at decided_by decided_at comment facts_hash tax_type tax_amount', true),
  ('payment_request_events', 'id org_id request_id kind actor_id at comment data', true),
  ('payment_request_readers', 'org_id request_id user_id reason', true),
  ('payment_request_step_people', 'org_id step user_id', true),
  ('payment_request_match_lines', 'org_id request_id item_id quantity rate recorded_by recorded_at', true),
  ('payment_lists', 'id org_id title planned_date status created_by decider_id sender_id sent_at decided_at created_at updated_at', true),
  ('payment_list_lines', 'id org_id list_id source_kind source_id position planned_date decision decided_amount paid_amount comment active paid_at payment_id reference created_at', true),
  ('payment_list_events', 'id org_id list_id line_id kind actor_id at comment data', true),
  ('accounting_references', 'id org_id entity_type entity_id reference set_by set_at', true),
  ('accounting_reference_events', 'id org_id entity_type entity_id old_reference new_reference actor_id at', true),
  ('payment_request_import_batches', 'id org_id created_by created_at allowed_hosts', true),
  ('payment_request_import_rows', 'id org_id batch_id n source_row_id outcome reason request_id project_code currency source_amount', true),
  ('payment_request_import_links', 'id org_id request_id url state checked_at reason', true);
select is((select string_agg(c.column_name, ' ' order by c.ordinal_position) from information_schema.columns c where c.table_schema = 'public' and c.table_name = p.t),
  p.cols, p.t || ' has the columns of the contract') from pr_table p order by p.t;
select is((select data_type || ' ' || is_nullable || ' ' || column_default from information_schema.columns
            where table_schema = 'public' and table_name = 'organizations' and column_name = 'payment_requests_enabled'),
  'boolean NO false', 'organizations.payment_requests_enabled is a switch that is off');
select is((select data_type || ' ' || is_nullable from information_schema.columns
            where table_schema = 'public' and table_name = 'procurement_invoices' and column_name = 'payment_request_id'),
  'uuid YES', 'procurement_invoices.payment_request_id links a bill to its request');

-- Locked at creation: no client role writes a table, ever, and it reads one only when a policy of that table says which rows.
create temp view pr_rights as
  select p.t, r.role, v.priv from pr_table p
   cross join (values ('anon'), ('authenticated')) r(role)
   cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) v(priv)
   where has_table_privilege(r.role, 'public.' || p.t, v.priv)
      or v.priv in ('SELECT', 'INSERT', 'UPDATE', 'REFERENCES') and has_any_column_privilege(r.role, 'public.' || p.t, v.priv);
select is((select coalesce(string_agg(t || ' ' || role || ' ' || priv, ', '), '') from pr_rights where priv <> 'SELECT' or role = 'anon'), '',
  'no client role writes a table, and a visitor reads none');
select is((select coalesce(string_agg(r.t, ', '), '') from pr_rights r where priv = 'SELECT' and role = 'authenticated' and not exists (
             select 1 from pg_policies x where x.schemaname = 'public' and x.tablename = r.t and x.permissive = 'PERMISSIVE' and x.cmd = 'SELECT'
                and x.qual like '%auth_org_id()%' and x.qual like '%is_active_member()%')), '', 'a table is readable only with a policy on the organisation and the membership');
select is((select coalesce(string_agg(x.tablename || '.' || x.policyname, ', '), '') from pg_policies x join pr_table p on p.t = x.tablename
            where x.schemaname = 'public' and x.permissive = 'PERMISSIVE' and x.cmd <> 'SELECT'), '', 'no policy lets a client write');
select is((select coalesce(string_agg(c.relname, ', '), '') from pg_class c join pr_table p on c.oid = ('public.' || p.t)::regclass
            where not (c.relrowsecurity and c.relforcerowsecurity)), '', 'row security is enabled and forced on every table');
select is((select coalesce(string_agg(p.t, ', '), '') from pr_table p
            where not exists (select 1 from pg_policies x where x.schemaname = 'public' and x.tablename = p.t
                               and x.policyname = 'light_account_deny_select' and x.permissive = 'RESTRICTIVE')), '', 'every table refuses a field account');
select is((select coalesce(string_agg(p.t, ', '), '') from pr_table p
            where p.has_org <> exists (select 1 from pg_trigger g where g.tgrelid = ('public.' || p.t)::regclass and g.tgfoid = 'public.stamp_org_id()'::regprocedure)),
  '', 'every table of an organisation stamps org_id');
select is((select string_agg(checks_ready::text, ',') from payment_request_release), (exists (select 1 from supabase_migrations.schema_migrations where version = '3247'))::text,
  'the release row is ready only after the last migration of the second story');
select is((select string_agg(kind || ' ' || ready, ', ' order by kind) from payment_request_erp_release), 'erpnext false, odoo false', 'no ERP kind is released');
select is((select count(*)::int from organizations where payment_requests_enabled), 0, 'no organisation has payment requests on');

-- ── people, organisations and purchases ────────────────────────────────────────────────────────────
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  (pg_temp.i('000a'), 'PR Org', 'IDR', 'UTC', true), (pg_temp.i('000b'), 'PR Other', 'IDR', 'UTC', true);
insert into auth.users (id, email)
select pg_temp.i('00' || k), 'pr-' || k || '@example.com' from unnest(array['a1','a2','a3','a4','a5','a6','a7','a8','a9','aa','b1']) k;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  (pg_temp.i('00a1'), pg_temp.i('000a'), 'Admin',             'pr-a1@example.com', 'Admin', 'active', null),
  (pg_temp.i('00a2'), pg_temp.i('000a'), 'Executive',         'pr-a2@example.com', 'Executive', 'active', null),
  (pg_temp.i('00a3'), pg_temp.i('000a'), 'Project Manager',   'pr-a3@example.com', 'Project Manager', 'active', null),
  (pg_temp.i('00a4'), pg_temp.i('000a'), 'Finance',           'pr-a4@example.com', 'Finance', 'active', null),
  (pg_temp.i('00a5'), pg_temp.i('000a'), 'Requester',         'pr-a5@example.com', 'Engineer', 'active', null),
  (pg_temp.i('00a6'), pg_temp.i('000a'), 'Project Admin',     'pr-a6@example.com', 'Engineer', 'active', 'project_administrator'),
  (pg_temp.i('00a7'), pg_temp.i('000a'), 'Equipment officer', 'pr-a7@example.com', 'Engineer', 'active', 'equipment_officer'),
  (pg_temp.i('00a8'), pg_temp.i('000a'), 'Not linked',        'pr-a8@example.com', 'Engineer', 'active', null),
  (pg_temp.i('00a9'), pg_temp.i('000a'), 'Finance left',      'pr-a9@example.com', 'Finance', 'disabled', null),
  (pg_temp.i('00aa'), pg_temp.i('000a'), 'Field',             'pr-aa@example.com', 'Engineer', 'active', 'field_user'),
  (pg_temp.i('00b1'), pg_temp.i('000b'), 'Other Finance',     'pr-b1@example.com', 'Finance', 'active', null);
set local session_replication_role = replica;
insert into procurements (id, org_id, title, requested_by_id, status, total_value, currency, approved_by_id, pr_number) values
  (pg_temp.i('0c01'), pg_temp.i('000a'), 'Approved',  pg_temp.i('00a5'), 'Approved',  100, 'IDR', pg_temp.i('00a3'), 'PR-1'),
  (pg_temp.i('0c02'), pg_temp.i('000a'), 'Requested', pg_temp.i('00a5'), 'Requested', 100, 'IDR', null, 'PR-2'),
  (pg_temp.i('0c03'), pg_temp.i('000a'), 'Rejected',  pg_temp.i('00a5'), 'Rejected',  100, 'IDR', null, 'PR-3'),
  (pg_temp.i('0c04'), pg_temp.i('000a'), 'Cancelled', pg_temp.i('00a5'), 'Cancelled', 100, 'IDR', pg_temp.i('00a3'), 'PR-4'),
  (pg_temp.i('0c05'), pg_temp.i('000a'), 'Direct',    pg_temp.i('00a5'), 'Ordered',   100, 'IDR', null, null),
  (pg_temp.i('0c06'), pg_temp.i('000a'), 'Received',  pg_temp.i('00a5'), 'Received',  100, 'IDR', pg_temp.i('00a3'), 'PR-6'),
  (pg_temp.i('0c07'), pg_temp.i('000a'), 'Receipt',   pg_temp.i('00a5'), 'Received',  100, 'IDR', pg_temp.i('00a3'), 'PR-7'),
  (pg_temp.i('0c08'), pg_temp.i('000a'), 'Has row',   pg_temp.i('00a5'), 'Approved',  100, 'IDR', pg_temp.i('00a3'), null),
  (pg_temp.i('0c0b'), pg_temp.i('000b'), 'Other',     pg_temp.i('00b1'), 'Approved',  100, 'IDR', pg_temp.i('00b1'), 'PR-1');
insert into procurement_receipts (id, org_id, procurement_id, status) values (pg_temp.i('0d07'), pg_temp.i('000a'), pg_temp.i('0c07'), (enum_range(null::procurement_receipt_status))[1]);
insert into purchase_requests (id, org_id, procurement_id, currency) values (pg_temp.i('0d08'), pg_temp.i('000a'), pg_temp.i('0c08'), 'IDR');
insert into procurement_invoices (id, org_id, procurement_id, status, amount, currency, tax_treatment, tax_amount) values
  (pg_temp.i('0e01'), pg_temp.i('000a'), pg_temp.i('0c01'), 'Received', 10, 'IDR', 'inclusive', 0),
  (pg_temp.i('0e02'), pg_temp.i('000a'), pg_temp.i('0c01'), 'Received', 10, 'IDR', 'inclusive', 0);
insert into companies (id, org_id, name, type) values (pg_temp.i('0f01'), pg_temp.i('000a'), 'Supplier Alpha', 'Vendor');
set local session_replication_role = origin;

-- ── the rules that constraints hold ────────────────────────────────────────────────────────────────
-- A request row from defaults and the given changes.
create function pg_temp.req(changes jsonb) returns text language sql as $$
  select format('insert into payment_requests select * from jsonb_populate_record(null::payment_requests, %L)', jsonb_build_object(
    'id', gen_random_uuid(), 'org_id', pg_temp.i('000a'), 'status', 'waiting', 'origin', 'native', 'requester_id', pg_temp.i('00a5'), 'number', gen_random_uuid()::text,
    'doc_kind', 'goods', 'amount', 100, 'tax_treatment', 'inclusive', 'tax_amount', 0, 'currency', 'IDR', 'description', 'A pump', 'handling', 'normal', 'round', 1,
    'purchase_made_by_request', false, 'sent_at', now(), 'created_at', now(), 'updated_at', now(), 'supplier_id', pg_temp.i('0f01')) || changes) $$;
select is(pg_temp.st(pg_temp.req(x.c::jsonb)), x.want, 'payment_requests: ' || x.why) from (values
  ('{"id":"32300000-0000-0000-0000-000000001001","number":"N-1","invoice_number":"INV-1","client_request_id":"32300000-0000-0000-0000-000000002001"}', 'ok', 'a complete sent request is stored'),
  ('{"number":"N-1"}', '23505', 'a number is used once in an organisation'),
  ('{"client_request_id":"32300000-0000-0000-0000-000000002001"}', '23505', 'a client request id is used once'),
  ('{"invoice_number":" inv-1 "}', '23505', 'one open request for a supplier and invoice number, in any case and with spaces'),
  ('{"invoice_number":"INV-1","status":"returned"}', '23505', 'a returned request counts as open'),
  ('{"invoice_number":"INV-1","status":"draft"}', 'ok', 'a draft does not count as open'),
  ('{"invoice_number":"INV-9","supplier_id":null,"new_supplier_name":"New One"}', 'ok', 'a supplier without a record is known by its name'),
  ('{"invoice_number":"INV-9","supplier_id":null,"new_supplier_name":" new one"}', '23505', 'and the name is compared in the same way'),
  ('{"invoice_number":null}', 'ok', 'an invoice without a number is stored'),
  ('{"invoice_number":null,"amount":100.01}', 'ok', 'and a second one too'),
  ('{"number":null}', '23514', 'a sent request has a number'),
  ('{"status":"draft","number":null,"amount":null,"description":null,"doc_kind":null,"currency":null,"tax_treatment":null,"sent_at":null,"round":0}', 'ok', 'a draft may be incomplete'),
  ('{"amount":0}', '23514', 'the amount is above 0'),
  ('{"amount":null}', '23514', 'a sent request has an amount'),
  ('{"doc_kind":"licence"}', '23514', 'the document kind is goods, service or rental'),
  ('{"doc_kind":"service"}', 'ok', 'service is a kind'), ('{"doc_kind":"rental"}', 'ok', 'rental is a kind'),
  ('{"status":"paid"}', '23514', 'paid is not a state'),
  ('{"status":"approved"}', '23514', 'an approved request has a bill or waits for one'),
  ('{"status":"approved","bill_state":"to_push"}', 'ok', 'a request may wait for its ERP bill'),
  ('{"handling":"fast"}', '23514', 'the handling is normal, urgent or fast_track'),
  ('{"bill_state":"sent"}', '23514', 'the bill state is to_push or done'),
  ('{"requester_id":null}', '23514', 'a native request has a requester'),
  ('{"requester_id":null,"origin":"imported","status":"imported","number":"OLD-1","import_key":"H-1"}', 'ok', 'an imported one may have none'),
  ('{"origin":"imported","status":"imported","import_key":"H-1"}', '23505', 'a source row is imported once'),
  ('{"status":"imported"}', '23514', 'a native request is never imported'),
  ('{"import_key":"H-2"}', '23514', 'a native request holds no imported fact'),
  ('{"description":"   "}', '23514', 'the description is not blank'),
  ('{"tax_treatment":"none"}', '23514', 'the tax treatment is inclusive or exclusive'),
  ('{"currency":"Rupiah"}', '23514', 'the currency is three letters')) x(c, want, why);

select is(pg_temp.st(x.q), x.want, x.why) from (values
  (format('insert into payment_required_documents (id, org_id, kind, name) values (%L, %L, ''goods'', ''Invoice'')', pg_temp.i('3001'), pg_temp.i('000a')), 'ok', 'a required document is stored'),
  (format('insert into payment_required_documents (org_id, kind, name) values (%L, ''other'', ''Invoice'')', pg_temp.i('000a')), '23514', 'a required document has one of the three kinds'),
  (format('insert into payment_required_documents (org_id, kind, name) values (%L, ''goods'', %L)', pg_temp.i('000a'), repeat('x', 121)), '23514', 'its name has at most 120 characters'),
  (format('insert into payment_request_settings (org_id, number_width) values (%L, 9)', pg_temp.i('000a')), '23514', 'the number width is at most 8'),
  (format('insert into payment_request_settings (org_id) values (%L)', pg_temp.i('000a')), 'ok', 'the settings have a default for every choice'),
  (format('insert into payment_request_documents (id, org_id, request_id, required_document_id, name) values (%L, %L, %L, %L, ''Invoice'')', pg_temp.i('3101'), pg_temp.i('000a'), pg_temp.i('1001'), pg_temp.i('3001')), 'ok', 'a request copies a required document'),
  (format('insert into payment_request_documents (org_id, request_id, required_document_id, name) values (%L, %L, %L, ''Invoice'')', pg_temp.i('000a'), pg_temp.i('1001'), pg_temp.i('3001')), '23505', 'and copies it once'),
  (format('insert into payment_request_files (id, org_id, request_id, path, name, size, mime) values (%L, %L, %L, ''p/1'', ''a.pdf'', 1, ''application/pdf'')', pg_temp.i('3201'), pg_temp.i('000a'), pg_temp.i('1001')), 'ok', 'a request records a file'),
  (format('insert into payment_request_document_files (org_id, document_id, file_id) values (%L, %L, %L)', pg_temp.i('000a'), pg_temp.i('3101'), pg_temp.i('3201')), 'ok', 'a file is linked to a document'),
  (format('insert into payment_request_document_files (org_id, document_id, file_id) values (%L, %L, %L)', pg_temp.i('000a'), pg_temp.i('3101'), pg_temp.i('3201')), '23505', 'a live link exists once'),
  (format('insert into payment_request_document_files (org_id, document_id, file_id, unlinked_at) values (%L, %L, %L, now())', pg_temp.i('000a'), pg_temp.i('3101'), pg_temp.i('3201')), 'ok', 'an ended link does not count'),
  (format('insert into payment_request_steps (org_id, request_id, round, step) values (%L, %L, 1, ''finance'')', pg_temp.i('000a'), pg_temp.i('1001')), 'ok', 'a step opens'),
  (format('insert into payment_request_steps (org_id, request_id, round, step) values (%L, %L, 1, ''finance'')', pg_temp.i('000a'), pg_temp.i('1001')), '23505', 'a step is open once in a round'),
  (format('insert into payment_request_steps (org_id, request_id, round, step, status) values (%L, %L, 1, ''finance'', ''cancelled'')', pg_temp.i('000a'), pg_temp.i('1001')), 'ok', 'a closed step does not count'),
  (format('insert into payment_request_steps (org_id, request_id, round, step) values (%L, %L, 1, ''legal'')', pg_temp.i('000a'), pg_temp.i('1001')), '23514', 'there are five steps'),
  (format('insert into payment_request_step_people (org_id, step, user_id) values (%L, ''project'', %L)', pg_temp.i('000a'), pg_temp.i('00a4')), '23514', 'people are named for documents, tax and finance only'),
  (format('update procurement_invoices set payment_request_id = %L where id = %L', pg_temp.i('1001'), pg_temp.i('0e01')), 'ok', 'a bill names its request'),
  (format('update procurement_invoices set payment_request_id = %L where id = %L', pg_temp.i('1001'), pg_temp.i('0e02')), '23505', 'a request has one bill'),
  (format('insert into payment_lists (id, org_id, title) values (%L, %L, ''Week 1''), (%L, %L, ''Week 2'')', pg_temp.i('4001'), pg_temp.i('000a'), pg_temp.i('4002'), pg_temp.i('000a')), 'ok', 'a payment list is stored'),
  (format('insert into payment_lists (org_id, title, status) values (%L, ''Week 3'', ''sent'')', pg_temp.i('000a')), '23514', 'a sent list has a sender and a decider'),
  (format('insert into payment_lists (org_id, title, sender_id, decider_id) values (%L, ''Week 3'', %L, %L)', pg_temp.i('000a'), pg_temp.i('00a1'), pg_temp.i('00a1')), '23514', 'the sender does not decide the list'),
  (format('insert into payment_list_lines (org_id, list_id, source_kind, source_id, position) values (%L, %L, ''bill'', %L, 1)', pg_temp.i('000a'), pg_temp.i('4001'), pg_temp.i('0e01')), 'ok', 'a list takes a bill'),
  (format('insert into payment_list_lines (org_id, list_id, source_kind, source_id, position) values (%L, %L, ''bill'', %L, 1)', pg_temp.i('000a'), pg_temp.i('4002'), pg_temp.i('0e01')), '23505', 'a bill is active on one list'),
  (format('insert into payment_list_lines (org_id, list_id, source_kind, source_id, position, decision, active) values (%L, %L, ''bill'', %L, 1, ''not_now'', false)', pg_temp.i('000a'), pg_temp.i('4002'), pg_temp.i('0e01')), 'ok', 'a postponed line does not count'),
  (format('insert into payment_list_lines (org_id, list_id, source_kind, source_id, position, decision) values (%L, %L, ''bill'', %L, 1, ''not_now'')', pg_temp.i('000a'), pg_temp.i('4002'), pg_temp.i('0e02')), '23514', 'a postponed line is not active'),
  (format('insert into payment_list_lines (org_id, list_id, source_kind, source_id, position) values (%L, %L, ''purchase'', %L, 1)', pg_temp.i('000a'), pg_temp.i('4002'), pg_temp.i('0c01')), '23514', 'a line is a bill or a claim'),
  (format('insert into accounting_references (org_id, entity_type, entity_id, reference) values (%L, ''bill'', %L, ''GL-1'')', pg_temp.i('000a'), pg_temp.i('0e01')), 'ok', 'a bill takes an accounting reference'),
  (format('insert into accounting_references (org_id, entity_type, entity_id, reference) values (%L, ''bill'', %L, ''GL-2'')', pg_temp.i('000a'), pg_temp.i('0e01')), '23505', 'and has one'),
  (format('insert into accounting_references (org_id, entity_type, entity_id, reference) values (%L, ''list'', %L, ''GL-2'')', pg_temp.i('000a'), pg_temp.i('0e01')), '23514', 'a reference belongs to a request, a bill or a payment'),
  (format('insert into payment_request_import_links (org_id, request_id, url, state) values (%L, %L, ''https://example.test/a'', ''not_reached'')', pg_temp.i('000a'), pg_temp.i('1001')), '23514', 'a link that was not reached has a reason')
) x(q, want, why);

-- ── the switch ─────────────────────────────────────────────────────────────────────────────────────
select pg_temp.act(pg_temp.i('00a1'));
set local role authenticated;
select is(pg_temp.st(format('update organizations set payment_requests_enabled = true where id = %L', pg_temp.i('000a'))), '42501', 'an Admin cannot write the switch column');
select is((select payment_requests_enabled from organizations where id = pg_temp.i('000a')), false, 'an Admin reads the switch as off');
reset role;

-- ── functions ──────────────────────────────────────────────────────────────────────────────────────
-- grants: client is authenticated only, service is the service role only, internal is no role.
create temp table pr_fn (sig text primary key, ret text not null, grants text not null, params text not null);
insert into pr_fn values
  ('payment_request_off_reason(uuid)', 'text', 'internal', 'p_org'),
  ('payment_request_require_on()', 'void', 'internal', ''),
  ('payment_request_person_may_hold(uuid)', 'boolean', 'internal', 'p_user'),
  ('payment_request_duplicate_blocks(text,text,text,boolean)', 'text', 'internal', 'p_match_kind p_match_state p_route p_same_purchase'),
  ('payment_request_purchase_state_refusal(uuid,procurement_status,uuid)', 'text', 'internal', 'p_procurement_id p_step p_org'),
  ('set_payment_request_settings(boolean,text,integer,bigint,boolean,boolean,boolean,boolean)', 'jsonb', 'client', 'p_enabled p_number_prefix p_number_width p_next_number p_skip_project_approval p_documents_check_on p_tax_check_on p_fast_track_enabled'),
  ('payment_required_document_save(text,text,numeric,text,boolean,integer,uuid)', 'uuid', 'client', 'p_kind p_name p_min_amount p_note p_tax_document p_sort p_id'),
  ('payment_required_document_archive(uuid)', 'void', 'client', 'p_id'),
  ('payment_request_save_draft(jsonb,uuid,uuid)', 'jsonb', 'client', 'p_fields p_request_id p_client_request_id'),
  ('payment_request_attach(uuid,text,text,bigint,text,uuid[],uuid)', 'uuid', 'client', 'p_request_id p_path p_name p_size p_mime p_document_ids p_replaces_file_id'),
  ('payment_request_detach_from_document(uuid,uuid)', 'void', 'client', 'p_document_id p_file_id'),
  ('payment_request_send(uuid)', 'jsonb', 'client', 'p_request_id'),
  ('payment_request_cancel(uuid,text)', 'jsonb', 'client', 'p_request_id p_reason'),
  ('payment_requests_list(jsonb,jsonb,integer)', 'jsonb', 'client', 'p_filter p_cursor p_limit'),
  ('payment_request_detail(uuid)', 'jsonb', 'client', 'p_request_id'),
  ('payment_request_context(uuid,uuid,text,numeric)', 'jsonb', 'client', 'p_procurement_id p_project_id p_doc_kind p_amount'),
  ('payment_request_settings_read()', 'jsonb', 'client', ''),
  ('payment_request_assert_no_duplicate_invoice(uuid,uuid,text,text,uuid,text,uuid)', 'void', 'internal', 'p_org p_supplier_id p_new_supplier_name p_invoice_number p_procurement_id p_route p_except_request_id'),
  ('payment_request_duplicate_active(uuid)', 'boolean', 'internal', 'p_org'),
  ('payment_request_may_cancel(uuid,uuid)', 'boolean', 'internal', 'p_request_id p_user'),
  ('payment_request_channels_shown(uuid)', 'boolean', 'internal', 'p_org'),
  ('payment_request_subcontract_capture_required(uuid)', 'boolean', 'internal', 'p_procurement_id'),
  ('payment_request_mint_number(uuid)', 'text', 'internal', 'p_org'),
  ('payment_request_project_holders(uuid)', 'uuid[]', 'internal', 'p_request_id'),
  ('payment_request_decide(uuid,text,text,text,text,numeric)', 'jsonb', 'client', 'p_step_id p_decision p_seen p_comment p_tax_type p_tax_amount'),
  ('payment_request_record_match_lines(uuid,jsonb,text)', 'text', 'client', 'p_request_id p_lines p_seen'),
  ('payment_request_step_people_save(text,uuid[],uuid[])', 'jsonb', 'client', 'p_step p_user_ids p_expected_user_ids'),
  ('payment_request_refresh_holders()', 'jsonb', 'client', ''),
  ('payment_request_take_over(uuid)', 'void', 'client', 'p_request_id'),
  ('payment_request_link_order(uuid,uuid)', 'jsonb', 'client', 'p_request_id p_procurement_id'),
  ('payment_request_move_route(uuid,text,text)', 'jsonb', 'client', 'p_request_id p_handling p_reason'),
  ('payment_request_set_first_payment_tax(uuid,text,numeric)', 'void', 'client', 'p_invoice_id p_withheld_type p_withheld_amount'),
  ('payment_request_fast_track_bills()', 'jsonb', 'client', ''),
  ('payment_request_bill_files(uuid)', 'jsonb', 'client', 'p_procurement_id'),
  ('payment_request_payer_refusal(uuid,uuid,uuid)', 'text', 'service', 'p_procurement_id p_invoice_id p_actor'),
  ('payment_request_make_bill(uuid)', 'uuid', 'internal', 'p_request_id'),
  ('payment_request_received_value(uuid)', 'numeric', 'internal', 'p_procurement_id'),
  ('payment_request_step_facts(uuid,text)', 'text', 'internal', 'p_request_id p_step'),
  ('payment_list_create(text,date)', 'uuid', 'client', 'p_title p_planned_date'),
  ('payment_list_add_from_purchases(uuid,uuid[])', 'jsonb', 'client', 'p_list_id p_purchase_ids'),
  ('payment_list_add_items(uuid,jsonb)', 'jsonb', 'client', 'p_list_id p_items'),
  ('payment_list_remove(uuid,text)', 'void', 'client', 'p_line_id p_comment'),
  ('payment_list_move(uuid,integer)', 'void', 'client', 'p_line_id p_position'),
  ('payment_list_set_date(uuid,date)', 'void', 'client', 'p_line_id p_planned_date'),
  ('payment_list_set_planned_date(uuid,date)', 'void', 'client', 'p_list_id p_planned_date'),
  ('payment_list_send(uuid,uuid)', 'jsonb', 'client', 'p_list_id p_decider_id'),
  ('payment_list_recall(uuid)', 'jsonb', 'client', 'p_list_id'),
  ('payment_list_decide(uuid,text,text)', 'jsonb', 'client', 'p_line_id p_decision p_comment'),
  ('payment_list_mark_rest_pay(uuid)', 'jsonb', 'client', 'p_list_id'),
  ('payment_list_record_payment(uuid,date,text,numeric,numeric)', 'jsonb', 'client', 'p_line_id p_date p_reference p_amount p_open_amount'),
  ('payment_list_candidates(uuid,text,jsonb)', 'jsonb', 'client', 'p_list_id p_search p_cursor'),
  ('payment_list_index(jsonb,integer)', 'jsonb', 'client', 'p_cursor p_limit'),
  ('payment_list_detail(uuid)', 'jsonb', 'client', 'p_list_id'),
  ('payment_request_bill_open_amount(uuid)', 'numeric', 'internal', 'p_invoice_id'),
  ('accounting_reference_set(text,uuid,text)', 'void', 'client', 'p_entity_type p_entity_id p_reference'),
  ('accounting_reference_import_preview(jsonb)', 'jsonb', 'client', 'p_rows'),
  ('accounting_reference_import_save(jsonb)', 'jsonb', 'client', 'p_rows'),
  ('procurement_accounting_references(procurements)', 'jsonb', 'client', 'p'),
  ('procurement_accounting_references_masked(procurements_masked)', 'jsonb', 'client', 'p'),
  ('payment_export_rows(date,date,jsonb)', 'jsonb', 'client', 'p_from p_to p_cursor'),
  ('payment_request_kr_counts(date)', 'jsonb', 'client', 'p_month'),
  ('payment_request_import_preview(jsonb)', 'jsonb', 'client', 'p_rows'),
  ('payment_request_import_save(jsonb,uuid,text[])', 'jsonb', 'client', 'p_rows p_batch_id p_allowed_hosts'),
  ('payment_request_import_result(uuid)', 'jsonb', 'client', 'p_batch_id'),
  ('payment_request_erp_bill_facts(uuid)', 'jsonb', 'client', 'p_request_id'),
  ('payment_request_erp_bill_refusal(uuid,boolean,text,text,text,text)', 'text', 'service', 'p_org_id p_creates p_record_id p_key p_procurement_id p_payment_request_id'),
  ('payment_request_link_erp_bill(uuid,uuid)', 'void', 'service', 'p_request_id p_invoice_id'),
  ('operator_set_payment_request_erp_ready(text,boolean)', 'void', 'service', 'p_kind p_ready');
create temp view pr_unbuilt as select f.sig from pr_fn f join pg_proc p on p.oid = to_regprocedure('public.' || f.sig) where p.prosrc like '%PR_NOT_BUILT%';

select is((select coalesce(string_agg(f.sig, ', ' order by f.sig), '') from pr_fn f where to_regprocedure('public.' || f.sig) is null), '', 'every function of the contract exists');
select is((select coalesce(string_agg(p.oid::regprocedure::text, ', '), '') from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.proname in (select split_part(sig, '(', 1) from pr_fn)
              and not exists (select 1 from pr_fn f where to_regprocedure('public.' || f.sig) = p.oid)), '', 'no function of the contract has a second signature');
select is((select coalesce(string_agg(f.sig || ' gives ' || pg_get_function_result(p.oid), ', '), '') from pr_fn f
             join pg_proc p on p.oid = to_regprocedure('public.' || f.sig) where pg_get_function_result(p.oid) <> f.ret), '', 'every function gives the answer type of the contract');
select is((select coalesce(string_agg(f.sig, ', '), '') from pr_fn f join pg_proc p on p.oid = to_regprocedure('public.' || f.sig)
            where coalesce(array_to_string(p.proargnames, ' '), '') <> f.params), '', 'every parameter has the name of the contract');
select is((select coalesce(string_agg(f.sig, ', '), '') from pr_fn f join pg_proc p on p.oid = to_regprocedure('public.' || f.sig)
            where not ('search_path=public, pg_temp' = any(coalesce(p.proconfig, '{}')))
               or not p.prosecdef and f.sig not like 'payment_request_duplicate_blocks%'), '', 'every function runs as its owner with a fixed search path');
select is((select coalesce(string_agg(f.sig, ', '), '') from pr_fn f join pg_proc p on p.oid = to_regprocedure('public.' || f.sig)
            where (has_function_privilege('anon', p.oid, 'EXECUTE'), has_function_privilege('authenticated', p.oid, 'EXECUTE'), has_function_privilege('service_role', p.oid, 'EXECUTE'))
                  is distinct from (false, f.grants = 'client', f.grants = 'service')), '', 'every function has exactly the grants of the contract');

-- Calls a function with a null for each parameter as the current role and gives SQLSTATE and the code of the message.
create function pg_temp.ask(p_sig text) returns text language plpgsql as $$
declare a text;
begin
  select string_agg('null::' || t, ', ') into a from unnest(string_to_array(nullif(rtrim(split_part(p_sig, '(', 2), ')'), ''), ',')) t;
  execute format('select public.%s(%s)', split_part(p_sig, '(', 1), coalesce(a, ''));
  return 'ok';
exception when others then return sqlstate || ' ' || split_part(sqlerrm, ':', 1);
end $$;
grant select on pr_fn, pr_unbuilt to authenticated, service_role;
set local role authenticated;
select is((select coalesce(string_agg(sig || ' ' || pg_temp.ask(sig), ', '), '') from pr_fn join pr_unbuilt using (sig) where grants = 'client' and pg_temp.ask(sig) <> '0A000 PR_NOT_BUILT'),
  '', 'a client function that is not built refuses with PR_NOT_BUILT');
select pg_temp.act(pg_temp.i('00aa'));
select is((select coalesce(string_agg(sig || ' ' || pg_temp.ask(sig), ', '), '') from pr_fn where grants = 'client' and pg_temp.ask(sig) <> '42501 LIGHT_ACCOUNT'), '', 'every client function refuses a field account');
select pg_temp.act(pg_temp.i('00a9'));
select is((select coalesce(string_agg(sig || ' ' || pg_temp.ask(sig), ', '), '') from pr_fn where grants = 'client' and pg_temp.ask(sig) not like '42501 %'), '', 'every client function refuses a person who is not an active member');
set local role service_role;
select pg_temp.act(null);
select is((select coalesce(string_agg(sig || ' ' || pg_temp.ask(sig), ', '), '') from pr_fn join pr_unbuilt using (sig) where grants = 'service' and pg_temp.ask(sig) <> '0A000 PR_NOT_BUILT'),
  '', 'a service function that is not built refuses with PR_NOT_BUILT');
reset role;
select is((select coalesce(string_agg(sig || ' ' || pg_temp.ask(sig), ', '), '') from pr_fn join pr_unbuilt using (sig) where grants = 'internal' and pg_temp.ask(sig) <> '0A000 PR_NOT_BUILT'),
  '', 'an internal function that is not built refuses with PR_NOT_BUILT');
insert into global_features (feature_key, enabled) values ('procurement', false) on conflict (feature_key) do update set enabled = false;
select pg_temp.act(pg_temp.i('00a1'));
set local role authenticated;
select is((select coalesce(string_agg(sig || ' ' || pg_temp.ask(sig), ', '), '') from pr_fn where grants = 'client' and pg_temp.ask(sig) <> 'P0001 feature_off'), '', 'every client function refuses when purchasing is off');
reset role;
update global_features set enabled = true where feature_key = 'procurement';

-- ── payment_request_require_on ─────────────────────────────────────────────────────────────────────
-- The helpers run inside definer functions, so they are called here as the owner with the claims of the person.
select pg_temp.act(pg_temp.i('00a4'));
select is(pg_temp.ask('payment_request_require_on()'), 'P0001 PR_OFF', 'an organisation with the switch off is refused with PR_OFF');
update organizations set payment_requests_enabled = true where id = pg_temp.i('000a');
select is((select count(*)::int from audit_events where action = 'org.setting.change' and detail ->> 'setting' = 'organizations.payment_requests_enabled' and (detail ->> 'to')::boolean and org_id = pg_temp.i('000a')),
  1, 'a change of the switch writes an audit event');
select is(pg_temp.ask('payment_request_require_on()'), 'ok', 'an organisation with the switch on passes');
select pg_temp.act(null);
select is(pg_temp.ask('payment_request_require_on()'), 'P0001 PR_OFF', 'a call without an organisation is refused');
insert into external_domain_ownership (org_id, external_tier, domain) values (pg_temp.i('000a'), 'erpnext', 'procurement');
select pg_temp.act(pg_temp.i('00a4'));
select is(pg_temp.ask('payment_request_require_on()'), 'P0001 PR_ERP_OWNED', 'an ERP-owned organisation is refused with PR_ERP_OWNED while its kind is not released');
update payment_request_erp_release set ready = true where kind = 'odoo';
select is(pg_temp.ask('payment_request_require_on()'), 'P0001 PR_ERP_OWNED', 'the release of another kind does not help');
update payment_request_erp_release set ready = true where kind = 'erpnext';
select is(pg_temp.ask('payment_request_require_on()'), 'ok', 'it passes when its kind is released');
delete from payment_request_erp_release;
select is(pg_temp.ask('payment_request_require_on()'), 'P0001 PR_ERP_OWNED', 'a kind without a release row is not released');
delete from external_domain_ownership where org_id = pg_temp.i('000a');

-- ── payment_request_person_may_hold ────────────────────────────────────────────────────────────────
select is((select string_agg(p.full_name, ', ' order by p.id) from profiles p where p.org_id = pg_temp.i('000a') and payment_request_person_may_hold(p.id)),
  'Admin, Executive, Project Manager, Finance', 'four access levels may hold a step');
select is(payment_request_person_may_hold(pg_temp.i('00a9')), false, 'a disabled Finance member may not hold a step');
select is(payment_request_person_may_hold(pg_temp.i('00b1')), false, 'a person of another organisation may not hold a step');
select is(payment_request_person_may_hold(pg_temp.i('00a6')) or payment_request_person_may_hold(pg_temp.i('00a7')), false, 'a job role alone may not hold a step');
select is(payment_request_person_may_hold(null) or payment_request_person_may_hold(pg_temp.i('ffff')), false, 'a person who is not known may not hold a step');
set local session_replication_role = replica;
update profiles set role = 'Finance' where id = pg_temp.i('00aa');
set local session_replication_role = origin;
select is(payment_request_person_may_hold(pg_temp.i('00aa')), false, 'a field account may not hold a step, whatever its access level');

-- ── payment_request_duplicate_blocks: the table of rules ───────────────────────────────────────────
select is(payment_request_duplicate_blocks(d.kind, d.state, r.route, same), case r.route when 'request' then d.on_send else d.on_bill end,
  format('a matching %s %s, %s, same purchase %s', d.state, d.kind, r.route, same))
  from (values ('request', 'waiting', 'block', 'block'), ('request', 'returned', 'block', 'block'), ('request', 'draft', 'ignore', 'allow_event'),
               ('request', 'rejected', 'ignore', 'allow_event'), ('request', 'cancelled', 'ignore', 'allow_event'), ('bill', 'live', 'block', 'block')) d(kind, state, on_send, on_bill)
 cross join (values ('request'), ('direct_bill')) r(route) cross join (values (true), (false)) s(same);
select is(payment_request_duplicate_blocks(k, s, r, p), 'block', 'an input the table does not name blocks')
  from (values ('request', 'unheard', 'request', true), ('request', 'draft', 'import', false), ('note', 'draft', 'request', false), (null, null, null, null), ('bill', 'live', 'request', null)) x(k, s, r, p);

-- ── payment_request_purchase_state_refusal: one answer for every caller ────────────────────────────
create temp table pr_state (purchase text, step procurement_status, gates jsonb, want text);
insert into pr_state values
  ('0c01', 'Vendor Invoiced', '{}', null), ('0c01', 'Paid', '{}', null), ('0c05', 'Vendor Invoiced', '{}', null), ('0c05', 'Paid', '{}', null),
  ('0c02', 'Vendor Invoiced', '{}', 'PR_GATE: awaiting_approval'), ('0c02', 'Paid', '{}', 'PR_GATE: awaiting_approval'), ('0c02', 'Ordered', '{}', null),
  ('0c03', 'Vendor Invoiced', '{}', 'PR_GATE: purchase_closed'), ('0c03', 'Ordered', '{}', 'PR_GATE: purchase_closed'),
  ('0c04', 'Vendor Invoiced', '{}', 'PR_GATE: purchase_closed'), ('0c04', 'Paid', '{}', 'PR_GATE: purchase_closed'),
  ('0c05', 'Vendor Invoiced', '{"approval_before_order":true}', 'PR_GATE: gate_approval_before_order'), ('0c01', 'Vendor Invoiced', '{"approval_before_order":true}', null),
  ('0c05', 'Paid', '{"approval_before_order":true}', null),
  ('0c05', 'Vendor Invoiced', '{"request_before_order":true}', 'PR_GATE: gate_request_before_order'), ('0c01', 'Vendor Invoiced', '{"request_before_order":true}', null),
  ('0c08', 'Vendor Invoiced', '{"request_before_order":true}', null),
  ('0c01', 'Vendor Invoiced', '{"receipt_before_invoice":true}', 'PR_GATE: gate_receipt_before_invoice'), ('0c06', 'Vendor Invoiced', '{"receipt_before_invoice":true}', 'PR_GATE: gate_receipt_before_invoice'),
  ('0c07', 'Vendor Invoiced', '{"receipt_before_invoice":true}', null), ('0c01', 'Paid', '{"receipt_before_invoice":true}', null),
  ('0c05', 'Paid', '{"approval_before_payment":true}', 'PR_GATE: gate_approval_before_payment'), ('0c01', 'Paid', '{"approval_before_payment":true}', null),
  ('0c05', 'Vendor Invoiced', '{"approval_before_payment":true}', null),
  ('0c0b', 'Vendor Invoiced', '{}', 'PR_PURCHASE_UNKNOWN: the purchase is missing or its state cannot be read'),
  ('0cff', 'Vendor Invoiced', '{}', 'PR_PURCHASE_UNKNOWN: the purchase is missing or its state cannot be read'),
  ('0cff', 'Paid', '{}', 'PR_PURCHASE_UNKNOWN: the purchase is missing or its state cannot be read'),
  ('0c01', null, '{}', 'PR_PURCHASE_UNKNOWN: the purchase is missing or its state cannot be read');
create function pg_temp.state_gaps(p_who uuid) returns text language plpgsql as $$
declare r record; v text; o text := '';
begin
  for r in select * from pr_state loop
    perform pg_temp.act(null);
    update organizations set procurement_gates = r.gates where id = pg_temp.i('000a');
    perform pg_temp.act(p_who);
    v := public.payment_request_purchase_state_refusal(pg_temp.i(r.purchase), r.step, pg_temp.i('000a'));
    if v is distinct from r.want then o := o || format('%s %s %s gives %s; ', r.purchase, r.step, r.gates, coalesce(v, 'null')); end if;
  end loop;
  return o;
end $$;
select is(pg_temp.state_gaps(pg_temp.i(c.who)), '', 'the purchase state rule gives the expected answer: ' || c.name)
  from (values ('00a1', 'Admin'), ('00a2', 'Executive'), ('00a3', 'Project Manager'), ('00a4', 'Finance'), ('00a5', 'Engineer who requested the purchase'),
               ('00a6', 'Project Administrator'), ('00a7', 'equipment officer'), ('00a8', 'a member with no link to the purchase')) c(who, name);
select is(pg_temp.state_gaps(null), '', 'the purchase state rule gives the expected answer: the service role');
select is(public.payment_request_purchase_state_refusal(pg_temp.i('0c0b'), 'Paid', pg_temp.i('000a')), 'PR_PURCHASE_UNKNOWN: the purchase is missing or its state cannot be read',
  'a purchase of another organisation than the request refuses for every caller');
select pg_temp.act(pg_temp.i('00b1'));
select is(public.payment_request_purchase_state_refusal(pg_temp.i('0c01'), 'Paid', pg_temp.i('000a')), 'PR_PURCHASE_UNKNOWN: the purchase is missing or its state cannot be read',
  'a caller whose gates cannot be read is refused, also when the purchase would pass');
select pg_temp.act(pg_temp.i('00a9'));
select is(public.payment_request_purchase_state_refusal(pg_temp.i('0c01'), 'Paid', pg_temp.i('000a')), 'PR_PURCHASE_UNKNOWN: the purchase is missing or its state cannot be read',
  'a caller without an active membership is refused in the same way');
select pg_temp.act(null);

select * from finish();
rollback;
