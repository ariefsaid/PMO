-- 2841_operational_manager_role.test.sql — the Operational Manager built-in role: every project's money and procurement,
-- budget activation under separation of duties, no overheads, no company-wide finance.
-- Migration under test: 2841_operational_manager_role.sql. Spec: docs/specs/operational-manager-role.spec.md.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   delete the operational_manager catalogue row (mut:opm_role) ............ AC-OPM-001
--   drop the overhead policies (mut:opm_overhead) ........................... AC-OPM-003 (overheads, their items and payments)
--   add 'operational_manager' to actor_money_scoped's scoped keys ............ AC-OPM-002 (an unmanaged project's money)
begin;
create extension if not exists pgtap;
select no_plan();
insert into organizations (id, name, default_currency, built_in_roles_enabled) values
 ('28410000-0000-0000-0000-000000000001', 'Operations org', 'IDR', true),
 ('28410000-0000-0000-0000-000000000002', 'Other org', 'IDR', true);
insert into auth.users (id, email) values
 ('28410000-0000-0000-0000-0000000000a1', 'opm-om@example.com'),
 ('28410000-0000-0000-0000-0000000000a2', 'opm-pm@example.com'),
 ('28410000-0000-0000-0000-0000000000a3', 'opm-procurement@example.com'),
 ('28410000-0000-0000-0000-0000000000a4', 'opm-other-pm@example.com'),
 ('28410000-0000-0000-0000-0000000000b1', 'opm-other-om@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
 ('28410000-0000-0000-0000-0000000000a1', '28410000-0000-0000-0000-000000000001', 'Ops', 'opm-om@example.com', 'Project Manager', 'active', 'operational_manager'),
 ('28410000-0000-0000-0000-0000000000a2', '28410000-0000-0000-0000-000000000001', 'PM', 'opm-pm@example.com', 'Project Manager', 'active', 'project_manager'),
 ('28410000-0000-0000-0000-0000000000a3', '28410000-0000-0000-0000-000000000001', 'Buy', 'opm-procurement@example.com', 'Project Manager', 'active', 'procurement_manager'),
 ('28410000-0000-0000-0000-0000000000a4', '28410000-0000-0000-0000-000000000001', 'PM2', 'opm-other-pm@example.com', 'Project Manager', 'active', 'project_manager'),
 ('28410000-0000-0000-0000-0000000000b1', '28410000-0000-0000-0000-000000000002', 'Other ops', 'opm-other-om@example.com', 'Project Manager', 'active', 'operational_manager');
insert into projects (id, org_id, name, status, project_manager_id) values
 ('28410000-0000-0000-0000-0000000000c1', '28410000-0000-0000-0000-000000000001', 'Site A', 'Ongoing Project', '28410000-0000-0000-0000-0000000000a2'),
 ('28410000-0000-0000-0000-0000000000c2', '28410000-0000-0000-0000-000000000001', 'Site B', 'Ongoing Project', '28410000-0000-0000-0000-0000000000a2');
-- one project procurement, one overhead raised by the PM, one overhead raised by the Operational Manager
insert into procurements (id, org_id, project_id, title, requested_by_id, currency) values
 ('28410000-0000-0000-0000-0000000000d1', '28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000c1', 'Project pipe', '28410000-0000-0000-0000-0000000000a2', 'IDR'),
 ('28410000-0000-0000-0000-0000000000d2', '28410000-0000-0000-0000-000000000001', null, 'Office lease', '28410000-0000-0000-0000-0000000000a2', 'IDR'),
 ('28410000-0000-0000-0000-0000000000d3', '28410000-0000-0000-0000-000000000001', null, 'Own overhead', '28410000-0000-0000-0000-0000000000a1', 'IDR');
insert into procurement_items (org_id, procurement_id, name, quantity, rate) values
 ('28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000d1', 'Pipe', 10, 5),
 ('28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000d2', 'Lease', 1, 900);
insert into payments (org_id, procurement_id, status, date, amount, currency) values
 ('28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000d1', 'Paid', '2026-11-01', 50, 'IDR'),
 ('28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000d2', 'Paid', '2026-11-01', 900, 'IDR');
insert into expense_claims (id, org_id, kind, claimant_id, project_id, title, amount, status) values
 ('28410000-0000-0000-0000-0000000000e1', '28410000-0000-0000-0000-000000000001', 'claim', '28410000-0000-0000-0000-0000000000a2', '28410000-0000-0000-0000-0000000000c1', 'Site trip', 10, 'Draft'),
 ('28410000-0000-0000-0000-0000000000e2', '28410000-0000-0000-0000-000000000001', 'claim', '28410000-0000-0000-0000-0000000000a2', null, 'Office supplies', 20, 'Draft');

create function pg_temp.act(p text) returns void language sql as $$ select set_config('request.jwt.claims', json_build_object('sub', '28410000-0000-0000-0000-0000000000' || p, 'role', 'authenticated')::text, true) $$;

-- AC-OPM-001 the catalogue row and the capability rows
select is((select base_level::text || '/' || tier || '/' || function_key || '/' || sort_order || '/' || name_en || '/' || name_id from built_in_roles where key = 'operational_manager'),
  'Project Manager/manager/project/25/Operational Manager/Manajer Operasional', 'AC-OPM-001 the role is a Project Manager-level manager of the project function, between Executive and Project Manager');
select is((select string_agg(capability, ',' order by capability) from built_in_role_capabilities where role_key = 'operational_manager'),
  'billing_steps_view,sees_prices', 'AC-OPM-001 the Operational Manager holds the price and billing-step read rights, nothing else');
select ok(not public.is_light_role_key('operational_manager'), 'AC-OPM-001 the Operational Manager takes a full seat');

-- Budget drafts, made by the Project Manager on the two projects they manage
set local role authenticated;
select pg_temp.act('a2');
insert into budget_versions (id, org_id, project_id, version, name, status) values
 ('28410000-0000-0000-0000-0000000000f1', '28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000c1', 1, 'Drafted by the PM', 'Draft'),
 ('28410000-0000-0000-0000-0000000000f2', '28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000c2', 1, 'Edited by the ops manager', 'Draft');
insert into budget_line_items (id, org_id, budget_version_id, category, description, budgeted_amount, actual_amount) values
 ('28410000-0000-0000-0000-0000000000f3', '28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000f1', 'Labor', 'line', 100, 0),
 ('28410000-0000-0000-0000-0000000000f4', '28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000f2', 'Labor', 'line', 100, 0);

-- AC-OPM-002 every project's money: the Operational Manager reads an unmanaged project's money position; a PM who does not manage it is refused
select pg_temp.act('a1');
select ok(not actor_money_scoped(), 'AC-OPM-002 the Operational Manager is not limited to the projects they manage');
select ok(project_money_in_scope('28410000-0000-0000-0000-0000000000c1'), 'AC-OPM-002 an unmanaged project is in the Operational Manager''s money scope');
select lives_ok($$select get_project_finances('28410000-0000-0000-0000-0000000000c1')$$, 'AC-OPM-002 the Operational Manager reads an unmanaged project''s money position (gross margin)');
select is((select count(*)::int from projects), 2, 'AC-OPM-002 the Operational Manager sees every project of the organisation');
select pg_temp.act('a4');
select throws_ok($$select get_project_finances('28410000-0000-0000-0000-0000000000c1')$$, 'P0002', null, 'AC-OPM-002 a Project Manager who does not manage the project is refused its money');

-- AC-OPM-003 project procurement yes, other people's overheads no (rows and what is recorded against them)
select pg_temp.act('a1');
select is((select string_agg(title, ',' order by title) from procurements), 'Own overhead,Project pipe', 'AC-OPM-003 the Operational Manager reads project procurement and their own overhead request only');
select is((select string_agg(name, ',' order by name) from procurement_items), 'Pipe', 'AC-OPM-003 the Operational Manager reads no line of another person''s overhead');
select is((select sum(amount)::int from payments), 50, 'AC-OPM-003 the Operational Manager reads no payment of another person''s overhead');
select is((select string_agg(title, ',' order by title) from expense_claims), 'Site trip', 'AC-OPM-003 the Operational Manager reads project expense claims, not overhead ones');
select is((select count(*)::int from procurements where id = '28410000-0000-0000-0000-0000000000d2'), 0, 'AC-OPM-003 the overhead is not readable by its id either');
select pg_temp.act('a3');
select is((select count(*)::int from procurements), 3, 'AC-OPM-003 another manager role still reads overheads');
select is((select count(*)::int from payments), 2, 'AC-OPM-003 another manager role still reads overhead payments');
select is((select count(*)::int from expense_claims), 2, 'AC-OPM-003 another manager role still reads overhead expense claims');

-- AC-OPM-004 budget activation: a draft someone else made is activated; a draft they edited is refused
select pg_temp.act('a1');
update budget_line_items set budgeted_amount = 150 where id = '28410000-0000-0000-0000-0000000000f4';
select throws_ok($$select activate_budget_version('28410000-0000-0000-0000-0000000000f2')$$, '42501',
  'separation of duties: You edited this version, so someone else must activate it.', 'AC-OPM-004 the Operational Manager cannot activate a version they edited');
select lives_ok($$select activate_budget_version('28410000-0000-0000-0000-0000000000f1')$$, 'AC-OPM-004 the Operational Manager activates a version the Project Manager drafted');
reset role;
select is((select status::text from budget_versions where id = '28410000-0000-0000-0000-0000000000f1'), 'Active', 'AC-OPM-004 the version is Active');
select is((select status::text from budget_versions where id = '28410000-0000-0000-0000-0000000000f2'), 'Draft', 'AC-OPM-004 the edited version is still a Draft');
set local role authenticated;

-- AC-OPM-005 no finance module, no company-wide finance
select pg_temp.act('a1');
select throws_ok($$select get_finance_hub_figures()$$, '42501', null, 'AC-OPM-005 the Operational Manager is refused the finance hub figures');
select throws_ok($$select get_financial_statement('month', '2026-11-01', 'profit_and_loss', null, 'account_breakdown', false)$$, '42501', null,
  'AC-OPM-005 the Operational Manager is refused the company financial statement');

-- AC-OPM-006 another organisation's Operational Manager reaches none of it
select pg_temp.act('b1');
select is((select count(*)::int from projects), 0, 'AC-OPM-006 another organisation''s Operational Manager sees none of these projects');
select is((select count(*)::int from procurements), 0, 'AC-OPM-006 another organisation''s Operational Manager reads none of these procurements');
select is((select count(*)::int from expense_claims), 0, 'AC-OPM-006 another organisation''s Operational Manager reads none of these expense claims');
select throws_ok($$select get_project_finances('28410000-0000-0000-0000-0000000000c1')$$, 'P0002', null, 'AC-OPM-006 another organisation''s Operational Manager is refused the money position');
select throws_ok($$select activate_budget_version('28410000-0000-0000-0000-0000000000f2')$$, '42501', null, 'AC-OPM-006 another organisation''s Operational Manager cannot activate the budget');
select * from finish();
rollback;
