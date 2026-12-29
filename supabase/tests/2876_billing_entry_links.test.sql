-- 2876_billing_entry_links.test.sql — billing_entry_links() answers "does the link show?" for the Billing plan and the Billing board.
-- It must equal "the full read returns at least one row" for every role and state (same answer as before the speed build), and the
-- role gates are the full reads' own. Ids 28760000-… (synthetic). Fixture: the 1376 plan fixture plus claims with steps.
-- Org a1: b1 finance, b2 admin, b3 executive, b5 project manager who manages no project, b6 engineer, b7 project manager. Org a2 (foreign): b9 finance.
-- Org a3: b8 finance; only excluded cases (an archived project's order, an invoiced claim, a withdrawn claim, a claim with no steps).
begin;
create extension if not exists pgtap;
select plan(33);

insert into organizations (id, name, default_currency, default_timezone) values
  ('28760000-0000-0000-0000-0000000000a1', 'BEL Org A', 'IDR', 'UTC'), ('28760000-0000-0000-0000-0000000000a2', 'BEL Org B', 'IDR', 'UTC'), ('28760000-0000-0000-0000-0000000000a3', 'BEL Org C', 'IDR', 'UTC');
insert into auth.users (id, email) values
  ('28760000-0000-0000-0000-0000000000b1', 'mbp-fin@example.invalid'), ('28760000-0000-0000-0000-0000000000b6', 'mbp-eng@example.invalid'), ('28760000-0000-0000-0000-0000000000b9', 'mbp-ffin@example.invalid');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('28760000-0000-0000-0000-0000000000b1', '28760000-0000-0000-0000-0000000000a1', 'MBP Finance', 'mbp-fin@example.invalid', 'Finance', 'active'),
  ('28760000-0000-0000-0000-0000000000b6', '28760000-0000-0000-0000-0000000000a1', 'MBP Engineer', 'mbp-eng@example.invalid', 'Engineer', 'active'),
  ('28760000-0000-0000-0000-0000000000b9', '28760000-0000-0000-0000-0000000000a2', 'MBP Foreign Finance', 'mbp-ffin@example.invalid', 'Finance', 'active');
insert into projects (id, org_id, name, status, currency, contract_value, tax_treatment, tax_amount, archived_at) values
  ('28760000-0000-0000-0000-0000000000c1', '28760000-0000-0000-0000-0000000000a1', 'MBP one', 'Ongoing Project', 'IDR', 90000000, 'exclusive', 0, null),
  ('28760000-0000-0000-0000-0000000000c3', '28760000-0000-0000-0000-0000000000a1', 'MBP archived', 'Ongoing Project', 'IDR', 90000000, 'exclusive', 0, now()),
  ('28760000-0000-0000-0000-0000000000c4', '28760000-0000-0000-0000-0000000000a2', 'MBP foreign', 'Ongoing Project', 'IDR', 90000000, 'exclusive', 0, null);
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate, earning_basis, line_no) values
  ('28760000-0000-0000-0000-000000000041', '28760000-0000-0000-0000-0000000000a1', '28760000-0000-0000-0000-0000000000c1', 'I-1', 'Item one', 'm', 100, 1000, 'unit_rate', 1),
  ('28760000-0000-0000-0000-000000000042', '28760000-0000-0000-0000-0000000000a1', '28760000-0000-0000-0000-0000000000c1', 'I-2', 'Item two', 'm', 100, 500, 'unit_rate', 2),
  ('28760000-0000-0000-0000-000000000043', '28760000-0000-0000-0000-0000000000a1', '28760000-0000-0000-0000-0000000000c1', 'I-3', 'Item three (never accepted)', 'm', 100, 100, 'unit_rate', 3),
  ('28760000-0000-0000-0000-000000000044', '28760000-0000-0000-0000-0000000000a1', '28760000-0000-0000-0000-0000000000c1', 'I-4', 'Item four (fully claimed)', 'm', 100, 10, 'unit_rate', 4),
  ('28760000-0000-0000-0000-000000000045', '28760000-0000-0000-0000-0000000000a1', '28760000-0000-0000-0000-0000000000c3', 'A-1', 'Archived item', 'm', 100, 100, 'unit_rate', 1),
  ('28760000-0000-0000-0000-000000000046', '28760000-0000-0000-0000-0000000000a2', '28760000-0000-0000-0000-0000000000c4', 'F-1', 'Foreign item', 'm', 100, 100, 'unit_rate', 1);
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount, currency) values
  ('28760000-0000-0000-0000-0000000000d1', '28760000-0000-0000-0000-0000000000a1', '28760000-0000-0000-0000-0000000000c1', 'MBP lines order', 'Issued', 100000, 'exclusive', 0, 'IDR'),
  ('28760000-0000-0000-0000-0000000000d2', '28760000-0000-0000-0000-0000000000a1', '28760000-0000-0000-0000-0000000000c1', 'MBP money order', 'Issued', 7000, 'exclusive', 0, 'IDR'),
  ('28760000-0000-0000-0000-0000000000d3', '28760000-0000-0000-0000-0000000000a1', '28760000-0000-0000-0000-0000000000c1', 'MBP draft money order', 'Draft', 3000, 'exclusive', 0, 'IDR'),
  ('28760000-0000-0000-0000-0000000000d4', '28760000-0000-0000-0000-0000000000a1', '28760000-0000-0000-0000-0000000000c1', 'MBP lines order, nothing claimed', 'Issued', 50000, 'exclusive', 0, 'IDR'),
  ('28760000-0000-0000-0000-0000000000d5', '28760000-0000-0000-0000-0000000000a1', '28760000-0000-0000-0000-0000000000c3', 'MBP archived order', 'Issued', 9000, 'exclusive', 0, 'IDR'),
  ('28760000-0000-0000-0000-0000000000d6', '28760000-0000-0000-0000-0000000000a2', '28760000-0000-0000-0000-0000000000c4', 'MBP foreign order', 'Issued', 9000, 'exclusive', 0, 'IDR');
insert into work_order_lines (org_id, work_order_id, boq_item_id, quantity) values
  ('28760000-0000-0000-0000-0000000000a1', '28760000-0000-0000-0000-0000000000d1', '28760000-0000-0000-0000-000000000041', 20), ('28760000-0000-0000-0000-0000000000a1', '28760000-0000-0000-0000-0000000000d1', '28760000-0000-0000-0000-000000000042', 30), ('28760000-0000-0000-0000-0000000000a1', '28760000-0000-0000-0000-0000000000d1', '28760000-0000-0000-0000-000000000043', 10), ('28760000-0000-0000-0000-0000000000a1', '28760000-0000-0000-0000-0000000000d1', '28760000-0000-0000-0000-000000000044', 10), ('28760000-0000-0000-0000-0000000000a1', '28760000-0000-0000-0000-0000000000d4', '28760000-0000-0000-0000-000000000043', 5);
-- A confirmed acceptance on d1: I-1 accepted 12, I-2 accepted 5, I-4 accepted 4; I-3 has no acceptance line (accepted null).
insert into work_order_acceptances (id, org_id, project_id, work_order_id, acceptance_date, is_final, status, prepared_by, confirmed_by, confirmed_at, confirm_basis) values
  ('28760000-0000-0000-0000-000000000051', '28760000-0000-0000-0000-0000000000a1', '28760000-0000-0000-0000-0000000000c1', '28760000-0000-0000-0000-0000000000d1', current_date, false, 'Confirmed', '28760000-0000-0000-0000-0000000000b1', '28760000-0000-0000-0000-0000000000b1', timestamptz '2026-05-04 10:00+00', 'standard');
insert into work_order_acceptance_lines (acceptance_id, boq_item_id, quantity) values
  ('28760000-0000-0000-0000-000000000051', '28760000-0000-0000-0000-000000000041', 12), ('28760000-0000-0000-0000-000000000051', '28760000-0000-0000-0000-000000000042', 5), ('28760000-0000-0000-0000-000000000051', '28760000-0000-0000-0000-000000000044', 4);
-- A live claim on d1 has claimed I-1 x5 and I-4 x4.
insert into progress_claims (id, org_id, project_id, work_order_id, kind, currency, gross_amount, created_by) values
  ('28760000-0000-0000-0000-0000000000e1', '28760000-0000-0000-0000-0000000000a1', '28760000-0000-0000-0000-0000000000c1', '28760000-0000-0000-0000-0000000000d1', 'progress', 'IDR', 5040, '28760000-0000-0000-0000-0000000000b1');
insert into progress_claim_lines (org_id, claim_id, boq_item_id, item_code, description, unit, quantity, rate, amount) values
  ('28760000-0000-0000-0000-0000000000a1', '28760000-0000-0000-0000-0000000000e1', '28760000-0000-0000-0000-000000000041', 'I-1', 'Item one', 'm', 5, 1000, 5000), ('28760000-0000-0000-0000-0000000000a1', '28760000-0000-0000-0000-0000000000e1', '28760000-0000-0000-0000-000000000044', 'I-4', 'Item four', 'm', 4, 10, 40);


-- More people: admin, executive, project manager (org a1), finance of org a3.
insert into auth.users (id, email) values
  ('28760000-0000-0000-0000-0000000000b2', 'bel-admin@example.invalid'), ('28760000-0000-0000-0000-0000000000b3', 'bel-exec@example.invalid'),
  ('28760000-0000-0000-0000-0000000000b5', 'bel-pm-none@example.invalid'), ('28760000-0000-0000-0000-0000000000b7', 'bel-pm@example.invalid'), ('28760000-0000-0000-0000-0000000000b8', 'bel-cfin@example.invalid');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('28760000-0000-0000-0000-0000000000b2', '28760000-0000-0000-0000-0000000000a1', 'BEL Admin', 'bel-admin@example.invalid', 'Admin', 'active'),
  ('28760000-0000-0000-0000-0000000000b3', '28760000-0000-0000-0000-0000000000a1', 'BEL Executive', 'bel-exec@example.invalid', 'Executive', 'active'),
  ('28760000-0000-0000-0000-0000000000b5', '28760000-0000-0000-0000-0000000000a1', 'BEL PM no project', 'bel-pm-none@example.invalid', 'Project Manager', 'active'),
  ('28760000-0000-0000-0000-0000000000b7', '28760000-0000-0000-0000-0000000000a1', 'BEL PM', 'bel-pm@example.invalid', 'Project Manager', 'active'),
  ('28760000-0000-0000-0000-0000000000b8', '28760000-0000-0000-0000-0000000000a3', 'BEL Org C Finance', 'bel-cfin@example.invalid', 'Finance', 'active');
-- The Project Manager manages project one (a PM reads money only on the projects they manage).
update projects set project_manager_id = '28760000-0000-0000-0000-0000000000b7' where id = '28760000-0000-0000-0000-0000000000c1';
-- Org a3: nothing that should show a link.
insert into companies (id, org_id, name, type) values ('28760000-0000-0000-0000-0000000000cc', '28760000-0000-0000-0000-0000000000a3', 'BEL Client', 'Client');
insert into projects (id, org_id, name, status, currency, contract_value, tax_treatment, tax_amount, archived_at, client_id) values
  ('28760000-0000-0000-0000-0000000000c5', '28760000-0000-0000-0000-0000000000a3', 'BEL live', 'Ongoing Project', 'IDR', 90000000, 'exclusive', 0, null, '28760000-0000-0000-0000-0000000000cc'),
  ('28760000-0000-0000-0000-0000000000c6', '28760000-0000-0000-0000-0000000000a3', 'BEL archived', 'Ongoing Project', 'IDR', 90000000, 'exclusive', 0, now(), '28760000-0000-0000-0000-0000000000cc');
-- An issued money-only order, but on the archived project: no plan candidate.
insert into work_orders (org_id, project_id, title, status, order_value, tax_treatment, tax_amount, currency) values
  ('28760000-0000-0000-0000-0000000000a3', '28760000-0000-0000-0000-0000000000c6', 'BEL archived order', 'Issued', 9000, 'exclusive', 0, 'IDR');
-- Claims. org a1 e1 (above) gets a step: the board has an open claim. org a3: f2 invoiced, f3 withdrawn, f4 no steps.
insert into claim_billing_stages (org_id, claim_id, project_id, position, name, client_side, started_on) values
  ('28760000-0000-0000-0000-0000000000a1', '28760000-0000-0000-0000-0000000000e1', '28760000-0000-0000-0000-0000000000c1', 1, 'Check', false, date '2026-01-01');
insert into progress_claims (id, org_id, project_id, work_order_id, kind, currency, gross_amount, created_by, withdrawn_by, withdrawn_at) values
  ('28760000-0000-0000-0000-0000000000f2', '28760000-0000-0000-0000-0000000000a3', '28760000-0000-0000-0000-0000000000c5', null, 'progress', 'IDR', 1000, '28760000-0000-0000-0000-0000000000b8', null, null),
  ('28760000-0000-0000-0000-0000000000f3', '28760000-0000-0000-0000-0000000000a3', '28760000-0000-0000-0000-0000000000c5', null, 'progress', 'IDR', 1000, '28760000-0000-0000-0000-0000000000b8', '28760000-0000-0000-0000-0000000000b8', now()),
  ('28760000-0000-0000-0000-0000000000f4', '28760000-0000-0000-0000-0000000000a3', '28760000-0000-0000-0000-0000000000c5', null, 'progress', 'IDR', 1000, '28760000-0000-0000-0000-0000000000b8', null, null);
insert into claim_billing_stages (org_id, claim_id, project_id, position, name, client_side, started_on) values
  ('28760000-0000-0000-0000-0000000000a3', '28760000-0000-0000-0000-0000000000f2', '28760000-0000-0000-0000-0000000000c5', 1, 'Check', false, date '2026-01-01'),
  ('28760000-0000-0000-0000-0000000000a3', '28760000-0000-0000-0000-0000000000f3', '28760000-0000-0000-0000-0000000000c5', 1, 'Check', false, date '2026-01-01');
-- The fixture states "this claim was invoiced"; the stage guard (1021) that refuses raising it with a stage open is not under test here.
alter table public.sales_invoices disable trigger sales_invoices_zz_billing_stages;
insert into sales_invoices (tax_treatment, tax_amount, id, org_id, project_id, customer_id, si_number, invoice_date, amount, erp_outstanding_amount, status, erp_docstatus, author_user_id) values
  ('exclusive', 0, '28760000-0000-0000-0000-0000000000f2', '28760000-0000-0000-0000-0000000000a3', '28760000-0000-0000-0000-0000000000c5', '28760000-0000-0000-0000-0000000000cc',
   'SI-BEL-001', '2026-03-02', 500.00, 500.00, 'Unpaid', 1, '28760000-0000-0000-0000-0000000000b8');
alter table public.sales_invoices enable trigger sales_invoices_zz_billing_stages;

create function pg_temp.as_user(p_user text) returns void language plpgsql as $$
begin
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', '{"sub":"28760000-0000-0000-0000-0000000000' || p_user || '","role":"authenticated"}', true);
end $$;

-- Finance of org a1: both links, and equal to the full reads.
select pg_temp.as_user('b1');
select is((select has_plan_candidates from billing_entry_links()), true, 'Finance a1: the plan has candidates');
select is((select has_board_claims from billing_entry_links()), true, 'Finance a1: the board has an open claim');
select is((select has_plan_candidates from billing_entry_links()), exists (select 1 from billing_plan_candidates()), 'Finance a1: plan link equals the full read has a row');
select is((select has_board_claims from billing_entry_links()), exists (select 1 from billing_board()), 'Finance a1: board link equals the full read has a row');
select is((select count(*)::int from billing_entry_links()), 1, 'one row back');
-- Admin and Executive: both links.
select pg_temp.as_user('b2');
select is((select has_plan_candidates from billing_entry_links()), true, 'Admin: the plan link shows');
select is((select has_board_claims from billing_entry_links()), true, 'Admin: the board link shows');
select is((select has_plan_candidates from billing_entry_links()) and (select has_board_claims from billing_entry_links()), exists (select 1 from billing_plan_candidates()) and exists (select 1 from billing_board()), 'Admin: both equal the full reads');
select pg_temp.as_user('b3');
select is((select has_plan_candidates from billing_entry_links()), true, 'Executive: the plan link shows');
select is((select has_board_claims from billing_entry_links()), true, 'Executive: the board link shows');
select is((select has_plan_candidates from billing_entry_links()) and (select has_board_claims from billing_entry_links()), exists (select 1 from billing_plan_candidates()) and exists (select 1 from billing_board()), 'Executive: both equal the full reads');
-- Project Manager: the plan, not the board (board is Admin, Executive, Finance).
select pg_temp.as_user('b7');
select is((select has_plan_candidates from billing_entry_links()), true, 'Project Manager: the plan link shows');
select is((select has_board_claims from billing_entry_links()), false, 'Project Manager: no board link');
select is((select has_plan_candidates from billing_entry_links()), exists (select 1 from billing_plan_candidates()), 'Project Manager: plan equals the full read');
select is((select has_board_claims from billing_entry_links()), exists (select 1 from billing_board()), 'Project Manager: board equals the full read (none)');
-- A Project Manager who manages no project: the project is there to read, but its money is outside their scope, so neither link shows.
select pg_temp.as_user('b5');
select is((select count(*)::int from projects where id = '28760000-0000-0000-0000-0000000000c1'), 1, 'Project Manager with no project: project one itself is readable');
select is((select has_plan_candidates from billing_entry_links()), false, 'Project Manager with no project: no plan link');
select is((select has_board_claims from billing_entry_links()), false, 'Project Manager with no project: no board link');
select is((select has_plan_candidates from billing_entry_links()), exists (select 1 from billing_plan_candidates()), 'Project Manager with no project: plan equals the full read (none)');
select is((select has_board_claims from billing_entry_links()), exists (select 1 from billing_board()), 'Project Manager with no project: board equals the full read (none)');
-- Engineer: neither.
select pg_temp.as_user('b6');
select is((select has_plan_candidates from billing_entry_links()), false, 'Engineer: no plan link');
select is((select has_board_claims from billing_entry_links()), false, 'Engineer: no board link');
select is((select has_plan_candidates from billing_entry_links()), exists (select 1 from billing_plan_candidates()), 'Engineer: plan equals the full read (none)');
select is((select has_board_claims from billing_entry_links()), exists (select 1 from billing_board()), 'Engineer: board equals the full read (none)');
-- Another organisation sees nothing of org a1.
select pg_temp.as_user('b9');
select is((select has_board_claims from billing_entry_links()), false, 'foreign Finance: no board link from another organisation');
select is((select has_plan_candidates from billing_entry_links()), exists (select 1 from billing_plan_candidates()), 'foreign Finance: plan equals the full read');
-- Org a3: an archived project, an invoiced claim, a withdrawn claim and a claim with no steps show nothing.
select pg_temp.as_user('b8');
select is((select has_plan_candidates from billing_entry_links()), false, 'Org C: an issued order on an archived project is no plan candidate');
select is((select has_board_claims from billing_entry_links()), false, 'Org C: invoiced, withdrawn and step-less claims are not on the board');
select is((select has_plan_candidates from billing_entry_links()), exists (select 1 from billing_plan_candidates()), 'Org C: plan equals the full read (none)');
select is((select has_board_claims from billing_entry_links()), exists (select 1 from billing_board()), 'Org C: board equals the full read (none)');
-- Function shape.
reset role;
select is((select prosecdef from pg_proc where proname = 'billing_entry_links'), false, 'billing_entry_links is security invoker');
select is(has_function_privilege('anon', 'public.billing_entry_links()', 'execute'), false, 'anon cannot execute billing_entry_links');
select is(has_function_privilege('authenticated', 'public.billing_entry_links()', 'execute'), true, 'authenticated can execute billing_entry_links');
select * from finish();
rollback;
