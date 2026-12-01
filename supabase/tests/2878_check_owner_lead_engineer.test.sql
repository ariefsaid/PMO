-- 2878_check_owner_lead_engineer.test.sql — a check naming the engineer key reaches the lone Lead Engineer when there is no engineer (the Checks task template apply, 2921; the old copy trigger is retired by 2922). Ids 28780000-… (synthetic).
-- MUTATION: delete the lead_engineer fallback (mut:rr_check_owner_lead) and 'the lone lead engineer owns the check' goes red; drop the `not exists (... engineer ...)` test and 'an organisation with an engineer is unchanged' goes red.
begin;
create extension if not exists pgtap;
select plan(8);
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  ('28780000-0000-0000-0000-0000000000a1', 'CO Org lead only', 'IDR', 'UTC', true), ('28780000-0000-0000-0000-0000000000a2', 'CO Org engineer + lead', 'IDR', 'UTC', true),
  ('28780000-0000-0000-0000-0000000000a3', 'CO Org two leads', 'IDR', 'UTC', true), ('28780000-0000-0000-0000-0000000000a4', 'CO Org no one', 'IDR', 'UTC', true), ('28780000-0000-0000-0000-0000000000a5', 'CO Org two engineers + lead', 'IDR', 'UTC', true);
insert into auth.users (id, email) select ('28780000-0000-0000-0000-0000000000' || k)::uuid, 'co-' || k || '@example.com' from unnest(array['b1','b2','b3','b4','b5','b6','b7','b8','b9','c1','c2','c3','c4']) k;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('28780000-0000-0000-0000-0000000000b1', '28780000-0000-0000-0000-0000000000a1', 'PM 1', 'co-b1@example.com', 'Project Manager', 'active', 'project_manager'),
  ('28780000-0000-0000-0000-0000000000b2', '28780000-0000-0000-0000-0000000000a1', 'Lead 1', 'co-b2@example.com', 'Engineer', 'active', 'lead_engineer'),
  ('28780000-0000-0000-0000-0000000000b3', '28780000-0000-0000-0000-0000000000a2', 'PM 2', 'co-b3@example.com', 'Project Manager', 'active', 'project_manager'),
  ('28780000-0000-0000-0000-0000000000b4', '28780000-0000-0000-0000-0000000000a2', 'Engineer 2', 'co-b4@example.com', 'Engineer', 'active', 'engineer'),
  ('28780000-0000-0000-0000-0000000000b5', '28780000-0000-0000-0000-0000000000a2', 'Lead 2', 'co-b5@example.com', 'Engineer', 'active', 'lead_engineer'),
  ('28780000-0000-0000-0000-0000000000b6', '28780000-0000-0000-0000-0000000000a3', 'PM 3', 'co-b6@example.com', 'Project Manager', 'active', 'project_manager'),
  ('28780000-0000-0000-0000-0000000000b7', '28780000-0000-0000-0000-0000000000a3', 'Lead 3a', 'co-b7@example.com', 'Engineer', 'active', 'lead_engineer'),
  ('28780000-0000-0000-0000-0000000000b8', '28780000-0000-0000-0000-0000000000a3', 'Lead 3b', 'co-b8@example.com', 'Engineer', 'active', 'lead_engineer');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('28780000-0000-0000-0000-0000000000c1', '28780000-0000-0000-0000-0000000000a5', 'PM 5', 'co-c1@example.com', 'Project Manager', 'active', 'project_manager'),
  ('28780000-0000-0000-0000-0000000000c2', '28780000-0000-0000-0000-0000000000a5', 'Engineer 5a', 'co-c2@example.com', 'Engineer', 'active', 'engineer'),
  ('28780000-0000-0000-0000-0000000000c3', '28780000-0000-0000-0000-0000000000a5', 'Engineer 5b', 'co-c3@example.com', 'Engineer', 'active', 'engineer'),
  ('28780000-0000-0000-0000-0000000000c4', '28780000-0000-0000-0000-0000000000a5', 'Lead 5', 'co-c4@example.com', 'Engineer', 'active', 'lead_engineer'),
  ('28780000-0000-0000-0000-0000000000b9', '28780000-0000-0000-0000-0000000000a4', 'PM 4', 'co-b9@example.com', 'Project Manager', 'active', 'project_manager');
insert into projects (id, org_id, name, status, currency, contract_value, tax_treatment, tax_amount) values
  ('28780000-0000-0000-0000-0000000000c1', '28780000-0000-0000-0000-0000000000a1', 'CO p1', 'Ongoing Project', 'IDR', 1, 'exclusive', 0),
  ('28780000-0000-0000-0000-0000000000c2', '28780000-0000-0000-0000-0000000000a2', 'CO p2', 'Ongoing Project', 'IDR', 1, 'exclusive', 0),
  ('28780000-0000-0000-0000-0000000000c3', '28780000-0000-0000-0000-0000000000a3', 'CO p3', 'Ongoing Project', 'IDR', 1, 'exclusive', 0),
  ('28780000-0000-0000-0000-0000000000c4', '28780000-0000-0000-0000-0000000000a4', 'CO p4', 'Ongoing Project', 'IDR', 1, 'exclusive', 0),
  ('28780000-0000-0000-0000-0000000000c5', '28780000-0000-0000-0000-0000000000a5', 'CO p5', 'Ongoing Project', 'IDR', 1, 'exclusive', 0);
insert into work_order_checklist_items (org_id, label, position, required, owner_job_role, target_days) values
  ('28780000-0000-0000-0000-0000000000a1', 'Scope check', 1, true, 'engineer', 3), ('28780000-0000-0000-0000-0000000000a2', 'Scope check', 1, true, 'engineer', 3),
  ('28780000-0000-0000-0000-0000000000a3', 'Scope check', 1, true, 'engineer', 3), ('28780000-0000-0000-0000-0000000000a4', 'Scope check', 1, true, 'engineer', 3),
  ('28780000-0000-0000-0000-0000000000a5', 'Scope check', 1, true, 'engineer', 3);
-- 2922: the checks list now arrives through its migrated "Checks" task template, applied on capture.
select public.task_template_migrate_checks();
create function pg_temp.capture(p_user text, p_project text, p_wo text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"sub":"28780000-0000-0000-0000-0000000000' || p_user || '","role":"authenticated"}', true);
  execute 'set local role authenticated';
  insert into work_orders (id, project_id, title, order_value, tax_treatment, tax_amount) values (p_wo::uuid, p_project::uuid, 'CO ' || p_wo, 0, 'exclusive', 0);
  execute 'reset role';
end $$;
select pg_temp.capture('b1', '28780000-0000-0000-0000-0000000000c1', '28780000-0000-0000-0000-000000000031');
select pg_temp.capture('b3', '28780000-0000-0000-0000-0000000000c2', '28780000-0000-0000-0000-000000000032');
select pg_temp.capture('b6', '28780000-0000-0000-0000-0000000000c3', '28780000-0000-0000-0000-000000000033');
select pg_temp.capture('b9', '28780000-0000-0000-0000-0000000000c4', '28780000-0000-0000-0000-000000000034');
select pg_temp.capture('c1', '28780000-0000-0000-0000-0000000000c5', '28780000-0000-0000-0000-000000000035');

select is((select assignee_id::text from tasks where work_order_id = '28780000-0000-0000-0000-000000000031'), '28780000-0000-0000-0000-0000000000b2', 'the lone lead engineer owns the engineer check when the organisation has no engineer');
select is((select assignee_id::text from tasks where work_order_id = '28780000-0000-0000-0000-000000000032'), '28780000-0000-0000-0000-0000000000b4', 'an organisation with an engineer is unchanged: the engineer owns it, not the lead');
select is((select assignee_id from tasks where work_order_id = '28780000-0000-0000-0000-000000000033'), null, 'two lead engineers and no engineer: no guess, the issuer gives an owner');
select is((select assignee_id from tasks where work_order_id = '28780000-0000-0000-0000-000000000034'), null, 'nobody holds the key: the check has no owner');
select is((select assignee_id from tasks where work_order_id = '28780000-0000-0000-0000-000000000035'), null, 'two engineers and a lead: no guess, the lead is not given the check');
select is((select count(*)::int from tasks where work_order_id = '28780000-0000-0000-0000-000000000031'), 1, 'the check is still copied once');
-- the lead engineer's own organisation's check never reaches another organisation's lead
select is((select count(*)::int from tasks where assignee_id = '28780000-0000-0000-0000-0000000000b5'), 0, 'a lead engineer in an organisation that has an engineer owns no engineer check');
select is((select count(*)::int from tasks where org_id <> '28780000-0000-0000-0000-0000000000a1' and assignee_id = '28780000-0000-0000-0000-0000000000b2'), 0, 'no check of another organisation reaches the lead engineer');
select * from finish();
rollback;
