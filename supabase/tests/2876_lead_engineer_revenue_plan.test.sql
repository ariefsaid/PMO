-- 2905_lead_engineer_revenue_plan.test.sql — the Lead Engineer job role reads a work order's revenue plan against actual (migration 2876). Ids 28760000-… (synthetic).
-- MUTATION (daily target): `actor_holds_job_role('lead_engineer')` (mut:rr_lead_daily_target) to `false` reddens 'lead engineer reads the work order''s daily target'.
-- MUTATION: replace `actor_holds_job_role('lead_engineer')` (mut:rr_lead_revenue_plan) with `false` and 'lead engineer reads' goes red; with `true` and the refusals go red.
begin;
create extension if not exists pgtap;
select plan(10);
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  ('28760000-0000-0000-0000-0000000000a1', 'LR Org A', 'IDR', 'UTC', true), ('28760000-0000-0000-0000-0000000000a2', 'LR Org B', 'IDR', 'UTC', true);
insert into auth.users (id, email, banned_until) values
  ('28760000-0000-0000-0000-0000000000b1', 'lr-lead@example.com', null), ('28760000-0000-0000-0000-0000000000b2', 'lr-eng@example.com', null),
  ('28760000-0000-0000-0000-0000000000b3', 'lr-nokey@example.com', null), ('28760000-0000-0000-0000-0000000000b4', 'lr-foreign@example.com', null),
  ('28760000-0000-0000-0000-0000000000b5', 'lr-banned@example.com', now() + interval '1 day');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('28760000-0000-0000-0000-0000000000b1', '28760000-0000-0000-0000-0000000000a1', 'LR Lead', 'lr-lead@example.com', 'Engineer', 'active', 'lead_engineer'),
  ('28760000-0000-0000-0000-0000000000b2', '28760000-0000-0000-0000-0000000000a1', 'LR Engineer', 'lr-eng@example.com', 'Engineer', 'active', 'engineer'),
  ('28760000-0000-0000-0000-0000000000b3', '28760000-0000-0000-0000-0000000000a1', 'LR No key', 'lr-nokey@example.com', 'Engineer', 'active', null),
  ('28760000-0000-0000-0000-0000000000b4', '28760000-0000-0000-0000-0000000000a2', 'LR Foreign lead', 'lr-foreign@example.com', 'Engineer', 'active', 'lead_engineer'),
  ('28760000-0000-0000-0000-0000000000b5', '28760000-0000-0000-0000-0000000000a1', 'LR Banned lead', 'lr-banned@example.com', 'Engineer', 'active', 'lead_engineer');
insert into projects (id, org_id, name, status, currency, contract_value, tax_treatment, tax_amount) values
  ('28760000-0000-0000-0000-0000000000c1', '28760000-0000-0000-0000-0000000000a1', 'LR project', 'Ongoing Project', 'IDR', 1000000, 'exclusive', 0);
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount, currency) values
  ('28760000-0000-0000-0000-000000000031', '28760000-0000-0000-0000-0000000000a1', '28760000-0000-0000-0000-0000000000c1', 'LR order', 'Draft', 1000, 'exclusive', 0, 'IDR');
update org_revenue_plan_settings set enabled = true where org_id = '28760000-0000-0000-0000-0000000000a1';
insert into work_order_revenue_plan (org_id, project_id, work_order_id, plan_date, amount) values
  ('28760000-0000-0000-0000-0000000000a1', '28760000-0000-0000-0000-0000000000c1', '28760000-0000-0000-0000-000000000031', current_date, 250);
create function pg_temp.err(p_user text, p_sql text) returns text language plpgsql as $$
declare m text;
begin
  perform set_config('request.jwt.claims', '{"sub":"28760000-0000-0000-0000-0000000000' || p_user || '","role":"authenticated"}', true);
  execute 'set local role authenticated'; execute p_sql; execute 'reset role'; return 'ok';
exception when others then get stacked diagnostics m = message_text; execute 'reset role'; return sqlstate || ' ' || split_part(m, ':', 1); end $$;
create function pg_temp.plan_total(p_user text) returns text language plpgsql as $$
declare v text;
begin
  perform set_config('request.jwt.claims', '{"sub":"28760000-0000-0000-0000-0000000000' || p_user || '","role":"authenticated"}', true);
  execute 'set local role authenticated';
  select (wo_revenue_plan_vs_actual('28760000-0000-0000-0000-000000000031') ->> 'plan_total') into v;
  execute 'reset role'; return v; end $$;

select is(pg_temp.plan_total('b1'), '250', 'lead engineer reads the work order''s plan total');
select is(pg_temp.err('b1', $$select wo_revenue_plan_set_day('28760000-0000-0000-0000-000000000031', current_date, 1)$$), '42501 WRP_ROLE', 'lead engineer reads but does not write the plan');
select is(pg_temp.err('b2', $$select wo_revenue_plan_vs_actual('28760000-0000-0000-0000-000000000031')$$), '42501 WRP_ROLE', 'engineer without the lead role is refused');
select is(pg_temp.err('b3', $$select wo_revenue_plan_vs_actual('28760000-0000-0000-0000-000000000031')$$), '42501 WRP_ROLE', 'a person with no job role is refused');
select is(pg_temp.err('b4', $$select wo_revenue_plan_vs_actual('28760000-0000-0000-0000-000000000031')$$), 'P0002 work order not found', 'another organisation''s lead engineer finds no such work order');
select is(pg_temp.err('b5', $$select wo_revenue_plan_vs_actual('28760000-0000-0000-0000-000000000031')$$), '42501 not authorized', 'a lead engineer whose login is blocked is refused');
select is(pg_temp.err('b1', $$select project_revenue_plan_vs_actual('28760000-0000-0000-0000-0000000000c1')$$), '42501 WRP_ROLE', 'lead engineer gains no project-level revenue read');
select is(pg_temp.err('b1', $$select get_work_order_performance('28760000-0000-0000-0000-0000000000c1')$$), '42501 you cannot read revenue and cost on this project', 'lead engineer gains no revenue-and-cost read');
select is(pg_temp.err('b1', $$select wo_daily_target_vs_actual('28760000-0000-0000-0000-000000000031')$$), 'ok', 'lead engineer reads the work order''s daily target');
select is(pg_temp.err('b2', $$select wo_daily_target_vs_actual('28760000-0000-0000-0000-000000000031')$$), '42501 WDT_ROLE', 'engineer without the lead role is refused the daily target');
select * from finish();
rollback;
