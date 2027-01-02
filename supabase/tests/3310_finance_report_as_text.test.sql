-- 3310_finance_report_as_text.test.sql: the Finance report read is assembled as text, and its answer does not change.
-- The old body (3144) is made again here as a temporary function, and both answer each role in both organisations.
-- Isolated organisations, UUID prefix 33100000-....
-- MUTATION: return a project without its sources, order the earned rows otherwise, or leave out the '{}' of an empty read, and 'same answer' goes red.
-- Make it SECURITY DEFINER and 'rights' goes red. Make it return jsonb and 'type' goes red.
begin;
create extension if not exists pgtap;
select plan(15);

-- ── fixtures (table owner) ──
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  ('33100000-0000-0000-0000-00000000000a', 'One Read Org (3310)', 'USD', 'UTC', true),
  ('33100000-0000-0000-0000-00000000000b', 'Other Org (3310)', 'USD', 'UTC', true);
update organizations set discipline_profit_enabled = true
 where id in ('33100000-0000-0000-0000-00000000000a', '33100000-0000-0000-0000-00000000000b');
insert into auth.users (id, email)
select ('33100000-0000-0000-0000-0000000000' || k)::uuid, 'r3310-' || k || '@example.test'
  from unnest(array['a1','a2','a3','a4','a5','a6','a7','a8','b1']) k;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('33100000-0000-0000-0000-0000000000a1', '33100000-0000-0000-0000-00000000000a', 'Admin 3310',      'r3310-a1@example.test', 'Admin',           'active', null),
  ('33100000-0000-0000-0000-0000000000a2', '33100000-0000-0000-0000-00000000000a', 'Executive 3310',  'r3310-a2@example.test', 'Executive',       'active', null),
  ('33100000-0000-0000-0000-0000000000a3', '33100000-0000-0000-0000-00000000000a', 'Finance 3310',    'r3310-a3@example.test', 'Finance',         'active', null),
  ('33100000-0000-0000-0000-0000000000a4', '33100000-0000-0000-0000-00000000000a', 'PM 3310',         'r3310-a4@example.test', 'Project Manager', 'active', 'project_manager'),
  ('33100000-0000-0000-0000-0000000000a5', '33100000-0000-0000-0000-00000000000a', 'Other PM 3310',   'r3310-a5@example.test', 'Project Manager', 'active', 'project_manager'),
  ('33100000-0000-0000-0000-0000000000a6', '33100000-0000-0000-0000-00000000000a', 'Engineer 3310',   'r3310-a6@example.test', 'Engineer',        'active', null),
  ('33100000-0000-0000-0000-0000000000a7', '33100000-0000-0000-0000-00000000000a', 'Field user 3310', 'r3310-a7@example.test', 'Engineer',        'active', 'field_user'),
  ('33100000-0000-0000-0000-0000000000a8', '33100000-0000-0000-0000-00000000000a', 'Left 3310',       'r3310-a8@example.test', 'Finance',         'disabled', null),
  ('33100000-0000-0000-0000-0000000000b1', '33100000-0000-0000-0000-00000000000b', 'Foreign 3310',    'r3310-b1@example.test', 'Finance',         'active', null);
-- c1 has progress, an invoice and a cost. c2 has a work order without progress. c3 has no work order. c9 is another organisation's.
insert into projects (id, org_id, name, status, currency, project_manager_id) values
  ('33100000-0000-0000-0000-0000000000c1', '33100000-0000-0000-0000-00000000000a', 'Harbour 3310', 'Ongoing Project', 'USD', '33100000-0000-0000-0000-0000000000a4'),
  ('33100000-0000-0000-0000-0000000000c2', '33100000-0000-0000-0000-00000000000a', 'Bridge 3310',  'Ongoing Project', 'USD', '33100000-0000-0000-0000-0000000000a5'),
  ('33100000-0000-0000-0000-0000000000c3', '33100000-0000-0000-0000-00000000000a', 'Quarry 3310',  'Ongoing Project', 'USD', '33100000-0000-0000-0000-0000000000a4'),
  ('33100000-0000-0000-0000-0000000000c9', '33100000-0000-0000-0000-00000000000b', 'Foreign 3310', 'Ongoing Project', 'USD', null);
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('33100000-0000-0000-0000-0000000000e1', '33100000-0000-0000-0000-00000000000a', '33100000-0000-0000-0000-0000000000c1', 'Quay', 'Issued', 10000, 'exclusive', 0),
  ('33100000-0000-0000-0000-0000000000e2', '33100000-0000-0000-0000-00000000000a', '33100000-0000-0000-0000-0000000000c2', 'Deck', 'Issued', 5000, 'exclusive', 0),
  ('33100000-0000-0000-0000-0000000000e9', '33100000-0000-0000-0000-00000000000b', '33100000-0000-0000-0000-0000000000c9', 'Away', 'Issued', 700, 'exclusive', 0);
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) values
  ('33100000-0000-0000-0000-0000000000f1', '33100000-0000-0000-0000-00000000000a', '33100000-0000-0000-0000-0000000000c1', 'L1', 'Line', 'm', 1000, 10);
insert into work_order_lines (id, org_id, work_order_id, boq_item_id, quantity) values
  ('33100000-0000-0000-0000-000000000011', '33100000-0000-0000-0000-00000000000a', '33100000-0000-0000-0000-0000000000e1', '33100000-0000-0000-0000-0000000000f1', 100);
insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, status, author_id, validated_by, validated_at) values
  ('33100000-0000-0000-0000-000000000101', '33100000-0000-0000-0000-00000000000a', '33100000-0000-0000-0000-0000000000c1', '33100000-0000-0000-0000-0000000000e1', '2026-03-01', 'validated', '33100000-0000-0000-0000-0000000000a6', '33100000-0000-0000-0000-0000000000a3', now());
insert into dsr_progress_lines (id, org_id, report_id, position, work_order_line_id, quantity, unit, frozen_rate, frozen_rate_source, frozen_amount, frozen_at) values
  ('33100000-0000-0000-0000-000000000201', '33100000-0000-0000-0000-00000000000a', '33100000-0000-0000-0000-000000000101', 1, '33100000-0000-0000-0000-000000000011', 10, 'm', 10, 'contract', 100.00, now());
insert into sales_invoices (id, org_id, project_id, work_order_id, si_number, invoice_date, amount, tax_treatment, tax_amount, status) values
  ('33100000-0000-0000-0000-000000000301', '33100000-0000-0000-0000-00000000000a', '33100000-0000-0000-0000-0000000000c1', '33100000-0000-0000-0000-0000000000e1', 'R3310-1', '2026-03-05', 60.00, 'exclusive', 0, 'Unpaid');
insert into budget_versions (id, org_id, project_id, version, name, status, currency) values
  ('33100000-0000-0000-0000-000000000501', '33100000-0000-0000-0000-00000000000a', '33100000-0000-0000-0000-0000000000c1', 1, 'v1', 'Draft', 'USD');
insert into budget_line_items (org_id, budget_version_id, category, budgeted_amount) values
  ('33100000-0000-0000-0000-00000000000a', '33100000-0000-0000-0000-000000000501', 'Labor', 1000);
update budget_versions set status = 'Active' where id = '33100000-0000-0000-0000-000000000501';
insert into procurements (id, org_id, title, status, total_value, project_id, currency, budget_category, requested_by_id) values
  ('33100000-0000-0000-0000-000000000601', '33100000-0000-0000-0000-00000000000a', 'Piles 3310', 'Ordered', 80, '33100000-0000-0000-0000-0000000000c1', 'USD', 'Labor', '33100000-0000-0000-0000-0000000000a4');
insert into payments (id, org_id, procurement_id, status, date, amount, currency) values
  ('33100000-0000-0000-0000-000000000701', '33100000-0000-0000-0000-00000000000a', '33100000-0000-0000-0000-000000000601', 'Paid', '2026-03-10', 80, 'USD');


create function pg_temp.before() returns jsonb language plpgsql stable as $$
declare v_earned jsonb; v_ids uuid[];
begin
  select coalesce(jsonb_agg(to_jsonb(e) order by e.project_id, e.currency), '[]'::jsonb), coalesce(array_agg(distinct e.project_id), '{}'::uuid[])
    into v_earned, v_ids from public.management_pack_earned() e;
  return jsonb_build_object('earned', v_earned,
    'projects', (select coalesce(jsonb_object_agg(p.id::text, p.name), '{}'::jsonb) from public.projects p where p.id = any (v_ids)),
    'sources', public.get_projects_plan_actual_sources(v_ids));
exception when others then return jsonb_build_object('refused', sqlstate);
end $$;
create function pg_temp.after() returns jsonb language plpgsql stable as $$
begin return public.management_pack_earned_billed()::jsonb;
exception when others then return jsonb_build_object('refused', sqlstate);
end $$;

create temp table seen (who text primary key, k text, before jsonb, after jsonb);
grant all on seen to authenticated;
set local role authenticated;
do $$
declare a record;
begin
  for a in select * from (values ('Admin','a1'), ('Executive','a2'), ('Finance','a3'), ('Project Manager','a4'), ('Other Project Manager','a5'),
                                 ('Engineer','a6'), ('Field user','a7'), ('Disabled Finance','a8'), ('Other organisation','b1')) x(who, k) loop
    perform set_config('request.jwt.claims', json_build_object('sub', '33100000-0000-0000-0000-0000000000' || a.k, 'role', 'authenticated')::text, true);
    insert into seen values (a.who, a.k, pg_temp.before(), pg_temp.after());
  end loop;
end $$;
select is(after, before, who || ': same answer') from seen order by k;
select ok((select count(*) > 0 from jsonb_each(after -> 'sources') s, jsonb_array_elements(s.value -> 'money' -> 'data') m), 'Finance: the comparison has cost rows') from seen where who = 'Finance';
select ok((select after::text not like '%33100000-0000-0000-0000-0000000000c1%' and after -> 'projects' <> '{}'::jsonb from seen where who = 'Other organisation'),
  'the other organisation reads its own project and nothing of the first organisation');

reset role;
select is((select pg_get_function_result(oid) from pg_proc where oid = 'public.management_pack_earned_billed()'::regprocedure), 'json', 'type: text, not a tree of every value');
select is((select prosecdef from pg_proc where oid = 'public.management_pack_earned_billed()'::regprocedure), false, 'rights: it runs with the caller''s rights');
select ok(not has_function_privilege('anon', 'public.management_pack_earned_billed()', 'execute'), 'rights: a person who is not signed in cannot call it');
select ok(has_function_privilege('authenticated', 'public.management_pack_earned_billed()', 'execute'), 'rights: a signed-in person can call it');

select * from finish();
rollback;
