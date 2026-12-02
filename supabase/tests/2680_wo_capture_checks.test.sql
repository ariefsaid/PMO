-- 2680_wo_capture_checks.test.sql — cancelling a work order records why, and a non-manager still cannot link a task to a
-- work order (#2898). Ids 26800000-… (synthetic).
-- The standard-checks copy cases moved to 2922_task_template_triggers.test.sql (#3194): behaviour kept (same tasks, owners
-- and due dates on capture), path changed (the checks list is now one task template triggered on capture).
-- MUTATION: drop the `v_reason is null or ...` refusal in cancel_work_order and 'a blank reason is refused' goes red;
-- set either function's search path back to `public` alone and 'every function ... pg_temp last' goes red.
begin;
create extension if not exists pgtap;
select plan(9);
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  ('26800000-0000-0000-0000-0000000000a1', 'WC Org A', 'IDR', 'UTC', true), ('26800000-0000-0000-0000-0000000000a2', 'WC Org B', 'IDR', 'UTC', true);
insert into auth.users (id, email) values
  ('26800000-0000-0000-0000-0000000000b1', 'wc-pm@example.com'), ('26800000-0000-0000-0000-0000000000b2', 'wc-eng@example.com'), ('26800000-0000-0000-0000-0000000000b3', 'wc-fin@example.com'),
  ('26800000-0000-0000-0000-0000000000b0', 'wc-foreign@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('26800000-0000-0000-0000-0000000000b1', '26800000-0000-0000-0000-0000000000a1', 'WC Manager', 'wc-pm@example.com', 'Project Manager', 'active', 'project_control_manager'),
  ('26800000-0000-0000-0000-0000000000b2', '26800000-0000-0000-0000-0000000000a1', 'WC Engineer', 'wc-eng@example.com', 'Engineer', 'active', 'engineer'),
  ('26800000-0000-0000-0000-0000000000b3', '26800000-0000-0000-0000-0000000000a1', 'WC Finance', 'wc-fin@example.com', 'Finance', 'active', 'finance_officer'),
  ('26800000-0000-0000-0000-0000000000b0', '26800000-0000-0000-0000-0000000000a2', 'WC Foreign', 'wc-foreign@example.com', 'Project Manager', 'active', 'project_manager');
insert into projects (id, org_id, name, status, currency, contract_value, tax_treatment, tax_amount) values
  ('26800000-0000-0000-0000-0000000000c1', '26800000-0000-0000-0000-0000000000a1', 'WC project', 'Ongoing Project', 'IDR', 90000000, 'exclusive', 0),
  ('26800000-0000-0000-0000-0000000000c2', '26800000-0000-0000-0000-0000000000a2', 'WC foreign project', 'Ongoing Project', 'IDR', 90000000, 'exclusive', 0);
create function pg_temp.as_user(p_user text) returns void language plpgsql as $$
begin
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', '{"sub":"26800000-0000-0000-0000-0000000000' || p_user || '","role":"authenticated"}', true);
end $$;
create function pg_temp.err(p_sql text) returns text language plpgsql as $$
declare m text;
begin execute p_sql; return 'ok';
exception when others then get stacked diagnostics m = message_text; return sqlstate || ' ' || split_part(m, ':', 1); end $$;

-- Two Drafts on the project; a non-manager still cannot link a task to a work order directly.
select pg_temp.as_user('b1');
insert into work_orders (id, project_id, title, order_value, tax_treatment, tax_amount) values
  ('26800000-0000-0000-0000-000000000031', '26800000-0000-0000-0000-0000000000c1', 'WC captured', 0, 'exclusive', 0),
  ('26800000-0000-0000-0000-000000000032', '26800000-0000-0000-0000-0000000000c1', 'WC withdrawn', 0, 'exclusive', 0);
select pg_temp.as_user('b2');
select is(pg_temp.err($$insert into tasks (project_id, work_order_id, name, status) values
  ('26800000-0000-0000-0000-0000000000c1', '26800000-0000-0000-0000-000000000031', 'Sneaky link', 'To Do')$$), '42501 only a manager may link a task to a work order or require proof', 'AC-WOC-001 a non-manager still cannot link a task to a work order directly');

-- Cancelling asks for a reason.
select pg_temp.as_user('b1');
select is(pg_temp.err($$select cancel_work_order('26800000-0000-0000-0000-000000000032', '   ')$$), '23514 WOC_REASON', 'AC-WOC-002 a blank reason is refused');
select is(pg_temp.err($$select cancel_work_order('26800000-0000-0000-0000-000000000032', 'ab')$$), '23514 WOC_REASON', 'AC-WOC-002 a two-character reason is refused');
select pg_temp.as_user('b2');
select is(pg_temp.err($$select cancel_work_order('26800000-0000-0000-0000-000000000032', 'Client withdrew the order')$$), '42501 not authorized', 'AC-WOC-002 a role that may not cancel a work order still may not');
select pg_temp.as_user('b0');
select is(pg_temp.err($$select cancel_work_order('26800000-0000-0000-0000-000000000032', 'Client withdrew the order')$$), '42501 not authorized', 'AC-WOC-002 another organisation cannot cancel it');
select pg_temp.as_user('b1');
select is(pg_temp.err($$select cancel_work_order('26800000-0000-0000-0000-000000000032', '  Client withdrew the order  ')$$), 'ok', 'AC-WOC-002 the issuer cancels a Draft with a reason');
select is((select status::text || ' ' || cancel_reason from work_orders where id = '26800000-0000-0000-0000-000000000032'),
  'Cancelled Client withdrew the order', 'AC-WOC-002 the work order is Cancelled and its reason reads back trimmed');
reset role;
select is(has_column_privilege('authenticated', 'public.work_orders', 'cancel_reason', 'UPDATE'), false, 'AC-WOC-002 the reason is written only by the cancel step');
select is((select string_agg(proname || ':' || coalesce((proconfig[array_upper(proconfig, 1)] ~ '^search_path=.*pg_temp$')::text, 'false'), ',' order by proname)
  from pg_proc where pronamespace = 'public'::regnamespace
   and proname in ('check_task_work_order', 'cancel_work_order')),
  'cancel_work_order:true,check_task_work_order:true',
  'AC-WOC-001 every function this migration creates sets its search path with pg_temp last');
select * from finish();
rollback;
