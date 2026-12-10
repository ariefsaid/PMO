begin;
create extension if not exists pgtap;
select plan(14);

insert into organizations (id, name, default_currency, default_timezone) values
  ('31280000-0000-0000-0000-00000000000a', 'Safety targets A', 'IDR', 'UTC'),
  ('31280000-0000-0000-0000-00000000000b', 'Safety targets B', 'IDR', 'UTC');
insert into auth.users (id, email) values
  ('31280000-0000-0000-0000-0000000000a1', 'targets-admin@example.com'),
  ('31280000-0000-0000-0000-0000000000a2', 'targets-engineer@example.com'),
  ('31280000-0000-0000-0000-0000000000b1', 'targets-b-admin@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('31280000-0000-0000-0000-0000000000a1', '31280000-0000-0000-0000-00000000000a', 'Admin A', 'targets-admin@example.com', 'Admin', 'active'),
  ('31280000-0000-0000-0000-0000000000a2', '31280000-0000-0000-0000-00000000000a', 'Engineer A', 'targets-engineer@example.com', 'Engineer', 'active'),
  ('31280000-0000-0000-0000-0000000000b1', '31280000-0000-0000-0000-00000000000b', 'Admin B', 'targets-b-admin@example.com', 'Admin', 'active');
create function pg_temp.act_as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
set local role authenticated;
select pg_temp.act_as('31280000-0000-0000-0000-0000000000a1');
select is(get_safety_targets(), '{}'::jsonb, 'targets default to unset');
select lives_ok($$select set_safety_targets('{"workedMinutes":1800,"lostTimeIncidents":0}'::jsonb)$$, 'Admin saves a target and zero');
select is(get_safety_targets(), '{"workedMinutes":1800,"lostTimeIncidents":0}'::jsonb, 'saved targets read back');
select throws_ok($$select set_safety_targets('{"nearMisses":-1}'::jsonb)$$, '22023', null, 'negative target refused');
select throws_ok($$select set_safety_targets('{"nearMisses":1.5}'::jsonb)$$, '22023', null, 'fractional count refused');
select throws_ok($$select set_safety_targets('{"unknown":1}'::jsonb)$$, '22023', null, 'unknown figure refused');
select throws_ok($$select set_safety_targets('{"nearMisses":"3"}'::jsonb)$$, '22023', null, 'non-numeric target refused');
select throws_ok($$update organizations set safety_targets = '{}'::jsonb where id = '31280000-0000-0000-0000-00000000000a'$$, '42501', null, 'direct target writes are refused');
select ok(not has_function_privilege('anon', 'public.set_safety_targets(jsonb)', 'execute'), 'anonymous callers cannot execute the setter');
select pg_temp.act_as('31280000-0000-0000-0000-0000000000a2');
select throws_ok($$select set_safety_targets('{}'::jsonb)$$, '42501', 'not authorized', 'Engineer cannot change targets');
select is(get_safety_targets()->>'lostTimeIncidents', '0', 'Engineer can read targets');
select pg_temp.act_as('31280000-0000-0000-0000-0000000000b1');
select is(get_safety_targets(), '{}'::jsonb, 'another organisation has its own targets');
select pg_temp.act_as('31280000-0000-0000-0000-0000000000a1');
select lives_ok($$select set_safety_targets('{}'::jsonb)$$, 'Admin clears targets');
select is(get_safety_targets(), '{}'::jsonb, 'cleared targets read back empty');
select * from finish();
rollback;
