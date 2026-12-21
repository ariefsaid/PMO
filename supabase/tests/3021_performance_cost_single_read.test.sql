-- 3021_performance_cost_single_read.test.sql — migration 3021.
-- AC-LA-014: the client-callable cost bundle refuses a field account by body before any section exception handling.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   remove `perform public.assert_not_light();` from work_order_cost_tab_bundle
--     -> 'AC-LA-014 the bundle refuses a field account before section result handling' goes red
--        (the section error is caught and returned as JSON instead of raising the field-account refusal).
begin;
create extension if not exists pgtap;
select plan(3);

insert into organizations (id, name, default_currency, built_in_roles_enabled) values
  ('30210000-0000-0000-0000-00000000000a', 'PCSR Org', 'IDR', true);
insert into auth.users (id, email) values
  ('30210000-0000-0000-0000-0000000000a1', 'pcsr-admin@example.com'),
  ('30210000-0000-0000-0000-0000000000a2', 'pcsr-field@example.com'),
  ('30210000-0000-0000-0000-0000000000a3', 'pcsr-full@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('30210000-0000-0000-0000-0000000000a1', '30210000-0000-0000-0000-00000000000a', 'PCSR Admin', 'pcsr-admin@example.com', 'Admin', 'active', null),
  ('30210000-0000-0000-0000-0000000000a2', '30210000-0000-0000-0000-00000000000a', 'PCSR Field', 'pcsr-field@example.com', 'Engineer', 'active', 'field_user'),
  ('30210000-0000-0000-0000-0000000000a3', '30210000-0000-0000-0000-00000000000a', 'PCSR Full', 'pcsr-full@example.com', 'Admin', 'active', null);

create or replace function pg_temp.act_as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp.act_as(uuid) to authenticated;
set local role authenticated;

select pg_temp.act_as('30210000-0000-0000-0000-0000000000a2');
select throws_ok(
  $$select public.work_order_cost_tab_bundle('30210000-0000-0000-0000-0000000000d1', true, true)$$,
  '42501',
  'LIGHT_ACCOUNT: this account has one phone home screen and cannot read this',
  'AC-LA-014 the bundle refuses a field account before section result handling');
select throws_ok(
  $$select public.work_order_cost_tab_bundle('30210000-0000-0000-0000-0000000000d1', false, false)$$,
  '42501',
  'LIGHT_ACCOUNT: this account has one phone home screen and cannot read this',
  'AC-LA-014 the bundle guard also applies when both optional sections are skipped');

select pg_temp.act_as('30210000-0000-0000-0000-0000000000a3');
select is(
  public.work_order_cost_tab_bundle('30210000-0000-0000-0000-0000000000d1', false, false)->'costAmounts'->'error'->>'code',
  'P0002',
  'AC-LA-014 a full account reaches the bundle section result handling');

select * from finish();
rollback;
