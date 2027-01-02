-- 3298_daily_profit_settle.test.sql — daily profit: the record of a changed past day (REQ-27), the nightly run and the read of the record.
-- Migrations under test: 3298 and 3299. The machine, people and fuel cost is the real one. The cost of subcontractors, materials and expenses comes
-- from a fixture table, through functions that this test replaces inside its transaction. Every name and amount is made up.
-- MUTATION NOTES (break the tagged line in 3298 or 3299; the named assertion must go red; restore):
--   mut:dps_today ........... 'today is never sealed'                        mut:dps_failed ........ 'REQ-43 a day that could not be read'
--   mut:dps_shown ........... 'a day without a report'                       mut:dps_bill .......... 'fewer hours lower an estimate'
--   mut:dps_open ............ 'a bill and a record on one day'               mut:dps_setup_time .... 'a setting that was older than the seal'
--   mut:dps_setup_group ..... 'a fuel price does not explain a material cost' mut:dps_setup_day .... 'a cost that starts later'
--   mut:dps_changed ......... 'a second run changes nothing'
--   mut:dps_dated ........... 'REAL-1 the daily profit settings'
--   mut:dps_late ............ 'a bill that arrives 200 days late'            mut:dps_fault ......... 'a fault in one organisation'
--   mut:dpr_right (3295) .... 'REQ-28 who reads the record'                  mut:dpr_changes_mask (3296) ... 'INV-4 without the pay right'
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions, pg_temp;
select plan(59);
create function pg_temp.i(s text) returns uuid language sql immutable as $$ select ('32980000-0000-0000-0000-00000000' || s)::uuid $$;

-- ── two organisations. 000a is the one under test, 0001 sorts before it in the nightly run ──────────
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  (pg_temp.i('000a'), 'DPS Org', 'IDR', 'Asia/Jakarta', true), (pg_temp.i('0001'), 'DPS Other', 'IDR', 'Asia/Jakarta', true);
create temp table who (k text primary key, label text, role text, job text, org text);
insert into who values ('00a1', 'Admin', 'Admin', null, '000a'), ('00a2', 'Finance', 'Finance', null, '000a'), ('00a3', 'Executive', 'Executive', null, '000a'),
  ('00a4', 'own PM', 'Project Manager', null, '000a'), ('00a5', 'other PM', 'Project Manager', null, '000a'), ('00a6', 'PCM', 'Project Manager', 'project_control_manager', '000a'),
  ('00a7', 'OM', 'Project Manager', 'operational_manager', '000a'), ('00a8', 'HR Officer', 'Engineer', 'hr_officer', '000a'), ('00a9', 'Engineer', 'Engineer', null, '000a'),
  ('00b2', 'Field', 'Engineer', 'field_user', '000a'), ('00c1', 'Other Admin', 'Admin', null, '0001');
insert into auth.users (id, email) select pg_temp.i(k), 'dps-' || k || '@example.com' from who;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role)
  select pg_temp.i(k), pg_temp.i(org), label, 'dps-' || k || '@example.com', role::user_role, 'active', job from who;
insert into projects (id, org_id, name, status, currency, project_manager_id) values
  (pg_temp.i('1001'), pg_temp.i('000a'), 'Warehouse South', 'Ongoing Project', 'IDR', pg_temp.i('00a4')), (pg_temp.i('1002'), pg_temp.i('000a'), 'Harbour Road', 'Ongoing Project', 'IDR', pg_temp.i('00a5')),
  (pg_temp.i('1009'), pg_temp.i('0001'), 'Other site', 'Ongoing Project', 'IDR', null);
-- a crane of 22,000,000 a month: October 2026 has 22 working days, so each of them costs 1,000,000
insert into equipment_assets (id, org_id, code, name, ownership) values (pg_temp.i('3001'), pg_temp.i('000a'), 'M-1', 'Crane', 'owned');
insert into equipment_home_projects (org_id, asset_id, project_id, starts_on, created_by) values (pg_temp.i('000a'), pg_temp.i('3001'), pg_temp.i('1001'), '2026-10-01', null);
insert into equipment_monthly_costs (org_id, asset_id, starts_on, amount, currency, created_by) values (pg_temp.i('000a'), pg_temp.i('3001'), '2026-10-01', 22000000, 'IDR', null);

create temp table fx_cost of public.dp_cost_row;
do $$
declare r record;
begin
  for r in select * from (values ('dp_cost_subcontract', 'subcontractors'), ('dp_cost_materials', 'materials'), ('dp_cost_expenses', 'expenses')) v(fn, k) loop
    execute format($f$create or replace function public.%I(p_org uuid, p_projects uuid[], p_from date, p_to date) returns setof public.dp_cost_row
      language plpgsql stable security definer set search_path = public, pg_temp as $b$ begin
      return query select c.* from pg_temp.fx_cost c where c.project_id = any (p_projects) and c.work_date between p_from and p_to and c.group_key = %L; end $b$ $f$, r.fn, r.k);
  end loop;
end $$;
-- the cost of one project, day and group becomes this amount, of which this part is an estimate
create function pg_temp.cost(p text, d date, k text, p_amount numeric, p_estimate numeric default 0) returns void language sql as $$
  delete from pg_temp.fx_cost c where c.project_id = pg_temp.i(p) and c.work_date = d and c.group_key = k;
  insert into pg_temp.fx_cost values (pg_temp.i(p), d, k, p_amount, 0, p_estimate, 0, 0, 0, '{}', 1, null, false) $$;

set local session_replication_role = replica;
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency) values
  (pg_temp.i('4001'), pg_temp.i('000a'), pg_temp.i('1001'), 'WO-1', 'Pipe', 'Issued', 1000, 'exclusive', 0, 'IDR'), (pg_temp.i('4009'), pg_temp.i('0001'), pg_temp.i('1009'), 'WO-9', 'Wall', 'Issued', 1000, 'exclusive', 0, 'IDR');
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) values
  (pg_temp.i('5001'), pg_temp.i('000a'), pg_temp.i('1001'), 'D1', 'Weld pipe', 'm', 1000, 10), (pg_temp.i('5009'), pg_temp.i('0001'), pg_temp.i('1009'), 'D9', 'Lay brick', 'm', 1000, 10);
insert into work_order_lines (id, org_id, work_order_id, boq_item_id, quantity) values
  (pg_temp.i('6001'), pg_temp.i('000a'), pg_temp.i('4001'), pg_temp.i('5001'), 1000), (pg_temp.i('6009'), pg_temp.i('0001'), pg_temp.i('4009'), pg_temp.i('5009'), 1000);
create function pg_temp.report(n text, org text, p text, d date, st text, frozen numeric, supersedes text default null) returns void language sql as $$
  insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, status, author_id, validated_by, validated_at, submitted_at, supersedes_id, correction_reason)
    values (pg_temp.i('7' || n), pg_temp.i(org), pg_temp.i('1' || p), pg_temp.i('4' || p), d, st, pg_temp.i('00a9'), case st when 'validated' then pg_temp.i('00a2') end, case st when 'validated' then now() end, now(),
            pg_temp.i('7' || supersedes), case when supersedes is not null then 'wrong quantity' end);
  insert into dsr_progress_lines (org_id, report_id, position, work_order_id, work_order_line_id, quantity, unit, frozen_amount)
    values (pg_temp.i(org), pg_temp.i('7' || n), 1, pg_temp.i('4' || p), pg_temp.i('6' || p), 10, 'm', frozen) $$;
select pg_temp.report('1' || d, '000a', '001', ('2026-10-' || d)::date, 'validated', 5000000)
  from unnest(array['01', '02', '05', '08', '09', '12', '13', '14', '15', '16', '19', '20', '22', '26', '30']) d;
select pg_temp.report('205', '000a', '001', '2026-10-05', 'waiting_check', null, '105'), pg_temp.report('106', '000a', '001', '2026-10-06', 'submitted', null),
  pg_temp.report('901', '0001', '009', '2026-10-01', 'validated', 5000000);
set local session_replication_role = origin;

-- ── helpers ─────────────────────────────────────────────────────────────────────────────────────────
create function pg_temp.val(p_user text, p_sql text) returns text language plpgsql as $$
declare v text;
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.i(p_user), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated'; execute p_sql into v; execute 'reset role';
  return v;
exception when others then execute 'reset role'; return sqlstate || ' ' || split_part(sqlerrm, ':', 1);
end $$;
create function pg_temp.settle() returns integer language sql as $$ select public.daily_profit_settle(pg_temp.i('000a'), '2026-10-01', '2026-10-31') $$;
-- the next run: the seals of yesterday, the number of changed days and what the run wrote down. The seal of 1 October can be older
create function pg_temp.night(p_oldest interval default '1 day') returns text language plpgsql as $$
declare n integer; v text;
begin
  delete from public.daily_profit_changes where org_id = pg_temp.i('000a');
  update public.daily_profit_seals set sealed_at = now() - case work_date when '2026-10-01' then p_oldest else interval '1 day' end where org_id = pg_temp.i('000a');
  n := pg_temp.settle();
  select string_agg(to_char(c.work_date, 'DD') || ' ' || coalesce(c.old_profit::numeric(20, 0)::text, 'none') || ' > ' || coalesce(c.new_profit::numeric(20, 0)::text, 'none') || ' ' || array_to_string(c.causes, '+')
           || coalesce((select string_agg(' ' || (g ->> 'key') || ' ' || (g ->> 'old')::numeric(20, 0) || '>' || (g ->> 'new')::numeric(20, 0), '' order by o) from jsonb_array_elements(c.groups) with ordinality x(g, o)), ''), ', ' order by c.work_date)
    into v from public.daily_profit_changes c where c.org_id = pg_temp.i('000a');
  return n || coalesce(': ' || v, '');
end $$;
create function pg_temp.seal(d date, k text, p text default '1001') returns text language sql as $$ select to_jsonb(s) ->> k from public.daily_profit_seals s where s.project_id = pg_temp.i(p) and s.work_date = d $$;

select pg_temp.cost('1001', '2026-10-01', 'subcontractors', 300000, 300000), pg_temp.cost('1001', '2026-10-02', 'materials', 50000), pg_temp.cost('1001', '2026-10-05', 'materials', 10000),
  pg_temp.cost('1001', '2026-10-06', 'materials', 20000), pg_temp.cost('1001', '2026-10-07', 'materials', 70000), pg_temp.cost('1001', '2026-10-08', 'subcontractors', 100000, 100000),
  pg_temp.cost('1001', '2026-10-09', 'materials', 1000), pg_temp.cost('1001', '2026-10-09', 'expenses', 500), pg_temp.cost('1001', '2026-10-12', 'materials', 800000, 800000), pg_temp.cost('1002', '2026-10-07', 'materials', 70000);

-- ── the first run ───────────────────────────────────────────────────────────────────────────────────
select is(pg_temp.settle(), 0, 'the first run finds no change');
select is((select count(*) from daily_profit_changes where org_id = pg_temp.i('000a')), 0::bigint, 'the first run seals without a record of a change');
select is((select to_jsonb(s) - 'sealed_at' from daily_profit_seals s where s.project_id = pg_temp.i('1001') and s.work_date = '2026-10-01'),
  jsonb_build_object('org_id', pg_temp.i('000a'), 'project_id', pg_temp.i('1001'), 'work_date', '2026-10-01', 'revenue', 5000000, 'fixed', 1000000.00, 'variable', 300000, 'profit', 3700000.00, 'profit_shown', true, 'complete', true,
    'groups', '{"machines_monthly": {"amount": 1000000.00, "estimate": 0}, "subcontractors": {"amount": 300000, "estimate": 300000}}'::jsonb), 'a seal holds the figures of the day and the groups with an amount');
select is(pg_temp.seal('2026-10-05', 'profit_shown') || ' ' || pg_temp.seal('2026-10-05', 'complete'), 'true false', 'a day that is not complete is sealed with the profit it showed');
select ok(pg_temp.seal('2026-10-07', 'profit_shown') = 'false' and pg_temp.seal('2026-10-07', 'profit') is null and pg_temp.seal('2026-10-07', 'variable') = '70000', 'a day without a report is sealed with its cost and without a profit');
select is((select count(*) from daily_profit_seals where org_id = pg_temp.i('000a') and (work_date = '2026-10-04' or project_id = pg_temp.i('1002'))), 0::bigint, 'an empty day and a project without a report get no seal');

-- ── a second run ────────────────────────────────────────────────────────────────────────────────────
select is(pg_temp.night(), '0', 'a second run changes nothing');
select is((select count(*) from daily_profit_seals where org_id = pg_temp.i('000a') and sealed_at < now()), 0::bigint, 'a second run renews every seal');

-- ── what changed a day ──────────────────────────────────────────────────────────────────────────────
select pg_temp.cost('1001', '2026-10-01', 'subcontractors', 250000, 0);
select is(pg_temp.night(), '1: 01 3700000 > 3750000 bill subcontractors 300000>250000', 'UJ-4 a bill that replaces an estimate is recorded with the old profit, the new profit and the cause');
select is((select settled_at from daily_profit_changes where org_id = pg_temp.i('000a')), now(), 'REQ-27 the record holds the date of the change');
select is(pg_temp.night(), '0', 'a change is recorded once');

select pg_temp.cost('1001', '2026-10-01', 'subcontractors', 300000, 300000);
select is(pg_temp.night(), '1: 01 3750000 > 3700000 record subcontractors 250000>300000', 'a cancelled bill brings the estimate back, and no bill arrived');
select pg_temp.cost('1001', '2026-10-01', 'subcontractors', 300000, 0);
select is(pg_temp.night(), '0', 'a bill of exactly the estimate changes no figure, so nothing is recorded');
select is(pg_temp.seal('2026-10-01', 'groups')::jsonb -> 'subcontractors', '{"amount": 300000, "estimate": 0}'::jsonb, 'and the seal takes the lower estimate');

select pg_temp.cost('1001', '2026-10-08', 'subcontractors', 60000, 60000);
select is(pg_temp.night(), '1: 08 3900000 > 3940000 record subcontractors 100000>60000', 'fewer hours lower an estimate without a bill, so the cause is the record');
select pg_temp.cost('1001', '2026-10-12', 'materials', 750000, 300000);
select is(pg_temp.night(), '1: 12 3200000 > 3250000 bill materials 800000>750000', 'a bill for a part of the goods is a bill too');
select pg_temp.cost('1001', '2026-10-08', 'subcontractors', 55000, 0), pg_temp.cost('1001', '2026-10-08', 'expenses', 9000);
select is(pg_temp.night(), '1: 08 3940000 > 3936000 bill+record subcontractors 60000>55000 expenses 0>9000', 'a bill and a record on one day give both causes');

select pg_temp.cost('1001', '2026-10-05', 'materials', 30000);
select is(pg_temp.night(), '1: 05 3990000 > 3970000 record materials 10000>30000', 'a day that was not complete and had shown a profit is recorded');
select pg_temp.cost('1001', '2026-10-06', 'materials', 25000), pg_temp.cost('1001', '2026-10-07', 'materials', 75000);
select is(pg_temp.night(), '0', 'a day without a report and a day without a validated report had shown no profit, so nothing is recorded');
select is(pg_temp.seal('2026-10-06', 'variable') || ' ' || pg_temp.seal('2026-10-07', 'variable'), '25000 75000', 'and their seals take the new cost');
set local session_replication_role = replica;
update daily_site_reports set status = 'validated', validated_by = pg_temp.i('00a2'), validated_at = now() where id = pg_temp.i('7106');
update dsr_progress_lines set frozen_amount = 4000000 where report_id = pg_temp.i('7106');
set local session_replication_role = origin;
select is(pg_temp.night(), '0', 'the first profit of a day is not a change');
select is(pg_temp.seal('2026-10-06', 'profit'), '2975000.00', 'and the seal takes the first profit');

select pg_temp.cost('1001', '2026-10-09', 'materials', 500), pg_temp.cost('1001', '2026-10-09', 'expenses', 1000);
select is(pg_temp.night(), '1: 09 3998500 > 3998500 record materials 1000>500 expenses 500>1000', 'two cost groups that move against each other are a change, also with the same profit');

set local session_replication_role = replica;
update dsr_progress_lines set frozen_amount = 4500000 where report_id = pg_temp.i('7113');
update daily_site_reports set status = 'returned', validated_by = null, validated_at = null where id = pg_temp.i('7114');
set local session_replication_role = origin;
select is(pg_temp.night(), '2: 13 4000000 > 3500000 revenue, 14 4000000 > none revenue', 'another revenue is recorded, and a day whose report is taken back loses its profit');

-- ── a setting of the cost ───────────────────────────────────────────────────────────────────────────
select pg_temp.val('00a1', format($q$select public.save_equipment_monthly_cost('{"asset_id":"%s","starts_on":"2026-10-20","amount":44000000,"currency":"IDR"}')$q$, pg_temp.i('3001')));
select is(pg_temp.night(), '4: 20 4000000 > 3000000 setup machines_monthly 1000000>2000000, 22 4000000 > 3000000 setup machines_monthly 1000000>2000000, 26 4000000 > 3000000 setup machines_monthly 1000000>2000000, 30 4000000 > 3000000 setup machines_monthly 1000000>2000000',
  'a new monthly cost of a machine gives the cause setup on the days from its start');
select public.log_audit('daily_profit_settings.save', pg_temp.i('000a'), null, pg_temp.i('000a'), '{"fuel_method": "stock"}'), pg_temp.cost('1001', '2026-10-20', 'materials', 100);
update audit_events set created_at = now() - interval '2 days' where org_id = pg_temp.i('000a');
select is(pg_temp.night('3 days'), '1: 20 3000000 > 2999900 record materials 0>100', 'a setting that was older than the seal explains nothing');

create function pg_temp.event(p_action text, p_detail jsonb) returns void language sql as $$
  delete from public.audit_events where org_id = pg_temp.i('000a'); select public.log_audit(p_action, pg_temp.i('000a'), null, pg_temp.i('3001'), p_detail) $$;
select pg_temp.event('fuel_price.save', '{"starts_on": "2026-10-01"}'), pg_temp.cost('1001', '2026-10-20', 'materials', 200);
select is(pg_temp.night(), '1: 20 2999900 > 2999800 record materials 100>200', 'a fuel price does not explain a material cost');
select pg_temp.event('daily_profit_settings.save', '{"fuel_method": "price"}'), pg_temp.cost('1001', '2026-10-20', 'materials', 100);
select is(pg_temp.night(), '1: 20 2999800 > 2999900 setup materials 200>100', 'the fuel method and the fuel items move cost out of the materials, so they explain it');
select pg_temp.event('daily_cost_group.save', '{"group_key": "materials", "mark": "fixed"}'), pg_temp.cost('1001', '2026-10-20', 'materials', 200);
select is(pg_temp.night(), '1: 20 2999900 > 2999800 record materials 100>200', 'the mark of a cost group changes no amount, so it explains none');
insert into daily_cost_groups (org_id, group_key, mark) values (pg_temp.i('000a'), 'materials', 'fixed');
select is(pg_temp.night(), '0', 'a mark that moves a cost to the other column is no change of the day');
delete from daily_cost_groups where org_id = pg_temp.i('000a');

-- the crane works on Harbour Road for a part of the 19th: a record, while a cost that starts on the 20th was saved on the same evening
select pg_temp.event('equipment_monthly_cost.save', '{"starts_on": "2026-10-20", "ends_on": null}');
insert into equipment_usage_entries (org_id, asset_id, project_id, work_date, quantity, unit, kind, status, author_id, approved_at)
  select pg_temp.i('000a'), pg_temp.i('3001'), pg_temp.i(p), '2026-10-19', q, 'hours', 'work', 'Approved', pg_temp.i('00a9'), now() from (values ('1001', 6), ('1002', 2)) v(p, q);
select is(pg_temp.night(), '1: 19 4000000 > 4250000 record machines_monthly 1000000>750000', 'a cost that starts later does not explain an earlier day');

delete from audit_events where org_id = pg_temp.i('000a');
select is(pg_temp.val('00a1', $q$select public.non_working_date_add('2026-10-29', 'Site holiday')$q$), '', 'an Admin adds a date without work');
select pg_temp.night();
select is((select string_agg(distinct array_to_string(causes, '+'), ', ') || ' ' || count(*) from daily_profit_changes where org_id = pg_temp.i('000a')), 'setup 15', 'REQ-10 a date without work changes each day of its month that had shown a profit');
select pg_temp.event('non_working_date.add', '{"date": "2026-11-05"}'), pg_temp.cost('1001', '2026-10-09', 'materials', 600);
select is((select pg_temp.night()) ~ '^1: 09 \d+ > \d+ record materials 500>600$', true, 'a date without work in another month explains nothing');
delete from audit_events where org_id = pg_temp.i('000a');
update organizations set equipment_working_hours = 10 where id = pg_temp.i('000a');
select is((select detail ->> 'setting' from audit_events where org_id = pg_temp.i('000a') and action = 'org.setting.change'), 'organizations.equipment_working_hours', 'the hours of a day write an audit row, as the other settings do');

-- ── a part that cannot be read ──────────────────────────────────────────────────────────────────────
savepoint broken;
set local client_min_messages = error;
create or replace function public.dp_cost_materials(p_org uuid, p_projects uuid[], p_from date, p_to date) returns setof public.dp_cost_row
  language plpgsql stable security definer set search_path = public, pg_temp as $$ begin raise exception 'broken'; end $$;
create temp table kept as select s.* from daily_profit_seals s where s.org_id = pg_temp.i('000a');
select is(pg_temp.settle(), 0, 'REQ-43 a day that could not be read is not a change');
select is((select count(*) from kept k join daily_profit_seals s using (project_id, work_date) where s.profit is not distinct from k.profit and s.sealed_at = k.sealed_at), (select count(*) from kept), 'REQ-43 a day that could not be read keeps its seal');
rollback to savepoint broken;

-- ── the organisation and the days of a run ──────────────────────────────────────────────────────────
delete from daily_profit_changes where org_id = pg_temp.i('000a');
select pg_temp.cost('1001', '2026-10-02', 'materials', 51000);
create temp table other_run as select public.daily_profit_settle(pg_temp.i('0001'), '2026-10-01', '2026-10-31') as n;
select is((select n from other_run) || ' ' || (select count(*) from daily_profit_changes where org_id = pg_temp.i('000a')) || ' ' || (select string_agg(distinct project_id::text, ',') from daily_profit_seals where org_id = pg_temp.i('0001')),
  '0 0 ' || pg_temp.i('1009'), 'INV-2 the run of another organisation seals its own days and touches nothing here');

set local session_replication_role = replica;
select pg_temp.report('800', '000a', '001', public.org_today(pg_temp.i('000a')), 'validated', 1000), pg_temp.report('801', '000a', '001', public.org_today(pg_temp.i('000a')) - 1, 'validated', 1000),
  pg_temp.report('802', '000a', '001', '2026-04-15', 'validated', 1000);  -- more than 200 days ago
set local session_replication_role = origin;
select pg_temp.cost('1001', '2026-04-15', 'subcontractors', 700, 700);

-- ── the nightly run ─────────────────────────────────────────────────────────────────────────────────
select is((select schedule || ' | ' || command from cron.job where jobname = 'daily-profit-settle'), '15 19 * * * | set statement_timeout = ''1h''; select public.daily_profit_settle_all()', 'the run is planned for 02:15 in Jakarta, with a time limit of its own');
select is(public.daily_profit_settle_all(), 1, 'the nightly run settles every past day of every organisation and counts the changed days');
select ok(pg_temp.seal(public.org_today(pg_temp.i('000a')) - 1, 'profit') is not null and pg_temp.seal(public.org_today(pg_temp.i('000a')), 'profit') is null and public.daily_profit_settle(pg_temp.i('000a'), public.org_today(pg_temp.i('000a')), public.org_today(pg_temp.i('000a')) + 30) = 0
  and pg_temp.seal(public.org_today(pg_temp.i('000a')), 'profit') is null, 'yesterday is sealed and today is never sealed');
select pg_temp.cost('1001', '2026-04-15', 'subcontractors', 650, 0);
-- the other organisation fails from now on, and so does one month of this one
create function pg_temp.refuse_seal() returns trigger language plpgsql as $$ begin
  if new.org_id = '32980000-0000-0000-0000-000000000001' or (new.work_date between '2026-10-01' and '2026-10-31') then raise exception 'broken'; end if; return new; end $$;
create trigger aaa_refuse before insert or update on daily_profit_seals for each row execute function pg_temp.refuse_seal();
set local client_min_messages = error;
select is(public.daily_profit_settle_all(), 1, 'a fault in one organisation or in one month stops neither the other organisations nor the other months');
set local client_min_messages = notice;
select is((select c.old_profit::integer || ' ' || c.new_profit::integer || ' ' || array_to_string(c.causes, '+') from daily_profit_changes c where c.org_id = pg_temp.i('000a') and c.work_date = '2026-04-15'), '300 350 bill', 'a bill that arrives 200 days late is recorded');
drop trigger aaa_refuse on daily_profit_seals;

-- ── who reads the record ────────────────────────────────────────────────────────────────────────────
delete from daily_profit_changes where org_id = pg_temp.i('000a');
insert into daily_profit_changes (org_id, project_id, work_date, settled_at, old_profit, new_profit, causes, groups) values
  (pg_temp.i('000a'), pg_temp.i('1001'), '2026-10-01', '2026-11-20T19:15:00Z', 765432.10, 654321.09, '{bill}', '[{"key": "people_monthly", "old": 111222.33, "new": 222333.44}]'),
  (pg_temp.i('000a'), pg_temp.i('1001'), '2026-10-01', '2026-12-01T19:15:00Z', 10, null, '{record,setup}', '[]'),
  (pg_temp.i('000a'), pg_temp.i('1001'), '2026-10-02', '2026-12-01T19:15:00Z', 1, 2, '{record}', '[]'), (pg_temp.i('000a'), pg_temp.i('1002'), '2026-10-01', '2026-12-01T19:15:00Z', 1, 2, '{record}', '[]');
create function pg_temp.changes(u text, d text default '2026-10-01') returns text language sql as $$
  select pg_temp.val(u, format($q$select public.daily_profit_day('{"project_id":"%s","date":"%s"}') -> 'changes'$q$, pg_temp.i('1001'), d)) $$;
select is((select jsonb_agg(c - 'id' order by n) from jsonb_array_elements(pg_temp.changes('00a1')::jsonb) with ordinality x(c, n)), jsonb_build_array(
  jsonb_build_object('projectId', pg_temp.i('1001'), 'date', '2026-10-01', 'settledAt', '2026-12-01T19:15:00+00:00', 'oldProfit', 10, 'newProfit', null, 'amountsShown', true, 'causes', '["record", "setup"]'::jsonb, 'groups', '[]'::jsonb),
  jsonb_build_object('projectId', pg_temp.i('1001'), 'date', '2026-10-01', 'settledAt', '2026-11-20T19:15:00+00:00', 'oldProfit', 765432.10, 'newProfit', 654321.09, 'amountsShown', true, 'causes', '["bill"]'::jsonb,
    'groups', '[{"key": "people_monthly", "old": 111222.33, "new": 222333.44}]'::jsonb)), 'REQ-27 the changes of the day and the project come back, the newest run first');
select is((select string_agg(w.label, ', ' order by w.k) from who w where pg_temp.changes(w.k) like '[%'), 'Admin, Finance, Executive, own PM, PCM, OM', 'REQ-28 who reads the record of a project');
select is((select string_agg(distinct pg_temp.changes(w.k), ', ') from who w where w.label in ('other PM', 'HR Officer', 'Engineer', 'Other Admin')), '42501 DP_ROLE', 'INV-2 a person without the right and another organisation are refused');
select is((select string_agg(w.label, ', ' order by w.k) from who w where pg_temp.changes(w.k) like '[%' and pg_temp.changes(w.k) ~ '765432|654321|111222|222333|people_monthly'), 'Admin, Finance, Executive', 'INV-4 without the pay right no amount of the record leaves the database');
select is((pg_temp.changes('00a4'))::jsonb -> 1 #- '{id}', jsonb_build_object('projectId', pg_temp.i('1001'), 'date', '2026-10-01', 'settledAt', '2026-11-20T19:15:00+00:00', 'oldProfit', null, 'newProfit', null, 'amountsShown', false, 'causes', '["bill"]'::jsonb, 'groups', '[]'::jsonb),
  'INV-4 without the pay right the cause and the date stay');
select is(pg_temp.changes('00a1', ''), '23514 DP_BAD_DATE', 'a missing date is refused');

-- ── every real write of the set-up ──────────────────────────────────────────────────────────────────
-- An organisation of its own. After the seal, each write runs as the function that the screen calls, so the run reads the details that it really leaves.
-- Its site has reports on the 1st, 15th and 16th. The crane works on the 15th with 10 litres, and without a record it stays at the site, as the person does.
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values (pg_temp.i('000c'), 'DPS Real', 'IDR', 'Asia/Jakarta', true);
insert into auth.users (id, email) values (pg_temp.i('00d1'), 'dps-00d1@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values (pg_temp.i('00d1'), pg_temp.i('000c'), 'Real Admin', 'dps-00d1@example.com', 'Admin', 'active');
insert into projects (id, org_id, name, status, currency) values (pg_temp.i('1021'), pg_temp.i('000c'), 'Old Quay', 'Ongoing Project', 'IDR'), (pg_temp.i('1022'), pg_temp.i('000c'), 'New Quay', 'Ongoing Project', 'IDR');
insert into equipment_assets (id, org_id, code, name, ownership) values (pg_temp.i('3021'), pg_temp.i('000c'), 'M-21', 'Crane', 'owned');
insert into equipment_home_projects (org_id, asset_id, project_id, starts_on, created_by) values (pg_temp.i('000c'), pg_temp.i('3021'), pg_temp.i('1021'), '2026-01-01', null);
insert into equipment_monthly_costs (org_id, asset_id, starts_on, amount, currency, created_by) values (pg_temp.i('000c'), pg_temp.i('3021'), '2026-01-01', 22000000, 'IDR', null);
insert into people (id, org_id, kind, code, name) values (pg_temp.i('8021'), pg_temp.i('000c'), 'own', 'P-21', 'Made-up rigger');
insert into people_home_projects (org_id, worker_id, project_id, starts_on, created_by) values (pg_temp.i('000c'), pg_temp.i('8021'), pg_temp.i('1021'), '2026-01-01', null);
insert into labour_cost_classes (id, org_id, code, name) values (pg_temp.i('8022'), pg_temp.i('000c'), 'dps', 'Made-up class');
insert into labour_cost_rates (org_id, subject_kind, worker_id, class_id, basis, amount, overtime_multiplier, effective_from) values (pg_temp.i('000c'), 'person', pg_temp.i('8021'), pg_temp.i('8022'), 'monthly', 4400000, 1, '2026-01-01');
insert into fuel_prices (org_id, starts_on, price_per_litre, currency) values (pg_temp.i('000c'), '2026-01-01', 10000, 'IDR');
insert into equipment_usage_entries (org_id, asset_id, project_id, work_date, quantity, unit, kind, fuel_litres, status, author_id, approved_at)
  values (pg_temp.i('000c'), pg_temp.i('3021'), pg_temp.i('1021'), '2026-10-15', 8, 'hours', 'work', 10, 'Approved', pg_temp.i('00d1'), now());
set local session_replication_role = replica;
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency) values (pg_temp.i('4021'), pg_temp.i('000c'), pg_temp.i('1021'), 'WO-21', 'Quay', 'Issued', 1000, 'exclusive', 0, 'IDR');
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) values (pg_temp.i('5021'), pg_temp.i('000c'), pg_temp.i('1021'), 'D21', 'Drive pile', 'm', 1000, 10);
insert into work_order_lines (id, org_id, work_order_id, boq_item_id, quantity) values (pg_temp.i('6021'), pg_temp.i('000c'), pg_temp.i('4021'), pg_temp.i('5021'), 1000);
select pg_temp.report('3' || d, '000c', '021', ('2026-10-' || d)::date, 'validated', 5000000) from unnest(array['01', '15', '16']) d;
set local session_replication_role = origin;
select public.daily_profit_settle(pg_temp.i('000c'), '2026-10-01', '2026-10-31');
-- one write after the seal, then the run twice: what the first run noted, and the number of changes of the second run. A refused write shows its refusal
create function pg_temp.saved(p_sql text) returns text language plpgsql as $$
declare v_write text; n integer; v text;
begin
  delete from public.daily_profit_changes where org_id = pg_temp.i('000c');
  delete from public.audit_events where org_id = pg_temp.i('000c');
  update public.daily_profit_seals set sealed_at = now() - interval '1 day' where org_id = pg_temp.i('000c');
  v_write := pg_temp.val('00d1', p_sql);
  if v_write ~ '^[0-9A-Z]{5} ' then return 'refused: ' || v_write; end if;
  n := public.daily_profit_settle(pg_temp.i('000c'), '2026-10-01', '2026-10-31');
  select string_agg(to_char(c.work_date, 'DD') || ' ' || array_to_string(c.causes, '+') || (select string_agg(' ' || (g ->> 'key') || ' ' || (g ->> 'old')::numeric(20, 0) || '>' || (g ->> 'new')::numeric(20, 0), '' order by o) from jsonb_array_elements(c.groups) with ordinality x(g, o)), ', ' order by c.work_date)
    into v from public.daily_profit_changes c where c.org_id = pg_temp.i('000c');
  return n || coalesce(': ' || v, '') || ' / ' || public.daily_profit_settle(pg_temp.i('000c'), '2026-10-01', '2026-10-31');
exception when others then return 'failed: ' || sqlstate || ' ' || sqlerrm;
end $$;
select is(pg_temp.saved($q$select public.save_daily_profit_settings('{"fuel_method": "price"}')$q$), '1: 15 setup fuel 0>100000 / 0', 'REAL-1 the daily profit settings hold for every day, and the next run notes nothing');
select is(pg_temp.saved($q$select public.save_daily_cost_group('{"group_key": "fuel", "name": "Diesel", "mark": "variable"}')$q$), '0 / 0', 'REAL-2 a cost group changes no amount, so both runs note nothing');
select is(pg_temp.saved($q$select public.save_fuel_price('{"starts_on": "2026-10-10", "price_per_litre": 20000, "currency": "IDR"}')$q$), '1: 15 setup fuel 100000>200000 / 0', 'REAL-3 a fuel price');
select is(pg_temp.saved(format($q$select public.save_equipment_home_project('{"asset_id": "%s", "project_id": "%s", "starts_on": "2026-10-16"}')$q$, pg_temp.i('3021'), pg_temp.i('1022'))), '1: 16 setup machines_monthly 1000000>0 / 0', 'REAL-4 the home project of a machine');
select is(pg_temp.saved(format($q$select public.save_people_home_project('{"worker_id": "%s", "project_id": "%s", "starts_on": "2026-10-16"}')$q$, pg_temp.i('8021'), pg_temp.i('1022'))), '1: 16 setup people_monthly 200000>0 / 0', 'REAL-5 the home project of a person');
select is(pg_temp.saved(format($q$select public.save_equipment_monthly_cost('{"asset_id": "%s", "starts_on": "2026-10-15", "amount": 44000000, "currency": "IDR"}')$q$, pg_temp.i('3021'))), '1: 15 setup machines_monthly 1000000>2000000 / 0', 'REAL-6 the monthly cost of a machine');
select is(pg_temp.saved(format($q$select public.save_labour_person_rate('{"worker_id": "%s", "basis": "monthly", "amount": "8800000", "class_id": "%s", "effective_from": "2026-10-15"}', '%s')$q$, pg_temp.i('8021'), pg_temp.i('8022'),
  public.labour_own_rates_version(pg_temp.i('000c'), public.labour_person_keys(pg_temp.i('000c'), pg_temp.i('8021'), null)))), '1: 15 setup people_monthly 200000>400000 / 0', 'REAL-7 the rate of a person');
delete from labour_cost_changes where org_id = pg_temp.i('000c');      -- the rate above explains nothing of the two calendar writes below
-- six working days a week: October has 27. A date without work then leaves 26
select is(pg_temp.saved($q$select public.set_work_weekdays('{1,2,3,4,5,6}')$q$), '2: 01 setup people_monthly 200000>162963 machines_monthly 1000000>814815, 15 setup people_monthly 400000>325926 machines_monthly 2000000>1629630 / 0', 'REAL-8 the working days of the week');
select is(pg_temp.saved($q$select public.non_working_date_add('2026-10-29', 'Site holiday')$q$), '2: 01 setup people_monthly 162963>169231 machines_monthly 814815>846154, 15 setup people_monthly 325926>338462 machines_monthly 1629630>1692308 / 0', 'REAL-9 a date without work');
select is(pg_temp.saved(format($q$select public.end_equipment_monthly_cost('%s', '2026-10-15')$q$, (select id from equipment_monthly_costs where asset_id = pg_temp.i('3021') and starts_on = '2026-10-15'))), '0 / 0', 'REAL-10 the end of a monthly cost on the last day that has a report changes no day');

select * from finish();
rollback;
