-- 2895_billing_officer_billing_steps_only.test.sql: the Billing Officer job role runs billing steps; Finance raises and approves.
-- Migration under test: 2895_billing_officer_billing_steps_only.sql.
-- A Finance-level person holding billing_officer is refused: approve an invoice, mark a purchase Paid, record a supplier
-- payment, approve a held bill's exception, activate or return a budget draft. The Finance Officer and Finance Manager keys and a
-- Finance person with no key still do each. The Billing Officer still finishes a billing step. Another organisation stays unreachable.
-- BREAK THE RULE: the last section removes each 2895 arm in place and the Billing Officer gets through (each mut: line in the migration):
--   mut:bo_refused + mut:bo_paid/bo_payment/bo_bill_match ... AC-BO-009 (trigger body neutralised, then each trigger dropped)
--   mut:bo_approve ...................................................... AC-BO-009 approve
--   mut:bo_activate ..................................................... AC-BO-009 activate
begin;
create extension if not exists pgtap;
select no_plan();

insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  ('28950000-0000-0000-0000-00000000000a', 'BO Org',   'IDR', 'UTC', true),
  ('28950000-0000-0000-0000-00000000000b', 'BO Other', 'IDR', 'UTC', true);
insert into auth.users (id, email)
select ('28950000-0000-0000-0000-0000000000' || k)::uuid, 'bo-' || k || '@example.com'
  from unnest(array['a1','a2','a3','a4','a5','a6','a7','a8','b1']) k;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('28950000-0000-0000-0000-0000000000a1', '28950000-0000-0000-0000-00000000000a', 'Billing',  'bo-a1@example.com', 'Finance', 'active', 'billing_officer'),
  ('28950000-0000-0000-0000-0000000000a2', '28950000-0000-0000-0000-00000000000a', 'Fin Off',  'bo-a2@example.com', 'Finance', 'active', 'finance_officer'),
  ('28950000-0000-0000-0000-0000000000a3', '28950000-0000-0000-0000-00000000000a', 'Fin Mgr',  'bo-a3@example.com', 'Finance', 'active', 'finance_manager'),
  ('28950000-0000-0000-0000-0000000000a4', '28950000-0000-0000-0000-00000000000a', 'Fin',      'bo-a4@example.com', 'Finance', 'active', null),
  ('28950000-0000-0000-0000-0000000000a5', '28950000-0000-0000-0000-00000000000a', 'Author',   'bo-a5@example.com', 'Finance', 'active', null),
  ('28950000-0000-0000-0000-0000000000a6', '28950000-0000-0000-0000-00000000000a', 'Exec',     'bo-a6@example.com', 'Executive', 'active', null),
  ('28950000-0000-0000-0000-0000000000a7', '28950000-0000-0000-0000-00000000000a', 'Engineer', 'bo-a7@example.com', 'Engineer', 'active', null),
  ('28950000-0000-0000-0000-0000000000a8', '28950000-0000-0000-0000-00000000000a', 'PM',       'bo-a8@example.com', 'Project Manager', 'active', 'project_manager'),
  ('28950000-0000-0000-0000-0000000000b1', '28950000-0000-0000-0000-00000000000b', 'Other fin','bo-b1@example.com', 'Finance', 'active', 'finance_officer');
insert into companies (id, org_id, name, type) values
  ('28950000-0000-0000-0000-0000000000c1', '28950000-0000-0000-0000-00000000000a', 'BO Client', 'Client');
insert into projects (id, org_id, name, status, currency, contract_value, tax_treatment, tax_amount, tax_rate,
                      tax_base_numerator, tax_base_denominator, subject_to_vat, client_id, project_manager_id) values
  ('28950000-0000-0000-0000-0000000000d1', '28950000-0000-0000-0000-00000000000a', 'BO project', 'Ongoing Project', 'IDR', 10000000,
   'exclusive', 0, null, 1, 1, false, '28950000-0000-0000-0000-0000000000c1', '28950000-0000-0000-0000-0000000000a8');
insert into projects (id, org_id, name, status) values
  ('28950000-0000-0000-0000-0000000000d2', '28950000-0000-0000-0000-00000000000a', 'BO budget one', 'Ongoing Project'),
  ('28950000-0000-0000-0000-0000000000d3', '28950000-0000-0000-0000-00000000000a', 'BO budget two', 'Ongoing Project'),
  ('28950000-0000-0000-0000-0000000000d4', '28950000-0000-0000-0000-00000000000a', 'BO budget three', 'Ongoing Project'),
  ('28950000-0000-0000-0000-0000000000d5', '28950000-0000-0000-0000-00000000000a', 'BO budget four', 'Ongoing Project');
-- purchases waiting for payment: approved by the Executive, requested by the PM; f9 is for the mutation section
insert into procurements (id, org_id, title, project_id, requested_by_id, status, total_value, approved_total_value,
                          approved_by_id, budget_category, currency, is_subcontract)
select ('28950000-0000-0000-0000-0000000000' || k)::uuid, '28950000-0000-0000-0000-00000000000a', 'BO buy ' || k,
       '28950000-0000-0000-0000-0000000000d1', '28950000-0000-0000-0000-0000000000a8', 'Vendor Invoiced', 100000, 100000,
       '28950000-0000-0000-0000-0000000000a6', 'Materials', 'IDR', false
  from unnest(array['f1','f2','f3','f4','f5','f8','f9']) k;
insert into procurement_items (org_id, procurement_id, name, quantity, rate)
select '28950000-0000-0000-0000-00000000000a', ('28950000-0000-0000-0000-0000000000' || k)::uuid, 'Cement', 100, 1000
  from unnest(array['f1','f2','f3','f4','f5','f8','f9']) k;
insert into procurement_invoices (id, org_id, procurement_id, vi_number, status, tax_treatment, tax_amount) values
  ('28950000-0000-0000-0000-000000000e01', '28950000-0000-0000-0000-00000000000a', '28950000-0000-0000-0000-0000000000f5', 'VI-BO-1', 'Received', 'exclusive', 0),
  ('28950000-0000-0000-0000-000000000e02', '28950000-0000-0000-0000-00000000000a', '28950000-0000-0000-0000-0000000000f5', 'VI-BO-2', 'Received', 'exclusive', 0),
  ('28950000-0000-0000-0000-000000000e09', '28950000-0000-0000-0000-00000000000a', '28950000-0000-0000-0000-0000000000f9', 'VI-BO-9', 'Received', 'exclusive', 0);
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('28950000-0000-0000-0000-000000000031', '28950000-0000-0000-0000-00000000000a', '28950000-0000-0000-0000-0000000000d1', 'BO WO', 'Issued', 10000, 'exclusive', 0);
insert into work_order_billing_steps (id, org_id, work_order_id, project_id, position, name, started_on) values
  ('28950000-0000-0000-0000-000000000041', '28950000-0000-0000-0000-00000000000a', '28950000-0000-0000-0000-000000000031',
   '28950000-0000-0000-0000-0000000000d1', 1, 'Measure', (now() at time zone 'UTC')::date);

-- the other Finance decisions (OD-SCOPE-3 amendment): rows waiting for a decision, written as the owner with the table
-- triggers off (fixture only; every test below runs with them on)
insert into projects (id, org_id, name, status, project_manager_id) values
  ('28950000-0000-0000-0000-0000000001d6', '28950000-0000-0000-0000-00000000000a', 'BO route project', 'Ongoing Project', '28950000-0000-0000-0000-0000000000a1');
insert into procurements (id, org_id, title, project_id, requested_by_id, status, total_value, budget_category, currency, is_subcontract)
select ('28950000-0000-0000-0000-000000000' || k)::uuid, '28950000-0000-0000-0000-00000000000a', 'BO request ' || k, '28950000-0000-0000-0000-0000000000d1',
       '28950000-0000-0000-0000-0000000000a8', 'Requested', 1000, 'Materials', 'IDR', false
  from unnest(array['101','102','103','109']) k;
insert into procurement_items (org_id, procurement_id, name, quantity, rate)
select '28950000-0000-0000-0000-00000000000a', ('28950000-0000-0000-0000-000000000' || k)::uuid, 'Sand', 1, 1000 from unnest(array['101','102','103','109']) k;
set local session_replication_role = replica;
insert into po_variations (id, org_id, po_id, procurement_id, project_id, number, origin, reason, amount, requested_by)
select ('28950000-0000-0000-0000-000000000' || k)::uuid, '28950000-0000-0000-0000-00000000000a', '28950000-0000-0000-0000-0000000001f0', '28950000-0000-0000-0000-0000000000f1',
       '28950000-0000-0000-0000-0000000000d1', 'VAR-' || k, 'pre_work', 'more', 10, '28950000-0000-0000-0000-0000000000a8'
  from unnest(array['111','119']) k;
insert into expense_claims (id, org_id, title, claimant_id, status, currency)
select ('28950000-0000-0000-0000-000000000' || k)::uuid, '28950000-0000-0000-0000-00000000000a', 'claim ' || k, '28950000-0000-0000-0000-0000000000a7', 'Submitted', 'IDR'
  from unnest(array['121','129']) k;
insert into imprest_floats (id, org_id, project_id, custodian_id, currency, created_by) values
  ('28950000-0000-0000-0000-0000000001fa', '28950000-0000-0000-0000-00000000000a', '28950000-0000-0000-0000-0000000000d1', '28950000-0000-0000-0000-0000000000a7', 'IDR', '28950000-0000-0000-0000-0000000000a8'),
  ('28950000-0000-0000-0000-0000000001fb', '28950000-0000-0000-0000-00000000000a', '28950000-0000-0000-0000-0000000000d2', '28950000-0000-0000-0000-0000000000a7', 'IDR', '28950000-0000-0000-0000-0000000000a8');
insert into imprest_replenishments (id, org_id, float_id, kind, number, amount, requested_by, status)
select ('28950000-0000-0000-0000-000000000' || k)::uuid, '28950000-0000-0000-0000-00000000000a', '28950000-0000-0000-0000-0000000001fa', 'replenishment', 'IMP-' || k, 10, '28950000-0000-0000-0000-0000000000a7', 'Requested'
  from unnest(array['131','139']) k;
insert into imprest_plans (id, org_id, float_id, month, status, author_id)
select ('28950000-0000-0000-0000-000000000' || k)::uuid, '28950000-0000-0000-0000-00000000000a', '28950000-0000-0000-0000-0000000001fa', date_trunc('month', now())::date + (n || ' month')::interval, 'Submitted', '28950000-0000-0000-0000-0000000000a7'
  from (values ('141', 1), ('149', 2)) v(k, n);
insert into imprest_float_changes (id, org_id, float_id, proposed_amount, proposed_by)
select ('28950000-0000-0000-0000-000000000' || k)::uuid, '28950000-0000-0000-0000-00000000000a', ('28950000-0000-0000-0000-0000000001' || fl)::uuid, 50, '28950000-0000-0000-0000-0000000000a7'
  from (values ('151', 'fa'), ('159', 'fb')) v(k, fl);
insert into subcontract_certificates (id, org_id, procurement_id, po_id, project_id, work_order_id, vendor_company_id, currency,
                                      period_start, period_end, prepared_by, status, gross, backcharge_total, net)
select ('28950000-0000-0000-0000-000000000' || k)::uuid, '28950000-0000-0000-0000-00000000000a', '28950000-0000-0000-0000-0000000000f1', '28950000-0000-0000-0000-0000000001f0',
       '28950000-0000-0000-0000-0000000000d1', '28950000-0000-0000-0000-000000000031', '28950000-0000-0000-0000-0000000000c1', 'IDR',
       (date_trunc('month', now()) - (n || ' month')::interval)::date,
       (date_trunc('month', now()) - (n || ' month')::interval + interval '1 month -1 day')::date,
       '28950000-0000-0000-0000-0000000000a8', 'submitted', 100, 0, 100
  from (values ('161', 1), ('169', 2)) v(k, n);
insert into vendor_withholding_slips (id, org_id, vendor_id, slip_number, slip_date, tax_period, pph_type, currency, tax_base,
                                      withheld_amount, invoice_count, created_by, create_payload)
select ('28950000-0000-0000-0000-000000000' || k)::uuid, '28950000-0000-0000-0000-00000000000a', '28950000-0000-0000-0000-0000000000c1', 'BUPOT-' || k, current_date,
       date_trunc('month', now())::date, 'pph23', 'IDR', 1000, 20, 1, '28950000-0000-0000-0000-0000000000a2', '{}'
  from unnest(array['171','172','179']) k;
-- ERP-path customer invoices (the mirror shape the service role writes), authored by a5
insert into sales_invoices (id, org_id, project_id, customer_id, si_number, invoice_date, amount, tax_treatment, tax_amount, currency, status, erp_docstatus, author_user_id)
select ('28950000-0000-0000-0000-000000000' || k)::uuid, '28950000-0000-0000-0000-00000000000a', '28950000-0000-0000-0000-0000000000d1', '28950000-0000-0000-0000-0000000000c1',
       'SI-BO-' || k, current_date, 100, 'exclusive', 0, 'IDR', 'Draft', 0, '28950000-0000-0000-0000-0000000000a5'
  from unnest(array['181','182','189']) k;
insert into sales_invoice_authors (org_id, sales_invoice_id, user_id)
select '28950000-0000-0000-0000-00000000000a', ('28950000-0000-0000-0000-000000000' || k)::uuid, '28950000-0000-0000-0000-0000000000a5' from unnest(array['181','182','189']) k;
-- a paid advance (for the advance-return function) and an approved certificate (cancel from approved)
insert into expense_claims (id, org_id, title, claimant_id, status, currency, kind, amount)
values ('28950000-0000-0000-0000-00000000012a', '28950000-0000-0000-0000-00000000000a', 'advance', '28950000-0000-0000-0000-0000000000a7', 'Paid', 'IDR', 'advance', 100);
insert into subcontract_certificates (id, org_id, procurement_id, po_id, project_id, work_order_id, vendor_company_id, currency,
                                      period_start, period_end, prepared_by, status, gross, backcharge_total, net, approved_by, approved_at)
values ('28950000-0000-0000-0000-00000000016a', '28950000-0000-0000-0000-00000000000a', '28950000-0000-0000-0000-0000000000f1', '28950000-0000-0000-0000-0000000001f0', '28950000-0000-0000-0000-0000000000d1',
        '28950000-0000-0000-0000-000000000031', '28950000-0000-0000-0000-0000000000c1', 'IDR',
        (date_trunc('month', now()) - interval '3 month')::date, (date_trunc('month', now()) - interval '3 month' + interval '1 month -1 day')::date,
        '28950000-0000-0000-0000-0000000000a8', 'approved', 100, 0, 100, '28950000-0000-0000-0000-0000000000a6', now());
insert into external_command_outbox (id, org_id, domain, pmo_record_id, idempotency_key, external_tier, operation, state)
select ('28950000-0000-0000-0000-000000000' || k)::uuid, '28950000-0000-0000-0000-00000000000a', 'procurement', 'p-' || k, 'bo-held-' || k, 'odoo', 'create', 'held'
  from unnest(array['191','199']) k;
set local session_replication_role = origin;

-- run one statement as a user: 'ok', or the sqlstate and the refusal (the text before any colon)
create function pg_temp.err(p_user text, p_sql text) returns text language plpgsql as $$
declare m text;
begin
  perform set_config('request.jwt.claims', '{"sub":"28950000-0000-0000-0000-0000000000' || p_user || '","role":"authenticated"}', true);
  execute 'set local role authenticated';
  execute p_sql;
  execute 'reset role';
  return 'ok';
exception when others then
  get stacked diagnostics m = message_text;
  execute 'reset role';
  return sqlstate || ' ' || split_part(m, ':', 1);
end $$;
-- the same, as the table owner with the user's claims: reaches a table trigger the way a definer function's write does
create function pg_temp.err_owner(p_user text, p_sql text) returns text language plpgsql as $$
declare m text;
begin
  perform set_config('request.jwt.claims', '{"sub":"28950000-0000-0000-0000-0000000000' || p_user || '","role":"authenticated"}', true);
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics m = message_text;
  return sqlstate || ' ' || split_part(m, ':', 1);
end $$;
-- true when the refusal is not this rule's (the write may still fail on its own rules: then they decide, not 2895)
create function pg_temp.not_bo(p_result text) returns boolean language sql as $$
  select p_result not like '%the Billing Officer runs billing steps%' $$;
create function pg_temp.mutate(p_sig text, p_from text, p_to text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_sig::regprocedure);
begin
  if position(p_from in v) = 0 then raise exception 'mutation target not in %: %', p_sig, p_from; end if;
  execute replace(v, p_from, p_to);
end $$;
create function pg_temp.raise_sql(p_desc text) returns text language sql as $$
  select format($f$select public.create_native_sales_invoice('28950000-0000-0000-0000-0000000000d1', '28950000-0000-0000-0000-0000000000c1', '[{"item_code":"SVC","description":%s,"qty":1,"rate":1000}]'::jsonb)$f$,
                to_jsonb(p_desc)::text) $$;
create function pg_temp.inv(p_desc text) returns uuid language sql as $$
  select id from public.sales_invoices where native_lines @> jsonb_build_array(jsonb_build_object('description', p_desc)) $$;

-- the author (no key) raises the drafts the others approve
select is(pg_temp.err('a5', pg_temp.raise_sql('approve-bo')), 'ok', 'fixture: the author raises a draft');
select is(pg_temp.err('a5', pg_temp.raise_sql('approve-fo')), 'ok', 'fixture: a second draft');
select is(pg_temp.err('a5', pg_temp.raise_sql('approve-fm')), 'ok', 'fixture: a third draft');
select is(pg_temp.err('a5', pg_temp.raise_sql('approve-nk')), 'ok', 'fixture: a fourth draft');
select is(pg_temp.err('a5', pg_temp.raise_sql('approve-mut')), 'ok', 'fixture: a draft for the mutation section');
-- budget drafts by the Project Manager
select is(pg_temp.err('a8', $$insert into budget_versions (id, org_id, project_id, version, name, status) values
  ('28950000-0000-0000-0000-000000000b01','28950000-0000-0000-0000-00000000000a','28950000-0000-0000-0000-0000000000d2',1,'v1','Draft'),
  ('28950000-0000-0000-0000-000000000b02','28950000-0000-0000-0000-00000000000a','28950000-0000-0000-0000-0000000000d3',1,'v2','Draft'),
  ('28950000-0000-0000-0000-000000000b03','28950000-0000-0000-0000-00000000000a','28950000-0000-0000-0000-0000000000d4',1,'v3','Draft'),
  ('28950000-0000-0000-0000-000000000b09','28950000-0000-0000-0000-00000000000a','28950000-0000-0000-0000-0000000000d5',1,'v9','Draft')$$), 'ok', 'fixture: the Project Manager drafts four budgets');

-- AC-BO-001 raising stays open to the Billing Officer (#3022), and Finance approves what it raises
select is(pg_temp.err('a1', pg_temp.raise_sql('raised-by-bo')), 'ok', 'AC-BO-001 the Billing Officer still raises a customer invoice');
select is(pg_temp.err('a1', format('select public.transition_native_sales_invoice(%L, %L)', pg_temp.inv('raised-by-bo'), 'Unpaid')),
  '42501 the Billing Officer runs billing steps; Finance approves customer invoices', 'AC-BO-001 the Billing Officer cannot approve the invoice it raised');
select is(pg_temp.err('a2', format('select public.transition_native_sales_invoice(%L, %L)', pg_temp.inv('raised-by-bo'), 'Unpaid')), 'ok',
  'AC-BO-001 the Finance Officer approves it');

-- AC-BO-002 approve a customer invoice (the one approval helper behind PMO approve and both ERP submit paths)
select is(pg_temp.err('a1', format('select public.transition_native_sales_invoice(%L, %L)', pg_temp.inv('approve-bo'), 'Unpaid')),
  '42501 the Billing Officer runs billing steps; Finance approves customer invoices', 'AC-BO-002 the Billing Officer cannot approve a customer invoice');
select is(pg_temp.err('a2', format('select public.transition_native_sales_invoice(%L, %L)', pg_temp.inv('approve-fo'), 'Unpaid')), 'ok',
  'AC-BO-002 the Finance Officer still approves one');
select is(pg_temp.err('a3', format('select public.transition_native_sales_invoice(%L, %L)', pg_temp.inv('approve-fm'), 'Unpaid')), 'ok',
  'AC-BO-002 the Finance Manager still approves one');
select is(pg_temp.err('a5', format('select public.transition_native_sales_invoice(%L, %L)', pg_temp.inv('approve-nk'), 'Unpaid')),
  '42501 approver must differ from author (SoD)', 'AC-BO-002 the author still never approves their own');
select is(pg_temp.err('a4', format('select public.transition_native_sales_invoice(%L, %L)', pg_temp.inv('approve-nk'), 'Unpaid')), 'ok',
  'AC-BO-002 a Finance person with no job role still approves one');
select is(pg_temp.err('b1', format('select public.transition_native_sales_invoice(%L, %L)', pg_temp.inv('approve-bo'), 'Unpaid')),
  '42501 not authorized', 'AC-BO-002 another organisation''s Finance Officer is refused the invoice');

-- AC-BO-003 mark a purchase Paid
select is(pg_temp.err('a1', $$select public.transition_procurement('28950000-0000-0000-0000-0000000000f1', 'Paid')$$),
  '42501 the Billing Officer runs billing steps; Finance records payments', 'AC-BO-003 the Billing Officer cannot mark a purchase Paid');
select is((select status::text from procurements where id = '28950000-0000-0000-0000-0000000000f1'), 'Vendor Invoiced', 'AC-BO-003 the purchase stays unpaid');
select is(pg_temp.err('a2', $$select public.transition_procurement('28950000-0000-0000-0000-0000000000f2', 'Paid')$$), 'ok',
  'AC-BO-003 the Finance Officer still marks one Paid');
select is(pg_temp.err('a4', $$select public.transition_procurement('28950000-0000-0000-0000-0000000000f3', 'Paid')$$), 'ok',
  'AC-BO-003 a Finance person with no job role still marks one Paid');

-- AC-BO-004 record a supplier payment
select is(pg_temp.err('a1', $$select public.create_payment('28950000-0000-0000-0000-0000000000f4', null, 'PAY-BO-1', 'Scheduled', current_date, 1000)$$),
  '42501 the Billing Officer runs billing steps; Finance records payments', 'AC-BO-004 the Billing Officer cannot record a supplier payment');
select is(pg_temp.err('a3', $$select public.create_payment('28950000-0000-0000-0000-0000000000f4', null, 'PAY-BO-2', 'Scheduled', current_date, 1000)$$), 'ok',
  'AC-BO-004 the Finance Manager still records one');

-- AC-BO-005 approve a held bill's exception: the refusal sits on the approval row every approval path writes
select is(pg_temp.err_owner('a1', $$insert into bill_match_exceptions (invoice_id, org_id, approved_by, reason, match) values
  ('28950000-0000-0000-0000-000000000e01', '28950000-0000-0000-0000-00000000000a', '28950000-0000-0000-0000-0000000000a1', 'agreed', '{}')$$),
  '42501 the Billing Officer runs billing steps; Finance approves held bills', 'AC-BO-005 the Billing Officer cannot approve a held bill');
select is(pg_temp.err_owner('a2', $$insert into bill_match_exceptions (invoice_id, org_id, approved_by, reason, match) values
  ('28950000-0000-0000-0000-000000000e02', '28950000-0000-0000-0000-00000000000a', '28950000-0000-0000-0000-0000000000a2', 'agreed', '{}')$$), 'ok',
  'AC-BO-005 the Finance Officer still approves one');
select is(pg_temp.err('a1', $$select public.approve_bill_match_exception('28950000-0000-0000-0000-000000000e01', 'agreed')$$),
  'MH002 this bill is not held by the three-way match', 'AC-BO-005 the approval function itself still answers the Billing Officer by its own rules first');

-- AC-BO-006 activate or return a budget draft
select is(pg_temp.err('a1', $$select public.activate_budget_version('28950000-0000-0000-0000-000000000b01')$$),
  '42501 a Project Manager drafts a budget version; Finance, an Executive, an Admin or an Operational Manager activates it',
  'AC-BO-006 the Billing Officer cannot activate a budget');
select is(pg_temp.err('a1', $$select public.return_budget_version('28950000-0000-0000-0000-000000000b01', 'redo')$$) like '42501 %', true,
  'AC-BO-006 the Billing Officer cannot return a budget draft');
select is(pg_temp.err('a2', $$select public.activate_budget_version('28950000-0000-0000-0000-000000000b02')$$), 'ok',
  'AC-BO-006 the Finance Officer still activates one');
select is(pg_temp.err('a4', $$select public.activate_budget_version('28950000-0000-0000-0000-000000000b03')$$), 'ok',
  'AC-BO-006 a Finance person with no job role still activates one');

-- AC-BO-007 billing steps still run
select is(pg_temp.err('a1', format('select public.complete_work_order_step(%L, %L::date)', '28950000-0000-0000-0000-000000000041', (now() at time zone 'UTC')::date)), 'ok',
  'AC-BO-007 the Billing Officer still marks a billing step done');

-- AC-BO-008 nobody signed in (a service path) holds no key and is not refused
select set_config('request.jwt.claims', '{}', true);
select is((select public.actor_holds_job_role('billing_officer')), false, 'AC-BO-008 a service path with no signed-in user holds no billing officer key');

-- ── every other Finance decision (OD-SCOPE-3 amendment): refused for the key, kept for a Finance person with no key ──────────────
select is(pg_temp.err('a1', $$select public.transition_procurement('28950000-0000-0000-0000-000000000101', 'Approved', null)$$), '42501 the Billing Officer runs billing steps; Finance decides purchases', 'AC-BO-012 purchases: approve a purchase request (H1): the Billing Officer is refused');
select ok(pg_temp.not_bo(pg_temp.err('a4', $$select public.transition_procurement('28950000-0000-0000-0000-000000000103', 'Approved', null)$$)), 'AC-BO-012 purchases: approve a purchase request (H1): a Finance person with no job role is not refused by this rule');
select is(pg_temp.err('a1', $$select public.transition_procurement('28950000-0000-0000-0000-000000000102', 'Rejected', 'not needed')$$), '42501 the Billing Officer runs billing steps; Finance decides purchases', 'AC-BO-012 purchases: return a purchase request (H1): the Billing Officer is refused');
select is(pg_temp.err_owner('a1', $$update procurements set amount_approved_by_id = '28950000-0000-0000-0000-0000000000a1' where id = '28950000-0000-0000-0000-0000000000f8'$$), '42501 the Billing Officer runs billing steps; Finance approves purchase amounts', 'AC-BO-013 purchases: approve the billed amount (H1): the Billing Officer is refused');
select ok(pg_temp.not_bo(pg_temp.err_owner('a4', $$update procurements set amount_approved_by_id = '28950000-0000-0000-0000-0000000000a4' where id = '28950000-0000-0000-0000-0000000000f8'$$)), 'AC-BO-013 purchases: approve the billed amount (H1): a Finance person with no job role is not refused by this rule');
select is(pg_temp.err_owner('a1', $$update po_variations set status = 'Rejected', decided_by = '28950000-0000-0000-0000-0000000000a1' where id = '28950000-0000-0000-0000-000000000111'$$), '42501 the Billing Officer runs billing steps; Finance decides purchase variations', 'AC-BO-013 purchases: decide a purchase variation (H1): the Billing Officer is refused');
select ok(pg_temp.not_bo(pg_temp.err_owner('a4', $$update po_variations set status = 'Rejected', decided_by = '28950000-0000-0000-0000-0000000000a4' where id = '28950000-0000-0000-0000-000000000111'$$)), 'AC-BO-013 purchases: decide a purchase variation (H1): a Finance person with no job role is not refused by this rule');
select is(pg_temp.err_owner('a1', $$update expense_claims set status = 'Approved' where id = '28950000-0000-0000-0000-000000000121'$$), '42501 the Billing Officer runs billing steps; Finance approves and pays expense claims', 'AC-BO-014 expense claims: approve, return or pay (H2): the Billing Officer is refused');
select ok(pg_temp.not_bo(pg_temp.err_owner('a4', $$update expense_claims set status = 'Approved' where id = '28950000-0000-0000-0000-000000000121'$$)), 'AC-BO-014 expense claims: approve, return or pay (H2): a Finance person with no job role is not refused by this rule');
select is(pg_temp.err_owner('a1', $$update imprest_replenishments set status = 'Approved' where id = '28950000-0000-0000-0000-000000000131'$$), '42501 the Billing Officer runs billing steps; Finance approves and pays site cash', 'AC-BO-014 site cash: approve or pay a top-up (H2): the Billing Officer is refused');
select ok(pg_temp.not_bo(pg_temp.err_owner('a4', $$update imprest_replenishments set status = 'Approved' where id = '28950000-0000-0000-0000-000000000131'$$)), 'AC-BO-014 site cash: approve or pay a top-up (H2): a Finance person with no job role is not refused by this rule');
select is(pg_temp.err_owner('a1', $$update imprest_plans set status = 'Approved' where id = '28950000-0000-0000-0000-000000000141'$$), '42501 the Billing Officer runs billing steps; Finance decides site cash plans', 'AC-BO-014 site cash: decide a monthly plan (H2): the Billing Officer is refused');
select ok(pg_temp.not_bo(pg_temp.err_owner('a4', $$update imprest_plans set status = 'Approved' where id = '28950000-0000-0000-0000-000000000141'$$)), 'AC-BO-014 site cash: decide a monthly plan (H2): a Finance person with no job role is not refused by this rule');
select is(pg_temp.err_owner('a1', $$update imprest_float_changes set status = 'Approved' where id = '28950000-0000-0000-0000-000000000151'$$), '42501 the Billing Officer runs billing steps; Finance decides site cash floats', 'AC-BO-014 site cash: decide a float change (H2): the Billing Officer is refused');
select ok(pg_temp.not_bo(pg_temp.err_owner('a4', $$update imprest_float_changes set status = 'Approved' where id = '28950000-0000-0000-0000-000000000151'$$)), 'AC-BO-014 site cash: decide a float change (H2): a Finance person with no job role is not refused by this rule');
select is(pg_temp.err_owner('a1', $$update subcontract_certificates set status = 'approved' where id = '28950000-0000-0000-0000-000000000161'$$), '42501 the Billing Officer runs billing steps; Finance decides subcontract certificates', 'AC-BO-015 subcontract certificates: approve or return (H3): the Billing Officer is refused');
select ok(pg_temp.not_bo(pg_temp.err_owner('a4', $$update subcontract_certificates set status = 'approved' where id = '28950000-0000-0000-0000-000000000161'$$)), 'AC-BO-015 subcontract certificates: approve or return (H3): a Finance person with no job role is not refused by this rule');
select is(pg_temp.err_owner('a1', $$insert into journal_entries (org_id, kind, entry_date, memo, maker_id) values ('28950000-0000-0000-0000-00000000000a', 'fee', current_date, 'bo', '28950000-0000-0000-0000-0000000000a1')$$), '42501 the Billing Officer runs billing steps; Finance keeps the journals', 'AC-BO-015 journals: draft, submit, approve, return or reverse (H3): the Billing Officer is refused');
select ok(pg_temp.not_bo(pg_temp.err_owner('a4', $$insert into journal_entries (org_id, kind, entry_date, memo, maker_id) values ('28950000-0000-0000-0000-00000000000a', 'fee', current_date, 'fin', '28950000-0000-0000-0000-0000000000a4')$$)), 'AC-BO-015 journals: draft, submit, approve, return or reverse (H3): a Finance person with no job role is not refused by this rule');
select is(pg_temp.err_owner('a1', $$insert into incoming_payments (org_id, amount) values ('28950000-0000-0000-0000-00000000000a', 1)$$), '42501 the Billing Officer runs billing steps; Finance records customer receipts', 'AC-BO-017 customer receipts: record a receipt (M2, fail closed): the Billing Officer is refused');
select ok(pg_temp.not_bo(pg_temp.err_owner('a4', $$insert into incoming_payments (org_id, amount) values ('28950000-0000-0000-0000-00000000000a', 1)$$)), 'AC-BO-017 customer receipts: record a receipt (M2, fail closed): a Finance person with no job role is not refused by this rule');
select is(pg_temp.err_owner('a1', $$insert into incoming_payment_allocations (org_id, amount) values ('28950000-0000-0000-0000-00000000000a', 1)$$), '42501 the Billing Officer runs billing steps; Finance records customer receipts', 'AC-BO-017 customer receipts: apply or reverse a receipt, withholding included (M2): the Billing Officer is refused');
select ok(pg_temp.not_bo(pg_temp.err_owner('a4', $$insert into incoming_payment_allocations (org_id, amount) values ('28950000-0000-0000-0000-00000000000a', 1)$$)), 'AC-BO-017 customer receipts: apply or reverse a receipt, withholding included (M2): a Finance person with no job role is not refused by this rule');
select is(pg_temp.err_owner('a1', $$update procurement_invoices set voided_at = now(), voided_by = '28950000-0000-0000-0000-0000000000a1', void_reason = 'typo' where id = '28950000-0000-0000-0000-000000000e01'$$), '42501 the Billing Officer runs billing steps; Finance voids supplier bills', 'AC-BO-018 supplier side: void a supplier bill (M3): the Billing Officer is refused');
select ok(pg_temp.not_bo(pg_temp.err_owner('a4', $$update procurement_invoices set voided_at = now(), voided_by = '28950000-0000-0000-0000-0000000000a4', void_reason = 'typo' where id = '28950000-0000-0000-0000-000000000e01'$$)), 'AC-BO-018 supplier side: void a supplier bill (M3): a Finance person with no job role is not refused by this rule');
select is(pg_temp.err('a1', $$select public.void_vendor_withholding_slip('28950000-0000-0000-0000-000000000171', 1, 'typo')$$), '42501 the Billing Officer runs billing steps; Finance voids supplier withholding slips', 'AC-BO-018 supplier side: void a withholding slip (M3): the Billing Officer is refused');
select ok(pg_temp.not_bo(pg_temp.err('a4', $$select public.void_vendor_withholding_slip('28950000-0000-0000-0000-000000000172', 1, 'typo')$$)), 'AC-BO-018 supplier side: void a withholding slip (M3): a Finance person with no job role is not refused by this rule');
select is((select status::text from procurements where id = '28950000-0000-0000-0000-000000000101'), 'Requested', 'AC-BO-012 the request the Billing Officer tried stays waiting');

-- AC-BO-016 cancelling an approved customer invoice (M1); cancelling a draft stays open
select is(pg_temp.err('a1', format('select public.transition_native_sales_invoice(%L, %L)', pg_temp.inv('approve-fo'), 'Cancelled')),
  '42501 the Billing Officer runs billing steps; Finance cancels approved customer invoices', 'AC-BO-016 the Billing Officer cannot cancel an approved customer invoice');
select ok(pg_temp.not_bo(pg_temp.err('a3', format('select public.transition_native_sales_invoice(%L, %L)', pg_temp.inv('approve-fm'), 'Cancelled'))),
  'AC-BO-016 the Finance Manager is not refused by this rule');
select is(pg_temp.err('a1', pg_temp.raise_sql('bo-draft-cancel')), 'ok', 'AC-BO-016 fixture: the Billing Officer raises a draft');
select is(pg_temp.err('a1', format('select public.transition_native_sales_invoice(%L, %L)', pg_temp.inv('bo-draft-cancel'), 'Cancelled')), 'ok',
  'AC-BO-016 the Billing Officer still cancels its own draft');
select is(pg_temp.err('a1', format('select public.record_native_receipt(%L, 100, 100, 0, null, current_date)', pg_temp.inv('approve-fo'))),
  '42501 the Billing Officer runs billing steps; Finance records customer receipts',
  'AC-BO-017 the Billing Officer cannot record a receipt through the receipt function');

-- AC-BO-020 the ERP submit paths refuse the role through the shared helper, and Finance still approves what it raised there
select is(pg_temp.err('a1', $$select public.submit_sales_invoice('28950000-0000-0000-0000-000000000181')$$),
  '42501 the Billing Officer runs billing steps; Finance approves customer invoices', 'AC-BO-020 the Billing Officer cannot submit an ERP-path invoice');
select ok(pg_temp.not_bo(pg_temp.err('a4', $$select public.submit_sales_invoice('28950000-0000-0000-0000-000000000182')$$)),
  'AC-BO-020 a Finance person with no job role is not refused submitting one');
set local role service_role;
select throws_ok($$select public.grant_sales_invoice_submit_clearance('28950000-0000-0000-0000-000000000181', '28950000-0000-0000-0000-0000000000a1', '28950000-0000-0000-0000-0000000001e1')$$,
  '42501', 'the Billing Officer runs billing steps; Finance approves customer invoices', 'AC-BO-020 no ERP submit clearance for the Billing Officer');
select lives_ok($$select public.grant_sales_invoice_submit_clearance('28950000-0000-0000-0000-000000000181', '28950000-0000-0000-0000-0000000000a2', '28950000-0000-0000-0000-0000000001e2')$$,
  'AC-BO-020 the Finance Officer is cleared for the same invoice');
reset role;

-- AC-BO-021 another organisation's Finance Officer reaches none of the refused rows (each answer is the org gate's own)
select is(pg_temp.err('b1', $$select public.transition_procurement('28950000-0000-0000-0000-0000000000f5', 'Paid', null)$$), '42501 not authorized', 'AC-BO-021 cross-organisation: Paid is refused');
select is(pg_temp.err('b1', $$select public.create_payment('28950000-0000-0000-0000-0000000000f5', null, 'PAY-X', 'Scheduled', current_date, 1)$$), '42501 not authorized', 'AC-BO-021 cross-organisation: a supplier payment is refused');
select is(pg_temp.err('b1', $$select public.approve_bill_match_exception('28950000-0000-0000-0000-000000000e02', 'agreed')$$), 'P0002 invoice not found', 'AC-BO-021 cross-organisation: a held bill is refused');
select is(pg_temp.err('b1', $$select public.activate_budget_version('28950000-0000-0000-0000-000000000b09')$$), '42501 not authorized', 'AC-BO-021 cross-organisation: a budget activation is refused');
select is(pg_temp.err('b1', $$select public.transition_procurement('28950000-0000-0000-0000-000000000109', 'Approved', null)$$), '42501 not authorized', 'AC-BO-021 cross-organisation: a purchase approval is refused');
select is(pg_temp.err('b1', $$select public.transition_expense_claim('28950000-0000-0000-0000-000000000121', 'Approved', null, null)$$), '42501 not authorized', 'AC-BO-021 cross-organisation: an expense claim approval is refused');
select is(pg_temp.err('b1', $$select public.transition_imprest_replenishment('28950000-0000-0000-0000-000000000131', 'Approved', null, null)$$), 'P0002 replenishment not found', 'AC-BO-021 cross-organisation: a site cash top-up is refused');
select is(pg_temp.err('b1', $$select public.decide_po_variation('28950000-0000-0000-0000-000000000111', false, 'no')$$), 'P0002 variation not found', 'AC-BO-021 cross-organisation: a purchase variation is refused');
select is(pg_temp.err('b1', $$select public.approve_subcontract_certificate('28950000-0000-0000-0000-000000000161')$$), 'P0002 certificate not found', 'AC-BO-021 cross-organisation: a subcontract certificate is refused');
select is(pg_temp.err('b1', $$select public.void_vendor_withholding_slip('28950000-0000-0000-0000-000000000172', 1, 'typo')$$), 'P0002 P0002', 'AC-BO-021 cross-organisation: a withholding slip void is refused');
select is(pg_temp.err('b1', format('select public.transition_native_sales_invoice(%L, %L)', pg_temp.inv('approve-fo'), 'Cancelled')), '42501 not authorized', 'AC-BO-021 cross-organisation: an invoice cancel is refused');
select is(pg_temp.err('b1', format('select public.record_native_receipt(%L, 100, 100, 0, null, current_date)', pg_temp.inv('approve-fo'))), '42501 not authorized', 'AC-BO-021 cross-organisation: a customer receipt is refused');

-- AC-BO-023 a submitted or approved subcontract certificate is not cancelled or billed by the Billing Officer (H3)
select is(pg_temp.err_owner('a1', $$update subcontract_certificates set status = 'cancelled' where id = '28950000-0000-0000-0000-000000000169'$$),
  '42501 the Billing Officer runs billing steps; Finance decides subcontract certificates', 'AC-BO-023 the Billing Officer cannot cancel a submitted certificate');
select is(pg_temp.err_owner('a1', $$update subcontract_certificates set status = 'billed' where id = '28950000-0000-0000-0000-000000000169'$$),
  '42501 the Billing Officer runs billing steps; Finance decides subcontract certificates', 'AC-BO-023 the Billing Officer cannot bill a certificate');
select ok(pg_temp.not_bo(pg_temp.err_owner('a4', $$update subcontract_certificates set status = 'cancelled' where id = '28950000-0000-0000-0000-000000000169'$$)),
  'AC-BO-023 a Finance person with no job role is not refused by this rule');
-- AC-BO-024 recording cash returned against an expense advance (H2)
select is(pg_temp.err_owner('a1', $$insert into expense_advance_returns (org_id, advance_id, amount, recorded_by, returned_on)
  values ('28950000-0000-0000-0000-00000000000a', '28950000-0000-0000-0000-000000000129', 1, '28950000-0000-0000-0000-0000000000a1', current_date)$$),
  '42501 the Billing Officer runs billing steps; Finance settles expense advances', 'AC-BO-024 the Billing Officer cannot record an advance return');
select ok(pg_temp.not_bo(pg_temp.err_owner('a4', $$insert into expense_advance_returns (org_id, advance_id, amount, recorded_by, returned_on)
  values ('28950000-0000-0000-0000-00000000000a', '28950000-0000-0000-0000-000000000129', 1, '28950000-0000-0000-0000-0000000000a4', current_date)$$)),
  'AC-BO-024 a Finance person with no job role is not refused by this rule');
select is(pg_temp.err('a1', $$select public.record_expense_advance_return('28950000-0000-0000-0000-00000000012a', 1, 'r')$$),
  '42501 the Billing Officer runs billing steps; Finance settles expense advances', 'AC-BO-024 the advance-return function refuses the Billing Officer');
select ok(pg_temp.not_bo(pg_temp.err('a4', $$select public.record_expense_advance_return('28950000-0000-0000-0000-00000000012a', 1, 'r')$$)),
  'AC-BO-024 a Finance person with no job role is not refused by the function');
select is(pg_temp.err_owner('a1', $$update subcontract_certificates set status = 'cancelled' where id = '28950000-0000-0000-0000-00000000016a'$$),
  '42501 the Billing Officer runs billing steps; Finance decides subcontract certificates', 'AC-BO-023 the Billing Officer cannot cancel an approved certificate');
-- AC-BO-025 resolving a held accounting-system command (payment, receipt or invoice)
select is(pg_temp.err_owner('a1', $$update external_command_outbox set state = 'failed' where id = '28950000-0000-0000-0000-000000000191'$$),
  '42501 the Billing Officer runs billing steps; Finance resolves held accounting-system commands', 'AC-BO-025 the Billing Officer cannot release a held command');
select ok(pg_temp.not_bo(pg_temp.err_owner('a4', $$update external_command_outbox set state = 'failed' where id = '28950000-0000-0000-0000-000000000191'$$)),
  'AC-BO-025 a Finance person with no job role is not refused by this rule');
select ok(pg_temp.not_bo(pg_temp.err_owner('a1', $$update external_command_outbox set state = 'failed' where id = '28950000-0000-0000-0000-000000000199' and false$$)),
  'AC-BO-025 fixture: no row, no refusal');
-- AC-BO-026 the ERP dispatch's stored-actor test: held key only
select is(public.billing_officer_key_held('28950000-0000-0000-0000-0000000000a1'), true, 'AC-BO-026 the Billing Officer holds the key');
select is(public.billing_officer_key_held('28950000-0000-0000-0000-0000000000a4'), false, 'AC-BO-026 a Finance person with no job role does not');
select is(public.billing_officer_key_held('28950000-0000-0000-0000-0000000000a2'), false, 'AC-BO-026 the Finance Officer does not');
select is(pg_temp.err('a1', $$select public.billing_officer_key_held('28950000-0000-0000-0000-0000000000a1')$$), '42501 permission denied for function billing_officer_key_held',
  'AC-BO-026 a signed-in person cannot ask it about anyone');

-- AC-BO-022 the approval routes never name a Billing Officer (L1)
select is(pg_temp.err('a5', pg_temp.raise_sql('route-check')), 'ok', 'AC-BO-022 fixture: a draft waiting for approval');
create function pg_temp.route_names_bo() returns boolean language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claims', '{"sub":"28950000-0000-0000-0000-0000000000a2","role":"authenticated"}', true);
  r := public.get_invoice_approval_route(pg_temp.inv('route-check'));
  if r->>'route_kind' <> 'named' then raise exception 'route fixture: %', r; end if;
  return r->'approvers' @> '[{"id":"28950000-0000-0000-0000-0000000000a1"}]';
end $$;
create function pg_temp.default_names_bo() returns boolean language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"sub":"28950000-0000-0000-0000-0000000000a2","role":"authenticated"}', true);
  return '28950000-0000-0000-0000-0000000000a1'::uuid = any(public.purchase_default_approver_ids('28950000-0000-0000-0000-00000000000a',
           '28950000-0000-0000-0000-0000000001d6', null, '28950000-0000-0000-0000-0000000000a7'));
end $$;
select is(pg_temp.route_names_bo(), false, 'AC-BO-022 the invoice approval route does not name the Billing Officer');
select is(pg_temp.default_names_bo(), false, 'AC-BO-022 the default purchase approvers do not name the Billing Officer as project manager');


-- AC-BO-009 BREAK THE RULE: each arm removed, the Billing Officer gets through
select pg_temp.mutate('public.assert_sales_invoice_approver(uuid,uuid,uuid)', 'p.built_in_role = ''billing_officer''', 'false');
select is(pg_temp.err('a1', format('select public.transition_native_sales_invoice(%L, %L)', pg_temp.inv('approve-mut'), 'Unpaid')), 'ok',
  'AC-BO-009 approve: without the 2895 test the Billing Officer approves');
select pg_temp.mutate('public.budget_activator()', 'and not public.actor_holds_job_role(''billing_officer'')', '');
select is(pg_temp.err('a1', $$select public.activate_budget_version('28950000-0000-0000-0000-000000000b09')$$), 'ok',
  'AC-BO-009 activate: without the 2895 arm the Billing Officer activates');
select pg_temp.mutate('public.refuse_billing_officer()', 'if public.actor_holds_job_role(''billing_officer'') then', 'if false then');
select is(pg_temp.err('a1', $$select public.transition_procurement('28950000-0000-0000-0000-0000000000f9', 'Paid')$$), 'ok',
  'AC-BO-009 paid: without the 2895 refusal the Billing Officer marks Paid');
select is(pg_temp.err_owner('a1', $$insert into bill_match_exceptions (invoice_id, org_id, approved_by, reason, match) values
  ('28950000-0000-0000-0000-000000000e09', '28950000-0000-0000-0000-00000000000a', '28950000-0000-0000-0000-0000000000a1', 'agreed', '{}')$$), 'ok',
  'AC-BO-009 bill match: without the 2895 refusal the Billing Officer approves a held bill');
-- each trigger is the only thing wiring the refusal to its table: dropping it lets the write through with the refusal restored
select pg_temp.mutate('public.refuse_billing_officer()', 'if false then', 'if public.actor_holds_job_role(''billing_officer'') then');
drop trigger payments_refuse_billing_officer on public.payments;
select is(pg_temp.err('a1', $$select public.create_payment('28950000-0000-0000-0000-0000000000f4', null, 'PAY-BO-9', 'Scheduled', current_date, 1000)$$), 'ok',
  'AC-BO-009 payment: without the 2895 trigger the Billing Officer records a supplier payment');
drop trigger procurements_refuse_billing_officer_paid on public.procurements;
select is(pg_temp.err('a1', $$select public.transition_procurement('28950000-0000-0000-0000-0000000000f8', 'Paid')$$), 'ok',
  'AC-BO-009 paid: without the 2895 trigger the Billing Officer marks Paid');
drop trigger bill_match_exceptions_refuse_billing_officer on public.bill_match_exceptions;
select is(pg_temp.err_owner('a1', $$insert into bill_match_exceptions (invoice_id, org_id, approved_by, reason, match) values
  ('28950000-0000-0000-0000-000000000e01', '28950000-0000-0000-0000-00000000000a', '28950000-0000-0000-0000-0000000000a1', 'agreed', '{}')$$), 'ok',
  'AC-BO-009 bill match: without the 2895 trigger the Billing Officer approves a held bill');

-- AC-BO-019 BREAK THE RULE: each OD-SCOPE-3 trigger dropped, the Billing Officer gets through
drop trigger a000_procurements_refuse_billing_officer_decide on public.procurements;
select ok(pg_temp.not_bo(pg_temp.err('a1', $$select public.transition_procurement('28950000-0000-0000-0000-000000000109', 'Approved', null)$$)), 'AC-BO-019 purchases: approve a purchase request (H1): without its 2895 trigger the Billing Officer is not refused');
drop trigger a000_procurements_refuse_billing_officer_amount on public.procurements;
select ok(pg_temp.not_bo(pg_temp.err_owner('a1', $$update procurements set amount_approved_by_id = '28950000-0000-0000-0000-0000000000a1' where id = '28950000-0000-0000-0000-0000000000f9'$$)), 'AC-BO-019 purchases: approve the billed amount (H1): without its 2895 trigger the Billing Officer is not refused');
drop trigger a000_po_variations_refuse_billing_officer on public.po_variations;
select ok(pg_temp.not_bo(pg_temp.err_owner('a1', $$update po_variations set status = 'Rejected', decided_by = '28950000-0000-0000-0000-0000000000a1' where id = '28950000-0000-0000-0000-000000000119'$$)), 'AC-BO-019 purchases: decide a purchase variation (H1): without its 2895 trigger the Billing Officer is not refused');
drop trigger a000_expense_claims_refuse_billing_officer on public.expense_claims;
select ok(pg_temp.not_bo(pg_temp.err_owner('a1', $$update expense_claims set status = 'Paid' where id = '28950000-0000-0000-0000-000000000129'$$)), 'AC-BO-019 expense claims: approve, return or pay (H2): without its 2895 trigger the Billing Officer is not refused');
drop trigger a000_imprest_replenishments_refuse_billing_officer on public.imprest_replenishments;
select ok(pg_temp.not_bo(pg_temp.err_owner('a1', $$update imprest_replenishments set status = 'Approved' where id = '28950000-0000-0000-0000-000000000139'$$)), 'AC-BO-019 site cash: approve or pay a top-up (H2): without its 2895 trigger the Billing Officer is not refused');
drop trigger a000_imprest_plans_refuse_billing_officer on public.imprest_plans;
select ok(pg_temp.not_bo(pg_temp.err_owner('a1', $$update imprest_plans set status = 'Rejected' where id = '28950000-0000-0000-0000-000000000149'$$)), 'AC-BO-019 site cash: decide a monthly plan (H2): without its 2895 trigger the Billing Officer is not refused');
drop trigger a000_imprest_float_changes_refuse_billing_officer on public.imprest_float_changes;
select ok(pg_temp.not_bo(pg_temp.err_owner('a1', $$update imprest_float_changes set status = 'Rejected' where id = '28950000-0000-0000-0000-000000000159'$$)), 'AC-BO-019 site cash: decide a float change (H2): without its 2895 trigger the Billing Officer is not refused');
drop trigger a000_subcontract_certificates_refuse_billing_officer on public.subcontract_certificates;
select ok(pg_temp.not_bo(pg_temp.err_owner('a1', $$update subcontract_certificates set status = 'returned' where id = '28950000-0000-0000-0000-000000000169'$$)), 'AC-BO-019 subcontract certificates: approve or return (H3): without its 2895 trigger the Billing Officer is not refused');
drop trigger a000_journal_entries_refuse_billing_officer on public.journal_entries;
select ok(pg_temp.not_bo(pg_temp.err_owner('a1', $$insert into journal_entries (org_id, kind, entry_date, memo, maker_id) values ('28950000-0000-0000-0000-00000000000a', 'fee', current_date, 'mut', '28950000-0000-0000-0000-0000000000a1')$$)), 'AC-BO-019 journals: draft, submit, approve, return or reverse (H3): without its 2895 trigger the Billing Officer is not refused');
drop trigger a000_incoming_payments_refuse_billing_officer on public.incoming_payments;
select ok(pg_temp.not_bo(pg_temp.err_owner('a1', $$insert into incoming_payments (org_id, amount) values ('28950000-0000-0000-0000-00000000000a', 1)$$)), 'AC-BO-019 customer receipts: record a receipt (M2, fail closed): without its 2895 trigger the Billing Officer is not refused');
drop trigger a000_incoming_payment_allocations_refuse_billing_officer on public.incoming_payment_allocations;
select ok(pg_temp.not_bo(pg_temp.err_owner('a1', $$insert into incoming_payment_allocations (org_id, amount) values ('28950000-0000-0000-0000-00000000000a', 1)$$)), 'AC-BO-019 customer receipts: apply or reverse a receipt, withholding included (M2): without its 2895 trigger the Billing Officer is not refused');
drop trigger a000_procurement_invoices_refuse_billing_officer_void on public.procurement_invoices;
select ok(pg_temp.not_bo(pg_temp.err_owner('a1', $$update procurement_invoices set voided_at = now(), voided_by = '28950000-0000-0000-0000-0000000000a1', void_reason = 'typo' where id = '28950000-0000-0000-0000-000000000e09'$$)), 'AC-BO-019 supplier side: void a supplier bill (M3): without its 2895 trigger the Billing Officer is not refused');
drop trigger a000_vendor_withholding_slips_refuse_billing_officer_void on public.vendor_withholding_slips;
select ok(pg_temp.not_bo(pg_temp.err('a1', $$select public.void_vendor_withholding_slip('28950000-0000-0000-0000-000000000179', 1, 'typo')$$)), 'AC-BO-019 supplier side: void a withholding slip (M3): without its 2895 trigger the Billing Officer is not refused');
select pg_temp.mutate('public.get_invoice_approval_route(uuid)', 'and p.built_in_role is distinct from ''billing_officer''', '');
select is(pg_temp.route_names_bo(), true, 'AC-BO-019 invoice route: without the 2895 filter the route names the Billing Officer');
select pg_temp.mutate('public.purchase_default_approver_ids(uuid,uuid,uuid,uuid)', 'and pf.built_in_role is distinct from ''billing_officer''', '');
select is(pg_temp.default_names_bo(), true, 'AC-BO-019 purchase route: without the 2895 filter the defaults name the Billing Officer');
drop trigger a000_sales_invoices_refuse_billing_officer_cancel on public.sales_invoices;
select ok(pg_temp.not_bo(pg_temp.err('a1', format('select public.transition_native_sales_invoice(%L, %L)', pg_temp.inv('approve-fo'), 'Cancelled'))),
  'AC-BO-019 invoice cancel: without its 2895 trigger the Billing Officer is not refused');

drop trigger a000_expense_advance_returns_refuse_billing_officer on public.expense_advance_returns;
select ok(pg_temp.not_bo(pg_temp.err_owner('a1', $$insert into expense_advance_returns (org_id, advance_id, amount, recorded_by, returned_on)
  values ('28950000-0000-0000-0000-00000000000a', '28950000-0000-0000-0000-000000000121', 1, '28950000-0000-0000-0000-0000000000a1', current_date)$$)),
  'AC-BO-019 advance return: without its 2895 trigger the Billing Officer is not refused');
drop trigger a000_external_command_outbox_refuse_billing_officer_held on public.external_command_outbox;
select is(pg_temp.err_owner('a1', $$update external_command_outbox set state = 'failed' where id = '28950000-0000-0000-0000-000000000199'$$), 'ok',
  'AC-BO-019 held command: without its 2895 trigger the Billing Officer releases it');
select pg_temp.mutate('public.billing_officer_key_held(uuid)', 'p.built_in_role = ''billing_officer''', 'true');
select is(public.billing_officer_key_held('28950000-0000-0000-0000-0000000000a4'), true,
  'AC-BO-019 stored-actor test: without the held-key arm a Finance person with no key counts as a Billing Officer');
select * from finish();
rollback;
