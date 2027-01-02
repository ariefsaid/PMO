-- 3344: the bill of a project works in steps and hands the claims, the claimed quantities and the earned quantities on as lists.
-- A claim without a work order, an opening balance, a claim that is withdrawn and a line without any claim must each keep their place. Figures are counted by hand.
begin;
create extension if not exists pgtap;
select plan(13);

insert into organizations (id, name, default_currency, default_timezone) values
  ('33440000-0000-0000-0000-00000000000a', '3344 A', 'IDR', 'UTC'), ('33440000-0000-0000-0000-00000000000b', '3344 B', 'IDR', 'UTC');
insert into auth.users (id, email) select ('33440000-0000-0000-0000-0000000000a' || n)::uuid, '3344-' || n || '@example.test' from generate_series(1, 3) n;
set local session_replication_role = replica;  -- plain rows: the write rules of these tables have their own tests
insert into profiles (id, org_id, full_name, email, role, status) values
  ('33440000-0000-0000-0000-0000000000a1', '33440000-0000-0000-0000-00000000000a', 'Finance', '3344-1@example.test', 'Finance', 'active'),
  ('33440000-0000-0000-0000-0000000000a2', '33440000-0000-0000-0000-00000000000a', 'PM of nothing', '3344-2@example.test', 'Project Manager', 'active'),
  ('33440000-0000-0000-0000-0000000000a3', '33440000-0000-0000-0000-00000000000b', 'Other', '3344-3@example.test', 'Finance', 'active');
insert into projects (id, org_id, name, status, currency, contract_value, tax_treatment, tax_amount, pmo_project_number) values
  ('33440000-0000-0000-0000-0000000000d1', '33440000-0000-0000-0000-00000000000a', 'Billed', 'Ongoing Project', 'IDR', 11000, 'inclusive', 1000, '3344-1'),
  ('33440000-0000-0000-0000-0000000000d2', '33440000-0000-0000-0000-00000000000a', 'Empty', 'Ongoing Project', 'IDR', 50, 'exclusive', 0, '3344-2');
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate, line_no) values
  ('33440000-0000-0000-0000-0000000000b1', '33440000-0000-0000-0000-00000000000a', '33440000-0000-0000-0000-0000000000d1', 'A', 'Line', 'm', 100, 10, 2),
  ('33440000-0000-0000-0000-0000000000b2', '33440000-0000-0000-0000-00000000000a', '33440000-0000-0000-0000-0000000000d1', 'B', 'Not ordered', 'm', 40, 5, 1);
-- c1 is issued, c2 is closed with a final acceptance, c3 is cancelled
insert into work_orders (id, org_id, project_id, title, status, order_value, currency, tax_treatment, tax_amount)
  select ('33440000-0000-0000-0000-0000000000c' || n)::uuid, '33440000-0000-0000-0000-00000000000a', '33440000-0000-0000-0000-0000000000d1', 'W' || n, s::work_order_status, 500, 'IDR', 'exclusive', 0 from (values (1, 'Issued'), (2, 'Closed'), (3, 'Cancelled')) w(n, s);
insert into work_order_lines (org_id, work_order_id, boq_item_id, quantity)
  select '33440000-0000-0000-0000-00000000000a', ('33440000-0000-0000-0000-0000000000c' || n)::uuid, '33440000-0000-0000-0000-0000000000b1', n * 10 from generate_series(1, 3) n;
insert into work_order_acceptances (id, org_id, project_id, work_order_id, acceptance_date, is_final, status, prepared_by, confirmed_by, confirmed_at, confirm_basis)
  select ('33440000-0000-0000-0000-0000000000e' || n)::uuid, '33440000-0000-0000-0000-00000000000a', '33440000-0000-0000-0000-0000000000d1', '33440000-0000-0000-0000-0000000000c2', '2026-05-01', n = 2, 'Confirmed',
         '33440000-0000-0000-0000-0000000000a1', '33440000-0000-0000-0000-0000000000a1', '2026-05-01'::timestamptz + make_interval(days => n), 'standard' from generate_series(1, 2) n;
insert into work_order_acceptance_lines (acceptance_id, boq_item_id, quantity) select ('33440000-0000-0000-0000-0000000000e' || n)::uuid, '33440000-0000-0000-0000-0000000000b1', n * 9 from generate_series(1, 2) n;
-- f1 down payment, f2 claim of c1, f3 claim without a work order and without an invoice, f4 withdrawn, f5 cancelled invoice
insert into progress_claims (id, org_id, project_id, work_order_id, kind, currency, gross_amount, down_payment_amount, recovery_pct, dp_recovery_amount, dp_item_code, created_by, withdrawn_at, withdrawn_by)
  select ('33440000-0000-0000-0000-0000000000f' || n)::uuid, '33440000-0000-0000-0000-00000000000a', '33440000-0000-0000-0000-0000000000d1', case when n in (2, 4, 5) then '33440000-0000-0000-0000-0000000000c1'::uuid end,
         case when n = 1 then 'down_payment' else 'progress' end, 'IDR', n * 100, case when n = 1 then 100 end, case when n = 1 then 10 end, case when n = 1 then 0 else n * 5 end, 'DP', '33440000-0000-0000-0000-0000000000a1',
         case when n = 4 then now() end, case when n = 4 then '33440000-0000-0000-0000-0000000000a1'::uuid end from generate_series(1, 5) n;
insert into progress_claim_lines (org_id, claim_id, boq_item_id, item_code, description, unit, quantity, rate, amount)
  select '33440000-0000-0000-0000-00000000000a', ('33440000-0000-0000-0000-0000000000f' || n)::uuid, '33440000-0000-0000-0000-0000000000b1', 'A', 'Line', 'm', n, 10, n * 10 from generate_series(2, 5) n;
insert into sales_invoices (id, org_id, project_id, si_number, invoice_date, amount, status, currency, tax_treatment, tax_amount, billing_kind)
  select ('33440000-0000-0000-0000-0000000000' || i)::uuid, '33440000-0000-0000-0000-00000000000a', '33440000-0000-0000-0000-0000000000d1', '3344-' || i, '2026-05-01', a, s, c, 'exclusive', 0, k
    from (values ('f1', 100, 'Paid', 'IDR', 'contract'), ('f2', 190, 'Unpaid', 'IDR', 'contract'), ('f5', 475, 'Cancelled', 'IDR', 'contract'), ('17', 60, 'Paid', 'IDR', 'other'), ('18', 70, 'Paid', 'USD', 'contract')) x(i, a, s, c, k);
insert into opening_balances (id, org_id, kind, as_of, work_order_id, currency, claimed_amount, loaded_by) values
  ('33440000-0000-0000-0000-000000000021', '33440000-0000-0000-0000-00000000000a', 'work_order', '2026-01-01', '33440000-0000-0000-0000-0000000000c2', 'IDR', 1000, '33440000-0000-0000-0000-0000000000a1');
insert into opening_balance_lines (opening_id, org_id, boq_item_id, certified_quantity, claimed_quantity, claimed_amount) values
  ('33440000-0000-0000-0000-000000000021', '33440000-0000-0000-0000-00000000000a', '33440000-0000-0000-0000-0000000000b1', 7, 7, 70);
insert into project_progress_entries (id, org_id, project_id, month, pct_complete, entered_by) values
  ('33440000-0000-0000-0000-000000000031', '33440000-0000-0000-0000-00000000000a', '33440000-0000-0000-0000-0000000000d1', '2026-04-01', 30, '33440000-0000-0000-0000-0000000000a1');
insert into progress_assessment_quantities (org_id, entry_id, boq_item_id, quantity_to_date) values
  ('33440000-0000-0000-0000-00000000000a', '33440000-0000-0000-0000-000000000031', '33440000-0000-0000-0000-0000000000b1', 25);
set local session_replication_role = origin;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"33440000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
create temp table k on commit drop as select get_project_billing('33440000-0000-0000-0000-0000000000d1') as j;
select is((select (j->>'contract_net')::numeric from k), 10000::numeric, 'the contract without the tax that is inside');
select is((select (j->>'work_billed')::numeric from k), 1200::numeric, 'work billed: the invoice with its recovery and the opening balance, not the Other billing and not the USD invoice');
select is((select (j->>'dp_billed')::numeric from k), 100::numeric, 'the down payment');
select is((select (j->>'dp_recovered')::numeric from k), 10::numeric, 'the part of the down payment that is recovered');
select is((select (j->>'not_submitted')::numeric from k), 285::numeric, 'only the live claim without an invoice waits');
select is((select j->'assessment' from k), '{"month": "2026-04-01", "pct_complete": 30.00}', 'the last assessment');
select is((select jsonb_path_query_array(j, '$.boq[*].line_no') from k), '[1, 2]', 'contract lines in the order of their numbers');
select is((select string_agg(n || ' ' || trim_scale((j #>> array['boq', '1', n])::numeric), ', ' order by o) from k, unnest(array['claimed_quantity','assessed_quantity','ordered_quantity','accepted_quantity','closed_final','earned_quantity','contract_balance']) with ordinality c(n, o)),
  'claimed_quantity 12, assessed_quantity 25, ordered_quantity 30, accepted_quantity 18, closed_final 18, earned_quantity 43, contract_balance 72', 'the quantities of an ordered line: claims 2 and 3 and the opening 7, the last acceptance only');
select is((select string_agg(right(a->>'work_order_id', 2) || ' ' || trim_scale((a->>'claimed_quantity')::numeric) || ' ' || coalesce(trim_scale((a->>'accepted_quantity')::numeric)::text, 'null') || ' ' || (a->>'final'), ', ' order by o) from k, jsonb_array_elements(j #> '{boq,1,allocations}') with ordinality x(a, o)),
  'c1 2 null false, c2 7 18 true', 'each work order has its own claims, and the cancelled one is not there');
select is((select j #> '{boq,0,allocations}' || jsonb_build_array((j #>> '{boq,0,claimed_quantity}')::numeric, j #> '{boq,0,assessed_quantity}') from k), '[0, null]', 'a line without orders and claims has empty values');
select is((select get_project_billing('33440000-0000-0000-0000-0000000000d2') - 'contract_net' - 'currency'), '{"boq": [], "dp_billed": 0, "assessment": null, "work_billed": 0, "dp_recovered": 0, "earned_value": 0, "not_submitted": 0}', 'an empty project has zeros and no assessment');
select set_config('request.jwt.claims', '{"sub":"33440000-0000-0000-0000-0000000000a2","role":"authenticated"}', true);
select is(get_project_billing('33440000-0000-0000-0000-0000000000d1'), null, 'a Project Manager without this project gets nothing');
select set_config('request.jwt.claims', '{"sub":"33440000-0000-0000-0000-0000000000a3","role":"authenticated"}', true);
select is(get_project_billing('33440000-0000-0000-0000-0000000000d1'), null, 'another organisation gets nothing');
select * from finish();
rollback;
