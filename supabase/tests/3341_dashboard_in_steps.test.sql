-- 3341: the executive dashboard works in steps and hands the rows of one step to the next as lists, one for each column. A list that loses an
-- empty value moves the figures to another project, so these projects have empty values in different columns. Figures are counted by hand.
begin;
create extension if not exists pgtap;
select plan(14);

insert into organizations (id, name, default_currency, default_timezone) values
  ('33410000-0000-0000-0000-00000000000a', '3341 A', 'IDR', 'UTC'), ('33410000-0000-0000-0000-00000000000b', '3341 B', 'IDR', 'UTC');
insert into auth.users (id, email) select ('33410000-0000-0000-0000-0000000000a' || n)::uuid, '3341-' || n || '@example.test' from generate_series(1, 2) n;
set local session_replication_role = replica;  -- plain rows: the write rules of these tables have their own tests
insert into profiles (id, org_id, full_name, email, role, status) values
  ('33410000-0000-0000-0000-0000000000a1', '33410000-0000-0000-0000-00000000000a', 'Exec', '3341-1@example.test', 'Executive', 'active'),
  ('33410000-0000-0000-0000-0000000000a2', '33410000-0000-0000-0000-00000000000b', 'Other', '3341-2@example.test', 'Executive', 'active');
insert into companies (id, org_id, name, short_name, type) values ('33410000-0000-0000-0000-0000000000f1', '33410000-0000-0000-0000-00000000000a', 'Long client name', ' CL ', 'Client');
-- d1 has a client and no budget. d2 has a budget and a contract with tax inside. d3 is in another currency. d4 is archived. d5 and d6 are sales.
insert into projects (id, org_id, name, status, currency, contract_value, tax_treatment, tax_amount, client_id, archived_at, go_probability, get_probability, pmo_project_number)
  select ('33410000-0000-0000-0000-0000000000d' || n)::uuid, '33410000-0000-0000-0000-00000000000a', 'P' || n, s::project_status, c, v, t, x, k::uuid, a::timestamptz, 0.5, 0.5, '3341-' || n
    from (values (1, 'Ongoing Project', 'IDR', 0, 'exclusive', 0, '33410000-0000-0000-0000-0000000000f1', null), (2, 'Ongoing Project', 'IDR', 1100, 'inclusive', 100, null, null),
                 (3, 'Close Out', 'USD', 70, 'exclusive', 0, null, null), (4, 'Ongoing Project', 'IDR', 9999, 'exclusive', 0, null, '2026-12-01'),
                 (5, 'Leads', 'IDR', 400, 'exclusive', 0, null, null), (6, 'Negotiation', 'IDR', 800, 'exclusive', 0, null, null)) p(n, s, c, v, t, x, k, a);
insert into budget_versions (id, org_id, project_id, version, name, status, currency) values
  ('33410000-0000-0000-0000-0000000000b2', '33410000-0000-0000-0000-00000000000a', '33410000-0000-0000-0000-0000000000d2', 1, 'V1', 'Active', 'IDR'),
  ('33410000-0000-0000-0000-0000000000b6', '33410000-0000-0000-0000-00000000000a', '33410000-0000-0000-0000-0000000000d6', 1, 'V1', 'Active', 'IDR');
insert into budget_line_items (org_id, budget_version_id, category, budgeted_amount) values
  ('33410000-0000-0000-0000-00000000000a', '33410000-0000-0000-0000-0000000000b2', 'Materials', 500), ('33410000-0000-0000-0000-00000000000a', '33410000-0000-0000-0000-0000000000b6', 'Labor', 300);
-- Late work: two tasks of d1, where one is the parent of the other and so does not count, and one invoice of d2.
insert into tasks (id, org_id, project_id, name, status, end_date, parent_task_id) values
  ('33410000-0000-0000-0000-0000000000e1', '33410000-0000-0000-0000-00000000000a', '33410000-0000-0000-0000-0000000000d1', 'Parent', 'To Do', '2026-01-01', null),
  ('33410000-0000-0000-0000-0000000000e2', '33410000-0000-0000-0000-00000000000a', '33410000-0000-0000-0000-0000000000d1', 'Child', 'To Do', '2026-01-01', '33410000-0000-0000-0000-0000000000e1');
insert into project_milestones (org_id, project_id, name, target_date, input_pct) values ('33410000-0000-0000-0000-00000000000a', '33410000-0000-0000-0000-0000000000d1', 'Late phase', '2026-01-01', 50);
insert into sales_invoices (org_id, project_id, si_number, invoice_date, amount, status, currency, tax_treatment, tax_amount) values
  ('33410000-0000-0000-0000-00000000000a', '33410000-0000-0000-0000-0000000000d2', '3341-I', '2026-01-01', 250, 'Unpaid', 'IDR', 'exclusive', 0);
insert into procurements (org_id, title, project_id, requested_by_id, status, total_value, currency) values
  ('33410000-0000-0000-0000-00000000000a', 'Waiting', '33410000-0000-0000-0000-0000000000d2', '33410000-0000-0000-0000-0000000000a1', 'Requested', 40, 'IDR');
set local session_replication_role = origin;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"33410000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
create temp table d on commit drop as select get_executive_dashboard()::jsonb as j;
create function pg_temp.project(p text, k text) returns jsonb language sql stable as $$ select x - 'id' from d, jsonb_array_elements(j->k) x where x->>'id' = '33410000-0000-0000-0000-0000000000' || p $$;
select is((select j->>'active_projects' from d), '2', 'two projects are active: the archived one does not count');
select is((select j->'projects_by_status' from d), '[{"count": 1, "status": "Leads"}, {"count": 1, "status": "Negotiation"}, {"count": 2, "status": "Ongoing Project"}, {"count": 1, "status": "Close Out"}]', 'projects by status, in the order of the sales stages');
select is((select j->'procurements_by_status' from d), '[{"count": 1, "status": "Requested"}]', 'purchases by status');
select is((select jsonb_path_query_array(j, '$.on_hand_value_by_currency[*].contract_value') from d), '[1000, 70]', 'contracts on hand for each currency, without the tax that is inside');
select is((select j->>'pipeline_total_value' from d)::numeric, 1200::numeric, 'the sales value');
select is((select j->>'pipeline_weighted_value' from d)::numeric, 300::numeric, 'the sales value with its chances');
select is((select jsonb_path_query_array(j, '$.pipeline_total_value_by_currency[*].forecast_margin') from d), '[500]', 'the forecast margin comes from the sale with a budget');
select is(pg_temp.project('d1', 'top_projects') ->> 'client_name', 'CL', 'the client with its short name stays with its project');
select is(pg_temp.project('d1', 'top_projects') -> 'budget', 'null', 'the project without a budget stays empty');
select is((pg_temp.project('d2', 'top_projects') ->> 'budget')::numeric, 500::numeric, 'the budget stays with its project');
select is((pg_temp.project('d2', 'attention_projects') ->> 'budget_used_ratio')::numeric, 0::numeric, 'a budget without spending is used for zero');
select is((select jsonb_agg(jsonb_build_array(x->>'name', x->'overdue_tasks', x->'overdue_milestones', x->'overdue_invoices', x->'waiting_approvals') order by x->>'name') from d, jsonb_array_elements(j->'attention_projects') x),
  '[["P1", 1, 1, 0, 0], ["P2", 0, 0, 1, 1]]', 'late tasks, late phases, late invoices and waiting purchases stay with their project');
select set_config('request.jwt.claims', '{"sub":"33410000-0000-0000-0000-0000000000a2","role":"authenticated"}', true);
select is((select j->>'active_projects' || (j->>'on_hand_margin') || (j->>'total_contract_value_by_currency') || (j->>'top_projects') from (select get_executive_dashboard()::jsonb j) x), '00{}[]', 'an organisation without projects gets zeros and empty lists');
select is((select j->'attention_projects' from (select get_executive_dashboard()::jsonb j) x), '[]', 'and no project of another organisation');

select * from finish();
rollback;
