-- 3074: the material cost of many projects, read as one set, gives the same rows and the same spend as reading each project.
-- Migration under test: 3074_stock_cost_one_set_read.sql.
begin;
create extension if not exists pgtap;
select plan(16);

insert into organizations (id, name, default_currency, built_in_roles_enabled) values
  ('30740000-0000-0000-0000-000000000001', '3074 org', 'IDR', true);
insert into auth.users (id, email) values
  ('30740000-0000-0000-0000-0000000000a1', '3074-admin@example.test'),
  ('30740000-0000-0000-0000-0000000000a2', '3074-pm@example.test'),
  ('30740000-0000-0000-0000-0000000000a3', '3074-light@example.test'),
  ('30740000-0000-0000-0000-0000000000a4', '3074-eng@example.test');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('30740000-0000-0000-0000-0000000000a1', '30740000-0000-0000-0000-000000000001', 'Admin', '3074-admin@example.test', 'Admin', 'active', null),
  ('30740000-0000-0000-0000-0000000000a2', '30740000-0000-0000-0000-000000000001', 'Manager', '3074-pm@example.test', 'Project Manager', 'active', null),
  ('30740000-0000-0000-0000-0000000000a3', '30740000-0000-0000-0000-000000000001', 'Field', '3074-light@example.test', 'Engineer', 'active', 'field_user'),
  ('30740000-0000-0000-0000-0000000000a4', '30740000-0000-0000-0000-000000000001', 'Engineer', '3074-eng@example.test', 'Engineer', 'active', null);
insert into projects (id, org_id, name, status, currency, project_manager_id) values
  ('30740000-0000-0000-0000-0000000000e1', '30740000-0000-0000-0000-000000000001', 'Own', 'Ongoing Project', 'IDR', '30740000-0000-0000-0000-0000000000a2'),
  ('30740000-0000-0000-0000-0000000000e2', '30740000-0000-0000-0000-000000000001', 'Other', 'Ongoing Project', 'IDR', '30740000-0000-0000-0000-0000000000a1'),
  ('30740000-0000-0000-0000-0000000000e3', '30740000-0000-0000-0000-000000000001', 'Nothing issued', 'Ongoing Project', 'IDR', '30740000-0000-0000-0000-0000000000a2'),
  ('30740000-0000-0000-0000-0000000000e4', '30740000-0000-0000-0000-000000000001', 'Dollar', 'Ongoing Project', 'USD', '30740000-0000-0000-0000-0000000000a2');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('30740000-0000-0000-0000-0000000000f1', '30740000-0000-0000-0000-000000000001', '30740000-0000-0000-0000-0000000000e1', 'WO own', 'Issued', 100, 'exclusive', 0),
  ('30740000-0000-0000-0000-0000000000f2', '30740000-0000-0000-0000-000000000001', '30740000-0000-0000-0000-0000000000e2', 'WO other', 'Issued', 100, 'exclusive', 0);
insert into stock_issue_cost_settings (org_id, effective_on) values ('30740000-0000-0000-0000-000000000001', current_date - 30);

set local session_replication_role = replica;
-- k, kind, status, project, work order, days ago
create temp table docs (n int, kind text, st text, pid uuid, wid uuid, ago int, val numeric);
insert into docs values
  (1, 'issue',  'Posted', '30740000-0000-0000-0000-0000000000e1', null, 3, -1000),
  (2, 'return', 'Posted', '30740000-0000-0000-0000-0000000000e1', null, 2, 300),
  (3, 'issue',  'Posted', '30740000-0000-0000-0000-0000000000e2', null, 3, -5000),
  (4, 'count',  'Posted', null, '30740000-0000-0000-0000-0000000000f1', 2, -70),
  (5, 'count',  'Posted', null, '30740000-0000-0000-0000-0000000000f2', 2, -9),
  (6, 'issue',  'Draft',  '30740000-0000-0000-0000-0000000000e1', null, 1, -111),
  (7, 'issue',  'Posted', '30740000-0000-0000-0000-0000000000e1', null, 60, -222),
  (8, 'issue',  'Posted', '30740000-0000-0000-0000-0000000000e4', null, 3, -44),
  (9, 'receive', 'Posted', null, '30740000-0000-0000-0000-0000000000f1', 3, -33),
  (10, 'issue', 'Posted', '30740000-0000-0000-0000-0000000000e1', '30740000-0000-0000-0000-0000000000f1', 4, -500);
insert into stock_documents (id, org_id, number, kind, status, warehouse_id, occurred_on, created_by, project_id, work_order_id, posted_at, posted_by)
select ('30740000-0000-0000-0000-00000000d0' || lpad(n::text, 2, '0'))::uuid, '30740000-0000-0000-0000-000000000001', 'D' || n, kind, st, gen_random_uuid(),
       current_date - ago, '30740000-0000-0000-0000-0000000000a1', pid, wid, case when st = 'Posted' then now() end, case when st = 'Posted' then '30740000-0000-0000-0000-0000000000a1'::uuid end
  from docs;
insert into stock_ledger (org_id, document_id, line_id, item_id, warehouse_id, kind, qty_delta, value_delta, qty_after, value_after, occurred_on, posted_by)
select '30740000-0000-0000-0000-000000000001', ('30740000-0000-0000-0000-00000000d0' || lpad(n::text, 2, '0'))::uuid, gen_random_uuid(), gen_random_uuid(), gen_random_uuid(),
       kind, sign(val), val, 1, 1, current_date - ago, '30740000-0000-0000-0000-0000000000a1'
  from docs where st = 'Posted';
set local session_replication_role = origin;

create temp table all_projects as select array_agg(id order by id) ids from projects where org_id = '30740000-0000-0000-0000-000000000001';
grant select on all_projects to authenticated;
-- The rows of reading each project on its own, as before.
create function pg_temp.one_by_one() returns table(project_id uuid, record_id uuid, work_order_id uuid, discipline_id uuid, occurred_on date, reference text, currency text, amount numeric)
  language sql stable as $$
  select p.id, s.record_id, s.work_order_id, s.discipline_id, s.occurred_on, s.reference, s.currency, s.amount
    from (select unnest(ids) id from all_projects) p cross join lateral public.stock_issue_cost_lines(p.id) s $$;
grant execute on function pg_temp.one_by_one() to authenticated;

select set_config('request.jwt.claims', '{"sub":"30740000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
select set_eq($$select * from stock_issue_cost_lines_set((select ids from all_projects))$$, $$select * from pg_temp.one_by_one()$$,
  'an Admin gets the same rows from one set read as from reading each project');
select ok((select count(*) from stock_issue_cost_lines_set((select ids from all_projects))) >= 6, 'the rows are not empty, so the comparison means something');
select is((select count(*)::int from stock_issue_cost_lines_set((select ids from all_projects)) where project_id = '30740000-0000-0000-0000-0000000000e3'), 0,
  'a project with no stock documents has no rows');
select is((select count(*)::int from stock_issue_cost_lines_set((select ids from all_projects)) where record_id in
  ('30740000-0000-0000-0000-00000000d006', '30740000-0000-0000-0000-00000000d007', '30740000-0000-0000-0000-00000000d009')), 0,
  'a draft, a document before the start date and a receipt are not costed');
select is((select amount from stock_issue_cost_lines_set((select ids from all_projects)) where record_id = '30740000-0000-0000-0000-00000000d008'), null::numeric,
  'a project in another currency than the organisation has an unknown amount');

select set_config('request.jwt.claims', '{"sub":"30740000-0000-0000-0000-0000000000a2","role":"authenticated"}', true);
select set_eq($$select * from stock_issue_cost_lines_set((select ids from all_projects))$$, $$select * from pg_temp.one_by_one()$$,
  'a Project Manager gets the same rows as reading each project');
select is((select count(*)::int from stock_issue_cost_lines_set((select ids from all_projects)) where project_id = '30740000-0000-0000-0000-0000000000e2'), 0,
  'a Project Manager gets no rows of a project outside the money scope');
select ok((select count(*) from stock_issue_cost_lines_set((select ids from all_projects))) > 0, 'a Project Manager still gets the rows of the own projects');
select throws_ok($$select * from stock_issue_cost_lines_core_set((select ids from all_projects))$$, '42501', null, 'a signed-in client cannot call the unscoped read');

select set_config('request.jwt.claims', '{"sub":"30740000-0000-0000-0000-0000000000a3","role":"authenticated"}', true);
select throws_ok($$select * from stock_issue_cost_lines_set((select ids from all_projects))$$, '42501', null, 'a light account is refused');
select set_config('request.jwt.claims', '{"sub":"30740000-0000-0000-0000-0000000000a4","role":"authenticated"}', true);
select throws_ok($$select * from stock_issue_cost_lines_set((select ids from all_projects))$$, '42501', null, 'an Engineer is refused');

-- The project spend read answers an Engineer and a light account with no rows, as before. It must not pass on the refusal of the set read.
select is_empty($$select * from project_pmo_positions((select ids from all_projects))$$, 'an Engineer still gets an empty project spend, not an error');
select is_empty($$select * from project_pmo_positions(null)$$, 'the same without a project list');
select set_config('request.jwt.claims', '{"sub":"30740000-0000-0000-0000-0000000000a3","role":"authenticated"}', true);
select is_empty($$select * from project_pmo_positions((select ids from all_projects))$$, 'a light account still gets an empty project spend');

-- The spend of the project list read: the issued materials of each project, as the per-project reads add them.
select set_config('request.jwt.claims', '{"sub":"30740000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
select results_eq($$select project_id, spent from project_pmo_positions((select ids from all_projects)) order by project_id$$,
  $$select p.id, case when bool_or(s.record_id is not null and (s.amount is null or s.currency is distinct from p.currency)) then null else coalesce(sum(s.amount), 0) end
      from projects p left join pg_temp.one_by_one() s on s.project_id = p.id
     where p.org_id = '30740000-0000-0000-0000-000000000001' group by p.id order by p.id$$,
  'the spend of every project is the sum of its stock cost rows');
reset role;
select ok(not has_function_privilege('anon', 'public.stock_issue_cost_lines_set(uuid[])', 'execute')
      and not has_function_privilege('authenticated', 'public.stock_issue_cost_lines_core_set(uuid[])', 'execute')
      and has_function_privilege('authenticated', 'public.stock_issue_cost_lines_scoped_set(uuid[])', 'execute'),
  'the grants follow the per-project reads');
select * from finish();
rollback;
