-- 3164_mrq_submit_named_checks.test.sql — #2744: mrq_submit calls one named function for each rule.
-- MNC-6 onward pass on the version before 3164 too: they hold the exact refusals, their order and the results.
begin;
create extension if not exists pgtap;
select plan(20);

insert into organizations (id, name, default_currency, default_timezone) values ('31640000-0000-0000-0000-00000000000a', 'MNC Org', 'IDR', 'Asia/Jakarta');
insert into auth.users (id, email) values ('31640000-0000-0000-0000-0000000000a1', 'mnc-admin@example.com'), ('31640000-0000-0000-0000-0000000000a2', 'mnc-eng@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('31640000-0000-0000-0000-0000000000a1', '31640000-0000-0000-0000-00000000000a', 'MNC Admin', 'mnc-admin@example.com', 'Admin', 'active'),
  ('31640000-0000-0000-0000-0000000000a2', '31640000-0000-0000-0000-00000000000a', 'MNC Eng', 'mnc-eng@example.com', 'Engineer', 'active');
insert into projects (id, org_id, name, status) values ('31640000-0000-0000-0000-0000000000d1', '31640000-0000-0000-0000-00000000000a', 'MNC Site', 'Ongoing Project');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('31640000-0000-0000-0000-0000000000e1', '31640000-0000-0000-0000-00000000000a', '31640000-0000-0000-0000-0000000000d1', 'MNC WO', 'Issued', 10000, 'exclusive', 0);
insert into stock_units (id, org_id, code, name) values ('31640000-0000-0000-0000-000000000031', '31640000-0000-0000-0000-00000000000a', 'KG', 'Kilogram');
insert into stock_items (id, org_id, code, name, unit_id) values
  ('31640000-0000-0000-0000-000000000041', '31640000-0000-0000-0000-00000000000a', 'ROD', 'Rod', '31640000-0000-0000-0000-000000000031'), ('31640000-0000-0000-0000-000000000042', '31640000-0000-0000-0000-00000000000a', 'GAS', 'Gas', '31640000-0000-0000-0000-000000000031'), ('31640000-0000-0000-0000-000000000043', '31640000-0000-0000-0000-00000000000a', 'BOX', 'Box', '31640000-0000-0000-0000-000000000031');
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) values
  ('31640000-0000-0000-0000-000000000021', '31640000-0000-0000-0000-00000000000a', '31640000-0000-0000-0000-0000000000d1', 'PIP-01', 'Pipe', 'm', 10, 10);
insert into work_order_lines (org_id, work_order_id, boq_item_id, quantity) values ('31640000-0000-0000-0000-00000000000a', '31640000-0000-0000-0000-0000000000e1', '31640000-0000-0000-0000-000000000021', 10);
-- The plan of the work order: 20 of ROD and 20 of GAS. BOX has no plan.
insert into boq_material_allowances (org_id, boq_item_id, item_id, planned_quantity) values
  ('31640000-0000-0000-0000-00000000000a', '31640000-0000-0000-0000-000000000021', '31640000-0000-0000-0000-000000000041', 20), ('31640000-0000-0000-0000-00000000000a', '31640000-0000-0000-0000-000000000021', '31640000-0000-0000-0000-000000000042', 20);
insert into work_order_sections (id, org_id, project_id, work_order_id, code, name) values
  ('31640000-0000-0000-0000-000000000051', '31640000-0000-0000-0000-00000000000a', '31640000-0000-0000-0000-0000000000d1', '31640000-0000-0000-0000-0000000000e1', 'A', 'Section A');
insert into work_order_section_material_plan (org_id, work_order_id, section_id, item_id, quantity) values
  ('31640000-0000-0000-0000-00000000000a', '31640000-0000-0000-0000-0000000000e1', '31640000-0000-0000-0000-000000000051', '31640000-0000-0000-0000-000000000041', 5);
create or replace function pg_temp._as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp._as(uuid) to authenticated;
create or replace function pg_temp._today() returns date language sql as $$ select (now() at time zone 'Asia/Jakarta')::date $$;
grant execute on function pg_temp._today() to authenticated;
create or replace function pg_temp._draft(p_needed date, p_section uuid, p_lines jsonb) returns uuid language sql as $$
  select public.mrq_save_draft(null, jsonb_build_object('work_order_id', '31640000-0000-0000-0000-0000000000e1', 'needed_by', p_needed, 'section_id', p_section), p_lines) $$;
grant execute on function pg_temp._draft(date, uuid, jsonb) to authenticated;
create or replace function pg_temp._line(p_item text, p_qty numeric, p_reason text default null) returns jsonb language sql as $$
  select jsonb_build_object('item_id', '31640000-0000-0000-0000-0000000000' || p_item, 'quantity', p_qty, 'over_plan_reason', p_reason) $$;
grant execute on function pg_temp._line(text, numeric, text) to authenticated;
create temp table t_ids (k text primary key, v uuid);
grant all on t_ids to authenticated;

-- ── Structure: each check is a named function that no app user can call, and its hub calls it. ──────────────────
create temp table t_checks (f text primary key);
insert into t_checks values
  ('public.mrq_check_work_order_open(uuid)'),
  ('public.mrq_check_cutoff(time,text,date)'),
  ('public.mrq_check_min_lead(uuid,text,date)'),
  ('public.mrq_check_line_plan(integer,numeric,text,numeric,text,numeric)'),
  ('public.mrq_check_line_section_plan(integer,uuid,numeric,text,uuid,uuid)');
select is((select string_agg(f, ', ' order by f) from t_checks where to_regprocedure(f) is null), null, 'MNC-1 every named check exists');
select is((select string_agg(c.f || ' ' || r.r, ', ' order by c.f, r.r) from t_checks c
  cross join (values ('anon'), ('authenticated'), ('service_role')) r(r)
  where has_function_privilege(r.r, to_regprocedure(c.f), 'execute')), null, 'MNC-2 no app role can call a check');
select is((select count(*)::int from t_checks c join pg_proc p on p.oid = to_regprocedure(c.f)
  where p.proacl is not null and not exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0)), 5, 'MNC-3 public cannot call a check');
select is((select count(*)::int from t_checks c join pg_proc p on p.oid = to_regprocedure(c.f)
  where 'search_path=public, pg_temp' = any (p.proconfig)), 5, 'MNC-4 each check has a fixed search_path');
select is((select string_agg(n, ', ' order by n) from unnest(array['mrq_check_work_order_open', 'mrq_check_cutoff', 'mrq_check_min_lead', 'mrq_check_line_plan', 'mrq_check_line_section_plan']) n
  where pg_get_functiondef('public.mrq_submit(uuid,uuid)'::regprocedure) !~ ('public\.' || n || '\(')), null, 'MNC-5 mrq_submit calls its checks');
-- ── Behaviour: the exact refusals and their order, the same before and after the split. ──────────────────────────
insert into approval_chain_steps (org_id, position, role, label, only_over_plan) values
  ('31640000-0000-0000-0000-00000000000a', 1, 'Admin', 'Check', false), ('31640000-0000-0000-0000-00000000000a', 2, 'Admin', 'Over plan', true);
set local role authenticated;
select pg_temp._as('31640000-0000-0000-0000-0000000000a2');
insert into t_ids values
  ('tomorrow', pg_temp._draft(pg_temp._today() + 1, null, jsonb_build_array(pg_temp._line('43', 1)))),
  ('no_plan', pg_temp._draft(pg_temp._today() + 5, null, jsonb_build_array(pg_temp._line('43', 1)))),
  ('second_line', pg_temp._draft(pg_temp._today() + 5, null, jsonb_build_array(pg_temp._line('41', 21, 'More welds'), pg_temp._line('42', 21)))),
  ('section_second', pg_temp._draft(pg_temp._today() + 5, '31640000-0000-0000-0000-000000000051', jsonb_build_array(pg_temp._line('42', 21, 'More gas'), pg_temp._line('41', 6)))),
  ('within', pg_temp._draft(pg_temp._today() + 5, '31640000-0000-0000-0000-000000000051', jsonb_build_array(pg_temp._line('41', 5), pg_temp._line('42', 1)))),
  ('section_over', pg_temp._draft(pg_temp._today() + 5, '31640000-0000-0000-0000-000000000051', jsonb_build_array(pg_temp._line('41', 1, 'Rework'), pg_temp._line('42', 1)))),
  ('plan_over', pg_temp._draft(pg_temp._today() + 5, null, jsonb_build_array(pg_temp._line('42', 20, 'Leak'))));
reset role;
insert into material_request_settings (org_id, cutoff_time, min_lead_days) values ('31640000-0000-0000-0000-00000000000a', '00:00', 3)
  on conflict (org_id) do update set cutoff_time = excluded.cutoff_time, min_lead_days = excluded.min_lead_days;
update work_orders set status = 'Closed' where id = '31640000-0000-0000-0000-0000000000e1';
set local role authenticated;
select throws_ok($$ select public.mrq_submit((select v from t_ids where k = 'tomorrow')) $$, 'P0001', 'MRQ_WORK_ORDER: the work order is closed or cancelled', 'MNC-6 a closed work order is refused before the dates');
reset role;
update work_orders set status = 'Issued' where id = '31640000-0000-0000-0000-0000000000e1';
set local role authenticated;
select throws_ok($$ select public.mrq_submit((select v from t_ids where k = 'tomorrow')) $$, 'P0001', format('MRQ_CUTOFF: requests for tomorrow close at 00:00; the earliest date you can request is %s', pg_temp._today() + 2), 'MNC-7 the cut-off is refused before the earliest day');
reset role;
update material_request_settings set cutoff_time = null where org_id = '31640000-0000-0000-0000-00000000000a';
set local role authenticated;
select throws_ok($$ select public.mrq_submit((select v from t_ids where k = 'tomorrow')) $$, 'P0001', format('MRQ_NEEDED_BY: the earliest date you can request is %s', pg_temp._today() + 3), 'MNC-8 the earliest day is refused before the plan');
select throws_ok($$ select public.mrq_submit((select v from t_ids where k = 'no_plan')) $$, '23514', 'MRQ_NO_PLAN_REASON: line 1 has no plan yet and needs a reason (1 to 500 characters)', 'MNC-9 a line with no plan needs a reason');
select throws_ok($$ select public.mrq_submit((select v from t_ids where k = 'second_line')) $$, '23514', 'MRQ_OVER_PLAN_REASON: line 2 is over plan and needs a reason (1 to 500 characters)', 'MNC-10 a second line is checked after a first line that is over plan with a reason');
select throws_ok($$ select public.mrq_submit((select v from t_ids where k = 'section_second')) $$, '23514', 'MRQ_OVER_PLAN_REASON: line 2 is over its section''s plan and needs a reason (1 to 500 characters)', 'MNC-11 the section plan of a second line is checked too');
select lives_ok($$ select public.mrq_submit((select v from t_ids where k = 'within')) $$, 'MNC-12a a request at its plan stores its figures and skips the over-plan step: submitted');
select is((select string_agg(concat_ws('/', l.plan_qty::float8, l.plan_source, l.prior_qty::float8, coalesce(l.section_plan_qty::float8::text, '-'), coalesce(l.section_prior_qty::float8::text, '-')), ' ' order by l.line_no) from material_request_lines l where l.request_id = (select v from t_ids where k = 'within')),
  '20/allowance/0/5/0 20/allowance/0/-/-', 'MNC-12b the stored figures');
select is((select string_agg(s.label || ':' || s.status, ' ' order by s.position) from material_request_steps s where s.request_id = (select v from t_ids where k = 'within')),
  'Check:open', 'MNC-12c the approval steps');
select lives_ok($$ select public.mrq_submit((select v from t_ids where k = 'section_over')) $$, 'MNC-13a a request over its section plan only takes the over-plan step: submitted');
select is((select string_agg(concat_ws('/', l.plan_qty::float8, l.plan_source, l.prior_qty::float8, coalesce(l.section_plan_qty::float8::text, '-'), coalesce(l.section_prior_qty::float8::text, '-')), ' ' order by l.line_no) from material_request_lines l where l.request_id = (select v from t_ids where k = 'section_over')),
  '20/allowance/5/5/5 20/allowance/1/-/-', 'MNC-13b the stored figures');
select is((select string_agg(s.label || ':' || s.status, ' ' order by s.position) from material_request_steps s where s.request_id = (select v from t_ids where k = 'section_over')),
  'Check:open Over plan:waiting', 'MNC-13c the approval steps');
select lives_ok($$ select public.mrq_submit((select v from t_ids where k = 'plan_over')) $$, 'MNC-14a a request over the work order plan takes the over-plan step: submitted');
select is((select string_agg(concat_ws('/', l.plan_qty::float8, l.plan_source, l.prior_qty::float8, coalesce(l.section_plan_qty::float8::text, '-'), coalesce(l.section_prior_qty::float8::text, '-')), ' ' order by l.line_no) from material_request_lines l where l.request_id = (select v from t_ids where k = 'plan_over')),
  '20/allowance/2/-/-', 'MNC-14b the stored figures');
select is((select string_agg(s.label || ':' || s.status, ' ' order by s.position) from material_request_steps s where s.request_id = (select v from t_ids where k = 'plan_over')),
  'Check:open Over plan:waiting', 'MNC-14c the approval steps');
reset role;
select * from finish();
rollback;
