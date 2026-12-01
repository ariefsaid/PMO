begin;
select no_plan();
-- Fixtures: the seed organisation's Admin (…a5), PM (…a2), Finance (…a3), Engineer (…a4) and a second organisation.
insert into organizations (id, name, discipline_profit_enabled) values ('29550000-0000-0000-0000-000000000002', 'WP Org B', true);
update organizations set discipline_profit_enabled = true where id = '00000000-0000-0000-0000-000000000001';
insert into auth.users (id, email) values ('29550000-0000-0000-0000-0000000000b1', 'wp-b-admin@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('29550000-0000-0000-0000-0000000000b1', '29550000-0000-0000-0000-000000000002', 'B Admin', 'wp-b-admin@example.com', 'Admin', 'active');
insert into projects (id, org_id, name, status, currency, project_manager_id) values
  ('29550000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000001', 'WP Project A', 'Ongoing Project', 'USD', '00000000-0000-0000-0000-0000000000a2'),
  ('29550000-0000-0000-0000-0000000000c2', '29550000-0000-0000-0000-000000000002', 'WP Project B', 'Ongoing Project', 'USD', '29550000-0000-0000-0000-0000000000b1');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('29550000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-000000000001', '29550000-0000-0000-0000-0000000000c1', 'WP WO A', 'Issued', 1000, 'exclusive', 0),
  ('29550000-0000-0000-0000-0000000000e2', '29550000-0000-0000-0000-000000000002', '29550000-0000-0000-0000-0000000000c2', 'WP WO B', 'Issued', 1000, 'exclusive', 0);
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate, earning_basis) values
  ('29550000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-000000000001', '29550000-0000-0000-0000-0000000000c1', 'WP-1', 'Line', 'm', 100, 50, 'unit_rate'),
  ('29550000-0000-0000-0000-0000000000f2', '29550000-0000-0000-0000-000000000002', '29550000-0000-0000-0000-0000000000c2', 'WP-B', 'Other org line', 'm', 100, 90, 'unit_rate');
insert into work_order_lines (id, org_id, work_order_id, boq_item_id, quantity) values
  ('29550000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000001', '29550000-0000-0000-0000-0000000000e1', '29550000-0000-0000-0000-0000000000f1', 60),
  ('29550000-0000-0000-0000-000000000012', '29550000-0000-0000-0000-000000000002', '29550000-0000-0000-0000-0000000000e2', '29550000-0000-0000-0000-0000000000f2', 10);
insert into work_order_plan_lines (id, org_id, project_id, work_order_id, kind, value) values
  ('29550000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000001', '29550000-0000-0000-0000-0000000000c1', '29550000-0000-0000-0000-0000000000e1', 'direct_budget', 500),
  ('29550000-0000-0000-0000-000000000022', '29550000-0000-0000-0000-000000000002', '29550000-0000-0000-0000-0000000000c2', '29550000-0000-0000-0000-0000000000e2', 'direct_budget', 500);
insert into project_shared_cost_splits (org_id, project_id, work_order_id, percent) values
  ('00000000-0000-0000-0000-000000000001', '29550000-0000-0000-0000-0000000000c1', '29550000-0000-0000-0000-0000000000e1', 100);
set local session_replication_role = replica;
insert into work_order_acceptances (id, org_id, project_id, work_order_id, acceptance_date, status, prepared_by, confirmed_by, confirmed_at, confirm_basis) values
  ('29550000-0000-0000-0000-000000000a01', '00000000-0000-0000-0000-000000000001', '29550000-0000-0000-0000-0000000000c1', '29550000-0000-0000-0000-0000000000e1', '2026-01-10', 'Confirmed', '00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a5', now(), 'standard');
insert into work_order_acceptance_lines (acceptance_id, boq_item_id, quantity) values
  ('29550000-0000-0000-0000-000000000a01', '29550000-0000-0000-0000-0000000000f1', 40);
set local session_replication_role = origin;

-- The legacy composition: every section is the source the panel's own read returns, filtered the same way.
create function pg_temp.legacy_panels(p_project uuid, p_cost boolean, p_disc boolean, p_rev boolean) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'workOrders', case when p_cost then (select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'wo_number', w.wo_number,
        'title', w.title, 'status', w.status, 'currency', w.currency) order by w.id), '[]'::jsonb)
      from work_orders w where w.project_id = p_project) end,
    'billing', case when p_cost then (select coalesce(jsonb_agg(to_jsonb(b) order by b.work_order_id), '[]'::jsonb)
      from work_order_billing b where b.project_id = p_project) end,
    'costAmounts', case when p_cost then (select coalesce(jsonb_agg(to_jsonb(c) order by c.record_id, c.source), '[]'::jsonb)
      from work_order_cost_amounts(p_project) c) end,
    'planLines', case when p_cost then (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'work_order_id', p.work_order_id,
        'section_id', p.section_id, 'discipline_id', p.discipline_id, 'kind', p.kind, 'value', p.value::text, 'note', p.note)
        order by p.id), '[]'::jsonb) from work_order_plan_lines p where p.project_id = p_project) end,
    'sharedSplit', case when p_cost then (select coalesce(jsonb_agg(jsonb_build_object('work_order_id', s.work_order_id,
        'percent', s.percent) order by s.work_order_id), '[]'::jsonb) from project_shared_cost_splits s where s.project_id = p_project) end,
    'finances', case when p_cost then (select get_project_finances(p_project)) end,
    'disciplines', case when p_disc then (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'code', d.code, 'name', d.name)
        order by d.name, d.code), '[]'::jsonb) from cost_disciplines d
      where d.org_id = auth_org_id() and d.archived_at is null) end,
    'disciplineRevenue', case when p_disc then (select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb)
      from project_discipline_revenue(p_project) r) end,
    'earnedBilled', case when p_disc then (select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb)
      from project_work_order_earned_billed(p_project) r) end,
    'disciplineProfitEnabled', get_org_discipline_profit_enabled(),
    'revenueSettings', case when p_rev then (select jsonb_build_object('enabled', s.enabled, 'working_weekdays', s.working_weekdays)
      from org_revenue_plan_settings s where s.org_id = auth_org_id()) end,
    'revenuePlan', case when p_rev then (select project_revenue_plan_vs_actual(p_project, null)) end,
    'dailyTarget', case when p_rev then (select project_daily_target_vs_actual(p_project, null)) end
  );
$$;
grant execute on function pg_temp.legacy_panels(uuid, boolean, boolean, boolean) to authenticated;

set local role authenticated;
set local request.jwt.claims='{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}';
select is(project_work_order_panels('29550000-0000-0000-0000-0000000000c1', true, true, true),
  pg_temp.legacy_panels('29550000-0000-0000-0000-0000000000c1', true, true, true), 'Admin: every section equals its own source');
select is(jsonb_array_length(project_work_order_panels('29550000-0000-0000-0000-0000000000c1', true, true, true)->'workOrders'), 1,
  'the project''s work order is in the section');
select ok((project_work_order_panels('29550000-0000-0000-0000-0000000000c1', true, true, true)->'finances') <> 'null'::jsonb,
  'the finances section is present for a money reader');
select is(project_work_order_panels('29550000-0000-0000-0000-0000000000c1', false, false, false),
  pg_temp.legacy_panels('29550000-0000-0000-0000-0000000000c1', false, false, false), 'Admin: the flags skip exactly the sections they name');
select is(project_work_order_panels('29550000-0000-0000-0000-0000000000c1', false, false, false)->'costAmounts', 'null'::jsonb,
  'flags off: no cost section');
select is(project_work_order_panels('29550000-0000-0000-0000-0000000000c1', false, false, false)->'workOrders', 'null'::jsonb,
  'flags off: no work-order rows');
select is(project_work_order_panels('29550000-0000-0000-0000-0000000000c1', false, false, false)->'billing', 'null'::jsonb,
  'flags off: no billing rows');
select is(project_work_order_panels('29550000-0000-0000-0000-0000000000c1', false, false, false)->'disciplines', 'null'::jsonb,
  'flags off: no discipline section');
select is(project_work_order_panels('29550000-0000-0000-0000-0000000000c1', false, false, false)->'revenuePlan', 'null'::jsonb,
  'flags off: no revenue section');
set local request.jwt.claims='{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(project_work_order_panels('29550000-0000-0000-0000-0000000000c1', true, true, true),
  pg_temp.legacy_panels('29550000-0000-0000-0000-0000000000c1', true, true, true), 'PM own project: parity');
set local request.jwt.claims='{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select is(project_work_order_panels('29550000-0000-0000-0000-0000000000c1', true, true, true),
  pg_temp.legacy_panels('29550000-0000-0000-0000-0000000000c1', true, true, true), 'Finance: parity');
set local request.jwt.claims='{"sub":"29550000-0000-0000-0000-0000000000b1","role":"authenticated"}';
-- A project id outside the caller's organisation is refused by the money functions the sections call (they answer
-- "project not found"), which fails the whole call: the client then renders the panels' own reads, so no row is
-- exposed and nothing is silently empty.
select throws_ok($$select project_work_order_panels('29550000-0000-0000-0000-0000000000c1', true, true, true)$$,
  'P0002', null, 'other organisation: a foreign project is refused, never emptied');
select is(project_work_order_panels('29550000-0000-0000-0000-0000000000c2', true, true, true),
  pg_temp.legacy_panels('29550000-0000-0000-0000-0000000000c2', true, true, true), 'other organisation: own project parity');
reset role;
select is((select prosecdef from pg_proc where oid = 'public.project_work_order_panels(uuid,boolean,boolean,boolean)'::regprocedure), false,
  'security invoker');
set local role anon;
select throws_ok($$select project_work_order_panels('29550000-0000-0000-0000-0000000000c1', true, true, true)$$, '42501', null,
  'Anonymous is refused');
reset role;
select * from finish();
rollback;
