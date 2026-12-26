-- 3096: the "who may approve" lists work out money figures only for a project with an Active budget, and the answers stay the same.
-- The figure source is replaced here by one that fails, so a list that still answers has proved it did not ask for figures.
begin;
create extension if not exists pgtap;
select plan(9);

insert into organizations (id, name, default_currency) values ('30960000-0000-0000-0000-00000000000a', '3096 A', 'IDR');
insert into auth.users (id, email) values ('30960000-0000-0000-0000-0000000000a1', '3096-a@example.test'), ('30960000-0000-0000-0000-0000000000a2', '3096-b@example.test');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('30960000-0000-0000-0000-0000000000a1', '30960000-0000-0000-0000-00000000000a', 'A Admin', '3096-a@example.test', 'Admin', 'active'),
  ('30960000-0000-0000-0000-0000000000a2', '30960000-0000-0000-0000-00000000000a', 'A Engineer', '3096-b@example.test', 'Engineer', 'active');
insert into projects (id, org_id, name, status, currency) values
  ('30960000-0000-0000-0000-0000000000d1', '30960000-0000-0000-0000-00000000000a', 'With budget', 'Ongoing Project', 'IDR'),
  ('30960000-0000-0000-0000-0000000000d2', '30960000-0000-0000-0000-00000000000a', 'Draft budget only', 'Ongoing Project', 'IDR');
insert into budget_versions (id, org_id, project_id, name, version, status, currency) values
  ('30960000-0000-0000-0000-0000000000e1', '30960000-0000-0000-0000-00000000000a', '30960000-0000-0000-0000-0000000000d1', 'v1', 1, 'Draft', 'IDR'),
  ('30960000-0000-0000-0000-0000000000e2', '30960000-0000-0000-0000-00000000000a', '30960000-0000-0000-0000-0000000000d2', 'v1', 1, 'Draft', 'IDR');
insert into budget_line_items (org_id, budget_version_id, category, budgeted_amount) values
  ('30960000-0000-0000-0000-00000000000a', '30960000-0000-0000-0000-0000000000e1', 'Materials', 1000);
update budget_versions set status = 'Active', activated_at = now() - interval '2 days' where id = '30960000-0000-0000-0000-0000000000e1';
insert into procurements (id, org_id, title, project_id, requested_by_id, status, total_value, budget_category, currency) values
  ('30960000-0000-0000-0000-0000000000c1', '30960000-0000-0000-0000-00000000000a', 'Fits the budget', '30960000-0000-0000-0000-0000000000d1', '30960000-0000-0000-0000-0000000000a2', 'Requested', 400, 'Materials', 'IDR'),
  ('30960000-0000-0000-0000-0000000000c2', '30960000-0000-0000-0000-00000000000a', 'No Active budget', '30960000-0000-0000-0000-0000000000d2', '30960000-0000-0000-0000-0000000000a2', 'Requested', 400, 'Materials', 'IDR'),
  ('30960000-0000-0000-0000-0000000000c3', '30960000-0000-0000-0000-00000000000a', 'No budget line', '30960000-0000-0000-0000-0000000000d1', '30960000-0000-0000-0000-0000000000a2', 'Requested', 400, null, 'IDR');
insert into expense_claims (id, org_id, claimant_id, title, project_id, budget_category, amount, currency, status, submitted_at) values
  ('30960000-0000-0000-0000-0000000000f1', '30960000-0000-0000-0000-00000000000a', '30960000-0000-0000-0000-0000000000a2', 'Fits the budget', '30960000-0000-0000-0000-0000000000d1', 'Materials', 400, 'IDR', 'Submitted', now()),
  ('30960000-0000-0000-0000-0000000000f2', '30960000-0000-0000-0000-00000000000a', '30960000-0000-0000-0000-0000000000a2', 'No Active budget', '30960000-0000-0000-0000-0000000000d2', 'Materials', 400, 'IDR', 'Submitted', now());

set local request.jwt.claims = '{"sub":"30960000-0000-0000-0000-0000000000a1","role":"authenticated"}';
set local role authenticated;
select results_eq($$select procurement_id, reason, line_budget, line_used from get_procurement_approval_routes(array['30960000-0000-0000-0000-0000000000c1','30960000-0000-0000-0000-0000000000c2','30960000-0000-0000-0000-0000000000c3']::uuid[]) order by 1$$,
  $$values ('30960000-0000-0000-0000-0000000000c1'::uuid, 'within_budget', 1000::numeric, 0::numeric), ('30960000-0000-0000-0000-0000000000c2'::uuid, 'no_active_budget', null, null), ('30960000-0000-0000-0000-0000000000c3'::uuid, 'no_category', null, null)$$,
  'purchases: each request keeps its own reason and figures');
select results_eq($$select claim_id, reason, line_budget, line_used from get_expense_claim_approval_routes(array['30960000-0000-0000-0000-0000000000f1','30960000-0000-0000-0000-0000000000f2']::uuid[]) order by 1$$,
  $$values ('30960000-0000-0000-0000-0000000000f1'::uuid, 'within_budget', 1000::numeric, 0::numeric), ('30960000-0000-0000-0000-0000000000f2'::uuid, 'no_active_budget', null, null)$$,
  'claims: each claim keeps its own reason and figures');

reset role;
create or replace function spend_route_project_figures_core(p_project_ids uuid[]) returns table (project_id uuid, figures jsonb)
  language plpgsql stable as $$ begin raise exception 'figures were asked for'; end $$;
create or replace function org_reads_erp_ledger() returns boolean language plpgsql stable as $$ begin raise exception 'figures were asked for'; end $$;
set local role authenticated;
select is_empty($$select * from spend_approval_project_figures('{}')$$, 'no projects: no project figures are worked out');
select is_empty($$select * from spend_approval_line_figures('{}')$$, 'no projects: no line figures are worked out');
select results_eq($$select reason from get_procurement_approval_routes(array['30960000-0000-0000-0000-0000000000c2','30960000-0000-0000-0000-0000000000c3']::uuid[]) order by 1$$,
  $$values ('no_active_budget'), ('no_category')$$, 'purchases without an Active budget or a budget line answer without figures');
select results_eq($$select reason from get_expense_claim_approval_routes(array['30960000-0000-0000-0000-0000000000f2']::uuid[])$$,
  $$values ('no_active_budget')$$, 'a claim without an Active budget answers without figures');
select throws_ok($$select * from get_procurement_approval_routes(array['30960000-0000-0000-0000-0000000000c1']::uuid[])$$, 'figures were asked for',
  'a purchase against an Active budget still asks for the figures');
select throws_ok($$select * from get_expense_claim_approval_routes(array['30960000-0000-0000-0000-0000000000f1']::uuid[])$$, 'figures were asked for',
  'a claim against an Active budget still asks for the figures');
select throws_ok($$select * from spend_approval_project_figures(null)$$, 'figures were asked for', 'an absent list still means every project, as before');
select * from finish();
rollback;
