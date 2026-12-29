-- #2132: the dashboard and the project Budget tab must state one spending figure for a project.
-- Organisation whose spending comes from the ERP ledger, with only some of a project's budget categories mapped.
-- The dashboard reads get_executive_dashboard (project health) and get_finance_budget_review (budget review and export).
-- The Budget tab reads project_budget_positions. All three must read unknown, or all three must read the same amount.
begin;
create extension if not exists pgtap;
select plan(8);

insert into public.organizations (id, name, default_currency) values
  ('21320000-0000-0000-0000-00000000000a', 'Agreement ERP org', 'USD');
insert into auth.users (id, email) values
  ('21320000-0000-0000-0000-0000000000a1', 'agreement-exec@example.test');
insert into public.profiles (id, org_id, full_name, email, role, status) values
  ('21320000-0000-0000-0000-0000000000a1', '21320000-0000-0000-0000-00000000000a', 'Agreement Exec', 'agreement-exec@example.test', 'Executive', 'active');
insert into public.external_org_bindings (org_id, external_tier, site_url, secret_ref, status, connected_by, connected_at) values
  ('21320000-0000-0000-0000-00000000000a', 'erpnext', 'https://agreement.example.test', 'agreement-test-ref', 'active',
   '21320000-0000-0000-0000-0000000000a1', now());

insert into public.projects (id, org_id, name, status, currency, contract_value, tax_treatment, tax_amount,
                             tax_rate, tax_base_numerator, tax_base_denominator, subject_to_vat, project_manager_id) values
  ('21320000-0000-0000-0000-0000000000d1', '21320000-0000-0000-0000-00000000000a', 'Every category mapped', 'Ongoing Project', 'USD', 5000, 'exclusive', 0, 0, 1, 1, false, '21320000-0000-0000-0000-0000000000a1'),
  ('21320000-0000-0000-0000-0000000000d2', '21320000-0000-0000-0000-00000000000a', 'One category unmapped', 'Ongoing Project', 'USD', 4000, 'exclusive', 0, 0, 1, 1, false, '21320000-0000-0000-0000-0000000000a1');
insert into public.budget_versions (id, org_id, project_id, version, name, status, currency) values
  ('21320000-0000-0000-0000-0000000000b1', '21320000-0000-0000-0000-00000000000a', '21320000-0000-0000-0000-0000000000d1', 1, 'Mapped budget', 'Draft', 'USD'),
  ('21320000-0000-0000-0000-0000000000b2', '21320000-0000-0000-0000-00000000000a', '21320000-0000-0000-0000-0000000000d2', 1, 'Partly mapped budget', 'Draft', 'USD');
insert into public.budget_line_items (org_id, budget_version_id, category, description, budgeted_amount) values
  ('21320000-0000-0000-0000-00000000000a', '21320000-0000-0000-0000-0000000000b1', 'Labor', 'Labor line', 1000),
  ('21320000-0000-0000-0000-00000000000a', '21320000-0000-0000-0000-0000000000b2', 'Labor', 'Labor line', 1000),
  ('21320000-0000-0000-0000-00000000000a', '21320000-0000-0000-0000-0000000000b2', 'Equipment', 'Equipment line', 500);
update public.budget_versions set status = 'Active'
 where id in ('21320000-0000-0000-0000-0000000000b1', '21320000-0000-0000-0000-0000000000b2');
-- Labor has a ledger account; Equipment has none.
insert into public.budget_category_account_map (org_id, category, erp_account, is_push_target) values
  ('21320000-0000-0000-0000-00000000000a', 'Labor', 'Agreement labor account', true);
insert into public.erp_actuals_snapshot (org_id, project_id, account, fiscal_year, net, as_of, snapshot_id, created_at) values
  ('21320000-0000-0000-0000-00000000000a', '21320000-0000-0000-0000-0000000000d1', 'Agreement labor account', 'FY-2026', 300, '2026-10-01', '21320000-0000-0000-0000-0000000000e1', '2026-10-02'),
  ('21320000-0000-0000-0000-00000000000a', '21320000-0000-0000-0000-0000000000d2', 'Agreement labor account', 'FY-2026', 400, '2026-10-01', '21320000-0000-0000-0000-0000000000e1', '2026-10-02');

create or replace function pg_temp.dashboard_row(p_id uuid) returns jsonb language sql as $$
  select value::jsonb from json_array_elements(public.get_executive_dashboard()->'attention_projects') value where value->>'id' = p_id::text $$;
create or replace function pg_temp.review_row(p_id uuid) returns jsonb language sql as $$
  select value::jsonb from json_array_elements(public.get_finance_budget_review()) value where value->>'id' = p_id::text $$;
-- The amount a dashboard row shows, or null when it reads unknown (homeHealth.ts spendingKnown, financeData.ts budgetSpendKnown).
create or replace function pg_temp.shown(p_row jsonb) returns numeric language sql as $$
  select case when (p_row->>'actual_complete')::boolean and p_row->>'actual_currency' = p_row->>'currency' then (p_row->>'spent')::numeric end $$;
-- The amount the Budget tab shows, or null when it reads unknown (useProjectPosition.ts: spent, in the project currency).
create or replace function pg_temp.budget_tab_spent(p_id uuid) returns numeric language sql as $$
  select case when r.currency = 'USD' then r.spent::numeric end from public.project_budget_positions(array[p_id]) r $$;

set local role authenticated;
set local request.jwt.claims to '{"sub":"21320000-0000-0000-0000-0000000000a1","role":"authenticated"}';

select ok(public.org_reads_erp_ledger(), '#2132 the fixture organisation reads its spending from the ERP ledger');
select isnt(pg_temp.dashboard_row('21320000-0000-0000-0000-0000000000d2'), null, '#2132 the partly mapped project is on the dashboard');
select isnt(pg_temp.review_row('21320000-0000-0000-0000-0000000000d2'), null, '#2132 the partly mapped project is in the budget review');

-- Control: every budget category is mapped, so every screen shows the ledger amount.
select is(pg_temp.shown(pg_temp.dashboard_row('21320000-0000-0000-0000-0000000000d1')), 300::numeric,
  '#2132 all categories mapped: the dashboard shows the ledger spending');
select is(pg_temp.shown(pg_temp.review_row('21320000-0000-0000-0000-0000000000d1')), 300::numeric,
  '#2132 all categories mapped: the budget review shows the same spending');
select is(pg_temp.budget_tab_spent('21320000-0000-0000-0000-0000000000d1'), 300::numeric,
  '#2132 all categories mapped: the Budget tab shows the same spending');

-- One budget category has no ledger account: the screens must agree, whichever rule they follow.
select is(pg_temp.shown(pg_temp.review_row('21320000-0000-0000-0000-0000000000d2')),
          pg_temp.shown(pg_temp.dashboard_row('21320000-0000-0000-0000-0000000000d2')),
  '#2132 one category unmapped: the budget review and the dashboard agree');
select is(pg_temp.budget_tab_spent('21320000-0000-0000-0000-0000000000d2'),
          pg_temp.shown(pg_temp.dashboard_row('21320000-0000-0000-0000-0000000000d2')),
  '#2132 one category unmapped: the Budget tab and the dashboard agree');

reset role;
select * from finish();
rollback;
