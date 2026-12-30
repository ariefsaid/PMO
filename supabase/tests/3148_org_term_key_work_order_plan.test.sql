-- 3148_org_term_key_work_order_plan.test.sql — the work-order plan is nameable (#2799).
-- AC-TR-001: the key table carries the key; an Admin saves a rename under it in both languages; another role is refused;
--   an unknown key is still refused.
-- Mutation note: drop the key from the 3148 insert → the key check and the Admin write go red.
-- Migration under test: 3148_org_term_key_work_order_plan.sql.
begin;
create extension if not exists pgtap;
select plan(5);

insert into organizations (id, name) values ('31480000-0000-0000-0000-000000000001', 'WPT Org A');
insert into auth.users (id, email) values
  ('31480000-0000-0000-0000-0000000000a1', 'wpt-a-admin@example.com'),
  ('31480000-0000-0000-0000-0000000000a2', 'wpt-a-engineer@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('31480000-0000-0000-0000-0000000000a1', '31480000-0000-0000-0000-000000000001', 'WPT A Admin', 'wpt-a-admin@example.com', 'Admin', 'active'),
  ('31480000-0000-0000-0000-0000000000a2', '31480000-0000-0000-0000-000000000001', 'WPT A Engineer', 'wpt-a-engineer@example.com', 'Engineer', 'active');

select is((select count(*)::int from public.org_term_keys where term_key = 'workOrderPlan'), 1,
  'AC-TR-001 the key table carries the work-order plan');

set local role authenticated;
set local request.jwt.claims = '{"sub":"31480000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select throws_ok($$
  insert into public.org_terminology (term_key, locale, singular, plural) values ('workOrderPlan', 'en', 'x', 'x')
$$, '42501', null, 'AC-TR-001 a role other than Admin cannot rename it');

set local request.jwt.claims = '{"sub":"31480000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select lives_ok($$
  insert into public.org_terminology (term_key, locale, singular, plural)
  values ('workOrderPlan', 'en', 'job budget', 'job budgets'), ('workOrderPlan', 'id', 'anggaran pekerjaan', 'anggaran pekerjaan')
$$, 'AC-TR-001 an Admin saves a rename under the key in both languages');
select throws_ok($$
  insert into public.org_terminology (term_key, locale, singular, plural) values ('workOrderPlans', 'en', 'x', 'x')
$$, '23503', null, 'AC-TR-001 an unknown key is still refused');

reset role;
set local request.jwt.claims = '';
select is((select count(*)::int from public.org_terminology where org_id = '31480000-0000-0000-0000-000000000001' and term_key = 'workOrderPlan'), 2,
  'AC-TR-001 (control) one row per language was saved');

select * from finish();
rollback;
