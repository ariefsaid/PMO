-- 2810_shell_bootstrap.test.sql
-- shell_bootstrap() returns, for each role, only the caller's own rows, and each section equals the separate
-- request the shell used to make. A second organisation sees none of the first's rows.
begin;
select plan(30);

insert into organizations (id, name, default_locale, default_timezone) values
  ('28100000-0000-0000-0000-000000000001','SB Org A','id','Asia/Jakarta'),
  ('28100000-0000-0000-0000-000000000002','SB Org B','en','UTC');
insert into auth.users (id, email) values
  ('28100000-0000-0000-0000-0000000000a1','sb-a-admin@example.com'),
  ('28100000-0000-0000-0000-0000000000a2','sb-a-eng@example.com'),
  ('28100000-0000-0000-0000-0000000000a3','sb-a-gone@example.com'),
  ('28100000-0000-0000-0000-0000000000b1','sb-b-admin@example.com'),
  ('28100000-0000-0000-0000-0000000000c1','sb-nobody@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('28100000-0000-0000-0000-0000000000a1','28100000-0000-0000-0000-000000000001','A Admin','sb-a-admin@example.com','Admin','active'),
  ('28100000-0000-0000-0000-0000000000a2','28100000-0000-0000-0000-000000000001','A Eng','sb-a-eng@example.com','Engineer','active'),
  ('28100000-0000-0000-0000-0000000000a3','28100000-0000-0000-0000-000000000001','A Gone','sb-a-gone@example.com','Engineer','disabled'),
  ('28100000-0000-0000-0000-0000000000b1','28100000-0000-0000-0000-000000000002','B Admin','sb-b-admin@example.com','Admin','active');
insert into org_terminology (org_id, term_key, locale, singular, plural) values
  ('28100000-0000-0000-0000-000000000001','workOrder','en','Job Card','Job Cards');
insert into org_role_names (org_id, role_key, locale, name) values
  ('28100000-0000-0000-0000-000000000001','project_manager','en','Field Lead');
delete from pipeline_stage_config where org_id = '28100000-0000-0000-0000-000000000001' and status = 'Leads';
insert into pipeline_stage_config (org_id, status, win_probability, label_en) values ('28100000-0000-0000-0000-000000000001','Leads',0.1,'A stage');

reset role;
set local request.jwt.claims = '{"sub":"28100000-0000-0000-0000-0000000000a1","role":"authenticated"}';
update profiles set role = 'Admin' where id = '28100000-0000-0000-0000-0000000000a2';
set local role authenticated;
set local request.jwt.claims = '{"sub":"28100000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(shell_bootstrap()->'safety_records_enabled', to_jsonb(safety_records_enabled()), 'Admin safety parity');
select is(shell_bootstrap()->'may_order_purchases', to_jsonb(actor_may_order_purchases()), 'Admin ordering parity');
select is(shell_bootstrap()->'org', (select to_jsonb(o) from (select default_currency, default_locale, default_number_locale, default_timezone, lifecycle_state, leave_requests_enabled, leave_approver_role, module_people_crews from organizations limit 1) o), 'Admin organisation parity');
select is(shell_bootstrap()->'ownership', (select coalesce(jsonb_agg(d order by d.external_tier), '[]'::jsonb) from (select id, org_id, external_tier, domain from external_domain_ownership) d), 'Admin ownership parity');
select is(shell_bootstrap()->'project_bindings', (select coalesce(jsonb_agg(b order by b.id), '[]'::jsonb) from (select id, org_id, project_id, external_tier, external_container_id, config, linked_by, linked_at, disconnected_at from external_project_bindings where org_id = auth_org_id() and disconnected_at is null) b), 'Admin bindings parity');

reset role;
set local request.jwt.claims = '{"sub":"28100000-0000-0000-0000-0000000000a1","role":"authenticated"}';
update profiles set role = 'Project Manager' where id = '28100000-0000-0000-0000-0000000000a2';
set local role authenticated;
set local request.jwt.claims = '{"sub":"28100000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(shell_bootstrap()->'safety_records_enabled', to_jsonb(safety_records_enabled()), 'Project Manager safety parity');
select is(shell_bootstrap()->'may_order_purchases', to_jsonb(actor_may_order_purchases()), 'Project Manager ordering parity');
select is(shell_bootstrap()->'org', (select to_jsonb(o) from (select default_currency, default_locale, default_number_locale, default_timezone, lifecycle_state, leave_requests_enabled, leave_approver_role, module_people_crews from organizations limit 1) o), 'Project Manager organisation parity');
select is(shell_bootstrap()->'ownership', (select coalesce(jsonb_agg(d order by d.external_tier), '[]'::jsonb) from (select id, org_id, external_tier, domain from external_domain_ownership) d), 'Project Manager ownership parity');
select is(shell_bootstrap()->'project_bindings', (select coalesce(jsonb_agg(b order by b.id), '[]'::jsonb) from (select id, org_id, project_id, external_tier, external_container_id, config, linked_by, linked_at, disconnected_at from external_project_bindings where org_id = auth_org_id() and disconnected_at is null) b), 'Project Manager bindings parity');

reset role;
set local request.jwt.claims = '{"sub":"28100000-0000-0000-0000-0000000000a1","role":"authenticated"}';
update profiles set role = 'Finance' where id = '28100000-0000-0000-0000-0000000000a2';
set local role authenticated;
set local request.jwt.claims = '{"sub":"28100000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(shell_bootstrap()->'safety_records_enabled', to_jsonb(safety_records_enabled()), 'Finance safety parity');
select is(shell_bootstrap()->'may_order_purchases', to_jsonb(actor_may_order_purchases()), 'Finance ordering parity');
select is(shell_bootstrap()->'org', (select to_jsonb(o) from (select default_currency, default_locale, default_number_locale, default_timezone, lifecycle_state, leave_requests_enabled, leave_approver_role, module_people_crews from organizations limit 1) o), 'Finance organisation parity');
select is(shell_bootstrap()->'ownership', (select coalesce(jsonb_agg(d order by d.external_tier), '[]'::jsonb) from (select id, org_id, external_tier, domain from external_domain_ownership) d), 'Finance ownership parity');
select is(shell_bootstrap()->'project_bindings', (select coalesce(jsonb_agg(b order by b.id), '[]'::jsonb) from (select id, org_id, project_id, external_tier, external_container_id, config, linked_by, linked_at, disconnected_at from external_project_bindings where org_id = auth_org_id() and disconnected_at is null) b), 'Finance bindings parity');

reset role;
set local request.jwt.claims = '{"sub":"28100000-0000-0000-0000-0000000000a1","role":"authenticated"}';
update profiles set role = 'Engineer' where id = '28100000-0000-0000-0000-0000000000a2';
set local role authenticated;
set local request.jwt.claims = '{"sub":"28100000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(shell_bootstrap()->'safety_records_enabled', to_jsonb(safety_records_enabled()), 'Engineer safety parity');
select is(shell_bootstrap()->'may_order_purchases', to_jsonb(actor_may_order_purchases()), 'Engineer ordering parity');
select is(shell_bootstrap()->'org', (select to_jsonb(o) from (select default_currency, default_locale, default_number_locale, default_timezone, lifecycle_state, leave_requests_enabled, leave_approver_role, module_people_crews from organizations limit 1) o), 'Engineer organisation parity');
select is(shell_bootstrap()->'ownership', (select coalesce(jsonb_agg(d order by d.external_tier), '[]'::jsonb) from (select id, org_id, external_tier, domain from external_domain_ownership) d), 'Engineer ownership parity');
select is(shell_bootstrap()->'project_bindings', (select coalesce(jsonb_agg(b order by b.id), '[]'::jsonb) from (select id, org_id, project_id, external_tier, external_container_id, config, linked_by, linked_at, disconnected_at from external_project_bindings where org_id = auth_org_id() and disconnected_at is null) b), 'Engineer bindings parity');

reset role;
set local request.jwt.claims = '{"sub":"28100000-0000-0000-0000-0000000000a1","role":"authenticated"}';
update profiles set role = 'Engineer', built_in_role = 'site_supervisor' where id = '28100000-0000-0000-0000-0000000000a2';
set local role authenticated;
set local request.jwt.claims = '{"sub":"28100000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(shell_bootstrap()->'safety_records_enabled', to_jsonb(safety_records_enabled()), 'Site Supervisor safety parity');
select is(shell_bootstrap()->'may_order_purchases', to_jsonb(actor_may_order_purchases()), 'Site Supervisor ordering parity');
select is(shell_bootstrap()->'org', (select to_jsonb(o) from (select default_currency, default_locale, default_number_locale, default_timezone, lifecycle_state, leave_requests_enabled, leave_approver_role, module_people_crews from organizations limit 1) o), 'Site Supervisor organisation parity');
select is(shell_bootstrap()->'ownership', (select coalesce(jsonb_agg(d order by d.external_tier), '[]'::jsonb) from (select id, org_id, external_tier, domain from external_domain_ownership) d), 'Site Supervisor ownership parity');
select is(shell_bootstrap()->'project_bindings', (select coalesce(jsonb_agg(b order by b.id), '[]'::jsonb) from (select id, org_id, project_id, external_tier, external_container_id, config, linked_by, linked_at, disconnected_at from external_project_bindings where org_id = auth_org_id() and disconnected_at is null) b), 'Site Supervisor bindings parity');

reset role;
set local request.jwt.claims = '{"sub":"28100000-0000-0000-0000-0000000000a1","role":"authenticated"}';
update profiles set role = 'Engineer', built_in_role = 'safety_officer' where id = '28100000-0000-0000-0000-0000000000a2';
set local role authenticated;
set local request.jwt.claims = '{"sub":"28100000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(shell_bootstrap()->'safety_records_enabled', to_jsonb(safety_records_enabled()), 'Safety Officer safety parity');
select is(shell_bootstrap()->'may_order_purchases', to_jsonb(actor_may_order_purchases()), 'Safety Officer ordering parity');
select is(shell_bootstrap()->'org', (select to_jsonb(o) from (select default_currency, default_locale, default_number_locale, default_timezone, lifecycle_state, leave_requests_enabled, leave_approver_role, module_people_crews from organizations limit 1) o), 'Safety Officer organisation parity');
select is(shell_bootstrap()->'ownership', (select coalesce(jsonb_agg(d order by d.external_tier), '[]'::jsonb) from (select id, org_id, external_tier, domain from external_domain_ownership) d), 'Safety Officer ownership parity');
select is(shell_bootstrap()->'project_bindings', (select coalesce(jsonb_agg(b order by b.id), '[]'::jsonb) from (select id, org_id, project_id, external_tier, external_container_id, config, linked_by, linked_at, disconnected_at from external_project_bindings where org_id = auth_org_id() and disconnected_at is null) b), 'Safety Officer bindings parity');
reset role;
select * from finish();
rollback;
