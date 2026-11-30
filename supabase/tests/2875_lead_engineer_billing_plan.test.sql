-- 2875_lead_engineer_billing_plan.test.sql — the Lead Engineer job role reads the billing plan candidates (migration 2875). Ids 28750000-… (synthetic).
-- MUTATION: replace the `actor_holds_job_role('lead_engineer')` admission (mut:rr_lead_billing_plan, two places) with `false` and 'lead engineer reads ...' goes red;
-- make it `true` and 'engineer / no-key / foreign / inactive read nothing' goes red.
begin;
create extension if not exists pgtap;
select plan(9);
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  ('28750000-0000-0000-0000-0000000000a1', 'LB Org A', 'IDR', 'UTC', true), ('28750000-0000-0000-0000-0000000000a2', 'LB Org B', 'IDR', 'UTC', true);
insert into auth.users (id, email, banned_until) values
  ('28750000-0000-0000-0000-0000000000b0', 'lb-fin@example.com', null), ('28750000-0000-0000-0000-0000000000b1', 'lb-lead@example.com', null),
  ('28750000-0000-0000-0000-0000000000b2', 'lb-eng@example.com', null), ('28750000-0000-0000-0000-0000000000b3', 'lb-nokey@example.com', null),
  ('28750000-0000-0000-0000-0000000000b4', 'lb-foreign@example.com', null), ('28750000-0000-0000-0000-0000000000b5', 'lb-banned@example.com', now() + interval '1 day');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('28750000-0000-0000-0000-0000000000b0', '28750000-0000-0000-0000-0000000000a1', 'LB Finance', 'lb-fin@example.com', 'Finance', 'active', null),
  ('28750000-0000-0000-0000-0000000000b1', '28750000-0000-0000-0000-0000000000a1', 'LB Lead', 'lb-lead@example.com', 'Engineer', 'active', 'lead_engineer'),
  ('28750000-0000-0000-0000-0000000000b2', '28750000-0000-0000-0000-0000000000a1', 'LB Engineer', 'lb-eng@example.com', 'Engineer', 'active', 'engineer'),
  ('28750000-0000-0000-0000-0000000000b3', '28750000-0000-0000-0000-0000000000a1', 'LB No key', 'lb-nokey@example.com', 'Engineer', 'active', null),
  ('28750000-0000-0000-0000-0000000000b4', '28750000-0000-0000-0000-0000000000a2', 'LB Foreign lead', 'lb-foreign@example.com', 'Engineer', 'active', 'lead_engineer'),
  ('28750000-0000-0000-0000-0000000000b5', '28750000-0000-0000-0000-0000000000a1', 'LB Banned lead', 'lb-banned@example.com', 'Engineer', 'active', 'lead_engineer');
insert into projects (id, org_id, name, status, currency, contract_value, tax_treatment, tax_amount) values
  ('28750000-0000-0000-0000-0000000000c1', '28750000-0000-0000-0000-0000000000a1', 'LB project', 'Ongoing Project', 'IDR', 90000000, 'exclusive', 0);
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate, earning_basis, line_no) values
  ('28750000-0000-0000-0000-000000000041', '28750000-0000-0000-0000-0000000000a1', '28750000-0000-0000-0000-0000000000c1', 'I-1', 'Item one', 'm', 100, 1000, 'unit_rate', 1);
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount, currency) values
  ('28750000-0000-0000-0000-0000000000d1', '28750000-0000-0000-0000-0000000000a1', '28750000-0000-0000-0000-0000000000c1', 'LB order', 'Issued', 100000, 'exclusive', 0, 'IDR');
insert into work_order_lines (org_id, work_order_id, boq_item_id, quantity) values
  ('28750000-0000-0000-0000-0000000000a1', '28750000-0000-0000-0000-0000000000d1', '28750000-0000-0000-0000-000000000041', 20);
insert into work_order_acceptances (id, org_id, project_id, work_order_id, acceptance_date, is_final, status, prepared_by, confirmed_by, confirmed_at, confirm_basis) values
  ('28750000-0000-0000-0000-000000000051', '28750000-0000-0000-0000-0000000000a1', '28750000-0000-0000-0000-0000000000c1', '28750000-0000-0000-0000-0000000000d1', current_date, false, 'Confirmed', '28750000-0000-0000-0000-0000000000b0', '28750000-0000-0000-0000-0000000000b0', timestamptz '2026-05-04 10:00+00', 'standard');
insert into work_order_acceptance_lines (acceptance_id, boq_item_id, quantity) values ('28750000-0000-0000-0000-000000000051', '28750000-0000-0000-0000-000000000041', 12);
create function pg_temp.as_user(p text) returns void language plpgsql as $$
begin execute 'reset role'; perform set_config('request.jwt.claims', '{"sub":"28750000-0000-0000-0000-0000000000' || p || '","role":"authenticated"}', true); execute 'set local role authenticated'; end $$;

select pg_temp.as_user('b0');
select is((select count(*)::int from billing_plan_candidates()), 1, 'Finance reads the candidate (unchanged)');
select pg_temp.as_user('b1');
select is((select count(*)::int from billing_plan_candidates()), 1, 'lead engineer reads the accepted-not-claimed line');
select is((select value from billing_plan_candidates()), 12000::numeric, 'lead engineer reads the figure: 12 accepted x 1000, nothing claimed');
select is((select count(*)::int from billing_plan_candidates('28750000-0000-0000-0000-0000000000c1')), 1, 'lead engineer reads one project''s candidates');
select pg_temp.as_user('b2');
select is((select count(*)::int from billing_plan_candidates()), 0, 'engineer key without the lead role reads nothing');
select pg_temp.as_user('b3');
select is((select count(*)::int from billing_plan_candidates()), 0, 'a person with no job role reads nothing');
select pg_temp.as_user('b4');
select is((select count(*)::int from billing_plan_candidates()), 0, 'another organisation''s lead engineer reads nothing of this organisation');
select pg_temp.as_user('b5');
select is((select count(*)::int from billing_plan_candidates()), 0, 'a lead engineer whose login is blocked reads nothing');
reset role;
select is((select count(*)::int from billing_plan_candidates()), 0, 'no signed-in user reads nothing');
select * from finish();
rollback;
