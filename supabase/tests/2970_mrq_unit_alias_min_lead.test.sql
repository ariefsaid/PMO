-- 2970_mrq_unit_alias_min_lead.test.sql — #3098: units match case- and alias-insensitively; the earliest request day is a setting.
-- mut:min_lead — remove the min_lead_days check in mrq_submit and MUL-4 must fail.
begin;
create extension if not exists pgtap;
select plan(8);

insert into organizations (id, name, default_currency, default_timezone) values
  ('29700000-0000-0000-0000-00000000030a', 'MUL Org', 'IDR', 'Asia/Jakarta');
insert into auth.users (id, email) values
  ('29700000-0000-0000-0000-0000000003a1', 'mul-admin@example.com'),
  ('29700000-0000-0000-0000-0000000003a2', 'mul-eng@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('29700000-0000-0000-0000-0000000003a1', '29700000-0000-0000-0000-00000000030a', 'MUL Admin', 'mul-admin@example.com', 'Admin', 'active', null),
  ('29700000-0000-0000-0000-0000000003a2', '29700000-0000-0000-0000-00000000030a', 'MUL Eng',   'mul-eng@example.com',   'Engineer', 'active', null);
insert into projects (id, org_id, name, status) values
  ('29700000-0000-0000-0000-0000000003d1', '29700000-0000-0000-0000-00000000030a', 'MUL Site', 'Ongoing Project');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('29700000-0000-0000-0000-000000003401', '29700000-0000-0000-0000-00000000030a', '29700000-0000-0000-0000-0000000003d1', 'MUL WO', 'Issued', 10000, 'exclusive', 0);
insert into stock_units (id, org_id, code, name) values ('29700000-0000-0000-0000-000000003301', '29700000-0000-0000-0000-00000000030a', 'KG', 'Kilogram');
insert into stock_items (id, org_id, code, name, unit_id) values
  ('29700000-0000-0000-0000-000000003311', '29700000-0000-0000-0000-00000000030a', 'ROD', 'Rod', '29700000-0000-0000-0000-000000003301');
-- the contract line is in "Meter"; the standard was loaded in "m"
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) values
  ('29700000-0000-0000-0000-000000003201', '29700000-0000-0000-0000-00000000030a', '29700000-0000-0000-0000-0000000003d1', 'PIP-01', 'Pipe', 'Meter', 10, 10);
insert into work_order_lines (org_id, work_order_id, boq_item_id, quantity) values
  ('29700000-0000-0000-0000-00000000030a', '29700000-0000-0000-0000-000000003401', '29700000-0000-0000-0000-000000003201', 10);
create or replace function pg_temp._as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp._as(uuid) to authenticated;
create or replace function pg_temp._draft(p_needed date) returns uuid language sql as $$
  select public.mrq_save_draft(null, jsonb_build_object('work_order_id', '29700000-0000-0000-0000-000000003401', 'needed_by', p_needed),
    jsonb_build_array(jsonb_build_object('item_id', '29700000-0000-0000-0000-000000003311', 'quantity', 1, 'over_plan_reason', 'x'))) $$;
grant execute on function pg_temp._draft(date) to authenticated;
create temp table t_ids (k text primary key, v uuid);
grant all on t_ids to authenticated;

select is(public.norm_unit(' M. '), 'm', 'MUL-1 case, spaces and a final dot fold away');
select is(public.norm_unit('Meter'), public.norm_unit('m'), 'MUL-2 "Meter" is "m"');
select isnt(public.norm_unit('m2'), public.norm_unit('m'), 'MUL-2b square metres are not metres');

insert into consumable_usage_standards (org_id, item_id, work_unit, qty_per_unit, margin_pct)
  values ('29700000-0000-0000-0000-00000000030a', '29700000-0000-0000-0000-000000003311', 'm', 2, 0);
select is((select count(*)::int from public.cus_plan_matches('29700000-0000-0000-0000-000000003401')), 1,
  'MUL-3 a standard in "m" matches a contract line in "Meter"');
select is((select match_lines from public.cus_standard_match_counts() limit 1), 1, 'MUL-3b the settings screen counts the match too');

set local role authenticated;
select pg_temp._as('29700000-0000-0000-0000-0000000003a1');
select lives_ok($$ select public.mrq_set_chain('[{"role":"Admin","label":"Check"}]'::jsonb) $$, 'an approval chain exists');
select public.mrq_set_min_lead(1);
select pg_temp._as('29700000-0000-0000-0000-0000000003a2');
insert into t_ids values ('today', pg_temp._draft((now() at time zone 'Asia/Jakarta')::date));
select throws_ok($$ select public.mrq_submit((select v from t_ids where k = 'today')) $$, 'P0001', null,
  'MUL-4 with the earliest day at 1, a request for today is refused');
select pg_temp._as('29700000-0000-0000-0000-0000000003a1');
select public.mrq_set_min_lead(0);
select pg_temp._as('29700000-0000-0000-0000-0000000003a2');
select lives_ok($$ select public.mrq_submit((select v from t_ids where k = 'today')) $$, 'MUL-5 with the earliest day at 0, a request for today is accepted');
select * from finish();
rollback;
