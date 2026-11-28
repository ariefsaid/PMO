begin;
create extension if not exists pgtap;
select plan(29);

insert into organizations (id, name, default_currency, default_timezone)
values ('30840000-0000-0000-0000-000000000001', 'Site Test', 'USD', 'UTC');
insert into auth.users (id, email)
values ('30840000-0000-0000-0000-000000000002', 'site-test@example.invalid'),
       ('30840000-0000-0000-0000-000000000018', 'manager-test@example.invalid'),
       ('30840000-0000-0000-0000-000000000019', 'admin-test@example.invalid'),
       ('30840000-0000-0000-0000-000000000020', 'executive-test@example.invalid'),
       ('30840000-0000-0000-0000-000000000021', 'finance-test@example.invalid');
insert into profiles (id, org_id, full_name, email, role, status)
values ('30840000-0000-0000-0000-000000000002', '30840000-0000-0000-0000-000000000001', 'Site Test', 'site-test@example.invalid', 'Engineer', 'active'),
       ('30840000-0000-0000-0000-000000000018', '30840000-0000-0000-0000-000000000001', 'Manager Test', 'manager-test@example.invalid', 'Project Manager', 'active'),
       ('30840000-0000-0000-0000-000000000019', '30840000-0000-0000-0000-000000000001', 'Admin Test', 'admin-test@example.invalid', 'Admin', 'active'),
       ('30840000-0000-0000-0000-000000000020', '30840000-0000-0000-0000-000000000001', 'Executive Test', 'executive-test@example.invalid', 'Executive', 'active'),
       ('30840000-0000-0000-0000-000000000021', '30840000-0000-0000-0000-000000000001', 'Finance Test', 'finance-test@example.invalid', 'Finance', 'active');
insert into projects (id, org_id, name, status, currency)
values ('30840000-0000-0000-0000-000000000003', '30840000-0000-0000-0000-000000000001', 'Site Test', 'Ongoing Project', 'USD');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount)
values ('30840000-0000-0000-0000-000000000004', '30840000-0000-0000-0000-000000000001', '30840000-0000-0000-0000-000000000003', 'Work', 'Issued', 10000, 'exclusive', 0);
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate, earning_basis)
values ('30840000-0000-0000-0000-000000000013', '30840000-0000-0000-0000-000000000001', '30840000-0000-0000-0000-000000000003', 'LINE', 'Work', 'm', 100, 10, 'unit_rate');
insert into work_order_lines (id, org_id, work_order_id, boq_item_id, quantity)
values ('30840000-0000-0000-0000-000000000014', '30840000-0000-0000-0000-000000000001', '30840000-0000-0000-0000-000000000004', '30840000-0000-0000-0000-000000000013', 100);
insert into project_progress_entries (id, org_id, project_id, month, pct_complete)
values ('30840000-0000-0000-0000-000000000015', '30840000-0000-0000-0000-000000000001', '30840000-0000-0000-0000-000000000003', '2026-02-01', 50);
insert into progress_assessment_quantities (org_id, entry_id, boq_item_id, quantity_to_date)
values ('30840000-0000-0000-0000-000000000001', '30840000-0000-0000-0000-000000000015', '30840000-0000-0000-0000-000000000013', 120);
insert into equipment_assets (id, org_id, code, name, default_unit)
values ('30840000-0000-0000-0000-000000000006', '30840000-0000-0000-0000-000000000001', 'EQ', 'Equipment', 'hours');
insert into stock_units (id, org_id, code, name, whole_only)
values ('30840000-0000-0000-0000-000000000007', '30840000-0000-0000-0000-000000000001', 'EA', 'Each', true);
insert into stock_items (id, org_id, code, name, unit_id)
values ('30840000-0000-0000-0000-000000000008', '30840000-0000-0000-0000-000000000001', 'ITEM', 'Item', '30840000-0000-0000-0000-000000000007');
insert into stock_warehouses (id, org_id, code, name, kind, project_id)
values ('30840000-0000-0000-0000-000000000009', '30840000-0000-0000-0000-000000000001', 'SITE', 'Site', 'site', '30840000-0000-0000-0000-000000000003');
insert into stock_warehouse_keepers (org_id, warehouse_id, user_id)
values ('30840000-0000-0000-0000-000000000001', '30840000-0000-0000-0000-000000000009', '30840000-0000-0000-0000-000000000002');
-- An Admin has set up the material-request approval chain and the issue-type list.
insert into approval_chain_steps (org_id, position, role, label)
values ('30840000-0000-0000-0000-000000000001', 1, 'Project Manager', 'Manager');
insert into incident_types (org_id, label) values ('30840000-0000-0000-0000-000000000001', 'Near miss');
create temp table site_ids (id uuid) on commit drop;
create temp table usage_ids (id uuid) on commit drop;
create temp table request_ids (id uuid) on commit drop;
create temp table stock_ids (id uuid) on commit drop;
create temp table change_ids (id uuid) on commit drop;
grant all on site_ids to authenticated;
grant all on usage_ids to authenticated;
grant all on request_ids to authenticated;
grant all on stock_ids to authenticated;
grant all on change_ids to authenticated;
set local role authenticated;
set local request.jwt.claims = '{"sub":"30840000-0000-0000-0000-000000000002","role":"authenticated"}';

select lives_ok($$insert into site_ids select public.dsr_save_draft(jsonb_build_object(
  'id', null, 'client_request_id', '30840000-0000-0000-0000-000000000005',
  'work_order_id', '30840000-0000-0000-0000-000000000004', 'work_date', '2026-03-10',
  'variant_id', null, 'start_time', '07:00', 'end_time', '16:00', 'weather_id', null,
  'weather_note', null, 'note', null, 'progress', '[]'::jsonb, 'idle', '[]'::jsonb, 'consumables', '[]'::jsonb))$$,
  'AC-ACG-029 Engineer saves a site report with the catalog payload');
select is((select status from daily_site_reports where id = (select id from site_ids)), 'draft', 'report starts in draft');
select lives_ok($$select public.dsr_submit((select id from site_ids))$$, 'AC-ACG-029 Engineer submits their report');
select is((select status from daily_site_reports where id = (select id from site_ids)), 'submitted', 'report is submitted');
select lives_ok($$insert into usage_ids select (public.save_equipment_usage(jsonb_build_object(
  'asset_id', '30840000-0000-0000-0000-000000000006', 'project_id', '30840000-0000-0000-0000-000000000003',
  'work_date', '2026-03-10', 'quantity', 1, 'unit', 'hours', 'kind', 'work'))->>'id')::uuid$$,
  'AC-ACG-029 Engineer saves equipment usage with the catalog payload');
select is((select status from equipment_usage_entries where id = (select id from usage_ids))::text, 'Draft', 'usage starts in draft');
select lives_ok($$select public.transition_equipment_usage((select id from usage_ids), 'Submitted')$$, 'AC-ACG-029 Engineer submits their equipment usage');
select is((select status from equipment_usage_entries where id = (select id from usage_ids))::text, 'Submitted', 'usage is submitted');
select lives_ok($$insert into request_ids select public.mrq_save_draft(null,
  jsonb_build_object('work_order_id', '30840000-0000-0000-0000-000000000004', 'needed_by', current_date + 7, 'to_warehouse_id', null, 'note', null),
  jsonb_build_array(jsonb_build_object('item_id', '30840000-0000-0000-0000-000000000008', 'quantity', 2, 'over_plan_reason', 'site work')),
  '30840000-0000-0000-0000-000000000010')$$, 'AC-ACG-029 Engineer saves a material request');
select is((select status from material_requests where id = (select id from request_ids))::text, 'draft', 'material request starts as draft');
select lives_ok($$select public.mrq_submit((select id from request_ids), '30840000-0000-0000-0000-000000000011')$$, 'AC-ACG-029 Engineer submits the material request');
select lives_ok($$insert into stock_ids select public.create_stock_document(
  jsonb_build_object('kind', 'receive', 'warehouse_id', '30840000-0000-0000-0000-000000000009'),
  jsonb_build_array(jsonb_build_object('item_id', '30840000-0000-0000-0000-000000000008', 'quantity', '2', 'unit_cost', '1')),
  false, '30840000-0000-0000-0000-000000000012')$$, 'AC-ACG-029 keeper saves a stock draft');
select is((select status from stock_documents where id = (select id from stock_ids))::text, 'Draft', 'stock document stays in draft');
select lives_ok($$select public.save_stock_draft((select id from stock_ids),
  jsonb_build_object('kind', 'receive', 'warehouse_id', '30840000-0000-0000-0000-000000000009'),
  jsonb_build_array(jsonb_build_object('item_id', '30840000-0000-0000-0000-000000000008', 'quantity', '2', 'unit_cost', '1')))$$,
  'AC-ACG-029 keeper edits the stock draft');
select throws_ok($$select public.qcr_raise('30840000-0000-0000-0000-000000000004',
  '30840000-0000-0000-0000-000000000016',
  jsonb_build_array(jsonb_build_object('boq_item_id', '30840000-0000-0000-0000-000000000013', 'requested_quantity', '130', 'reason', 'Additional work')), null)$$,
  '42501', 'not authorized to raise a quantity change request', 'AC-ACG-029 Engineer is outside the quantity change role group');
set local request.jwt.claims = '{"sub":"30840000-0000-0000-0000-000000000018","role":"authenticated"}';
select lives_ok($$insert into change_ids select public.qcr_raise('30840000-0000-0000-0000-000000000004',
  '30840000-0000-0000-0000-000000000016',
  jsonb_build_array(jsonb_build_object('boq_item_id', '30840000-0000-0000-0000-000000000013', 'requested_quantity', '130', 'reason', 'Additional work')), null)$$,
  'AC-ACG-029 Project Manager raises a quantity change');
select is((select status from quantity_change_requests where id = (select id from change_ids))::text, 'draft', 'quantity change starts in draft');
select lives_ok($$select public.qcr_submit((select id from change_ids))$$, 'AC-ACG-029 Project Manager submits the quantity change');
select is((select status from quantity_change_requests where id = (select id from change_ids))::text, 'pending_approval', 'quantity change is submitted');
set local request.jwt.claims = '{"sub":"30840000-0000-0000-0000-000000000019","role":"authenticated"}';
select throws_ok($$select public.qcr_raise('30840000-0000-0000-0000-000000000099', null, '[]'::jsonb, null)$$, 'P0002', 'work order not found', 'AC-ACG-029 Admin reaches the quantity-change lookup');
select throws_ok($$select public.qcr_submit('30840000-0000-0000-0000-000000000099')$$, 'P0002', 'request not found', 'AC-ACG-029 Admin reaches the submission lookup');
set local request.jwt.claims = '{"sub":"30840000-0000-0000-0000-000000000020","role":"authenticated"}';
select throws_ok($$select public.qcr_raise('30840000-0000-0000-0000-000000000099', null, '[]'::jsonb, null)$$, 'P0002', 'work order not found', 'AC-ACG-029 Executive reaches the quantity-change lookup');
select throws_ok($$select public.qcr_submit('30840000-0000-0000-0000-000000000099')$$, 'P0002', 'request not found', 'AC-ACG-029 Executive reaches the submission lookup');
set local request.jwt.claims = '{"sub":"30840000-0000-0000-0000-000000000021","role":"authenticated"}';
select throws_ok($$select public.qcr_raise('30840000-0000-0000-0000-000000000099', null, '[]'::jsonb, null)$$, 'P0002', 'work order not found', 'AC-ACG-029 Finance reaches the quantity-change lookup');
select throws_ok($$select public.qcr_submit('30840000-0000-0000-0000-000000000099')$$, 'P0002', 'request not found', 'AC-ACG-029 Finance reaches the submission lookup');
set local request.jwt.claims = '{"sub":"30840000-0000-0000-0000-000000000002","role":"authenticated"}';
select lives_ok($$insert into incident_reports (incident_date, type, severity, location, description, project_id)
  values ('2026-03-10', 'Near miss', 'Low', 'Site', 'Observation', '30840000-0000-0000-0000-000000000003')$$,
  'AC-ACG-029 Engineer creates an incident');
select lives_ok($$insert into expense_claims (id, kind, title, purpose, project_id, budget_category)
  values ('30840000-0000-0000-0000-000000000017', 'claim', 'Expense', 'Materials', null, null)$$,
  'AC-ACG-029 Engineer creates an expense claim draft');
select lives_ok($$insert into expense_claim_lines (claim_id, expense_date, expense_type, description, amount)
  values ('30840000-0000-0000-0000-000000000017', '2026-03-10', 'Travel', 'Trip', 10)$$,
  'AC-ACG-029 Engineer adds the claim line');
select lives_ok($$select public.transition_expense_claim('30840000-0000-0000-0000-000000000017', 'Submitted')$$,
  'AC-ACG-029 Engineer submits the claim');
select * from finish();
rollback;
