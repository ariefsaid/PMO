-- 3063: the spend and commitment of many projects are added up in one pass, with the figures of the one-project functions.
-- MUTATION NOTES: restore the 3054 bodies (rollback file) ..... the two time-limit rows go red
--   drop 'count' from the stock kinds, or the work order join .. 'every project shows ...' goes red
begin;
create extension if not exists pgtap;
select plan(5);

insert into organizations (id, name, default_currency) values ('30630000-0000-0000-0000-00000000000a', '3063 A', 'IDR');
insert into auth.users (id, email) values ('30630000-0000-0000-0000-0000000000a1', '3063-a@example.test');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('30630000-0000-0000-0000-0000000000a1', '30630000-0000-0000-0000-00000000000a', 'A Admin', '3063-a@example.test', 'Admin', 'active');
set local session_replication_role = replica;
insert into projects (id, org_id, name, status, currency, pmo_project_number)
  select ('30630000-0000-0000-0001-' || lpad(g::text, 12, '0'))::uuid, '30630000-0000-0000-0000-00000000000a', 'P' || g, 'Ongoing Project', 'IDR', 'P' || g
    from generate_series(1, 1500) g;
insert into procurements (id, org_id, title, status, total_value, currency, project_id)
  select ('30630000-0000-0000-0002-' || lpad(g::text, 12, '0'))::uuid, '30630000-0000-0000-0000-00000000000a', 'B' || g,
         (array['Ordered','Paid','Paid','Vendor Invoiced'])[1 + g % 4]::procurement_status, 100 * g, 'IDR',
         ('30630000-0000-0000-0001-' || lpad((1 + g % 1490)::text, 12, '0'))::uuid
    from generate_series(1, 6000) g;
insert into payments (org_id, procurement_id, amount, currency, status)
  select org_id, id, total_value, 'IDR', 'Paid' from procurements where org_id = '30630000-0000-0000-0000-00000000000a' and status = 'Paid';
insert into procurement_invoices (org_id, procurement_id, amount, currency, status, tax_treatment, tax_amount)
  select org_id, id, total_value, 'IDR', 'Received', 'exclusive', round(total_value * 0.11, 2) from procurements
   where org_id = '30630000-0000-0000-0000-00000000000a' and status in ('Paid', 'Vendor Invoiced');
insert into budget_versions (id, org_id, project_id, version, name, status, currency)
  select ('30630000-0000-0000-0003-' || right(id::text, 12))::uuid, org_id, id, 1, 'V1', 'Active', 'IDR' from projects
   where org_id = '30630000-0000-0000-0000-00000000000a' and right(id::text, 1) <> '9';
insert into budget_line_items (org_id, budget_version_id, category, budgeted_amount)
  select org_id, id, 'Materials', 500000 from budget_versions where org_id = '30630000-0000-0000-0000-00000000000a';
-- issued materials: an issue, a return, a count booked to a work order, a draft that costs nothing
insert into stock_issue_cost_settings (org_id, effective_on) values ('30630000-0000-0000-0000-00000000000a', current_date - 30);
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency) values
  ('30630000-0000-0000-0000-0000000000c1', '30630000-0000-0000-0000-00000000000a', '30630000-0000-0000-0001-000000001493', 'WO-1', 'WO', 'Issued', 1, 'exclusive', 0, 'IDR');
insert into stock_documents (id, org_id, number, kind, status, warehouse_id, occurred_on, created_by, project_id, work_order_id, posted_at, posted_by)
  select ('30630000-0000-0000-0004-' || lpad(n::text, 12, '0'))::uuid, '30630000-0000-0000-0000-00000000000a', 'S' || n, kind, status, gen_random_uuid(), current_date,
         '30630000-0000-0000-0000-0000000000a1', project, wo, case when status = 'Posted' then now() end,
         case when status = 'Posted' then '30630000-0000-0000-0000-0000000000a1'::uuid end
    from (values (1, 'issue', 'Posted', '30630000-0000-0000-0001-000000001491'::uuid, null::uuid),
                 (2, 'return', 'Posted', '30630000-0000-0000-0001-000000001492', null),
                 (3, 'count', 'Posted', null, '30630000-0000-0000-0000-0000000000c1'),
                 (4, 'issue', 'Draft', '30630000-0000-0000-0001-000000001494', null)) v(n, kind, status, project, wo);
insert into stock_ledger (org_id, document_id, line_id, item_id, warehouse_id, kind, qty_delta, value_delta, qty_after, value_after, occurred_on, posted_by)
  select org_id, id, gen_random_uuid(), gen_random_uuid(), warehouse_id, kind, case kind when 'return' then 1 else -1 end, case kind when 'issue' then -500 when 'return' then 200 else -70 end,
         1, 1, occurred_on, created_by from stock_documents where org_id = '30630000-0000-0000-0000-00000000000a' and status = 'Posted';
set local session_replication_role = origin;
analyze projects; analyze procurements; analyze payments; analyze procurement_invoices; analyze budget_versions; analyze budget_line_items;

select set_config('request.jwt.claims', '{"sub":"30630000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
-- The plan a pooled connection keeps after its fifth call.
set local plan_cache_mode = force_generic_plan;
set local statement_timeout = '4s';
select lives_ok($$create temp table seen as select * from public.project_pmo_positions(null)$$,
  'the spend of 1,500 projects and 6,000 purchases is read inside the time limit with the kept plan');
select lives_ok($$create temp table budgets as select * from public.project_budget_positions(null)$$,
  'the budget positions of 1,500 projects are read inside the time limit with the kept plan');
set local statement_timeout = 0;

select is((select count(*) from seen), 1500::bigint, 'every project answers once, with or without purchases');
select is_empty($$
  select s.project_id, s.spent, o.amount, s.committed, c.amount
    from seen s
    cross join lateral public.project_pmo_spent_position(s.project_id) o
    cross join lateral public.project_pmo_commitment_position(s.project_id) c
   where right(s.project_id::text, 4)::int in (1, 2, 3, 4, 50, 1490, 1491, 1492, 1493, 1494, 1500)
     and (s.spent is distinct from o.amount or s.committed is distinct from c.amount)$$,
  'every project shows the spend and commitment the one-project functions give, issued materials included');
select results_eq($$select right(project_id::text, 4), spent from seen where right(project_id::text, 4) between '1491' and '1495' order by 1$$,
  $$values ('1491', 500::numeric), ('1492', -200), ('1493', 70), ('1494', 0), ('1495', 0)$$,
  'an issue, a return and a count each reach their project, and a draft costs nothing');
select * from finish();
rollback;
