-- 2880_billing_entry_links_settings.test.sql — billing_entry_links().has_plan_settings answers "is a billing plan set?" exactly as the
-- Billing plan link did from its two reads (a monthly target, any month target, or the reminder on), for every role, under the
-- tables' own RLS, and never from another organisation. Ids 28800000-… (synthetic).
-- Org a1: target set; b1 finance, b2 admin, b3 executive, b4 project manager, b5 engineer.
-- Org a2: only a month target (b6 finance). Org a3: only the reminder on (b7 finance). Org a4: a row with nothing set (b8 finance).
-- Org a5: no rows (b9 finance).
begin;
create extension if not exists pgtap;
select plan(20);

insert into organizations (id, name, default_currency, default_timezone) values
  ('28800000-0000-0000-0000-0000000000a1', 'BPS Org A', 'IDR', 'UTC'), ('28800000-0000-0000-0000-0000000000a2', 'BPS Org B', 'IDR', 'UTC'),
  ('28800000-0000-0000-0000-0000000000a3', 'BPS Org C', 'IDR', 'UTC'), ('28800000-0000-0000-0000-0000000000a4', 'BPS Org D', 'IDR', 'UTC'),
  ('28800000-0000-0000-0000-0000000000a5', 'BPS Org E', 'IDR', 'UTC');
insert into auth.users (id, email) select ('28800000-0000-0000-0000-0000000000b' || n)::uuid, 'bps-' || n || '@example.invalid' from generate_series(1, 9) n;
insert into profiles (id, org_id, full_name, email, role, status) values
  ('28800000-0000-0000-0000-0000000000b1', '28800000-0000-0000-0000-0000000000a1', 'BPS Finance', 'bps-1@example.invalid', 'Finance', 'active'),
  ('28800000-0000-0000-0000-0000000000b2', '28800000-0000-0000-0000-0000000000a1', 'BPS Admin', 'bps-2@example.invalid', 'Admin', 'active'),
  ('28800000-0000-0000-0000-0000000000b3', '28800000-0000-0000-0000-0000000000a1', 'BPS Executive', 'bps-3@example.invalid', 'Executive', 'active'),
  ('28800000-0000-0000-0000-0000000000b4', '28800000-0000-0000-0000-0000000000a1', 'BPS PM', 'bps-4@example.invalid', 'Project Manager', 'active'),
  ('28800000-0000-0000-0000-0000000000b5', '28800000-0000-0000-0000-0000000000a1', 'BPS Engineer', 'bps-5@example.invalid', 'Engineer', 'active'),
  ('28800000-0000-0000-0000-0000000000b6', '28800000-0000-0000-0000-0000000000a2', 'BPS B Finance', 'bps-6@example.invalid', 'Finance', 'active'),
  ('28800000-0000-0000-0000-0000000000b7', '28800000-0000-0000-0000-0000000000a3', 'BPS C Finance', 'bps-7@example.invalid', 'Finance', 'active'),
  ('28800000-0000-0000-0000-0000000000b8', '28800000-0000-0000-0000-0000000000a4', 'BPS D Finance', 'bps-8@example.invalid', 'Finance', 'active'),
  ('28800000-0000-0000-0000-0000000000b9', '28800000-0000-0000-0000-0000000000a5', 'BPS E Finance', 'bps-9@example.invalid', 'Finance', 'active');
insert into org_billing_plan_settings (org_id, monthly_target, target_currency, done_not_claimed_reminder_on, updated_by) values
  ('28800000-0000-0000-0000-0000000000a1', 5000000, 'IDR', false, '28800000-0000-0000-0000-0000000000b1'),
  ('28800000-0000-0000-0000-0000000000a3', null, null, true, '28800000-0000-0000-0000-0000000000b7'),
  ('28800000-0000-0000-0000-0000000000a4', null, null, false, '28800000-0000-0000-0000-0000000000b8');
insert into billing_plan_month_targets (org_id, month, target, updated_by) values
  ('28800000-0000-0000-0000-0000000000a2', date '2026-11-01', 1000000, '28800000-0000-0000-0000-0000000000b6');

create function pg_temp.as_user(p_user text) returns void language plpgsql as $$
begin
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', '{"sub":"28800000-0000-0000-0000-0000000000' || p_user || '","role":"authenticated"}', true);
end $$;
-- The Billing plan link's own rule over the caller's own reads of the two tables.
create function pg_temp.client_rule() returns boolean language sql as $$
  select coalesce((select monthly_target is not null or done_not_claimed_reminder_on from org_billing_plan_settings limit 1), false)
      or exists (select 1 from billing_plan_month_targets)
$$;
grant execute on function pg_temp.client_rule() to authenticated;

select pg_temp.as_user('b1');
select is((select has_plan_settings from billing_entry_links()), true, 'Finance a1: a monthly target is a plan');
select is((select has_plan_settings from billing_entry_links()), pg_temp.client_rule(), 'Finance a1: equals the two reads');
select pg_temp.as_user('b2');
select is((select has_plan_settings from billing_entry_links()), true, 'Admin a1: a plan');
select is((select has_plan_settings from billing_entry_links()), pg_temp.client_rule(), 'Admin a1: equals the two reads');
select pg_temp.as_user('b3');
select is((select has_plan_settings from billing_entry_links()), true, 'Executive a1: a plan');
select is((select has_plan_settings from billing_entry_links()), pg_temp.client_rule(), 'Executive a1: equals the two reads');
select pg_temp.as_user('b4');
select is((select has_plan_settings from billing_entry_links()), pg_temp.client_rule(), 'Project Manager a1: equals the two reads');
select pg_temp.as_user('b5');
select is((select has_plan_settings from billing_entry_links()), false, 'Engineer a1: the settings are not visible, so no plan');
select is((select has_plan_settings from billing_entry_links()), pg_temp.client_rule(), 'Engineer a1: equals the two reads');
select pg_temp.as_user('b6');
select is((select has_plan_settings from billing_entry_links()), true, 'Org B: a month target alone is a plan');
select is((select has_plan_settings from billing_entry_links()), pg_temp.client_rule(), 'Org B: equals the two reads');
select pg_temp.as_user('b7');
select is((select has_plan_settings from billing_entry_links()), true, 'Org C: the reminder alone is a plan');
select is((select has_plan_settings from billing_entry_links()), pg_temp.client_rule(), 'Org C: equals the two reads');
select pg_temp.as_user('b8');
select is((select has_plan_settings from billing_entry_links()), false, 'Org D: a settings row with nothing set is no plan');
select is((select has_plan_settings from billing_entry_links()), pg_temp.client_rule(), 'Org D: equals the two reads');
select pg_temp.as_user('b9');
select is((select has_plan_settings from billing_entry_links()), false, 'Org E: no rows, no plan; other organisations'' plans are not seen');
select is((select has_plan_settings from billing_entry_links()), pg_temp.client_rule(), 'Org E: equals the two reads');
reset role;
select is((select prosecdef from pg_proc where proname = 'billing_entry_links'), false, 'billing_entry_links stays security invoker');
select is(has_function_privilege('anon', 'public.billing_entry_links()', 'execute'), false, 'anon cannot execute billing_entry_links');
select is(has_function_privilege('authenticated', 'public.billing_entry_links()', 'execute'), true, 'authenticated can execute billing_entry_links');
select * from finish();
rollback;
