-- 2830_mrq_no_plan_reason.test.sql — #3098: a work order with no consumable plan is "no plan yet", never "over plan".
-- The job role is the Engineer who raises the request. The reason is still asked (nothing vouches for the quantity);
-- only the words change, and a real plan still says "over plan".
begin;
create extension if not exists pgtap;
select plan(8);
-- #2745: the figures of a refusal travel in its DETAIL, so the app never reads them out of the sentence.
create or replace function pg_temp.refusal_figures(p_sql text) returns jsonb language plpgsql as $f$
declare d text;
begin
  execute p_sql; return '"not refused"';
exception when others then get stacked diagnostics d = pg_exception_detail; return nullif(d, '')::jsonb;
end $f$;
grant execute on function pg_temp.refusal_figures(text) to authenticated;

insert into organizations (id, name, default_currency, default_timezone) values
  ('28210000-0000-0000-0000-00000000030a', 'NPL Org', 'IDR', 'Asia/Jakarta');
insert into auth.users (id, email) values
  ('28210000-0000-0000-0000-0000000003a1', 'npl-admin@example.com'),
  ('28210000-0000-0000-0000-0000000003a2', 'npl-eng@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('28210000-0000-0000-0000-0000000003a1', '28210000-0000-0000-0000-00000000030a', 'NPL Admin', 'npl-admin@example.com', 'Admin', 'active', null),
  ('28210000-0000-0000-0000-0000000003a2', '28210000-0000-0000-0000-00000000030a', 'NPL Eng',   'npl-eng@example.com',   'Engineer', 'active', null);
insert into projects (id, org_id, name, status) values
  ('28210000-0000-0000-0000-0000000003d1', '28210000-0000-0000-0000-00000000030a', 'NPL Site', 'Ongoing Project');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('28210000-0000-0000-0000-000000003401', '28210000-0000-0000-0000-00000000030a', '28210000-0000-0000-0000-0000000003d1', 'NPL no plan', 'Issued', 10000, 'exclusive', 0),
  ('28210000-0000-0000-0000-000000003402', '28210000-0000-0000-0000-00000000030a', '28210000-0000-0000-0000-0000000003d1', 'NPL planned',  'Issued', 10000, 'exclusive', 0);
insert into stock_units (id, org_id, code, name) values ('28210000-0000-0000-0000-000000003301', '28210000-0000-0000-0000-00000000030a', 'KG', 'Kilogram');
insert into stock_items (id, org_id, code, name, unit_id) values
  ('28210000-0000-0000-0000-000000003311', '28210000-0000-0000-0000-00000000030a', 'ROD', 'Rod', '28210000-0000-0000-0000-000000003301');
-- WO2 has a real plan figure of 5 rod (a material allowance on its BoQ line); WO1 has nothing.
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) values
  ('28210000-0000-0000-0000-000000003201', '28210000-0000-0000-0000-00000000030a', '28210000-0000-0000-0000-0000000003d1', 'ALW-01', 'Allowance', 'm3', 10, 10);
insert into work_order_lines (org_id, work_order_id, boq_item_id, quantity) values
  ('28210000-0000-0000-0000-00000000030a', '28210000-0000-0000-0000-000000003402', '28210000-0000-0000-0000-000000003201', 10);
insert into boq_material_allowances (org_id, boq_item_id, item_id, planned_quantity) values
  ('28210000-0000-0000-0000-00000000030a', '28210000-0000-0000-0000-000000003201', '28210000-0000-0000-0000-000000003311', 5);
create or replace function pg_temp._as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp._as(uuid) to authenticated;
create or replace function pg_temp._draft(p_wo uuid, p_qty numeric, p_reason text) returns uuid language sql as $$
  select public.mrq_save_draft(null, jsonb_build_object('work_order_id', p_wo, 'needed_by', current_date + 5),
    jsonb_build_array(jsonb_build_object('item_id', '28210000-0000-0000-0000-000000003311', 'quantity', p_qty, 'over_plan_reason', p_reason))) $$;
grant execute on function pg_temp._draft(uuid, numeric, text) to authenticated;
create temp table t_ids (k text primary key, v uuid);
grant all on t_ids to authenticated;

set local role authenticated;
select pg_temp._as('28210000-0000-0000-0000-0000000003a1');
select lives_ok($$ select public.mrq_set_chain('[{"role":"Admin","label":"Check"}]'::jsonb) $$, 'an approval chain exists');
select is((select plan_qty::text || '/' || plan_source from public.mrq_plan_for('28210000-0000-0000-0000-000000003402', array['28210000-0000-0000-0000-000000003311']::uuid[])),
  '5.000/allowance', 'WO2 has a plan figure of 5');

select pg_temp._as('28210000-0000-0000-0000-0000000003a2');
-- the form's view
select is((select plan_source from public.mrq_plan_for('28210000-0000-0000-0000-000000003401', array['28210000-0000-0000-0000-000000003311']::uuid[])),
  'none', 'NPL-1 a work order with no plan reports the source none (the form says no plan yet)');
insert into t_ids values ('np', pg_temp._draft('28210000-0000-0000-0000-000000003401', 3, null));
select throws_ok($$ select public.mrq_submit((select v from t_ids where k = 'np')) $$, '23514',
  'MRQ_NO_PLAN_REASON: line 1 has no plan yet and needs a reason (1 to 500 characters)',
  'NPL-2 a request on a work order with no plan is asked for a reason in the words "no plan yet", not "over plan"');
select is(pg_temp.refusal_figures($$ select public.mrq_submit((select v from t_ids where k = 'np')) $$), '{"line": "1"}'::jsonb, '#2745 the figures of this refusal are in its details');
insert into t_ids values ('np2', pg_temp._draft('28210000-0000-0000-0000-000000003401', 3, 'urgent repair'));
select lives_ok($$ select public.mrq_submit((select v from t_ids where k = 'np2')) $$, 'NPL-3 with a reason the request is submitted (the rule is unchanged)');
-- a real plan still says over plan
insert into t_ids values ('op', pg_temp._draft('28210000-0000-0000-0000-000000003402', 9, null));
select throws_ok($$ select public.mrq_submit((select v from t_ids where k = 'op')) $$, '23514',
  'MRQ_OVER_PLAN_REASON: line 1 is over plan and needs a reason (1 to 500 characters)',
  'NPL-4 a work order with a plan still says over plan when the request goes past it');
select is((select plan_source from public.material_request_lines where request_id = (select v from t_ids where k = 'np2')), 'none',
  'NPL-5 the submitted line snapshots the source none');
select * from finish();
rollback;
