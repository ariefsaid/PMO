-- 3019_management_pack_earned_one_pass.test.sql. Migration under test: 3019_management_pack_earned_one_pass.sql.
-- The pack computes earned value for every project and month in one pass. It must equal the per-project function
-- project_line_earned for every (project, month), count submitted invoices as the page did, and name each manager.
-- Cast, org A: PM a1 (manages P1) · FIN a2 · EXEC a3 · ENG a4 · OPM a5 (refused) · org B: PM b1.
begin;
create extension if not exists pgtap;
select plan(32);

insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  ('30150000-0000-0000-0000-00000000000a', 'One Pass Org A', 'IDR', 'Asia/Jakarta', true),
  ('30150000-0000-0000-0000-00000000000b', 'One Pass Org B', 'IDR', 'UTC', true);
insert into auth.users (id, email) values
  ('30150000-0000-0000-0000-0000000000a1', 'op-pm@example.invalid'), ('30150000-0000-0000-0000-0000000000a2', 'op-fin@example.invalid'),
  ('30150000-0000-0000-0000-0000000000a3', 'op-exec@example.invalid'), ('30150000-0000-0000-0000-0000000000a4', 'op-eng@example.invalid'),
  ('30150000-0000-0000-0000-0000000000a5', 'op-opm@example.invalid'), ('30150000-0000-0000-0000-0000000000b1', 'op-pm-b@example.invalid');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('30150000-0000-0000-0000-0000000000a1', '30150000-0000-0000-0000-00000000000a', 'One Pass PM',   'op-pm@example.invalid',   'Project Manager', 'active', 'project_manager'),
  ('30150000-0000-0000-0000-0000000000a2', '30150000-0000-0000-0000-00000000000a', 'One Pass Fin',  'op-fin@example.invalid',  'Finance',         'active', null),
  ('30150000-0000-0000-0000-0000000000a3', '30150000-0000-0000-0000-00000000000a', 'One Pass Exec', 'op-exec@example.invalid', 'Executive',       'active', null),
  ('30150000-0000-0000-0000-0000000000a4', '30150000-0000-0000-0000-00000000000a', 'One Pass Eng',  'op-eng@example.invalid',  'Engineer',        'active', null),
  ('30150000-0000-0000-0000-0000000000a5', '30150000-0000-0000-0000-00000000000a', 'One Pass OPM',  'op-opm@example.invalid',  'Project Manager', 'active', 'operational_manager'),
  ('30150000-0000-0000-0000-0000000000b1', '30150000-0000-0000-0000-00000000000b', 'One Pass PM B', 'op-pm-b@example.invalid', 'Project Manager', 'active', 'project_manager');

-- P1 (managed) and P2 (no manager) carry contract lines. P3 has none. P4 is org B's.
insert into projects (id, org_id, name, status, contract_value, tax_treatment, tax_amount, project_manager_id, currency) values
  ('30150000-0000-0000-0000-0000000000c1', '30150000-0000-0000-0000-00000000000a', 'OP P1 managed',   'Ongoing Project', 90000, 'exclusive', 0, '30150000-0000-0000-0000-0000000000a1', 'IDR'),
  ('30150000-0000-0000-0000-0000000000c2', '30150000-0000-0000-0000-00000000000a', 'OP P2 unmanaged', 'Ongoing Project', 40000, 'exclusive', 0, null, 'IDR'),
  ('30150000-0000-0000-0000-0000000000c3', '30150000-0000-0000-0000-00000000000a', 'OP P3 no lines',  'Ongoing Project', 10000, 'exclusive', 0, null, 'IDR'),
  ('30150000-0000-0000-0000-0000000000c4', '30150000-0000-0000-0000-00000000000b', 'OP P4 other org', 'Ongoing Project', 70000, 'exclusive', 0, '30150000-0000-0000-0000-0000000000b1', 'IDR');
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate, earning_basis, line_no) values
  ('30150000-0000-0000-0000-0000000000e1', '30150000-0000-0000-0000-00000000000a', '30150000-0000-0000-0000-0000000000c1', 'L1', 'Line 1', 'm', 100, 500, 'unit_rate', 1),
  ('30150000-0000-0000-0000-0000000000e2', '30150000-0000-0000-0000-00000000000a', '30150000-0000-0000-0000-0000000000c1', 'L2', 'Line 2', 'm', 50, 1000, 'unit_rate', 2),
  ('30150000-0000-0000-0000-0000000000e3', '30150000-0000-0000-0000-00000000000a', '30150000-0000-0000-0000-0000000000c2', 'L1', 'Line 1', 'm', 20, 750, 'unit_rate', 1),
  ('30150000-0000-0000-0000-0000000000e4', '30150000-0000-0000-0000-00000000000b', '30150000-0000-0000-0000-0000000000c4', 'L1', 'Line 1', 'm', 10, 999, 'unit_rate', 1);

-- Work orders: W1 stays issued with a stage acceptance (confirmed mid-window) then a later one; W2 is closed by a final acceptance; W3 is on P2.
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('30150000-0000-0000-0000-0000000000f1', '30150000-0000-0000-0000-00000000000a', '30150000-0000-0000-0000-0000000000c1', 'OP W1 issued', 'Issued', 40000, 'exclusive', 0),
  ('30150000-0000-0000-0000-0000000000f2', '30150000-0000-0000-0000-00000000000a', '30150000-0000-0000-0000-0000000000c1', 'OP W2 closes', 'Issued', 20000, 'exclusive', 0),
  ('30150000-0000-0000-0000-0000000000f3', '30150000-0000-0000-0000-00000000000a', '30150000-0000-0000-0000-0000000000c2', 'OP W3 other project', 'Issued', 9000, 'exclusive', 0),
  ('30150000-0000-0000-0000-0000000000f4', '30150000-0000-0000-0000-00000000000a', '30150000-0000-0000-0000-0000000000c1', 'OP W4 cancelled', 'Issued', 1000, 'exclusive', 0);
insert into work_order_lines (org_id, work_order_id, boq_item_id, quantity) values
  ('30150000-0000-0000-0000-00000000000a', '30150000-0000-0000-0000-0000000000f1', '30150000-0000-0000-0000-0000000000e1', 60), ('30150000-0000-0000-0000-00000000000a', '30150000-0000-0000-0000-0000000000f1', '30150000-0000-0000-0000-0000000000e2', 30),
  ('30150000-0000-0000-0000-00000000000a', '30150000-0000-0000-0000-0000000000f2', '30150000-0000-0000-0000-0000000000e1', 20),
  ('30150000-0000-0000-0000-00000000000a', '30150000-0000-0000-0000-0000000000f3', '30150000-0000-0000-0000-0000000000e3', 20),
  ('30150000-0000-0000-0000-00000000000a', '30150000-0000-0000-0000-0000000000f4', '30150000-0000-0000-0000-0000000000e1', 5);
update work_orders set status = 'Cancelled' where id = '30150000-0000-0000-0000-0000000000f4';
insert into work_order_acceptances (id, org_id, project_id, work_order_id, acceptance_date, is_final, status, prepared_by, confirmed_by, confirmed_at, confirm_basis) values
  ('30150000-0000-0000-0000-000000000a51', '30150000-0000-0000-0000-00000000000a', '30150000-0000-0000-0000-0000000000c1', '30150000-0000-0000-0000-0000000000f1', current_date, false, 'Confirmed', '30150000-0000-0000-0000-0000000000a1', '30150000-0000-0000-0000-0000000000a2', date_trunc('month', now()) - interval '45 days', 'standard'),
  ('30150000-0000-0000-0000-000000000a52', '30150000-0000-0000-0000-00000000000a', '30150000-0000-0000-0000-0000000000c1', '30150000-0000-0000-0000-0000000000f1', current_date, false, 'Confirmed', '30150000-0000-0000-0000-0000000000a1', '30150000-0000-0000-0000-0000000000a2', date_trunc('month', now()) - interval '10 days', 'standard'),
  ('30150000-0000-0000-0000-000000000a53', '30150000-0000-0000-0000-00000000000a', '30150000-0000-0000-0000-0000000000c1', '30150000-0000-0000-0000-0000000000f2', current_date, true,  'Confirmed', '30150000-0000-0000-0000-0000000000a1', '30150000-0000-0000-0000-0000000000a2', date_trunc('month', now()) - interval '20 days', 'standard'),
  ('30150000-0000-0000-0000-000000000a54', '30150000-0000-0000-0000-00000000000a', '30150000-0000-0000-0000-0000000000c1', '30150000-0000-0000-0000-0000000000f1', current_date, false, 'Draft', '30150000-0000-0000-0000-0000000000a1', null, null, null),
  ('30150000-0000-0000-0000-000000000a55', '30150000-0000-0000-0000-00000000000a', '30150000-0000-0000-0000-0000000000c2', '30150000-0000-0000-0000-0000000000f3', current_date, false, 'Confirmed', '30150000-0000-0000-0000-0000000000a1', '30150000-0000-0000-0000-0000000000a2', date_trunc('month', now()) - interval '5 days', 'standard'),
  -- Jakarta month boundary: 3 hours before the UTC month start is the previous month in UTC and already this month in Jakarta.
  ('30150000-0000-0000-0000-000000000a56', '30150000-0000-0000-0000-00000000000a', '30150000-0000-0000-0000-0000000000c1', '30150000-0000-0000-0000-0000000000f1', current_date, false, 'Confirmed', '30150000-0000-0000-0000-0000000000a1', '30150000-0000-0000-0000-0000000000a2', date_trunc('month', now()) - interval '3 hours', 'standard'),
  -- confirmed after the window cutoff: counts in no month of the pack
  ('30150000-0000-0000-0000-000000000a57', '30150000-0000-0000-0000-00000000000a', '30150000-0000-0000-0000-0000000000c2', '30150000-0000-0000-0000-0000000000f3', current_date, false, 'Confirmed', '30150000-0000-0000-0000-0000000000a1', '30150000-0000-0000-0000-0000000000a2', date_trunc('month', now()) + interval '40 days', 'standard');
insert into work_order_acceptance_lines (acceptance_id, boq_item_id, quantity) values
  ('30150000-0000-0000-0000-000000000a51', '30150000-0000-0000-0000-0000000000e1', 10), ('30150000-0000-0000-0000-000000000a51', '30150000-0000-0000-0000-0000000000e2', 5),
  ('30150000-0000-0000-0000-000000000a52', '30150000-0000-0000-0000-0000000000e1', 25), ('30150000-0000-0000-0000-000000000a52', '30150000-0000-0000-0000-0000000000e2', 12),
  ('30150000-0000-0000-0000-000000000a53', '30150000-0000-0000-0000-0000000000e1', 20),
  ('30150000-0000-0000-0000-000000000a54', '30150000-0000-0000-0000-0000000000e1', 99),
  ('30150000-0000-0000-0000-000000000a55', '30150000-0000-0000-0000-0000000000e3', 8),
  ('30150000-0000-0000-0000-000000000a56', '30150000-0000-0000-0000-0000000000e1', 7),
  ('30150000-0000-0000-0000-000000000a57', '30150000-0000-0000-0000-0000000000e3', 15);

set pmo.confirming_work_order_acceptance = 'on';
update work_orders set status = 'Closed', closing_acceptance_id = '30150000-0000-0000-0000-000000000a53', closing_value = 10000 where id = '30150000-0000-0000-0000-0000000000f2';
reset pmo.confirming_work_order_acceptance;

-- Invoices: P1 has Submitted, Unpaid, Paid, a paired PMO copy, Draft and Cancelled; one is unassigned; P2 has one.
insert into sales_invoices (id, org_id, project_id, invoice_date, amount, tax_treatment, tax_amount, currency, status) values
  ('30150000-0000-0000-0000-0000000005e0', '30150000-0000-0000-0000-00000000000a', null, current_date, 1000, 'exclusive', 0, 'IDR', 'Unpaid');
-- Org B has one submitted invoice on P4: org A must never count it.
insert into sales_invoices (id, org_id, project_id, invoice_date, amount, tax_treatment, tax_amount, currency, status) values
  ('30150000-0000-0000-0000-0000000005b2', '30150000-0000-0000-0000-00000000000b', '30150000-0000-0000-0000-0000000000c4', current_date, 7000, 'exclusive', 0, 'IDR', 'Submitted');
insert into sales_invoices (id, org_id, project_id, invoice_date, amount, tax_treatment, tax_amount, currency, status,
                            paired_erp_invoice_id, paired_at, paired_by, paired_filled) values
  ('30150000-0000-0000-0000-0000000005a1', '30150000-0000-0000-0000-00000000000a', '30150000-0000-0000-0000-0000000000c1', current_date, 1000, 'exclusive', 0, 'IDR', 'Submitted', null, null, null, null),
  ('30150000-0000-0000-0000-0000000005a2', '30150000-0000-0000-0000-00000000000a', '30150000-0000-0000-0000-0000000000c1', current_date, 2000, 'exclusive', 0, 'IDR', 'Unpaid', null, null, null, null),
  ('30150000-0000-0000-0000-0000000005a3', '30150000-0000-0000-0000-00000000000a', '30150000-0000-0000-0000-0000000000c1', null, 3000, 'exclusive', 0, 'IDR', 'Paid', null, null, null, null),
  ('30150000-0000-0000-0000-0000000005a4', '30150000-0000-0000-0000-00000000000a', '30150000-0000-0000-0000-0000000000c1', current_date, 4000, 'exclusive', 0, 'USD', 'Paid', null, null, null, null),
  ('30150000-0000-0000-0000-0000000005a5', '30150000-0000-0000-0000-00000000000a', '30150000-0000-0000-0000-0000000000c1', current_date, 5000, 'exclusive', 0, 'IDR', 'Draft', null, null, null, null),
  ('30150000-0000-0000-0000-0000000005a6', '30150000-0000-0000-0000-00000000000a', '30150000-0000-0000-0000-0000000000c1', current_date, 6000, 'exclusive', 0, 'IDR', 'Cancelled', null, null, null, null),
  ('30150000-0000-0000-0000-0000000005a7', '30150000-0000-0000-0000-00000000000a', '30150000-0000-0000-0000-0000000000c1', current_date, 7000, 'exclusive', 0, 'IDR', 'Unpaid',
   '30150000-0000-0000-0000-0000000005e0', now(), '30150000-0000-0000-0000-0000000000a2', '{}'::jsonb),
  ('30150000-0000-0000-0000-0000000005b1', '30150000-0000-0000-0000-00000000000a', '30150000-0000-0000-0000-0000000000c2', current_date, 8000, 'exclusive', 0, 'IDR', 'Submitted', null, null, null, null);

set local role authenticated;
set local request.jwt.claims = '{"sub":"30150000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select lives_ok($$select public.record_progress_assessment('30150000-0000-0000-0000-0000000000c1', (date_trunc('month', now()) - interval '1 month')::date,
  '[{"boq_item_id":"30150000-0000-0000-0000-0000000000e1","quantity_to_date":30},{"boq_item_id":"30150000-0000-0000-0000-0000000000e2","quantity_to_date":10}]'::jsonb)$$,
  'P1 assessment recorded last month');
select lives_ok($$select public.record_progress_assessment('30150000-0000-0000-0000-0000000000c1', date_trunc('month', now())::date,
  '[{"boq_item_id":"30150000-0000-0000-0000-0000000000e1","quantity_to_date":70},{"boq_item_id":"30150000-0000-0000-0000-0000000000e2","quantity_to_date":40}]'::jsonb)$$,
  'P1 assessment recorded this month');
-- A percent-only entry on P2: an entry with no assessment quantities, so earned follows the lines alone.
set local request.jwt.claims = '{"sub":"30150000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select lives_ok($$select public.record_project_progress('30150000-0000-0000-0000-0000000000c2', date_trunc('month', now())::date, 40)$$,
  'P2 percent-only progress recorded by Finance');

-- ── Finance ──
set local request.jwt.claims = '{"sub":"30150000-0000-0000-0000-0000000000a2","role":"authenticated"}';
do $$ begin perform set_config('op.a2', public.get_management_pack()::text, true); end $$;
select is((select count(*)::int from jsonb_array_elements(current_setting('op.a2')::jsonb -> 'earned') e
            where (e ->> 'earned_value')::numeric is distinct from
                  (select coalesce(sum(r.earned_value), 0) from public.project_line_earned((e ->> 'project_id')::uuid, (e ->> 'month')::date) r)), 0,
  'Finance: every pack earned value equals the per-project function for its month');
select is((select jsonb_array_length(current_setting('op.a2')::jsonb -> 'earned')),
  (select count(*)::int from jsonb_array_elements(current_setting('op.a2')::jsonb -> 'projects') p
    cross join generate_series((current_setting('op.a2')::jsonb ->> 'from')::date - interval '1 month', (current_setting('op.a2')::jsonb ->> 'to')::date, interval '1 month') m
   where exists (select 1 from public.boq_items b where b.project_id = (p ->> 'id')::uuid)),
  'Finance: one earned row per contract-line project and month');
select is((select count(*)::int from (
    (select (c ->> 'project_id')::uuid, c ->> 'currency', (c ->> 'invoice_count')::int
       from jsonb_array_elements(current_setting('op.a2')::jsonb -> 'invoice_counts') c
     except
     select i.project_id, coalesce(i.currency, ''), count(*)::int from public.sales_invoices i
      where i.status in ('Submitted', 'Unpaid', 'Paid') and i.paired_erp_invoice_id is null group by 1, 2)
    union all
    (select i.project_id, coalesce(i.currency, ''), count(*)::int from public.sales_invoices i
      where i.status in ('Submitted', 'Unpaid', 'Paid') and i.paired_erp_invoice_id is null group by 1, 2
     except
     select (c ->> 'project_id')::uuid, c ->> 'currency', (c ->> 'invoice_count')::int
       from jsonb_array_elements(current_setting('op.a2')::jsonb -> 'invoice_counts') c)) d), 0,
  'Finance: invoice_counts equal the reference count query');
select is((select count(*)::int from jsonb_array_elements(current_setting('op.a2')::jsonb -> 'projects') p where p ->> 'id' = '30150000-0000-0000-0000-0000000000c4'), 0,
  'Finance: no other organisation project in the pack');

-- ── Executive ──
set local request.jwt.claims = '{"sub":"30150000-0000-0000-0000-0000000000a3","role":"authenticated"}';
do $$ begin perform set_config('op.a3', public.get_management_pack()::text, true); end $$;
select is((select count(*)::int from jsonb_array_elements(current_setting('op.a3')::jsonb -> 'earned') e
            where (e ->> 'earned_value')::numeric is distinct from
                  (select coalesce(sum(r.earned_value), 0) from public.project_line_earned((e ->> 'project_id')::uuid, (e ->> 'month')::date) r)), 0,
  'Executive: every pack earned value equals the per-project function for its month');
select is((select jsonb_array_length(current_setting('op.a3')::jsonb -> 'earned')),
  (select count(*)::int from jsonb_array_elements(current_setting('op.a3')::jsonb -> 'projects') p
    cross join generate_series((current_setting('op.a3')::jsonb ->> 'from')::date - interval '1 month', (current_setting('op.a3')::jsonb ->> 'to')::date, interval '1 month') m
   where exists (select 1 from public.boq_items b where b.project_id = (p ->> 'id')::uuid)),
  'Executive: one earned row per contract-line project and month');
select is((select count(*)::int from (
    (select (c ->> 'project_id')::uuid, c ->> 'currency', (c ->> 'invoice_count')::int
       from jsonb_array_elements(current_setting('op.a3')::jsonb -> 'invoice_counts') c
     except
     select i.project_id, coalesce(i.currency, ''), count(*)::int from public.sales_invoices i
      where i.status in ('Submitted', 'Unpaid', 'Paid') and i.paired_erp_invoice_id is null group by 1, 2)
    union all
    (select i.project_id, coalesce(i.currency, ''), count(*)::int from public.sales_invoices i
      where i.status in ('Submitted', 'Unpaid', 'Paid') and i.paired_erp_invoice_id is null group by 1, 2
     except
     select (c ->> 'project_id')::uuid, c ->> 'currency', (c ->> 'invoice_count')::int
       from jsonb_array_elements(current_setting('op.a3')::jsonb -> 'invoice_counts') c)) d), 0,
  'Executive: invoice_counts equal the reference count query');
select is((select count(*)::int from jsonb_array_elements(current_setting('op.a3')::jsonb -> 'projects') p where p ->> 'id' = '30150000-0000-0000-0000-0000000000c4'), 0,
  'Executive: no other organisation project in the pack');

-- ── Project Manager ──
set local request.jwt.claims = '{"sub":"30150000-0000-0000-0000-0000000000a1","role":"authenticated"}';
do $$ begin perform set_config('op.a1', public.get_management_pack()::text, true); end $$;
select is((select count(*)::int from jsonb_array_elements(current_setting('op.a1')::jsonb -> 'earned') e
            where (e ->> 'earned_value')::numeric is distinct from
                  (select coalesce(sum(r.earned_value), 0) from public.project_line_earned((e ->> 'project_id')::uuid, (e ->> 'month')::date) r)), 0,
  'Project Manager: every pack earned value equals the per-project function for its month');
select is((select jsonb_array_length(current_setting('op.a1')::jsonb -> 'earned')),
  (select count(*)::int from jsonb_array_elements(current_setting('op.a1')::jsonb -> 'projects') p
    cross join generate_series((current_setting('op.a1')::jsonb ->> 'from')::date - interval '1 month', (current_setting('op.a1')::jsonb ->> 'to')::date, interval '1 month') m
   where exists (select 1 from public.boq_items b where b.project_id = (p ->> 'id')::uuid)),
  'Project Manager: one earned row per contract-line project and month');
select is((select count(*)::int from (
    (select (c ->> 'project_id')::uuid, c ->> 'currency', (c ->> 'invoice_count')::int
       from jsonb_array_elements(current_setting('op.a1')::jsonb -> 'invoice_counts') c
     except
     select i.project_id, coalesce(i.currency, ''), count(*)::int from public.sales_invoices i
      where i.status in ('Submitted', 'Unpaid', 'Paid') and i.paired_erp_invoice_id is null group by 1, 2)
    union all
    (select i.project_id, coalesce(i.currency, ''), count(*)::int from public.sales_invoices i
      where i.status in ('Submitted', 'Unpaid', 'Paid') and i.paired_erp_invoice_id is null group by 1, 2
     except
     select (c ->> 'project_id')::uuid, c ->> 'currency', (c ->> 'invoice_count')::int
       from jsonb_array_elements(current_setting('op.a1')::jsonb -> 'invoice_counts') c)) d), 0,
  'Project Manager: invoice_counts equal the reference count query');
select is((select count(*)::int from jsonb_array_elements(current_setting('op.a1')::jsonb -> 'projects') p where p ->> 'id' = '30150000-0000-0000-0000-0000000000c4'), 0,
  'Project Manager: no other organisation project in the pack');

-- ── Engineer ──
set local request.jwt.claims = '{"sub":"30150000-0000-0000-0000-0000000000a4","role":"authenticated"}';
do $$ begin perform set_config('op.a4', public.get_management_pack()::text, true); end $$;
select is((select count(*)::int from jsonb_array_elements(current_setting('op.a4')::jsonb -> 'earned') e
            where (e ->> 'earned_value')::numeric is distinct from
                  (select coalesce(sum(r.earned_value), 0) from public.project_line_earned((e ->> 'project_id')::uuid, (e ->> 'month')::date) r)), 0,
  'Engineer: every pack earned value equals the per-project function for its month');
select is((select jsonb_array_length(current_setting('op.a4')::jsonb -> 'earned')),
  (select count(*)::int from jsonb_array_elements(current_setting('op.a4')::jsonb -> 'projects') p
    cross join generate_series((current_setting('op.a4')::jsonb ->> 'from')::date - interval '1 month', (current_setting('op.a4')::jsonb ->> 'to')::date, interval '1 month') m
   where exists (select 1 from public.boq_items b where b.project_id = (p ->> 'id')::uuid)),
  'Engineer: one earned row per contract-line project and month');
select is((select count(*)::int from (
    (select (c ->> 'project_id')::uuid, c ->> 'currency', (c ->> 'invoice_count')::int
       from jsonb_array_elements(current_setting('op.a4')::jsonb -> 'invoice_counts') c
     except
     select i.project_id, coalesce(i.currency, ''), count(*)::int from public.sales_invoices i
      where i.status in ('Submitted', 'Unpaid', 'Paid') and i.paired_erp_invoice_id is null group by 1, 2)
    union all
    (select i.project_id, coalesce(i.currency, ''), count(*)::int from public.sales_invoices i
      where i.status in ('Submitted', 'Unpaid', 'Paid') and i.paired_erp_invoice_id is null group by 1, 2
     except
     select (c ->> 'project_id')::uuid, c ->> 'currency', (c ->> 'invoice_count')::int
       from jsonb_array_elements(current_setting('op.a4')::jsonb -> 'invoice_counts') c)) d), 0,
  'Engineer: invoice_counts equal the reference count query');
select is((select count(*)::int from jsonb_array_elements(current_setting('op.a4')::jsonb -> 'projects') p where p ->> 'id' = '30150000-0000-0000-0000-0000000000c4'), 0,
  'Engineer: no other organisation project in the pack');

-- ── Values, read as Finance ──
set local request.jwt.claims = '{"sub":"30150000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select ok((select (e ->> 'earned_value')::numeric > 0 from jsonb_array_elements(current_setting('op.a2')::jsonb -> 'earned') e
            where e ->> 'project_id' = '30150000-0000-0000-0000-0000000000c1' and (e ->> 'month')::date = date_trunc('month', now())::date),
  'the comparison is not vacuous: P1 earns something this month');
select is((select e ->> 'earned_value' from jsonb_array_elements(current_setting('op.a2')::jsonb -> 'earned') e
            where e ->> 'project_id' = '30150000-0000-0000-0000-0000000000c1' and (e ->> 'month')::date = date_trunc('month', now())::date)::numeric,
  (public.get_project_billing('30150000-0000-0000-0000-0000000000c1') ->> 'earned_value')::numeric, 'P1 this month equals get_project_billing');
select is((select count(*)::int from jsonb_array_elements(current_setting('op.a2')::jsonb -> 'earned') e where e ->> 'project_id' = '30150000-0000-0000-0000-0000000000c3'), 0,
  'a project without contract lines has no earned row');
select is((select p ->> 'project_manager_name' from jsonb_array_elements(current_setting('op.a2')::jsonb -> 'projects') p where p ->> 'id' = '30150000-0000-0000-0000-0000000000c1'),
  'One Pass PM', 'a managed project carries the manager name');
select is((select p ->> 'project_manager_name' from jsonb_array_elements(current_setting('op.a2')::jsonb -> 'projects') p where p ->> 'id' = '30150000-0000-0000-0000-0000000000c2'),
  null, 'a project without a manager has a null name');
select is((select (c ->> 'invoice_count')::int from jsonb_array_elements(current_setting('op.a2')::jsonb -> 'invoice_counts') c
            where c ->> 'project_id' = '30150000-0000-0000-0000-0000000000c1' and c ->> 'currency' = 'IDR'), 3,
  'P1 IDR counts Submitted, Unpaid and Paid only (not the paired copy, Draft or Cancelled)');
select is((select (c ->> 'invoice_count')::int from jsonb_array_elements(current_setting('op.a2')::jsonb -> 'invoice_counts') c
            where c ->> 'project_id' = '30150000-0000-0000-0000-0000000000c1' and c ->> 'currency' = 'USD'), 1, 'P1 USD counts its one invoice');
select is((select (c ->> 'invoice_count')::int from jsonb_array_elements(current_setting('op.a2')::jsonb -> 'invoice_counts') c
            where c ->> 'project_id' is null and c ->> 'currency' = 'IDR'), 1, 'the unassigned invoice has a row with a null project');

-- ── Org isolation of invoice counts ──
select is((select count(*)::int from jsonb_array_elements(current_setting('op.a2')::jsonb -> 'invoice_counts') c
            where c ->> 'project_id' = '30150000-0000-0000-0000-0000000000c4'), 0,
  'Finance in org A sees no invoice count for an org B project');
set local request.jwt.claims = '{"sub":"30150000-0000-0000-0000-0000000000b1","role":"authenticated"}';
do $$ begin perform set_config('op.b1', public.get_management_pack()::text, true); end $$;
select is((select (c ->> 'invoice_count')::int from jsonb_array_elements(current_setting('op.b1')::jsonb -> 'invoice_counts') c
            where c ->> 'project_id' = '30150000-0000-0000-0000-0000000000c4' and c ->> 'currency' = 'IDR'), 1,
  'the org B manager counts the org B invoice');
select is((select count(*)::int from jsonb_array_elements(current_setting('op.b1')::jsonb -> 'invoice_counts') c
            where c ->> 'project_id' is distinct from '30150000-0000-0000-0000-0000000000c4'), 0,
  'the org B manager sees no org A invoice count');

-- ── Refusal and shape ──
set local request.jwt.claims = '{"sub":"30150000-0000-0000-0000-0000000000a5","role":"authenticated"}';
select throws_ok($$select public.get_management_pack()$$, '42501', 'not authorized', 'the Operational Manager is still refused');
select is((select prosecdef from pg_proc where oid = 'public.get_management_pack(date,date)'::regprocedure), false, 'the pack stays SECURITY INVOKER');

select * from finish();
rollback;
