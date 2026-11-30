-- 2843_budget_activation_scope.test.sql — who activates or returns a budget draft, and who reads the ERP ledger snapshots.
-- Rulings: OD-BUDGET-6 + sole-operator amendment (the drafter never activates); owner on #1407 (27 Oct): a Project Manager
-- drafts but does not activate; Finance, Executive, Admin and the Operational Manager job role activate.
-- Migration under test: 2843_budget_activation_scope.sql.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   add 'Project Manager' to budget_activator's level list (mut:activator_levels) ... AC-BAS-001, AC-BAS-002
--   drop the role check from activate_budget_version (mut:act_role_gate) ............. AC-BAS-001
--   drop the sole-operator arm of that check (mut:sole_role) ......................... AC-BAS-005 (sole Project Manager)
--   drop the operational_manager arm (mut:opm_activates) .............................. AC-BAS-003
--   drop "not public.budget_activator()" from return_budget_version (mut:ret_role_gate)  AC-BAS-002
--   drop "or project_id is not null" (mut:actuals_scope) ............................... AC-BAS-007 (project rows)
--   add 'Project Manager' to the aging rule (mut:aging_scope) .......................... AC-BAS-008
--   drop the role list from vendor_ap_aging_totals (mut:aging_totals_gate) ............. AC-BAS-009 (Engineer)
begin;
create extension if not exists pgtap;
select no_plan();

-- The Operational Manager job role arrives in its own migration; seed it here when this branch runs without it.
insert into built_in_roles (key, base_level, tier, function_key, sort_order, name_en, name_id)
  values ('operational_manager','Project Manager','manager','project',25,'Operational Manager','Manajer Operasional')
  on conflict (key) do nothing;

insert into organizations (id, name, default_currency, built_in_roles_enabled) values
  ('28430000-0000-0000-0000-000000000001','Activation scope org','IDR',true),
  ('28430000-0000-0000-0000-000000000002','Sole operator org','IDR',true),
  ('28430000-0000-0000-0000-000000000003','Sole PM org','IDR',true);
insert into auth.users (id, email) values
  ('28430000-0000-0000-0000-0000000000a1','bas-drafter@example.com'),
  ('28430000-0000-0000-0000-0000000000a2','bas-pm@example.com'),
  ('28430000-0000-0000-0000-0000000000a3','bas-proc@example.com'),
  ('28430000-0000-0000-0000-0000000000a4','bas-opm@example.com'),
  ('28430000-0000-0000-0000-0000000000a5','bas-fin@example.com'),
  ('28430000-0000-0000-0000-0000000000a6','bas-eng@example.com'),
  ('28430000-0000-0000-0000-0000000000a7','bas-exec@example.com'),
  ('28430000-0000-0000-0000-0000000000b1','bas-sole@example.com'),
  ('28430000-0000-0000-0000-0000000000b2','bas-sole-pm@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('28430000-0000-0000-0000-0000000000a1','28430000-0000-0000-0000-000000000001','Drafter','bas-drafter@example.com','Project Manager','active','project_manager'),
  ('28430000-0000-0000-0000-0000000000a2','28430000-0000-0000-0000-000000000001','Other PM','bas-pm@example.com','Project Manager','active','project_manager'),
  ('28430000-0000-0000-0000-0000000000a3','28430000-0000-0000-0000-000000000001','Proc Mgr','bas-proc@example.com','Project Manager','active','procurement_manager'),
  ('28430000-0000-0000-0000-0000000000a4','28430000-0000-0000-0000-000000000001','Ops Mgr','bas-opm@example.com','Project Manager','active','operational_manager'),
  ('28430000-0000-0000-0000-0000000000a5','28430000-0000-0000-0000-000000000001','Finance','bas-fin@example.com','Finance','active',null),
  ('28430000-0000-0000-0000-0000000000a6','28430000-0000-0000-0000-000000000001','Engineer','bas-eng@example.com','Engineer','active',null),
  ('28430000-0000-0000-0000-0000000000a7','28430000-0000-0000-0000-000000000001','Exec','bas-exec@example.com','Executive','active',null),
  ('28430000-0000-0000-0000-0000000000b1','28430000-0000-0000-0000-000000000002','Sole','bas-sole@example.com','Admin','active',null),
  ('28430000-0000-0000-0000-0000000000b2','28430000-0000-0000-0000-000000000003','Sole PM','bas-sole-pm@example.com','Project Manager','active','project_manager');
insert into projects (id, org_id, name, status) values
  ('28430000-0000-0000-0000-000000000c01','28430000-0000-0000-0000-000000000001','BAS one','Ongoing Project'),
  ('28430000-0000-0000-0000-000000000c02','28430000-0000-0000-0000-000000000001','BAS two','Ongoing Project'),
  ('28430000-0000-0000-0000-000000000c03','28430000-0000-0000-0000-000000000001','BAS three','Ongoing Project'),
  ('28430000-0000-0000-0000-000000000c04','28430000-0000-0000-0000-000000000001','BAS four','Ongoing Project'),
  ('28430000-0000-0000-0000-000000000c05','28430000-0000-0000-0000-000000000002','Sole project','Ongoing Project'),
  ('28430000-0000-0000-0000-000000000c06','28430000-0000-0000-0000-000000000003','Sole PM project','Ongoing Project');

create function pg_temp.act(p text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '28430000-0000-0000-0000-0000000000' || p, 'role', 'authenticated')::text, true) $$;
grant execute on function pg_temp.act(text) to authenticated;
set local role authenticated;

-- The Project Manager drafts one version per project; Finance drafts one (for the drafter-refused case).
select pg_temp.act('a1');
insert into budget_versions (id, org_id, project_id, version, name, status) values
  ('28430000-0000-0000-0000-000000000d01','28430000-0000-0000-0000-000000000001','28430000-0000-0000-0000-000000000c01',1,'v1','Draft'),
  ('28430000-0000-0000-0000-000000000d02','28430000-0000-0000-0000-000000000001','28430000-0000-0000-0000-000000000c02',1,'v2','Draft'),
  ('28430000-0000-0000-0000-000000000d03','28430000-0000-0000-0000-000000000001','28430000-0000-0000-0000-000000000c03',1,'v3','Draft');
select pg_temp.act('a5');
insert into budget_versions (id, org_id, project_id, version, name, status) values
  ('28430000-0000-0000-0000-000000000d04','28430000-0000-0000-0000-000000000001','28430000-0000-0000-0000-000000000c04',1,'v4','Draft');

-- AC-BAS-001 a Project Manager drafts but does not activate (#1407): a plain Project Manager and the Procurement Manager are refused
select pg_temp.act('a2');
select throws_ok($$ select activate_budget_version('28430000-0000-0000-0000-000000000d01') $$, '42501',
  'a Project Manager drafts a budget version; Finance, an Executive, an Admin or an Operational Manager activates it',
  'AC-BAS-001 a plain Project Manager who did not draft it is refused activation');
select pg_temp.act('a3');
select throws_ok($$ select activate_budget_version('28430000-0000-0000-0000-000000000d01') $$, '42501',
  'a Project Manager drafts a budget version; Finance, an Executive, an Admin or an Operational Manager activates it',
  'AC-BAS-001 the Procurement Manager is refused activation');

-- AC-BAS-002 the same people cannot return a draft either (return is the approver's other answer)
select pg_temp.act('a2');
select throws_ok($$ select return_budget_version('28430000-0000-0000-0000-000000000d01','fix') $$, '42501',
  'a Project Manager drafts a budget version; Finance, an Executive, an Admin or an Operational Manager returns it',
  'AC-BAS-002 a plain Project Manager is refused return');
select pg_temp.act('a3');
select throws_ok($$ select return_budget_version('28430000-0000-0000-0000-000000000d01','fix') $$, '42501',
  'a Project Manager drafts a budget version; Finance, an Executive, an Admin or an Operational Manager returns it',
  'AC-BAS-002 the Procurement Manager is refused return');
reset role;
select is((select status::text || '/' || (returned_at is null)::text from budget_versions where id = '28430000-0000-0000-0000-000000000d01'),
  'Draft/true', 'AC-BAS-002 the refused draft is untouched');
set local role authenticated;

-- AC-BAS-003 the Operational Manager activates and returns someone else's draft
select pg_temp.act('a4');
select lives_ok($$ select activate_budget_version('28430000-0000-0000-0000-000000000d02') $$,
  'AC-BAS-003 the Operational Manager activates a draft someone else drafted');
select lives_ok($$ select return_budget_version('28430000-0000-0000-0000-000000000d03','fix the rates') $$,
  'AC-BAS-003 the Operational Manager returns a draft someone else drafted');

-- AC-BAS-004 Finance activates; the drafter is refused even where their level could activate
select pg_temp.act('a5');
select lives_ok($$ select activate_budget_version('28430000-0000-0000-0000-000000000d01') $$,
  'AC-BAS-004 Finance activates a draft someone else drafted');
select throws_ok($$ select activate_budget_version('28430000-0000-0000-0000-000000000d04') $$, '42501',
  'separation of duties: You edited this version, so someone else must activate it.',
  'AC-BAS-004 Finance, the drafter of this version, is refused activation');
select pg_temp.act('a7');
select lives_ok($$ select activate_budget_version('28430000-0000-0000-0000-000000000d04') $$,
  'AC-BAS-004 an Executive activates Finance''s draft');
reset role;
select is((select string_agg(status::text, ',' order by id) from budget_versions where org_id = '28430000-0000-0000-0000-000000000001'),
  'Active,Active,Draft,Active', 'AC-BAS-004 exactly the allowed activations happened');
set local role authenticated;

-- AC-BAS-005 the sole-operator exception is unchanged: a lone member activates their own draft
select pg_temp.act('b1');
insert into budget_versions (id, org_id, project_id, version, name, status) values
  ('28430000-0000-0000-0000-000000000d05','28430000-0000-0000-0000-000000000002','28430000-0000-0000-0000-000000000c05',1,'sole','Draft');
select lives_ok($$ select activate_budget_version('28430000-0000-0000-0000-000000000d05') $$,
  'AC-BAS-005 the sole operator activates the version they drafted');
reset role;
select is((select activation_basis from budget_versions where id = '28430000-0000-0000-0000-000000000d05'),
  'sole_operator', 'AC-BAS-005 the activation is recorded as sole operator');
set local role authenticated;
select pg_temp.act('b2');
insert into budget_versions (id, org_id, project_id, version, name, status) values
  ('28430000-0000-0000-0000-000000000d06','28430000-0000-0000-0000-000000000003','28430000-0000-0000-0000-000000000c06',1,'sole pm','Draft');
select lives_ok($$ select activate_budget_version('28430000-0000-0000-0000-000000000d06') $$,
  'AC-BAS-005 a sole operator who is a Project Manager activates their own draft (nobody else can)');
reset role;

-- ERP ledger snapshots: one project-tied actual, one overhead actual, one payables aging row
insert into erp_actuals_snapshot (org_id, project_id, cost_center, account, fiscal_year, net, snapshot_id) values
  ('28430000-0000-0000-0000-000000000001','28430000-0000-0000-0000-000000000c01','Site','5100 - Materials','2026',111,'28430000-0000-0000-0000-00000000ee01'),
  ('28430000-0000-0000-0000-000000000001',null,'Head office','6100 - Rent','2026',222,'28430000-0000-0000-0000-00000000ee01');
insert into companies (id, org_id, name, type, erp_supplier_name) values
  ('28430000-0000-0000-0000-000000000f01','28430000-0000-0000-0000-000000000001','BAS Supplier','Vendor','BAS Supplier Ltd');
insert into external_domain_ownership (org_id, external_tier, domain) values ('28430000-0000-0000-0000-000000000001','erpnext','procurement');
insert into erp_ap_aging_snapshot (org_id, party, party_type, currency, total_outstanding, b_61_90, b_90_plus, snapshot_id) values
  ('28430000-0000-0000-0000-000000000001','BAS Supplier Ltd','Supplier','IDR',900,300,0,'28430000-0000-0000-0000-00000000ee02');
set local role authenticated;

-- AC-BAS-006 Admin-level finance (Finance, Executive) read every ledger actual and the payables aging
select pg_temp.act('a5');
select is((select string_agg(net::text, ',' order by net) from erp_actuals_snapshot), '111.00,222.00', 'AC-BAS-006 Finance reads every ledger actual');
select is((select count(*)::int from erp_ap_aging_snapshot), 1, 'AC-BAS-006 Finance reads the payables aging');
select pg_temp.act('a7');
select is((select count(*)::int from erp_actuals_snapshot), 2, 'AC-BAS-006 an Executive reads every ledger actual');
select is((select count(*)::int from erp_ap_aging_snapshot), 1, 'AC-BAS-006 an Executive reads the payables aging');

-- AC-BAS-007 everyone else reads only ledger actuals tied to a project (overhead spending is company-wide finance)
select pg_temp.act('a4');
select is((select string_agg(net::text, ',') from erp_actuals_snapshot), '111.00', 'AC-BAS-007 the Operational Manager reads the project actual only');
select pg_temp.act('a2');
select is((select string_agg(net::text, ',') from erp_actuals_snapshot), '111.00', 'AC-BAS-007 a Project Manager reads the project actual only');
select pg_temp.act('a6');
select is((select string_agg(net::text, ',') from erp_actuals_snapshot), '111.00', 'AC-BAS-007 an Engineer reads the project actual only');

-- AC-BAS-008 payables aging rows are Admin, Executive and Finance only
select pg_temp.act('a4');
select is((select count(*)::int from erp_ap_aging_snapshot), 0, 'AC-BAS-008 the Operational Manager reads no payables aging row');
select pg_temp.act('a2');
select is((select count(*)::int from erp_ap_aging_snapshot), 0, 'AC-BAS-008 a Project Manager reads no payables aging row');

-- AC-BAS-009 the supplier page's supply-risk suggestion still shows the supplier's ERP totals to the roles that saw it
select pg_temp.act('a2');
select is((select vendor_supply_risk_suggestion('28430000-0000-0000-0000-000000000f01') -> 'currencies' -> 0 ->> 'unpaid_amount'), '900.00',
  'AC-BAS-009 a Project Manager still sees the supplier''s ERP unpaid total');
select is((select vendor_supply_risk_suggestion('28430000-0000-0000-0000-000000000f01') ->> 'suggested_status'), 'at_risk',
  'AC-BAS-009 and the over-60 suggestion');
select pg_temp.act('a6');
select is((select count(*)::int from vendor_ap_aging_totals('28430000-0000-0000-0000-000000000f01')), 0,
  'AC-BAS-009 an Engineer reads no supplier payables totals (as before: the aging rule never admitted the Engineer)');
select pg_temp.act('b1');
select is((select count(*)::int from vendor_ap_aging_totals('28430000-0000-0000-0000-000000000f01')), 0,
  'AC-BAS-009 another organisation reads no supplier payables totals');

reset role;
select * from finish();
rollback;
