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

select * from finish();
rollback;
