-- 3200_labour_own_rate_worker.test.sql — an own rate names a person of the people list. Migration under test: 3200.
-- The move of existing rates is proven by the down and up run on a database with rates (see the migration header).
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   3200: drop the former people arm of labour_own_rate_for ............. 'OWN-006 ...'
--   3200: order the former person before the live one ................... 'OWN-005 ...'
--   3200: drop worker_id from labour_cost_rates_one_start ............... 'OWN-003 ...'
begin;
create extension if not exists pgtap;
select plan(18);

insert into organizations (id, name, default_currency) values
  ('32000000-0000-0000-0000-00000000000a', 'Own Rate Org', 'IDR'), ('32000000-0000-0000-0000-00000000000b', 'Other Org', 'IDR');
insert into auth.users (id, email) select ('32000000-0000-0000-0000-0000000000a' || n)::uuid, 'own0-' || n || '@example.com' from generate_series(1, 4) n;
insert into profiles (id, org_id, full_name, email, role, status)
  select ('32000000-0000-0000-0000-0000000000a' || n)::uuid, '32000000-0000-0000-0000-00000000000a', 'P' || n, 'own0-' || n || '@example.com', 'Engineer', 'active'
    from generate_series(1, 4) n;
insert into people (id, org_id, kind, code, name, profile_id, archived_at) values
  ('32000000-0000-0000-0000-000000000f01', '32000000-0000-0000-0000-00000000000a', 'own', 'O-1', 'Site worker', null, null),
  ('32000000-0000-0000-0000-000000000f02', '32000000-0000-0000-0000-00000000000a', 'own', 'O-2', 'Login, live row', '32000000-0000-0000-0000-0000000000a2', null),
  ('32000000-0000-0000-0000-000000000f03', '32000000-0000-0000-0000-00000000000a', 'own', 'O-3', 'Login, former row', '32000000-0000-0000-0000-0000000000a2', '2025-06-01'),
  ('32000000-0000-0000-0000-000000000f04', '32000000-0000-0000-0000-00000000000a', 'own', 'O-4', 'Left', '32000000-0000-0000-0000-0000000000a3', '2026-06-01');
insert into labour_cost_classes (id, org_id, code, name) values
  ('32000000-0000-0000-0000-000000000e01', '32000000-0000-0000-0000-00000000000a', 'own0', 'Own');

-- The shape of the key.
select throws_ok($$insert into labour_cost_rates (org_id, subject_kind, class_id, basis, amount, effective_from)
  values ('32000000-0000-0000-0000-00000000000a', 'person', '32000000-0000-0000-0000-000000000e01', 'hourly', 10, '2026-01-01')$$,
  '23514', null, 'OWN-001 a person rate without a person is refused');
select throws_ok($$insert into labour_cost_rates (org_id, subject_kind, worker_id, person_id, class_id, basis, amount, effective_from)
  values ('32000000-0000-0000-0000-00000000000a', 'person', '32000000-0000-0000-0000-000000000f02', '32000000-0000-0000-0000-0000000000a2', '32000000-0000-0000-0000-000000000e01', 'hourly', 10, '2026-01-01')$$,
  '23514', null, 'OWN-001 a person rate with both keys is refused');
select throws_ok($$insert into labour_cost_rates (org_id, subject_kind, worker_id, role_key, class_id, basis, amount, effective_from)
  values ('32000000-0000-0000-0000-00000000000a', 'role', '32000000-0000-0000-0000-000000000f02', 'Engineer', '32000000-0000-0000-0000-000000000e01', 'hourly', 10, '2026-01-01')$$,
  '23514', null, 'OWN-001 a role rate names no person');
select throws_ok($$insert into labour_cost_rates (org_id, subject_kind, worker_id, class_id, basis, amount, effective_from)
  values ('32000000-0000-0000-0000-00000000000a', 'class', '32000000-0000-0000-0000-000000000f02', '32000000-0000-0000-0000-000000000e01', 'hourly', 10, '2026-01-01')$$,
  '23514', null, 'OWN-001 a class rate names no person');

insert into labour_cost_rates (id, org_id, subject_kind, worker_id, person_id, class_id, basis, amount, effective_from, effective_to) values
  ('32000000-0000-0000-0000-000000000901', '32000000-0000-0000-0000-00000000000a', 'person', '32000000-0000-0000-0000-000000000f01', null, '32000000-0000-0000-0000-000000000e01', 'hourly', 100, '2026-01-01', '2026-01-31'),
  ('32000000-0000-0000-0000-000000000902', '32000000-0000-0000-0000-00000000000a', 'person', '32000000-0000-0000-0000-000000000f01', null, '32000000-0000-0000-0000-000000000e01', 'hourly', 110, '2026-02-01', null),
  ('32000000-0000-0000-0000-000000000903', '32000000-0000-0000-0000-00000000000a', 'person', '32000000-0000-0000-0000-000000000f02', null, '32000000-0000-0000-0000-000000000e01', 'hourly', 200, '2026-01-01', null),
  ('32000000-0000-0000-0000-000000000904', '32000000-0000-0000-0000-00000000000a', 'person', '32000000-0000-0000-0000-000000000f03', null, '32000000-0000-0000-0000-000000000e01', 'hourly', 300, '2025-01-01', null),
  ('32000000-0000-0000-0000-000000000905', '32000000-0000-0000-0000-00000000000a', 'person', null, '32000000-0000-0000-0000-0000000000a4', '32000000-0000-0000-0000-000000000e01', 'hourly', 400, '2026-01-01', null),
  ('32000000-0000-0000-0000-000000000906', '32000000-0000-0000-0000-00000000000a', 'person', '32000000-0000-0000-0000-000000000f04', null, '32000000-0000-0000-0000-000000000e01', 'hourly', 500, '2026-01-01', null);
insert into labour_cost_rates (id, org_id, subject_kind, role_key, class_id, basis, amount, effective_from) values
  ('32000000-0000-0000-0000-000000000907', '32000000-0000-0000-0000-00000000000a', 'role', 'Engineer', '32000000-0000-0000-0000-000000000e01', 'hourly', 50, '2024-01-01');
select throws_ok($$insert into labour_cost_rates (org_id, subject_kind, worker_id, class_id, basis, amount, effective_from)
  values ('32000000-0000-0000-0000-00000000000a', 'person', '32000000-0000-0000-0000-000000000f01', '32000000-0000-0000-0000-000000000e01', 'hourly', 999, '2026-02-01')$$,
  '23505', null, 'OWN-003 a person has one own rate per start date');

create function pg_temp.own(p_worker text, p_profile text, p_date date) returns text language sql as $$
  select string_agg(amount::text, ',') from public.labour_own_rate_for('32000000-0000-0000-0000-00000000000a',
    ('32000000-0000-0000-0000-000000000' || p_worker)::uuid, ('32000000-0000-0000-0000-0000000000' || p_profile)::uuid, p_date) $$;
create function pg_temp.rate(p_profile text, p_date date) returns text language sql as $$
  select string_agg(amount::text, ',') from public.labour_rate_for('32000000-0000-0000-0000-00000000000a', ('32000000-0000-0000-0000-0000000000' || p_profile)::uuid, p_date) $$;

select is(pg_temp.own('f01', null, '2026-01-31'), '100.00', 'OWN-004 the last day of the first own rate');
select is(pg_temp.own('f01', null, '2026-02-01'), '110.00', 'OWN-004 the first day of the next own rate');
select is(pg_temp.own('f01', null, '2025-12-31'), null, 'OWN-004 no own rate before the first start');
select is(pg_temp.own(null, 'a2', '2026-03-01'), '200.00', 'OWN-005 a login is priced through its live row');
select is(pg_temp.own(null, 'a2', '2025-03-01'), '300.00', 'OWN-006 a day before the live row''s rate is found through the former row');
select is(pg_temp.own(null, 'a3', '2026-03-01'), '500.00', 'OWN-006 a person who left keeps the price of their timesheets');
select is(pg_temp.own(null, 'a4', '2026-03-01'), '400.00', 'OWN-007 a login without a people row keeps its rate');
select is((select count(*)::int from public.labour_own_rate_for('32000000-0000-0000-0000-00000000000b', '32000000-0000-0000-0000-000000000f01', null, '2026-01-10')), 0,
  'OWN-008 another organisation finds nothing');
select is(pg_temp.rate('a2', '2026-03-01') || '/' || pg_temp.rate('a4', '2026-03-01') || '/' || pg_temp.rate('a3', '2025-03-01'), '200.00/400.00/50.00',
  'OWN-009 a timesheet takes the own rate first and the role rate without one');
update labour_cost_rates set archived_at = now() where id = '32000000-0000-0000-0000-000000000903';
select is(pg_temp.rate('a2', '2024-06-01'), '50.00', 'OWN-009 the role rate prices a day before every own rate');

select is((select count(*)::int from labour_cost_rates r join people w on w.profile_id = r.person_id), 0,
  'OWN-010 after the migration no rate keeps the login of a person in the people list');
select ok((select relforcerowsecurity from pg_class where oid = 'public.labour_cost_rates'::regclass)
  and not has_function_privilege('authenticated', 'public.labour_own_rate_for(uuid,uuid,uuid,date)', 'execute')
  and not has_function_privilege('anon', 'public.labour_own_rate_for(uuid,uuid,uuid,date)', 'execute'),
  'OWN-011 the lookup is internal');
select ok(exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'labour_cost_rates_worker_idx'), 'OWN-012 the lookup by person has an index');
select * from finish();
rollback;
