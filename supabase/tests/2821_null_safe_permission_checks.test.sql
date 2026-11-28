-- 2821_null_safe_permission_checks.test.sql — the crew tool close, purchase-order variation request, goods receipt and
-- inspection cancel give a definite answer when the record names no person (migration 2821).
-- MUTATION NOTES (put the bare comparison back in 2821 for one function; the named assertion must go red; restore):
--   close_crew_tool_report ........ 'NS-01 a person with no crew or task right cannot close a report that has no task'
--   request_po_variation .......... 'NS-03 a person with no right on the purchase cannot request a variation when it names no requester'
--   create_procurement_receipt .... 'NS-05 a person with no right on the purchase cannot record a receipt when it names no requester'
--   tpi_cancel .................... 'NS-07 an Engineer cannot cancel an inspection that names no creator'
begin;
create extension if not exists pgtap;
select plan(12);

insert into organizations (id, name, default_currency) values
  ('28210000-0000-0000-0000-00000000000a', 'NS Org', 'IDR');
insert into auth.users (id, email) values
  ('28210000-0000-0000-0000-0000000000a1', 'ns-admin@example.com'),
  ('28210000-0000-0000-0000-0000000000a2', 'ns-pm@example.com'),
  ('28210000-0000-0000-0000-0000000000a3', 'ns-eng@example.com'),
  ('28210000-0000-0000-0000-0000000000a4', 'ns-eng2@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('28210000-0000-0000-0000-0000000000a1', '28210000-0000-0000-0000-00000000000a', 'NS Admin', 'ns-admin@example.com', 'Admin', 'active'),
  ('28210000-0000-0000-0000-0000000000a2', '28210000-0000-0000-0000-00000000000a', 'NS PM',    'ns-pm@example.com',    'Project Manager', 'active'),
  ('28210000-0000-0000-0000-0000000000a3', '28210000-0000-0000-0000-00000000000a', 'NS Eng',   'ns-eng@example.com',   'Engineer', 'active'),
  ('28210000-0000-0000-0000-0000000000a4', '28210000-0000-0000-0000-00000000000a', 'NS Eng 2', 'ns-eng2@example.com',  'Engineer', 'active');
insert into projects (id, org_id, name, status, project_manager_id) values
  ('28210000-0000-0000-0000-0000000000d1', '28210000-0000-0000-0000-00000000000a', 'NS Site', 'Ongoing Project', '28210000-0000-0000-0000-0000000000a2');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('28210000-0000-0000-0000-000000000401', '28210000-0000-0000-0000-00000000000a', '28210000-0000-0000-0000-0000000000d1', 'NS WO', 'Issued', 1000, 'exclusive', 0);

-- crew tool report with no task (so no assignee)
insert into crews (id, org_id, code, name, field_controller_id) values
  ('28210000-0000-0000-0000-000000000c01', '28210000-0000-0000-0000-00000000000a', 'NA', 'Crew NS', null);
insert into crew_tool_lines (id, org_id, crew_id, name, held_qty) values
  ('28210000-0000-0000-0000-000000000101', '28210000-0000-0000-0000-00000000000a', '28210000-0000-0000-0000-000000000c01', 'Hammer', 6);
insert into crew_tool_reports (id, org_id, line_id, kind, qty, reported_by, reported_on, due_on) values
  ('28210000-0000-0000-0000-000000000501', '28210000-0000-0000-0000-00000000000a', '28210000-0000-0000-0000-000000000101', 'lost', 1, '28210000-0000-0000-0000-0000000000a4', current_date, current_date),
  ('28210000-0000-0000-0000-000000000502', '28210000-0000-0000-0000-00000000000a', '28210000-0000-0000-0000-000000000101', 'lost', 1, '28210000-0000-0000-0000-0000000000a4', current_date, current_date);

-- purchases: p1 names no requester, p2 names Engineer 1; PO with one issued BoQ line on p1
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) values
  ('28210000-0000-0000-0000-0000000000e1', '28210000-0000-0000-0000-00000000000a', '28210000-0000-0000-0000-0000000000d1', 'L1', 'Excavation', 'm3', 100, 150000);
insert into procurements (id, org_id, title, project_id, requested_by_id, status, total_value, approved_total_value,
                          approved_by_id, budget_category, currency, is_subcontract) values
  ('28210000-0000-0000-0000-0000000000f1', '28210000-0000-0000-0000-00000000000a', 'NS no requester',
   '28210000-0000-0000-0000-0000000000d1', null, 'Ordered', 12000000, 12000000,
   '28210000-0000-0000-0000-0000000000a1', 'Subcontractors', 'IDR', true),
  ('28210000-0000-0000-0000-0000000000f2', '28210000-0000-0000-0000-00000000000a', 'NS with requester',
   '28210000-0000-0000-0000-0000000000d1', '28210000-0000-0000-0000-0000000000a3', 'Ordered', 1000, 1000,
   '28210000-0000-0000-0000-0000000000a1', 'Subcontractors', 'IDR', false);
insert into purchase_orders (id, org_id, procurement_id, po_number, status, date, currency) values
  ('28210000-0000-0000-0000-000000000201', '28210000-0000-0000-0000-00000000000a', '28210000-0000-0000-0000-0000000000f1', 'PO-NS-1', 'Issued', current_date, 'IDR');
insert into purchase_order_lines (po_id, revision, boq_item_id, quantity, rate, unit) values
  ('28210000-0000-0000-0000-000000000201', 1, '28210000-0000-0000-0000-0000000000e1', 100, 100000, 'm3');
insert into purchase_order_revisions (po_id, procurement_id, revision, status, total, issued_by, issue_basis) values
  ('28210000-0000-0000-0000-000000000201', '28210000-0000-0000-0000-0000000000f1', 1, 'Issued', 10000000, '28210000-0000-0000-0000-0000000000a2', 'standard');

-- inspections: i1 names no creator, i2 was made by Engineer 1
insert into third_party_inspections (id, org_id, work_order_id, project_id, title, planned_date, created_by) values
  ('28210000-0000-0000-0000-000000000601', '28210000-0000-0000-0000-00000000000a', '28210000-0000-0000-0000-000000000401', '28210000-0000-0000-0000-0000000000d1', 'NS insp none', current_date, null),
  ('28210000-0000-0000-0000-000000000602', '28210000-0000-0000-0000-00000000000a', '28210000-0000-0000-0000-000000000401', '28210000-0000-0000-0000-0000000000d1', 'NS insp own',  current_date, '28210000-0000-0000-0000-0000000000a3');

create function pg_temp.act_as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true) $$;
grant execute on all functions in schema pg_temp to public;
set local role authenticated;

-- ── crew tool report with no task ────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.act_as('28210000-0000-0000-0000-0000000000a3');
select throws_ok($$ select public.close_crew_tool_report('28210000-0000-0000-0000-000000000501', 'written_off') $$, '42501', null,
  'NS-01 a person with no crew or task right cannot close a report that has no task');
select is((select status from crew_tool_reports where id = '28210000-0000-0000-0000-000000000501'), 'open',
  'NS-02 the report stays open and the tool count is untouched');
select pg_temp.act_as('28210000-0000-0000-0000-0000000000a2');
select lives_ok($$ select public.close_crew_tool_report('28210000-0000-0000-0000-000000000502', 'written_off') $$,
  'NS-02b a Project Manager still closes a report that has no task');

-- ── variation request on a purchase with no requester ───────────────────────────────────────────────────────────────────────
select pg_temp.act_as('28210000-0000-0000-0000-0000000000a3');
select throws_ok($$ select public.request_po_variation('28210000-0000-0000-0000-000000000201', 'pre_work',
  '[{"boq_item_id":"28210000-0000-0000-0000-0000000000e1","additional_quantity":5}]', 'Design change') $$, 'P0002', null,
  'NS-03 a person with no right on the purchase cannot request a variation when it names no requester');
select pg_temp.act_as('28210000-0000-0000-0000-0000000000a2');
select lives_ok($$ select public.request_po_variation('28210000-0000-0000-0000-000000000201', 'pre_work',
  '[{"boq_item_id":"28210000-0000-0000-0000-0000000000e1","additional_quantity":5}]', 'Design change') $$,
  'NS-04 a Project Manager still requests a variation on that purchase');

-- ── goods receipt on a purchase with no requester ───────────────────────────────────────────────────────────────────────────
select pg_temp.act_as('28210000-0000-0000-0000-0000000000a4');
select throws_ok($$ select public.create_procurement_receipt('28210000-0000-0000-0000-0000000000f1', 'Partial', current_date) $$, '42501', null,
  'NS-05 a person with no right on the purchase cannot record a receipt when it names no requester');
select pg_temp.act_as('28210000-0000-0000-0000-0000000000a2');
select lives_ok($$ select public.create_procurement_receipt('28210000-0000-0000-0000-0000000000f1', 'Partial', current_date) $$,
  'NS-06 a Project Manager still records a receipt on that purchase');
select pg_temp.act_as('28210000-0000-0000-0000-0000000000a3');
select lives_ok($$ select public.create_procurement_receipt('28210000-0000-0000-0000-0000000000f2', 'Partial', current_date) $$,
  'NS-06b the requester still records a receipt on their own purchase');
select pg_temp.act_as('28210000-0000-0000-0000-0000000000a4');
select throws_ok($$ select public.create_procurement_receipt('28210000-0000-0000-0000-0000000000f2', 'Partial', current_date) $$, '42501', null,
  'NS-06c another Engineer still cannot record a receipt on that purchase');

-- ── inspection cancel when it names no creator ──────────────────────────────────────────────────────────────────────────────
select pg_temp.act_as('28210000-0000-0000-0000-0000000000a3');
select throws_ok($$ select public.tpi_cancel('28210000-0000-0000-0000-000000000601', 'no longer needed') $$, '42501', null,
  'NS-07 an Engineer cannot cancel an inspection that names no creator');
select lives_ok($$ select public.tpi_cancel('28210000-0000-0000-0000-000000000602', 'no longer needed') $$,
  'NS-08 an Engineer still cancels an inspection they made');
select pg_temp.act_as('28210000-0000-0000-0000-0000000000a2');
select lives_ok($$ select public.tpi_cancel('28210000-0000-0000-0000-000000000601', 'no longer needed') $$,
  'NS-09 a Project Manager still cancels an inspection that names no creator');

select * from finish();
rollback;
