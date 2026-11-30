-- 2906_engineer_usage_standards.test.sql — the Engineer job role writes consumable usage standards (migration 2877). Ids 28770000-… (synthetic).
-- MUTATION: delete the `actor_holds_job_role('engineer')` admission from the insert policy (mut:rr_engineer_standards) and 'engineer adds' goes red;
-- make it `true` and 'no-key engineer refused' goes red.
begin;
create extension if not exists pgtap;
select plan(10);
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  ('28770000-0000-0000-0000-0000000000a1', 'US Org A', 'IDR', 'UTC', true), ('28770000-0000-0000-0000-0000000000a2', 'US Org B', 'IDR', 'UTC', true);
insert into auth.users (id, email, banned_until) values
  ('28770000-0000-0000-0000-0000000000b1', 'us-eng@example.com', null), ('28770000-0000-0000-0000-0000000000b2', 'us-lead@example.com', null),
  ('28770000-0000-0000-0000-0000000000b3', 'us-nokey@example.com', null), ('28770000-0000-0000-0000-0000000000b4', 'us-foreign@example.com', null),
  ('28770000-0000-0000-0000-0000000000b5', 'us-banned@example.com', now() + interval '1 day'), ('28770000-0000-0000-0000-0000000000b6', 'us-planner@example.com', null);
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('28770000-0000-0000-0000-0000000000b1', '28770000-0000-0000-0000-0000000000a1', 'US Engineer', 'us-eng@example.com', 'Engineer', 'active', 'engineer'),
  ('28770000-0000-0000-0000-0000000000b2', '28770000-0000-0000-0000-0000000000a1', 'US Lead', 'us-lead@example.com', 'Engineer', 'active', 'lead_engineer'),
  ('28770000-0000-0000-0000-0000000000b3', '28770000-0000-0000-0000-0000000000a1', 'US No key', 'us-nokey@example.com', 'Engineer', 'active', null),
  ('28770000-0000-0000-0000-0000000000b4', '28770000-0000-0000-0000-0000000000a2', 'US Foreign engineer', 'us-foreign@example.com', 'Engineer', 'active', 'engineer'),
  ('28770000-0000-0000-0000-0000000000b5', '28770000-0000-0000-0000-0000000000a1', 'US Banned engineer', 'us-banned@example.com', 'Engineer', 'active', 'engineer'),
  ('28770000-0000-0000-0000-0000000000b6', '28770000-0000-0000-0000-0000000000a1', 'US Planner', 'us-planner@example.com', 'Engineer', 'active', 'planner');
insert into stock_units (id, org_id, code, name) values ('28770000-0000-0000-0000-000000000071', '28770000-0000-0000-0000-0000000000a1', 'KG', 'Kilogram');
insert into stock_items (id, org_id, code, name, unit_id) values
  ('28770000-0000-0000-0000-000000000072', '28770000-0000-0000-0000-0000000000a1', 'ROD', 'Welding rod', '28770000-0000-0000-0000-000000000071');
create function pg_temp.err(p_user text, p_sql text) returns text language plpgsql as $$
declare m text;
begin
  perform set_config('request.jwt.claims', '{"sub":"28770000-0000-0000-0000-0000000000' || p_user || '","role":"authenticated"}', true);
  execute 'set local role authenticated'; execute p_sql; execute 'reset role'; return 'ok';
exception when others then get stacked diagnostics m = message_text; execute 'reset role'; return sqlstate || ' ' || split_part(m, ':', 1); end $$;

select is(pg_temp.err('b1', $$insert into consumable_usage_standards (item_id, work_unit, qty_per_unit, margin_pct) values ('28770000-0000-0000-0000-000000000072', 'm', 0.5, 10)$$), 'ok', 'engineer adds a usage standard');
select is((select count(*)::int from consumable_usage_standards where org_id = '28770000-0000-0000-0000-0000000000a1'), 1, 'the standard is stored in the engineer''s organisation');
select is(pg_temp.err('b1', $$update consumable_usage_standards set qty_per_unit = 0.6 where work_unit = 'm'$$), 'ok', 'engineer edits it');
select is((select qty_per_unit from consumable_usage_standards), 0.6::numeric, 'the edit persisted');
select is(pg_temp.err('b2', $$insert into consumable_usage_standards (item_id, work_unit, qty_per_unit, margin_pct) values ('28770000-0000-0000-0000-000000000072', 'kg', 2, 0)$$), 'ok', 'lead engineer (holds the engineer key) adds one too');
select is(left(pg_temp.err('b3', $$insert into consumable_usage_standards (item_id, work_unit, qty_per_unit, margin_pct) values ('28770000-0000-0000-0000-000000000072', 'x', 1, 0)$$), 5), '42501', 'a person with no job role is refused');
select is(left(pg_temp.err('b6', $$insert into consumable_usage_standards (item_id, work_unit, qty_per_unit, margin_pct) values ('28770000-0000-0000-0000-000000000072', 'y', 1, 0)$$), 5), '42501', 'a different job role (planner) is refused');
select is(left(pg_temp.err('b4', $$insert into consumable_usage_standards (item_id, work_unit, qty_per_unit, margin_pct) values ('28770000-0000-0000-0000-000000000072', 'z', 1, 0)$$), 5), '42501', 'another organisation''s engineer cannot use this organisation''s item');
select is((select count(*)::int from consumable_usage_standards where org_id = '28770000-0000-0000-0000-0000000000a1'), 2, 'the refused and cross-organisation attempts stored nothing');
select is(left(pg_temp.err('b5', $$insert into consumable_usage_standards (item_id, work_unit, qty_per_unit, margin_pct) values ('28770000-0000-0000-0000-000000000072', 'w', 1, 0)$$), 5), '42501', 'an engineer whose login is blocked is refused');
select * from finish();
rollback;
