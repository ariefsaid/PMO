-- 2953_project_administrator_purchasing.test.sql — the Project Administrator: project purchasing, no approval rights (#1409).
-- Migration under test: 2953_project_administrator_purchasing.sql. Spec: docs/specs/project-administrator-role.spec.md.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   drop the mut:pa_orders line ............................ AC-PAR-003 the Project Administrator orders an approved project purchase
--   drop the mut:pa_invoice_pay branch ..................... AC-PAR-005 records the supplier invoice step / AC-PAR-006 pays
--   drop the mut:pa_needs_approval check ................... AC-PAR-014 cannot pay a purchase a manager ordered without approval
--   drop the mut:pa_bill_approved line ..................... AC-PAR-014 cannot record a bill on a purchase nobody approved
--   drop the mut:pa_receipt_approved check ................. AC-PAR-014 cannot record a receipt on its own unapproved purchase
--   drop the mut:pa_receives_approved line ................. AC-PAR-014 cannot confirm receipt of a purchase ordered without approval
--   drop the mut:pa_chooser_pays check ..................... AC-PAR-015 cannot pay a purchase whose quote it selected / it raised
--   drop the mut:pa_needs_bill check ....................... AC-PAR-016 cannot pay with no supplier bill recorded
--   drop the mut:pa_recorder_pays check .................... AC-PAR-018 the person who recorded the bill cannot pay it
--   drop the mut:pa_sourcer_pays check ..................... AC-PAR-018 the person who added the quote cannot pay it
--   drop the mut:pa_invoiced_needs_bill check .............. AC-PAR-018 cannot mark a purchase invoiced with no bill
--   make mut:pa_invoice_pay ignore actor_holds_job_role .... AC-PAR-019 an inactive member / a light account / another organisation cannot pay
--   grant execute on pa_assert_records_step to authenticated  AC-PAR-019 the new functions are not callable by anon or authenticated
--   drop the mut:pa_erp_owned check ........................ AC-PAR-017 cannot pay in an organisation whose purchases an ERP owns
--   drop the mut:pa_receipt line ........................... AC-PAR-004 records the goods receipt document
--   drop the mut:pa_receives line .......................... AC-PAR-004 confirms receipt of an ordered project purchase
--   drop the mut:pa_bill line .............................. AC-PAR-005 records the supplier invoice document
--   drop the mut:pa_no_excess_approval line ................ AC-PAR-007 the receiving excess approval is not the role's
--   make mut:pa_write_fence "if true then return new" ...... AC-PAR-008 cannot order / quote an overhead purchase
--   drop the procurements_pa_project_only policy ........... AC-PAR-002 reads no overhead purchase
--   make mut:pa_ceiling ignore the project ................ AC-PAR-002 the payment ceiling check tells nothing of an overhead purchase
--   drop the mut:pa_sees_prices row ........................ AC-PAR-001 holds the price right / AC-PAR-005 (bill refused without it)
begin;
create extension if not exists pgtap;
select no_plan();

insert into organizations (id, name, default_currency, built_in_roles_enabled) values
 ('28420000-0000-0000-0000-00000000000a', 'Project admin org', 'IDR', true),
 ('28420000-0000-0000-0000-00000000000b', 'Other org', 'IDR', true);
insert into auth.users (id, email) values
 ('28420000-0000-0000-0000-0000000000a1', 'par-pa@example.com'),
 ('28420000-0000-0000-0000-0000000000a2', 'par-pm@example.com'),
 ('28420000-0000-0000-0000-0000000000a3', 'par-fin@example.com'),
 ('28420000-0000-0000-0000-0000000000a4', 'par-eng@example.com'),
 ('28420000-0000-0000-0000-0000000000b1', 'par-other-pa@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
 ('28420000-0000-0000-0000-0000000000a1', '28420000-0000-0000-0000-00000000000a', 'Project admin', 'par-pa@example.com', 'Engineer', 'active', 'project_administrator'),
 ('28420000-0000-0000-0000-0000000000a2', '28420000-0000-0000-0000-00000000000a', 'Manager', 'par-pm@example.com', 'Project Manager', 'active', null),
 ('28420000-0000-0000-0000-0000000000a3', '28420000-0000-0000-0000-00000000000a', 'Finance', 'par-fin@example.com', 'Finance', 'active', null),
 ('28420000-0000-0000-0000-0000000000a4', '28420000-0000-0000-0000-00000000000a', 'Engineer', 'par-eng@example.com', 'Engineer', 'active', 'engineer'),
 ('28420000-0000-0000-0000-0000000000b1', '28420000-0000-0000-0000-00000000000b', 'Other admin', 'par-other-pa@example.com', 'Engineer', 'active', 'project_administrator');
insert into projects (id, org_id, name, status) values
 ('28420000-0000-0000-0000-000000000081', '28420000-0000-0000-0000-00000000000a', 'Site', 'Ongoing Project'),
 ('28420000-0000-0000-0000-000000000082', '28420000-0000-0000-0000-00000000000b', 'Other site', 'Ongoing Project');
insert into companies (id, org_id, name, type) values
 ('28420000-0000-0000-0000-0000000000d1', '28420000-0000-0000-0000-00000000000a', 'Supplier', 'Vendor'),
 ('28420000-0000-0000-0000-0000000000d2', '28420000-0000-0000-0000-00000000000b', 'Other supplier', 'Vendor');
-- Purchases raised by the manager. c2 and c8 have no project (overheads). c6 was approved by the manager, so anyone else may pay it.
insert into procurements (id, org_id, project_id, title, status, currency, requested_by_id, vendor_id, approved_by_id, approved_total_value, total_value, pr_number) values
 ('28420000-0000-0000-0000-0000000000c1', '28420000-0000-0000-0000-00000000000a', '28420000-0000-0000-0000-000000000081', 'Approved project', 'Approved', 'IDR', '28420000-0000-0000-0000-0000000000a2', '28420000-0000-0000-0000-0000000000d1', '28420000-0000-0000-0000-0000000000a3', 1000, 1000, 'PR-PAR-1'),
 ('28420000-0000-0000-0000-0000000000c2', '28420000-0000-0000-0000-00000000000a', null, 'Approved overhead', 'Approved', 'IDR', '28420000-0000-0000-0000-0000000000a2', '28420000-0000-0000-0000-0000000000d1', '28420000-0000-0000-0000-0000000000a3', 1000, 1000, 'PR-PAR-2'),
 ('28420000-0000-0000-0000-0000000000c3', '28420000-0000-0000-0000-00000000000a', '28420000-0000-0000-0000-000000000081', 'Waiting approval', 'Requested', 'IDR', '28420000-0000-0000-0000-0000000000a2', '28420000-0000-0000-0000-0000000000d1', null, null, 1000, 'PR-PAR-3'),
 ('28420000-0000-0000-0000-0000000000c4', '28420000-0000-0000-0000-00000000000a', '28420000-0000-0000-0000-000000000081', 'Ordered project', 'Ordered', 'IDR', '28420000-0000-0000-0000-0000000000a2', '28420000-0000-0000-0000-0000000000d1', '28420000-0000-0000-0000-0000000000a3', 1000, 1000, 'PR-PAR-4'),
 ('28420000-0000-0000-0000-0000000000c5', '28420000-0000-0000-0000-00000000000a', '28420000-0000-0000-0000-000000000081', 'Received project', 'Received', 'IDR', '28420000-0000-0000-0000-0000000000a2', '28420000-0000-0000-0000-0000000000d1', '28420000-0000-0000-0000-0000000000a3', 1000, 1000, 'PR-PAR-5'),
 ('28420000-0000-0000-0000-0000000000c6', '28420000-0000-0000-0000-00000000000a', '28420000-0000-0000-0000-000000000081', 'Invoiced project', 'Vendor Invoiced', 'IDR', '28420000-0000-0000-0000-0000000000a2', '28420000-0000-0000-0000-0000000000d1', '28420000-0000-0000-0000-0000000000a2', 1000, 1000, 'PR-PAR-6'),
 ('28420000-0000-0000-0000-0000000000c7', '28420000-0000-0000-0000-00000000000a', '28420000-0000-0000-0000-000000000081', 'Draft project', 'Draft', 'IDR', '28420000-0000-0000-0000-0000000000a2', '28420000-0000-0000-0000-0000000000d1', null, null, 1000, null),
 ('28420000-0000-0000-0000-0000000000c8', '28420000-0000-0000-0000-00000000000a', null, 'Invoiced overhead', 'Vendor Invoiced', 'IDR', '28420000-0000-0000-0000-0000000000a2', '28420000-0000-0000-0000-0000000000d1', '28420000-0000-0000-0000-0000000000a2', 1000, 1000, 'PR-PAR-8'),
 ('28420000-0000-0000-0000-0000000000c9', '28420000-0000-0000-0000-00000000000b', '28420000-0000-0000-0000-000000000082', 'Other org approved', 'Approved', 'IDR', null, '28420000-0000-0000-0000-0000000000d2', null, 1000, 1000, 'PR-PAR-9'),
 ('28420000-0000-0000-0000-0000000000ca', '28420000-0000-0000-0000-00000000000a', '28420000-0000-0000-0000-000000000081', 'Approved for quotes', 'Approved', 'IDR', '28420000-0000-0000-0000-0000000000a2', '28420000-0000-0000-0000-0000000000d1', '28420000-0000-0000-0000-0000000000a3', 1000, 1000, 'PR-PAR-10');
insert into procurement_invoices (id, org_id, procurement_id, vi_number, invoice_date, status, amount, tax_treatment, tax_amount, currency) values
 ('28420000-0000-0000-0000-0000000000e6', '28420000-0000-0000-0000-00000000000a', '28420000-0000-0000-0000-0000000000c6', 'VI-PAR-6', current_date, 'Received', 1000, 'exclusive', 0, 'IDR'),
 ('28420000-0000-0000-0000-0000000000e8', '28420000-0000-0000-0000-00000000000a', '28420000-0000-0000-0000-0000000000c8', 'VI-PAR-8', current_date, 'Received', 1000, 'exclusive', 0, 'IDR');
insert into procurement_quotations (org_id, procurement_id, vendor_id, total_amount, received_date, vq_number) values
 ('28420000-0000-0000-0000-00000000000a', '28420000-0000-0000-0000-0000000000c2', '28420000-0000-0000-0000-0000000000d1', 900, current_date, 'VQ-PAR-2');
insert into payments (org_id, procurement_id, pay_number, status, date, amount, currency) values
 ('28420000-0000-0000-0000-00000000000a', '28420000-0000-0000-0000-0000000000c8', 'PAY-PAR-8', 'Scheduled', current_date, 1000, 'IDR');
-- The organisation names no role that orders (an explicit empty list) and hides prices from requesters.
insert into purchase_order_settings (org_id, order_job_roles) values ('28420000-0000-0000-0000-00000000000a', array[]::text[])
  on conflict (org_id) do update set order_job_roles = excluded.order_job_roles;
update organizations set hide_prices_from_requesters = true where id = '28420000-0000-0000-0000-00000000000a';

-- AC-PAR-001 the catalogue: one capability added, the access level unchanged
select is((select base_level::text from built_in_roles where key = 'project_administrator'), 'Engineer', 'AC-PAR-001 the Project Administrator stays at the Engineer access level');
select ok(role_has_capability('project_administrator', 'sees_prices'), 'AC-PAR-001 the Project Administrator holds the price right');
select ok(not role_has_capability('engineer', 'sees_prices'), 'AC-PAR-001 the Engineer job role is unchanged');

create function pg_temp.act(p text) returns void language sql as $$ select set_config('request.jwt.claims', json_build_object('sub', '28420000-0000-0000-0000-0000000000' || p, 'role', 'authenticated')::text, true) $$;
grant execute on function pg_temp.act(text) to authenticated;
set local role authenticated;

-- Controls first, while every purchase is still at its seeded step: an Engineer job role gains none of this.
select pg_temp.act('a4');
select ok(not actor_may_order_purchases(), 'AC-PAR-009 an Engineer job role does not hold the ordering right');
select throws_ok($$ select transition_procurement('28420000-0000-0000-0000-0000000000c1', 'Ordered') $$, '42501', null, 'AC-PAR-009 an Engineer job role cannot order');
select throws_ok($$ select transition_procurement('28420000-0000-0000-0000-0000000000c5', 'Vendor Invoiced') $$, '42501', null, 'AC-PAR-009 an Engineer job role cannot record the supplier invoice step');
select throws_ok($$ select transition_procurement('28420000-0000-0000-0000-0000000000c6', 'Paid') $$, '42501', null, 'AC-PAR-009 an Engineer job role cannot pay');
select is((select count(*)::int from payments), 0, 'AC-PAR-009 an Engineer job role reads no payment');

-- Another organisation's Project Administrator reads and acts on nothing here.
select pg_temp.act('b1');
select is((select count(*)::int from procurements where org_id = '28420000-0000-0000-0000-00000000000a'), 0, 'AC-PAR-010 another organisation''s Project Administrator reads none of these purchases');
select throws_ok($$ select transition_procurement('28420000-0000-0000-0000-0000000000c1', 'Ordered') $$, '42501', 'not authorized', 'AC-PAR-010 another organisation''s Project Administrator cannot order here');
select throws_ok($$ select create_procurement_invoice('28420000-0000-0000-0000-0000000000c5', 'Received', current_date, 'X', 10, null, null, null, 'exclusive', 0) $$, '42501', 'not authorized', 'AC-PAR-010 another organisation''s Project Administrator cannot record a bill here');

select pg_temp.act('a1');
-- AC-PAR-001 prices shown while the organisation hides them
select ok(get_may_see_prices(), 'AC-PAR-001 with prices hidden the Project Administrator is shown prices');

-- AC-PAR-002 reads: every project purchase of the organisation, no overhead, nothing of another organisation
select is((select string_agg(title, ',' order by title) from procurements),
  'Approved for quotes,Approved project,Draft project,Invoiced project,Ordered project,Received project,Waiting approval',
  'AC-PAR-002 the Project Administrator reads every project purchase and no overhead one');
select is((select count(*)::int from procurements_masked where project_id is null), 0, 'AC-PAR-002 the masked purchase view shows no overhead purchase');
select is((select count(*)::int from procurement_quotations where procurement_id = '28420000-0000-0000-0000-0000000000c2'), 0, 'AC-PAR-002 reads no quote of an overhead purchase');
select is((select count(*)::int from procurement_invoices where procurement_id = '28420000-0000-0000-0000-0000000000c8'), 0, 'AC-PAR-002 reads no bill of an overhead purchase');
select is((select count(*)::int from payments where procurement_id = '28420000-0000-0000-0000-0000000000c8'), 0, 'AC-PAR-002 reads no payment of an overhead purchase');
select is((select count(*)::int from procurement_invoices where procurement_id = '28420000-0000-0000-0000-0000000000c6'), 1, 'AC-PAR-002 reads the bill of a project purchase');
select is((select amount from procurement_invoices_masked where procurement_id = '28420000-0000-0000-0000-0000000000c6'), 1000::numeric, 'AC-PAR-002 the bill amount is the real figure');
select is((select count(*)::int from procurement_payment_within_ceiling('28420000-0000-0000-0000-0000000000c6')), 1, 'AC-PAR-006 the payment ceiling check answers for a project purchase');
select is((select count(*)::int from procurement_payment_within_ceiling('28420000-0000-0000-0000-0000000000c8')), 0, 'AC-PAR-002 the payment ceiling check tells nothing of an overhead purchase');

-- AC-PAR-003 raises a project purchase and requests approval; never one without a project
select lives_ok($$ insert into procurements (id, org_id, project_id, title, currency, requested_by_id, vendor_id, total_value)
  values ('28420000-0000-0000-0000-0000000000cb', '28420000-0000-0000-0000-00000000000a', '28420000-0000-0000-0000-000000000081', 'Raised by admin', 'IDR', '28420000-0000-0000-0000-0000000000a1', '28420000-0000-0000-0000-0000000000d1', 500) $$,
  'AC-PAR-003 the Project Administrator raises a project purchase');
select lives_ok($$ select transition_procurement('28420000-0000-0000-0000-0000000000cb', 'Requested') $$, 'AC-PAR-003 the Project Administrator requests approval of it');
select is((select status::text from procurements where id = '28420000-0000-0000-0000-0000000000cb'), 'Requested', 'AC-PAR-003 the purchase waits for approval');
select throws_ok($$ insert into procurements (org_id, title, currency, requested_by_id) values ('28420000-0000-0000-0000-00000000000a', 'Overhead by admin', 'IDR', '28420000-0000-0000-0000-0000000000a1') $$,
  '42501', null, 'AC-PAR-003 the Project Administrator cannot raise a purchase with no project');

-- AC-PAR-011 no approval rights
select throws_ok($$ select transition_procurement('28420000-0000-0000-0000-0000000000c3', 'Approved') $$, '42501', null, 'AC-PAR-011 the Project Administrator cannot approve a purchase');
select throws_ok($$ select transition_procurement('28420000-0000-0000-0000-0000000000c3', 'Rejected', 'no') $$, '42501', null, 'AC-PAR-011 the Project Administrator cannot reject a purchase');
select throws_ok($$ select approve_procurement_amount('28420000-0000-0000-0000-0000000000c6', 1200) $$, '42501', null, 'AC-PAR-011 the Project Administrator cannot approve a higher purchase amount');
select throws_ok($$ select transition_procurement('28420000-0000-0000-0000-0000000000cb', 'Approved') $$, '42501', null, 'AC-PAR-011 the Project Administrator cannot approve its own request either');

-- AC-PAR-003 quotes and orders an approved project purchase, even with no role named in the organisation's ordering list
select ok(actor_may_order_purchases(), 'AC-PAR-003 the Project Administrator holds the ordering right');
select lives_ok($$ select transition_procurement('28420000-0000-0000-0000-0000000000ca', 'Vendor Quoted') $$, 'AC-PAR-003 the Project Administrator starts quoting an approved project purchase');
select lives_ok($$ select create_procurement_quotation('28420000-0000-0000-0000-0000000000ca', '28420000-0000-0000-0000-0000000000d1', 950, current_date) $$, 'AC-PAR-003 the Project Administrator records a supplier quote');
select lives_ok($$ select select_procurement_quote((select id from procurement_quotations where procurement_id = '28420000-0000-0000-0000-0000000000ca')) $$, 'AC-PAR-003 the Project Administrator selects the quote');
select lives_ok($$ select transition_procurement('28420000-0000-0000-0000-0000000000c1', 'Ordered') $$, 'AC-PAR-003 the Project Administrator orders an approved project purchase');
select is((select count(*)::int from purchase_orders where procurement_id = '28420000-0000-0000-0000-0000000000c1'), 1, 'AC-PAR-003 the order document is recorded and readable');
select throws_ok($$ select transition_procurement('28420000-0000-0000-0000-0000000000c7', 'Ordered') $$, '42501', null, 'AC-PAR-003 the Project Administrator cannot order a purchase that skipped approval');

-- AC-PAR-008 overhead purchases: no write through any function either
select throws_ok($$ select transition_procurement('28420000-0000-0000-0000-0000000000c2', 'Ordered') $$, '42501', null, 'AC-PAR-008 cannot order an overhead purchase');
select throws_ok($$ select create_procurement_quotation('28420000-0000-0000-0000-0000000000c2', '28420000-0000-0000-0000-0000000000d1', 1, current_date) $$, '42501', null, 'AC-PAR-008 cannot quote an overhead purchase');
select throws_ok($$ select transition_procurement('28420000-0000-0000-0000-0000000000c8', 'Paid') $$, '42501', null, 'AC-PAR-008 cannot pay an overhead purchase');
select throws_ok($$ select create_procurement_invoice('28420000-0000-0000-0000-0000000000c2', 'Received', current_date, 'X', 10, null, null, null, 'exclusive', 0) $$, '42501', null, 'AC-PAR-008 cannot record a bill on an overhead purchase');

-- AC-PAR-004 receipt
select lives_ok($$ select transition_procurement('28420000-0000-0000-0000-0000000000c4', 'Received') $$, 'AC-PAR-004 confirms receipt of an ordered project purchase');
select lives_ok($$ select create_procurement_receipt('28420000-0000-0000-0000-0000000000c4', 'Complete', current_date, 'DN-1') $$, 'AC-PAR-004 records the goods receipt document');

-- AC-PAR-005 supplier invoice
select lives_ok($$ select create_procurement_invoice('28420000-0000-0000-0000-0000000000c5', 'Received', current_date, 'INV-1', 1000, null, null, null, 'exclusive', 0) $$, 'AC-PAR-005 records the supplier invoice document');
select lives_ok($$ select transition_procurement('28420000-0000-0000-0000-0000000000c5', 'Vendor Invoiced') $$, 'AC-PAR-005 records the supplier invoice step');

-- AC-PAR-006 payment
select lives_ok($$ select transition_procurement('28420000-0000-0000-0000-0000000000c6', 'Paid') $$, 'AC-PAR-006 the Project Administrator pays an approved, invoiced project purchase');
select is((select count(*)::int from payments where procurement_id = '28420000-0000-0000-0000-0000000000c6' and status = 'Paid'), 1, 'AC-PAR-006 the payment is recorded and readable');
select throws_ok($$ select transition_procurement('28420000-0000-0000-0000-0000000000c7', 'Paid') $$, '42501', null, 'AC-PAR-006 cannot pay a purchase that never went through approval');

-- AC-PAR-014 nothing the role records moves a purchase past approval, and it pays only an approved purchase
reset role;
insert into procurements (id, org_id, project_id, title, status, currency, requested_by_id, vendor_id, total_value) values
 ('28420000-0000-0000-0000-0000000000cc', '28420000-0000-0000-0000-00000000000a', '28420000-0000-0000-0000-000000000081', 'Own draft', 'Draft', 'IDR', '28420000-0000-0000-0000-0000000000a1', '28420000-0000-0000-0000-0000000000d1', 5000000),
 ('28420000-0000-0000-0000-0000000000ce', '28420000-0000-0000-0000-00000000000a', '28420000-0000-0000-0000-000000000081', 'Manager skipped approval', 'Draft', 'IDR', '28420000-0000-0000-0000-0000000000a2', '28420000-0000-0000-0000-0000000000d1', 700);
set local role authenticated;
select pg_temp.act('a1');
select throws_ok($$ select create_procurement_invoice('28420000-0000-0000-0000-0000000000cc', 'Received', current_date, 'INV-X', 5000000, null, null, null, 'exclusive', 0) $$, '42501', null,
  'AC-PAR-014 cannot record a bill on a purchase nobody approved (its own Draft)');
select throws_ok($$ select create_procurement_receipt('28420000-0000-0000-0000-0000000000cc', 'Complete', current_date, 'DN-X') $$, '42501', 'PA_NOT_APPROVED: this purchase has no recorded approval',
  'AC-PAR-014 cannot record a receipt on its own unapproved purchase');
select throws_ok($$ select create_procurement_invoice('28420000-0000-0000-0000-0000000000c7', 'Received', current_date, 'INV-Y', 1000, null, null, null, 'exclusive', 0) $$, '42501', null,
  'AC-PAR-014 cannot record a bill on a manager''s unapproved Draft');
select is((select status::text from procurements where id = '28420000-0000-0000-0000-0000000000cc'), 'Draft', 'AC-PAR-014 its own purchase stays a Draft');
select pg_temp.act('a2');
select lives_ok($$ select transition_procurement('28420000-0000-0000-0000-0000000000ce', 'Ordered') $$, 'AC-PAR-014 (setup) a manager records an order on a purchase that skipped approval');
select pg_temp.act('a1');
select throws_ok($$ select transition_procurement('28420000-0000-0000-0000-0000000000ce', 'Received') $$, '42501', null,
  'AC-PAR-014 cannot confirm receipt of a purchase ordered without approval');
select throws_ok($$ select transition_procurement('28420000-0000-0000-0000-0000000000ce', 'Paid') $$, '42501', 'PA_NOT_APPROVED: this purchase has no recorded approval',
  'AC-PAR-014 cannot pay a purchase a manager ordered without approval');

-- AC-PAR-015 the person who raised the purchase or chose its supplier does not also pay it
select lives_ok($$ select transition_procurement('28420000-0000-0000-0000-0000000000ca', 'Ordered') $$, 'AC-PAR-015 (setup) orders the purchase whose quote it selected');
select lives_ok($$ select transition_procurement('28420000-0000-0000-0000-0000000000ca', 'Received') $$, 'AC-PAR-015 (setup) confirms its receipt');
select lives_ok($$ select create_procurement_invoice('28420000-0000-0000-0000-0000000000ca', 'Received', current_date, 'INV-CA', 950, null, null, null, 'exclusive', 0) $$, 'AC-PAR-015 (setup) records its bill');
select lives_ok($$ select transition_procurement('28420000-0000-0000-0000-0000000000ca', 'Vendor Invoiced') $$, 'AC-PAR-015 (setup) records the supplier invoice step');
select throws_ok($$ select transition_procurement('28420000-0000-0000-0000-0000000000ca', 'Paid') $$, '42501', 'PA_PAYS_OWN_SUPPLIER: you raised this purchase or chose its supplier',
  'AC-PAR-015 cannot pay a purchase whose quote it selected');
reset role;
insert into procurements (id, org_id, project_id, title, status, currency, requested_by_id, vendor_id, approved_by_id, approved_total_value, total_value, pr_number) values
 ('28420000-0000-0000-0000-0000000000cf', '28420000-0000-0000-0000-00000000000a', '28420000-0000-0000-0000-000000000081', 'Own approved invoiced', 'Vendor Invoiced', 'IDR', '28420000-0000-0000-0000-0000000000a1', '28420000-0000-0000-0000-0000000000d1', '28420000-0000-0000-0000-0000000000a2', 1000, 1000, 'PR-PAR-F'),
 ('28420000-0000-0000-0000-0000000000cd', '28420000-0000-0000-0000-00000000000a', '28420000-0000-0000-0000-000000000081', 'Approved, ERP later', 'Vendor Invoiced', 'IDR', '28420000-0000-0000-0000-0000000000a2', '28420000-0000-0000-0000-0000000000d1', '28420000-0000-0000-0000-0000000000a3', 1000, 1000, 'PR-PAR-D');
insert into procurement_invoices (org_id, procurement_id, vi_number, invoice_date, status, amount, tax_treatment, tax_amount, currency) values
 ('28420000-0000-0000-0000-00000000000a', '28420000-0000-0000-0000-0000000000cf', 'VI-PAR-F', current_date, 'Received', 1000, 'exclusive', 0, 'IDR'),
 ('28420000-0000-0000-0000-00000000000a', '28420000-0000-0000-0000-0000000000cd', 'VI-PAR-D', current_date, 'Received', 1000, 'exclusive', 0, 'IDR');
set local role authenticated;
select pg_temp.act('a1');
select throws_ok($$ select transition_procurement('28420000-0000-0000-0000-0000000000cf', 'Paid') $$, '42501', 'PA_PAYS_OWN_SUPPLIER: you raised this purchase or chose its supplier',
  'AC-PAR-015 cannot pay a purchase it raised itself');

-- AC-PAR-016 paying needs a recorded supplier bill (c1 is ordered and approved, with no bill)
select throws_ok($$ select transition_procurement('28420000-0000-0000-0000-0000000000c1', 'Paid') $$, '23514', 'PA_PAY_NEEDS_BILL: record the supplier invoice before the payment',
  'AC-PAR-016 cannot pay with no supplier bill recorded');

-- AC-PAR-007 the receiving excess approval is not the role's
select ok(not order_receiving_purchaser(), 'AC-PAR-007 the ordering right brings no receiving excess approval');


-- seeds for AC-PAR-018/019 (superuser: the bill and quote below are not attributed to the Project Administrator unless stated)
reset role;
set local request.jwt.claims = '{}';  -- the audit trail stamps the claim's user, so the claim goes too
insert into auth.users (id, email) values
 ('28420000-0000-0000-0000-0000000000a5', 'par-light@example.com'),
 ('28420000-0000-0000-0000-0000000000a6', 'par-pa2@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
 ('28420000-0000-0000-0000-0000000000a5', '28420000-0000-0000-0000-00000000000a', 'Foreman', 'par-light@example.com', 'Engineer', 'active', 'foreman'),
 ('28420000-0000-0000-0000-0000000000a6', '28420000-0000-0000-0000-00000000000a', 'Second admin', 'par-pa2@example.com', 'Engineer', 'active', 'project_administrator');
insert into procurements (id, org_id, project_id, title, status, currency, requested_by_id, vendor_id, approved_by_id, approved_total_value, total_value, pr_number) values
 ('28420000-0000-0000-0000-0000000000f1', '28420000-0000-0000-0000-00000000000a', '28420000-0000-0000-0000-000000000081', 'Quote added by admin', 'Vendor Invoiced', 'IDR', '28420000-0000-0000-0000-0000000000a2', '28420000-0000-0000-0000-0000000000d1', '28420000-0000-0000-0000-0000000000a3', 1000, 1000, 'PR-PAR-F1'),
 ('28420000-0000-0000-0000-0000000000f2', '28420000-0000-0000-0000-00000000000a', '28420000-0000-0000-0000-000000000081', 'Received, no bill', 'Received', 'IDR', '28420000-0000-0000-0000-0000000000a2', '28420000-0000-0000-0000-0000000000d1', '28420000-0000-0000-0000-0000000000a3', 1000, 1000, 'PR-PAR-F2'),
 ('28420000-0000-0000-0000-0000000000f3', '28420000-0000-0000-0000-00000000000a', '28420000-0000-0000-0000-000000000081', 'Clean invoiced', 'Vendor Invoiced', 'IDR', '28420000-0000-0000-0000-0000000000a2', '28420000-0000-0000-0000-0000000000d1', '28420000-0000-0000-0000-0000000000a3', 1000, 1000, 'PR-PAR-F3');
insert into procurement_invoices (org_id, procurement_id, vi_number, invoice_date, status, amount, tax_treatment, tax_amount, currency) values
 ('28420000-0000-0000-0000-00000000000a', '28420000-0000-0000-0000-0000000000f1', 'VI-PAR-F1', current_date, 'Received', 1000, 'exclusive', 0, 'IDR'),
 ('28420000-0000-0000-0000-00000000000a', '28420000-0000-0000-0000-0000000000f3', 'VI-PAR-F3', current_date, 'Received', 1000, 'exclusive', 0, 'IDR');
insert into procurement_quotations (org_id, procurement_id, vendor_id, total_amount, received_date, vq_number, sourced_by_id) values
 ('28420000-0000-0000-0000-00000000000a', '28420000-0000-0000-0000-0000000000f1', '28420000-0000-0000-0000-0000000000d1', 900, current_date, 'VQ-PAR-F1', '28420000-0000-0000-0000-0000000000a1');
set local role authenticated;
select pg_temp.act('a1');

-- AC-PAR-018 (security review) the bill recorder, the quote sourcer and a payer with no bill
select throws_ok($$ select transition_procurement('28420000-0000-0000-0000-0000000000c5', 'Paid') $$, '42501', 'PA_PAYS_OWN_BILL: you recorded this supplier bill',
  'AC-PAR-018 cannot pay a purchase whose supplier bill it recorded');
select throws_ok($$ select transition_procurement('28420000-0000-0000-0000-0000000000f1', 'Paid') $$, '42501', 'PA_PAYS_OWN_QUOTE: you added a supplier quote on this purchase',
  'AC-PAR-018 cannot pay a purchase whose supplier quote it added');
select throws_ok($$ select transition_procurement('28420000-0000-0000-0000-0000000000f2', 'Vendor Invoiced') $$, '23514', 'PA_INVOICED_NEEDS_BILL: record the supplier invoice before marking it invoiced',
  'AC-PAR-018 cannot mark a purchase invoiced with no supplier bill');

-- AC-PAR-019 an inactive member, a light account and another organisation's administrator cannot pay (ci is clean: nobody here recorded or sourced it)
reset role;
update profiles set status = 'disabled' where id = '28420000-0000-0000-0000-0000000000a1';
set local role authenticated;
select pg_temp.act('a1');
select throws_ok($$ select transition_procurement('28420000-0000-0000-0000-0000000000f3', 'Paid') $$, '42501', null, 'AC-PAR-019 an inactive Project Administrator cannot pay');
reset role;
update profiles set status = 'active' where id = '28420000-0000-0000-0000-0000000000a1';
set local role authenticated;
select pg_temp.act('a5');
select throws_ok($$ select transition_procurement('28420000-0000-0000-0000-0000000000f3', 'Paid') $$, '42501', null, 'AC-PAR-019 a light account cannot pay');
select pg_temp.act('b1');
select throws_ok($$ select transition_procurement('28420000-0000-0000-0000-0000000000f3', 'Paid') $$, '42501', null, 'AC-PAR-019 another organisation''s Project Administrator cannot pay');
select is((select count(*)::int from payments where procurement_id = '28420000-0000-0000-0000-0000000000f3'), 0, 'AC-PAR-019 (control) nothing was paid by the refused callers');
select pg_temp.act('a6');
select lives_ok($$ select transition_procurement('28420000-0000-0000-0000-0000000000f3', 'Paid') $$, 'AC-PAR-018 (control) a second Project Administrator, who recorded nothing, pays it');

-- AC-PAR-019 the new functions are not callable from the API
select ok(not has_function_privilege('anon', 'public.pa_assert_records_step(uuid, public.procurement_status)', 'execute'), 'AC-PAR-019 anon cannot execute the payment guard');
select ok(not has_function_privilege('authenticated', 'public.pa_assert_records_step(uuid, public.procurement_status)', 'execute'), 'AC-PAR-019 a signed-in caller cannot execute the payment guard directly');
select ok(not has_function_privilege('authenticated', 'public.guard_pa_project_purchase()', 'execute'), 'AC-PAR-019 a signed-in caller cannot execute the overhead write guard');

-- AC-PAR-017 once a connected ERP owns the organisation's purchases, the role's payment step is refused
reset role;
insert into external_domain_ownership (org_id, external_tier, domain) values ('28420000-0000-0000-0000-00000000000a', 'erpnext', 'procurement');
set local role authenticated;
select pg_temp.act('a1');
select throws_ok($$ select transition_procurement('28420000-0000-0000-0000-0000000000cd', 'Paid') $$, '42501', 'PA_ERP_OWNED: this purchase is managed in your connected system',
  'AC-PAR-017 cannot pay in an organisation whose purchases an ERP owns');
reset role;
delete from external_domain_ownership where org_id = '28420000-0000-0000-0000-00000000000a';
set local role authenticated;

-- AC-PAR-005 a bill needs the price right: with it removed the same call is refused
reset role;
delete from built_in_role_capabilities where role_key = 'project_administrator' and capability = 'sees_prices';
set local role authenticated;
select pg_temp.act('a1');
select throws_ok($$ select create_procurement_invoice('28420000-0000-0000-0000-0000000000c1', 'Received', current_date, 'INV-2', 10, null, null, null, 'exclusive', 0) $$, '42501', 'not authorized', 'AC-PAR-005 a bill is refused while prices are hidden from the person');

select * from finish();
rollback;
