-- default_approvers.test.sql — the defaults that work without an Admin setting (default-approvers.spec.md).
-- AC-001 Buyer orders by default · AC-002 Admin saves an explicit list (an empty one refuses) and resets to the default ·
-- AC-007 Project Control Manager reviews quantity changes by default, never the author, editor or submitter; an Engineer and a
-- reviewer of another organisation are refused. Migration under test: 2819_default_approvers.sql.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   actor_may_order_purchases: replace array['buyer'] by array[]::text[] ...... 'AC-001 Buyer may order by default'
--   actor_may_order_purchases: drop the org_built_in_roles_enabled guard ....... 'AC-001 built-in roles off: nobody orders by default'
--   po_set_order_job_roles: store coalesce(p_keys, '{}') instead of p_keys ..... 'AC-002 explicit empty overrides the Buyer default' stays, 'AC-002 reset restores Buyer' goes red
--   organizations.quantity_change_approver_roles default -> '{}' ............... 'AC-007 control manager is a default reviewer'
--   (qcr_assert_approver SoD lines are mutation-checked in 1810_change_review.test.sql)
begin;
create extension if not exists pgtap;
select plan(12);

insert into organizations (id, name, built_in_roles_enabled) values
  ('18420000-0000-0000-0000-00000000000a', 'RTD Buy Org', true),
  ('18420000-0000-0000-0000-00000000000b', 'RTD Buy Off Org', true);
insert into auth.users (id, email) values
  ('18420000-0000-0000-0000-0000000000a1', 'rtdb-admin@example.com'),
  ('18420000-0000-0000-0000-0000000000a2', 'rtdb-buyer@example.com'),
  ('18420000-0000-0000-0000-0000000000a3', 'rtdb-store@example.com'),
  ('18420000-0000-0000-0000-0000000000a4', 'rtdb-eng@example.com'),
  ('18420000-0000-0000-0000-0000000000a5', 'rtdb-pm@example.com'),
  ('18420000-0000-0000-0000-0000000000b1', 'rtdb-off-admin@example.com'),
  ('18420000-0000-0000-0000-0000000000b2', 'rtdb-off-buyer@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('18420000-0000-0000-0000-0000000000a1', '18420000-0000-0000-0000-00000000000a', 'RTDB Admin', 'rtdb-admin@example.com', 'Admin', 'active', null),
  ('18420000-0000-0000-0000-0000000000a2', '18420000-0000-0000-0000-00000000000a', 'RTDB Buyer', 'rtdb-buyer@example.com', 'Engineer', 'active', 'buyer'),
  ('18420000-0000-0000-0000-0000000000a3', '18420000-0000-0000-0000-00000000000a', 'RTDB Store', 'rtdb-store@example.com', 'Engineer', 'active', 'storekeeper'),
  ('18420000-0000-0000-0000-0000000000a4', '18420000-0000-0000-0000-00000000000a', 'RTDB Eng',   'rtdb-eng@example.com',   'Engineer', 'active', null),
  ('18420000-0000-0000-0000-0000000000a5', '18420000-0000-0000-0000-00000000000a', 'RTDB PM',    'rtdb-pm@example.com',    'Project Manager', 'active', null),
  ('18420000-0000-0000-0000-0000000000b1', '18420000-0000-0000-0000-00000000000b', 'RTDB Off',   'rtdb-off-admin@example.com', 'Admin', 'active', null),
  ('18420000-0000-0000-0000-0000000000b2', '18420000-0000-0000-0000-00000000000b', 'RTDB Off Buyer', 'rtdb-off-buyer@example.com', 'Engineer', 'active', 'buyer');
-- a profile cannot be given a built-in role while the organisation has them off, so the organisation is switched off afterwards
update organizations set built_in_roles_enabled = false where id = '18420000-0000-0000-0000-00000000000b';
insert into companies (id, org_id, name, type) values
  ('18420000-0000-0000-0000-0000000000d1', '18420000-0000-0000-0000-00000000000a', 'RTD Supplier', 'Vendor');
-- an order names its supplier (1580's gate), so every purchase here has one
insert into procurements (id, org_id, title, status, currency, requested_by_id, vendor_id) values
  ('18420000-0000-0000-0000-0000000000c1', '18420000-0000-0000-0000-00000000000a', 'Approved purchase',  'Approved',  'IDR', '18420000-0000-0000-0000-0000000000a5', '18420000-0000-0000-0000-0000000000d1'),
  ('18420000-0000-0000-0000-0000000000c2', '18420000-0000-0000-0000-00000000000a', 'Draft purchase',     'Draft',     'IDR', '18420000-0000-0000-0000-0000000000a5', '18420000-0000-0000-0000-0000000000d1'),
  ('18420000-0000-0000-0000-0000000000c3', '18420000-0000-0000-0000-00000000000a', 'Requested purchase', 'Requested', 'IDR', '18420000-0000-0000-0000-0000000000a5', '18420000-0000-0000-0000-0000000000d1'),
  ('18420000-0000-0000-0000-0000000000c4', '18420000-0000-0000-0000-00000000000a', 'Second approved',    'Approved',  'IDR', '18420000-0000-0000-0000-0000000000a5', '18420000-0000-0000-0000-0000000000d1'),
  ('18420000-0000-0000-0000-0000000000c5', '18420000-0000-0000-0000-00000000000a', 'Billed purchase',    'Received',  'IDR', '18420000-0000-0000-0000-0000000000a5', '18420000-0000-0000-0000-0000000000d1');
-- the bill and the payment sit on their own purchase (c5): a bill on a purchase moves its step forward, so none is on the ones ordered here
insert into procurement_invoices (id, org_id, procurement_id, vi_number, invoice_date, status, amount, tax_treatment, tax_amount, currency) values
  ('18420000-0000-0000-0000-0000000000e1', '18420000-0000-0000-0000-00000000000a', '18420000-0000-0000-0000-0000000000c5', 'VI-RTD-1', '2026-11-20', 'Received', 1000, 'exclusive', 0, 'IDR');
insert into payments (id, org_id, procurement_id, pay_number, status, date, amount, currency) values
  ('18420000-0000-0000-0000-0000000000f1', '18420000-0000-0000-0000-00000000000a', '18420000-0000-0000-0000-0000000000c5', 'PAY-RTD-1', 'Scheduled', '2026-11-21', 1000, 'IDR');

create or replace function pg_temp._as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp._as(uuid) to authenticated;
set local role authenticated;

select pg_temp._as('18420000-0000-0000-0000-0000000000a2');
select is(public.actor_may_order_purchases(), true, 'AC-001 Buyer may order by default');
select pg_temp._as('18420000-0000-0000-0000-0000000000b2');
select is(public.actor_may_order_purchases(), false, 'AC-001 built-in roles off: nobody orders by default');
select pg_temp._as('18420000-0000-0000-0000-0000000000a2');
select pg_temp._as('18420000-0000-0000-0000-0000000000a3');
select is(public.actor_may_order_purchases(), false, 'AC-001 a different job role cannot order by default');
select pg_temp._as('18420000-0000-0000-0000-0000000000a1');
select is(po_set_order_job_roles(array[]::text[]), array[]::text[], 'AC-002 Admin can save an explicit empty list');
select pg_temp._as('18420000-0000-0000-0000-0000000000a2');
select is(public.actor_may_order_purchases(), false, 'AC-002 explicit empty overrides the Buyer default');
select pg_temp._as('18420000-0000-0000-0000-0000000000a1');
select is(po_set_order_job_roles(null), null::text[], 'AC-002 Admin can reset to the default');
select pg_temp._as('18420000-0000-0000-0000-0000000000a2');
select is(public.actor_may_order_purchases(), true, 'AC-002 reset restores Buyer');

reset role;
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  ('18100000-0000-0000-0000-0000000000a1', 'CHR Org A', 'USD', 'UTC', true),
  ('18100000-0000-0000-0000-0000000000a2', 'CHR Org B', 'USD', 'UTC', true);
insert into auth.users (id, email) values
  ('18100000-0000-0000-0000-0000000000b1', 'chr-author@example.com'),
  ('18100000-0000-0000-0000-0000000000b2', 'chr-pcm@example.com'),
  ('18100000-0000-0000-0000-0000000000b3', 'chr-admin@example.com'),
  ('18100000-0000-0000-0000-0000000000b4', 'chr-eng@example.com'),
  ('18100000-0000-0000-0000-0000000000b5', 'chr-pcm-foreign@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('18100000-0000-0000-0000-0000000000b1', '18100000-0000-0000-0000-0000000000a1', 'CHR Author', 'chr-author@example.com', 'Project Manager', 'active', null),
  ('18100000-0000-0000-0000-0000000000b2', '18100000-0000-0000-0000-0000000000a1', 'CHR Control', 'chr-pcm@example.com', 'Project Manager', 'active', 'project_control_manager'),
  ('18100000-0000-0000-0000-0000000000b3', '18100000-0000-0000-0000-0000000000a1', 'CHR Admin', 'chr-admin@example.com', 'Admin', 'active', null),
  ('18100000-0000-0000-0000-0000000000b4', '18100000-0000-0000-0000-0000000000a1', 'CHR Engineer', 'chr-eng@example.com', 'Engineer', 'active', null),
  ('18100000-0000-0000-0000-0000000000b5', '18100000-0000-0000-0000-0000000000a2', 'CHR Foreign Control', 'chr-pcm-foreign@example.com', 'Project Manager', 'active', 'project_control_manager');
insert into projects (id, org_id, name, status, currency, project_manager_id) values
  ('18100000-0000-0000-0000-0000000000c1', '18100000-0000-0000-0000-0000000000a1', 'CHR Contract', 'Ongoing Project', 'USD', '18100000-0000-0000-0000-0000000000b1');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('18100000-0000-0000-0000-0000000000e1', '18100000-0000-0000-0000-0000000000a1', '18100000-0000-0000-0000-0000000000c1', 'WO issued', 'Issued', 100000, 'exclusive', 0);
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate, earning_basis) values
  ('18100000-0000-0000-0000-0000000000f1', '18100000-0000-0000-0000-0000000000a1', '18100000-0000-0000-0000-0000000000c1', 'EXC', 'Excavation', 'm3', 1000, 50, 'unit_rate'),
  ('18100000-0000-0000-0000-0000000000f2', '18100000-0000-0000-0000-0000000000a1', '18100000-0000-0000-0000-0000000000c1', 'ROAD', 'Road', 'm', 200, 100, 'unit_rate'),
  ('18100000-0000-0000-0000-0000000000f3', '18100000-0000-0000-0000-0000000000a1', '18100000-0000-0000-0000-0000000000c1', 'WALL', 'Wall', 'm2', 100, 100, 'unit_rate'),
  ('18100000-0000-0000-0000-0000000000f4', '18100000-0000-0000-0000-0000000000a1', '18100000-0000-0000-0000-0000000000c1', 'PIPE', 'Pipe', 'm', 100, 100, 'unit_rate');
insert into work_order_lines (org_id, work_order_id, boq_item_id, quantity) values
  ('18100000-0000-0000-0000-0000000000a1', '18100000-0000-0000-0000-0000000000e1', '18100000-0000-0000-0000-0000000000f1', 600),
  ('18100000-0000-0000-0000-0000000000a1', '18100000-0000-0000-0000-0000000000e1', '18100000-0000-0000-0000-0000000000f2', 100),
  ('18100000-0000-0000-0000-0000000000a1', '18100000-0000-0000-0000-0000000000e1', '18100000-0000-0000-0000-0000000000f3', 100),
  ('18100000-0000-0000-0000-0000000000a1', '18100000-0000-0000-0000-0000000000e1', '18100000-0000-0000-0000-0000000000f4', 100);
insert into project_progress_entries (id, org_id, project_id, month, pct_complete) values
  ('18100000-0000-0000-0000-000000000d01', '18100000-0000-0000-0000-0000000000a1', '18100000-0000-0000-0000-0000000000c1', '2026-02-01', 50);
insert into progress_assessment_quantities (org_id, entry_id, boq_item_id, quantity_to_date) values
  ('18100000-0000-0000-0000-0000000000a1', '18100000-0000-0000-0000-000000000d01', '18100000-0000-0000-0000-0000000000f1', 1040),
  ('18100000-0000-0000-0000-0000000000a1', '18100000-0000-0000-0000-000000000d01', '18100000-0000-0000-0000-0000000000f2', 250),
  ('18100000-0000-0000-0000-0000000000a1', '18100000-0000-0000-0000-000000000d01', '18100000-0000-0000-0000-0000000000f3', 120),
  ('18100000-0000-0000-0000-0000000000a1', '18100000-0000-0000-0000-000000000d01', '18100000-0000-0000-0000-0000000000f4', 130);
create temp table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated;


select is((select quantity_change_approver_roles from organizations where id = '18100000-0000-0000-0000-0000000000a1'), array['project_control_manager'], 'AC-007 control manager is a default reviewer');
set local role authenticated;
select pg_temp._as('18100000-0000-0000-0000-0000000000b1');
insert into ids select 'r1', qcr_raise('18100000-0000-0000-0000-0000000000e1', null, '[{"boq_item_id":"18100000-0000-0000-0000-0000000000f1","requested_quantity":1100,"reason":"Change"}]'::jsonb);
select qcr_submit((select v from ids where k = 'r1'));
select pg_temp._as('18100000-0000-0000-0000-0000000000b2');
select is((select can_approve from qcr_approval_state((select v from ids where k = 'r1'))), true, 'AC-007 default control manager can review');
select qcr_return((select v from ids where k = 'r1'), 'Revise');
select qcr_update_draft((select v from ids where k = 'r1'), null, 'Revised');
select qcr_submit((select v from ids where k = 'r1'));
select throws_ok($$select qcr_approve((select v from ids where k = 'r1'))$$, '42501', 'QCR_SOD_AUTHOR: separation of duties: the person who raised, edited or submitted a request cannot approve it; ask another reviewer', 'AC-007 default reviewer cannot approve their own edits');
set local request.jwt.claims = '{"sub":"18100000-0000-0000-0000-0000000000b4","role":"authenticated"}';
select throws_ok($$select qcr_approve((select v from ids where k = 'r1'))$$, '42501',
  'QCR_NOT_APPROVER: your role cannot approve or return quantity change requests; ask an approver, or an Admin to add your role to the reviewer list',
  'AC-007 an Engineer is refused');
set local request.jwt.claims = '{"sub":"18100000-0000-0000-0000-0000000000b5","role":"authenticated"}';
select throws_ok($$select qcr_approve((select v from ids where k = 'r1'))$$, 'P0002', 'request not found', 'AC-007 a Project Control Manager of another organisation is refused');
select * from finish();
rollback;
