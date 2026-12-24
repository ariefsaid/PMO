-- 3070: the delivery read and the open commitment read give the same figures as the per-purchase and per-project readers.
begin;
create extension if not exists pgtap;
select plan(7);

insert into organizations (id, name, default_currency) values
  ('30700000-0000-0000-0000-00000000000a', '3070 org', 'IDR'), ('30700000-0000-0000-0000-00000000000b', '3070 other', 'IDR');
insert into auth.users (id, email) values
  ('30700000-0000-0000-0000-0000000000a1', '3070-admin@example.test'), ('30700000-0000-0000-0000-0000000000a2', '3070-eng@example.test'),
  ('30700000-0000-0000-0000-0000000000b1', '3070-other@example.test');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('30700000-0000-0000-0000-0000000000a1', '30700000-0000-0000-0000-00000000000a', 'A Admin', '3070-admin@example.test', 'Admin', 'active'),
  ('30700000-0000-0000-0000-0000000000a2', '30700000-0000-0000-0000-00000000000a', 'A Engineer', '3070-eng@example.test', 'Engineer', 'active'),
  ('30700000-0000-0000-0000-0000000000b1', '30700000-0000-0000-0000-00000000000b', 'B Admin', '3070-other@example.test', 'Admin', 'active');
insert into projects (id, org_id, name, status, currency) values
  ('30700000-0000-0000-0000-0000000000d1', '30700000-0000-0000-0000-00000000000a', 'One', 'Ongoing Project', 'IDR'),
  ('30700000-0000-0000-0000-0000000000d2', '30700000-0000-0000-0000-00000000000a', 'Two', 'Ongoing Project', 'IDR'),
  ('30700000-0000-0000-0000-0000000000d3', '30700000-0000-0000-0000-00000000000a', 'Three', 'Ongoing Project', 'IDR');

set local session_replication_role = replica;
insert into procurements (id, org_id, title, project_id, requested_by_id, status, total_value, currency, budget_category)
select ('30700000-0000-0000-0000-0000000006' || n)::uuid, '30700000-0000-0000-0000-00000000000a', 'P' || n,
       ('30700000-0000-0000-0000-0000000000' || d)::uuid, '30700000-0000-0000-0000-0000000000a1', st::procurement_status, v, cur, 'Materials'::budget_category
  from (values ('01', 'd1', 'Ordered', 1000, 'IDR'), ('02', 'd1', 'Ordered', 2000, 'IDR'), ('03', 'd3', 'Ordered', 3000, 'USD'),
               ('04', 'd2', 'Ordered', 700, 'IDR'), ('05', 'd1', 'Requested', 900, 'IDR')) x(n, d, st, v, cur);
insert into payments (id, org_id, procurement_id, status, amount, currency)
values (gen_random_uuid(), '30700000-0000-0000-0000-00000000000a', '30700000-0000-0000-0000-000000000602', 'Paid', 500, 'IDR');
insert into budget_versions (id, org_id, project_id, version, name, status, currency)
values ('30700000-0000-0000-0000-0000000005a1', '30700000-0000-0000-0000-00000000000a', '30700000-0000-0000-0000-0000000000d1', 1, 'V1', 'Active', 'IDR');
insert into budget_line_items (org_id, budget_version_id, category, budgeted_amount)
values ('30700000-0000-0000-0000-00000000000a', '30700000-0000-0000-0000-0000000005a1', 'Materials', 100),
       ('30700000-0000-0000-0000-00000000000a', '30700000-0000-0000-0000-0000000005a1', 'Labor', 200);
insert into project_milestones (id, org_id, project_id, name, weight, input_pct) values
  ('30700000-0000-0000-0000-0000000007a1', '30700000-0000-0000-0000-00000000000a', '30700000-0000-0000-0000-0000000000d1', 'Set', 2, 40),
  ('30700000-0000-0000-0000-0000000007a2', '30700000-0000-0000-0000-00000000000a', '30700000-0000-0000-0000-0000000000d1', 'Counted', 1, null);
insert into tasks (org_id, project_id, name, status, milestone_id, created_by)
select '30700000-0000-0000-0000-00000000000a', '30700000-0000-0000-0000-0000000000d1', 'T' || n, st::task_status,
       '30700000-0000-0000-0000-0000000007a2', '30700000-0000-0000-0000-0000000000a1'
  from (values (1, 'Done'), (2, 'To Do')) x(n, st);
set local session_replication_role = origin;

select set_config('request.jwt.claims', '{"sub":"30700000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;

select results_eq($$select o.procurement_id, o.amount from procurement_open_commitments(array(select id from procurements)) o order by 1$$,
  $$select p.id, procurement_open_commitment(p) from procurements p order by 1$$,
  'the open commitment of many purchases equals the per-purchase figure');
select results_eq($$select procurement_id::text, amount from procurement_open_commitments(array(select id from procurements)) order by 1$$,
  $$values ('30700000-0000-0000-0000-000000000601', 1000::numeric), ('30700000-0000-0000-0000-000000000602', 1500::numeric),
           ('30700000-0000-0000-0000-000000000603', 3000::numeric), ('30700000-0000-0000-0000-000000000604', 700::numeric),
           ('30700000-0000-0000-0000-000000000605', 900::numeric)$$,
  'the figures are the unpaid part of each purchase');
select results_eq($$select project_id::text, round(delivery_pct, 2), committed_spend, budget from get_projects_delivery(array(select id from projects)) order by 1$$,
  $$values ('30700000-0000-0000-0000-0000000000d1', 43.33::numeric, 2500::numeric, 300::numeric),
           ('30700000-0000-0000-0000-0000000000d2', null::numeric, 700::numeric, 0::numeric),
           ('30700000-0000-0000-0000-0000000000d3', null::numeric, null::numeric, 0::numeric)$$,
  'an Admin reads progress, commitment and budget per project, and no commitment while a purchase is in another currency');
select results_eq($$select p.id::text, (select c.amount from project_committed_spend(p.id) c where c.is_project_currency) from projects p
                     where p.id <> '30700000-0000-0000-0000-0000000000d3' order by 1$$,
  $$select project_id::text, committed_spend from get_projects_delivery(array(select id from projects)) where committed_spend is not null order by 1$$,
  'the commitment equals the per-project reader');
select results_eq($$select count(*)::int from get_projects_delivery(array(select id from projects))$$, $$values (3)$$, 'one row per requested project');
select set_config('request.jwt.claims', '{"sub":"30700000-0000-0000-0000-0000000000a2","role":"authenticated"}', true);
select results_eq($$select count(*)::int from get_projects_delivery(array['30700000-0000-0000-0000-0000000000d1']::uuid[]) where committed_spend is not null$$,
  $$values (0)$$, 'an Engineer reads no commitment');
select set_config('request.jwt.claims', '{"sub":"30700000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);
select results_eq($$select count(*)::int from get_projects_delivery(array(select id from projects union all select '30700000-0000-0000-0000-0000000000d1'::uuid))$$,
  $$values (0)$$, 'another organisation reads nothing of this one');
select * from finish();
rollback;
