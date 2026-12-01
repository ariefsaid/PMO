-- 2954_pa_capture_vendor_invoice.test.sql — the Project Administrator records a supplier bill through the one-step capture (#1409).
-- Migration under test: 2954_pa_capture_vendor_invoice.sql (capture_vendor_invoice records the bill before the step for this role).
-- MUTATION NOTES: make mut:pa_bill_first false (step before bill for everyone) -> tests 1-3,5 red (PA_INVOICED_NEEDS_BILL);
--   make v_bill_first always true -> the manager tests red (a manager could capture);
--   drop the mut:pa_active line -> 0173 AC-AMG-001 red (the inner functions also gate, so the case below stays green);
--   drop the mut:pa_trailing_step line -> the Cancelled-purchase tests red (a bill lands on a cancelled purchase).
begin;
create extension if not exists pgtap;
select no_plan();

insert into organizations (id, name, default_currency, built_in_roles_enabled) values
 ('29540000-0000-0000-0000-00000000000a', 'Capture org', 'IDR', true);
insert into auth.users (id, email) values
 ('29540000-0000-0000-0000-0000000000a1', 'cvi-pa@example.com'),
 ('29540000-0000-0000-0000-0000000000a2', 'cvi-pm@example.com'),
 ('29540000-0000-0000-0000-0000000000a3', 'cvi-fin@example.com'),
 ('29540000-0000-0000-0000-0000000000a4', 'cvi-eng@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
 ('29540000-0000-0000-0000-0000000000a1', '29540000-0000-0000-0000-00000000000a', 'Project admin', 'cvi-pa@example.com', 'Engineer', 'active', 'project_administrator'),
 ('29540000-0000-0000-0000-0000000000a2', '29540000-0000-0000-0000-00000000000a', 'Manager', 'cvi-pm@example.com', 'Project Manager', 'active', null),
 ('29540000-0000-0000-0000-0000000000a3', '29540000-0000-0000-0000-00000000000a', 'Finance', 'cvi-fin@example.com', 'Finance', 'active', null),
 ('29540000-0000-0000-0000-0000000000a4', '29540000-0000-0000-0000-00000000000a', 'Engineer', 'cvi-eng@example.com', 'Engineer', 'active', 'engineer');
insert into projects (id, org_id, name, status) values
 ('29540000-0000-0000-0000-000000000081', '29540000-0000-0000-0000-00000000000a', 'Site', 'Ongoing Project');
insert into companies (id, org_id, name, type) values
 ('29540000-0000-0000-0000-0000000000d1', '29540000-0000-0000-0000-00000000000a', 'Supplier', 'Vendor');
-- Approved project purchases raised by the manager, goods received.
insert into procurements (id, org_id, project_id, title, status, currency, requested_by_id, vendor_id, approved_by_id, approved_total_value, total_value, pr_number)
select ('29540000-0000-0000-0000-0000000000c' || n)::uuid, '29540000-0000-0000-0000-00000000000a', '29540000-0000-0000-0000-000000000081',
       'Received ' || n, 'Received', 'IDR', '29540000-0000-0000-0000-0000000000a2', '29540000-0000-0000-0000-0000000000d1',
       '29540000-0000-0000-0000-0000000000a3', 1000, 1000, 'PR-CVI-' || n
  from generate_series(1, 7) n;
update procurements set status = 'Cancelled' where id = '29540000-0000-0000-0000-0000000000c6';

create function pg_temp.act(p text) returns void language sql as $$ select set_config('request.jwt.claims', json_build_object('sub', '29540000-0000-0000-0000-0000000000' || p, 'role', 'authenticated')::text, true) $$;
grant execute on function pg_temp.act(text) to authenticated;
set local role authenticated;

-- AC-PAR-013 the Project Administrator records the supplier bill in one step (the journey's last step)
select pg_temp.act('a1');
select lives_ok($$ select capture_vendor_invoice('29540000-0000-0000-0000-0000000000c1', 'Received', current_date, 'INV-CVI-1', 1000, 'Bill from site office', 'exclusive', 0) $$,
  'AC-PAR-013 the Project Administrator records a supplier bill on an approved project purchase');
select is((select status::text from procurements where id = '29540000-0000-0000-0000-0000000000c1'), 'Vendor Invoiced', 'AC-PAR-013 the purchase is now invoiced');
select is((select count(*)::int from procurement_invoices where procurement_id = '29540000-0000-0000-0000-0000000000c1'), 1, 'AC-PAR-013 exactly one bill is recorded');
select is((select notes from procurement_status_events where procurement_id = '29540000-0000-0000-0000-0000000000c1' and to_status = 'Vendor Invoiced'),
  'Bill from site office', 'AC-PAR-013 the note the person typed is kept on the invoiced step');
-- A cancelled purchase takes no bill: the step after the bill still runs and refuses it.
select throws_ok($$ select capture_vendor_invoice('29540000-0000-0000-0000-0000000000c6', 'Received', current_date, 'INV-CVI-6', 1000, null, 'exclusive', 0) $$, 'P0001', null,
  'AC-PAR-013 the Project Administrator cannot record a bill on a cancelled purchase');
select is((select count(*)::int from procurement_invoices where procurement_id = '29540000-0000-0000-0000-0000000000c6'), 0,
  'AC-PAR-013 the refused capture on a cancelled purchase leaves no bill');
-- The guard is unchanged: the step alone, with no bill, is still refused.
select throws_ok($$ select transition_procurement('29540000-0000-0000-0000-0000000000c2', 'Vendor Invoiced') $$, '23514',
  'PA_INVOICED_NEEDS_BILL: record the supplier invoice before marking it invoiced', 'AC-PAR-013 the step with no bill is still refused');
-- The bill recorder still cannot pay it.
select throws_ok($$ select transition_procurement('29540000-0000-0000-0000-0000000000c1', 'Paid') $$, '42501', 'PA_PAYS_OWN_BILL: you recorded this supplier bill',
  'AC-PAR-013 the Project Administrator cannot pay the bill it recorded');

-- Who may capture is unchanged: Finance may, a manager and an Engineer job role may not (and leave no bill behind).
select pg_temp.act('a3');
select lives_ok($$ select capture_vendor_invoice('29540000-0000-0000-0000-0000000000c3', 'Received', current_date, 'INV-CVI-3', 1000, null, 'exclusive', 0) $$,
  'AC-PAR-013 Finance still records a supplier bill in one step');
select pg_temp.act('a2');
select throws_ok($$ select capture_vendor_invoice('29540000-0000-0000-0000-0000000000c4', 'Received', current_date, 'INV-CVI-4', 1000, null, 'exclusive', 0) $$, '42501', null,
  'AC-PAR-013 a manager still cannot use the one-step capture');
select pg_temp.act('a4');
select throws_ok($$ select capture_vendor_invoice('29540000-0000-0000-0000-0000000000c5', 'Received', current_date, 'INV-CVI-5', 1000, null, 'exclusive', 0) $$, '42501', null,
  'AC-PAR-013 an Engineer job role cannot use the one-step capture');
-- An offboarded Project Administrator is refused, with the active-member message, and leaves no bill.
reset role;
update profiles set status = 'disabled' where id = '29540000-0000-0000-0000-0000000000a1';
set local role authenticated;
select pg_temp.act('a1');
select throws_ok($$ select capture_vendor_invoice('29540000-0000-0000-0000-0000000000c7', 'Received', current_date, 'INV-CVI-7', 1000, null, 'exclusive', 0) $$, '42501',
  'your account is not an active member of this organisation, so it cannot write — an offboarded or suspended account is refused even while its session token is still valid',
  'AC-PAR-019 an inactive Project Administrator cannot record a supplier bill');
reset role;
select is((select count(*)::int from procurement_invoices where procurement_id in ('29540000-0000-0000-0000-0000000000c4', '29540000-0000-0000-0000-0000000000c5', '29540000-0000-0000-0000-0000000000c7')), 0,
  'AC-PAR-013 a refused capture leaves no bill');

select * from finish();
rollback;
