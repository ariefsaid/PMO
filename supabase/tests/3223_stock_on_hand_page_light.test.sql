-- 3223_stock_on_hand_page_light.test.sql — a field account on the stock on-hand page read (#3223). Function under test:
-- get_stock_on_hand_page (2879, restated by 3017). A Foreman and a Field user are refused; an Admin and an Engineer read the same balance,
-- so the refusal cannot pass on empty data.
-- Mutation check: remove `perform public.assert_not_light();` from get_stock_on_hand_page: every 'is refused' case goes red.
begin;
create extension if not exists pgtap;
select plan(8);

insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values ('32230000-0000-0000-0000-00000000000a', 'SPL Org', 'IDR', 'UTC', true);
insert into auth.users (id, email) values ('32230000-0000-0000-0000-0000000000a1', 'spl-admin@example.com'), ('32230000-0000-0000-0000-0000000000a2', 'spl-engineer@example.com'),
  ('32230000-0000-0000-0000-0000000000a3', 'spl-foreman@example.com'), ('32230000-0000-0000-0000-0000000000a4', 'spl-field@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('32230000-0000-0000-0000-0000000000a1', '32230000-0000-0000-0000-00000000000a', 'SPL Admin', 'spl-admin@example.com', 'Admin', 'active', null),
  ('32230000-0000-0000-0000-0000000000a2', '32230000-0000-0000-0000-00000000000a', 'SPL Engineer', 'spl-engineer@example.com', 'Engineer', 'active', null),
  ('32230000-0000-0000-0000-0000000000a3', '32230000-0000-0000-0000-00000000000a', 'SPL Foreman', 'spl-foreman@example.com', 'Engineer', 'active', 'foreman'),
  ('32230000-0000-0000-0000-0000000000a4', '32230000-0000-0000-0000-00000000000a', 'SPL Field user', 'spl-field@example.com', 'Engineer', 'active', 'field_user');
insert into stock_units (id, org_id, code, name, whole_only) values ('32230000-0000-0000-0000-0000000000d1', '32230000-0000-0000-0000-00000000000a', 'pc', 'Piece', false);
insert into stock_items (id, org_id, code, name, unit_id) values ('32230000-0000-0000-0000-0000000000e1', '32230000-0000-0000-0000-00000000000a', 'PIPE', 'Pipe', '32230000-0000-0000-0000-0000000000d1');
insert into stock_warehouses (id, org_id, code, name, kind) values ('32230000-0000-0000-0000-0000000000f1', '32230000-0000-0000-0000-00000000000a', 'CEN', 'Central', 'central');

create function pg_temp.as_user(p_user text) returns void language plpgsql as $$
begin
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', '{"sub":"32230000-0000-0000-0000-0000000000' || p_user || '","role":"authenticated"}', true);
end $$;

-- The controls: the balance is there, and an office account reads it.
select pg_temp.as_user('a1');
select create_stock_document(jsonb_build_object('kind','receive','warehouse_id','32230000-0000-0000-0000-0000000000f1'), jsonb_build_array(
  jsonb_build_object('item_id','32230000-0000-0000-0000-0000000000e1','quantity',10,'unit_cost',5)), true);
select is(get_stock_on_hand_page()->>'total', '1', 'the Admin reads the one balance');
select pg_temp.as_user('a2');
select is(get_stock_on_hand_page()->>'total', '1', 'an Engineer with an office account reads it too');

select pg_temp.as_user('a3');
select is(actor_is_light(), true, 'a Foreman is a field account');
select throws_ok($$ select get_stock_on_hand_page() $$, '42501', 'LIGHT_ACCOUNT: this account has one phone home screen and cannot read this', 'a Foreman is refused the stock page');
select throws_ok($$ select get_stock_on_hand_page('32230000-0000-0000-0000-0000000000f1', true, 'pipe', null, 1, 25) $$, '42501', 'LIGHT_ACCOUNT: this account has one phone home screen and cannot read this', 'a Foreman is refused it for one location and a search');
select pg_temp.as_user('a4');
select is(actor_is_light(), true, 'a Field user is a field account');
select throws_ok($$ select get_stock_on_hand_page() $$, '42501', 'LIGHT_ACCOUNT: this account has one phone home screen and cannot read this', 'a Field user is refused the stock page');
select throws_ok($$ select get_stock_on_hand_page('32230000-0000-0000-0000-0000000000f1', true, 'pipe', null, 1, 25) $$, '42501', 'LIGHT_ACCOUNT: this account has one phone home screen and cannot read this', 'a Field user is refused it for one location and a search');
select * from finish();
rollback;
