-- Home project rollup: differential figures and a per-project-reader refusal sentinel.
begin;
select no_plan();
insert into public.organizations (id, name, default_currency) values
  ('27990000-0000-0000-0000-00000000000a', 'Own actuals org A', 'IDR'),
  ('27990000-0000-0000-0000-00000000000b', 'Own actuals org B', 'IDR'),
  ('27990000-0000-0000-0000-00000000000c', 'Own actuals org C (document basis)', 'IDR');
insert into auth.users (id, email) values
  ('27990000-0000-0000-0000-0000000000a1', 'own-pm1@example.test'),
  ('27990000-0000-0000-0000-0000000000a2', 'own-pm2@example.test'),
  ('27990000-0000-0000-0000-0000000000a3', 'own-exec@example.test'),
  ('27990000-0000-0000-0000-0000000000a4', 'own-fin@example.test'),
  ('27990000-0000-0000-0000-0000000000a5', 'own-pm-none@example.test'),
  ('27990000-0000-0000-0000-0000000000b1', 'own-pm-b@example.test'),
  ('27990000-0000-0000-0000-0000000000c1', 'own-pm-c@example.test');
insert into public.profiles (id, org_id, full_name, email, role, status) values
  ('27990000-0000-0000-0000-0000000000a1', '27990000-0000-0000-0000-00000000000a', 'Own PM 1', 'own-pm1@example.test', 'Project Manager', 'active'),
  ('27990000-0000-0000-0000-0000000000a2', '27990000-0000-0000-0000-00000000000a', 'Own PM 2', 'own-pm2@example.test', 'Project Manager', 'active'),
  ('27990000-0000-0000-0000-0000000000a3', '27990000-0000-0000-0000-00000000000a', 'Own Exec', 'own-exec@example.test', 'Executive', 'active'),
  ('27990000-0000-0000-0000-0000000000a4', '27990000-0000-0000-0000-00000000000a', 'Own Fin', 'own-fin@example.test', 'Finance', 'active'),
  ('27990000-0000-0000-0000-0000000000a5', '27990000-0000-0000-0000-00000000000a', 'Own PM none', 'own-pm-none@example.test', 'Project Manager', 'active'),
  ('27990000-0000-0000-0000-0000000000b1', '27990000-0000-0000-0000-00000000000b', 'Own PM B', 'own-pm-b@example.test', 'Project Manager', 'active'),
  ('27990000-0000-0000-0000-0000000000c1', '27990000-0000-0000-0000-00000000000c', 'Own PM C', 'own-pm-c@example.test', 'Project Manager', 'active');
-- org A and org B read the ledger (accounting-system basis); org C stays on the document basis
insert into public.external_org_bindings (org_id, external_tier, site_url, secret_ref, status, connected_by, connected_at) values
  ('27990000-0000-0000-0000-00000000000a', 'erpnext', 'https://erp-a.example.test', 'test-ref-a', 'active', '27990000-0000-0000-0000-0000000000a3', now()),
  ('27990000-0000-0000-0000-00000000000b', 'erpnext', 'https://erp-b.example.test', 'test-ref-b', 'active', '27990000-0000-0000-0000-0000000000b1', now());
insert into public.projects (id, org_id, name, status, currency, contract_value, tax_treatment, tax_amount,
                             tax_rate, tax_base_numerator, tax_base_denominator, subject_to_vat, project_manager_id) values
  ('27990000-0000-0000-0000-0000000000d1', '27990000-0000-0000-0000-00000000000a', 'Budgeted', 'Ongoing Project', 'IDR', 9000, 'exclusive', 0, 0, 1, 1, false, '27990000-0000-0000-0000-0000000000a1'),
  ('27990000-0000-0000-0000-0000000000d2', '27990000-0000-0000-0000-00000000000a', 'Unbudgeted', 'Ongoing Project', 'IDR', 8000, 'exclusive', 0, 0, 1, 1, false, '27990000-0000-0000-0000-0000000000a1'),
  ('27990000-0000-0000-0000-0000000000d3', '27990000-0000-0000-0000-00000000000a', 'No readings', 'Ongoing Project', 'IDR', 7000, 'exclusive', 0, 0, 1, 1, false, '27990000-0000-0000-0000-0000000000a1'),
  ('27990000-0000-0000-0000-0000000000d4', '27990000-0000-0000-0000-00000000000a', 'Other PM', 'Ongoing Project', 'IDR', 6000, 'exclusive', 0, 0, 1, 1, false, '27990000-0000-0000-0000-0000000000a2'),
  ('27990000-0000-0000-0000-0000000000d5', '27990000-0000-0000-0000-00000000000a', 'Executive owned', 'Ongoing Project', 'IDR', 5000, 'exclusive', 0, 0, 1, 1, false, '27990000-0000-0000-0000-0000000000a3'),
  ('27990000-0000-0000-0000-0000000000d6', '27990000-0000-0000-0000-00000000000a', 'Finance owned', 'Ongoing Project', 'IDR', 4000, 'exclusive', 0, 0, 1, 1, false, '27990000-0000-0000-0000-0000000000a4'),
  ('27990000-0000-0000-0000-0000000000d7', '27990000-0000-0000-0000-00000000000a', 'Unmanaged', 'Ongoing Project', 'IDR', 3000, 'exclusive', 0, 0, 1, 1, false, null),
  ('27990000-0000-0000-0000-0000000000e1', '27990000-0000-0000-0000-00000000000b', 'Org B project', 'Ongoing Project', 'IDR', 2000, 'exclusive', 0, 0, 1, 1, false, '27990000-0000-0000-0000-0000000000b1'),
  ('27990000-0000-0000-0000-0000000000f1', '27990000-0000-0000-0000-00000000000c', 'Org C project', 'Ongoing Project', 'IDR', 1000, 'exclusive', 0, 0, 1, 1, false, '27990000-0000-0000-0000-0000000000c1');
insert into public.budget_versions (id, org_id, project_id, version, name, status, currency) values
  ('27990000-0000-0000-0000-0000000000b1', '27990000-0000-0000-0000-00000000000a', '27990000-0000-0000-0000-0000000000d1', 1, 'Active', 'Draft', 'IDR');
insert into public.budget_line_items (id, org_id, budget_version_id, category, description, budgeted_amount) values
  ('27990000-0000-0000-0000-0000000000c1', '27990000-0000-0000-0000-00000000000a', '27990000-0000-0000-0000-0000000000b1', 'Labor', 'Labor line', 1000);
update public.budget_versions set status = 'Active' where id = '27990000-0000-0000-0000-0000000000b1';
-- every cost category but the last is mapped in org A (so a partial map is covered); org B maps all of them
insert into public.budget_category_account_map (org_id, category, erp_account, is_push_target)
select '27990000-0000-0000-0000-00000000000a', c, '2799-' || c::text, true
  from unnest(enum_range(null::public.budget_category)) with ordinality t(c, n)
 where n < (select count(*) from unnest(enum_range(null::public.budget_category)));
insert into public.budget_category_account_map (org_id, category, erp_account, is_push_target)
select '27990000-0000-0000-0000-00000000000b', c, '2799-' || c::text, true from unnest(enum_range(null::public.budget_category)) c;
insert into public.erp_actuals_snapshot (org_id, project_id, account, fiscal_year, net, as_of, snapshot_id, created_at) values
  ('27990000-0000-0000-0000-00000000000a', '27990000-0000-0000-0000-0000000000d1', '2799-Labor', 'FY-2026', 1200, '2026-10-01', '27990000-0000-0000-0000-0000000000a9', '2026-10-02'),
  ('27990000-0000-0000-0000-00000000000a', '27990000-0000-0000-0000-0000000000d1', '2799-Labor', 'FY-2025', 40, '2026-10-01', '27990000-0000-0000-0000-0000000000a9', '2026-10-02'),
  ('27990000-0000-0000-0000-00000000000a', '27990000-0000-0000-0000-0000000000d2', '2799-Labor', 'FY-2026', 500, '2026-10-03', '27990000-0000-0000-0000-0000000000a9', '2026-10-02'),
  ('27990000-0000-0000-0000-00000000000a', '27990000-0000-0000-0000-0000000000d2', '2799-Materials', 'FY-2026', 'NaN', '2026-10-03', '27990000-0000-0000-0000-0000000000a9', '2026-10-02'),
  ('27990000-0000-0000-0000-00000000000a', '27990000-0000-0000-0000-0000000000d4', '2799-Labor', 'FY-2026', 777, '2026-10-01', '27990000-0000-0000-0000-0000000000a9', '2026-10-02'),
  ('27990000-0000-0000-0000-00000000000a', '27990000-0000-0000-0000-0000000000d5', '2799-Labor', 'FY-2026', 300, '2026-10-01', '27990000-0000-0000-0000-0000000000a9', '2026-10-02'),
  ('27990000-0000-0000-0000-00000000000a', '27990000-0000-0000-0000-0000000000d6', '2799-Labor', 'FY-2026', 200, '2026-10-01', '27990000-0000-0000-0000-0000000000a9', '2026-10-02'),
  ('27990000-0000-0000-0000-00000000000a', '27990000-0000-0000-0000-0000000000d7', '2799-Labor', 'FY-2026', 100, '2026-10-01', '27990000-0000-0000-0000-0000000000a9', '2026-10-02'),
  ('27990000-0000-0000-0000-00000000000b', '27990000-0000-0000-0000-0000000000e1', '2799-Labor', 'FY-2026', 99, '2026-10-01', '27990000-0000-0000-0000-0000000000b9', '2026-10-02');


create temp table rollup_expected(actor uuid primary key, rows jsonb);
grant all on rollup_expected to authenticated;
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', actor, 'role', 'authenticated')::text, true),
       1 from (values ('27990000-0000-0000-0000-0000000000a1')) u(actor);
insert into rollup_expected select auth.uid(), public.get_pm_dashboard_projects()::jsonb;
select set_config('request.jwt.claims', '{"sub":"27990000-0000-0000-0000-0000000000a2","role":"authenticated"}', true);
insert into rollup_expected select auth.uid(), public.get_pm_dashboard_projects()::jsonb;
select set_config('request.jwt.claims', '{"sub":"27990000-0000-0000-0000-0000000000a5","role":"authenticated"}', true);
insert into rollup_expected select auth.uid(), public.get_pm_dashboard_projects()::jsonb;
select set_config('request.jwt.claims', '{"sub":"27990000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);
insert into rollup_expected select auth.uid(), public.get_pm_dashboard_projects()::jsonb;
select set_config('request.jwt.claims', '{"sub":"27990000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
insert into rollup_expected select auth.uid(), public.get_pm_dashboard_projects()::jsonb;
select is((select (r->>'spent')::numeric from rollup_expected e, jsonb_array_elements(e.rows) r
           where e.actor = '27990000-0000-0000-0000-0000000000a1' and r->>'name' = 'Budgeted'),
          1240::numeric, 'AC-S21-ROLLUP differential fixture contains real multi-year mapped actuals');
reset role;

-- A rollup must not invoke the single-project actuals reader. Its other consumers may fail
-- independently; the home project rows must still be complete and equal to the dev RPC.
create or replace function public.project_mapped_actuals(p_project_id uuid, p_fiscal_year text default null)
returns table(category public.budget_category,mapped boolean,has_rows boolean,
 actuals_to_date numeric,actuals_as_of timestamptz,source_sum numeric,
 tagged_to_date numeric,attributed_to_date numeric,equipment_charge_to_date numeric)
language plpgsql stable security invoker set search_path = public,pg_temp as $$
begin raise exception 'single-project actuals reader refused by rollup proof'; end $$;

create function pg_temp.check_home(p_actor uuid, p_label text) returns setof text
language plpgsql security invoker as $$
declare snapshot jsonb;
begin
 perform set_config('request.jwt.claims', json_build_object('sub', p_actor, 'role', 'authenticated')::text, true);
 snapshot := public.my_home_needs('Project Manager', false);
 return next ok(not (snapshot->'failed' ? 'pmProjects'), 'AC-S21-ROLLUP ' || p_label || ': no per-project actuals call');
 return next is(snapshot->'sources'->'pmProjects', (select rows from rollup_expected where actor = p_actor),
   'AC-S21-ROLLUP ' || p_label || ': same complete rows, figures and order as dev');
end $$;
set local role authenticated;
select * from pg_temp.check_home('27990000-0000-0000-0000-0000000000a1', 'PM: budgeted, incomplete and unread projects');
select * from pg_temp.check_home('27990000-0000-0000-0000-0000000000a2', 'second PM: own projects only');
select * from pg_temp.check_home('27990000-0000-0000-0000-0000000000a5', 'PM without projects');
select * from pg_temp.check_home('27990000-0000-0000-0000-0000000000b1', 'other organisation PM');
select * from pg_temp.check_home('27990000-0000-0000-0000-0000000000c1', 'document-basis PM');
select set_config('request.jwt.claims', '{"sub":"27990000-0000-0000-0000-0000000000a4","role":"authenticated"}', true);
select is(public.my_home_needs('Finance', false)->'sources'->'budgetReview', public.get_finance_budget_review()::jsonb,
 'AC-S21-ROLLUP Finance: same project review as dev');
select * from finish();
rollback;
