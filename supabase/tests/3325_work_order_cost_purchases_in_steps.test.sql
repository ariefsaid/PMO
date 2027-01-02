-- 3325_work_order_cost_purchases_in_steps.test.sql — every purchase, claim and issue of a project keeps its row in the work order cost. Migration under test: 3325.
-- MUTATION NOTES: swap b_id and b_purchase ... 'WCP-001 ...'; leave out v_stocked ... 'WCP-004 ...'; read j_claim for w_claim, or w_claim for j_claim ... 'WCP-003 ...'
\set pfx 3325
begin;
create extension if not exists pgtap;
select plan(8);
\ir fixtures/322x_labour_seed.inc
\ir fixtures/332x_cost_steps.inc
create function pg_temp.cost_rows(u text, p_project text) returns setof text language sql as $$
  select pg_temp.as_user(u, format($q$ select concat_ws(' ', source, right(record_id::text, 2), coalesce(right(work_order_id::text, 2), '-'), coalesce(occurred_on::text, '-'), coalesce(reference, '-'), currency, coalesce(round(amount::numeric, 2)::text, '-'), reason)
    from work_order_cost_amounts(%L) where source not in ('timesheet_entry', 'attendance_day', 'headcount_day') $q$, pg_temp.lid(p_project))) $$;
select bag_eq($q$ select pg_temp.cost_rows('a1', 'c1') $q$, format($q$ values ('vendor_bill 72 e1 2026-10-08 VI-72 IDR 1000000.25 counted'), ('purchase_balance 62 - - %s62 IDR 250000.75 unassigned'),
   ('expense_claim 91 e1 2026-11-10 EC-91 IDR 45678.90 counted'), ('expense_claim 93 e1 2026-11-10 EC-93 IDR - counted-with-purchase') $q$, '3325'),
  'WCP-001 WCP-002 a bill, a payment without a bill, a claim, and a claim that its purchase carries');
select bag_eq($q$ select pg_temp.cost_rows('a4', 'c1') $q$, $q$ select pg_temp.cost_rows('a1', 'c1') $q$, 'WCP-001 the Project Manager reads the same rows');
select results_eq($q$ select pg_temp.cost_rows('a1', 'c3') $q$, array['vendor_bill 73 e3 2026-10-08 VI-73 USD 1500.25 counted'], 'WCP-001 a project in another currency');
-- what is in the project cost and not in a work order closes the sum, with a claim on a purchase without a work order too
set local session_replication_role = replica;
insert into expense_claims (id, org_id, kind, claim_number, claimant_id, project_id, budget_category, title, amount, currency, status, approved_by_id, approved_at, work_order_id)
  values (pg_temp.lid('94'), pg_temp.lid('a'), 'claim', 'EC-94', pg_temp.lid('a6'), pg_temp.lid('c1'), 'Labor', 'Help', 20000.20, 'IDR', 'Approved', pg_temp.lid('a4'), '2026-11-13', pg_temp.lid('e2'));
insert into expense_claim_lines (id, org_id, claim_id, expense_date, expense_type, description, amount, procurement_id)
  values (pg_temp.lid('b4'), pg_temp.lid('a'), pg_temp.lid('94'), '2026-11-10', 'Meals', 'Line b4', 20000.20, pg_temp.lid('62'));
set local session_replication_role = origin;
select pg_temp.count_from('2026-10-01');
select results_eq($q$ select r from pg_temp.cost_rows('a1', 'c1') r where r like '%94%' or r like 'project_actuals%' order by 1 $q$,
  array['expense_claim 94 e2 2026-11-10 EC-94 IDR 20000.20 counted', 'project_actuals c1 - - - IDR -20000.20 unassigned'], 'WCP-003 the claim takes its amount out of the part without a work order');
select is((select r from pg_temp.as_user('a1', format($q$ select (select sum(c.amount::numeric) from work_order_cost_amounts(%1$L) c where c.reason in ('counted', 'unassigned') and not c.before_start)
    - (get_project_finances(%1$L) #>> '{actuals,total}')::numeric $q$, pg_temp.lid('c1'))) r), '0.00', 'WCP-003 all rows together are the project cost');
-- purchase 62 was received in stock after the start of the issue costs: its issue is the cost, not its payment
set local session_replication_role = replica;
insert into stock_issue_cost_settings (org_id, effective_on) values (pg_temp.lid('a'), '2026-01-01') on conflict (org_id) do update set effective_on = excluded.effective_on;
insert into stock_documents (org_id, number, kind, status, warehouse_id, procurement_id, occurred_on, created_by, posted_by, posted_at)
  values (pg_temp.lid('a'), 'GR-1', 'receive', 'Posted', pg_temp.lid('7c1'), pg_temp.lid('62'), '2026-10-05', pg_temp.lid('a1'), pg_temp.lid('a1'), '2026-10-05');
set local session_replication_role = origin;
select is_empty($q$ select r from pg_temp.cost_rows('a1', 'c1') r where r like 'purchase_balance 62%' $q$, 'WCP-004 a purchase that stock carries gives no row of its own');
select results_eq($q$ select distinct right(r, 2) from pg_temp.as_user('a6', format('select work_order_id::text from work_order_cost_amounts(%L)', pg_temp.lid('c1'))) r $q$, array['e1'], 'WCP-005 an engineer reads only the own work order');
select results_eq($q$ select u || ' ' || left(r, 5) from unnest(array['a7', 'a8', 'b1']) u, pg_temp.as_user(u, format('select source from work_order_cost_amounts(%L)', pg_temp.lid('c1'))) r order by 1 $q$,
  array['a7 42501', 'a8 42501', 'b1 P0002'], 'WCP-005 the refusals stay');
select * from finish();
rollback;
