-- 3292_dp_reads.test.sql — daily profit: day state, revenue, the assembled day and the public reads. Migrations under test: 3292 to 3296.
-- The cost functions, the people functions and the left-out functions belong to other migrations. This test replaces them inside its transaction
-- with readers of fixture tables, so each figure below has one known source. Every name and amount is made up.
-- MUTATION NOTES (break the tagged line in 3292 to 3296; the named assertion must go red; restore):
--   (dpr_org: remove the organisation filter of the report, the project and the work order together, because each of them alone is enough)
--   mut:dpr_org ............. 'INV-2 another organisation finds no revenue'            mut:dpr_correction ...... 'REQ-33 a correction that waits'
--   mut:dpr_no_rate ......... 'REQ-40 work without a rate'                            mut:dpr_home_waits ...... 'a waiting field record also makes the home project ...'
--   mut:dpr_failed .......... 'REQ-43 a cost function that fails'                     mut:dpr_state ........... 'REQ-33 the state of each day of October'
--   mut:dpr_incomplete ...... 'REQ-40 work without a rate'                            mut:dpr_expected ........ 'REQ-34 the expected profit'
--   mut:dpr_counted ......... 'REQ-32 average, best, worst and loss days'             mut:dpr_partial ......... 'REQ-43 no period total'
--   mut:dpr_trend_days ...... 'REQ-36 the trend looks back 28 days'
--   mut:dpr_trend ........... 'REQ-36'                                                mut:dpr_right ........... 'REQ-28 who reads'
--   mut:dpr_list_right ...... 'REQ-41 a Project Manager lists the projects'           mut:dpr_left_rate / dpr_left_reason ... 'the HR Officer finds who has no home project ...'
--   mut:dpr_left_right ...... 'INV-4 a Project Manager gets the counts of the left-out list only'
--   mut:dpr_day_unused / dpr_group_unused / dpr_sum_unused / dpr_unused_machine ... 'INV-4 without the pay right no unused amount'
--   mut:dpr_estimate_side ... 'an estimate of a variable group is no estimate ...'    mut:dpr_file_pay ........ 'INV-4 without the pay right no unused amount'
--   mut:dpr_fuel_lines ...... 'REQ-26 a person who records the bill learns ...'
--   mut:dpr_records_pay / dpr_expense_text / dpr_changes_mask ..................... 'INV-4 without the pay right the answers hold no ...'
begin;
create extension if not exists pgtap;
select plan(88);

create function pg_temp.i(s text) returns uuid language sql immutable as $$ select ('32920000-0000-0000-0000-00000000' || s)::uuid $$;

-- ── the organisation, its people and projects ───────────────────────────────────────────────────────
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  (pg_temp.i('000a'), 'DPR Org', 'IDR', 'Asia/Jakarta', true), (pg_temp.i('000b'), 'DPR Other', 'IDR', 'Asia/Jakarta', true);
create temp table who (k text primary key, label text, role text, job text, org text);
insert into who values ('00a1', 'Admin', 'Admin', null, '000a'), ('00a2', 'Finance', 'Finance', null, '000a'), ('00a3', 'Executive', 'Executive', null, '000a'),
  ('00a4', 'own PM', 'Project Manager', null, '000a'), ('00a5', 'PM of two', 'Project Manager', null, '000a'), ('00a6', 'PCM', 'Project Manager', 'project_control_manager', '000a'),
  ('00a7', 'OM', 'Project Manager', 'operational_manager', '000a'), ('00a8', 'HR Officer', 'Engineer', 'hr_officer', '000a'), ('00a9', 'Engineer', 'Engineer', null, '000a'),
  ('00b1', 'Equipment Manager', 'Project Manager', 'equipment_manager', '000a'), ('00b2', 'Field', 'Engineer', 'field_user', '000a'), ('00b3', 'Login of Citra', 'Engineer', null, '000a'),
  ('00c1', 'Other Admin', 'Admin', null, '000b');
insert into auth.users (id, email) select pg_temp.i(k), 'dpr-' || k || '@example.com' from who;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role)
  select pg_temp.i(k), pg_temp.i(org), label, 'dpr-' || k || '@example.com', role::user_role, 'active', job from who;
insert into projects (id, org_id, name, status, currency, project_manager_id) values
  (pg_temp.i('1001'), pg_temp.i('000a'), 'Warehouse South', 'Ongoing Project', 'IDR', pg_temp.i('00a4')), (pg_temp.i('1002'), pg_temp.i('000a'), 'Harbour Road', 'Ongoing Project', 'IDR', pg_temp.i('00a5')),
  (pg_temp.i('1003'), pg_temp.i('000a'), 'Dollar Jetty', 'Ongoing Project', 'USD', null), (pg_temp.i('1004'), pg_temp.i('000a'), 'Tender only', 'Leads', 'IDR', null),
  (pg_temp.i('1009'), pg_temp.i('000b'), 'Other site', 'Ongoing Project', 'IDR', null);
insert into people (id, org_id, kind, code, name, profile_id) values
  (pg_temp.i('2001'), pg_temp.i('000a'), 'own', 'ZQ-1', 'Zulfa Aminah', null), (pg_temp.i('2002'), pg_temp.i('000a'), 'own', 'ZQ-2', 'Bagus Prakoso', null),
  (pg_temp.i('2003'), pg_temp.i('000a'), 'own', 'ZQ-3', 'Citra Lestari', pg_temp.i('00b3')), (pg_temp.i('2004'), pg_temp.i('000a'), 'own', 'ZQ-4', 'Dewi Anggraini', null);
insert into people_home_projects (org_id, worker_id, project_id, starts_on, created_by) values
  (pg_temp.i('000a'), pg_temp.i('2001'), pg_temp.i('1001'), '2026-01-01', null), (pg_temp.i('000a'), pg_temp.i('2003'), pg_temp.i('1001'), '2026-01-01', null),
  (pg_temp.i('000a'), pg_temp.i('2002'), pg_temp.i('1001'), '2026-01-01', null), (pg_temp.i('000a'), pg_temp.i('2002'), pg_temp.i('1002'), '2026-06-01', null);
insert into equipment_assets (id, org_id, code, name, ownership) values (pg_temp.i('3001'), pg_temp.i('000a'), 'M-1', 'Crane', 'owned'), (pg_temp.i('3002'), pg_temp.i('000a'), 'M-2', 'Loader', 'rented');
insert into equipment_home_projects (org_id, asset_id, project_id, starts_on, created_by) values (pg_temp.i('000a'), pg_temp.i('3001'), pg_temp.i('1001'), '2026-01-01', null);
insert into equipment_monthly_costs (org_id, asset_id, starts_on, amount, currency, created_by) values (pg_temp.i('000a'), pg_temp.i('3001'), '2026-01-01', 22000000, 'IDR', null);

-- ── what the other migrations return ────────────────────────────────────────────────────────────────
create temp table fx_cost of public.dp_cost_row;
create temp table fx_segments (worker_id uuid, valid_from date, valid_to date, basis text, amount numeric, day_hours numeric, month_hours numeric, overtime_multiplier numeric, source text);
create temp table fx_hours (worker_id uuid, project_id uuid, work_date date, hours numeric);
create temp table fx_people (id uuid, name text, code text, reason text, records integer);
create temp table fx_machines (id uuid, name text, code text, reason text, records integer);
do $$
declare r record;
begin
  for r in select * from (values ('dp_cost_people', array['people_monthly', 'people_day_hour']), ('dp_cost_machines', array['machines_monthly', 'machines_day_hour']), ('dp_cost_fuel', array['fuel']),
      ('dp_cost_subcontract', array['subcontractors']), ('dp_cost_materials', array['materials']), ('dp_cost_expenses', array['expenses'])) v(fn, keys) loop
    execute format($f$create or replace function public.%I(p_org uuid, p_projects uuid[], p_from date, p_to date) returns setof public.dp_cost_row
      language plpgsql stable security definer set search_path = public, pg_temp as $b$ begin
      return query select c.* from pg_temp.fx_cost c where c.project_id = any (p_projects) and c.work_date between p_from and p_to and c.group_key = any (%L::text[]); end $b$ $f$, r.fn, r.keys);
  end loop;
end $$;
create or replace function public.dp_person_rate_segments(p_org uuid, p_workers uuid[], p_from date, p_to date)
  returns table (worker_id uuid, valid_from date, valid_to date, basis text, amount numeric, day_hours numeric, month_hours numeric, overtime_multiplier numeric, source text)
  language plpgsql stable security definer set search_path = public, pg_temp as $$ begin return query select s.* from pg_temp.fx_segments s where s.worker_id = any (p_workers); end $$;
create or replace function public.dp_people_lines(p_org uuid, p_workers uuid[], p_from date, p_to date)
  returns table (worker_id uuid, project_id uuid, work_date date, hours numeric, amount numeric, priced integer, unpriced integer)
  language plpgsql stable security definer set search_path = public, pg_temp as $$ begin return query select h.*, null::numeric, 0, 0 from pg_temp.fx_hours h where h.worker_id = any (p_workers) and h.work_date between p_from and p_to; end $$;
create or replace function public.dp_left_out_people(p_org uuid, p_from date, p_to date) returns table (id uuid, name text, code text, reason text, records integer)
  language plpgsql stable security definer set search_path = public, pg_temp as $$ begin return query select x.* from pg_temp.fx_people x where p_org = '32920000-0000-0000-0000-00000000000a'; end $$;
create or replace function public.dp_left_out_machines(p_org uuid, p_from date, p_to date) returns table (id uuid, name text, code text, reason text, records integer)
  language plpgsql stable security definer set search_path = public, pg_temp as $$ begin return query select x.* from pg_temp.fx_machines x where p_org = '32920000-0000-0000-0000-00000000000a'; end $$;
create or replace function public.dp_unsettled_advances(p_org uuid, p_project uuid) returns table (currency text, advance_count integer, outstanding numeric)
  language sql stable security definer set search_path = public, pg_temp as $$ select * from (values ('IDR', 2, 1500000.00), ('USD', 1, 40.00)) v where p_project = '32920000-0000-0000-0000-000000001001' $$;
create or replace function public.dp_waiting_bills(p_org uuid, p_projects uuid[], p_from date, p_to date) returns table (project_id uuid, rental_bills_waiting integer, bills_without_day integer)
  language sql stable security definer set search_path = public, pg_temp as $$ select p_projects[1], 3, 4 $$;
insert into daily_profit_changes (id, org_id, project_id, work_date, settled_at, old_profit, new_profit, causes, groups) values
  (pg_temp.i('f001'), pg_temp.i('000a'), pg_temp.i('1001'), '2026-09-14', '2026-09-20', 987654.32, 123456.78, '{record}', '[{"key": "people_monthly", "old": 876543.21, "new": 765432.1}]'),
  (pg_temp.i('f002'), pg_temp.i('000a'), pg_temp.i('1001'), '2026-09-14', '2026-09-20', 555, 987654.32, '{bill}', '[]'),                -- the same run, so only the id tells them apart
  (pg_temp.i('f003'), pg_temp.i('000a'), pg_temp.i('1001'), '2026-09-15', '2026-09-20', 1, 2, '{bill}', '[]'), (pg_temp.i('f004'), pg_temp.i('000a'), pg_temp.i('1002'), '2026-09-14', '2026-09-20', 1, 2, '{bill}', '[]');
insert into fx_segments values (pg_temp.i('2001'), '2026-01-01', '2100-12-31', 'monthly', 10000000, 8, 173, 1.5, 'own'), (pg_temp.i('2002'), '2026-01-01', '2100-12-31', 'monthly', 10000000, 8, 173, 1.5, 'own'),
  (pg_temp.i('2003'), '2026-01-01', '2100-12-31', 'hourly', 50000, 8, 173, 1.5, 'own');

create function pg_temp.cost(p text, d date, k text, amount numeric, unused numeric default 0, estimate numeric default 0, pending numeric default 0, missing integer default 0,
                             foreign_n integer default 0, foreign_j jsonb default '{}', records integer default 1) returns void language sql as $$
  insert into pg_temp.fx_cost values (pg_temp.i(p), d, k, amount, unused, estimate, pending, missing, foreign_n, foreign_j, records, 77.77, false) $$;

-- ── reports: one work order for each project, one line for each report ──────────────────────────────
set local session_replication_role = replica;
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency) values
  (pg_temp.i('4001'), pg_temp.i('000a'), pg_temp.i('1001'), 'WO-1', 'Pipe', 'Issued', 1000, 'exclusive', 0, 'IDR'), (pg_temp.i('4002'), pg_temp.i('000a'), pg_temp.i('1002'), 'WO-2', 'Road', 'Issued', 1000, 'exclusive', 0, 'IDR'),
  (pg_temp.i('4003'), pg_temp.i('000a'), pg_temp.i('1003'), 'WO-3', 'Jetty', 'Issued', 1000, 'exclusive', 0, 'USD');
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) values
  (pg_temp.i('5001'), pg_temp.i('000a'), pg_temp.i('1001'), 'D1', 'Weld pipe', 'm', 1000, 10), (pg_temp.i('5002'), pg_temp.i('000a'), pg_temp.i('1002'), 'D2', 'Pave', 'm', 1000, 10), (pg_temp.i('5003'), pg_temp.i('000a'), pg_temp.i('1003'), 'D3', 'Pile', 'm', 1000, 10),
  (pg_temp.i('5004'), pg_temp.i('000a'), pg_temp.i('1001'), 'D4', 'No rate yet', 'm', 1000, 0);
insert into work_order_lines (id, org_id, work_order_id, boq_item_id, quantity) select pg_temp.i('6' || k), pg_temp.i('000a'), pg_temp.i('4' || w), pg_temp.i('5' || k), 1000
  from (values ('001', '001'), ('002', '002'), ('003', '003'), ('004', '001')) v(k, w);
create function pg_temp.report(n text, p text, d date, st text, qty numeric, frozen numeric, line text default null, supersedes text default null, replaced boolean default false) returns void language sql as $$
  insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, status, author_id, validated_by, validated_at, submitted_at, supersedes_id, correction_reason, superseded_at)
    values (pg_temp.i('7' || n), pg_temp.i('000a'), pg_temp.i('1' || p), pg_temp.i('4' || p), d, st, pg_temp.i('00a9'), case st when 'validated' then pg_temp.i('00a2') end, case st when 'validated' then now() end, now(),
            pg_temp.i('7' || supersedes), case when supersedes is not null then 'wrong quantity' end, case when replaced then now() end);
  insert into dsr_progress_lines (org_id, report_id, position, work_order_id, work_order_line_id, quantity, unit, frozen_amount)
    values (pg_temp.i('000a'), pg_temp.i('7' || n), 1, pg_temp.i('4' || p), pg_temp.i('6' || coalesce(line, p)), qty, 'm', frozen) $$;
select pg_temp.report('101', '001', '2026-10-01', 'validated', 100, 1000), pg_temp.report('102', '001', '2026-10-02', 'validated', 100, 1000), pg_temp.report('103', '001', '2026-10-03', 'validated', 50, 500),
  pg_temp.report('105', '001', '2026-10-05', 'submitted', 30, null), pg_temp.report('106', '001', '2026-10-06', 'validated', 40, 400), pg_temp.report('206', '001', '2026-10-06', 'waiting_check', 55, null, null, '106'),
  pg_temp.report('108', '001', '2026-10-08', 'validated', 60, 600), pg_temp.report('109', '001', '2026-10-09', 'validated', 60, null), pg_temp.report('112', '001', '2026-10-12', 'validated', 90, 900),
  pg_temp.report('113', '001', '2026-10-13', 'validated', 90, 900), pg_temp.report('114', '001', '2026-10-14', 'validated', 90, 900), pg_temp.report('115', '001', '2026-10-15', 'validated', 90, 900),
  pg_temp.report('312', '002', '2026-10-12', 'validated', 10, 100), pg_temp.report('313', '002', '2026-10-13', 'validated', 10, 100), pg_temp.report('314', '002', '2026-10-14', 'validated', 10, 100),
  pg_temp.report('315', '002', '2026-10-15', 'validated', 10, 100, null, null, true), pg_temp.report('415', '002', '2026-10-15', 'validated', 20, 200, null, '315'),
  pg_temp.report('316', '002', '2026-10-19', 'submitted', 10, null, '004'), pg_temp.report('401', '003', '2026-10-01', 'validated', 10, 100);
select pg_temp.report('1' || d, '001', ('2026-10-' || d)::date, 'validated', 10, 100) from unnest(array['19', '20', '21', '22', '23', '26', '27']) d;
-- records that wait. 12 Oct: Bagus (home: Harbour Road) works on Warehouse South. 13 Oct: Citra (home: Warehouse South) books hours on Harbour Road.
-- 14 Oct: the crane (home: Warehouse South) works on Harbour Road. 16 Oct: Bagus again, and no site report was sent
insert into attendance_days (org_id, worker_id, work_order_id, project_id, work_date, status, hours, source, submitted_at) values
  (pg_temp.i('000a'), pg_temp.i('2002'), pg_temp.i('4001'), pg_temp.i('1001'), '2026-10-12', 'present', 8, 'roster_tick', now()), (pg_temp.i('000a'), pg_temp.i('2002'), pg_temp.i('4001'), pg_temp.i('1001'), '2026-10-16', 'present', 8, 'roster_tick', now()),
  (pg_temp.i('000a'), pg_temp.i('2001'), pg_temp.i('4001'), pg_temp.i('1001'), '2026-10-19', 'present', 8, 'roster_tick', null), (pg_temp.i('000a'), pg_temp.i('2001'), pg_temp.i('4001'), pg_temp.i('1001'), '2026-10-20', 'absent', null, 'roster_tick', now());
insert into timesheets (id, org_id, user_id, week_start_date, status, submitted_at) values (pg_temp.i('8001'), pg_temp.i('000a'), pg_temp.i('00b3'), '2026-10-12', 'Submitted', now());
insert into timesheet_entries (org_id, timesheet_id, project_id, entry_date, hours) values (pg_temp.i('000a'), pg_temp.i('8001'), pg_temp.i('1002'), '2026-10-13', 8), (pg_temp.i('000a'), pg_temp.i('8001'), pg_temp.i('1002'), '2026-10-15', 0);
insert into equipment_usage_entries (org_id, asset_id, project_id, work_date, quantity, unit, kind, status, author_id) values (pg_temp.i('000a'), pg_temp.i('3001'), pg_temp.i('1002'), '2026-10-14', 8, 'hours', 'work', 'Submitted', pg_temp.i('00a9'));
insert into fx_rates (org_id, rate_date, base_currency, quote_currency, rate, source) values (pg_temp.i('000a'), '2026-10-13', 'USD', 'IDR', 15000, 'JISDOR'), (pg_temp.i('000a'), '2026-10-16', 'USD', 'IDR', 16000, 'JISDOR'), (pg_temp.i('000b'), '2026-10-15', 'USD', 'IDR', 17000, 'JISDOR');
set local session_replication_role = origin;

select pg_temp.cost('1001', '2026-10-01', 'people_monthly', 100), pg_temp.cost('1001', '2026-10-01', 'materials', 200, estimate => 150), pg_temp.cost('1001', '2026-10-02', 'subcontractors', 1200), pg_temp.cost('1001', '2026-10-04', 'materials', 50),
  pg_temp.cost('1001', '2026-10-05', 'people_monthly', 60), pg_temp.cost('1001', '2026-10-05', 'expenses', 40, pending => 30), pg_temp.cost('1001', '2026-10-06', 'materials', 100), pg_temp.cost('1001', '2026-10-07', 'people_monthly', 80),
  pg_temp.cost('1001', '2026-10-08', 'fuel', 10, missing => 1), pg_temp.cost('1001', '2026-10-15', 'materials', 0, foreign_n => 1, foreign_j => '{"USD": 1000.00}'), pg_temp.cost('1001', '2026-10-15', 'expenses', 5, foreign_n => 1, foreign_j => '{"USD": 200.00, "SGD": 7.00}'),
  pg_temp.cost('1001', '2026-10-19', 'materials', 200), pg_temp.cost('1001', '2026-10-20', 'materials', 50), pg_temp.cost('1001', '2026-10-21', 'materials', 50), pg_temp.cost('1001', '2026-10-22', 'materials', 200),
  pg_temp.cost('1001', '2026-10-23', 'materials', 80), pg_temp.cost('1001', '2026-10-26', 'materials', 130), pg_temp.cost('1001', '2026-10-27', 'materials', 60);

-- ── helpers ─────────────────────────────────────────────────────────────────────────────────────────
create function pg_temp.val(p_user text, p_sql text) returns text language plpgsql as $$
declare v text;
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.i(p_user), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated'; execute p_sql into v; execute 'reset role';
  return v;
exception when others then execute 'reset role'; return sqlstate || ' ' || split_part(sqlerrm, ':', 1);
end $$;
create function pg_temp.page(u text, p text, f text, t text) returns jsonb language sql as $$
  select pg_temp.val(u, format($q$select public.daily_profit_page('{"project_id":"%s","from":"%s","to":"%s"}')$q$, pg_temp.i(p), f, t))::jsonb $$;
create function pg_temp.day(u text, p text, d text) returns jsonb language sql as $$
  select pg_temp.val(u, format($q$select public.daily_profit_day('{"project_id":"%s","date":"%s"}')$q$, pg_temp.i(p), d))::jsonb $$;
create function pg_temp.list(u text, f text, t text) returns jsonb language sql as $$ select pg_temp.val(u, format($q$select public.daily_profit_projects('{"from":"%s","to":"%s"}')$q$, f, t))::jsonb $$;
create function pg_temp.left_out(u text) returns jsonb language sql as $$ select pg_temp.val(u, $q$select public.daily_profit_left_out('{"from":"2026-09-01","to":"2026-09-30"}')$q$)::jsonb $$;
create function pg_temp.states(p text) returns text language sql as $$
  select string_agg(to_char(f.work_date, 'DD') || case f.state when 'complete' then 'C' when 'not_complete' then 'N' when 'no_report' then 'R' when 'non_working' then 'W' end, ' ' order by f.work_date)
    from public.dp_day_figures(pg_temp.i('000a'), array[pg_temp.i(p)], '2026-10-01', '2026-10-31') f $$;
create function pg_temp.fig(p text, d date, k text) returns text language sql as $$
  select to_jsonb(f) ->> k from public.dp_day_figures(pg_temp.i('000a'), array[pg_temp.i(p)], d, d) f $$;
create temp table oct as select pg_temp.page('00a1', '1001', '2026-10-01', '2026-10-31') as j;
create function pg_temp.oct(d text, k text) returns text language sql as $$ select x ->> k from pg_temp.oct, jsonb_array_elements(j -> 'days') x where x ->> 'date' = '2026-10-' || d $$;

-- ── revenue ─────────────────────────────────────────────────────────────────────────────────────────
select is((select string_agg(to_char(r.work_date, 'DD') || ' ' || coalesce(r.validated::text, '-') || '/' || coalesce(r.waiting::text, '-'), ', ' order by r.work_date)
             from public.dp_revenue_days(pg_temp.i('000a'), array[pg_temp.i('1001')], '2026-10-01', '2026-10-09') r),
  '01 1000.00/-, 02 1000.00/-, 03 500.00/-, 05 -/300.00, 06 400.00/-, 08 600.00/-, 09 0/-', 'REQ-33 a correction that waits adds no revenue, and the earlier validated revenue counts');
select is((select sum(r.validated) from public.dp_revenue_days(pg_temp.i('000a'), array[pg_temp.i('1001'), pg_temp.i('1002'), pg_temp.i('1003')], '2026-10-01', '2026-10-31') r),
  (select sum((m ->> 'amount')::numeric) from (select pg_temp.val('00a1', $q$select public.daily_sales_totals('{"from":"2026-10-01","to":"2026-10-31"}')$q$)::jsonb j) t, jsonb_array_elements(t.j -> 'validated' -> 'amounts') m where m ->> 'currency' = 'IDR'),
  'INV-5 the validated revenue equals daily_sales_totals, with corrections and another currency in the period');
select is((select r.foreign_revenue_count || ' ' || r.validated from public.dp_revenue_days(pg_temp.i('000a'), array[pg_temp.i('1003')], '2026-10-01', '2026-10-31') r), '1 0', 'REQ-40 revenue in another currency is counted and never added');
select is((select count(*) from public.dp_revenue_days(pg_temp.i('000b'), array[pg_temp.i('1001')], '2026-10-01', '2026-10-31') r), 0::bigint, 'INV-2 another organisation finds no revenue of this one');
select is((select count(*) from public.dp_day_state(pg_temp.i('000b'), array[pg_temp.i('1001'), pg_temp.i('1002')], '2026-10-01', '2026-10-31') r)
        + (select count(*) from public.dp_day_figures(pg_temp.i('000b'), array[pg_temp.i('1001')], '2026-10-01', '2026-10-31') r), 0::bigint, 'INV-2 another organisation finds no day state and no figures of this one');

-- ── the state of a day ──────────────────────────────────────────────────────────────────────────────
select is(pg_temp.states('1001'), '01C 02C 03C 04W 05N 06N 07R 08C 09C 10W 11W 12N 13N 14N 15C 16R 17W 18W 19C 20C 21C 22C 23C 24W 25W 26C 27C 28R 29R 30R 31W', 'REQ-33 the state of each day of October');
select is((select string_agg(to_char(s.work_date, 'DD') || ' ' || s.pending_attendance || s.pending_timesheets || s.pending_machine_use || ' ' || s.complete, ', ' order by s.work_date)
             from public.dp_day_state(pg_temp.i('000a'), array[pg_temp.i('1002')], '2026-10-12', '2026-10-16') s), '12 100 false, 13 010 false, 14 001 false, 15 000 true, 16 100 false',
  'a waiting field record also makes the home project of that person or machine not complete: the home project of Bagus on 12 October');
select is((select string_agg(to_char(s.work_date, 'DD') || ' ' || s.pending_attendance || s.pending_timesheets || s.pending_machine_use || ' ' || s.complete, ', ' order by s.work_date)
             from public.dp_day_state(pg_temp.i('000a'), array[pg_temp.i('1001')], '2026-10-12', '2026-10-15') s), '12 100 false, 13 010 false, 14 001 false, 15 000 true',
  'a waiting field record also makes the home project of that person or machine not complete: the home project of Citra on 13 and of the crane on 14 October');
update people_home_projects set project_id = pg_temp.i('1001') where worker_id = pg_temp.i('2002') and starts_on = '2026-06-01';
select is((select s.pending_attendance from public.dp_day_state(pg_temp.i('000a'), array[pg_temp.i('1001')], '2026-10-12', '2026-10-12') s), 1, 'a record that waits on its own home project counts once');
update people_home_projects set project_id = pg_temp.i('1002') where worker_id = pg_temp.i('2002') and starts_on = '2026-06-01';

-- ── profit and expected profit ──────────────────────────────────────────────────────────────────────
select is(pg_temp.fig('1001', '2026-10-01', 'fixed') || ' ' || pg_temp.fig('1001', '2026-10-01', 'variable') || ' ' || pg_temp.fig('1001', '2026-10-01', 'estimate') || ' ' || pg_temp.fig('1001', '2026-10-01', 'profit'), '100 200 150 700.00', 'REQ-30 revenue minus fixed and variable cost is the profit');
select ok(pg_temp.fig('1001', '2026-10-05', 'state') = 'not_complete' and pg_temp.fig('1001', '2026-10-05', 'profit') is null and pg_temp.fig('1001', '2026-10-05', 'revenue_validated') is null, 'REQ-34 a day with only a submitted report has no profit so far');
select is(pg_temp.fig('1001', '2026-10-05', 'expected_profit'), '170.00', 'REQ-34 the expected profit adds the revenue that waits and subtracts the cost that waits, without a validated report');
select is(pg_temp.fig('1001', '2026-10-06', 'profit') || ' ' || pg_temp.fig('1001', '2026-10-06', 'expected_profit'), '300.00 300.00', 'REQ-34 a day with a validated report and a waiting correction shows both figures');
select ok(pg_temp.fig('1001', '2026-10-01', 'state') = 'complete' and pg_temp.fig('1001', '2026-10-01', 'expected_profit') is null, 'REQ-34 a complete day has no expected profit');
select ok(pg_temp.fig('1001', '2026-10-07', 'profit') is null and pg_temp.fig('1001', '2026-10-07', 'fixed') = '80', 'REQ-32 a day without a report keeps its cost and shows no profit');
select is(pg_temp.fig('1001', '2026-10-03', 'state') || ' ' || pg_temp.fig('1001', '2026-10-03', 'working') || ' ' || pg_temp.fig('1001', '2026-10-03', 'profit'), 'complete false 500.00', 'REQ-16 revenue on a non-working day counts');
select is((select string_agg(pg_temp.fig('1001', d, 'cost_incomplete') || ' ' || pg_temp.fig('1001', d, 'counted') || ' ' || pg_temp.fig('1001', d, 'revenue_missing_count') || ' ' || coalesce(pg_temp.fig('1001', d, 'profit'), '-'), ', ' order by d)
             from unnest(array['2026-10-08', '2026-10-09', '2026-10-15']::date[]) d), 'true false 0 590.00, true false 1 0, true false 0 895.00', 'REQ-40 work without a rate, a cost without a price and another currency each mark the day and keep it out of the comparison');
select is(pg_temp.fig('1002', '2026-10-19', 'state') || ' ' || coalesce(pg_temp.fig('1002', '2026-10-19', 'expected_profit'), 'unknown'), 'not_complete unknown', 'REQ-34 waiting work without a rate leaves the expected profit unknown');
select ok(pg_temp.fig('1003', '2026-10-01', 'profit') is null and pg_temp.fig('1003', '2026-10-01', 'cost_incomplete') = 'true', 'REQ-40 a project in another currency shows no profit');

-- ── the page ────────────────────────────────────────────────────────────────────────────────────────
select is((select string_agg(k, ', ' order by k collate "C") from oct, jsonb_object_keys(j) k), 'advances, currency, days, groups, leftOut, notInDailyProfit, notices, payAccess, projectCurrencyMismatch, projectName, projectStart, summary', 'the page has every key of the contract');
select is((select string_agg(k, ', ' order by k collate "C") from oct, jsonb_object_keys(j -> 'days' -> 0) k),
  'byGroup, cost, costIncomplete, counted, date, estimate, estimateFixed, estimateVariable, expectedProfit, failed, fixed, foreign, margin, pendingCost, profit, revenueMissingCount, revenueValidated, revenueWaiting, state, unused, variable, working', 'a day has every key of the contract');
select is((select string_agg(distinct (select string_agg(k, ', ' order by k collate "C") from jsonb_object_keys(g.value) k), ' | ') from oct, jsonb_array_elements(j -> 'days') d, jsonb_each(d -> 'byGroup') g),
  'amount, estimate, failed, foreign, foreignCount, missingCount, peopleCount, unused, unusedMachines, unusedPeople', 'every cost group has every key of the contract');
select is((select jsonb_array_length(j -> 'days') || ' ' || (j -> 'days' -> 0 ->> 'date') || ' ' || (j -> 'days' -> 30 ->> 'date') || ' ' || (select min((select count(*) from jsonb_object_keys(d -> 'byGroup'))) from jsonb_array_elements(j -> 'days') d) from oct),
  '31 2026-10-01 2026-10-31 8', 'REQ-31 every day of the period comes back in date order, with the eight groups');
select is((select (j -> 'summary') - 'trend' - 'unused' from oct), '{"revenue": 7800.00, "fixed": 240, "variable": 2375, "profit": 5185.00, "margin": 0.6647, "estimateFixed": 0, "estimateVariable": 150, "countedDays": 10, "averageProfit": 93.00,
  "best": {"date": "2026-10-01", "profit": 700.00}, "worst": {"date": "2026-10-02", "profit": -200.00}, "lossDays": 4, "noReportDays": 5, "noReportCost": 80, "notCompleteDays": 5, "costIncompleteDays": 3, "failedDays": 0}'::jsonb,
  'REQ-32 average, best, worst and loss days use complete days with every cost known, and the totals use every day');
select is(pg_temp.oct('01', 'margin') || ' ' || coalesce(pg_temp.oct('09', 'margin'), 'none'), '0.7000 none', 'REQ-30 the margin stays empty without revenue');
select is((select j -> 'summary' -> 'trend' from oct), '{"state": "negative", "average": -10.00, "days": 7}'::jsonb, 'REQ-36 the last 7 complete working days average below zero');
select is(pg_temp.page('00a1', '1001', '2026-10-20', '2026-10-23') -> 'summary' -> 'trend', '{"state": "positive", "average": 60.00, "days": 7}'::jsonb, 'REQ-36 the trend looks back before the start of a short period');
select is(pg_temp.page('00a1', '1001', '2026-10-20', '2026-10-22') -> 'summary' -> 'trend', '{"state": "not_enough", "average": null, "days": 6}'::jsonb, 'REQ-36 six days are not enough');
select is((pg_temp.page('00a1', '1001', '2026-11-10', '2026-11-20') -> 'summary' -> 'trend' ->> 'days') || ' ' || (pg_temp.page('00a1', '1001', '2026-10-01', '2026-11-20') -> 'summary' -> 'trend' ->> 'days'), '2 2', 'REQ-36 the trend looks back 28 days from the end, whatever the start of the period is');
select is(pg_temp.oct('15', 'foreign')::jsonb, '[{"currency": "SGD", "amount": 7.00, "equivalent": null, "rate": null, "rateDate": null}, {"currency": "USD", "amount": 1200.00, "equivalent": 18000000.00, "rate": 15000.000000, "rateDate": "2026-10-13"}]'::jsonb,
  'REQ-40 another currency stands apart with the latest rate at or before the day, and without one the equivalent is unknown');
select is(pg_temp.val('00a1', $q$select rate || ' ' || rate_date from public.fx_rate_on('USD', 'IDR', '2026-10-15')$q$), '15000.000000 2026-10-13', 'REQ-40 the rate equals fx_rate_on');
select is((select (j -> 'advances') || (j -> 'notices') || (j -> 'leftOut') || jsonb_build_object('erp', j -> 'notInDailyProfit') from oct), '{"count": 2, "outstanding": 1500000.00, "rentalBillsWaiting": 3, "billsWithoutDay": 4, "people": 0, "machines": 0, "erp": null}'::jsonb,
  'REQ-39 advances, waiting bills and counts stand beside the profit');
select is((select coalesce(j -> 'summary' ->> 'profit', 'none') || ' ' || (j ->> 'projectCurrencyMismatch') || ' ' || jsonb_array_length(j -> 'days') from (select pg_temp.page('00a1', '1003', '2026-10-01', '2026-10-31') j) x), 'none true 31', 'REQ-40 a project in another currency has no period total');
insert into daily_cost_groups (org_id, group_key, name, mark) values (pg_temp.i('000a'), 'materials', 'Goods', 'fixed');
select is((select (j -> 'summary' ->> 'fixed') || ' ' || (j -> 'summary' ->> 'variable') || ' ' || (j -> 'summary' ->> 'profit') from (select pg_temp.page('00a1', '1001', '2026-10-01', '2026-10-31') j) x), '1360 1255 5185.00', 'INV-1, REQ-38 a mark moves a cost to the other column and changes no profit');
select is((select (j -> 'summary' ->> 'estimateFixed') || ' ' || (j -> 'summary' ->> 'estimateVariable') || ' ' || (j -> 'days' -> 0 ->> 'estimateFixed') || ' ' || (j -> 'days' -> 0 ->> 'estimateVariable') from (select pg_temp.page('00a1', '1001', '2026-10-01', '2026-10-31') j) x), '150 0 150 0', 'REQ-38 the estimate stands on the side of its cost group');
delete from daily_cost_groups where org_id = pg_temp.i('000a');
select is(pg_temp.oct('01', 'estimateFixed') || ' ' || pg_temp.oct('01', 'estimateVariable') || ' ' || pg_temp.oct('01', 'estimate'), '0 150 150', 'an estimate of a variable group is no estimate of the fixed cost');

-- ── the sums of a day ───────────────────────────────────────────────────────────────────────────────
select is(pg_temp.oct('05', 'cost') || ' ' || pg_temp.oct('05', 'pendingCost') || ' ' || (pg_temp.oct('05', 'revenueWaiting')::numeric - pg_temp.oct('05', 'cost')::numeric - pg_temp.oct('05', 'pendingCost')::numeric - pg_temp.oct('05', 'expectedProfit')::numeric),
  '100 30 0.00', 'REQ-34 the day states its cost and the cost that waits, without a validated report');
select is((select string_agg(x ->> 'date', ', ') from oct, jsonb_array_elements(j -> 'days') x where (x ->> 'cost')::numeric is distinct from (x ->> 'fixed')::numeric + (x ->> 'variable')::numeric
    or (x -> 'pendingCost' = 'null'::jsonb) <> (x -> 'expectedProfit' = 'null'::jsonb)), null, 'REQ-34 the cost that waits comes back with an expected profit only');
select is((select (j ->> 'projectName') || ' ' || coalesce(j ->> 'projectStart', 'no start') from oct), 'Warehouse South no start', 'the page names its project');
update projects set start_date = '2026-12-01', short_name = ' South ' where id = pg_temp.i('1001');
select is((select (j ->> 'projectName') || ' ' || (j ->> 'projectStart') from (select pg_temp.page('00a1', '1001', '2026-10-01', '2026-10-01') j) x), 'South 2026-12-01', 'the page names the project by its short name, with its start date');
update projects set start_date = null, short_name = null where id = pg_temp.i('1001');
savepoint loss;
set local session_replication_role = replica;
select pg_temp.report('916', '001', '2026-09-16', 'validated', 1, 10);
set local session_replication_role = origin;
select pg_temp.cost('1001', '2026-09-16', 'materials', 50, missing => 1);
select is((select concat_ws(' ', d ->> 'state', d ->> 'profit', d ->> 'costIncomplete', d ->> 'counted', s ->> 'lossDays', coalesce(s ->> 'worst', 'no worst'), s ->> 'costIncompleteDays')
             from (select j -> 'days' -> 0 as d, j -> 'summary' as s from (select pg_temp.page('00a1', '1001', '2026-09-16', '2026-09-16') j) x) y), 'complete -40.00 true false 0 no worst 1', 'REQ-40 a day with a cost that is not complete and a profit below zero is no loss day');
rollback to savepoint loss;

-- ── a part that cannot be read ──────────────────────────────────────────────────────────────────────
savepoint broken;
create or replace function public.dp_cost_fuel(p_org uuid, p_projects uuid[], p_from date, p_to date) returns setof public.dp_cost_row language plpgsql stable security definer set search_path = public, pg_temp as $$
begin return next row(p_projects[1], p_from, 'fuel', 5555, 0, 0, 0, 0, 0, '{}'::jsonb, 1, null, false)::public.dp_cost_row; raise exception 'secret text of a failure'; end $$;
set local client_min_messages = error;
select is((select string_agg(c.failed || ' ' || coalesce(c.work_date::text, 'range') || ' ' || coalesce(c.amount::text, 'none'), ', ') from public.dp_cost_core(pg_temp.i('000a'), array[pg_temp.i('1001'), pg_temp.i('1002')], '2026-10-01', '2026-10-31') c where c.group_key = 'fuel'),
  'true range none, true range none', 'REQ-43 a cost function that fails leaves one failed row for each project and no partial row');
create temp table bad as select pg_temp.page('00a1', '1001', '2026-10-01', '2026-10-31') as j;
select is((select (d ->> 'failed') || ' ' || coalesce(d ->> 'profit', '-') || ' ' || coalesce(d ->> 'variable', '-') || ' ' || (d ->> 'fixed') || ' ' || (d ->> 'counted') || ' ' || (d -> 'byGroup' -> 'fuel' ->> 'failed') || ' ' || coalesce(d -> 'byGroup' -> 'fuel' ->> 'amount', '-') || ' ' || (d -> 'byGroup' -> 'materials' ->> 'amount')
             from bad, jsonb_array_elements(j -> 'days') d where d ->> 'date' = '2026-10-01'), 'true - - 100 false true - 200', 'REQ-43 the day shows the failed group, keeps the groups that were read and shows no profit');
select is((select (j -> 'summary') - array['trend', 'estimateFixed', 'estimateVariable', 'noReportDays', 'noReportCost', 'notCompleteDays', 'costIncompleteDays'] from bad),
  '{"revenue": null, "fixed": null, "variable": null, "profit": null, "margin": null, "unused": null, "countedDays": 0, "averageProfit": null, "best": null, "worst": null, "lossDays": 0, "failedDays": 31}'::jsonb, 'REQ-43 no period total while a day could not be read');
select is((select (j -> 'total') || jsonb_build_object('rows', jsonb_array_length(j -> 'rows')) from (select pg_temp.list('00a1', '2026-10-01', '2026-10-31') j) x), '{"profit": null, "revenue": null, "margin": null, "lossDays": 0, "notCompleteDays": 9, "rows": 3}'::jsonb, 'REQ-43 the list shows no total while a project could not be read');
select ok((select j::text from bad) !~ 'secret text' and pg_temp.day('00a1', '1001', '2026-10-01')::text !~ 'secret text', 'REQ-43 the text of the error never leaves the database');
rollback to savepoint broken;

-- ── the projects side by side ───────────────────────────────────────────────────────────────────────
select is((select string_agg((r ->> 'projectName') || ' ' || coalesce(r ->> 'profit', '-') || ' ' || (r ->> 'lossDays') || ' ' || (r ->> 'trend') || ' ' || (r ->> 'notCompleteDays'), ', ' order by o) from jsonb_array_elements(pg_temp.list('00a1', '2026-10-01', '2026-10-31') -> 'rows') with ordinality x(r, o)),
  'Warehouse South 5185.00 4 negative 5, Dollar Jetty - 0 not_enough 0, Harbour Road 500.00 0 not_enough 4', 'REQ-41 the projects with a negative trend come first, and a project that is only a tender is not listed');
select is(pg_temp.list('00a1', '2026-10-01', '2026-10-31') -> 'total', '{"profit": 5685.00, "revenue": 8300.00, "margin": 0.6849, "lossDays": 4, "notCompleteDays": 9}'::jsonb, 'REQ-41 the total adds the listed projects in the currency of the organisation');
select is((select (j ->> 'managedOnly') || ' ' || (select string_agg(r ->> 'projectName', ', ') from jsonb_array_elements(j -> 'rows') r) from (select pg_temp.list('00a4', '2026-10-01', '2026-10-31') j) x), 'true Warehouse South', 'REQ-41 a Project Manager lists the projects they manage');
select is((select string_agg(w.label || ' ' || (x.j ->> 'managedOnly') || jsonb_array_length(x.j -> 'rows'), ', ' order by w.k) from who w cross join lateral (select pg_temp.list(w.k, '2026-10-01', '2026-10-31') j) x where w.k in ('00a2', '00a6', '00a7', '00a8', '00c1')),
  'Finance false3, PCM false3, OM false3, HR Officer false0, Other Admin false1', 'REQ-28 each role lists the projects it reads');
select is((select string_agg(r ->> 'projectName', ', ') from jsonb_array_elements(pg_temp.val('00a5', format($q$select public.daily_profit_projects('{"from":"2026-10-01","to":"2026-10-31","project_ids":["%s","%s","%s","no id"]}')$q$, pg_temp.i('1001'), pg_temp.i('1002'), pg_temp.i('1009')))::jsonb -> 'rows') r),
  'Harbour Road', 'INV-2, REQ-28 a named project without the right is left out');

create function pg_temp.file(u text, f text, t text) returns jsonb language sql as $$ select pg_temp.val(u, format($q$select public.daily_profit_projects('{"from":"%s","to":"%s","days":true}')$q$, f, t))::jsonb $$;
create temp table file as select w.k, pg_temp.file(w.k, '2026-10-01', '2026-10-31') as j from who w where w.k in ('00a1', '00a4');
select is((select string_agg((r ->> 'projectName') || ' ' || (r -> 'days' = pg_temp.page('00a1', right(r ->> 'projectId', 4), '2026-10-01', '2026-10-31') -> 'days'), ', ' order by o) from file, jsonb_array_elements(j -> 'rows') with ordinality x(r, o) where k = '00a1'),
  'Warehouse South true, Dollar Jetty true, Harbour Road true', 'REQ-42 the file reads the days of every listed project in one answer, each equal to its page');
select is((select (j - 'payAccess') #- '{rows,0,days}' #- '{rows,1,days}' #- '{rows,2,days}' from file where k = '00a1'), pg_temp.list('00a1', '2026-10-01', '2026-10-31'), 'REQ-42 the days are added to the list and change nothing in it');
select is((select string_agg((j ->> 'payAccess') || ' ' || jsonb_array_length(j -> 'groups') || ' ' || jsonb_array_length(j -> 'rows'), ', ' order by k) from file), 'full 8 3, total 8 1', 'REQ-42 the file names the cost groups and holds the projects of its reader');

-- ── one day with its records: 14 September, 22 working days in the month ────────────────────────────
-- Zulfa has no record (10,000,000 / 22 = 454,545.45 unused). Bagus works 6 h here and 2 h on Harbour Road (340,909.09 here). Citra books 8 h at 50,000.
-- The crane stands still (22,000,000 / 22). The loader works 5 h at 100,000 and takes 40 litres.
insert into fx_hours values (pg_temp.i('2002'), pg_temp.i('1001'), '2026-09-14', 6), (pg_temp.i('2002'), pg_temp.i('1002'), '2026-09-14', 2), (pg_temp.i('2003'), pg_temp.i('1001'), '2026-09-14', 8);
set local session_replication_role = replica;
select pg_temp.report('914', '001', '2026-09-14', 'validated', 40, 5000000);
insert into companies (id, org_id, name, type) values (pg_temp.i('9001'), pg_temp.i('000a'), 'Vendor Works', 'Vendor');
insert into crews (id, org_id, code, name, kind, vendor_company_id) values (pg_temp.i('9002'), pg_temp.i('000a'), 'V1', 'Vendor crew', 'vendor', pg_temp.i('9001'));
update dsr_progress_lines set crew_id = pg_temp.i('9002') where report_id = pg_temp.i('7914');
insert into subcontractor_rate_lines (org_id, vendor_company_id, boq_item_id, unit, rate, currency, effective_from, version) values (pg_temp.i('000a'), pg_temp.i('9001'), pg_temp.i('5001'), 'm', 2500, 'IDR', '2026-09-01', 1);
insert into attendance_days (id, org_id, worker_id, work_order_id, project_id, work_date, status, hours, source, submitted_at, approved_at) values (pg_temp.i('a001'), pg_temp.i('000a'), pg_temp.i('2002'), pg_temp.i('4001'), pg_temp.i('1001'), '2026-09-14', 'present', 6, 'roster_tick', now(), now());
insert into timesheets (id, org_id, user_id, week_start_date, status, approved_at) values (pg_temp.i('8002'), pg_temp.i('000a'), pg_temp.i('00b3'), '2026-09-14', 'Approved', now());
insert into timesheet_entries (id, org_id, timesheet_id, project_id, entry_date, hours) values (pg_temp.i('8003'), pg_temp.i('000a'), pg_temp.i('8002'), pg_temp.i('1001'), '2026-09-14', 8);
insert into equipment_rental_terms (org_id, asset_id, vendor_id, rate, basis, currency, rented_from) values (pg_temp.i('000a'), pg_temp.i('3002'), pg_temp.i('9001'), 100000, 'hour', 'IDR', '2026-09-01');
insert into equipment_usage_entries (id, org_id, asset_id, project_id, work_date, quantity, unit, kind, fuel_litres, status, author_id, approved_at) values (pg_temp.i('b001'), pg_temp.i('000a'), pg_temp.i('3002'), pg_temp.i('1001'), '2026-09-14', 5, 'hours', 'work', 40, 'Approved', pg_temp.i('00a9'), now());
insert into expense_claims (id, org_id, kind, claim_number, claimant_id, project_id, title, currency, amount, status) values (pg_temp.i('c001'), pg_temp.i('000a'), 'claim', 'EXP-1', pg_temp.i('00b3'), pg_temp.i('1001'), 'Trip', 'IDR', 75000, 'Approved'),
  (pg_temp.i('c002'), pg_temp.i('000a'), 'advance', 'ADV-1', pg_temp.i('00b3'), pg_temp.i('1001'), 'Advance', 'IDR', 999, 'Paid');
insert into expense_claim_lines (org_id, claim_id, expense_date, expense_type, description, amount) select pg_temp.i('000a'), pg_temp.i(c), '2026-09-14', (enum_range(null::expense_type))[1], 'Taxi for Zulfa Aminah', a from (values ('c001', 75000), ('c002', 999)) v(c, a);
insert into stock_items (id, org_id, code, name, unit_id) values (pg_temp.i('d001'), pg_temp.i('000a'), 'S1', 'Welding rod', pg_temp.i('d000'));
insert into stock_documents (id, org_id, number, kind, status, warehouse_id, project_id, occurred_on, created_by, posted_by, posted_at) values (pg_temp.i('d002'), pg_temp.i('000a'), 'ISS-1', 'issue', 'Posted', pg_temp.i('d000'), pg_temp.i('1001'), '2026-09-14', pg_temp.i('00a9'), pg_temp.i('00a9'), now());
insert into stock_ledger (org_id, document_id, line_id, item_id, warehouse_id, kind, qty_delta, value_delta, qty_after, value_after, occurred_on, posted_by) overriding system value
  values (pg_temp.i('000a'), pg_temp.i('d002'), pg_temp.i('d003'), pg_temp.i('d001'), pg_temp.i('d000'), 'issue', -12, -120000, 0, 0, '2026-09-14', pg_temp.i('00a9'));
insert into procurements (id, org_id, project_id, title, status, currency, pr_number) values (pg_temp.i('e001'), pg_temp.i('000a'), pg_temp.i('1001'), 'Steel plate', 'Ordered', 'IDR', 'PR-1');
insert into procurement_receipts (id, org_id, procurement_id, gr_number, receipt_date, status) values (pg_temp.i('e002'), pg_temp.i('000a'), pg_temp.i('e001'), 'GR-1', '2026-09-14', 'Complete');
set local session_replication_role = origin;
select pg_temp.cost('1001', '2026-09-14', 'people_monthly', 795454.54, 454545.45, records => 2), pg_temp.cost('1001', '2026-09-14', 'people_day_hour', 400000), pg_temp.cost('1001', '2026-09-14', 'machines_monthly', 1000000, 1000000),
  pg_temp.cost('1001', '2026-09-14', 'machines_day_hour', 500000, estimate => 500000), pg_temp.cost('1001', '2026-09-14', 'subcontractors', 90000), pg_temp.cost('1001', '2026-09-14', 'materials', 420000, estimate => 300000), pg_temp.cost('1001', '2026-09-14', 'expenses', 75000);
insert into fx_people values (pg_temp.i('2001'), 'Zulfa Aminah', 'ZQ-1', 'no_rate', 3), (pg_temp.i('2002'), 'Bagus Prakoso', 'ZQ-2', 'no_rate_no_home', 2), (pg_temp.i('2003'), 'Citra Lestari', 'ZQ-3', 'uncharged_days', 4), (pg_temp.i('2004'), 'Dewi Anggraini', 'ZQ-4', 'no_record_no_home', 0);
insert into fx_machines values (pg_temp.i('3001'), 'Crane', 'M-1', 'no_cost', 0);

create temp table sep as select pg_temp.day('00a1', '1001', '2026-09-14') as j;
select is((select string_agg((r ->> 'groupKey') || ' ' || (r ->> 'kind') || ' ' || (r ->> 'label') || ' ' || coalesce(r ->> 'hours', '-') || ' ' || coalesce(r ->> 'amount', '-') || case when (r ->> 'unused')::boolean then ' unused' else '' end || case when (r ->> 'isEstimate')::boolean then ' estimate' else '' end, E'\n' order by o)
             from sep, jsonb_array_elements(j -> 'records') with ordinality x(r, o)),
  E'people_monthly attendance Zulfa Aminah - 454545.45 unused\npeople_monthly attendance Bagus Prakoso 6 340909.09\nmachines_monthly machine_use M-1 · Crane - 1000000.00 unused\npeople_day_hour timesheet Citra Lestari 8 400000.00\n'
  'machines_day_hour rent M-2 · Loader 5.00 500000.00 estimate\nsubcontractors progress Vendor Works · Weld pipe · 40 m - 100000.00\nsubcontractors progress  - -10000.00\nfuel fuel M-2 · Loader · 40 L - -\n'
  'materials receipt GR-1 · Steel plate - 300000.00 estimate\nmaterials stock_issue ISS-1 · Welding rod - 120000.00\nexpenses expense EXP-1 · ' || (enum_range(null::expense_type))[1]::text || ' · Taxi for Zulfa Aminah - 75000.00',
  'REQ-37 each group opens to its records, and a bill that changed the estimate is one row of its own');
select is((select string_agg(g.key, ', ') from sep, jsonb_each(j -> 'cells' -> 'byGroup') g where (g.value ->> 'amount')::numeric <> coalesce((select sum((r ->> 'amount')::numeric) from jsonb_array_elements(j -> 'records') r where r ->> 'groupKey' = g.key), 0)), null,
  'REQ-37 the records of each group add up to the amount of the group');
select is((select (j -> 'cells' ->> 'profit') || ' ' || (j -> 'cells' ->> 'unused') || ' ' || (j -> 'cells' -> 'byGroup' -> 'people_monthly' ->> 'unusedPeople') || ' ' || (j -> 'cells' -> 'byGroup' -> 'machines_monthly' ->> 'unusedMachines') || ' ' || (j -> 'changes' -> 0 ->> 'oldProfit') from sep),
  '1719545.46 1454545.45 1 1 987654.32', 'REQ-18 the pay right shows the unused amount with the person and the machine behind it, and both profits of a change');
select is((select (pg_temp.page('00a1', '1001', '2026-09-14', '2026-09-14') -> 'days' -> 0) - 'x' from sep), (select j -> 'cells' from sep), 'the day and the page show the same figures');
update fx_cost set amount = 480000 where group_key = 'people_day_hour' and work_date = '2026-09-14';
insert into fx_hours values (pg_temp.i('2001'), pg_temp.i('1001'), '2026-09-15', 5), (pg_temp.i('2003'), pg_temp.i('1001'), '2026-09-15', 8);
update fx_segments set basis = 'daily', amount = 320000 where worker_id = pg_temp.i('2001');
select pg_temp.cost('1001', '2026-09-15', 'people_day_hour', 700000, records => 2);
select is((select string_agg((r ->> 'label') || ' ' || coalesce(r ->> 'amount', 'not shown'), ', ' order by o) from jsonb_array_elements(pg_temp.day('00a1', '1001', '2026-09-15') -> 'records') with ordinality x(r, o) where r ->> 'groupKey' = 'people_day_hour'),
  'Citra Lestari not shown, Zulfa Aminah not shown,  700000', 'REQ-37 amounts of people that do not add up to the group are not shown as if they were right');
update fx_segments set basis = 'monthly', amount = 10000000 where worker_id = pg_temp.i('2001');
update fx_cost set amount = 400000 where group_key = 'people_day_hour' and work_date = '2026-09-14';
delete from fx_cost where work_date = '2026-09-15'; delete from fx_hours where work_date = '2026-09-15';
select is((select string_agg((c ->> 'id') || ' ' || (c ->> 'causes'), ', ' order by o) from sep, jsonb_array_elements(j -> 'changes') with ordinality x(c, o)), pg_temp.i('f001') || ' ["record"], ' || pg_temp.i('f002') || ' ["bill"]', 'REQ-27 the day gives its own changes, and each one has its id');
select is((select string_agg(right(r ->> 'id', 3) || ' ' || (r ->> 'status'), ', ' order by o) from jsonb_array_elements(pg_temp.day('00a1', '1001', '2026-10-06') -> 'reports') with ordinality x(r, o)), '106 validated, 206 waiting_check', 'REQ-37 the day names its reports with their state');
select is((select string_agg(right(r ->> 'id', 3), ', ') from jsonb_array_elements(pg_temp.day('00a1', '1002', '2026-10-15') -> 'reports') r), '415', 'REQ-37 a replaced report is no report of the day');

-- ── the pay rule ────────────────────────────────────────────────────────────────────────────────────
-- Every answer that a reader gets, as one text
create temp table answers as
  select w.k, w.label, concat_ws(E'\n', pg_temp.page(w.k, '1001', '2026-09-01', '2026-09-30'), pg_temp.page(w.k, '1001', '2026-10-01', '2026-10-31'), pg_temp.file(w.k, '2026-09-01', '2026-09-30'), pg_temp.day(w.k, '1001', '2026-09-14'),
           pg_temp.day(w.k, '1001', '2026-10-12'), pg_temp.day(w.k, '1001', '2026-10-13'), pg_temp.left_out(w.k)) as t from who w where w.k in ('00a1', '00a2', '00a3', '00a4', '00a6', '00a7');
create temp table secrets (what text, s text);
insert into secrets select 'name of ' || name, name from people where org_id = pg_temp.i('000a') union all select 'id of ' || name, id::text from people where org_id = pg_temp.i('000a') union all select 'code of ' || name, code from people where org_id = pg_temp.i('000a')
  union all select 'login of Citra', pg_temp.i('00b3')::text union all select 'login name', 'Login of Citra' union all select 'attendance record', pg_temp.i('a001')::text union all select 'timesheet record', pg_temp.i('8003')::text
  union all values ('pay of Zulfa for the day', '454545.45'), ('pay of Bagus for the day', '340909.09'), ('unused amount', '1454545.45'), ('hours of a people group', '77.77'), ('old profit', '987654.32'), ('new profit', '123456.78'), ('old group', '876543.21'), ('new group', '765432.1');
select is((select string_agg(a.label || ': ' || s.what, ', ') from answers a, secrets s where a.k in ('00a4', '00a6', '00a7') and position(s.s in a.t) > 0), null,
  'INV-4 without the pay right the answers hold no name, id, code, pay, hours, unused amount, old profit or new profit of the fixture');
select is((select string_agg(distinct s.what, ', ') from answers a, secrets s where a.k in ('00a1', '00a2', '00a3') and s.what not in ('login of Citra', 'login name', 'hours of a people group') and position(s.s in a.t) = 0), null,
  'INV-4 the same search finds each of them in the answers of Admin, Finance and Executive, so the search works');
select is((select count(*) from answers where k in ('00a4', '00a6', '00a7') and length(t) > 20000), 3::bigint, 'INV-4 the searched answers are full answers');
create temp table masked as select w.k, pg_temp.day(w.k, '1001', '2026-09-14') as d, pg_temp.page(w.k, '1001', '2026-09-01', '2026-09-30') as p, pg_temp.file(w.k, '2026-09-01', '2026-09-30') as f from who w where w.k in ('00a4', '00a6', '00a7');
select is((select count(*) from masked m, jsonb_path_query(jsonb_build_array(m.d, m.p, m.f), '$.**.unused') u where jsonb_typeof(u) = 'number')
        + (select count(*) from masked m, jsonb_array_elements(m.d -> 'records') r where (r ->> 'unused')::boolean and r ->> 'amount' is not null), 0::bigint, 'INV-4 without the pay right no unused amount of a day, a group, the period or a record');
select is((select string_agg(distinct (m.d ->> 'payAccess') || ' ' || (select string_agg((r ->> 'groupKey') || ' ' || (r ->> 'kind') || ' ' || coalesce(r ->> 'hours', 'no hours') || ' ' || (r ->> 'amount'), ', ' order by o) from jsonb_array_elements(m.d -> 'records') with ordinality x(r, o) where r ->> 'groupKey' like 'people%'), '|') from masked m),
  'total people_monthly people_total no hours 795454.54, people_day_hour people_total no hours 400000', 'REQ-29 without the pay right a people group is one total without hours');
select is((select string_agg(distinct (m.d -> 'cells' ->> 'fixed') || ' ' || (m.d -> 'cells' -> 'byGroup' -> 'people_monthly' ->> 'peopleCount') || ' ' || (m.d -> 'cells' -> 'byGroup' -> 'people_monthly' ->> 'unusedPeople') || ' ' || (m.d -> 'cells' -> 'byGroup' -> 'machines_monthly' ->> 'unusedMachines'), '|') from masked m),
  '1795454.54 2 1 1', 'REQ-18 fixed cost stays the same and the counts of people and machines stay');
select is((select string_agg(distinct (m.d -> 'changes' -> 0) - 'id' - 'projectId' - 'settledAt' #>> '{}', '|') from masked m), (jsonb_build_object('date', '2026-09-14', 'causes', jsonb_build_array('record'), 'oldProfit', null, 'newProfit', null, 'groups', '[]'::jsonb, 'amountsShown', false))::text, 'REQ-27 without the pay right a change keeps its cause and date only');

-- ── who reads, and bad input ────────────────────────────────────────────────────────────────────────
select is((select string_agg(w.label, ', ' order by w.k) from who w where pg_temp.val(w.k, format($q$select public.daily_profit_page('{"project_id":"%s","from":"2026-09-01","to":"2026-09-30"}') ->> 'currency'$q$, pg_temp.i('1001'))) = 'IDR'),
  'Admin, Finance, Executive, own PM, PCM, OM', 'REQ-28 who reads the page of a project');
select is((select string_agg(w.label, ', ' order by w.k) from who w where pg_temp.val(w.k, format($q$select public.daily_profit_day('{"project_id":"%s","date":"2026-09-14"}') -> 'cells' ->> 'date'$q$, pg_temp.i('1001'))) = '2026-09-14'),
  'Admin, Finance, Executive, own PM, PCM, OM', 'REQ-28 who reads the day of a project');
select is((select string_agg(distinct pg_temp.val(w.k, format($q$select public.%s$q$, format(c.f, pg_temp.i('1001')))), ', ') from who w, (values ('daily_profit_page(''{"project_id":"%s","from":"2026-09-01","to":"2026-09-30"}'')'), ('daily_profit_day(''{"project_id":"%s","date":"2026-09-14"}'')')) c(f)
            where w.k in ('00a5', '00a8', '00a9', '00b1', '00b2', '00b3', '00c1')), '42501 DP_ROLE, 42501 LIGHT_ACCOUNT', 'REQ-28 each other role gets a refusal on both, and a field account gets it before any right is read');
select is((select string_agg(distinct pg_temp.val('00a1', format('select public.daily_profit_page(%L)', p)), ', ') from unnest(array['{"from":"2026-09-01","to":"2026-09-30"}', '{"project_id":"x","from":"2026-09-01","to":"2026-09-30"}',
  '{"project_id":"32920000-0000-0000-0000-000000001009","from":"2026-09-01","to":"2026-09-30"}']) p), '42501 DP_ROLE', 'INV-2 a missing, a malformed and a foreign project get the same refusal');
select is((select string_agg(pg_temp.val('00a1', format($q$select public.daily_profit_projects('{"from":%s,"to":%s}')$q$, f, t)), ', ' order by o) from (values (1, '"2026-09-02"', '"2026-09-01"'), (2, '"2026-01-01"', '"2027-01-02"'), (3, 'null', '"2026-09-01"'), (4, '"2026-02-30"', '"2026-09-01"'), (5, '"1999-01-01"', '"1999-01-02"')) v(o, f, t)),
  '22023 DP_PERIOD, 22023 DP_PERIOD, 23514 DP_BAD_DATE, 23514 DP_BAD_DATE, 23514 DP_BAD_DATE', 'REQ-31 a period that is reversed, longer than 366 days or not a date is refused');
select is(jsonb_array_length(pg_temp.page('00a1', '1001', '2026-01-01', '2027-01-01') -> 'days'), 366, 'REQ-31 a period of 366 days is read');

-- ── the left-out list ───────────────────────────────────────────────────────────────────────────────
select is((select (j ->> 'peopleCount') || ' ' || (select string_agg((r ->> 'name') || ' ' || (r ->> 'reason'), ', ' order by o) from jsonb_array_elements(j -> 'people') with ordinality x(r, o)) || ' ' || (j ->> 'machineCount') || ' ' || (j -> 'machines' -> 0 ->> 'reason') from (select pg_temp.left_out('00a2') j) x),
  '4 Bagus Prakoso no_rate_no_home, Citra Lestari uncharged_days, Dewi Anggraini no_record_no_home, Zulfa Aminah no_rate 1 no_cost', 'REQ-11 the pay right lists every reason');
select is((select (j ->> 'peopleCount') || ' ' || (select string_agg((r ->> 'name') || ' ' || (r ->> 'reason'), ', ' order by o) from jsonb_array_elements(j -> 'people') with ordinality x(r, o)) || ' ' || (j ->> 'machinesListed') || (j ->> 'machines') || ' ' || (j::text ~* 'rate|cost|tarif|pay')::text from (select pg_temp.left_out('00a8') j) x),
  '1 Dewi Anggraini no_home false[] false', 'the HR Officer finds who has no home project and no word about a rate in the whole left-out answer');
select is((select string_agg(distinct (j ->> 'peopleCount') || (j ->> 'machineCount') || (j ->> 'peopleListed') || (j ->> 'people'), ', ') from (select pg_temp.left_out(k) j from unnest(array['00a4', '00a6', '00a7']) k) x), '11false[]', 'INV-4 a Project Manager gets the counts of the left-out list only');
select is(pg_temp.page('00a4', '1001', '2026-09-01', '2026-09-30') -> 'leftOut' || (pg_temp.page('00a1', '1001', '2026-09-01', '2026-09-30') -> 'leftOut' -> 'people'), '[{"people": 1, "machines": 1}, 4]'::jsonb, 'REQ-11 the page shows the count that the reader finds in the list');
select is((select (j ->> 'machinesListed') || ' ' || (j ->> 'peopleListed') || ' ' || jsonb_array_length(j -> 'machines') from (select pg_temp.left_out('00b1') j) x), 'true false 1', 'REQ-11 the Equipment Manager lists machines and no people');
select is((select (j ->> 'peopleCount') || ' ' || (j ->> 'machineCount') || ' ' || (j ->> 'people') || ' ' || (j ->> 'machines') || ' ' || (j ->> 'peopleListed') || (j ->> 'machinesListed') from (select pg_temp.left_out('00c1') j) x),
  '0 0 [] [] truetrue', 'INV-2 the Admin of another organisation finds none of the people and machines of this one');

-- ── the cost that exists only in the ledger ─────────────────────────────────────────────────────────
set local session_replication_role = replica;
insert into erp_gl_entry_mirror (org_id, erp_name, account, project, posting_date, debit, credit, is_cancelled, erp_docstatus, erp_modified, as_of) values
  (pg_temp.i('000a'), 'GL-1', '5100', 'L-1', '2026-09-10', 700, 0, false, 1, 'x', now()), (pg_temp.i('000a'), 'GL-2', '5100', 'L-1', '2026-09-20', 0, 50, false, 1, 'x', now()), (pg_temp.i('000a'), 'GL-3', '5100', 'L-1', '2026-09-21', 9000, 0, true, 2, 'x', now()),
  (pg_temp.i('000a'), 'GL-4', '5200', 'L-1', '2026-09-22', 9000, 0, false, 1, 'x', now()), (pg_temp.i('000a'), 'GL-5', '5100', 'L-2', '2026-09-22', 9000, 0, false, 1, 'x', now()), (pg_temp.i('000a'), 'GL-6', '5300', 'L-1', '2026-09-15', 25, 0, false, 1, 'x', now()),
  (pg_temp.i('000a'), 'GL-7', '5100', 'L-1', '2026-10-01', 9000, 0, false, 1, 'x', now()), (pg_temp.i('000b'), 'GL-8', '5100', 'L-1', '2026-09-22', 9000, 0, false, 1, 'x', now());
insert into daily_profit_settings (org_id, erp_only_accounts) values (pg_temp.i('000a'), '{5100,5300}');
select is(pg_temp.page('00a1', '1001', '2026-09-01', '2026-09-30') -> 'notInDailyProfit', 'null'::jsonb, 'REQ-44 no total without a connected ledger');
insert into external_org_bindings (org_id, external_tier, site_url, secret_ref, status, config) values (pg_temp.i('000a'), 'erpnext', 'https://ledger.example.com', 'x', 'active', jsonb_build_object('project_map', jsonb_build_object(pg_temp.i('1001'), 'L-1', pg_temp.i('1002'), 'L-2', pg_temp.i('1003'), 'L-2')));
set local session_replication_role = origin;
select is(pg_temp.page('00a4', '1001', '2026-09-01', '2026-09-30') -> 'notInDailyProfit', '{"amount": 675.00, "asOf": "2026-09-20"}'::jsonb, 'REQ-44 one total of the named accounts with its date, and no account');
select is(pg_temp.page('00a1', '1002', '2026-09-01', '2026-09-30') -> 'notInDailyProfit', 'null'::jsonb, 'INV-3 a ledger project that two projects share belongs to neither');

-- ── the days of a bill ──────────────────────────────────────────────────────────────────────────────
set local session_replication_role = replica;
insert into procurement_items (id, org_id, procurement_id, name, quantity, rate, stock_item_id) values (pg_temp.i('e003'), pg_temp.i('000a'), pg_temp.i('e001'), 'Diesel', 10, 1, pg_temp.i('d001')), (pg_temp.i('e004'), pg_temp.i('000a'), pg_temp.i('e001'), 'Plate', 1, 1, null);
insert into procurement_invoices (id, org_id, procurement_id, status, amount, currency, tax_treatment, tax_amount) values (pg_temp.i('e005'), pg_temp.i('000a'), pg_temp.i('e001'), 'Received', 10, 'IDR', 'exclusive', 0);
insert into dp_bill_covers (id, org_id, invoice_id, group_key, cover_from, cover_to) values (pg_temp.i('e006'), pg_temp.i('000a'), pg_temp.i('e005'), 'fuel', '2026-09-01', '2026-09-30');
set local session_replication_role = origin;
create function pg_temp.covers(u text) returns text language sql as $$ select pg_temp.val(u, format('select public.get_dp_bill_covers(%L)', pg_temp.i('e001'))) $$;
select is(pg_temp.covers('00a4')::jsonb, jsonb_build_object('covers', jsonb_build_array(jsonb_build_object('id', pg_temp.i('e006'), 'invoiceId', pg_temp.i('e005'), 'groupKey', 'fuel', 'assetId', null, 'assetCode', null, 'assetName', null, 'coverFrom', '2026-09-01', 'coverTo', '2026-09-30', 'check', false)), 'fuelLineIds', '[]'::jsonb),
  'REQ-26 the days of a bill, and no fuel line while the organisation names no fuel');
update daily_profit_settings set fuel_item_ids = array[pg_temp.i('d001')] where org_id = pg_temp.i('000a');
select is((select string_agg(label || ' ' || case when a like '{%' then a::jsonb ->> 'fuelLineIds' else a end, ', ' order by k) from (select w.k, w.label, pg_temp.covers(w.k) a from who w where w.k in ('00a2', '00a4', '00a8', '00c1')) x),
  'Finance ["' || pg_temp.i('e003') || '"], own PM ["' || pg_temp.i('e003') || '"], HR Officer 42501 DP_ROLE, Other Admin P0002 DP_NOT_FOUND', 'REQ-26 a person who records the bill learns which of its lines are fuel, and nobody else does');

select is((select string_agg(p.proname, ', ') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.provolatile = 'v'
            and p.proname in ('dp_revenue_days', 'dp_day_state', 'dp_day_figures', 'dp_cost_core', 'dp_erp_only_total', 'dp_read_date', 'dp_read_period', 'dp_read_project', 'dp_unused_counts', 'dp_day_json', 'dp_period', 'dp_left_out_seen', 'dp_day_records',
                              'daily_profit_page', 'daily_profit_projects', 'daily_profit_day', 'daily_profit_left_out')), null, 'INV-7 no read of daily profit may write');
select is((select string_agg(p.proname, ', ') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('dp_read_date', 'dp_read_period', 'dp_read_project', 'dp_unused_counts', 'dp_day_json', 'dp_period', 'dp_left_out_seen', 'dp_day_records')
            and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))), null, 'INV-4 no client calls an internal function');
select * from finish();
rollback;
