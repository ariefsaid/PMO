-- 3340: the project overview asks for each part in a statement of its own. A part that is not asked for does not run, so it cannot refuse
-- the whole answer, and each part that is asked for is the answer of its own read. Every role is in project_overview_read.test.sql.
begin;
create extension if not exists pgtap;
select plan(9);

insert into organizations (id, name, default_currency, default_timezone) values ('33400000-0000-0000-0000-00000000000a', '3340 A', 'IDR', 'Asia/Makassar');
insert into auth.users (id, email) select ('33400000-0000-0000-0000-0000000000a' || n)::uuid, '3340-' || n || '@example.test' from generate_series(1, 2) n;
set local session_replication_role = replica;  -- plain rows: the write rules of these tables have their own tests
insert into profiles (id, org_id, full_name, email, role, status)
  select ('33400000-0000-0000-0000-0000000000a' || n)::uuid, '33400000-0000-0000-0000-00000000000a', 'Person ' || n, '3340-' || n || '@example.test', r::user_role, 'active' from (values (1, 'Admin'), (2, 'Engineer')) x(n, r);
insert into projects (id, org_id, name, status, currency, contract_value, tax_treatment, tax_amount, pmo_project_number) values
  ('33400000-0000-0000-0000-0000000000d1', '33400000-0000-0000-0000-00000000000a', 'Steps', 'Ongoing Project', 'IDR', 9000, 'exclusive', 0, '3340-1');
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate, line_no) values
  ('33400000-0000-0000-0000-0000000000b1', '33400000-0000-0000-0000-00000000000a', '33400000-0000-0000-0000-0000000000d1', 'A', 'No number', 'm', 10, 100, null),
  ('33400000-0000-0000-0000-0000000000b2', '33400000-0000-0000-0000-00000000000a', '33400000-0000-0000-0000-0000000000d1', 'B', 'Number 1', 'm', 20, 100, 1);
insert into work_orders (id, org_id, project_id, title, status, order_value, currency, tax_treatment, tax_amount) values
  ('33400000-0000-0000-0000-0000000000c1', '33400000-0000-0000-0000-00000000000a', '33400000-0000-0000-0000-0000000000d1', 'Ordered', 'Issued', 500, 'IDR', 'exclusive', 0),
  ('33400000-0000-0000-0000-0000000000c2', '33400000-0000-0000-0000-00000000000a', '33400000-0000-0000-0000-0000000000d1', 'Cancelled', 'Cancelled', 500, 'IDR', 'exclusive', 0);
insert into work_order_lines (org_id, work_order_id, boq_item_id, quantity)
  select '33400000-0000-0000-0000-00000000000a', ('33400000-0000-0000-0000-0000000000c' || n)::uuid, '33400000-0000-0000-0000-0000000000b2', 5 from generate_series(1, 2) n;
insert into survey_records (org_id, project_id, work_order_id, boq_item_id, survey_date, surveyed_quantity, quality_ready_quantity, status, recorded_by, confirmed_by, confirmed_at, confirm_basis)
  select '33400000-0000-0000-0000-00000000000a', '33400000-0000-0000-0000-0000000000d1', ('33400000-0000-0000-0000-0000000000c' || n)::uuid, '33400000-0000-0000-0000-0000000000b2', '2026-12-01', 4, 3, 'confirmed',
         '33400000-0000-0000-0000-0000000000a1', '33400000-0000-0000-0000-0000000000a1', now(), 'standard' from generate_series(1, 2) n;
set local session_replication_role = origin;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"33400000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
create temp table a on commit drop as select * from get_project_overview_read('33400000-0000-0000-0000-0000000000d1', true, true, true);
select is((select count(*) from a), 1::bigint, 'the overview is one row');
select is((select billing from a), get_project_billing('33400000-0000-0000-0000-0000000000d1'), 'the bill is the answer of its own read');
select is((select finances from a), get_project_finances('33400000-0000-0000-0000-0000000000d1'), 'the money figures are the answer of their own read');
select is((select jsonb_path_query_array(boq_items, '$[*].item_code') from a), '["B", "A"]', 'contract lines keep their order, a line without a number last');
select is((select jsonb_path_query_array(survey_figures, '$[*].work_order_id') from a), '["33400000-0000-0000-0000-0000000000c1"]',
  'surveyed quantities come only for the work orders of the bill');
select is((select org_default_timezone from a), 'Asia/Makassar', 'the time zone of the organisation is in the same row');

select set_config('request.jwt.claims', '{"sub":"33400000-0000-0000-0000-0000000000a2","role":"authenticated"}', true);
select throws_ok($$select * from get_project_overview_read('33400000-0000-0000-0000-0000000000d1', true, true, true)$$, '42501', 'not authorized', 'an Engineer who asks for the money is refused');
select is((select to_jsonb(r) - 'milestones' - 'comment_count' - 'org_default_currency' - 'org_default_timezone' - 'project_id'
             from get_project_overview_read('33400000-0000-0000-0000-0000000000d1', false, false, false) r),
  '{"finances": null, "billing": null, "boq_items": null, "budget_versions": null, "committed_spend": null, "external_domain_ownership": null, "reads_erp_ledger": null, "survey_figures": null, "budget_positions": null}',
  'a part that is not asked for does not run and is empty');
select isnt((select external_domain_ownership from get_project_overview_read('33400000-0000-0000-0000-0000000000d1', false, true, false)), null, 'the commitments part can be read without the money');

select * from finish();
rollback;
