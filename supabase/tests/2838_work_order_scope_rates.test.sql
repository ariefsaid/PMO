-- 2838_work_order_scope_rates.test.sql — a work order's scope lines show the area rate that applies (#3191).
-- Migration under test: 2838_work_order_scope_rates.sql. The read returns a work order's area rates only to a person the price gate admits.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   remove the `actor_may_see_prices()` check (mut:wsr_price_gate) ......... 'AC-WSR-002 an Engineer ... reads no area rate' red
--   drop `r.area_id = w.area_id` (mut:wsr_area_join) ........................ 'AC-WSR-003 a work order with no area' red
--   drop `w.org_id = auth_org_id()` (mut:wsr_org) ............................ 'AC-WSR-004 another organisation' red
begin;
create extension if not exists pgtap;
select plan(9);
insert into organizations (id, name, default_currency, built_in_roles_enabled) values
 ('28380000-0000-0000-0000-0000000000a1', 'WSR org', 'USD', true),
 ('28380000-0000-0000-0000-0000000000a2', 'WSR other org', 'USD', true);
insert into auth.users (id, email) values
 ('28380000-0000-0000-0000-000000000071', 'wsr-lead@example.com'),
 ('28380000-0000-0000-0000-000000000072', 'wsr-engineer@example.com'),
 ('28380000-0000-0000-0000-000000000073', 'wsr-admin@example.com'),
 ('28380000-0000-0000-0000-000000000074', 'wsr-other-lead@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
 ('28380000-0000-0000-0000-000000000071', '28380000-0000-0000-0000-0000000000a1', 'Lead', 'wsr-lead@example.com', 'Engineer', 'active', 'lead_engineer'),
 ('28380000-0000-0000-0000-000000000072', '28380000-0000-0000-0000-0000000000a1', 'Engineer', 'wsr-engineer@example.com', 'Engineer', 'active', 'engineer'),
 ('28380000-0000-0000-0000-000000000073', '28380000-0000-0000-0000-0000000000a1', 'Admin', 'wsr-admin@example.com', 'Admin', 'active', null),
 ('28380000-0000-0000-0000-000000000074', '28380000-0000-0000-0000-0000000000a2', 'Other lead', 'wsr-other-lead@example.com', 'Engineer', 'active', 'lead_engineer');
insert into projects (id, org_id, name, status, currency) values ('28380000-0000-0000-0000-0000000000c1', '28380000-0000-0000-0000-0000000000a1', 'Site', 'Ongoing Project', 'USD');
insert into work_order_areas (id, org_id, code, name) values ('28380000-0000-0000-0000-000000000a01', '28380000-0000-0000-0000-0000000000a1', 'N', 'North');
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) values
 ('28380000-0000-0000-0000-0000000000f1', '28380000-0000-0000-0000-0000000000a1', '28380000-0000-0000-0000-0000000000c1', 'L1', 'Weld line', 'm', 100, 5);
insert into boq_item_area_rates (org_id, project_id, boq_item_id, area_id, rate, set_by) values
 ('28380000-0000-0000-0000-0000000000a1', '28380000-0000-0000-0000-0000000000c1', '28380000-0000-0000-0000-0000000000f1', '28380000-0000-0000-0000-000000000a01', 8.5, '28380000-0000-0000-0000-000000000073');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount, area_id) values
 ('28380000-0000-0000-0000-0000000000e1', '28380000-0000-0000-0000-0000000000a1', '28380000-0000-0000-0000-0000000000c1', 'WO north', 'Issued', 1000, 'exclusive', 0, '28380000-0000-0000-0000-000000000a01'),
 ('28380000-0000-0000-0000-0000000000e2', '28380000-0000-0000-0000-0000000000a1', '28380000-0000-0000-0000-0000000000c1', 'WO no area', 'Issued', 1000, 'exclusive', 0, null);
insert into work_order_lines (id, org_id, work_order_id, boq_item_id, quantity) values
 ('28380000-0000-0000-0000-000000000011', '28380000-0000-0000-0000-0000000000a1', '28380000-0000-0000-0000-0000000000e1', '28380000-0000-0000-0000-0000000000f1', 100),
 ('28380000-0000-0000-0000-000000000012', '28380000-0000-0000-0000-0000000000a1', '28380000-0000-0000-0000-0000000000e2', '28380000-0000-0000-0000-0000000000f1', 100);

create function pg_temp.act(p text) returns void language sql as $$ select set_config('request.jwt.claims', json_build_object('sub', '28380000-0000-0000-0000-0000000000' || p, 'role', 'authenticated')::text, true) $$;
update organizations set hide_prices_from_requesters = true where id = '28380000-0000-0000-0000-0000000000a1';
set local role authenticated;

-- AC-WSR-001 a person who may see prices reads the area rate of the lines on the work order, as exact text
select pg_temp.act('71');
select is((select string_agg(boq_item_id::text || '=' || rate, ',') from work_order_scope_area_rates('28380000-0000-0000-0000-0000000000e1')),
  '28380000-0000-0000-0000-0000000000f1=8.50000000', 'AC-WSR-001 a Lead Engineer reads the North rate of the line');
select pg_temp.act('73');
select is((select count(*)::int from work_order_scope_area_rates('28380000-0000-0000-0000-0000000000e1')), 1, 'AC-WSR-001 an Admin reads it too');

-- AC-WSR-002 hiding prices: a person without the price right reads none
select pg_temp.act('72');
select is((select count(*)::int from work_order_scope_area_rates('28380000-0000-0000-0000-0000000000e1')), 0, 'AC-WSR-002 an Engineer in an organisation that hides prices reads no area rate');

-- AC-WSR-003 a work order with no area has no area rate
select pg_temp.act('71');
select is((select count(*)::int from work_order_scope_area_rates('28380000-0000-0000-0000-0000000000e2')), 0, 'AC-WSR-003 a work order with no area reads no area rate');

-- AC-WSR-004 another organisation reads nothing
select pg_temp.act('74');
select is((select count(*)::int from work_order_scope_area_rates('28380000-0000-0000-0000-0000000000e1')), 0, 'AC-WSR-004 another organisation''s Lead Engineer reads none of these rates');

-- AC-WSR-005 anonymous callers have no access
reset role;
set local role anon;
select throws_ok($$select * from work_order_scope_area_rates('28380000-0000-0000-0000-0000000000e1')$$, '42501', null, 'AC-WSR-005 a signed-out caller cannot call the read');
reset role;

-- AC-WSR-006 hide-prices off: everyone sees prices, so the Engineer reads the rate as the setting names it
update organizations set hide_prices_from_requesters = false where id = '28380000-0000-0000-0000-0000000000a1';
set local role authenticated;
select pg_temp.act('72');
select is((select count(*)::int from work_order_scope_area_rates('28380000-0000-0000-0000-0000000000e1')), 1, 'AC-WSR-006 with hide-prices off the Engineer reads the area rate');

-- AC-WSR-007 the read returns no row for a work order that does not exist
select is((select count(*)::int from work_order_scope_area_rates('28380000-0000-0000-0000-0000000000ee')), 0, 'AC-WSR-007 an unknown work order reads nothing');
select is((select count(*)::int from information_schema.routine_privileges where routine_name = 'work_order_scope_area_rates' and grantee = 'anon'), 0, 'AC-WSR-005 anon holds no execute grant');
select * from finish();
rollback;
