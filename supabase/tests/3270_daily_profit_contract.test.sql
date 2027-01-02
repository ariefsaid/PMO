-- 3270_daily_profit_contract.test.sql — the contract of the daily profit epic. Migrations under test: 3270 (tables, type, helpers with
-- their real bodies) and 3271 (every function signature with its rights).
-- Every table is locked for client roles. Every function exists with its arguments, answer and grants. A public function asks for the
-- right of the caller before anything else. The split helpers add up to the cent. org_working_days equals org_is_working_day.
-- MUTATION NOTES (break the rule in 3270 or 3271; the named assertion must go red; restore):
--   mut:dp_pay ................. 'INV-4 daily_profit_sees_pay admits exactly the roles that read labour_cost_rates'
--   mut:dp_read_prices ......... 'REQ-28 a reader whose prices are hidden reads no daily profit'
--   mut:dp_home_pm ............. 'INV-4 who may set the home project of a person'
--   mut:dp_same_org ............ 'INV-2 a row never names a parent of another organisation'
--   mut:dp_split_rest .......... 'REQ-15 the parts of 1000 random splits add up to the amount'
--   mut:dp_month_rest .......... 'REQ-17 the parts of a month add up to the monthly amount'
--   mut:dp_cal_whole_month ..... 'REQ-10 the month counts stay those of the whole month when the period cuts it'
begin;
create extension if not exists pgtap;
select plan(66);

-- ── fixture: two organisations, one person for each right ───────────────────────────────────────────
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  ('32700000-0000-0000-0000-00000000000a', 'DP Org', 'IDR', 'Asia/Jakarta', true),
  ('32700000-0000-0000-0000-00000000000b', 'DP Other', 'IDR', 'Asia/Jakarta', true);
create temp table who (k text primary key, label text, role text, job text, org text, status text);
insert into who values
  ('a1', 'Admin', 'Admin', null, 'a', 'active'), ('a2', 'Finance', 'Finance', null, 'a', 'active'), ('a3', 'Executive', 'Executive', null, 'a', 'active'),
  ('a4', 'own PM', 'Project Manager', null, 'a', 'active'), ('a5', 'other PM', 'Project Manager', null, 'a', 'active'),
  ('a6', 'PCM', 'Project Manager', 'project_control_manager', 'a', 'active'), ('a7', 'OM', 'Project Manager', 'operational_manager', 'a', 'active'),
  ('a8', 'HR Officer', 'Engineer', 'hr_officer', 'a', 'active'), ('a9', 'Engineer', 'Engineer', null, 'a', 'active'),
  ('b1', 'Equipment Manager', 'Project Manager', 'equipment_manager', 'a', 'active'), ('b2', 'Equipment Officer', 'Engineer', 'equipment_officer', 'a', 'active'),
  ('b3', 'Project Administrator', 'Engineer', 'project_administrator', 'a', 'active'), ('b4', 'Field', 'Engineer', 'field_user', 'a', 'active'),
  ('b5', 'Left Finance', 'Finance', null, 'a', 'disabled'), ('c1', 'Other Admin', 'Admin', null, 'b', 'active');
grant select on who to authenticated;
insert into auth.users (id, email) select ('32700000-0000-0000-0000-0000000000' || k)::uuid, 'dp-' || k || '@example.com' from who;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role)
  select ('32700000-0000-0000-0000-0000000000' || k)::uuid, ('32700000-0000-0000-0000-00000000000' || org)::uuid, label, 'dp-' || k || '@example.com', role::user_role, status::profile_status, job from who;
insert into projects (id, org_id, name, status, currency, project_manager_id) values
  ('32700000-0000-0000-0000-000000000c01', '32700000-0000-0000-0000-00000000000a', 'Warehouse South', 'Ongoing Project', 'IDR', '32700000-0000-0000-0000-0000000000a4'),
  ('32700000-0000-0000-0000-000000000c09', '32700000-0000-0000-0000-00000000000b', 'Other site', 'Ongoing Project', 'IDR', null);
insert into people (id, org_id, kind, code, name) values
  ('32700000-0000-0000-0000-000000000f01', '32700000-0000-0000-0000-00000000000a', 'own', 'DP-1', 'Worker one'),
  ('32700000-0000-0000-0000-000000000f09', '32700000-0000-0000-0000-00000000000b', 'own', 'DP-9', 'Worker nine');
insert into equipment_assets (id, org_id, code, name) values
  ('32700000-0000-0000-0000-000000000e01', '32700000-0000-0000-0000-00000000000a', 'DP-M1', 'Crane'),
  ('32700000-0000-0000-0000-000000000e09', '32700000-0000-0000-0000-00000000000b', 'DP-M9', 'Other crane');
set local session_replication_role = replica;
insert into purchase_types (id, org_id, name, is_rental) values ('32700000-0000-0000-0000-000000000d01', '32700000-0000-0000-0000-00000000000a', 'DP rental', true);
insert into procurements (id, org_id, project_id, title, status, currency, requested_by_id, purchase_type_id, approved_by_id) values
  ('32700000-0000-0000-0000-000000000a01', '32700000-0000-0000-0000-00000000000a', '32700000-0000-0000-0000-000000000c01', 'Rental, approved', 'Ordered', 'IDR', '32700000-0000-0000-0000-0000000000a4', '32700000-0000-0000-0000-000000000d01', '32700000-0000-0000-0000-0000000000a3'),
  ('32700000-0000-0000-0000-000000000a02', '32700000-0000-0000-0000-00000000000a', '32700000-0000-0000-0000-000000000c01', 'Goods, not approved', 'Requested', 'IDR', '32700000-0000-0000-0000-0000000000a4', null, null),
  ('32700000-0000-0000-0000-000000000a09', '32700000-0000-0000-0000-00000000000b', '32700000-0000-0000-0000-000000000c09', 'Other', 'Ordered', 'IDR', '32700000-0000-0000-0000-0000000000c1', null, null);
insert into procurement_invoices (id, org_id, procurement_id, status, invoice_date, vi_number, amount, currency, tax_treatment, tax_amount) values
  ('32700000-0000-0000-0000-000000000b01', '32700000-0000-0000-0000-00000000000a', '32700000-0000-0000-0000-000000000a01', 'Received', '2026-10-31', 'DP-VI-1', 100, 'IDR', 'exclusive', 0),
  ('32700000-0000-0000-0000-000000000b09', '32700000-0000-0000-0000-00000000000b', '32700000-0000-0000-0000-000000000a09', 'Received', '2026-10-31', 'DP-VI-9', 100, 'IDR', 'exclusive', 0);
set local session_replication_role = origin;

create function pg_temp.as_user(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub":"32700000-0000-0000-0000-0000000000' || p_user || '","role":"authenticated"}', true) $$;
-- an internal helper, asked with the claims of one person (the owner runs it, as a definer function does)
create function pg_temp.ask(p_user text, p_sql text) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.as_user(p_user);
  execute p_sql into v;
  return v;
end $$;
-- one call as the signed-in role: 'ok', or the refusal as "sqlstate code". What the call wrote is undone, so each person starts from the same rows
create function pg_temp.err(p_user text, p_sql text) returns text language plpgsql as $$
begin
  perform pg_temp.as_user(p_user);
  execute 'set local role authenticated';
  execute p_sql;
  raise exception 'undo' using errcode = 'ZZ999';
exception
  when sqlstate 'ZZ999' then return 'ok';
  when others then return sqlstate || ' ' || split_part(sqlerrm, ':', 1);
end $$;
create function pg_temp.val(p_user text, p_sql text) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.as_user(p_user);
  execute 'set local role authenticated';
  execute p_sql into v;
  execute 'reset role';
  return v;
end $$;
-- one statement as the owner: 'ok', or the refusal as "sqlstate code"
create function pg_temp.try(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then return sqlstate || ' ' || split_part(sqlerrm, ':', 1);
end $$;
-- the people of one answer of a call, in the order of the keys
create function pg_temp.admitted(p_sql text, p_answer text default 'ok') returns text language sql as $$
  select string_agg(w.label, ', ' order by w.k) from who w where pg_temp.err(w.k, p_sql) = p_answer $$;
create function pg_temp.holds(p_sql text) returns text language sql as $$
  select string_agg(w.label, ', ' order by w.k) from who w where pg_temp.ask(w.k, p_sql) = 'true' $$;

-- ── the tables ──────────────────────────────────────────────────────────────────────────────────────
create temp table dp_tables (t text primary key);
insert into dp_tables values ('equipment_monthly_costs'), ('people_home_projects'), ('equipment_home_projects'), ('daily_profit_settings'), ('fuel_prices'),
  ('daily_cost_groups'), ('daily_profit_seals'), ('daily_profit_changes'), ('dp_bill_covers');
select is((select string_agg(t, ', ' order by t) from dp_tables where to_regclass('public.' || t) is null), null, 'every table of the epic exists');
select is((select string_agg(t, ', ' order by t) from dp_tables d left join pg_class c on c.oid = to_regclass('public.' || d.t)
            where not coalesce(c.relrowsecurity and c.relforcerowsecurity, false)), null, 'every table has row security enabled and forced');
select is((select string_agg(distinct t || ' ' || r || ' ' || p, ', ') from dp_tables, unnest(array['anon', 'authenticated']) r,
            unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
            where has_table_privilege(r, 'public.' || t, p)), null, 'no client role holds any right on a table');
select is((select string_agg(t, ', ' order by t) from dp_tables d where not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = d.t
            and p.policyname = 'light_account_deny_select' and p.permissive = 'RESTRICTIVE' and p.cmd = 'SELECT')), null, 'every table denies a light account');
select is((select string_agg(p.tablename || '.' || p.policyname, ', ') from pg_policies p join dp_tables d on d.t = p.tablename where p.permissive = 'PERMISSIVE'), null,
  'no table has a policy that lets a client row through');
select is((select string_agg(w.k || ' ' || t, ', ') from who w, dp_tables where pg_temp.err(w.k, 'select 1 from public.' || t) not like '42501 %'), null,
  'nobody selects from a table directly');
select is((select string_agg(t, ', ' order by t) from dp_tables d where exists (select 1 from pg_attribute a where a.attrelid = to_regclass('public.' || d.t)
            and a.attname = 'org_id' and a.attnotnull) is not true), null, 'every table carries a required org_id');

select throws_ok($$insert into equipment_monthly_costs (org_id, asset_id, starts_on, amount, currency) values ('32700000-0000-0000-0000-00000000000a', '32700000-0000-0000-0000-000000000e01', '2026-10-01', 0, 'IDR')$$,
  '23514', null, 'REQ-05 a monthly cost is above 0');
select throws_ok($$insert into equipment_monthly_costs (org_id, asset_id, starts_on, ends_on, amount, currency) values ('32700000-0000-0000-0000-00000000000a', '32700000-0000-0000-0000-000000000e01', '2026-10-02', '2026-10-01', 5, 'IDR')$$,
  '23514', null, 'REQ-05 a monthly cost does not end before it starts');
select lives_ok($$insert into equipment_monthly_costs (id, org_id, asset_id, starts_on, amount, currency, archived_at) values
  (gen_random_uuid(), '32700000-0000-0000-0000-00000000000a', '32700000-0000-0000-0000-000000000e01', '2026-10-01', 5, 'IDR', now()), ('32700000-0000-0000-0000-000000000802', '32700000-0000-0000-0000-00000000000a', '32700000-0000-0000-0000-000000000e01', '2026-10-01', 6, 'IDR', null)$$,
  'an archived monthly cost leaves its start date free');
select throws_ok($$insert into equipment_monthly_costs (org_id, asset_id, starts_on, amount, currency) values ('32700000-0000-0000-0000-00000000000a', '32700000-0000-0000-0000-000000000e01', '2026-10-01', 7, 'IDR')$$,
  '23505', null, 'REQ-05 a machine has one live monthly cost for each start date');
select lives_ok($$insert into people_home_projects (org_id, worker_id, project_id, starts_on) values
  ('32700000-0000-0000-0000-00000000000a', '32700000-0000-0000-0000-000000000f01', '32700000-0000-0000-0000-000000000c01', '2026-10-01'), ('32700000-0000-0000-0000-00000000000a', '32700000-0000-0000-0000-000000000f01', null, '2026-11-01')$$,
  'REQ-08 a person keeps the earlier home project, and a row without a project ends it');
select throws_ok($$insert into people_home_projects (org_id, worker_id, project_id, starts_on) values ('32700000-0000-0000-0000-00000000000a', '32700000-0000-0000-0000-000000000f01', null, '2026-10-01')$$,
  '23505', null, 'REQ-07 a person has one home project for each start date');
select lives_ok($$insert into dp_bill_covers (org_id, invoice_id, group_key, asset_id, cover_from, cover_to) values
  ('32700000-0000-0000-0000-00000000000a', '32700000-0000-0000-0000-000000000b01', 'fuel', null, '2026-10-01', '2026-10-31')$$, 'REQ-26 a fuel bill covers a period');
select throws_ok($$insert into dp_bill_covers (org_id, invoice_id, group_key, asset_id, cover_from, cover_to) values
  ('32700000-0000-0000-0000-00000000000a', '32700000-0000-0000-0000-000000000b01', 'fuel', null, '2026-11-01', '2026-11-30')$$, '23505', null, 'REQ-26 a bill covers fuel once');
select throws_ok($$insert into dp_bill_covers (org_id, invoice_id, group_key, asset_id, cover_from, cover_to) values
  ('32700000-0000-0000-0000-00000000000a', '32700000-0000-0000-0000-000000000b01', 'machines_monthly', null, '2026-10-01', '2026-10-31')$$, '23514', null, 'REQ-26 a rent bill names its machine');
select is((select string_agg(x.what || ' ' || x.got, ', ') from (
    select s.what, pg_temp.try(s.sql) as got from (values
      ('monthly cost', $$insert into equipment_monthly_costs (org_id, asset_id, starts_on, amount, currency) values ('32700000-0000-0000-0000-00000000000a', '32700000-0000-0000-0000-000000000e09', '2026-10-01', 5, 'IDR')$$),
      ('person', $$insert into people_home_projects (org_id, worker_id, project_id, starts_on) values ('32700000-0000-0000-0000-00000000000a', '32700000-0000-0000-0000-000000000f09', null, '2026-10-01')$$),
      ('project of a person', $$insert into people_home_projects (org_id, worker_id, project_id, starts_on) values ('32700000-0000-0000-0000-00000000000a', '32700000-0000-0000-0000-000000000f01', '32700000-0000-0000-0000-000000000c09', '2026-12-01')$$),
      ('moved project of a person', $$update people_home_projects set project_id = '32700000-0000-0000-0000-000000000c09' where worker_id = '32700000-0000-0000-0000-000000000f01'$$),
      ('machine', $$insert into equipment_home_projects (org_id, asset_id, project_id, starts_on) values ('32700000-0000-0000-0000-00000000000a', '32700000-0000-0000-0000-000000000e09', null, '2026-10-01')$$),
      ('project of a machine', $$insert into equipment_home_projects (org_id, asset_id, project_id, starts_on) values ('32700000-0000-0000-0000-00000000000a', '32700000-0000-0000-0000-000000000e01', '32700000-0000-0000-0000-000000000c09', '2026-10-01')$$),
      ('bill', $$insert into dp_bill_covers (org_id, invoice_id, group_key, cover_from, cover_to) values ('32700000-0000-0000-0000-00000000000a', '32700000-0000-0000-0000-000000000b09', 'fuel', '2026-10-01', '2026-10-31')$$),
      ('machine of a bill', $$insert into dp_bill_covers (org_id, invoice_id, group_key, asset_id, cover_from, cover_to) values ('32700000-0000-0000-0000-00000000000a', '32700000-0000-0000-0000-000000000b01', 'machines_monthly', '32700000-0000-0000-0000-000000000e09', '2026-10-01', '2026-10-31')$$)
    ) s(what, sql)) x where x.got <> 'P0002 DP_NOT_FOUND'), null, 'INV-2 a row never names a parent of another organisation');

-- ── the signatures ──────────────────────────────────────────────────────────────────────────────────
-- kind: p = public (a signed-in person calls it), i = internal (only definer functions and the service role), h = pure helper (internal)
create temp table dp_fns (fn text primary key, kind text, returns text);
insert into dp_fns values
  ('dp_cost_people(uuid,uuid[],date,date)', 'i', 'SETOF dp_cost_row'), ('dp_cost_machines(uuid,uuid[],date,date)', 'i', 'SETOF dp_cost_row'),
  ('dp_cost_fuel(uuid,uuid[],date,date)', 'i', 'SETOF dp_cost_row'), ('dp_cost_subcontract(uuid,uuid[],date,date)', 'i', 'SETOF dp_cost_row'),
  ('dp_cost_materials(uuid,uuid[],date,date)', 'i', 'SETOF dp_cost_row'), ('dp_cost_expenses(uuid,uuid[],date,date)', 'i', 'SETOF dp_cost_row'),
  ('dp_cost_core(uuid,uuid[],date,date)', 'i', 'SETOF dp_cost_row'),
  ('dp_revenue_days(uuid,uuid[],date,date)', 'i', 'TABLE(project_id uuid, work_date date, validated numeric, waiting numeric, foreign_revenue_count integer, no_rate_count integer)'),
  ('dp_day_state(uuid,uuid[],date,date)', 'i', 'TABLE(project_id uuid, work_date date, has_validated boolean, pending_reports integer, pending_attendance integer, pending_timesheets integer, pending_machine_use integer, complete boolean)'),
  ('dp_person_rate_segments(uuid,uuid[],date,date)', 'i', 'TABLE(worker_id uuid, valid_from date, valid_to date, basis text, amount numeric, day_hours numeric, month_hours numeric, overtime_multiplier numeric, source text)'),
  ('dp_people_hours(uuid,uuid[],date,date)', 'i', 'TABLE(worker_id uuid, project_id uuid, work_date date, hours numeric)'),
  ('dp_day_figures(uuid,uuid[],date,date)', 'i', 'TABLE(project_id uuid, work_date date, working boolean, state text, cost_incomplete boolean, revenue_missing_count integer, failed boolean, revenue_validated numeric, revenue_waiting numeric, fixed numeric, variable numeric, unused numeric, estimate numeric, pending numeric, profit numeric, expected_profit numeric, counted boolean, by_group jsonb)'),
  ('dp_left_out_people(uuid,date,date)', 'i', 'TABLE(id uuid, name text, code text, reason text, records integer)'),
  ('dp_left_out_machines(uuid,date,date)', 'i', 'TABLE(id uuid, name text, code text, reason text, records integer)'),
  ('dp_split_amount(numeric,numeric[])', 'h', 'numeric[]'), ('dp_month_part(numeric,integer,boolean,boolean)', 'h', 'numeric'),
  ('org_working_days(uuid,date,date)', 'i', 'TABLE(day date, is_working boolean, working_days_in_month integer, is_last_working_day boolean, label text)'),
  ('dp_unsettled_advances(uuid,uuid)', 'i', 'TABLE(currency text, advance_count integer, outstanding numeric)'),
  ('dp_erp_only_total(uuid,uuid,date,date)', 'i', 'TABLE(amount numeric, as_of date)'),
  ('dp_waiting_bills(uuid,uuid[],date,date)', 'i', 'TABLE(project_id uuid, rental_bills_waiting integer, bills_without_day integer)'),
  ('dp_cost_groups(uuid)', 'i', 'TABLE(group_key text, name text, mark text, sort integer)'),
  ('daily_profit_settle(uuid,date,date)', 'i', 'integer'), ('daily_profit_settle_all()', 'i', 'integer'),
  ('daily_profit_sees_pay()', 'i', 'boolean'), ('dp_may_read(uuid)', 'i', 'boolean'), ('dp_may_write_people_home()', 'i', 'boolean'), ('dp_may_record_bill(uuid)', 'i', 'boolean'),
  ('daily_profit_page(jsonb)', 'p', 'jsonb'), ('daily_profit_projects(jsonb)', 'p', 'jsonb'), ('daily_profit_day(jsonb)', 'p', 'jsonb'),
  ('daily_profit_changes(jsonb)', 'p', 'jsonb'), ('daily_profit_left_out(jsonb)', 'p', 'jsonb'), ('get_daily_profit_setup()', 'p', 'jsonb'),
  ('get_people_home_projects(uuid)', 'p', 'jsonb'), ('get_equipment_home_projects(uuid)', 'p', 'jsonb'), ('get_equipment_monthly_costs(uuid)', 'p', 'jsonb'), ('get_dp_bill_covers(uuid)', 'p', 'jsonb'),
  ('save_equipment_monthly_cost(jsonb)', 'p', 'jsonb'), ('end_equipment_monthly_cost(uuid,date)', 'p', 'void'),
  ('save_people_home_project(jsonb)', 'p', 'jsonb'), ('save_equipment_home_project(jsonb)', 'p', 'jsonb'),
  ('save_fuel_price(jsonb)', 'p', 'jsonb'), ('archive_fuel_price(uuid)', 'p', 'void'), ('save_daily_profit_settings(jsonb)', 'p', 'void'), ('save_daily_cost_group(jsonb)', 'p', 'void'),
  ('save_dp_bill_cover(jsonb)', 'p', 'jsonb'), ('remove_dp_bill_cover(uuid)', 'p', 'void'),
  ('people_home_project_check(jsonb)', 'p', 'jsonb'), ('people_home_project_apply(jsonb)', 'p', 'jsonb'),
  ('equipment_home_project_check(jsonb)', 'p', 'jsonb'), ('equipment_home_project_apply(jsonb)', 'p', 'jsonb'), ('set_work_weekdays(smallint[])', 'p', 'void');
select is((select string_agg(fn, ', ' order by fn) from dp_fns where to_regprocedure('public.' || fn) is null), null, 'every function of the epic exists with its argument types');
select is((select string_agg(fn || ' returns ' || pg_get_function_result(to_regprocedure('public.' || fn)), ', ') from dp_fns
            where pg_get_function_result(to_regprocedure('public.' || fn)) is distinct from returns), null, 'every function has its final answer type');
select is((select string_agg(fn, ', ' order by fn) from dp_fns f join pg_proc p on p.oid = to_regprocedure('public.' || f.fn) where p.prosecdef is distinct from (f.kind <> 'h')), null,
  'every function that reads or writes is a definer, and the two pure helpers are not');
select is((select string_agg(fn, ', ' order by fn) from dp_fns f join pg_proc p on p.oid = to_regprocedure('public.' || f.fn)
            where not coalesce(array_to_string(p.proconfig, ';') ~ 'search_path=public, pg_temp', false)), null, 'every function pins its search path');
select is((select string_agg(fn, ', ' order by fn) from dp_fns where has_function_privilege('authenticated', 'public.' || fn, 'execute') is distinct from (kind = 'p')), null,
  'a signed-in person calls the public functions and no internal one');
select is((select string_agg(fn, ', ' order by fn) from dp_fns where has_function_privilege('anon', 'public.' || fn, 'execute')), null, 'a caller without a session calls nothing');
select is((select string_agg(fn, ', ' order by fn) from dp_fns where not has_function_privilege('service_role', 'public.' || fn, 'execute')), null, 'the service role calls every function');
select is((select string_agg(fn, ', ' order by fn) from dp_fns f join pg_proc p on p.oid = to_regprocedure('public.' || f.fn)
            where f.kind = 'p' and p.prosrc !~ '^\s*(declare[^$]*?)?begin\s+perform public\.assert_not_light\(\);\s+perform public\.assert_is_active_member\(\);'), null,
  'a public function first refuses a field account, then a person who is not an active member');
select is((select string_agg(fn, ', ' order by fn) from dp_fns f join pg_proc p on p.oid = to_regprocedure('public.' || f.fn)
            where f.kind <> 'p' and regexp_replace(p.prosrc, '--[^\n]*', '', 'g') ~ 'assert_not_light|assert_is_active_member'), null,
  'an internal function has no session check, because the settle job has no session');
select is((select string_agg(fn, ', ' order by fn) from dp_fns f join pg_proc p on p.oid = to_regprocedure('public.' || f.fn)
            where f.kind = 'i' and p.proargnames[1] = 'p_org' and regexp_replace(p.prosrc, '--[^\n]*', '', 'g') ~ 'auth_org_id'), null,
  'an internal function takes the organisation from p_org');
select is((select string_agg(a.attname || ' ' || format_type(a.atttypid, a.atttypmod), ', ' order by a.attnum) from pg_attribute a
            where a.attrelid = to_regclass('public.dp_cost_row') and a.attnum > 0 and not a.attisdropped),
  'project_id uuid, work_date date, group_key text, amount numeric, unused_amount numeric, estimate_amount numeric, pending_amount numeric, missing_count integer, foreign_count integer, foreign_amounts jsonb, record_count integer, hours numeric, failed boolean',
  'the row type of a cost has its final columns');

-- ── who may call ────────────────────────────────────────────────────────────────────────────────────
select is(pg_temp.holds('select public.daily_profit_sees_pay()'), 'Admin, Finance, Executive, Other Admin', 'INV-4 the pay right is Admin, Finance and Executive');
insert into labour_cost_classes (id, org_id, code, name) values ('32700000-0000-0000-0000-000000000501', '32700000-0000-0000-0000-00000000000a', 'dp0', 'DP');
insert into labour_cost_rates (org_id, subject_kind, class_id, basis, amount, effective_from) values ('32700000-0000-0000-0000-00000000000a', 'class', '32700000-0000-0000-0000-000000000501', 'hourly', 10, '2026-01-01');
select is((select string_agg(w.label, ', ') from who w where w.org = 'a'
            and (pg_temp.ask(w.k, 'select public.daily_profit_sees_pay()') = 'true') is distinct from (pg_temp.val(w.k, 'select count(*) > 0 from public.labour_cost_rates') = 'true')), null,
  'INV-4 daily_profit_sees_pay admits exactly the roles that read labour_cost_rates');
select is(pg_temp.holds($$select public.dp_may_read('32700000-0000-0000-0000-000000000c01')$$), 'Admin, Finance, Executive, own PM, PCM, OM', 'REQ-28 who reads the daily profit of a project');
select is(pg_temp.holds($$select public.dp_may_read('32700000-0000-0000-0000-000000000c09')$$), 'Other Admin', 'INV-2 a project of another organisation is not readable');
select is(pg_temp.ask('a1', 'select public.dp_may_read(null)'), 'false', 'no project is not a readable project');
select is(pg_temp.holds('select public.dp_may_write_people_home()'), 'Admin, Finance, HR Officer, Other Admin', 'INV-4 who may set the home project of a person');

-- the same people record a bill and its cover: the invoice function of the repository is asked with the same purchase
create function pg_temp.bills(p_purchase text) returns text language sql as $$
  select string_agg(w.label, ', ' order by w.k) from who w
   where pg_temp.err(w.k, format($q$select public.create_procurement_invoice(p_procurement_id => '32700000-0000-0000-0000-000000000%s', p_status => 'Received',
     p_invoice_date => '2026-10-31', p_amount => 10, p_tax_treatment => 'exclusive', p_tax_amount => 0)$q$, p_purchase)) not like '42501 %' $$;
select is(pg_temp.holds($$select public.dp_may_record_bill('32700000-0000-0000-0000-000000000a01')$$), 'Admin, Finance, Executive, own PM, other PM, PCM, OM, Equipment Manager, Equipment Officer, Project Administrator',
  'who records a bill on an approved rental purchase');
select is(pg_temp.holds($$select public.dp_may_record_bill('32700000-0000-0000-0000-000000000a01')$$), pg_temp.bills('a01'), 'the cover right equals create_procurement_invoice on an approved rental purchase');
select is(pg_temp.holds($$select public.dp_may_record_bill('32700000-0000-0000-0000-000000000a02')$$), pg_temp.bills('a02'), 'the cover right equals create_procurement_invoice on goods that wait for approval');
select is(pg_temp.holds($$select public.dp_may_record_bill('32700000-0000-0000-0000-000000000a09')$$), 'Other Admin', 'INV-2 a purchase of another organisation takes no cover');

-- each public function: the people who get its answer, and the people who hold the right but name a record that their organisation does not have.
-- Everybody else gets a refusal. A field account and a person who left are on no list.
insert into fuel_prices (id, org_id, starts_on, price_per_litre, currency) values ('32700000-0000-0000-0000-000000000801', '32700000-0000-0000-0000-00000000000a', '2026-09-01', 5, 'IDR');
create temp table dp_rights (fn text primary key, call text, who text, not_found text);
grant select on dp_rights to authenticated;
insert into dp_rights (fn, call, who, not_found) values
  ('page',      $$select public.daily_profit_page('{"project_id":"32700000-0000-0000-0000-000000000c01","from":"2026-10-01","to":"2026-10-31"}')$$, 'Admin, Finance, Executive, own PM, PCM, OM', null),
  ('day',       $$select public.daily_profit_day('{"project_id":"32700000-0000-0000-0000-000000000c01","date":"2026-10-14"}')$$, 'Admin, Finance, Executive, own PM, PCM, OM', null),
  ('changes',   $$select public.daily_profit_changes('{"project_id":"32700000-0000-0000-0000-000000000c01","from":"2026-10-01","to":"2026-10-31"}')$$, 'Admin, Finance, Executive, own PM, PCM, OM', null),
  ('setup',     $$select public.get_daily_profit_setup()$$, 'Admin, Finance, Executive, own PM, other PM, PCM, OM, Equipment Manager, Other Admin', null),
  ('covers',    $$select public.get_dp_bill_covers('32700000-0000-0000-0000-000000000b01')$$, 'Admin, Finance, Executive, own PM, other PM, PCM, OM, Equipment Manager, Equipment Officer, Project Administrator', 'Other Admin'),
  ('cover',     $$select public.save_dp_bill_cover('{"invoice_id":"32700000-0000-0000-0000-000000000b01","group_key":"fuel","asset_id":null,"cover_from":"2026-10-01","cover_to":"2026-10-31"}')$$, 'Admin, Finance, Executive, own PM, other PM, PCM, OM, Equipment Manager, Equipment Officer, Project Administrator', 'Other Admin'),
  ('monthly',   $$select public.save_equipment_monthly_cost('{"asset_id":"32700000-0000-0000-0000-000000000e01","starts_on":"2026-10-01","amount":5,"currency":"IDR"}')$$, 'Admin, Finance, own PM, other PM, Equipment Manager, Equipment Officer', 'Other Admin'),
  ('end',       $$select public.end_equipment_monthly_cost('32700000-0000-0000-0000-000000000802', '2026-10-31')$$, 'Admin, Finance, own PM, other PM, Equipment Manager, Equipment Officer', 'Other Admin'),
  ('p home',    $$select public.save_people_home_project('{"worker_id":"32700000-0000-0000-0000-000000000f01","project_id":null,"starts_on":"2026-10-01"}')$$, 'Admin, Finance, HR Officer', 'Other Admin'),
  ('e home',    $$select public.save_equipment_home_project('{"asset_id":"32700000-0000-0000-0000-000000000e01","project_id":null,"starts_on":"2026-10-01"}')$$, 'Admin, own PM, other PM, Equipment Manager', 'Other Admin'),
  ('fuel',      $$select public.save_fuel_price('{"starts_on":"2026-10-01","price_per_litre":5,"currency":"IDR"}')$$, 'Admin, Finance, Other Admin', null),
  ('fuel off',  $$select public.archive_fuel_price('32700000-0000-0000-0000-000000000801')$$, 'Admin, Finance', 'Other Admin'),
  ('settings',  $$select public.save_daily_profit_settings('{"fuel_method":"stock"}')$$, 'Admin, Finance, Other Admin', null),
  ('accounts',  $$select public.save_daily_profit_settings('{"erp_only_accounts":["5100"]}')$$, null, 'Admin, Other Admin'),
  ('group',     $$select public.save_daily_cost_group('{"group_key":"fuel","name":null,"mark":"variable"}')$$, 'Admin, Other Admin', null),
  ('weekdays',  $$select public.set_work_weekdays('{1,2,3,4,5}')$$, 'Admin, Other Admin', null),
  ('p check',   $$select public.people_home_project_check('[]')$$, 'Admin, Finance, own PM, other PM, PCM, OM, HR Officer, Equipment Manager, Other Admin', null),
  ('p apply',   $$select public.people_home_project_apply('[]')$$, 'Admin, Finance, own PM, other PM, PCM, OM, HR Officer, Equipment Manager, Other Admin', null),
  ('e check',   $$select public.equipment_home_project_check('[]')$$, 'Admin, own PM, other PM, Equipment Manager, Other Admin', null),
  ('e apply',   $$select public.equipment_home_project_apply('[]')$$, 'Admin, own PM, other PM, Equipment Manager, Other Admin', null),
  ('list',      $$select public.daily_profit_projects('{"from":"2026-10-01","to":"2026-10-31"}')$$, 'Admin, Finance, Executive, own PM, other PM, PCM, OM, HR Officer, Engineer, Equipment Manager, Equipment Officer, Project Administrator, Other Admin', null),
  ('left out',  $$select public.daily_profit_left_out('{"from":"2026-10-01","to":"2026-10-31"}')$$, 'Admin, Finance, Executive, own PM, other PM, PCM, OM, HR Officer, Engineer, Equipment Manager, Equipment Officer, Project Administrator, Other Admin', null);
select is((select string_agg(fn || ': ' || coalesce(pg_temp.admitted(call), 'nobody'), E'\n') from dp_rights where pg_temp.admitted(call) is distinct from dp_rights.who), null,
  'REQ-28, REQ-29, INV-4 each public function admits exactly the people of its right');
select is((select string_agg(fn || ': ' || coalesce(pg_temp.admitted(call, 'P0002 DP_NOT_FOUND'), 'nobody'), E'\n') from dp_rights
            where pg_temp.admitted(call, 'P0002 DP_NOT_FOUND') is distinct from dp_rights.not_found), null,
  'INV-2 a person with the right who names a record of another organisation finds nothing');
select is((select string_agg(fn || ' ' || w.label || ' ' || pg_temp.err(w.k, call), E'\n') from dp_rights r, who w
            where w.label <> all (string_to_array(concat_ws(', ', r.who, r.not_found), ', ')) and w.k not in ('b4', 'b5') and pg_temp.err(w.k, call) <> '42501 DP_ROLE'), null,
  'INV-4 everybody outside the right gets the coded refusal from every function');
select is((select string_agg(distinct pg_temp.err('a9', call), ', ') from dp_rights where fn not in ('list', 'left out')), '42501 DP_ROLE', 'a person without the right gets the coded refusal');
select is((select string_agg(distinct pg_temp.err('b4', call), ', ') from dp_rights), '42501 LIGHT_ACCOUNT', 'a field account is refused by every public function');
select is((select string_agg(fn, ', ') from dp_rights where pg_temp.err('b5', call) not like '42501 %'), null, 'a person who left is refused by every public function');
select is(pg_temp.err('c1', $$select public.save_dp_bill_cover('{"invoice_id":"32700000-0000-0000-0000-000000000b01","group_key":"fuel","cover_from":"2026-10-01","cover_to":"2026-10-31"}')$$), 'P0002 DP_NOT_FOUND',
  'INV-2 a bill of another organisation is not found');
select is(pg_temp.err('a1', $$select public.remove_dp_bill_cover('32700000-0000-0000-0000-000000000e01')$$), 'P0002 DP_NOT_FOUND', 'a cover that does not exist is not found');

-- the named manager of a project, whose job role lost the right to see prices
update profiles set built_in_role = 'project_manager' where id = '32700000-0000-0000-0000-0000000000a5';
delete from built_in_role_capabilities where role_key = 'project_manager' and capability = 'sees_prices';
update projects set project_manager_id = '32700000-0000-0000-0000-0000000000a5' where id = '32700000-0000-0000-0000-000000000c01';
select is(pg_temp.ask('a5', $$select public.dp_may_read('32700000-0000-0000-0000-000000000c01')$$), 'true', 'REQ-28 the manager of the project reads it while the organisation shows prices');
update organizations set hide_prices_from_requesters = true where id = '32700000-0000-0000-0000-00000000000a';
select is(pg_temp.ask('a5', $$select public.dp_may_read('32700000-0000-0000-0000-000000000c01')$$), 'false', 'REQ-28 a reader whose prices are hidden reads no daily profit');
update organizations set hide_prices_from_requesters = false where id = '32700000-0000-0000-0000-00000000000a';

-- ── the answers of the contract ─────────────────────────────────────────────────────────────────────
select is(pg_temp.val('a1', $$select string_agg(k, ', ' order by k collate "C") from jsonb_object_keys(public.daily_profit_page('{"project_id":"32700000-0000-0000-0000-000000000c01","from":"2026-10-01","to":"2026-10-31"}')) k$$),
  'advances, currency, days, groups, leftOut, notInDailyProfit, notices, payAccess, projectCurrencyMismatch, summary', 'the page answer has every key of the contract');
select is(pg_temp.val('a1', $$select public.get_daily_profit_setup() -> 'groups'$$)::jsonb,
  '[{"key":"people_monthly","name":null,"mark":"fixed"},{"key":"machines_monthly","name":null,"mark":"fixed"},{"key":"people_day_hour","name":null,"mark":"variable"},{"key":"machines_day_hour","name":null,"mark":"variable"},{"key":"subcontractors","name":null,"mark":"variable"},{"key":"fuel","name":null,"mark":"variable"},{"key":"materials","name":null,"mark":"variable"},{"key":"expenses","name":null,"mark":"variable"}]'::jsonb,
  'REQ-38 the eight cost groups come back with their start marks when the organisation changed nothing');
insert into daily_cost_groups (org_id, group_key, name, mark) values ('32700000-0000-0000-0000-00000000000a', 'fuel', 'Diesel', 'fixed');
select is((select string_agg(group_key || ' ' || coalesce(name, '-') || ' ' || mark, ', ' order by sort) from dp_cost_groups('32700000-0000-0000-0000-00000000000a') where group_key in ('fuel', 'materials')),
  'fuel Diesel fixed, materials - variable', 'REQ-38 a changed cost group carries its own name and mark');
select is((select string_agg(mark, ', ') from dp_cost_groups('32700000-0000-0000-0000-00000000000b') where group_key = 'fuel'), 'variable', 'INV-2 another organisation keeps the start mark');

-- ── the two split helpers ───────────────────────────────────────────────────────────────────────────
select is(dp_split_amount(454545.45, '{6,2}'), '{340909.09,113636.36}'::numeric[], 'REQ-15 a day is split by 6 and 2 hours');
select is(dp_split_amount(100, '{1,1,1}'), '{33.34,33.33,33.33}'::numeric[], 'REQ-15 a tie gives the remainder to the first part');
select is(dp_split_amount(100, '{1,0,2}'), '{33.33,0,66.67}'::numeric[], 'REQ-15 a part without weight gets nothing');
select ok(dp_split_amount(100, '{0,0}') is null and dp_split_amount(100, null) is null and dp_split_amount(100, '{}') is null, 'REQ-15 no weight gives no split');
select setseed(0.27);
select is((select count(*) from (select round((random() * 10000000)::numeric, 2) a, array(select round((random() * 12)::numeric, 2) + 0.01 from generate_series(1, 1 + (i % 7))) w from generate_series(1, 1000) i) r
            where (select sum(x) from unnest(dp_split_amount(r.a, r.w)) x) is distinct from r.a), 0::bigint, 'REQ-15 the parts of 1000 random splits add up to the amount');
select is(dp_month_part(10000000, 22, false, true), 454545.45, 'REQ-12 the daily part of a month with 22 working days');
select is(dp_month_part(10000000, 22, true, true), 454545.55, 'REQ-17 the last working day carries the remainder');
select is(dp_month_part(10000000, 22, true, false), 454545.45, 'a part of a month carries no remainder');
select is(dp_month_part(10000000, 0, true, true), 0::numeric, 'a month without a working day costs nothing and divides by nothing');
select is((select count(*) from (select round((random() * 90000000)::numeric, 2) a, 1 + (i % 31) n from generate_series(1, 500) i) r
            where (select sum(dp_month_part(r.a, r.n, d = r.n, true)) from generate_series(1, r.n) d) is distinct from r.a), 0::bigint, 'REQ-17 the parts of a month add up to the monthly amount');

-- ── the calendar ────────────────────────────────────────────────────────────────────────────────────
insert into org_revenue_plan_settings (org_id, enabled, working_weekdays) values ('32700000-0000-0000-0000-00000000000a', true, '{1,2,3,4,5,6}')
  on conflict (org_id) do update set enabled = true, working_weekdays = '{1,2,3,4,5,6}';
insert into org_non_working_dates (org_id, work_date, label) values ('32700000-0000-0000-0000-00000000000a', '2026-12-25', 'Holiday'), ('32700000-0000-0000-0000-00000000000a', '2026-10-31', null);
create function pg_temp.calendar_differs(p_org uuid) returns bigint language sql as $$
  select count(*) from generate_series(date '2026-09-10', date '2026-09-10' + 399, interval '1 day') g
    full join public.org_working_days(p_org, date '2026-09-10', date '2026-09-10' + 399) w on w.day = g::date
   where w.is_working is distinct from public.org_is_working_day(p_org, g::date) $$;
select is(pg_temp.calendar_differs('32700000-0000-0000-0000-00000000000a'), 0::bigint, 'REQ-10 400 days equal org_is_working_day while the revenue plan is on');
update org_revenue_plan_settings set enabled = false where org_id = '32700000-0000-0000-0000-00000000000a';
select is(pg_temp.calendar_differs('32700000-0000-0000-0000-00000000000a') + pg_temp.calendar_differs('32700000-0000-0000-0000-00000000000b'), 0::bigint,
  'REQ-10 400 days equal org_is_working_day while the revenue plan is off, and without a settings row');
select is((select working_days_in_month || ' ' || string_agg(day::text, ',') filter (where is_last_working_day) from org_working_days('32700000-0000-0000-0000-00000000000a', '2026-10-30', '2026-10-30') group by working_days_in_month),
  '26 2026-10-30', 'REQ-10 the month counts stay those of the whole month when the period cuts it');
select is((select string_agg(day || ' ' || is_working || ' ' || coalesce(label, '-'), ', ' order by day) from org_working_days('32700000-0000-0000-0000-00000000000a', '2026-12-25', '2026-12-26')),
  '2026-12-25 false Holiday, 2026-12-26 true -', 'REQ-10 a non-working date carries its label');

select * from finish();
rollback;
