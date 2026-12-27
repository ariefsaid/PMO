-- 3112_project_cost_complete.test.sql (#3801). Migration under test: 3112_project_cost_complete.sql.
-- Paid staff claims are project cost, once, in every reader. A hire charge falls in the real fiscal year. A cash advance and the
-- approved claim that settles it count once. A rental extension keeps its work order and discipline.
begin;
create extension if not exists pgtap;
select plan(35);
create function pg_temp.act_as(p text) returns void language sql as $f$ select set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true) $f$;

insert into organizations (id, name, default_currency, default_timezone) values
  ('31120000-0000-0000-0000-00000000000a', 'Cost Org', 'IDR', 'UTC'), ('31120000-0000-0000-0000-00000000000b', 'Cost Other', 'IDR', 'UTC');
insert into auth.users (id, email) values ('31120000-0000-0000-0000-0000000000a1', 'pc-fin@example.invalid'), ('31120000-0000-0000-0000-0000000000a2', 'pc-eng@example.invalid'),
  ('31120000-0000-0000-0000-0000000000a3', 'pc-pm@example.invalid'), ('31120000-0000-0000-0000-0000000000b1', 'pc-x@example.invalid');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('31120000-0000-0000-0000-0000000000a1', '31120000-0000-0000-0000-00000000000a', 'PC Fin', 'pc-fin@example.invalid', 'Finance', 'active'),
  ('31120000-0000-0000-0000-0000000000a2', '31120000-0000-0000-0000-00000000000a', 'PC Eng', 'pc-eng@example.invalid', 'Engineer', 'active'),
  ('31120000-0000-0000-0000-0000000000a3', '31120000-0000-0000-0000-00000000000a', 'PC PM', 'pc-pm@example.invalid', 'Project Manager', 'active'),
  ('31120000-0000-0000-0000-0000000000b1', '31120000-0000-0000-0000-00000000000b', 'PC X', 'pc-x@example.invalid', 'Admin', 'active');
insert into projects (id, org_id, name, status, project_manager_id, currency) values
  ('31120000-0000-0000-0000-0000000000c1', '31120000-0000-0000-0000-00000000000a', 'PC P1', 'Ongoing Project', '31120000-0000-0000-0000-0000000000a3', 'IDR'),
  ('31120000-0000-0000-0000-0000000000c2', '31120000-0000-0000-0000-00000000000a', 'PC P2', 'Ongoing Project', '31120000-0000-0000-0000-0000000000a3', 'IDR');
insert into budget_versions (id, org_id, project_id, version, name, status, currency) values ('31120000-0000-0000-0000-0000000000d1', '31120000-0000-0000-0000-00000000000a', '31120000-0000-0000-0000-0000000000c1', 1, 'v1', 'Draft', 'IDR');
insert into budget_line_items (org_id, budget_version_id, category, description, budgeted_amount) values ('31120000-0000-0000-0000-00000000000a', '31120000-0000-0000-0000-0000000000d1', 'Vehicle', 'cars', 1000);
update budget_versions set status = 'Active' where id = '31120000-0000-0000-0000-0000000000d1';
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount, currency) values
  ('31120000-0000-0000-0000-0000000000e1', '31120000-0000-0000-0000-00000000000a', '31120000-0000-0000-0000-0000000000c1', 'PC WO', 'Issued', 1000, 'exclusive', 0, 'IDR'),
  ('31120000-0000-0000-0000-0000000000e2', '31120000-0000-0000-0000-00000000000a', '31120000-0000-0000-0000-0000000000c1', 'PC WO gone', 'Issued', 1000, 'exclusive', 0, 'IDR');
insert into cost_disciplines (id, org_id, code, name) values ('31120000-0000-0000-0000-0000000000e5', '31120000-0000-0000-0000-00000000000a', 'PCD', 'PC Discipline');

set local session_replication_role = replica;   -- the readers are under test, not each record's create path
insert into procurements (id, org_id, title, status, total_value, project_id, currency, budget_category) values
  ('31120000-0000-0000-0000-000000000101', '31120000-0000-0000-0000-00000000000a', 'PC car hire', 'Paid', 300, '31120000-0000-0000-0000-0000000000c1', 'IDR', 'Vehicle');
insert into payments (org_id, procurement_id, status, date, amount, currency) values ('31120000-0000-0000-0000-00000000000a', '31120000-0000-0000-0000-000000000101', 'Paid', '2026-05-10', 300, 'IDR');
insert into expense_claims (id, org_id, kind, claimant_id, project_id, budget_category, title, amount, currency, status, submitted_at, approved_at, paid_at, paid_on, work_order_id) values
  ('31120000-0000-0000-0000-000000000201', '31120000-0000-0000-0000-00000000000a', 'claim', '31120000-0000-0000-0000-0000000000a2', '31120000-0000-0000-0000-0000000000c1', 'Vehicle', 'paid with order', 100, 'IDR', 'Paid', now(), now(), now(), '2026-05-12', '31120000-0000-0000-0000-0000000000e1'),
  ('31120000-0000-0000-0000-000000000202', '31120000-0000-0000-0000-00000000000a', 'claim', '31120000-0000-0000-0000-0000000000a2', '31120000-0000-0000-0000-0000000000c1', 'Vehicle', 'paid without order', 40, 'IDR', 'Paid', now(), now(), now(), '2027-02-12', null),
  ('31120000-0000-0000-0000-000000000203', '31120000-0000-0000-0000-00000000000a', 'claim', '31120000-0000-0000-0000-0000000000a2', '31120000-0000-0000-0000-0000000000c1', 'Vehicle', 'approved only', 7, 'IDR', 'Approved', now(), now(), null, null, '31120000-0000-0000-0000-0000000000e1'),
  ('31120000-0000-0000-0000-000000000204', '31120000-0000-0000-0000-00000000000a', 'advance', '31120000-0000-0000-0000-0000000000a2', '31120000-0000-0000-0000-0000000000c1', 'Vehicle', 'advance', 5000, 'IDR', 'Paid', now(), now(), now(), '2026-05-12', null),
  ('31120000-0000-0000-0000-000000000205', '31120000-0000-0000-0000-00000000000a', 'claim', '31120000-0000-0000-0000-0000000000a2', '31120000-0000-0000-0000-0000000000c2', 'Vehicle', 'other currency', 9, 'USD', 'Paid', now(), now(), now(), '2026-05-12', null);
insert into procurements (id, org_id, title, status, project_id, currency, budget_category, purchase_type_id, rental_from, rental_to, requested_by_id, work_order_id, discipline_id) values
  ('31120000-0000-0000-0000-000000000301', '31120000-0000-0000-0000-00000000000a', 'PC crane', 'Ordered', '31120000-0000-0000-0000-0000000000c1', 'IDR', 'Equipment', '31120000-0000-0000-0000-0000000000f1', '2026-01-01', '2026-01-31', '31120000-0000-0000-0000-0000000000a1', '31120000-0000-0000-0000-0000000000e1', '31120000-0000-0000-0000-0000000000e5'),
  ('31120000-0000-0000-0000-000000000302', '31120000-0000-0000-0000-00000000000a', 'PC pump', 'Ordered', '31120000-0000-0000-0000-0000000000c1', 'IDR', 'Equipment', '31120000-0000-0000-0000-0000000000f1', '2026-01-01', '2026-01-31', '31120000-0000-0000-0000-0000000000a1', '31120000-0000-0000-0000-0000000000e2', null);
insert into purchase_types (id, org_id, name, is_rental, position) values ('31120000-0000-0000-0000-0000000000f1', '31120000-0000-0000-0000-00000000000a', 'PC Hire', true, 90);
insert into org_purchase_type_settings (org_id, enabled) values ('31120000-0000-0000-0000-00000000000a', true) on conflict (org_id) do update set enabled = true;
insert into equipment_assets (id, org_id, code, name, default_unit) values ('31120000-0000-0000-0000-000000000401', '31120000-0000-0000-0000-00000000000a', 'PC-1', 'PC loader', 'hours');
insert into equipment_costing_settings (org_id, setting_key, version, asset_id, basis, work_rate, rate_unit, charge_category, effective_from, is_current, specificity)
  values ('31120000-0000-0000-0000-00000000000a', gen_random_uuid(), 1, '31120000-0000-0000-0000-000000000401', 'hire_rate', 10, 'hours', 'Equipment', '2026-01-01', true, 1);
insert into equipment_usage_entries (org_id, asset_id, project_id, work_date, quantity, unit, kind, status, author_id, approver_id, approved_at) values
  ('31120000-0000-0000-0000-00000000000a', '31120000-0000-0000-0000-000000000401', '31120000-0000-0000-0000-0000000000c2', '2027-02-10', 5, 'hours', 'work', 'Approved', '31120000-0000-0000-0000-0000000000a2', '31120000-0000-0000-0000-0000000000a3', now());
update work_orders set status = 'Cancelled' where id = '31120000-0000-0000-0000-0000000000e2';
set local session_replication_role = origin;
grant usage on schema pg_temp to authenticated;

set local role authenticated;
select pg_temp.act_as('31120000-0000-0000-0000-0000000000a1');
-- one figure, four readers: 300 purchase + 100 + 40 claims. The approved claim and the advance are not in it.
select is((select actuals_to_date from project_finance_actuals('31120000-0000-0000-0000-0000000000c1') where category = 'Vehicle'), 440::numeric, 'project finances count the paid claims');
select is((select amount from project_pmo_spent_position('31120000-0000-0000-0000-0000000000c1')), 440::numeric, 'the project spent position agrees');
select is((select spent from project_pmo_positions(array['31120000-0000-0000-0000-0000000000c1']::uuid[])), 440::numeric, 'the projects list and dashboards agree');
select is((select amount from project_pmo_paid_by_category('31120000-0000-0000-0000-0000000000c1') where category = 'Vehicle'), 440::numeric, 'the budget table agrees');
select is((select recorded from get_budget_comparison('31120000-0000-0000-0000-0000000000c1') where category = 'Vehicle'), 440::numeric, 'budget against actual shows it');
select is((select amount from project_pmo_paid_by_category('31120000-0000-0000-0000-0000000000c1', '2026-04-01', '2027-03-31') where category = 'Vehicle'), 440::numeric, 'a year window holds what was paid in it');
select is((select amount from project_pmo_paid_by_category('31120000-0000-0000-0000-0000000000c1', '2026-01-01', '2026-12-31') where category = 'Vehicle'), 400::numeric, 'and leaves out the claim paid later');
select is((select spent from project_pmo_positions(array['31120000-0000-0000-0000-0000000000c2']::uuid[])), null::numeric, 'a claim in another currency makes the total unknown, never a wrong number');
select is((select spent_complete from project_pmo_positions(array['31120000-0000-0000-0000-0000000000c2']::uuid[])), false, 'and says it is incomplete');
-- work order cost: paid 100 and approved 7 on the order, the paid 40 plus the purchase 300 in the unassigned rest
select is((select sum(amount::numeric) from work_order_cost_amounts_unrounded('31120000-0000-0000-0000-0000000000c1') where source = 'expense_claim'), 107::numeric, 'work order cost holds its own claims');
select is((select sum(amount::numeric) from work_order_cost_amounts_unrounded('31120000-0000-0000-0000-0000000000c1')), 447::numeric, 'and no paid claim is counted twice: 440 spent plus 7 approved');
-- approval routing: the same money as before, once
select is((select (figures ->> 'proj_spent')::numeric from spend_approval_project_figures(array['31120000-0000-0000-0000-0000000000c1']::uuid[])), 447::numeric, 'approval: project spending is 440 paid plus 7 approved');
select is((select (figures -> 'recorded' -> 'Vehicle' ->> 'amount')::numeric from spend_approval_project_figures(array['31120000-0000-0000-0000-0000000000c1']::uuid[])), 440::numeric, 'approval: the line''s recorded spending holds the paid claims');
select is((select (figures ->> 'other_used')::numeric from spend_approval_line_figures(array['31120000-0000-0000-0000-0000000000c1']::uuid[]) where category = 'Vehicle'), 7::numeric, 'approval: the line adds only the approved claim');
-- who may read it
select pg_temp.act_as('31120000-0000-0000-0000-0000000000a3');
select is((select spent from project_pmo_positions(array['31120000-0000-0000-0000-0000000000c1']::uuid[])), 440::numeric, 'the Project Manager reads the same total, though not every claim');
select pg_temp.act_as('31120000-0000-0000-0000-0000000000a2');
select is((select count(*)::int from project_paid_claims(array['31120000-0000-0000-0000-0000000000c1']::uuid[], null, null)), 0, 'an Engineer reads no claim total');
select is((select count(*)::int from project_paid_claims_scoped(array['31120000-0000-0000-0000-0000000000c1']::uuid[], null, null)), 0, 'nor through the inner function');
select throws_ok($$select * from project_paid_claims_core(array['31120000-0000-0000-0000-0000000000c1']::uuid[], null, null)$$, '42501', null, 'the unchecked core is not callable from the app');
select pg_temp.act_as('31120000-0000-0000-0000-0000000000b1');
select is((select count(*)::int from project_paid_claims(array['31120000-0000-0000-0000-0000000000c1']::uuid[], null, null)), 0, 'another organisation reads nothing');
reset role;
select ok(not has_function_privilege('anon', 'public.project_paid_claims(uuid[],date,date)', 'execute') and not has_function_privilege('anon', 'public.project_paid_claims_scoped(uuid[],date,date)', 'execute'), 'an anonymous caller cannot ask');

-- hire charge years
select pg_temp.act_as('31120000-0000-0000-0000-0000000000a1');
select is((select fiscal_year from equipment_hire_charges('31120000-0000-0000-0000-00000000000a')), '2027', 'no calendar set: the calendar year, as before');
update organizations set fiscal_year_start_month = 4 where id = '31120000-0000-0000-0000-00000000000a';
select is((select fiscal_year from equipment_hire_charges('31120000-0000-0000-0000-00000000000a')), '2026-2027', 'a year from April: February 2027 is in 2026-2027');
select is((select amount from equipment_charge_project_actuals('31120000-0000-0000-0000-0000000000c2', '2026-2027')), 50::numeric, 'the year view finds the charge');
select is((select count(*)::int from equipment_charge_project_actuals('31120000-0000-0000-0000-0000000000c2', '2027')), 0, 'and the wrong year does not');
insert into external_org_bindings (org_id, external_tier, site_url, secret_ref, status, connected_by, connected_at, activated_at, statement_calendar)
  values ('31120000-0000-0000-0000-00000000000a', 'erpnext', 'https://erp.example.test', 'test-ref', 'active', '31120000-0000-0000-0000-0000000000a1', now(), now(), '[{"name":"FY26 books","start":"2026-07-01","end":"2027-06-30"}]');
select is((select fiscal_year from equipment_hire_charges('31120000-0000-0000-0000-00000000000a')), 'FY26 books', 'with an accounting system the charge carries its year name');
delete from external_org_bindings where org_id = '31120000-0000-0000-0000-00000000000a';

-- rental extension
set local role authenticated;
select lives_ok($$select extend_rental_procurement('31120000-0000-0000-0000-000000000311', '31120000-0000-0000-0000-000000000301', '2026-02-01', '2026-02-28', '[{"id":"31120000-0000-0000-0000-000000000321","name":"Crane","quantity":1,"rate":5}]')$$, 'the rental is extended');
select is((select row(work_order_id, discipline_id)::text from procurements where id = '31120000-0000-0000-0000-000000000311'), row('31120000-0000-0000-0000-0000000000e1'::uuid, '31120000-0000-0000-0000-0000000000e5'::uuid)::text, 'it keeps the work order and the discipline');
select lives_ok($$select extend_rental_procurement('31120000-0000-0000-0000-000000000312', '31120000-0000-0000-0000-000000000302', '2026-02-01', '2026-02-28', '[{"id":"31120000-0000-0000-0000-000000000322","name":"Pump","quantity":1,"rate":5}]')$$, 'a rental whose work order was cancelled can still be extended');
select is((select work_order_id from procurements where id = '31120000-0000-0000-0000-000000000312'), null::uuid, 'without the cancelled work order');
reset role;

-- site cash: a 1,000 advance, then a claim of 600 against it
set local session_replication_role = replica;
insert into imprest_floats (id, org_id, project_id, custodian_id, float_amount, currency, created_by) values ('31120000-0000-0000-0000-000000000501', '31120000-0000-0000-0000-00000000000a', '31120000-0000-0000-0000-0000000000c1', '31120000-0000-0000-0000-0000000000a1', 9000, 'IDR', '31120000-0000-0000-0000-0000000000a1');
insert into expense_claims (id, org_id, kind, claimant_id, project_id, budget_category, title, amount, currency, status, submitted_at, approved_at, imprest_float_id, imprest_month, advance_id) values
  ('31120000-0000-0000-0000-000000000511', '31120000-0000-0000-0000-00000000000a', 'advance', '31120000-0000-0000-0000-0000000000a2', '31120000-0000-0000-0000-0000000000c1', 'Labor', 'cash out', 1000, 'IDR', 'Paid', now(), now(), '31120000-0000-0000-0000-000000000501', '2026-05-01', null),
  ('31120000-0000-0000-0000-000000000512', '31120000-0000-0000-0000-00000000000a', 'claim', '31120000-0000-0000-0000-0000000000a2', '31120000-0000-0000-0000-0000000000c1', 'Labor', 'against it', 600, 'IDR', 'Submitted', now(), null, '31120000-0000-0000-0000-000000000501', '2026-05-01', '31120000-0000-0000-0000-000000000511');
select is(imprest_drawn('31120000-0000-0000-0000-000000000501', '2026-05-01', 'Labor'), 1000::numeric, 'the advance is drawn');
update expense_claims set status = 'Approved' where id = '31120000-0000-0000-0000-000000000512';
select is(imprest_drawn('31120000-0000-0000-0000-000000000501', '2026-05-01', 'Labor'), 1000::numeric, 'approving the claim against it draws nothing more');
update expense_claims set status = 'Paid', advance_applied = 600 where id = '31120000-0000-0000-0000-000000000512';
select is(imprest_drawn('31120000-0000-0000-0000-000000000501', '2026-05-01', 'Labor'), 1000::numeric, 'and paying it changes nothing either');
update expense_claims set status = 'Approved', advance_applied = 0, amount = 1500 where id = '31120000-0000-0000-0000-000000000512';
select is(imprest_drawn('31120000-0000-0000-0000-000000000501', '2026-05-01', 'Labor'), 1500::numeric, 'a claim above the advance draws its own amount, never less');
set local session_replication_role = origin;

-- The guard for this kind of fault: every reader of what PMO paid on a project reads the claims and the issued stock too.
select is((select coalesce(string_agg(x.f, ', '), '') from unnest(array['project_finance_actuals(uuid)', 'project_pmo_spent_position(uuid)', 'project_pmo_paid_by_category(uuid,date,date)', 'project_pmo_positions(uuid[])']) x(f)
            where not (select p.prosrc like '%project_paid_claims(%' and p.prosrc like '%stock_issue_cost_lines%' and p.prosrc like '%equipment_charge_%' from pg_proc p where p.oid = ('public.' || x.f)::regprocedure)),
          '', 'the four readers hold the same parts');
select is((select coalesce(string_agg(p.proname, ', ' order by p.proname), '') from pg_proc p where p.pronamespace = 'public'::regnamespace
             and p.prosrc like '%pay.status = ''Paid''%' and p.prosrc like '%equipment_charge_%' and p.prosrc not like '%project_paid_claims(%'), '', 'and no fifth reader leaves the claims out');
select * from finish();
rollback;
