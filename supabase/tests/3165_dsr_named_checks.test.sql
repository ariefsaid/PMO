-- 3165_dsr_named_checks.test.sql — #2744: dsr_replace_lines and dsr_correct call one named function for each rule.
-- DNC-7 onward pass on the version before 3165 too: they hold the exact refusals, their order and the results.
begin;
create extension if not exists pgtap;
select plan(31);

insert into organizations (id, name, default_currency, default_timezone) values
  ('31650000-0000-0000-0000-00000000000a', 'DNC Org', 'USD', 'UTC'), ('31650000-0000-0000-0000-00000000000b', 'DNC Other Org', 'USD', 'UTC');
insert into auth.users (id, email) values ('31650000-0000-0000-0000-0000000000a1', 'dnc-eng@example.com'), ('31650000-0000-0000-0000-0000000000a2', 'dnc-fin@example.com'),
  ('31650000-0000-0000-0000-0000000000a3', 'dnc-exec@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('31650000-0000-0000-0000-0000000000a1', '31650000-0000-0000-0000-00000000000a', 'DNC Eng', 'dnc-eng@example.com', 'Engineer', 'active'),
  ('31650000-0000-0000-0000-0000000000a2', '31650000-0000-0000-0000-00000000000a', 'DNC Fin', 'dnc-fin@example.com', 'Finance', 'active'),
  ('31650000-0000-0000-0000-0000000000a3', '31650000-0000-0000-0000-00000000000a', 'DNC Exec', 'dnc-exec@example.com', 'Executive', 'active');
insert into projects (id, org_id, name, status, currency) values ('31650000-0000-0000-0000-0000000000d1', '31650000-0000-0000-0000-00000000000a', 'DNC Contract', 'Ongoing Project', 'USD');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('31650000-0000-0000-0000-0000000000e1', '31650000-0000-0000-0000-00000000000a', '31650000-0000-0000-0000-0000000000d1', 'WO one', 'Issued', 10000, 'exclusive', 0), ('31650000-0000-0000-0000-0000000000e2', '31650000-0000-0000-0000-00000000000a', '31650000-0000-0000-0000-0000000000d1', 'WO two', 'Issued', 10000, 'exclusive', 0);
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) values
  ('31650000-0000-0000-0000-0000000000f1', '31650000-0000-0000-0000-00000000000a', '31650000-0000-0000-0000-0000000000d1', 'L1', 'Weld', 'm', 100, 5), ('31650000-0000-0000-0000-0000000000f2', '31650000-0000-0000-0000-00000000000a', '31650000-0000-0000-0000-0000000000d1', 'L2', 'Paint', 'm2', 100, 5);
insert into work_order_lines (id, org_id, work_order_id, boq_item_id, quantity) values
  ('31650000-0000-0000-0000-000000000011', '31650000-0000-0000-0000-00000000000a', '31650000-0000-0000-0000-0000000000e1', '31650000-0000-0000-0000-0000000000f1', 100), ('31650000-0000-0000-0000-000000000012', '31650000-0000-0000-0000-00000000000a', '31650000-0000-0000-0000-0000000000e2', '31650000-0000-0000-0000-0000000000f2', 100);
insert into work_order_sections (id, org_id, project_id, work_order_id, code, name) values
  ('31650000-0000-0000-0000-000000000051', '31650000-0000-0000-0000-00000000000a', '31650000-0000-0000-0000-0000000000d1', '31650000-0000-0000-0000-0000000000e1', 'A', 'Section A'), ('31650000-0000-0000-0000-000000000052', '31650000-0000-0000-0000-00000000000a', '31650000-0000-0000-0000-0000000000d1', '31650000-0000-0000-0000-0000000000e2', 'B', 'Section B');
insert into crews (id, org_id, code, name) values ('31650000-0000-0000-0000-000000000061', '31650000-0000-0000-0000-00000000000a', 'C1', 'Crew one'), ('31650000-0000-0000-0000-000000000062', '31650000-0000-0000-0000-00000000000b', 'C2', 'Crew of another org');
insert into dsr_idle_reasons (id, org_id, label, archived_at) values
  ('31650000-0000-0000-0000-000000000071', '31650000-0000-0000-0000-00000000000a', 'DNC Wait', null), ('31650000-0000-0000-0000-000000000072', '31650000-0000-0000-0000-00000000000a', 'DNC Retired', now());
insert into stock_units (id, org_id, code, name) values ('31650000-0000-0000-0000-000000000031', '31650000-0000-0000-0000-00000000000a', 'KG', 'Kilogram');
insert into stock_items (id, org_id, code, name, unit_id) values ('31650000-0000-0000-0000-000000000041', '31650000-0000-0000-0000-00000000000a', 'ROD', 'Rod', '31650000-0000-0000-0000-000000000031');
create or replace function pg_temp._as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp._as(uuid) to authenticated;
create temp table t_ids (k text primary key, v uuid);
grant all on t_ids to authenticated;
create or replace function pg_temp._save(p jsonb) returns uuid language sql as $$
  select public.dsr_save_draft(jsonb_build_object('id', r.id, 'expected_revision', r.updated_at) || p)
    from public.daily_site_reports r where r.id = (select v from t_ids where k = 'r') $$;
grant execute on function pg_temp._save(jsonb) to authenticated;

-- ── Structure: each check is a named function that no app user can call, and its hub calls it. ──────────────────
create temp table t_checks (f text primary key);
insert into t_checks values
  ('public.dsr_check_progress_item(public.daily_site_reports,jsonb,integer)'),
  ('public.dsr_check_line_quantity(text,jsonb,integer)'),
  ('public.dsr_check_progress_section(public.daily_site_reports,jsonb,integer)'),
  ('public.dsr_check_progress_crew(public.daily_site_reports,jsonb,integer)'),
  ('public.dsr_check_idle_period(public.daily_site_reports,jsonb,integer)'),
  ('public.dsr_check_consumable_item(public.daily_site_reports,jsonb,integer)'),
  ('public.dsr_check_consumable_work_item(public.daily_site_reports,jsonb,integer)'),
  ('public.dsr_check_correction_state(text,timestamptz)'),
  ('public.dsr_check_correction_right(uuid,uuid,uuid)'),
  ('public.dsr_check_correction_single(uuid)');
select is((select string_agg(f, ', ' order by f) from t_checks where to_regprocedure(f) is null), null, 'DNC-1 every named check exists');
select is((select string_agg(c.f || ' ' || r.r, ', ' order by c.f, r.r) from t_checks c
  cross join (values ('anon'), ('authenticated'), ('service_role')) r(r)
  where has_function_privilege(r.r, to_regprocedure(c.f), 'execute')), null, 'DNC-2 no app role can call a check');
select is((select count(*)::int from t_checks c join pg_proc p on p.oid = to_regprocedure(c.f)
  where p.proacl is not null and not exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0)), 10, 'DNC-3 public cannot call a check');
select is((select count(*)::int from t_checks c join pg_proc p on p.oid = to_regprocedure(c.f)
  where 'search_path=public, pg_temp' = any (p.proconfig)), 10, 'DNC-4 each check has a fixed search_path');
select is((select string_agg(n, ', ' order by n) from unnest(array['dsr_check_progress_item', 'dsr_check_line_quantity', 'dsr_check_progress_section', 'dsr_check_progress_crew', 'dsr_check_idle_period', 'dsr_check_consumable_item', 'dsr_check_consumable_work_item']) n
  where pg_get_functiondef('public.dsr_replace_lines(public.daily_site_reports,jsonb)'::regprocedure) !~ ('public\.' || n || '\(')), null, 'DNC-5 dsr_replace_lines calls its checks');
select is((select string_agg(n, ', ' order by n) from unnest(array['dsr_check_correction_state', 'dsr_check_correction_right', 'dsr_check_correction_single']) n
  where pg_get_functiondef('public.dsr_correct(uuid,text)'::regprocedure) !~ ('public\.' || n || '\(')), null, 'DNC-6 dsr_correct calls its checks');
-- ── Behaviour: the exact refusals and their order, the same before and after the split. ──────────────────────────
set local role authenticated;
select pg_temp._as('31650000-0000-0000-0000-0000000000a1');
insert into t_ids values ('r', public.dsr_save_draft(jsonb_build_object('work_order_id', '31650000-0000-0000-0000-0000000000e1', 'work_date', '2026-03-10')));
select throws_ok($$ select pg_temp._save('{"progress": [{"work_order_line_id": "31650000-0000-0000-0000-000000000011", "quantity": 1}, {"work_order_line_id": "31650000-0000-0000-0000-000000000012", "quantity": -1}]}') $$,
  '23514', 'progress line 2 is not a contract item of this work order', 'DNC-7 the contract item is checked before the quantity');
select throws_ok($$ select pg_temp._save('{"progress": [{"work_order_line_id": "x", "quantity": 1}]}') $$,
  '23514', 'progress line 1 is not a contract item of this work order', 'DNC-8 an id that cannot be read is refused the same way');
select throws_ok($$ select pg_temp._save('{"progress": [{"work_order_line_id": "31650000-0000-0000-0000-000000000011", "quantity": 1}, {"work_order_line_id": "31650000-0000-0000-0000-000000000011", "quantity": 1.2345, "section_id": "31650000-0000-0000-0000-000000000052"}]}') $$,
  '22023', 'progress line 2 needs a positive quantity with at most 3 decimals', 'DNC-9 the quantity is checked before the section');
select throws_ok($$ select pg_temp._save('{"progress": [{"work_order_line_id": "31650000-0000-0000-0000-000000000011", "quantity": "many"}]}') $$,
  '22023', 'progress line 1 needs a positive quantity with at most 3 decimals', 'DNC-10 a quantity that cannot be read is refused the same way');
select throws_ok($$ select pg_temp._save('{"progress": [{"work_order_line_id": "31650000-0000-0000-0000-000000000011", "quantity": 100000000000}]}') $$,
  '22023', 'progress line 1 needs a positive quantity with at most 3 decimals', 'DNC-11 a quantity that is too large is refused');
select throws_ok($$ select pg_temp._save('{"progress": [{"work_order_line_id": "31650000-0000-0000-0000-000000000011", "quantity": 1, "section_id": "31650000-0000-0000-0000-000000000052", "crew_id": "31650000-0000-0000-0000-000000000062"}]}') $$,
  '23514', 'progress line 1 names a section that is not on this work order', 'DNC-12 the section is checked before the crew');
select throws_ok($$ select pg_temp._save('{"progress": [{"work_order_line_id": "31650000-0000-0000-0000-000000000011", "quantity": 1, "crew_id": "31650000-0000-0000-0000-000000000062"}]}') $$,
  '23503', 'progress line 1 names a crew that is not in this organisation', 'DNC-13 a crew of another organisation is refused');
select throws_ok($$ select pg_temp._save('{"progress": [{"work_order_line_id": "31650000-0000-0000-0000-000000000011", "quantity": 1, "crew_id": "x"}]}') $$,
  '23503', 'progress line 1 names a crew that is not in this organisation', 'DNC-14 a crew id that cannot be read is refused');
select throws_ok($$ select pg_temp._save('{"idle": [{"minutes": 30, "reason_id": "31650000-0000-0000-0000-000000000071"}, {"minutes": 1441, "reason_id": "31650000-0000-0000-0000-000000000072"}]}') $$,
  '22023', 'idle period 2 needs 1 to 1440 minutes', 'DNC-15 the minutes are checked before the reason');
select throws_ok($$ select pg_temp._save('{"idle": [{"minutes": 0, "reason_id": "31650000-0000-0000-0000-000000000071"}]}') $$,
  '22023', 'idle period 1 needs 1 to 1440 minutes', 'DNC-16 zero minutes are refused');
select throws_ok($$ select pg_temp._save('{"idle": [{"minutes": 30, "reason_id": "31650000-0000-0000-0000-000000000072"}]}') $$,
  '23503', 'idle period 1 has an unknown reason', 'DNC-17 an archived reason is refused');
select throws_ok($$ select pg_temp._save('{"consumables": [{"stock_item_id": "31650000-0000-0000-0000-000000000041", "quantity": 1}, {"stock_item_id": "31650000-0000-0000-0000-000000000042", "quantity": 0}]}') $$,
  '23503', 'consumable 2 is not a stock item of this organisation', 'DNC-18 the stock item is checked before the quantity');
select throws_ok($$ select pg_temp._save('{"consumables": [{"stock_item_id": "31650000-0000-0000-0000-000000000041", "quantity": 0, "work_order_line_id": "31650000-0000-0000-0000-000000000012"}]}') $$,
  '22023', 'consumable 1 needs a positive quantity with at most 3 decimals', 'DNC-19 the quantity is checked before the contract item');
select throws_ok($$ select pg_temp._save('{"consumables": [{"stock_item_id": "31650000-0000-0000-0000-000000000041", "quantity": 1, "work_order_line_id": "31650000-0000-0000-0000-000000000012"}]}') $$,
  '23514', 'consumable 1 is not a contract item of this work order', 'DNC-20 a contract item of another work order is refused');
select throws_ok($$ select pg_temp._save('{"consumables": [{"stock_item_id": "31650000-0000-0000-0000-000000000041", "quantity": 1, "work_order_line_id": "x"}]}') $$,
  '23514', 'consumable 1 is not a contract item of this work order', 'DNC-21 a contract item id that cannot be read is refused');
select lives_ok($$ select pg_temp._save('{"progress": [{"work_order_line_id": "31650000-0000-0000-0000-000000000011", "quantity": 1, "section_id": "31650000-0000-0000-0000-000000000051", "crew_id": "31650000-0000-0000-0000-000000000061", "sub_stage": " Fit "}, {"work_order_line_id": "31650000-0000-0000-0000-000000000011", "quantity": 0.125, "section_id": "", "crew_id": " "}], "idle": [{"minutes": 30, "reason_id": "31650000-0000-0000-0000-000000000071"}], "consumables": [{"stock_item_id": "31650000-0000-0000-0000-000000000041", "quantity": 1, "work_order_line_id": "31650000-0000-0000-0000-000000000011"}, {"stock_item_id": "31650000-0000-0000-0000-000000000041", "quantity": 2.5}]}') $$, 'DNC-22a a full report saves');
select is((select string_agg(concat_ws('/', position, right(work_order_line_id::text, 2), coalesce(right(section_id::text, 2), '-'), coalesce(sub_stage, '-'), quantity::float8, unit, coalesce(right(crew_id::text, 2), '-')), ' ' order by position) from dsr_progress_lines where report_id = (select v from t_ids where k = 'r')),
  '1/11/51/Fit/1/m/61 2/11/-/-/0.125/m/-', 'DNC-22b the progress lines are stored: an empty section or crew is none');
select is((select string_agg(concat_ws('/', position, minutes, right(reason_id::text, 2)), ' ' order by position) from dsr_idle_periods where report_id = (select v from t_ids where k = 'r')),
  '1/30/71', 'DNC-22c the idle period is stored');
select is((select string_agg(concat_ws('/', position, right(stock_item_id::text, 2), quantity::float8, unit, coalesce(right(work_order_line_id::text, 2), '-')), ' ' order by position) from dsr_consumables where report_id = (select v from t_ids where k = 'r')),
  '1/41/1/KG/11 2/41/2.5/KG/-', 'DNC-22d the consumables are stored');
select throws_ok($$ select public.dsr_correct((select v from t_ids where k = 'r'), 'Wrong length') $$, '42501', 'only the current validated report can be corrected', 'DNC-23 a draft is refused before the right is checked');
reset role;
update daily_site_reports set status = 'validated', submitted_at = now(), validated_at = now(), validated_by = '31650000-0000-0000-0000-0000000000a2' where id = (select v from t_ids where k = 'r');
set local role authenticated;
select pg_temp._as('31650000-0000-0000-0000-0000000000a3');
select throws_ok($$ select public.dsr_correct((select v from t_ids where k = 'r'), 'Wrong length') $$, '42501', 'you cannot correct this report', 'DNC-24 a person who cannot validate cannot correct');
select pg_temp._as('31650000-0000-0000-0000-0000000000a2');
select lives_ok($$ select public.dsr_correct((select v from t_ids where k = 'r'), 'Wrong length') $$, 'DNC-25 a validator corrects');
select throws_ok($$ select public.dsr_correct((select v from t_ids where k = 'r'), 'Wrong length') $$, '23505', 'a correction of this report already exists', 'DNC-26 a second correction is refused');
select pg_temp._as('31650000-0000-0000-0000-0000000000a3');
select throws_ok($$ select public.dsr_correct((select v from t_ids where k = 'r'), 'Wrong length') $$, '42501', 'you cannot correct this report', 'DNC-27 the right is checked before the second correction');
reset role;
update daily_site_reports set superseded_at = now() where id = (select v from t_ids where k = 'r');
set local role authenticated;
select pg_temp._as('31650000-0000-0000-0000-0000000000a2');
select throws_ok($$ select public.dsr_correct((select v from t_ids where k = 'r'), 'Wrong length') $$, '42501', 'only the current validated report can be corrected', 'DNC-28 a superseded report is refused first');
reset role;
select * from finish();
rollback;
