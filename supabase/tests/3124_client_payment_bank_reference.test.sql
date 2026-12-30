-- 3124_client_payment_bank_reference.test.sql — #3864: both PMO receipt writers take an optional bank reference.
-- Migration under test: 3124_client_payment_bank_reference.sql.
-- A call with a reference stores it (trimmed, blank = none) and posts the same amounts and allocations as a call without one.
-- More than 64 characters is refused with its own code. Every refusal the writers already had still holds. The old overloads are gone.
-- NOT RUN when written: the build ran no database test. The test box runs it.
begin;
create extension if not exists pgtap;
select plan(24);

create function pg_temp.act_as(p_uid uuid) returns void language sql as
  $$ select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true) $$;
create function pg_temp.err(p_sql text) returns text language plpgsql as $$
declare d text;
begin
  execute p_sql;
  return 'no-error';
exception when others then
  get stacked diagnostics d = pg_exception_detail;
  return sqlstate || ':' || coalesce(d, '');
end $$;

insert into organizations (id, name, default_currency, built_in_roles_enabled) values
  ('31240000-0000-0000-0000-000000000001', 'BR Org', 'IDR', true);
insert into auth.users (id, email) values
  ('31240000-0000-0000-0000-0000000000a1', 'br-fin@example.com'),
  ('31240000-0000-0000-0000-0000000000a2', 'br-eng@example.com'),
  ('31240000-0000-0000-0000-0000000000a3', 'br-bo@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('31240000-0000-0000-0000-0000000000a1', '31240000-0000-0000-0000-000000000001', 'BR Fin', 'br-fin@example.com', 'Finance', 'active', null),
  ('31240000-0000-0000-0000-0000000000a2', '31240000-0000-0000-0000-000000000001', 'BR Eng', 'br-eng@example.com', 'Engineer', 'active', null),
  ('31240000-0000-0000-0000-0000000000a3', '31240000-0000-0000-0000-000000000001', 'BR Billing', 'br-bo@example.com', 'Finance', 'active', 'billing_officer');
insert into companies (id, org_id, name, type) values
  ('31240000-0000-0000-0000-0000000000c9', '31240000-0000-0000-0000-000000000001', 'BR Client', 'Client');
insert into public.sales_invoices (id, org_id, customer_id, invoice_date, amount, tax_treatment, tax_amount, currency,
                                   status, pmo_native, native_lines, erp_outstanding_amount) values
  ('31240000-0000-0000-0000-0000000000e1', '31240000-0000-0000-0000-000000000001', '31240000-0000-0000-0000-0000000000c9', '2026-07-01', 100, 'inclusive', 0, 'IDR', 'Unpaid', true, '[{"d":"I1"}]'::jsonb, 100),
  ('31240000-0000-0000-0000-0000000000e2', '31240000-0000-0000-0000-000000000001', '31240000-0000-0000-0000-0000000000c9', '2026-07-01', 100, 'inclusive', 0, 'IDR', 'Unpaid', true, '[{"d":"I2"}]'::jsonb, 100),
  ('31240000-0000-0000-0000-0000000000e3', '31240000-0000-0000-0000-000000000001', '31240000-0000-0000-0000-0000000000c9', '2026-07-01', 100, 'inclusive', 0, 'IDR', 'Unpaid', true, '[{"d":"I3"}]'::jsonb, 100),
  ('31240000-0000-0000-0000-0000000000e4', '31240000-0000-0000-0000-000000000001', '31240000-0000-0000-0000-0000000000c9', '2026-07-01', 100, 'inclusive', 0, 'IDR', 'Unpaid', true, '[{"d":"I4"}]'::jsonb, 100),
  ('31240000-0000-0000-0000-0000000000e5', '31240000-0000-0000-0000-000000000001', '31240000-0000-0000-0000-0000000000c9', '2026-07-01', 100, 'inclusive', 0, 'IDR', 'Unpaid', true, '[{"d":"I5"}]'::jsonb, 100);

-- ── the old signatures are gone ─────────────────────────────────────────────────────────────────────────────
select ok(to_regprocedure('public.record_native_receipt(uuid,numeric,numeric,numeric,text,date)') is null,
  'AC-3864 the six-argument record_native_receipt is no longer callable');                                                      -- 1
select ok(to_regprocedure('public.record_native_on_account_receipt(uuid,numeric,numeric,numeric,text,date,uuid)') is null,
  'AC-3864 the seven-argument record_native_on_account_receipt is no longer callable');                                         -- 2
select ok(not has_function_privilege('anon', 'public.record_native_receipt(uuid,numeric,numeric,numeric,text,date,text)', 'execute')
      and not has_function_privilege('anon', 'public.record_native_on_account_receipt(uuid,numeric,numeric,numeric,text,date,uuid,text)', 'execute')
      and has_function_privilege('authenticated', 'public.record_native_receipt(uuid,numeric,numeric,numeric,text,date,text)', 'execute')
      and has_function_privilege('authenticated', 'public.record_native_on_account_receipt(uuid,numeric,numeric,numeric,text,date,uuid,text)', 'execute'),
  'AC-3864 the new signatures keep their grants: signed-in members yes, anon no');                                              -- 3

set local role authenticated;
select pg_temp.act_as('31240000-0000-0000-0000-0000000000a1');

-- ── a receipt against an invoice ───────────────────────────────────────────────────────────────────────────
select lives_ok($$ select public.record_native_receipt('31240000-0000-0000-0000-0000000000e1', 100, 100, 0, null, '2026-07-05', '  TRF-20260705-0457  ') $$,
  'AC-3864 Finance records an invoice receipt with a bank reference');                                                          -- 4
select lives_ok($$ select public.record_native_receipt('31240000-0000-0000-0000-0000000000e2', 100, 100, 0, null, '2026-07-05') $$,
  'AC-3864 …and a call without the argument still works');                                                                      -- 5
select is((select reference_number from public.incoming_payments where sales_invoice_id = '31240000-0000-0000-0000-0000000000e1'),
  'TRF-20260705-0457', 'AC-3864 the reference is stored trimmed');                                                              -- 6
select is((select reference_number from public.incoming_payments where sales_invoice_id = '31240000-0000-0000-0000-0000000000e2'),
  null, 'AC-3864 a call without a reference stores none');                                                                      -- 7
select is((select row(amount, received_amount, withheld_amount, status, currency)::text from public.incoming_payments where sales_invoice_id = '31240000-0000-0000-0000-0000000000e1'),
  (select row(amount, received_amount, withheld_amount, status, currency)::text from public.incoming_payments where sales_invoice_id = '31240000-0000-0000-0000-0000000000e2'),
  'AC-3864 the amounts of a receipt with a reference equal those of one without');                                              -- 8
select is((select row(a.amount, a.cash_amount, a.withheld_amount, a.currency)::text from public.incoming_payment_allocations a where a.sales_invoice_id = '31240000-0000-0000-0000-0000000000e1'),
  (select row(a.amount, a.cash_amount, a.withheld_amount, a.currency)::text from public.incoming_payment_allocations a where a.sales_invoice_id = '31240000-0000-0000-0000-0000000000e2'),
  'AC-3864 …and so do the allocations');                                                                                        -- 9
select is((select (si1.erp_outstanding_amount, si1.status)::text from public.sales_invoices si1 where si1.id = '31240000-0000-0000-0000-0000000000e1'),
  (select (si2.erp_outstanding_amount, si2.status)::text from public.sales_invoices si2 where si2.id = '31240000-0000-0000-0000-0000000000e2'),
  'AC-3864 …and the restated invoice balance and status');                                                                      -- 10
select lives_ok($$ select public.record_native_receipt('31240000-0000-0000-0000-0000000000e3', 100, 100, 0, null, '2026-07-05', repeat('x', 64)) $$,
  'AC-3864 a reference of exactly 64 characters is accepted');                                                                  -- 11
select is(pg_temp.err($$ select public.record_native_receipt('31240000-0000-0000-0000-0000000000e4', 100, 100, 0, null, '2026-07-05', repeat('x', 65)) $$),
  '23514:reference-too-long', 'AC-3864 a reference of 65 characters is refused with its code');                                 -- 12
select is((select count(*)::int from public.incoming_payments where sales_invoice_id = '31240000-0000-0000-0000-0000000000e4'), 0,
  'AC-3864 …and nothing is written');                                                                                           -- 13

-- ── a receipt on account ───────────────────────────────────────────────────────────────────────────────────
select is(public.record_native_on_account_receipt('31240000-0000-0000-0000-0000000000c9', 80, null, null, null, '2026-07-05',
                                                  '31240000-0000-0000-0000-0000000000f1', 'TRF-0001'),
  '31240000-0000-0000-0000-0000000000f1'::uuid, 'AC-3864 Finance records an on-account receipt with a bank reference');          -- 14
select is((select row(reference_number, amount, received_amount, withheld_amount, sales_invoice_id is null)::text
             from public.incoming_payments where id = '31240000-0000-0000-0000-0000000000f1'),
  row('TRF-0001'::text, 80.00::numeric(14,2), 80.00::numeric(14,2), 0.00::numeric(14,2), true)::text,
  'AC-3864 …stored with the same amounts as a call without the argument');                                                      -- 15
select is(public.record_native_on_account_receipt('31240000-0000-0000-0000-0000000000c9', 80, null, null, null, '2026-07-05',
                                                  '31240000-0000-0000-0000-0000000000f1', 'TRF-0001'),
  '31240000-0000-0000-0000-0000000000f1'::uuid, 'AC-3864 replaying the same id, payload and reference returns the receipt');      -- 16
select is(pg_temp.err($$ select public.record_native_on_account_receipt('31240000-0000-0000-0000-0000000000c9', 80, null, null, null, '2026-07-05', '31240000-0000-0000-0000-0000000000f1', 'TRF-0002') $$),
  'P0001:request-id-reused', 'AC-3864 the same id with another reference is refused as a reused id');                           -- 17
select is(pg_temp.err($$ select public.record_native_on_account_receipt('31240000-0000-0000-0000-0000000000c9', 80, null, null, null, '2026-07-05', '31240000-0000-0000-0000-0000000000f2', repeat('y', 65)) $$),
  '23514:reference-too-long', 'AC-3864 on account too, 65 characters are refused with the code');                               -- 18
select is(public.record_native_on_account_receipt('31240000-0000-0000-0000-0000000000c9', 10, null, null, null, '2026-07-05',
                                                  '31240000-0000-0000-0000-0000000000f3', '   '),
  '31240000-0000-0000-0000-0000000000f3'::uuid, 'AC-3864 a blank reference is accepted');                                        -- 19
select is((select reference_number from public.incoming_payments where id = '31240000-0000-0000-0000-0000000000f3'),
  null, 'AC-3864 …and stored as none');                                                                                         -- 20

-- ── refusals the writers already had ───────────────────────────────────────────────────────────────────────
select is(pg_temp.err($$ select public.record_native_receipt('31240000-0000-0000-0000-0000000000e5', 100, 100, 0, null, current_date + 3, 'REF') $$),
  '23514:payment-date-future', 'AC-3864 a future date is still refused');                                                       -- 21
select is(pg_temp.err($$ select public.record_native_receipt('31240000-0000-0000-0000-0000000000e5', 100, 90, 10, null, '2026-07-05', 'REF') $$),
  '23514:withholding-slip-missing', 'AC-3864 withheld tax without its slip is still refused');                                  -- 22
select pg_temp.act_as('31240000-0000-0000-0000-0000000000a3');
select is(pg_temp.err($$ select public.record_native_receipt('31240000-0000-0000-0000-0000000000e5', 100, 100, 0, null, '2026-07-05', 'REF') $$),
  '42501:billing-officer-steps-only', 'AC-3864 the Billing Officer is still refused (invoice receipt)');                        -- 23
select pg_temp.act_as('31240000-0000-0000-0000-0000000000a2');
select is(pg_temp.err($$ select public.record_native_on_account_receipt('31240000-0000-0000-0000-0000000000c9', 5, null, null, null, '2026-07-05', null, 'REF') $$),
  '42501:', 'AC-3864 an Engineer is still refused (on account)');                                                               -- 24

select * from finish();
rollback;
