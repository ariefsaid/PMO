-- 2918_stock_item_needs_heat_number.test.sql — who may set stock_items.needs_heat_number (migration 2918, #3292).
-- AC-3292: the flag follows the existing material write rights (0412 + 1305 + 1590): authenticated may insert and
-- update that one column, row security still decides who may write an item row, and anon writes nothing.
-- Mutation check: drop either grant in 2918 (insert or update) and the matching "may set" case goes red;
-- loosen the item row policy and the Engineer cases go red.
begin;
create extension if not exists pgtap;
select * from no_plan();

insert into organizations (id, name, default_currency, default_timezone) values ('29180000-0000-0000-0000-00000000000a', 'HEAT Org', 'IDR', 'UTC');
insert into auth.users (id, email) values
  ('29180000-0000-0000-0000-0000000000a1', 'heat-pm@example.com'),
  ('29180000-0000-0000-0000-0000000000a2', 'heat-eng@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('29180000-0000-0000-0000-0000000000a1', '29180000-0000-0000-0000-00000000000a', 'HEAT PM', 'heat-pm@example.com', 'Project Manager', 'active'),
  ('29180000-0000-0000-0000-0000000000a2', '29180000-0000-0000-0000-00000000000a', 'HEAT Engineer', 'heat-eng@example.com', 'Engineer', 'active');
insert into stock_units (id, org_id, code, name, whole_only) values ('29180000-0000-0000-0000-0000000000d1', '29180000-0000-0000-0000-00000000000a', 'pc', 'Piece', false);
insert into stock_items (id, org_id, code, name, unit_id) values ('29180000-0000-0000-0000-000000001001', '29180000-0000-0000-0000-00000000000a', 'PIPE-6', 'Pipe 6 inch', '29180000-0000-0000-0000-0000000000d1');

select ok(has_column_privilege('authenticated', 'public.stock_items', 'needs_heat_number', 'INSERT'), 'AC-3292 the signed-in role may insert the needs-heat-number column');
select ok(has_column_privilege('authenticated', 'public.stock_items', 'needs_heat_number', 'UPDATE'), 'AC-3292 the signed-in role may update the needs-heat-number column');
select ok(not has_column_privilege('anon', 'public.stock_items', 'needs_heat_number', 'INSERT') and not has_column_privilege('anon', 'public.stock_items', 'needs_heat_number', 'UPDATE'), 'AC-3292 an anonymous caller may not write it');
select is((select needs_heat_number from stock_items where id = '29180000-0000-0000-0000-000000001001'), false, 'AC-3292 an item carries the flag as "no" until it is set');

create function public.heat_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

select heat_as('29180000-0000-0000-0000-0000000000a1');
select lives_ok($$ insert into stock_items (id, code, name, unit_id, needs_heat_number) values ('29180000-0000-0000-0000-000000001002', 'PIPE-8', 'Pipe 8 inch', '29180000-0000-0000-0000-0000000000d1', true) $$, 'AC-3292 a Project Manager creates an item that needs a heat number');
select lives_ok($$ update stock_items set needs_heat_number = true where id = '29180000-0000-0000-0000-000000001001' $$, 'AC-3292 a Project Manager marks an existing item as needing a heat number');
select lives_ok($$ update stock_items set name = 'Pipe 6 inch sch 40' where id = '29180000-0000-0000-0000-000000001001' $$, 'AC-3292 an ordinary item edit still saves');
reset role;
select is((select needs_heat_number from stock_items where id = '29180000-0000-0000-0000-000000001001'), true, 'AC-3292 the flag is stored');
select is((select needs_heat_number from stock_items where id = '29180000-0000-0000-0000-000000001002'), true, 'AC-3292 the flag set at creation is stored');

select heat_as('29180000-0000-0000-0000-0000000000a2');
select throws_ok($$ insert into stock_items (id, code, name, unit_id, needs_heat_number) values ('29180000-0000-0000-0000-000000001003', 'PIPE-10', 'Pipe 10 inch', '29180000-0000-0000-0000-0000000000d1', true) $$, '42501', null, 'AC-3292 an Engineer cannot create an item');
do $$ declare n int; begin
  with u as (update stock_items set needs_heat_number = false where id = '29180000-0000-0000-0000-000000001001' returning id) select count(*) into n from u;
  perform set_config('heat.rows_changed', n::text, true);
end $$;
select is(current_setting('heat.rows_changed')::int, 0, 'AC-3292 an Engineer cannot change the flag');
reset role;
select is((select needs_heat_number from stock_items where id = '29180000-0000-0000-0000-000000001001'), true, 'AC-3292 the flag is unchanged after the refused edit');

select * from finish();
rollback;
