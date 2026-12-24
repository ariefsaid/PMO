-- 3071: the organisation-wide billing plan read returns the same orders as before, for the same callers.
begin;
create extension if not exists pgtap;
select plan(5);

insert into organizations (id, name, default_currency) values
  ('30710000-0000-0000-0000-00000000000a', '3071 org', 'IDR'), ('30710000-0000-0000-0000-00000000000b', '3071 other', 'IDR');
insert into auth.users (id, email) values
  ('30710000-0000-0000-0000-0000000000a1', '3071-admin@example.test'), ('30710000-0000-0000-0000-0000000000a2', '3071-eng@example.test'),
  ('30710000-0000-0000-0000-0000000000b1', '3071-other@example.test');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('30710000-0000-0000-0000-0000000000a1', '30710000-0000-0000-0000-00000000000a', 'A Admin', '3071-admin@example.test', 'Admin', 'active'),
  ('30710000-0000-0000-0000-0000000000a2', '30710000-0000-0000-0000-00000000000a', 'A Engineer', '3071-eng@example.test', 'Engineer', 'active'),
  ('30710000-0000-0000-0000-0000000000b1', '30710000-0000-0000-0000-00000000000b', 'B Admin', '3071-other@example.test', 'Admin', 'active');
insert into projects (id, org_id, name, status, currency) values
  ('30710000-0000-0000-0000-0000000000d1', '30710000-0000-0000-0000-00000000000a', 'One', 'Ongoing Project', 'IDR');

set local session_replication_role = replica;
insert into work_orders (id, org_id, project_id, title, wo_number, status, order_value, currency, tax_treatment, tax_amount)
select ('30710000-0000-0000-0000-0000000008' || n)::uuid, '30710000-0000-0000-0000-00000000000a', '30710000-0000-0000-0000-0000000000d1',
       'WO' || n, 'W-' || n, st::work_order_status, v, 'IDR', 'exclusive', 0
  from (values ('01', 'Issued', 1000), ('02', 'Issued', 2000), ('03', 'Draft', 3000), ('04', 'Closed', 4000)) x(n, st, v);
insert into sales_invoices (org_id, project_id, work_order_id, status, amount, currency, tax_treatment, tax_amount)
values ('30710000-0000-0000-0000-00000000000a', '30710000-0000-0000-0000-0000000000d1', '30710000-0000-0000-0000-000000000802', 'Unpaid', 400, 'IDR', 'exclusive', 0);
set local session_replication_role = origin;

select set_config('request.jwt.claims', '{"sub":"30710000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;

select results_eq($$select kind, work_order_id::text, value from billing_plan_candidates(null, null) order by value desc$$,
  $$values ('order', '30710000-0000-0000-0000-000000000804', 4000::numeric), ('order', '30710000-0000-0000-0000-000000000801', 1000::numeric)$$,
  'an issued or closed order with nothing billed is a candidate for its whole value, an order that has a billed line or is a draft is not');
select results_eq($$select work_order_id::text from billing_plan_candidates('30710000-0000-0000-0000-0000000000d1', '30710000-0000-0000-0000-000000000801')$$,
  $$values ('30710000-0000-0000-0000-000000000801')$$, 'one order can be asked for');
select results_eq($$select count(*)::int from billing_plan_candidates('30710000-0000-0000-0000-0000000000d1', null)$$, $$values (2)$$, 'one project can be asked for');
select set_config('request.jwt.claims', '{"sub":"30710000-0000-0000-0000-0000000000a2","role":"authenticated"}', true);
select results_eq($$select count(*)::int from billing_plan_candidates(null, null)$$, $$values (0)$$, 'an Engineer reads no candidates');
select set_config('request.jwt.claims', '{"sub":"30710000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);
select results_eq($$select count(*)::int from billing_plan_candidates(null, null)$$, $$values (0)$$, 'another organisation reads none of these orders');
select * from finish();
rollback;
