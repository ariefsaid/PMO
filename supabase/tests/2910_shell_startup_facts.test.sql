-- 2910_shell_startup_facts.test.sql
-- shell_bootstrap() returns, for each role, only the caller's own rows, and each section equals the separate
-- request the shell used to make. A second organisation sees none of the first's rows.
begin;
select plan(67);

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

insert into auth.users (id, email) values
  ('28100000-0000-0000-0000-0000000000a4', 'sb-a-light@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('28100000-0000-0000-0000-0000000000a4', '28100000-0000-0000-0000-000000000001', 'SB Field', 'sb-a-light@example.com', 'Engineer', 'active', 'field_user');

insert into projects (id, org_id, code, name, status) values
  ('29100000-0000-0000-0000-0000000000a1', '28100000-0000-0000-0000-000000000001', 'SB-A', 'SB A project', 'Ongoing Project'),
  ('29100000-0000-0000-0000-0000000000b1', '28100000-0000-0000-0000-000000000002', 'SB-B', 'SB B project', 'Ongoing Project');
insert into external_domain_ownership (id, org_id, external_tier, domain) values
  ('29100000-0000-0000-0000-0000000000a2', '28100000-0000-0000-0000-000000000001', 'reference', 'reference'),
  ('29100000-0000-0000-0000-0000000000b2', '28100000-0000-0000-0000-000000000002', 'reference', 'reference');
insert into external_project_bindings (id, org_id, project_id, external_tier, external_container_id) values
  ('29100000-0000-0000-0000-0000000000a3', '28100000-0000-0000-0000-000000000001', '29100000-0000-0000-0000-0000000000a1', 'clickup', 'sb-a'),
  ('29100000-0000-0000-0000-0000000000b3', '28100000-0000-0000-0000-000000000002', '29100000-0000-0000-0000-0000000000b1', 'clickup', 'sb-b');

reset role;
set local request.jwt.claims = '{"sub":"28100000-0000-0000-0000-0000000000a1","role":"authenticated"}';
update profiles set role = 'Admin' where id = '28100000-0000-0000-0000-0000000000a2';
set local role authenticated;
set local request.jwt.claims = '{"sub":"28100000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(shell_bootstrap()->'safety_records_enabled', to_jsonb(safety_records_enabled()), 'Admin safety parity');
select is(shell_bootstrap()->'may_order_purchases', to_jsonb(actor_may_order_purchases()), 'Admin ordering parity');
select is(shell_bootstrap()->'org', (select to_jsonb(o) from (select default_currency, default_locale, default_number_locale, default_timezone, lifecycle_state, leave_requests_enabled, leave_approver_role, module_people_crews, module_site_day, clearance_checklist_enabled from organizations limit 1) o), 'Admin organisation parity');
select is(shell_bootstrap()->'ownership', (select coalesce(jsonb_agg(d order by d.external_tier), '[]'::jsonb) from (select id, org_id, external_tier, domain from external_domain_ownership) d), 'Admin ownership parity');
select is(shell_bootstrap()->'project_bindings', (select coalesce(jsonb_agg(b order by b.id), '[]'::jsonb) from (select id, org_id, project_id, external_tier, external_container_id, config, linked_by, linked_at, disconnected_at from external_project_bindings where org_id = auth_org_id() and disconnected_at is null) b), 'Admin bindings parity');
select is(jsonb_array_length(shell_bootstrap()->'ownership'), 1, 'Admin ownership has one positive own-org fixture');
select is(shell_bootstrap()->'ownership'->0->>'id', '29100000-0000-0000-0000-0000000000a2', 'Admin ownership excludes the foreign fixture');
select is(jsonb_array_length(shell_bootstrap()->'project_bindings'), 1, 'Admin bindings has one positive own-org fixture');
select is(shell_bootstrap()->'project_bindings'->0->>'id', '29100000-0000-0000-0000-0000000000a3', 'Admin bindings excludes the foreign fixture');


reset role;
set local request.jwt.claims = '{"sub":"28100000-0000-0000-0000-0000000000a1","role":"authenticated"}';
update profiles set role = 'Project Manager' where id = '28100000-0000-0000-0000-0000000000a2';
set local role authenticated;
set local request.jwt.claims = '{"sub":"28100000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(shell_bootstrap()->'safety_records_enabled', to_jsonb(safety_records_enabled()), 'Project Manager safety parity');
select is(shell_bootstrap()->'may_order_purchases', to_jsonb(actor_may_order_purchases()), 'Project Manager ordering parity');
select is(shell_bootstrap()->'org', (select to_jsonb(o) from (select default_currency, default_locale, default_number_locale, default_timezone, lifecycle_state, leave_requests_enabled, leave_approver_role, module_people_crews, module_site_day, clearance_checklist_enabled from organizations limit 1) o), 'Project Manager organisation parity');
select is(shell_bootstrap()->'ownership', (select coalesce(jsonb_agg(d order by d.external_tier), '[]'::jsonb) from (select id, org_id, external_tier, domain from external_domain_ownership) d), 'Project Manager ownership parity');
select is(shell_bootstrap()->'project_bindings', (select coalesce(jsonb_agg(b order by b.id), '[]'::jsonb) from (select id, org_id, project_id, external_tier, external_container_id, config, linked_by, linked_at, disconnected_at from external_project_bindings where org_id = auth_org_id() and disconnected_at is null) b), 'Project Manager bindings parity');
select is(jsonb_array_length(shell_bootstrap()->'ownership'), 1, 'Project Manager ownership has one positive own-org fixture');
select is(shell_bootstrap()->'ownership'->0->>'id', '29100000-0000-0000-0000-0000000000a2', 'Project Manager ownership excludes the foreign fixture');
select is(jsonb_array_length(shell_bootstrap()->'project_bindings'), 1, 'Project Manager bindings has one positive own-org fixture');
select is(shell_bootstrap()->'project_bindings'->0->>'id', '29100000-0000-0000-0000-0000000000a3', 'Project Manager bindings excludes the foreign fixture');


reset role;
set local request.jwt.claims = '{"sub":"28100000-0000-0000-0000-0000000000a1","role":"authenticated"}';
update profiles set role = 'Finance' where id = '28100000-0000-0000-0000-0000000000a2';
set local role authenticated;
set local request.jwt.claims = '{"sub":"28100000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(shell_bootstrap()->'safety_records_enabled', to_jsonb(safety_records_enabled()), 'Finance safety parity');
select is(shell_bootstrap()->'may_order_purchases', to_jsonb(actor_may_order_purchases()), 'Finance ordering parity');
select is(shell_bootstrap()->'org', (select to_jsonb(o) from (select default_currency, default_locale, default_number_locale, default_timezone, lifecycle_state, leave_requests_enabled, leave_approver_role, module_people_crews, module_site_day, clearance_checklist_enabled from organizations limit 1) o), 'Finance organisation parity');
select is(shell_bootstrap()->'ownership', (select coalesce(jsonb_agg(d order by d.external_tier), '[]'::jsonb) from (select id, org_id, external_tier, domain from external_domain_ownership) d), 'Finance ownership parity');
select is(shell_bootstrap()->'project_bindings', (select coalesce(jsonb_agg(b order by b.id), '[]'::jsonb) from (select id, org_id, project_id, external_tier, external_container_id, config, linked_by, linked_at, disconnected_at from external_project_bindings where org_id = auth_org_id() and disconnected_at is null) b), 'Finance bindings parity');
select is(jsonb_array_length(shell_bootstrap()->'ownership'), 1, 'Finance ownership has one positive own-org fixture');
select is(shell_bootstrap()->'ownership'->0->>'id', '29100000-0000-0000-0000-0000000000a2', 'Finance ownership excludes the foreign fixture');
select is(jsonb_array_length(shell_bootstrap()->'project_bindings'), 1, 'Finance bindings has one positive own-org fixture');
select is(shell_bootstrap()->'project_bindings'->0->>'id', '29100000-0000-0000-0000-0000000000a3', 'Finance bindings excludes the foreign fixture');


reset role;
set local request.jwt.claims = '{"sub":"28100000-0000-0000-0000-0000000000a1","role":"authenticated"}';
update profiles set role = 'Engineer' where id = '28100000-0000-0000-0000-0000000000a2';
set local role authenticated;
set local request.jwt.claims = '{"sub":"28100000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(shell_bootstrap()->'safety_records_enabled', to_jsonb(safety_records_enabled()), 'Engineer safety parity');
select is(shell_bootstrap()->'may_order_purchases', to_jsonb(actor_may_order_purchases()), 'Engineer ordering parity');
select is(shell_bootstrap()->'org', (select to_jsonb(o) from (select default_currency, default_locale, default_number_locale, default_timezone, lifecycle_state, leave_requests_enabled, leave_approver_role, module_people_crews, module_site_day, clearance_checklist_enabled from organizations limit 1) o), 'Engineer organisation parity');
select is(shell_bootstrap()->'ownership', (select coalesce(jsonb_agg(d order by d.external_tier), '[]'::jsonb) from (select id, org_id, external_tier, domain from external_domain_ownership) d), 'Engineer ownership parity');
select is(shell_bootstrap()->'project_bindings', (select coalesce(jsonb_agg(b order by b.id), '[]'::jsonb) from (select id, org_id, project_id, external_tier, external_container_id, config, linked_by, linked_at, disconnected_at from external_project_bindings where org_id = auth_org_id() and disconnected_at is null) b), 'Engineer bindings parity');
select is(jsonb_array_length(shell_bootstrap()->'ownership'), 1, 'Engineer ownership has one positive own-org fixture');
select is(shell_bootstrap()->'ownership'->0->>'id', '29100000-0000-0000-0000-0000000000a2', 'Engineer ownership excludes the foreign fixture');
select is(jsonb_array_length(shell_bootstrap()->'project_bindings'), 1, 'Engineer bindings has one positive own-org fixture');
select is(shell_bootstrap()->'project_bindings'->0->>'id', '29100000-0000-0000-0000-0000000000a3', 'Engineer bindings excludes the foreign fixture');


reset role;
set local request.jwt.claims = '{"sub":"28100000-0000-0000-0000-0000000000a1","role":"authenticated"}';
update profiles set role = 'Engineer', built_in_role = 'site_supervisor' where id = '28100000-0000-0000-0000-0000000000a2';
set local role authenticated;
set local request.jwt.claims = '{"sub":"28100000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(shell_bootstrap()->'safety_records_enabled', to_jsonb(safety_records_enabled()), 'Site Supervisor safety parity');
select is(shell_bootstrap()->'may_order_purchases', to_jsonb(actor_may_order_purchases()), 'Site Supervisor ordering parity');
select is(shell_bootstrap()->'org', (select to_jsonb(o) from (select default_currency, default_locale, default_number_locale, default_timezone, lifecycle_state, leave_requests_enabled, leave_approver_role, module_people_crews, module_site_day, clearance_checklist_enabled from organizations limit 1) o), 'Site Supervisor organisation parity');
select is(shell_bootstrap()->'ownership', (select coalesce(jsonb_agg(d order by d.external_tier), '[]'::jsonb) from (select id, org_id, external_tier, domain from external_domain_ownership) d), 'Site Supervisor ownership parity');
select is(shell_bootstrap()->'project_bindings', (select coalesce(jsonb_agg(b order by b.id), '[]'::jsonb) from (select id, org_id, project_id, external_tier, external_container_id, config, linked_by, linked_at, disconnected_at from external_project_bindings where org_id = auth_org_id() and disconnected_at is null) b), 'Site Supervisor bindings parity');
select is(jsonb_array_length(shell_bootstrap()->'ownership'), 1, 'Site Supervisor ownership has one positive own-org fixture');
select is(shell_bootstrap()->'ownership'->0->>'id', '29100000-0000-0000-0000-0000000000a2', 'Site Supervisor ownership excludes the foreign fixture');
select is(jsonb_array_length(shell_bootstrap()->'project_bindings'), 1, 'Site Supervisor bindings has one positive own-org fixture');
select is(shell_bootstrap()->'project_bindings'->0->>'id', '29100000-0000-0000-0000-0000000000a3', 'Site Supervisor bindings excludes the foreign fixture');


reset role;
set local request.jwt.claims = '{"sub":"28100000-0000-0000-0000-0000000000a1","role":"authenticated"}';
update profiles set role = 'Engineer', built_in_role = 'safety_officer' where id = '28100000-0000-0000-0000-0000000000a2';
set local role authenticated;
set local request.jwt.claims = '{"sub":"28100000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(shell_bootstrap()->'safety_records_enabled', to_jsonb(safety_records_enabled()), 'Safety Officer safety parity');
select is(shell_bootstrap()->'may_order_purchases', to_jsonb(actor_may_order_purchases()), 'Safety Officer ordering parity');
select is(shell_bootstrap()->'org', (select to_jsonb(o) from (select default_currency, default_locale, default_number_locale, default_timezone, lifecycle_state, leave_requests_enabled, leave_approver_role, module_people_crews, module_site_day, clearance_checklist_enabled from organizations limit 1) o), 'Safety Officer organisation parity');
select is(shell_bootstrap()->'ownership', (select coalesce(jsonb_agg(d order by d.external_tier), '[]'::jsonb) from (select id, org_id, external_tier, domain from external_domain_ownership) d), 'Safety Officer ownership parity');
select is(shell_bootstrap()->'project_bindings', (select coalesce(jsonb_agg(b order by b.id), '[]'::jsonb) from (select id, org_id, project_id, external_tier, external_container_id, config, linked_by, linked_at, disconnected_at from external_project_bindings where org_id = auth_org_id() and disconnected_at is null) b), 'Safety Officer bindings parity');
select is(jsonb_array_length(shell_bootstrap()->'ownership'), 1, 'Safety Officer ownership has one positive own-org fixture');
select is(shell_bootstrap()->'ownership'->0->>'id', '29100000-0000-0000-0000-0000000000a2', 'Safety Officer ownership excludes the foreign fixture');
select is(jsonb_array_length(shell_bootstrap()->'project_bindings'), 1, 'Safety Officer bindings has one positive own-org fixture');
select is(shell_bootstrap()->'project_bindings'->0->>'id', '29100000-0000-0000-0000-0000000000a3', 'Safety Officer bindings excludes the foreign fixture');


-- The other organization gets its positive fixtures, never the first organization's.
set local request.jwt.claims = '{"sub":"28100000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is(jsonb_array_length(shell_bootstrap()->'ownership'), 1, 'Other org ownership positive population');
select is(shell_bootstrap()->'ownership'->0->>'id', '29100000-0000-0000-0000-0000000000b2', 'Other org ownership excludes first org');
select is(jsonb_array_length(shell_bootstrap()->'project_bindings'), 1, 'Other org binding positive population');
select is(shell_bootstrap()->'project_bindings'->0->>'id', '29100000-0000-0000-0000-0000000000b3', 'Other org bindings exclude first org');

-- Light accounts keep their ordinary shell facts and the separate-read boundaries.
set local request.jwt.claims = '{"sub":"28100000-0000-0000-0000-0000000000a4","role":"authenticated"}';
select is(actor_is_light(), true, 'Light caller fixture is a light account');
select is(shell_bootstrap()->'profile', (select to_jsonb(p) from profiles p where id = auth.uid()), 'Light profile equals its prior own-profile read');
select is((select count(*)::int from external_domain_ownership), 0, 'Light direct ownership read stays empty with positive own-org rows');
select is((select count(*)::int from external_project_bindings), 0, 'Light direct binding read stays empty with positive own-org rows');
select is(shell_bootstrap()->'ownership', '[]'::jsonb, 'Light bootstrap ownership stays empty');
select is(shell_bootstrap()->'project_bindings', '[]'::jsonb, 'Light bootstrap bindings stay empty');
select is(shell_bootstrap()->'safety_records_enabled', to_jsonb(safety_records_enabled()), 'Light safety equals its separate read');
select is(shell_bootstrap()->'may_order_purchases', to_jsonb(actor_may_order_purchases()), 'Light ordering equals its separate read');
select is(shell_bootstrap()->'org', (select to_jsonb(o) from (select default_currency, default_locale, default_number_locale, default_timezone, lifecycle_state, leave_requests_enabled, leave_approver_role, module_people_crews, module_site_day, clearance_checklist_enabled from organizations limit 1) o), 'Light organization facts equal the separate read');

reset role;
select * from finish();
rollback;
