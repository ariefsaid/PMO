-- 2993_billing_target_currency_lock.test.sql — migration 2993: a billing target's currency is kept while an amount remains, a code must be a
-- current ISO currency, and a reminder-only save is unchanged (#3563 under #3551). Roles are unchanged: only Finance and Admin write.
-- Ids 29932000-… (synthetic). Org a1: b1 finance, b3 project manager.
-- MUTATION (2993): drop the target-currency-locked refusal in set_billing_plan_settings -> 'a changed currency on an existing target is refused' goes red.
begin;
create extension if not exists pgtap;
select plan(16);

insert into organizations (id, name, default_currency, default_timezone) values ('29932000-0000-0000-0000-0000000000a1', 'Lock Org', 'IDR', 'UTC');
insert into auth.users (id, email) values ('29932000-0000-0000-0000-0000000000b1', 'lock-fin@example.invalid'), ('29932000-0000-0000-0000-0000000000b3', 'lock-pm@example.invalid');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('29932000-0000-0000-0000-0000000000b1', '29932000-0000-0000-0000-0000000000a1', 'Lock Finance', 'lock-fin@example.invalid', 'Finance', 'active'),
  ('29932000-0000-0000-0000-0000000000b3', '29932000-0000-0000-0000-0000000000a1', 'Lock PM', 'lock-pm@example.invalid', 'Project Manager', 'active');

create function pg_temp.as_user(p_user text) returns void language plpgsql as $$
begin
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', '{"sub":"29932000-0000-0000-0000-0000000000' || p_user || '","role":"authenticated"}', true);
end $$;
select pg_temp.as_user('b1');

select throws_ok($$ select set_billing_plan_settings(100, 'XXZ', false) $$, '23514', 'a monthly target needs a current ISO 4217 currency', 'an unlisted code is refused for a first target');
select throws_ok($$ select set_billing_plan_settings(100, 'ID', false) $$, '23514', 'a monthly target needs a currency', 'a malformed code is still refused by the shape check first');
select lives_ok($$ select set_billing_plan_settings(5000000, 'idr', false) $$, 'a first target takes any listed currency, upper-cased');
select lives_ok($$ select set_billing_plan_settings(5000000, 'IDR', true) $$, 'a reminder-only save with the same amount and currency is accepted');
select results_eq($$ select monthly_target, target_currency, done_not_claimed_reminder_on from org_billing_plan_settings $$, $$ values (5000000::numeric, 'IDR'::text, true) $$,
  'the reminder changed and the target and its currency did not');
select lives_ok($$ select set_billing_plan_settings(6000000, 'IDR', true) $$, 'the amount may change in the same currency');
select throws_ok($$ select set_billing_plan_settings(6000000, 'USD', true) $$, '23514', 'the currency of an existing target cannot be changed',
  'a changed currency on an existing target is refused');
select results_eq($$ select monthly_target, target_currency from org_billing_plan_settings $$, $$ values (6000000::numeric, 'IDR'::text) $$, 'the refused call changed nothing');
select lives_ok($$ select set_billing_plan_month_target(date '2026-12-01', 8000000) $$, 'a month target is set in the default currency');
select lives_ok($$ select set_billing_plan_settings(null, null, true) $$, 'the default target can be cleared while a month target remains');
select results_eq($$ select monthly_target, target_currency from org_billing_plan_settings $$, $$ values (null::numeric, 'IDR'::text) $$,
  'the currency is kept for the month target that shares it');
select throws_ok($$ select set_billing_plan_settings(100, 'USD', true) $$, '23514', 'the currency of an existing target cannot be changed',
  'a new default in another currency is refused while a month target still holds an amount');
select lives_ok($$ select set_billing_plan_month_target(date '2026-12-01', null) $$, 'the month target is cleared');
select lives_ok($$ select set_billing_plan_settings(null, null, false) $$, 'with every amount cleared the default target can be emptied');
select lives_ok($$ select set_billing_plan_settings(100, 'USD', false) $$, 'with nothing left, the currency may be chosen afresh');
select pg_temp.as_user('b3');
select throws_ok($$ select set_billing_plan_settings(1, 'IDR', false) $$, '42501', null, 'a Project Manager still cannot set the plan');
select * from finish();
rollback;
