-- 3310_claim_amounts_in_spending_list.test.sql — the spending list of the budget page shows the counted part of a paid claim.
-- Migration under test: 3310 (claim_lines_carried_in_cost, project_claim_carried_amounts). Data modelled on 3306_claim_link_in_costs.test.sql.
-- MUTATION NOTES (break the rule in the migration; the named assertion must go red; restore):
--   remove the status filter of claim_lines_in_project_cost call ... 'a claim that is only approved has no carried part'
--   let the narrow engineer read pass the role check ................. 'that narrow read is not the right of the project finances read: the lines are refused'
--   remove the role check ............................................ 'an Engineer is refused, also for a claim of their own'
--   remove the project organisation check ............................ 'a person of another organisation is refused'
--   make project_claim_carried_amounts security definer .............. 'the amounts are read under the row rules of the caller'
begin;
create extension if not exists pgtap;
select plan(20);

create function pg_temp.u(k text) returns uuid language sql immutable as $$ select md5('ca3310-' || k)::uuid $$;
create function pg_temp.act_as(k text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(k), 'role', 'authenticated')::text, true) $$;
set local session_replication_role = replica;
insert into organizations (id, name, default_currency, default_timezone) values
  (pg_temp.u('org'), 'Carry Org', 'IDR', 'UTC'), (pg_temp.u('org2'), 'Carry Other', 'IDR', 'UTC');
insert into org_plans (org_id, plan_id) values (pg_temp.u('org'), 'enterprise'), (pg_temp.u('org2'), 'enterprise');
insert into auth.users (id, email) select pg_temp.u(k), 'ca3310-' || k || '@example.invalid' from unnest(array['fin','eng','eng2','pm','other']) k;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  (pg_temp.u('fin'), pg_temp.u('org'), 'Made-up Finance', 'ca3310-fin@example.invalid', 'Finance', 'active', null),
  (pg_temp.u('eng'), pg_temp.u('org'), 'Made-up Claimant', 'ca3310-eng@example.invalid', 'Engineer', 'active', null),
  (pg_temp.u('eng2'), pg_temp.u('org'), 'Made-up Site Engineer', 'ca3310-eng2@example.invalid', 'Engineer', 'active', 'engineer'),
  (pg_temp.u('pm'), pg_temp.u('org'), 'Made-up Manager', 'ca3310-pm@example.invalid', 'Project Manager', 'active', null),
  (pg_temp.u('other'), pg_temp.u('org2'), 'Made-up Stranger', 'ca3310-other@example.invalid', 'Admin', 'active', null);

create function pg_temp.project(k text) returns void language sql as $$
  insert into projects (id, org_id, pmo_project_number, name, status, project_manager_id, currency) values (pg_temp.u(k), pg_temp.u('org'), 'CA-' || k, 'Carry ' || k, 'Ongoing Project', pg_temp.u('pm'), 'IDR');
  insert into budget_versions (id, org_id, project_id, version, name, status, currency) values (pg_temp.u(k || 'b'), pg_temp.u('org'), pg_temp.u(k), 1, 'v1', 'Active', 'IDR');
  insert into budget_line_items (org_id, budget_version_id, category, description, budgeted_amount) values (pg_temp.u('org'), pg_temp.u(k || 'b'), 'Materials', 'made up', 9000) $$;
-- a purchase; paid: one payment of that amount, which a bill carries
create function pg_temp.buy(k text, prj text, paid numeric default null) returns void language sql as $$
  insert into procurements (id, org_id, title, status, total_value, project_id, currency, budget_category)
  values (pg_temp.u(k), pg_temp.u('org'), k, 'Ordered', 1000, pg_temp.u(prj), 'IDR', 'Materials');
  insert into procurement_invoices (id, org_id, procurement_id, status, invoice_date, amount, currency, tax_treatment, tax_amount, vi_number)
  select pg_temp.u(k || 'bill'), pg_temp.u('org'), pg_temp.u(k), 'Received', date '2026-05-10', paid, 'IDR', 'exclusive', 0, k where paid is not null;
  insert into payments (org_id, procurement_id, invoice_id, status, date, amount, currency)
  select pg_temp.u('org'), pg_temp.u(k), pg_temp.u(k || 'bill'), 'Paid', date '2026-05-10', paid, 'IDR' where paid is not null $$;
-- a claim with lines [[amount, purchase], ...]
create function pg_temp.claim(k text, prj text, lines jsonb, st text default 'Paid') returns void language sql as $$
  insert into expense_claims (id, org_id, kind, claimant_id, project_id, budget_category, title, amount, currency, status, submitted_at, approved_at, paid_at, paid_on, claim_number)
  values (pg_temp.u(k), pg_temp.u('org'), 'claim', pg_temp.u('eng'), pg_temp.u(prj), 'Materials', k, (select sum((e ->> 0)::numeric) from jsonb_array_elements(lines) e), 'IDR', st::expense_claim_status,
          now(), now(), case when st = 'Paid' then now() end, case when st = 'Paid' then date '2026-06-10' end, k);
  insert into expense_claim_lines (id, org_id, claim_id, expense_date, expense_type, description, amount, procurement_id)
  select pg_temp.u(k || n), pg_temp.u('org'), pg_temp.u(k), date '2026-06-10', 'Other', 'made up', (e ->> 0)::numeric, pg_temp.u(e ->> 1) from jsonb_array_elements(lines) with ordinality x(e, n) $$;
-- the carried part of one claim, or 'none'
create function pg_temp.carried(prj text, cl text) returns text language sql as $$
  select coalesce((select trim_scale(c.amount::numeric)::text from project_claim_carried_amounts(pg_temp.u(prj)) c where c.claim_id = pg_temp.u(cl)), 'none') $$;

-- the site engineer works on one work order of project link (responsible person)
create function pg_temp.site_order() returns void language sql as $$
  insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency, responsible_person_id)
  values (pg_temp.u('wo1'), pg_temp.u('org'), pg_temp.u('link'), 'WO-1', 'Site work', 'Issued', 10000, 'exclusive', 0, 'IDR', pg_temp.u('eng2')) $$;

select pg_temp.project(k) from unnest(array['link', 'full', 'unpaid', 'soon', 'free']) k;
-- link: a claim of 1000 whose first line of 400 names a paid purchase
select pg_temp.site_order();
select pg_temp.buy('linkp', 'link', 400), pg_temp.claim('linkc', 'link', '[[400, "linkp"], [600, null]]');
-- full: a claim that a paid purchase carries whole
select pg_temp.buy('fullp', 'full', 1000), pg_temp.claim('fullc', 'full', '[[1000, "fullp"]]');
-- unpaid: the purchase has no payment
select pg_temp.buy('unpaidp', 'unpaid'), pg_temp.claim('unpaidc', 'unpaid', '[[1000, "unpaidp"]]');
-- soon: the purchase is paid, the claim is only approved
select pg_temp.buy('soonp', 'soon', 1000), pg_temp.claim('soonc', 'soon', '[[1000, "soonp"]]', 'Approved');
-- free: a claim of no purchase
select pg_temp.claim('freec', 'free', '[[700, null]]');

set local role authenticated;
select pg_temp.act_as('fin');
select is(pg_temp.carried('link', 'linkc'), '400', 'linked: the part that the paid purchase carries is the line that names it');
select is((select count(*)::int from claim_lines_carried_in_cost(pg_temp.u('link'))), 1, 'linked: one line is carried, and the function names the line only');
select is(pg_temp.carried('full', 'fullc'), '1000', 'a claim carried whole has a carried part of its full amount');
select is(pg_temp.carried('unpaid', 'unpaidc'), 'none', 'an unpaid purchase carries nothing');
select is(pg_temp.carried('soon', 'soonc'), 'none', 'a claim that is only approved has no carried part');
select is(pg_temp.carried('free', 'freec'), 'none', 'a claim without a purchase carries nothing');
select is((select count(*)::int from project_claim_carried_amounts(null)), 0, 'no project gives no row and no error');

-- the list adds up to Spent: claim minus carried part equals what project_paid_claims_core counts
reset role;
select pg_temp.act_as('fin');
select is((select trim_scale(c.amount - pg_temp.carried('link', 'linkc')::numeric) from expense_claims c where c.id = pg_temp.u('linkc')),
          (select trim_scale(sum(x.amount)) from project_paid_claims_core(array[pg_temp.u('link')], null, null) x), 'the claim less its carried part is what Spent counts');
select is((select count(*)::int from project_paid_claims_core(array[pg_temp.u('full')], null, null)), 0, 'a claim carried whole is not in Spent, and its carried part is the whole claim');

-- who reads what
set local role authenticated;
select pg_temp.act_as('pm');
select is(pg_temp.carried('link', 'linkc'), '400', 'the Project Manager of the project reads the carried part');
select is((select count(*)::int from project_claim_carried_amounts(pg_temp.u('link')) c where c.claim_id not in (select e.id from expense_claims e)), 0, 'the amounts are read under the row rules of the caller: no claim that the caller cannot read');
select pg_temp.act_as('eng');
select throws_ok(format('select * from claim_lines_carried_in_cost(%L)', pg_temp.u('link')), '42501', null, 'an Engineer is refused, also for a claim of their own');
select throws_ok(format('select * from project_claim_carried_amounts(%L)', pg_temp.u('link')), '42501', null, 'an Engineer is refused the amounts, also for a claim of their own');
select pg_temp.act_as('eng2');
select ok(wo_cost_engineer_read(pg_temp.u('link')), 'control: the site engineer has the narrow work order cost read on this project');
select throws_ok(format('select * from claim_lines_carried_in_cost(%L)', pg_temp.u('link')), '42501', null, 'that narrow read is not the right of the project finances read: the lines are refused');
select throws_ok(format('select * from project_claim_carried_amounts(%L)', pg_temp.u('link')), '42501', null, 'that narrow read is not the right of the project finances read: the amounts are refused');
select pg_temp.act_as('other');
select throws_ok(format('select * from claim_lines_carried_in_cost(%L)', pg_temp.u('link')), '42501', null, 'a person of another organisation is refused');
select throws_ok(format('select * from project_claim_carried_amounts(%L)', pg_temp.u('link')), '42501', null, 'a person of another organisation is refused the amounts');

reset role;
select is((select prosecdef from pg_proc where oid = 'public.project_claim_carried_amounts(uuid)'::regprocedure), false, 'the amounts are read under the row rules of the caller');
select ok(has_function_privilege('authenticated', 'public.claim_lines_carried_in_cost(uuid)', 'execute') and not has_function_privilege('anon', 'public.claim_lines_carried_in_cost(uuid)', 'execute')
      and has_function_privilege('authenticated', 'public.project_claim_carried_amounts(uuid)', 'execute') and not has_function_privilege('anon', 'public.project_claim_carried_amounts(uuid)', 'execute'), 'a signed-in person may call both and an anonymous caller neither');

select * from finish();
rollback;
