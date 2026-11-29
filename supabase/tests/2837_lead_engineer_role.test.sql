-- 2837_lead_engineer_role.test.sql — the Lead Engineer built-in role: the Engineer's rights plus the price right.
-- Migration under test: 2837_lead_engineer_role.sql. Spec: docs/specs/lead-engineer-role.spec.md.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   delete the sees_prices row (mut:len_sees_prices) ........................ AC-LEN-003 (rates read, price right)
--   drop the lead_engineer arm (mut:len_holds_engineer) ..................... AC-LEN-002 (holds the engineer key, drafts a work order)
--   drop "and public.actor_built_in_role() is not distinct from k.key" ....... bound by 2040_material_coordinator_rights.test.sql (a held-only key: the caller holds only its own job role)
begin;
create extension if not exists pgtap;
select no_plan();
insert into organizations (id, name, default_currency, built_in_roles_enabled) values
 ('28370000-0000-0000-0000-000000000003', 'Lead engineer org', 'IDR', true),
 ('28370000-0000-0000-0000-000000000004', 'Other org', 'IDR', true);
insert into auth.users (id, email) values
 ('28370000-0000-0000-0000-000000000071', 'len-lead@example.com'),
 ('28370000-0000-0000-0000-000000000072', 'len-engineer@example.com'),
 ('28370000-0000-0000-0000-000000000073', 'len-planner@example.com'),
 ('28370000-0000-0000-0000-000000000074', 'len-other-lead@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
 ('28370000-0000-0000-0000-000000000071', '28370000-0000-0000-0000-000000000003', 'Lead', 'len-lead@example.com', 'Engineer', 'active', 'lead_engineer'),
 ('28370000-0000-0000-0000-000000000072', '28370000-0000-0000-0000-000000000003', 'Engineer', 'len-engineer@example.com', 'Engineer', 'active', 'engineer'),
 ('28370000-0000-0000-0000-000000000073', '28370000-0000-0000-0000-000000000003', 'Planner', 'len-planner@example.com', 'Engineer', 'active', 'planner'),
 ('28370000-0000-0000-0000-000000000074', '28370000-0000-0000-0000-000000000004', 'Other lead', 'len-other-lead@example.com', 'Engineer', 'active', 'lead_engineer');
insert into projects (id, org_id, name, status) values ('28370000-0000-0000-0000-000000000081', '28370000-0000-0000-0000-000000000003', 'Site', 'Ongoing Project');
insert into rate_catalogue_items (id, org_id, project_id, item_code, description, unit) values ('28370000-0000-0000-0000-0000000000b1', '28370000-0000-0000-0000-000000000003', '28370000-0000-0000-0000-000000000081', 'A', 'Pipe', 'm');
insert into rate_catalogue_variants (id, org_id, project_id, name) values ('28370000-0000-0000-0000-0000000000b2', '28370000-0000-0000-0000-000000000003', '28370000-0000-0000-0000-000000000081', 'Default');
insert into rate_catalogue_rates (org_id, item_id, variant_id, rate, effective_from) values ('28370000-0000-0000-0000-000000000003', '28370000-0000-0000-0000-0000000000b1', '28370000-0000-0000-0000-0000000000b2', 25, current_date);
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) values ('28370000-0000-0000-0000-0000000000e1', '28370000-0000-0000-0000-000000000003', '28370000-0000-0000-0000-000000000081', 'L1', 'Pipe laying', 'm', 100, 25);

-- AC-LEN-001 the catalogue row and the capability rows: the Engineer's rows plus the price right, nothing else
select is((select base_level::text || '/' || tier || '/' || function_key || '/' || name_en || '/' || name_id from built_in_roles where key = 'lead_engineer'),
  'Engineer/officer/project_control/Lead Engineer/Insinyur Utama', 'AC-LEN-001 the role is an Engineer-level officer of project control with English and Bahasa names');
select is((select string_agg(capability, ',' order by capability) from built_in_role_capabilities where role_key = 'lead_engineer'),
  'billing_steps_view,sees_prices', 'AC-LEN-001 the Lead Engineer holds exactly the Engineer capability rows plus sees_prices');
select is((select string_agg(capability, ',' order by capability) from built_in_role_capabilities where role_key = 'engineer'),
  'billing_steps_view', 'AC-LEN-001 the Engineer job role is unchanged');
select ok(role_has_capability('lead_engineer', 'sees_prices') and not role_has_capability('engineer', 'sees_prices'),
  'AC-LEN-003 only the Lead Engineer of the two holds the price right');

create function pg_temp.act(p text) returns void language sql as $$ select set_config('request.jwt.claims', json_build_object('sub', '28370000-0000-0000-0000-0000000000' || p, 'role', 'authenticated')::text, true) $$;
-- the organisation hides prices from a person who may not see them
update organizations set hide_prices_from_requesters = true where id = '28370000-0000-0000-0000-000000000003';
set local role authenticated;

-- AC-LEN-003 a Lead Engineer reads the catalogue rate; an Engineer, another organisation's Lead Engineer and a planner read none
select pg_temp.act('71');
select ok(get_may_see_prices(), 'AC-LEN-003 with prices hidden the Lead Engineer is shown prices');
select is((select count(*)::int from rate_catalogue_rates), 1, 'AC-LEN-003 the Lead Engineer reads the catalogue rate');
select is((select rate from rate_catalogue_rates), 25::numeric, 'AC-LEN-003 the rate is the real figure, not blank');
select is((select rate from boq_items), 25::numeric, 'AC-LEN-003 the Lead Engineer reads the contract line rate');
select pg_temp.act('72');
select ok(not get_may_see_prices(), 'AC-LEN-003 with prices hidden the Engineer job role is not shown prices');
select is((select count(*)::int from rate_catalogue_rates), 0, 'AC-LEN-003 the Engineer reads no catalogue rate');
select pg_temp.act('73');
select is((select count(*)::int from rate_catalogue_rates), 0, 'AC-LEN-003 a planner reads no catalogue rate');
select pg_temp.act('74');
select is((select count(*)::int from rate_catalogue_rates), 0, 'AC-LEN-003 another organisation''s Lead Engineer reads none of these rates');
select is((select count(*)::int from boq_items), 0, 'AC-LEN-003 another organisation''s Lead Engineer reads none of these contract lines');

-- AC-LEN-002 the Lead Engineer holds the engineer key too, and only that; no other job role gains it
select pg_temp.act('71');
select ok(actor_holds_job_role('engineer'), 'AC-LEN-002 the Lead Engineer holds the engineer key');
select ok(actor_holds_job_role('lead_engineer'), 'AC-LEN-002 the Lead Engineer holds its own key');
select ok(not actor_holds_job_role('planner'), 'AC-LEN-002 the Lead Engineer does not hold the planner key');
select lives_ok($$insert into work_orders (project_id, title, order_value, tax_treatment, tax_amount) values ('28370000-0000-0000-0000-000000000081', 'Captured by lead', 0, 'exclusive', 0)$$,
  'AC-LEN-002 the Lead Engineer captures a draft work order as the Engineer does');
select ok(actor_may_see_billing_steps(), 'AC-LEN-002 the Lead Engineer sees billing steps as the Engineer does');
select pg_temp.act('72');
select ok(actor_holds_job_role('engineer') and not actor_holds_job_role('lead_engineer'), 'AC-LEN-002 the Engineer holds the engineer key only');
select pg_temp.act('73');
select ok(not actor_holds_job_role('engineer') and not actor_holds_job_role('lead_engineer'), 'AC-LEN-002 a planner holds neither');
select throws_ok($$insert into work_orders (project_id, title, order_value, tax_treatment, tax_amount) values ('28370000-0000-0000-0000-000000000081', 'No', 0, 'exclusive', 0)$$, '42501', null,
  'AC-LEN-002 a planner cannot capture a draft work order');
select * from finish();
rollback;
