-- 3144_finance_report_one_read.test.sql: #3356. The one read of the Finance report equals the separate reads that it replaces.
-- Isolated organisations, UUID prefix 31440000-....
-- MUTATION: make management_pack_earned_billed SECURITY DEFINER and the caller's-rights case goes red. Take one key out of its
-- answer and every "same answer" case with rows goes red. Return names for all projects and the Finance names case goes red.
begin;
create extension if not exists pgtap;
select plan(31);

-- ── fixtures (table owner) ──
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  ('31440000-0000-0000-0000-00000000000a', 'One Read Org (3144)', 'USD', 'UTC', true),
  ('31440000-0000-0000-0000-00000000000b', 'Other Org (3144)', 'USD', 'UTC', true);
update organizations set discipline_profit_enabled = true
 where id in ('31440000-0000-0000-0000-00000000000a', '31440000-0000-0000-0000-00000000000b');
insert into auth.users (id, email)
select ('31440000-0000-0000-0000-0000000000' || k)::uuid, 'r3144-' || k || '@example.test'
  from unnest(array['a1','a2','a3','a4','a5','a6','a7','a8','b1']) k;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('31440000-0000-0000-0000-0000000000a1', '31440000-0000-0000-0000-00000000000a', 'Admin 3144',      'r3144-a1@example.test', 'Admin',           'active', null),
  ('31440000-0000-0000-0000-0000000000a2', '31440000-0000-0000-0000-00000000000a', 'Executive 3144',  'r3144-a2@example.test', 'Executive',       'active', null),
  ('31440000-0000-0000-0000-0000000000a3', '31440000-0000-0000-0000-00000000000a', 'Finance 3144',    'r3144-a3@example.test', 'Finance',         'active', null),
  ('31440000-0000-0000-0000-0000000000a4', '31440000-0000-0000-0000-00000000000a', 'PM 3144',         'r3144-a4@example.test', 'Project Manager', 'active', 'project_manager'),
  ('31440000-0000-0000-0000-0000000000a5', '31440000-0000-0000-0000-00000000000a', 'Other PM 3144',   'r3144-a5@example.test', 'Project Manager', 'active', 'project_manager'),
  ('31440000-0000-0000-0000-0000000000a6', '31440000-0000-0000-0000-00000000000a', 'Engineer 3144',   'r3144-a6@example.test', 'Engineer',        'active', null),
  ('31440000-0000-0000-0000-0000000000a7', '31440000-0000-0000-0000-00000000000a', 'Field user 3144', 'r3144-a7@example.test', 'Engineer',        'active', 'field_user'),
  ('31440000-0000-0000-0000-0000000000a8', '31440000-0000-0000-0000-00000000000a', 'Left 3144',       'r3144-a8@example.test', 'Finance',         'disabled', null),
  ('31440000-0000-0000-0000-0000000000b1', '31440000-0000-0000-0000-00000000000b', 'Foreign 3144',    'r3144-b1@example.test', 'Finance',         'active', null);
-- c1 has progress, an invoice and a cost. c2 has a work order without progress. c3 has no work order. c9 is another organisation's.
insert into projects (id, org_id, name, status, currency, project_manager_id) values
  ('31440000-0000-0000-0000-0000000000c1', '31440000-0000-0000-0000-00000000000a', 'Harbour 3144', 'Ongoing Project', 'USD', '31440000-0000-0000-0000-0000000000a4'),
  ('31440000-0000-0000-0000-0000000000c2', '31440000-0000-0000-0000-00000000000a', 'Bridge 3144',  'Ongoing Project', 'USD', '31440000-0000-0000-0000-0000000000a5'),
  ('31440000-0000-0000-0000-0000000000c3', '31440000-0000-0000-0000-00000000000a', 'Quarry 3144',  'Ongoing Project', 'USD', '31440000-0000-0000-0000-0000000000a4'),
  ('31440000-0000-0000-0000-0000000000c9', '31440000-0000-0000-0000-00000000000b', 'Foreign 3144', 'Ongoing Project', 'USD', null);
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('31440000-0000-0000-0000-0000000000e1', '31440000-0000-0000-0000-00000000000a', '31440000-0000-0000-0000-0000000000c1', 'Quay', 'Issued', 10000, 'exclusive', 0),
  ('31440000-0000-0000-0000-0000000000e2', '31440000-0000-0000-0000-00000000000a', '31440000-0000-0000-0000-0000000000c2', 'Deck', 'Issued', 5000, 'exclusive', 0),
  ('31440000-0000-0000-0000-0000000000e9', '31440000-0000-0000-0000-00000000000b', '31440000-0000-0000-0000-0000000000c9', 'Away', 'Issued', 700, 'exclusive', 0);
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) values
  ('31440000-0000-0000-0000-0000000000f1', '31440000-0000-0000-0000-00000000000a', '31440000-0000-0000-0000-0000000000c1', 'L1', 'Line', 'm', 1000, 10);
insert into work_order_lines (id, org_id, work_order_id, boq_item_id, quantity) values
  ('31440000-0000-0000-0000-000000000011', '31440000-0000-0000-0000-00000000000a', '31440000-0000-0000-0000-0000000000e1', '31440000-0000-0000-0000-0000000000f1', 100);
insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, status, author_id, validated_by, validated_at) values
  ('31440000-0000-0000-0000-000000000101', '31440000-0000-0000-0000-00000000000a', '31440000-0000-0000-0000-0000000000c1', '31440000-0000-0000-0000-0000000000e1', '2026-03-01', 'validated', '31440000-0000-0000-0000-0000000000a6', '31440000-0000-0000-0000-0000000000a3', now());
insert into dsr_progress_lines (id, org_id, report_id, position, work_order_line_id, quantity, unit, frozen_rate, frozen_rate_source, frozen_amount, frozen_at) values
  ('31440000-0000-0000-0000-000000000201', '31440000-0000-0000-0000-00000000000a', '31440000-0000-0000-0000-000000000101', 1, '31440000-0000-0000-0000-000000000011', 10, 'm', 10, 'contract', 100.00, now());
insert into sales_invoices (id, org_id, project_id, work_order_id, si_number, invoice_date, amount, tax_treatment, tax_amount, status) values
  ('31440000-0000-0000-0000-000000000301', '31440000-0000-0000-0000-00000000000a', '31440000-0000-0000-0000-0000000000c1', '31440000-0000-0000-0000-0000000000e1', 'R3144-1', '2026-03-05', 60.00, 'exclusive', 0, 'Unpaid');
insert into budget_versions (id, org_id, project_id, version, name, status, currency) values
  ('31440000-0000-0000-0000-000000000501', '31440000-0000-0000-0000-00000000000a', '31440000-0000-0000-0000-0000000000c1', 1, 'v1', 'Draft', 'USD');
insert into budget_line_items (org_id, budget_version_id, category, budgeted_amount) values
  ('31440000-0000-0000-0000-00000000000a', '31440000-0000-0000-0000-000000000501', 'Labor', 1000);
update budget_versions set status = 'Active' where id = '31440000-0000-0000-0000-000000000501';
insert into procurements (id, org_id, title, status, total_value, project_id, currency, budget_category, requested_by_id) values
  ('31440000-0000-0000-0000-000000000601', '31440000-0000-0000-0000-00000000000a', 'Piles 3144', 'Ordered', 80, '31440000-0000-0000-0000-0000000000c1', 'USD', 'Labor', '31440000-0000-0000-0000-0000000000a4');
insert into payments (id, org_id, procurement_id, status, date, amount, currency) values
  ('31440000-0000-0000-0000-000000000701', '31440000-0000-0000-0000-00000000000a', '31440000-0000-0000-0000-000000000601', 'Paid', '2026-03-10', 80, 'USD');

-- The separate reads, as the report made them before #3356. A refusal is kept as its code.
create function pg_temp.separate_reads() returns jsonb language plpgsql as $$
declare v_ids uuid[]; v_earned jsonb; v_names jsonb;
begin
  select coalesce(jsonb_agg(to_jsonb(e) order by e.project_id, e.currency), '[]'::jsonb), coalesce(array_agg(distinct e.project_id), '{}'::uuid[])
    into v_earned, v_ids from public.management_pack_earned() e;
  select coalesce(jsonb_object_agg(p.id::text, p.name), '{}'::jsonb) into v_names
    from public.projects p where p.archived_at is null and p.id = any (v_ids);
  return jsonb_build_object('earned', v_earned, 'projects', v_names, 'sources', public.get_projects_plan_actual_sources(v_ids));
exception when others then return jsonb_build_object('refused', sqlstate);
end $$;
create function pg_temp.one_read() returns jsonb language plpgsql as $$
begin return public.management_pack_earned_billed();
exception when others then return jsonb_build_object('refused', sqlstate);
end $$;

create temp table seen (who text primary key, uid text, separate jsonb, one jsonb);
grant all on seen to authenticated;
set local role authenticated;
do $$
declare a record;
begin
  for a in select * from (values ('Admin','a1'), ('Executive','a2'), ('Finance','a3'), ('Project Manager','a4'), ('Other Project Manager','a5'),
                                 ('Engineer','a6'), ('Field user','a7'), ('Disabled Finance','a8'), ('Other organisation','b1')) x(who, k) loop
    perform set_config('request.jwt.claims', json_build_object('sub', '31440000-0000-0000-0000-0000000000' || a.k, 'role', 'authenticated')::text, true);
    insert into seen values (a.who, a.k, pg_temp.separate_reads(), pg_temp.one_read());
  end loop;
end $$;

-- ── the same answer for every role: rows, names, sources, or the refusal (9) ──
select is(one, separate, who || ': the one read is the same answer as the separate reads') from seen order by uid;

-- ── the same totals, for each role that may open the report (4 x 3 roles) ──
select is((select sum((e ->> 'earned')::numeric) from jsonb_array_elements(one -> 'earned') e), 100.00::numeric, who || ': earned total')
  from seen where who in ('Admin', 'Executive', 'Finance') order by uid;
select is(
  (select sum((b ->> 'invoiced')::numeric) from jsonb_each(one -> 'sources') s, jsonb_array_elements(s.value -> 'billing' -> 'data') b),
  60.00::numeric, who || ': billed total')
  from seen where who in ('Admin', 'Executive', 'Finance') order by uid;
select ok(
  (select count(*) > 0 from jsonb_each(one -> 'sources') s, jsonb_array_elements(s.value -> 'money' -> 'data') m), who || ': the cost lines are there')
  from seen where who in ('Admin', 'Executive', 'Finance') order by uid;
select is(
  (select sum((m ->> 'amount')::numeric) from jsonb_each(one -> 'sources') s, jsonb_array_elements(s.value -> 'money' -> 'data') m),
  (select sum((m ->> 'amount')::numeric) from jsonb_each(separate -> 'sources') s, jsonb_array_elements(s.value -> 'money' -> 'data') m),
  who || ': cost total')
  from seen where who in ('Admin', 'Executive', 'Finance') order by uid;

-- ── who sees what ──
select is((select one -> 'projects' from seen where who = 'Finance'),
  '{"31440000-0000-0000-0000-0000000000c1": "Harbour 3144", "31440000-0000-0000-0000-0000000000c2": "Bridge 3144"}'::jsonb,
  'Finance: the names of the projects with earned rows, and no other project');
select is((select one -> 'projects' from seen where who = 'Project Manager'), '{"31440000-0000-0000-0000-0000000000c1": "Harbour 3144"}'::jsonb,
  'a Project Manager gets the project that this person manages only');
select is((select one from seen where who = 'Engineer'), '{"earned": [], "projects": {}, "sources": {}}'::jsonb,
  'an Engineer gets no amount, no name and no source');
select ok((select one ? 'refused' or one -> 'earned' = '[]'::jsonb from seen where who = 'Field user'), 'a field user gets no amount');
select is((select one from seen where who = 'Disabled Finance'), '{"refused": "42501"}'::jsonb, 'a person who left is refused');
select is((select one -> 'projects' from seen where who = 'Other organisation'), '{"31440000-0000-0000-0000-0000000000c9": "Foreign 3144"}'::jsonb,
  'a member of another organisation reads that organisation''s own project only');
select ok((select one::text not like '%Harbour 3144%' and one::text not like '%31440000-0000-0000-0000-0000000000c1%' from seen where who = 'Other organisation'),
  'a member of another organisation reads nothing of the first organisation');

-- ── the setting off, the grant and the rights ──
reset role;
update organizations set discipline_profit_enabled = false where id = '31440000-0000-0000-0000-00000000000a';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"31440000-0000-0000-0000-0000000000a3","role":"authenticated"}', true);
select is(public.management_pack_earned_billed()::jsonb, '{"earned": [], "projects": {}, "sources": {}}'::jsonb, 'the setting is off: the read is empty');
reset role;
select ok(not has_function_privilege('anon', 'public.management_pack_earned_billed()', 'execute'), 'a person who is not signed in cannot call it');
select is((select prosecdef from pg_proc where oid = 'public.management_pack_earned_billed()'::regprocedure), false, 'it runs with the caller''s rights');

select * from finish();
rollback;
