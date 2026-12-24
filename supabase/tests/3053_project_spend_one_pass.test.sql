-- 3053: the one-pass money reads equal the per-purchase functions they replaced.
begin;
create extension if not exists pgtap;
select plan(8);

insert into organizations (id, name, default_currency) values
  ('30530000-0000-0000-0000-00000000000a', '3053 org', 'IDR'), ('30530000-0000-0000-0000-00000000000b', '3053 other', 'IDR');
insert into auth.users (id, email) values
  ('30530000-0000-0000-0000-0000000000a1', '3053-admin@example.test'), ('30530000-0000-0000-0000-0000000000b1', '3053-other@example.test');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('30530000-0000-0000-0000-0000000000a1', '30530000-0000-0000-0000-00000000000a', 'A Admin', '3053-admin@example.test', 'Admin', 'active'),
  ('30530000-0000-0000-0000-0000000000b1', '30530000-0000-0000-0000-00000000000b', 'B Admin', '3053-other@example.test', 'Admin', 'active');
insert into projects (id, org_id, name, status, currency) values
  ('30530000-0000-0000-0000-0000000000d1', '30530000-0000-0000-0000-00000000000a', 'Known', 'Ongoing Project', 'IDR'),
  ('30530000-0000-0000-0000-0000000000d2', '30530000-0000-0000-0000-00000000000a', 'Unknown', 'Ongoing Project', 'IDR');

-- Source rows only: this file proves reads, not each record's create path.
set local session_replication_role = replica;
insert into procurements (id, org_id, title, project_id, requested_by_id, status, total_value, currency, budget_category)
select ('30530000-0000-0000-0000-0000000006' || n)::uuid, '30530000-0000-0000-0000-00000000000a', t, ('30530000-0000-0000-0000-0000000000' || d)::uuid,
       '30530000-0000-0000-0000-0000000000a1', 'Paid', 1000, cur, cat::budget_category
  from (values ('01', 'no invoice',              'd1', 'IDR', 'Labor'),
               ('02', 'tax on top, withheld',    'd1', 'IDR', 'Vehicle'),
               ('03', 'tax inside, part paid',   'd1', 'IDR', 'Vehicle'),
               ('04', 'costed as stock',         'd1', 'IDR', 'Materials'),
               ('05', 'received before the date','d1', 'IDR', 'Materials'),
               ('06', 'purchase in USD',         'd2', 'USD', 'Labor'),
               ('07', 'payment in USD',          'd2', 'IDR', 'Vehicle'),
               ('08', 'invoice in USD',          'd2', 'IDR', 'Equipment'),
               ('09', 'no category',             'd2', 'IDR', null)) x(n, t, d, cur, cat);
insert into payments (id, org_id, procurement_id, status, amount, currency)
select gen_random_uuid(), '30530000-0000-0000-0000-00000000000a', ('30530000-0000-0000-0000-0000000006' || n)::uuid, 'Paid', a, cur
  from (values ('01', 100, 'IDR'), ('02', 1090, 'IDR'), ('03', 55.5, 'IDR'), ('04', 999, 'IDR'), ('05', 40, 'IDR'),
               ('06', 10, 'USD'), ('07', 10, 'USD'), ('08', 10, 'IDR'), ('09', 70, 'IDR')) x(n, a, cur);
insert into procurement_invoices (id, org_id, procurement_id, vi_number, invoice_date, status, amount, tax_treatment, tax_amount, withheld_amount, currency)
select gen_random_uuid(), '30530000-0000-0000-0000-00000000000a', ('30530000-0000-0000-0000-0000000006' || n)::uuid, 'VI-' || n, '2026-11-16', 'Received', a, tr, tax, w, cur
  from (values ('02', 1000, 'exclusive', 110, 20, 'IDR'), ('03', 111, 'inclusive', 11, 0, 'IDR'), ('08', 10, 'exclusive', 0, 0, 'USD')) x(n, a, tr, tax, w, cur);
insert into stock_issue_cost_settings (org_id, effective_on) values ('30530000-0000-0000-0000-00000000000a', '2026-11-10');
insert into stock_documents (id, org_id, number, kind, status, warehouse_id, procurement_id, occurred_on, created_by, posted_by, posted_at)
select gen_random_uuid(), '30530000-0000-0000-0000-00000000000a', 'SR-' || n, 'receive', 'Posted', gen_random_uuid(),
       ('30530000-0000-0000-0000-0000000006' || n)::uuid, d::date, '30530000-0000-0000-0000-0000000000a1',
       '30530000-0000-0000-0000-0000000000a1', now()
  from (values ('04', '2026-11-16'), ('05', '2026-11-01')) x(n, d);
set local session_replication_role = origin;

select set_config('request.jwt.claims', '{"sub":"30530000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;

select results_eq($$select purchase_id from purchases_costed_as_stock(array(select id from procurements))$$, $$values ('30530000-0000-0000-0000-000000000604'::uuid)$$,
  'only the purchase received into stock from the start date on is costed as stock');
select set_eq($$select purchase_id from purchases_costed_as_stock(array(select id from procurements))$$, $$select id from procurements p where purchase_costs_as_stock(p.id)$$,
  'the set equals the per-purchase rule');
select results_eq(
  $$select category::text, tagged_to_date from project_finance_actuals('30530000-0000-0000-0000-0000000000d1') where tagged_to_date <> 0 order by 1$$,
  $$values ('Labor', 100::numeric), ('Materials', 40::numeric), ('Vehicle', 1050.00::numeric)$$,
  'tax on top, tax inside, withheld tax, a part payment and no invoice each count before tax');
select set_eq(
  $$select category, tagged_to_date from project_finance_actuals('30530000-0000-0000-0000-0000000000d1') where has_rows$$,
  $$select budget_category, sum(procurement_paid_pre_tax(p)) from procurements p where project_id = '30530000-0000-0000-0000-0000000000d1'
       and not purchase_costs_as_stock(p.id) group by 1$$, 'each category equals the per-purchase amounts added up');
select results_eq(
  $$select category::text, tagged_to_date from project_finance_actuals('30530000-0000-0000-0000-0000000000d2') where has_rows and category is not null order by 1$$,
  $$values ('Equipment', null::numeric), ('Labor', null), ('Vehicle', null)$$,
  'a purchase, payment or invoice in another currency leaves the category unknown, never a partial sum');
select results_eq(
  $$select source_sum from project_finance_actuals('30530000-0000-0000-0000-0000000000d2') where category is null$$, $$values (70::numeric)$$,
  'paid spend with no category is stated on its own row');
select results_eq(
  $$select spent, spent_complete from project_pmo_positions(array['30530000-0000-0000-0000-0000000000d1'::uuid])$$, $$values (1190.00::numeric, true)$$,
  'the budget position counts the same spend');

reset role;
select set_config('request.jwt.claims', '{"sub":"30530000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);
set local role authenticated;
select is_empty($$select 1 from purchases_costed_as_stock(array['30530000-0000-0000-0000-000000000604'::uuid])$$, 'another organisation reads none of these purchases');
reset role;
select * from finish();
rollback;
