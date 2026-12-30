-- 3182_dsr_two_reports_revenue.test.sql. Migration under test: 3182_dsr_foreman_reports.sql (REQ-22, INV-5).
-- Two validated reports of two foremen for one work order and day: every read of validated revenue gives the same sum, 100 + 60 = 160.
-- A third report of that day that was superseded (999) and a submitted one (500) add nothing.
-- Reads covered: work_order_validated_revenue, wo_revenue_plan_vs_actual with wrp_figures, wo_daily_target_vs_actual with wdt_month_summary,
-- project_work_order_earned_billed, project_discipline_revenue, management_pack_earned (the dashboard and pack read) and get_work_order_performance.
begin;
create extension if not exists pgtap;
select plan(14);

insert into organizations (id, name, default_currency, default_timezone) values ('31840000-0000-0000-0000-00000000000a', 'TR Org', 'IDR', 'UTC');
insert into auth.users (id, email) values ('31840000-0000-0000-0000-0000000000a1', 'tr-admin@example.com'), ('31840000-0000-0000-0000-0000000000a2', 'tr-fin@example.com'), ('31840000-0000-0000-0000-0000000000a4', 'tr-eng@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('31840000-0000-0000-0000-0000000000a1', '31840000-0000-0000-0000-00000000000a', 'TR Admin', 'tr-admin@example.com', 'Admin', 'active'),
  ('31840000-0000-0000-0000-0000000000a2', '31840000-0000-0000-0000-00000000000a', 'TR Finance', 'tr-fin@example.com', 'Finance', 'active'),
  ('31840000-0000-0000-0000-0000000000a4', '31840000-0000-0000-0000-00000000000a', 'TR Engineer', 'tr-eng@example.com', 'Engineer', 'active');
insert into projects (id, org_id, name, status, currency) values ('31840000-0000-0000-0000-0000000000d1', '31840000-0000-0000-0000-00000000000a', 'TR Site', 'Ongoing Project', 'IDR');
set local session_replication_role = replica;
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency, start_date, end_date) values
  ('31840000-0000-0000-0000-000000000401', '31840000-0000-0000-0000-00000000000a', '31840000-0000-0000-0000-0000000000d1', 'WO-T', 'Two reports', 'Issued', 10000, 'exclusive', 0, 'IDR', '2026-03-01', '2026-03-31');
insert into people (id, org_id, kind, code, name) values ('31840000-0000-0000-0000-0000000000f1', '31840000-0000-0000-0000-00000000000a', 'own', 'TR-FO', 'TR Foreman One'), ('31840000-0000-0000-0000-0000000000f2', '31840000-0000-0000-0000-00000000000a', 'own', 'TR-FT', 'TR Foreman Two'), ('31840000-0000-0000-0000-0000000000f3', '31840000-0000-0000-0000-00000000000a', 'own', 'TR-F3', 'TR Foreman Three'), ('31840000-0000-0000-0000-0000000000f4', '31840000-0000-0000-0000-00000000000a', 'own', 'TR-F4', 'TR Foreman Four');
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) values ('31840000-0000-0000-0000-000000000501', '31840000-0000-0000-0000-00000000000a', '31840000-0000-0000-0000-0000000000d1', 'T1', 'Line', 'm', 1000, 10);
insert into work_order_lines (id, org_id, work_order_id, boq_item_id, quantity) values ('31840000-0000-0000-0000-000000000601', '31840000-0000-0000-0000-00000000000a', '31840000-0000-0000-0000-000000000401', '31840000-0000-0000-0000-000000000501', 100);
insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, status, author_id, validated_by, validated_at, submitted_at, superseded_at, foreman_person_id) values
  ('31840000-0000-0000-0000-000000000701', '31840000-0000-0000-0000-00000000000a', '31840000-0000-0000-0000-0000000000d1', '31840000-0000-0000-0000-000000000401', '2026-03-02', 'validated', '31840000-0000-0000-0000-0000000000a4', '31840000-0000-0000-0000-0000000000a2', now(), now(), null, '31840000-0000-0000-0000-0000000000f1'),
  ('31840000-0000-0000-0000-000000000702', '31840000-0000-0000-0000-00000000000a', '31840000-0000-0000-0000-0000000000d1', '31840000-0000-0000-0000-000000000401', '2026-03-02', 'validated', '31840000-0000-0000-0000-0000000000a4', '31840000-0000-0000-0000-0000000000a2', now(), now(), null, '31840000-0000-0000-0000-0000000000f2'),
  ('31840000-0000-0000-0000-000000000703', '31840000-0000-0000-0000-00000000000a', '31840000-0000-0000-0000-0000000000d1', '31840000-0000-0000-0000-000000000401', '2026-03-02', 'validated', '31840000-0000-0000-0000-0000000000a4', '31840000-0000-0000-0000-0000000000a2', now(), now(), now(), '31840000-0000-0000-0000-0000000000f3'),
  ('31840000-0000-0000-0000-000000000704', '31840000-0000-0000-0000-00000000000a', '31840000-0000-0000-0000-0000000000d1', '31840000-0000-0000-0000-000000000401', '2026-03-02', 'submitted', '31840000-0000-0000-0000-0000000000a4', null, null, now(), null, '31840000-0000-0000-0000-0000000000f4');
insert into dsr_progress_lines (id, org_id, report_id, position, work_order_id, work_order_line_id, quantity, unit, frozen_rate, frozen_amount, frozen_at) values
  ('31840000-0000-0000-0000-000000000801', '31840000-0000-0000-0000-00000000000a', '31840000-0000-0000-0000-000000000701', 1, '31840000-0000-0000-0000-000000000401', '31840000-0000-0000-0000-000000000601', 10, 'm', 10, 100.00, now()),
  ('31840000-0000-0000-0000-000000000802', '31840000-0000-0000-0000-00000000000a', '31840000-0000-0000-0000-000000000702', 1, '31840000-0000-0000-0000-000000000401', '31840000-0000-0000-0000-000000000601', 6, 'm', 10, 60.00, now()),
  ('31840000-0000-0000-0000-000000000803', '31840000-0000-0000-0000-00000000000a', '31840000-0000-0000-0000-000000000703', 1, '31840000-0000-0000-0000-000000000401', '31840000-0000-0000-0000-000000000601', 99, 'm', 10, 999.00, now()),
  ('31840000-0000-0000-0000-000000000804', '31840000-0000-0000-0000-00000000000a', '31840000-0000-0000-0000-000000000704', 1, '31840000-0000-0000-0000-000000000401', '31840000-0000-0000-0000-000000000601', 50, 'm', null, null, null);
set local session_replication_role = origin;
update organizations set performance_indices_enabled = true where id = '31840000-0000-0000-0000-00000000000a';

create function pg_temp.act_as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.wo(p_json jsonb, p_no text) returns jsonb language sql as $$
  select e from jsonb_array_elements(p_json->'rows') e where e->>'wo_number' = p_no
$$;
grant execute on function pg_temp.act_as(uuid), pg_temp.wo(jsonb, text) to authenticated;

set local role authenticated;
select pg_temp.act_as('31840000-0000-0000-0000-0000000000a1');
select public.set_org_discipline_profit_enabled(true);
select public.set_revenue_plan_settings(true, '{1,2,3,4,5}');
select pg_temp.act_as('31840000-0000-0000-0000-0000000000a2');
select public.wo_revenue_plan_set_day('31840000-0000-0000-0000-000000000401', '2026-03-02', 200);

select is(public.work_order_validated_revenue('31840000-0000-0000-0000-000000000401'), 160.00::numeric, 'REQ-22 the work order figure is the sum of the two validated reports');
select is((public.wo_revenue_plan_vs_actual('31840000-0000-0000-0000-000000000401', '2026-03-10')->>'actual_to_date')::numeric, 160.00::numeric, 'REQ-22 the revenue plan reads the same sum');
select is((public.wo_daily_target_vs_actual('31840000-0000-0000-0000-000000000401', '2026-03-10')->>'mtd_actual')::numeric, 160.00::numeric, 'REQ-22 the daily target reads the same sum for the month');
select is((public.wo_daily_target_vs_actual('31840000-0000-0000-0000-000000000401', '2026-03-10')->'days'->1->>'actual')::numeric, 160.00::numeric, 'REQ-22 and for the day itself');
select is((select earned from public.project_work_order_earned_billed('31840000-0000-0000-0000-0000000000d1') where work_order_id = '31840000-0000-0000-0000-000000000401'), 160.00::numeric, 'REQ-22 the earned figure of the work order is the same sum');
select is((select earned_lines from public.project_work_order_earned_billed('31840000-0000-0000-0000-0000000000d1') where work_order_id = '31840000-0000-0000-0000-000000000401'), 2, 'REQ-22 from two lines, one for each report');
select is((select sum(revenue) from public.project_discipline_revenue('31840000-0000-0000-0000-0000000000d1') where basis = 'validated_progress'), 160.00::numeric, 'REQ-22 the discipline read gives the same sum');
select is((select earned from public.management_pack_earned() where project_id = '31840000-0000-0000-0000-0000000000d1'), 160.00::numeric, 'REQ-22 the dashboard and pack read gives the same sum');
select is((pg_temp.wo(public.get_work_order_performance('31840000-0000-0000-0000-0000000000d1', '2026-03-10'), 'WO-T')->>'ev')::numeric, 160.00::numeric, 'REQ-22 performance counts the same sum as earned value');

select is((select sum(amount) from public.dsr_report_revenue('31840000-0000-0000-0000-000000000701')) + (select sum(amount) from public.dsr_report_revenue('31840000-0000-0000-0000-000000000702')), 160.00::numeric, 'REQ-22 the amounts of the two reports add to the work order figure');

-- the internal figures behind the plan and the target reads
reset role;
select is((select actual_to_date from public.wrp_figures('31840000-0000-0000-0000-000000000401', '2026-03-10')), 160.00::numeric, 'INV-5 the plan figures add the two reports once');
select is((select mtd_actual from public.wdt_month_summary('31840000-0000-0000-0000-000000000401', '2026-03-10')), 160.00::numeric, 'INV-5 the target month summary adds the two reports once');
select is((select count(*)::int from daily_site_reports where work_order_id = '31840000-0000-0000-0000-000000000401' and work_date = '2026-03-02' and status = 'validated' and superseded_at is null), 2, 'INV-5 two current validated reports exist for the day');
-- one figure everywhere: the sum of the frozen amounts of the current validated reports of the work order
select is((select sum(l.frozen_amount) from dsr_progress_lines l join daily_site_reports d on d.id = l.report_id
            where d.work_order_id = '31840000-0000-0000-0000-000000000401' and d.status = 'validated' and d.superseded_at is null and d.archived_at is null), 160.00::numeric, 'INV-5 the source rows add to the same figure');

select * from finish();
rollback;
