-- 2952_operational_manager_role.test.sql — the Operational Manager built-in role: every project's money and procurement,
-- budget activation under separation of duties, no overheads, no company-wide finance.
-- Migration under test: 2952_operational_manager_role.sql. Spec: docs/specs/operational-manager-role.spec.md.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   delete the operational_manager catalogue row (mut:opm_role) ............ AC-OPM-001
--   drop the overhead policies (mut:opm_overhead) ........................... AC-OPM-003 (overheads, their items and payments)
--   add 'operational_manager' to actor_money_scoped's scoped keys ............ AC-OPM-002 (an unmanaged project's money)
--   make actor_sees_spend return true, or drop a view's added condition ...... AC-OPM-008 (price-masking views)
--   restore the 2769 project_money_in_scope (mut:opm_scope_null) ............ AC-OPM-009 (bill match of an overhead)
--   drop opm_writes_managed_* (mut:opm_writes) or the guard arm (mut:people_who) AC-OPM-010 (read-only on unmanaged projects)
--   remove the management pack refusal (mut:opm_pack) ........................ AC-OPM-005
--   drop opm_no_overhead from any one child table, or sweep has_table_privilege AC-OPM-011 (catalogue sweep, per-column grants)
--   drop a write rule or a guard trigger, or the deputy / own-overhead arm ... AC-OPM-010
--   drop the slip rule (mut:opm_slip) or a receiving condition (mut:opm_recv_*) AC-OPM-012
--   make opm_spend_write_guard return at once (mut:opm_write_guard) ......... AC-OPM-012 (definer step functions)
--   stop opm_row_reaches_hidden following a key beyond the first level ....... AC-OPM-012 (bill/receipt match, receiving, mapping)
--   drop the guard trigger from any table below a procurement ............... AC-OPM-012 (catalogue sweep)
--   drop the cached answer (mut:opm_fast_path) ................................ AC-OPM-012 (no profile read per row)
--   make the depth cap return false (mut:opm_depth_closed) ................... AC-OPM-012 (depth cap refuses)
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
 ('28410000-0000-0000-0000-0000000000c2', '28410000-0000-0000-0000-000000000001', 'Site B', 'Ongoing Project', '28410000-0000-0000-0000-0000000000a2'),
 ('28410000-0000-0000-0000-0000000000c3', '28410000-0000-0000-0000-000000000001', 'Site C', 'Ongoing Project', '28410000-0000-0000-0000-0000000000a1');
insert into companies (id, org_id, name, type) values ('28410000-0000-0000-0000-0000000000c9', '28410000-0000-0000-0000-000000000001', 'Lessor', 'Vendor');
-- one project procurement, one overhead raised by the PM, one overhead raised by the Operational Manager
insert into procurements (id, org_id, project_id, title, requested_by_id, currency) values
 ('28410000-0000-0000-0000-0000000000d1', '28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000c1', 'Project pipe', '28410000-0000-0000-0000-0000000000a2', 'IDR'),
 ('28410000-0000-0000-0000-0000000000d2', '28410000-0000-0000-0000-000000000001', null, 'Office lease', '28410000-0000-0000-0000-0000000000a2', 'IDR'),
 ('28410000-0000-0000-0000-0000000000d3', '28410000-0000-0000-0000-000000000001', null, 'Own overhead', '28410000-0000-0000-0000-0000000000a1', 'IDR');
insert into procurement_items (id, org_id, procurement_id, name, quantity, rate) values
 ('28410000-0000-0000-0000-0000000000ed', '28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000d1', 'Pipe', 10, 5),
 ('28410000-0000-0000-0000-0000000000ec', '28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000d2', 'Lease', 1, 900);
insert into payments (org_id, procurement_id, status, date, amount, currency) values
 ('28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000d1', 'Paid', '2026-11-01', 50, 'IDR'),
 ('28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000d2', 'Paid', '2026-11-01', 900, 'IDR');
insert into purchase_orders (org_id, procurement_id, amount) values
 ('28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000d1', 50),
 ('28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000d2', 900);
insert into purchase_requests (org_id, procurement_id, amount) values
 ('28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000d1', 50),
 ('28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000d2', 900);
insert into procurement_invoices (id, org_id, procurement_id, status, tax_treatment, tax_amount, amount) values
 ('28410000-0000-0000-0000-0000000000d7', '28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000d1', 'Scheduled', 'exclusive', 0, 50),
 ('28410000-0000-0000-0000-0000000000d8', '28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000d2', 'Scheduled', 'exclusive', 0, 900);
insert into equipment_plans (id, org_id, project_id, plan_month, created_by) values ('28410000-0000-0000-0000-0000000000d9', '28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000c1', '2026-11-01', '28410000-0000-0000-0000-0000000000a2');
insert into equipment_plan_lines (org_id, plan_id, procurement_id, description, quantity, rate, vendor_id, date_from, date_to) values
 ('28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000d9', '28410000-0000-0000-0000-0000000000d1', 'Crane', 1, 50, '28410000-0000-0000-0000-0000000000c9', '2026-11-01', '2026-11-30'),
 ('28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000d9', '28410000-0000-0000-0000-0000000000d2', 'Office crane', 1, 900, '28410000-0000-0000-0000-0000000000c9', '2026-11-01', '2026-11-30');
insert into expense_claims (id, org_id, kind, claimant_id, project_id, title, amount, status) values
 ('28410000-0000-0000-0000-0000000000e1', '28410000-0000-0000-0000-000000000001', 'claim', '28410000-0000-0000-0000-0000000000a2', '28410000-0000-0000-0000-0000000000c1', 'Site trip', 10, 'Draft'),
 ('28410000-0000-0000-0000-0000000000e2', '28410000-0000-0000-0000-000000000001', 'claim', '28410000-0000-0000-0000-0000000000a2', null, 'Office supplies', 20, 'Draft');

create function pg_temp.affected(q text) returns int language plpgsql as $f$ declare n int; begin execute q; get diagnostics n = row_count; return n; end $f$;
create function pg_temp.act(p text) returns void language sql as $$ select set_config('request.jwt.claims', json_build_object('sub', '28410000-0000-0000-0000-0000000000' || p, 'role', 'authenticated')::text, true) $$;

-- AC-OPM-001 the catalogue row and the capability rows
select is((select base_level::text || '/' || tier || '/' || function_key || '/' || sort_order || '/' || name_en || '/' || name_id from built_in_roles where key = 'operational_manager'),
  'Project Manager/manager/project/25/Operational Manager/Manajer Operasional', 'AC-OPM-001 the role is a Project Manager-level manager of the project function, between Executive and Project Manager');
select is((select string_agg(capability, ',' order by capability) from built_in_role_capabilities where role_key = 'operational_manager'),
  'billing_steps_view,sees_prices', 'AC-OPM-001 the Operational Manager holds the price and billing-step read rights, nothing else');
select ok(not public.is_light_role_key('operational_manager'), 'AC-OPM-001 the Operational Manager takes a full seat');

-- Budget drafts made by the Project Manager: one on their project, one on the project the Operational Manager manages
insert into budget_versions (id, org_id, project_id, version, name, status, created_by) values
 ('28410000-0000-0000-0000-0000000000f1', '28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000c1', 1, 'Drafted by the PM', 'Draft', '28410000-0000-0000-0000-0000000000a2'),
 ('28410000-0000-0000-0000-0000000000f2', '28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000c3', 1, 'Edited by the ops manager', 'Draft', '28410000-0000-0000-0000-0000000000a2'),
 ('28410000-0000-0000-0000-0000000000f5', '28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000c2', 1, 'Another PM draft', 'Draft', '28410000-0000-0000-0000-0000000000a2');
insert into budget_line_items (id, org_id, budget_version_id, category, description, budgeted_amount, actual_amount) values
 ('28410000-0000-0000-0000-0000000000f3', '28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000f1', 'Labor', 'line', 100, 0),
 ('28410000-0000-0000-0000-0000000000f4', '28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000f2', 'Labor', 'line', 100, 0),
 ('28410000-0000-0000-0000-0000000000f6', '28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000f5', 'Labor', 'line', 100, 0);
set local role authenticated;

-- AC-OPM-002 every project's money: the Operational Manager reads an unmanaged project's money position; a PM who does not manage it is refused
select pg_temp.act('a1');
select ok(not actor_money_scoped(), 'AC-OPM-002 the Operational Manager is not limited to the projects they manage');
select ok(project_money_in_scope('28410000-0000-0000-0000-0000000000c1'), 'AC-OPM-002 an unmanaged project is in the Operational Manager''s money scope');
select lives_ok($$select get_project_finances('28410000-0000-0000-0000-0000000000c1')$$, 'AC-OPM-002 the Operational Manager reads an unmanaged project''s money position (gross margin)');
select is((select count(*)::int from projects), 3, 'AC-OPM-002 the Operational Manager sees every project of the organisation');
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

select throws_ok($$select get_management_pack()$$, '42501', null, 'AC-OPM-005 the Operational Manager is refused the company management pack');
select pg_temp.act('a3');
select lives_ok($$select get_management_pack()$$, 'AC-OPM-005 another Project Manager-level role still reads the management pack');

-- AC-OPM-008 the price-masking views follow the same rule as the tables
select pg_temp.act('a1');
select is((select string_agg(title, ',' order by title) from procurements_masked), 'Own overhead,Project pipe', 'AC-OPM-008 procurements_masked shows no other person''s overhead');
select is((select string_agg(name, ',' order by name) from procurement_items_masked), 'Pipe', 'AC-OPM-008 procurement_items_masked shows no line of another person''s overhead');
select is((select sum(amount)::int from purchase_orders_masked), 50, 'AC-OPM-008 purchase_orders_masked shows no order of another person''s overhead');
select is((select sum(amount)::int from purchase_requests_masked), 50, 'AC-OPM-008 purchase_requests_masked shows no request of another person''s overhead');
select is((select sum(rate)::int from equipment_plan_lines_masked), 50, 'AC-OPM-008 equipment_plan_lines_masked shows no line bought on another person''s overhead');
select is((select sum(amount)::int from purchase_orders), 50, 'AC-OPM-011 the order table follows the rule too');
select is((select sum(amount)::int from procurement_invoices), 50, 'AC-OPM-011 the supplier invoice table follows the rule too');
select pg_temp.act('a3');
select is((select count(*)::int from procurements_masked), 3, 'AC-OPM-008 another manager role still reads every procurement through the view');
select is((select sum(amount)::int from purchase_orders_masked), 950, 'AC-OPM-008 another manager role still reads overhead orders through the view');

-- AC-OPM-009 definer reads gated by the project money scope refuse an overhead to the Operational Manager
select pg_temp.act('a1');
select ok(not project_money_in_scope(null), 'AC-OPM-009 a record tied to no project is outside the Operational Manager''s money scope');
select throws_ok($$select get_bill_match('28410000-0000-0000-0000-0000000000d8')$$, 'P0002', null, 'AC-OPM-009 the bill match of another person''s overhead is refused');
select pg_temp.act('a3');
select ok(project_money_in_scope(null), 'AC-OPM-009 another manager role keeps records tied to no project in scope');
select lives_ok($$select get_bill_match('28410000-0000-0000-0000-0000000000d8')$$, 'AC-OPM-009 another manager role still reads the overhead bill match');

-- AC-OPM-010 read-only on projects the Operational Manager does not manage; its own project is writable, the manager never reassigned
select pg_temp.act('a1');
select is(pg_temp.affected($q$update projects set name = name where id = '28410000-0000-0000-0000-0000000000c1'$q$), 0,
  'AC-OPM-010 the Operational Manager does not edit a project they do not manage');
select is(pg_temp.affected($q$update projects set project_manager_id = '28410000-0000-0000-0000-0000000000a1' where id = '28410000-0000-0000-0000-0000000000c1'$q$), 0,
  'AC-OPM-010 the Operational Manager does not make themselves manager of another project');
select is(pg_temp.affected($q$update procurements set title = title where id = '28410000-0000-0000-0000-0000000000d1'$q$), 0,
  'AC-OPM-010 the Operational Manager does not edit a procurement of a project they do not manage');
select is(pg_temp.affected($q$delete from procurement_items where procurement_id = '28410000-0000-0000-0000-0000000000d1'$q$), 0,
  'AC-OPM-010 the Operational Manager does not delete a line of a project procurement they do not manage');
select is(pg_temp.affected($q$update budget_line_items set budgeted_amount = 1 where id = '28410000-0000-0000-0000-0000000000f6'$q$), 0,
  'AC-OPM-010 the Operational Manager does not change a budget line of a project they do not manage');
select throws_ok($$insert into procurements (project_id, title, requested_by_id, currency) values ('28410000-0000-0000-0000-0000000000c1', 'No', '28410000-0000-0000-0000-0000000000a1', 'IDR')$$,
  '42501', null, 'AC-OPM-010 the Operational Manager does not raise a procurement on a project they do not manage');
select is(pg_temp.affected($q$update projects set name = 'Site C renamed' where id = '28410000-0000-0000-0000-0000000000c3'$q$), 1,
  'AC-OPM-010 the Operational Manager edits the project they manage');
select throws_ok($$update projects set project_manager_id = '28410000-0000-0000-0000-0000000000a2' where id = '28410000-0000-0000-0000-0000000000c3'$$, '42501',
  'a Project Manager cannot change who manages a project', 'AC-OPM-010 the Operational Manager does not reassign who manages a project');
select pg_temp.act('a1');
-- AC-OPM-010 every write the access level allows on an unmanaged project is refused, the named deputy and their own overhead are not
select is(pg_temp.affected($q$delete from projects where id = '28410000-0000-0000-0000-0000000000c2'$q$), 0,
  'AC-OPM-010 the Operational Manager does not delete a project they do not manage (Admin-only delete)');
select throws_ok($$insert into budget_versions (org_id, project_id, version, name, status, created_by) values ('28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000c2', 2, 'No', 'Draft', '28410000-0000-0000-0000-0000000000a1')$$,
  '42501', null, 'AC-OPM-010 the Operational Manager does not draft a budget on a project they do not manage (no direct insert)');
select is(pg_temp.affected($q$delete from budget_versions where id = '28410000-0000-0000-0000-0000000000f5'$q$), 0,
  'AC-OPM-010 the Operational Manager does not delete a budget draft of a project they do not manage');
select throws_ok($$insert into budget_line_items (org_id, budget_version_id, category, description, budgeted_amount, actual_amount) values ('28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000f5', 'Labor', 'No', 1, 0)$$,
  '42501', null, 'AC-OPM-010 the Operational Manager does not add a budget line on a project they do not manage');
select throws_ok($$insert into payments (org_id, procurement_id, status, date, amount, currency) values ('28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000d1', 'Paid', '2026-11-02', 1, 'IDR')$$,
  '42501', null, 'AC-OPM-010 the Operational Manager does not record a payment on a project procurement they do not manage');
select is(pg_temp.affected($q$update procurements set title = 'Own overhead renamed' where id = '28410000-0000-0000-0000-0000000000d3'$q$), 1,
  'AC-OPM-010 the Operational Manager edits their own overhead request');
reset role;
select set_config('request.jwt.claims', '', true);
update projects set deputy_manager_id = '28410000-0000-0000-0000-0000000000a1' where id = '28410000-0000-0000-0000-0000000000c2';
set local role authenticated;
select pg_temp.act('a1');
select is(pg_temp.affected($q$update projects set name = 'Site B renamed' where id = '28410000-0000-0000-0000-0000000000c2'$q$), 1,
  'AC-OPM-010 the Operational Manager edits a project where they are the named deputy');
-- every table keyed to a procurement that a signed-in person may write carries the write rule for each write it may make
reset role;
select is_empty($$
  select distinct c.relname::text || ':' || w.cmd from pg_constraint k
    join pg_class c on c.oid = k.conrelid and c.relnamespace = 'public'::regnamespace
    cross join lateral (values ('INSERT', 'a'), ('UPDATE', 'w'), ('DELETE', 'd')) w(cmd, polcmd)
   where k.contype = 'f' and k.confrelid = 'public.procurements'::regclass and c.relkind in ('r', 'p') and c.relrowsecurity
     and (case when w.cmd = 'DELETE' then has_table_privilege('authenticated', c.oid, w.cmd) else has_any_column_privilege('authenticated', c.oid, w.cmd) end)
     and not exists (select 1 from pg_policy po where po.polrelid = c.oid and po.polname like 'opm_writes_managed_%' and po.polcmd = w.polcmd)$$,
  'AC-OPM-010 no writable table keyed to a procurement is left without the write rule');
select is_empty($$
  with recursive below(oid) as (
    select 'public.procurements'::regclass::oid
    union
    select k.conrelid from pg_constraint k join below b on k.confrelid = b.oid where k.contype = 'f' and k.conrelid <> b.oid)
  select c.relname::text from below b join pg_class c on c.oid = b.oid
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
     and not exists (select 1 from pg_trigger t where t.tgrelid = c.oid and t.tgfoid = 'public.opm_spend_write_guard()'::regprocedure)$$,
  'AC-OPM-012 every table that reaches a procurement through any chain of keys carries the overhead write guard');
select cmp_ok((select count(*)::int from pg_trigger where tgfoid = 'public.opm_spend_write_guard()'::regprocedure), '>=', 60,
  'AC-OPM-012 the guard reaches the grandchildren of a procurement too');

-- AC-OPM-012 the definer step functions refuse another person's overhead; withholding slips and goods receiving follow the read rule
select set_config('request.jwt.claims', '', true);
insert into procurement_invoices (id, org_id, procurement_id, status, tax_treatment, tax_amount, amount) values
 ('28410000-0000-0000-0000-0000000000e6', '28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000d1', 'Scheduled', 'exclusive', 0, 50);
insert into vendor_withholding_slips (id, org_id, vendor_id, slip_number, slip_date, tax_period, pph_type, currency, tax_base, withheld_amount, invoice_count, created_by, create_payload) values
 ('28410000-0000-0000-0000-0000000000e5', '28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000c9', 'SLIP-P', '2026-11-05', '2026-11-01', 'pph23', 'IDR', 50, 1, 1, '28410000-0000-0000-0000-0000000000a2', '{}'),
 ('28410000-0000-0000-0000-0000000000e4', '28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000c9', 'SLIP-M', '2026-11-05', '2026-11-01', 'pph23', 'IDR', 950, 19, 2, '28410000-0000-0000-0000-0000000000a2', '{}');
insert into vendor_withholding_slip_bills (org_id, slip_id, invoice_id, procurement_id, withheld_at_record, type_source, currency) values
 ('28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000e5', '28410000-0000-0000-0000-0000000000d7', '28410000-0000-0000-0000-0000000000d1', 1, 'declared', 'IDR'),
 ('28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000e4', '28410000-0000-0000-0000-0000000000e6', '28410000-0000-0000-0000-0000000000d1', 1, 'declared', 'IDR'),
 ('28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000e4', '28410000-0000-0000-0000-0000000000d8', '28410000-0000-0000-0000-0000000000d2', 18, 'declared', 'IDR');
insert into order_receiving_settings (org_id, enabled) values ('28410000-0000-0000-0000-000000000001', true)
  on conflict (org_id) do update set enabled = true;
update procurements set status = 'Ordered', vendor_id = '28410000-0000-0000-0000-0000000000c9' where id in ('28410000-0000-0000-0000-0000000000d1', '28410000-0000-0000-0000-0000000000d2');
insert into purchase_orders (id, org_id, procurement_id, amount, status, po_number) values
 ('28410000-0000-0000-0000-0000000000e7', '28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000d1', 50, 'Issued', 'PO-SITE'),
 ('28410000-0000-0000-0000-0000000000e8', '28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000d2', 900, 'Issued', 'PO-OFFICE');
insert into stock_warehouses (id, org_id, code, name, kind) values ('28410000-0000-0000-0000-0000000000eb', '28410000-0000-0000-0000-000000000001', 'WH-OPM', 'Main store', 'central');
insert into order_receiving_requests (id, org_id, po_id, receiver_id, warehouse_id, receipt_date, counted_lines) values
 ('28410000-0000-0000-0000-0000000000e9', '28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000e8', '28410000-0000-0000-0000-0000000000a2', '28410000-0000-0000-0000-0000000000eb', '2026-11-06', '[]'),
 ('28410000-0000-0000-0000-0000000000ea', '28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000e7', '28410000-0000-0000-0000-0000000000a2', '28410000-0000-0000-0000-0000000000eb', '2026-11-06', '[]');
insert into procurement_receipts (id, org_id, procurement_id, status) values
 ('28410000-0000-0000-0000-0000000000ee', '28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000d2', 'Partial');
insert into stock_units (id, org_id, code, name, whole_only) values ('28410000-0000-0000-0000-0000000000ef', '28410000-0000-0000-0000-000000000001', 'ea', 'Each', true);
insert into stock_items (id, org_id, code, name, unit_id) values ('28410000-0000-0000-0000-0000000000f0', '28410000-0000-0000-0000-000000000001', 'LSE', 'Lease item', '28410000-0000-0000-0000-0000000000ef');
-- a purchase on the project the Operational Manager manages, with a bill, for the positive grandchild write
insert into procurements (id, org_id, project_id, title, requested_by_id, currency) values
 ('28410000-0000-0000-0000-0000000000f7', '28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000c3', 'Site C cement', '28410000-0000-0000-0000-0000000000a2', 'IDR');
insert into procurement_items (id, org_id, procurement_id, name, quantity, rate) values
 ('28410000-0000-0000-0000-0000000000f8', '28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000f7', 'Cement', 2, 5);
insert into procurement_invoices (id, org_id, procurement_id, status, tax_treatment, tax_amount, amount) values
 ('28410000-0000-0000-0000-0000000000f9', '28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000f7', 'Scheduled', 'exclusive', 0, 10);
set local role authenticated;
select pg_temp.act('a1');
select is((select string_agg(slip_number, ',') from vendor_withholding_slips), 'SLIP-P', 'AC-OPM-012 the Operational Manager reads no withholding slip covering another person''s overhead bill, alone or with a project bill');
select is((select string_agg(x->>'number', ',' order by x->>'number') from jsonb_array_elements(list_receiving_orders()) x), 'PO-SITE',
  'AC-OPM-012 the receiving list shows no order of another person''s overhead');
select throws_ok($$select read_order_receiving('28410000-0000-0000-0000-0000000000e8')$$, 'P0002', null, 'AC-OPM-012 the receiving lines of another person''s overhead order are refused');
select lives_ok($$select read_order_receiving('28410000-0000-0000-0000-0000000000e7')$$, 'AC-OPM-012 the receiving lines of a project order still read');
select is((select string_agg(record_id::text, ',') from my_waiting_decisions() where kind = 'order_receiving'), '28410000-0000-0000-0000-0000000000e7',
  'AC-OPM-012 the waiting decisions list no receiving count of another person''s overhead order');
select throws_ok($$select create_procurement_invoice('28410000-0000-0000-0000-0000000000d2', 'Scheduled', '2026-11-07', 'BILL-X', 1, p_tax_treatment => 'exclusive', p_tax_amount => 0)$$, '42501', null,
  'AC-OPM-012 the Operational Manager does not record a bill on another person''s overhead');
select throws_ok($$select create_purchase_order('28410000-0000-0000-0000-0000000000d2', 'PO-X', 'Issued', '2026-11-07', 1)$$, '42501', null,
  'AC-OPM-012 the Operational Manager does not raise an order on another person''s overhead');
select throws_ok($$select transition_procurement('28410000-0000-0000-0000-0000000000d2', 'Received', null)$$, '42501', null,
  'AC-OPM-012 the Operational Manager does not move another person''s overhead along');
select throws_ok($$select record_bill_match_lines('28410000-0000-0000-0000-0000000000d8', '[{"item_id":"28410000-0000-0000-0000-0000000000ec","quantity":1,"rate":900}]')$$, '42501', null,
  'AC-OPM-012 the Operational Manager does not match, nor read the item prices of, another person''s overhead bill');
select throws_ok($$select * from record_receipt_match_lines('28410000-0000-0000-0000-0000000000ee', '[{"item_id":"28410000-0000-0000-0000-0000000000ec","quantity":1}]')$$, '42501', null,
  'AC-OPM-012 the Operational Manager does not record receipt lines on another person''s overhead');
select lives_ok($$select record_bill_match_lines('28410000-0000-0000-0000-0000000000f9', '[{"item_id":"28410000-0000-0000-0000-0000000000f8","quantity":2,"rate":5}]')$$,
  'AC-OPM-012 the Operational Manager matches the bill lines of a purchase on the project they manage (two keys below it)');
select throws_ok($$select approve_order_receiving('28410000-0000-0000-0000-0000000000e9', 'excess ok')$$, '42501', null,
  'AC-OPM-012 the Operational Manager does not approve a receiving count on another person''s overhead order');
select throws_ok($$select map_order_stock('28410000-0000-0000-0000-0000000000ec', '28410000-0000-0000-0000-0000000000f0')$$, '42501', null,
  'AC-OPM-012 the Operational Manager does not map a line of another person''s overhead to stock');
reset role;
-- order lines and subcontract acceptances reach the procurement two keys down: the guard follows the chain
select ok(opm_row_reaches_hidden('public.purchase_order_lines', jsonb_build_object('org_id', '28410000-0000-0000-0000-000000000001', 'po_id', '28410000-0000-0000-0000-0000000000e8')),
  'AC-OPM-012 an order line on another person''s overhead order is guarded (subcontract order lines)');
select ok(opm_row_reaches_hidden('public.subcontract_acceptances', jsonb_build_object('org_id', '28410000-0000-0000-0000-000000000001', 'project_id', '28410000-0000-0000-0000-0000000000c1', 'po_id', '28410000-0000-0000-0000-0000000000e8')),
  'AC-OPM-012 a subcontract acceptance on another person''s overhead order is guarded');
select ok(opm_row_reaches_hidden('public.payments', jsonb_build_object('procurement_id', '28410000-0000-0000-0000-0000000000d1'),
          array['public.tasks', 'public.projects', 'public.companies', 'public.profiles', 'public.organizations', 'public.stock_items', 'public.stock_units', 'public.boq_items']::regclass[]),
  'AC-OPM-012 a walk past the depth cap refuses rather than allows');
select cmp_ok((
  with recursive p(rel, path) as (
    select 'public.procurements'::regclass::oid, array['public.procurements'::regclass::oid]
    union all
    select k.conrelid, p.path || k.conrelid from p join pg_constraint k on k.confrelid = p.rel and k.contype = 'f'
     where k.conrelid <> all (p.path) and cardinality(p.path) < 10
       and exists (select 1 from pg_trigger t where t.tgrelid = k.conrelid and t.tgfoid = 'public.opm_spend_write_guard()'::regprocedure))
  select max(cardinality(path)) - 1 from p), '<=', 7,
  'AC-OPM-012 no chain of keys below a procurement is longer than the guard walks (7 keys)');
select ok(not opm_row_reaches_hidden('public.purchase_order_lines', jsonb_build_object('org_id', '28410000-0000-0000-0000-000000000001', 'po_id', '28410000-0000-0000-0000-0000000000e7')),
  'AC-OPM-012 an order line on a project order is not guarded');
set local role authenticated;
select pg_temp.act('a3');
select is((select count(*)::int from vendor_withholding_slips), 2, 'AC-OPM-012 another manager role still reads every withholding slip');
select is((select count(*)::int from jsonb_array_elements(list_receiving_orders())), 2, 'AC-OPM-012 another manager role still lists the overhead order for receiving');
select lives_ok($$select create_purchase_order('28410000-0000-0000-0000-0000000000d2', 'PO-Y', 'Issued', '2026-11-07', 1)$$,
  'AC-OPM-012 another manager role still raises an order on an overhead');
-- the guard reads a person's job role once per transaction, keyed by their id: a bulk write by anyone else pays no profile read per row
select is(current_setting('pmo.opm_actor', true), '28410000-0000-0000-0000-0000000000a3f',
  'AC-OPM-012 the write guard keeps another role''s answer for the transaction (no profile read per row)');
select pg_temp.act('a1');
select throws_ok($$select create_purchase_order('28410000-0000-0000-0000-0000000000d2', 'PO-Z', 'Issued', '2026-11-07', 1)$$, '42501', null,
  'AC-OPM-012 when the transaction acts for the Operational Manager next, the guard reads their role afresh and refuses');
select pg_temp.act('a3');

select pg_temp.act('a2');
select is(pg_temp.affected($q$update projects set name = name where id = '28410000-0000-0000-0000-0000000000c1'$q$), 1,
  'AC-OPM-010 the project''s own manager still edits it');

-- AC-OPM-011 every readable table that points at a procurement or expense claim (or at such a table) carries the rule,
-- and every covered table still reads for an ordinary person and for the Operational Manager (no rule refers back to itself)
reset role;
select is_empty($$
  with recursive covered(t) as (
    select c.relname::text from pg_policy po join pg_class c on c.oid = po.polrelid
     where po.polname = 'opm_no_overhead' and c.relnamespace = 'public'::regnamespace)
  select distinct c.relname::text from pg_constraint k
    join pg_class c on c.oid = k.conrelid and c.relnamespace = 'public'::regnamespace
    join pg_class p on p.oid = k.confrelid and p.relnamespace = 'public'::regnamespace
   where k.contype = 'f' and p.relname in (select t from covered) and c.oid <> p.oid
     and c.relkind in ('r', 'p') and c.relrowsecurity and has_any_column_privilege('authenticated', c.oid, 'SELECT')
     and c.relname not in (select t from covered)$$,
  'AC-OPM-011 no readable table pointing at a covered table is left without the overhead rule');
select cmp_ok((select count(*)::int from pg_policy where polname = 'opm_no_overhead'), '>=', 40, 'AC-OPM-011 the rule reaches the purchase and claim record family');
create function pg_temp.read_all() returns int language plpgsql as $f$
declare r record; n int := 0; begin
  for r in select c.relname from pg_policy po join pg_class c on c.oid = po.polrelid where po.polname = 'opm_no_overhead' loop
    execute format('select count(*) from public.%I', r.relname); n := n + 1;
  end loop; return n; end $f$;
grant execute on function pg_temp.read_all() to authenticated;
set local role authenticated;
select pg_temp.act('a3');
select lives_ok($$select pg_temp.read_all()$$, 'AC-OPM-011 every covered table reads for another role');
select pg_temp.act('a1');
select lives_ok($$select pg_temp.read_all()$$, 'AC-OPM-011 every covered table reads for the Operational Manager');

-- AC-OPM-006 another organisation's Operational Manager reaches none of it
select pg_temp.act('b1');
select is((select count(*)::int from projects), 0, 'AC-OPM-006 another organisation''s Operational Manager sees none of these projects');
select is((select count(*)::int from procurements), 0, 'AC-OPM-006 another organisation''s Operational Manager reads none of these procurements');
select is((select count(*)::int from expense_claims), 0, 'AC-OPM-006 another organisation''s Operational Manager reads none of these expense claims');
select throws_ok($$select get_project_finances('28410000-0000-0000-0000-0000000000c1')$$, 'P0002', null, 'AC-OPM-006 another organisation''s Operational Manager is refused the money position');
select throws_ok($$select activate_budget_version('28410000-0000-0000-0000-0000000000f2')$$, '42501', null, 'AC-OPM-006 another organisation''s Operational Manager cannot activate the budget');
-- AC-OPM-010 a line of an expense claim is the own record of the claimant; the link to a purchase (3280) follows the write rule of the purchase
reset role;
select set_config('request.jwt.claims', '', true);
insert into procurements (id, org_id, project_id, title, requested_by_id, currency) values
 ('28410000-0000-0000-0000-0000000000d4', '28410000-0000-0000-0000-000000000001', '28410000-0000-0000-0000-0000000000c3', 'Own site pipe', '28410000-0000-0000-0000-0000000000a2', 'IDR');
insert into expense_claims (id, org_id, kind, claimant_id, project_id, title, amount, status) values
 ('28410000-0000-0000-0000-0000000000e3', '28410000-0000-0000-0000-000000000001', 'claim', '28410000-0000-0000-0000-0000000000a1', '28410000-0000-0000-0000-0000000000c1', 'Ops trip to site A', 0, 'Draft'),
 ('28410000-0000-0000-0000-0000000000e4', '28410000-0000-0000-0000-000000000001', 'claim', '28410000-0000-0000-0000-0000000000a1', '28410000-0000-0000-0000-0000000000c3', 'Ops trip to site C', 0, 'Draft');
create function pg_temp.claim_line(claim text, purchase text) returns int language sql as $$
  select pg_temp.affected(format('insert into expense_claim_lines (claim_id, expense_date, expense_type, description, amount, procurement_id) values (%L, %L, %L, %L, 5, %L)',
    '28410000-0000-0000-0000-0000000000' || claim, '2026-11-03', 'Other', 'made-up', '28410000-0000-0000-0000-0000000000' || purchase)) $$;
set local role authenticated;
select pg_temp.act('a1');
select is(pg_temp.claim_line('e3', null), 1, 'AC-OPM-010 the Operational Manager adds a line without a purchase to their own claim on a project they do not manage');
select throws_ok($$select pg_temp.claim_line('e3', 'd1')$$, '42501', null, 'AC-OPM-010 the Operational Manager does not link their claim line to a purchase of a project they do not manage');
select throws_ok($$update expense_claim_lines set procurement_id = '28410000-0000-0000-0000-0000000000d1' where claim_id = '28410000-0000-0000-0000-0000000000e3'$$, '42501', null,
  'AC-OPM-010 nor do they add that link to a saved line');
select is(pg_temp.affected($q$update expense_claim_lines set amount = 6 where claim_id = '28410000-0000-0000-0000-0000000000e3'$q$), 1, 'AC-OPM-010 a line without a purchase stays theirs to edit');
select is(pg_temp.affected($q$delete from expense_claim_lines where claim_id = '28410000-0000-0000-0000-0000000000e3'$q$), 1, 'AC-OPM-010 and theirs to delete');
select is(pg_temp.claim_line('e4', 'd4'), 1, 'AC-OPM-010 the Operational Manager links their claim line to a purchase of the project they manage');
select is(pg_temp.affected($q$delete from expense_claim_lines where claim_id = '28410000-0000-0000-0000-0000000000e4'$q$), 1, 'AC-OPM-010 and deletes that line again');

select * from finish();
rollback;
