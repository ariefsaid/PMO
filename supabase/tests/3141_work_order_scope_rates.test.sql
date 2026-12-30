-- 3141_work_order_scope_rates.test.sql — a work order's scope lines show the rate that applies (#3191).
-- Migration under test: 3141_work_order_scope_rates.sql. The read returns the area rate and the contract rate of a work order's lines only to a person the price gate admits.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   remove the `actor_may_see_prices()` check (mut:wsr_price_gate) ......... 'AC-WSR-002 an Engineer ... reads no rate' red
--   drop `r.area_id = w.area_id` (mut:wsr_area_join) ........................ 'AC-WSR-003 a work order with no area' red
--   drop `b.catalogue_item_id is null` (mut:wsr_catalogue) .................. 'AC-WSR-013 a catalogue-priced line' red
--   drop `w.org_id = auth_org_id()` (mut:wsr_org) ............................ 'AC-WSR-004 another organisation' red
begin;
create extension if not exists pgtap;
select plan(11);
insert into organizations (id, name, default_currency, built_in_roles_enabled) values
 ('31410000-0000-0000-0000-0000000000a1', 'WSR org', 'USD', true),
 ('31410000-0000-0000-0000-0000000000a2', 'WSR other org', 'USD', true);
insert into auth.users (id, email) values
 ('31410000-0000-0000-0000-000000000071', 'wsr-lead@example.com'),
 ('31410000-0000-0000-0000-000000000072', 'wsr-engineer@example.com'),
 ('31410000-0000-0000-0000-000000000073', 'wsr-admin@example.com'),
 ('31410000-0000-0000-0000-000000000074', 'wsr-other-lead@example.com'),
 ('31410000-0000-0000-0000-000000000075', 'wsr-disabled@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
 ('31410000-0000-0000-0000-000000000071', '31410000-0000-0000-0000-0000000000a1', 'Lead', 'wsr-lead@example.com', 'Engineer', 'active', 'lead_engineer'),
 ('31410000-0000-0000-0000-000000000072', '31410000-0000-0000-0000-0000000000a1', 'Engineer', 'wsr-engineer@example.com', 'Engineer', 'active', 'engineer'),
 ('31410000-0000-0000-0000-000000000073', '31410000-0000-0000-0000-0000000000a1', 'Admin', 'wsr-admin@example.com', 'Admin', 'active', null),
 ('31410000-0000-0000-0000-000000000074', '31410000-0000-0000-0000-0000000000a2', 'Other lead', 'wsr-other-lead@example.com', 'Engineer', 'active', 'lead_engineer'),
 ('31410000-0000-0000-0000-000000000075', '31410000-0000-0000-0000-0000000000a1', 'Former lead', 'wsr-disabled@example.com', 'Engineer', 'disabled', 'lead_engineer');
insert into projects (id, org_id, name, status, currency) values ('31410000-0000-0000-0000-0000000000c1', '31410000-0000-0000-0000-0000000000a1', 'Site', 'Ongoing Project', 'USD');
insert into work_order_areas (id, org_id, code, name) values ('31410000-0000-0000-0000-000000000a01', '31410000-0000-0000-0000-0000000000a1', 'N', 'North');
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) values
 ('31410000-0000-0000-0000-0000000000f1', '31410000-0000-0000-0000-0000000000a1', '31410000-0000-0000-0000-0000000000c1', 'L1', 'Weld line', 'm', 100, 5);
insert into rate_catalogue_variants (id, org_id, project_id, name) values ('31410000-0000-0000-0000-0000000000d1', '31410000-0000-0000-0000-0000000000a1', '31410000-0000-0000-0000-0000000000c1', 'Onshore');
insert into rate_catalogue_items (id, org_id, project_id, item_code, description, unit) values ('31410000-0000-0000-0000-0000000000b1', '31410000-0000-0000-0000-0000000000a1', '31410000-0000-0000-0000-0000000000c1', 'CAT', 'Catalogue item', 'm');
-- A line priced from the catalogue that still holds an area rate from before.
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate, catalogue_item_id, catalogue_variant_id, catalogue_priced_as_of) values
 ('31410000-0000-0000-0000-0000000000f2', '31410000-0000-0000-0000-0000000000a1', '31410000-0000-0000-0000-0000000000c1', 'L2', 'Catalogue line', 'm', 10, 7, '31410000-0000-0000-0000-0000000000b1', '31410000-0000-0000-0000-0000000000d1', current_date);
insert into boq_item_area_rates (org_id, project_id, boq_item_id, area_id, rate, set_by) values
 ('31410000-0000-0000-0000-0000000000a1', '31410000-0000-0000-0000-0000000000c1', '31410000-0000-0000-0000-0000000000f1', '31410000-0000-0000-0000-000000000a01', 8.5, '31410000-0000-0000-0000-000000000073'),
 ('31410000-0000-0000-0000-0000000000a1', '31410000-0000-0000-0000-0000000000c1', '31410000-0000-0000-0000-0000000000f2', '31410000-0000-0000-0000-000000000a01', 9, '31410000-0000-0000-0000-000000000073');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount, area_id) values
 ('31410000-0000-0000-0000-0000000000e1', '31410000-0000-0000-0000-0000000000a1', '31410000-0000-0000-0000-0000000000c1', 'WO north', 'Issued', 1000, 'exclusive', 0, '31410000-0000-0000-0000-000000000a01'),
 ('31410000-0000-0000-0000-0000000000e2', '31410000-0000-0000-0000-0000000000a1', '31410000-0000-0000-0000-0000000000c1', 'WO no area', 'Issued', 1000, 'exclusive', 0, null);
insert into work_order_lines (id, org_id, work_order_id, boq_item_id, quantity) values
 ('31410000-0000-0000-0000-000000000011', '31410000-0000-0000-0000-0000000000a1', '31410000-0000-0000-0000-0000000000e1', '31410000-0000-0000-0000-0000000000f1', 100),
 ('31410000-0000-0000-0000-000000000012', '31410000-0000-0000-0000-0000000000a1', '31410000-0000-0000-0000-0000000000e2', '31410000-0000-0000-0000-0000000000f1', 100),
 ('31410000-0000-0000-0000-000000000013', '31410000-0000-0000-0000-0000000000a1', '31410000-0000-0000-0000-0000000000e1', '31410000-0000-0000-0000-0000000000f2', 10);

create function pg_temp.act(p text) returns void language sql as $$ select set_config('request.jwt.claims', json_build_object('sub', '31410000-0000-0000-0000-0000000000' || p, 'role', 'authenticated')::text, true) $$;
update organizations set hide_prices_from_requesters = true where id = '31410000-0000-0000-0000-0000000000a1';
set local role authenticated;

-- AC-WSR-001 a person who may see prices reads both rates of each line on the work order, as exact text
select pg_temp.act('71');
select is((select area_rate || '|' || contract_rate from work_order_scope_rates('31410000-0000-0000-0000-0000000000e1') where boq_item_id = '31410000-0000-0000-0000-0000000000f1'),
  '8.50000000|5.00', 'AC-WSR-001 a Lead Engineer reads the North rate and the contract rate of the line');
select pg_temp.act('73');
select is((select count(*)::int from work_order_scope_rates('31410000-0000-0000-0000-0000000000e1')), 2, 'AC-WSR-001 an Admin reads every line of the work order');

-- AC-WSR-013 the catalogue prices a catalogue line, so an old area rate on it does not apply
select is((select coalesce(area_rate, 'none') || '|' || contract_rate from work_order_scope_rates('31410000-0000-0000-0000-0000000000e1') where boq_item_id = '31410000-0000-0000-0000-0000000000f2'),
  'none|7.00', 'AC-WSR-013 a catalogue-priced line returns no area rate');

-- AC-WSR-002 hiding prices: a person without the price right reads none
select pg_temp.act('72');
select is((select count(*)::int from work_order_scope_rates('31410000-0000-0000-0000-0000000000e1')), 0, 'AC-WSR-002 an Engineer in an organisation that hides prices reads no rate');

-- AC-WSR-003 a work order with no area has the contract rate only
select pg_temp.act('71');
select is((select string_agg(coalesce(area_rate, 'none') || '|' || contract_rate, ',') from work_order_scope_rates('31410000-0000-0000-0000-0000000000e2')),
  'none|5.00', 'AC-WSR-003 a work order with no area reads the contract rate and no area rate');

-- AC-WSR-004 another organisation reads nothing (that organisation hides no prices, so only the organisation check stops it)
select pg_temp.act('74');
select is((select count(*)::int from work_order_scope_rates('31410000-0000-0000-0000-0000000000e1')), 0, 'AC-WSR-004 another organisation''s Lead Engineer reads none of these rates');

-- AC-WSR-005 anonymous callers have no access
reset role;
set local role anon;
select throws_ok($$select * from work_order_scope_rates('31410000-0000-0000-0000-0000000000e1')$$, '42501', null, 'AC-WSR-005 a signed-out caller cannot call the read');
reset role;
select ok(not has_function_privilege('anon', 'public.work_order_scope_rates(uuid)', 'execute'), 'AC-WSR-005 anon holds no execute grant');

-- AC-WSR-006 hide-prices off: everyone sees prices, so the Engineer reads the rates
update organizations set hide_prices_from_requesters = false where id = '31410000-0000-0000-0000-0000000000a1';
set local role authenticated;
select pg_temp.act('72');
select is((select count(*)::int from work_order_scope_rates('31410000-0000-0000-0000-0000000000e1')), 2, 'AC-WSR-006 with hide-prices off the Engineer reads the rates');

-- AC-WSR-007 a work order that does not exist
select is((select count(*)::int from work_order_scope_rates('31410000-0000-0000-0000-0000000000ee')), 0, 'AC-WSR-007 an unknown work order reads nothing');

-- AC-WSR-014 a disabled member, while the setting hides nothing
select pg_temp.act('75');
select is((select count(*)::int from work_order_scope_rates('31410000-0000-0000-0000-0000000000e1')), 0, 'AC-WSR-014 a disabled member reads no rate');
select * from finish();
rollback;
