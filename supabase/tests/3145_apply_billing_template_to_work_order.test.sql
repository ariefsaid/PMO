-- 3145_apply_billing_template_to_work_order.test.sql — a billing step template applied to a work order that has no steps (#3514).
-- Migration under test: 3145. Ids: 31450000-… (synthetic). Step names are generic on purpose: the list is organisation data.
-- Org a1: b1 admin, b2 billing officer (Finance level), b3 PM of c1, b4 quantity surveyor, b5 quality manager, b6 storekeeper (a job role that
-- may not see billing steps), b7 foreman (field account). Org a2 (foreign): b0 admin.
-- Orders: 31, 32, 33 issued before any template; 34 a Draft, issued last; 35 closed; 36 has one step that is hidden from the billing officer.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   drop the `v_role not in ('Admin','Finance')` refusal ... '#3514 a project manager is refused' and the storekeeper line
--   drop `and w.org_id = v_org` ............................. '#3514 another organisation cannot reach the work order'
--   drop the WBS_HAS_STEPS test ............................. '#3514 an order whose steps have started is refused'
begin;
create extension if not exists pgtap;
select plan(30);

insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  ('31450000-0000-0000-0000-0000000000a1', 'ABT Org A', 'IDR', 'UTC', true),
  ('31450000-0000-0000-0000-0000000000a2', 'ABT Org B', 'IDR', 'UTC', true);
insert into auth.users (id, email) values
  ('31450000-0000-0000-0000-0000000000b0', 'abt-fadmin@example.com'),
  ('31450000-0000-0000-0000-0000000000b1', 'abt-admin@example.com'),
  ('31450000-0000-0000-0000-0000000000b2', 'abt-billing@example.com'),
  ('31450000-0000-0000-0000-0000000000b3', 'abt-pm@example.com'),
  ('31450000-0000-0000-0000-0000000000b4', 'abt-survey@example.com'),
  ('31450000-0000-0000-0000-0000000000b5', 'abt-quality@example.com'),
  ('31450000-0000-0000-0000-0000000000b6', 'abt-store@example.com'),
  ('31450000-0000-0000-0000-0000000000b7', 'abt-foreman@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('31450000-0000-0000-0000-0000000000b0', '31450000-0000-0000-0000-0000000000a2', 'ABT Foreign Admin', 'abt-fadmin@example.com', 'Admin', 'active', 'administrator'),
  ('31450000-0000-0000-0000-0000000000b1', '31450000-0000-0000-0000-0000000000a1', 'ABT Admin', 'abt-admin@example.com', 'Admin', 'active', 'administrator'),
  ('31450000-0000-0000-0000-0000000000b2', '31450000-0000-0000-0000-0000000000a1', 'ABT Billing Officer', 'abt-billing@example.com', 'Finance', 'active', 'billing_officer'),
  ('31450000-0000-0000-0000-0000000000b3', '31450000-0000-0000-0000-0000000000a1', 'ABT PM', 'abt-pm@example.com', 'Project Manager', 'active', 'project_manager'),
  ('31450000-0000-0000-0000-0000000000b4', '31450000-0000-0000-0000-0000000000a1', 'ABT Survey', 'abt-survey@example.com', 'Engineer', 'active', 'quantity_surveyor'),
  ('31450000-0000-0000-0000-0000000000b5', '31450000-0000-0000-0000-0000000000a1', 'ABT Quality', 'abt-quality@example.com', 'Project Manager', 'active', 'quality_manager'),
  ('31450000-0000-0000-0000-0000000000b6', '31450000-0000-0000-0000-0000000000a1', 'ABT Storekeeper', 'abt-store@example.com', 'Engineer', 'active', 'storekeeper'),
  ('31450000-0000-0000-0000-0000000000b7', '31450000-0000-0000-0000-0000000000a1', 'ABT Foreman', 'abt-foreman@example.com', 'Engineer', 'active', 'foreman');
insert into projects (id, org_id, name, status, currency, contract_value, tax_treatment, tax_amount, project_manager_id) values
  ('31450000-0000-0000-0000-0000000000c1', '31450000-0000-0000-0000-0000000000a1', 'ABT project', 'Ongoing Project', 'IDR', 90000000, 'exclusive', 0, '31450000-0000-0000-0000-0000000000b3');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('31450000-0000-0000-0000-000000000031', '31450000-0000-0000-0000-0000000000a1', '31450000-0000-0000-0000-0000000000c1', 'ABT order 31', 'Draft', 10000, 'exclusive', 0),
  ('31450000-0000-0000-0000-000000000032', '31450000-0000-0000-0000-0000000000a1', '31450000-0000-0000-0000-0000000000c1', 'ABT order 32', 'Draft', 10000, 'exclusive', 0),
  ('31450000-0000-0000-0000-000000000033', '31450000-0000-0000-0000-0000000000a1', '31450000-0000-0000-0000-0000000000c1', 'ABT order 33', 'Draft', 10000, 'exclusive', 0),
  ('31450000-0000-0000-0000-000000000034', '31450000-0000-0000-0000-0000000000a1', '31450000-0000-0000-0000-0000000000c1', 'ABT order 34', 'Draft', 10000, 'exclusive', 0),
  ('31450000-0000-0000-0000-000000000035', '31450000-0000-0000-0000-0000000000a1', '31450000-0000-0000-0000-0000000000c1', 'ABT order 35', 'Draft', 10000, 'exclusive', 0),
  ('31450000-0000-0000-0000-000000000036', '31450000-0000-0000-0000-0000000000a1', '31450000-0000-0000-0000-0000000000c1', 'ABT order 36', 'Draft', 10000, 'exclusive', 0);
-- No organisation default exists yet, so these are the orders a client issued before its first template.
update work_orders set status = 'Issued', issued_at = now() where org_id = '31450000-0000-0000-0000-0000000000a1' and id <> '31450000-0000-0000-0000-000000000034';
update work_orders set status = 'Closed' where id = '31450000-0000-0000-0000-000000000035';
insert into work_order_billing_steps (org_id, work_order_id, project_id, position, name, hidden_from_role_keys, started_on) values
  ('31450000-0000-0000-0000-0000000000a1', '31450000-0000-0000-0000-000000000036', '31450000-0000-0000-0000-0000000000c1', 1, 'Hidden step', '{billing_officer}', current_date);
insert into billing_step_templates (id, org_id, name, archived_at) values
  ('31450000-0000-0000-0000-0000000000d1', '31450000-0000-0000-0000-0000000000a1', 'ABT template', null),
  ('31450000-0000-0000-0000-0000000000d2', '31450000-0000-0000-0000-0000000000a1', 'ABT empty template', null),
  ('31450000-0000-0000-0000-0000000000d3', '31450000-0000-0000-0000-0000000000a1', 'ABT archived template', now()),
  ('31450000-0000-0000-0000-0000000000d4', '31450000-0000-0000-0000-0000000000a2', 'ABT foreign template', null);
insert into billing_step_template_steps (id, org_id, template_id, position, name, owner_role_key, hidden_from_role_keys, target_days, optional, claim_evidence_enabled) values
  ('31450000-0000-0000-0000-0000000000e1', '31450000-0000-0000-0000-0000000000a1', '31450000-0000-0000-0000-0000000000d1', 1, 'Survey', 'quantity_surveyor', '{}', 3, false, false),
  ('31450000-0000-0000-0000-0000000000e2', '31450000-0000-0000-0000-0000000000a1', '31450000-0000-0000-0000-0000000000d1', 2, 'Certified quantity', null, '{quality_manager}', 5, false, true),
  ('31450000-0000-0000-0000-0000000000e3', '31450000-0000-0000-0000-0000000000a1', '31450000-0000-0000-0000-0000000000d1', 3, 'Invoice pack', null, '{}', null, true, false),
  ('31450000-0000-0000-0000-0000000000e4', '31450000-0000-0000-0000-0000000000a1', '31450000-0000-0000-0000-0000000000d3', 1, 'Old step', null, '{}', null, false, false),
  ('31450000-0000-0000-0000-0000000000e5', '31450000-0000-0000-0000-0000000000a2', '31450000-0000-0000-0000-0000000000d4', 1, 'Foreign step', null, '{}', null, false, false);
insert into billing_step_template_documents (org_id, step_id, position, name, required) values
  ('31450000-0000-0000-0000-0000000000a1', '31450000-0000-0000-0000-0000000000e2', 1, 'Signed sheet', true),
  ('31450000-0000-0000-0000-0000000000a1', '31450000-0000-0000-0000-0000000000e2', 2, 'Photo', false);

create function pg_temp.as_user(p_user text) returns void language plpgsql as $$
begin
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', '{"sub":"31450000-0000-0000-0000-0000000000' || p_user || '","role":"authenticated"}', true);
end $$;
-- apply template p_tpl to order p_wo: 'ok <steps copied>', or sqlstate and the refusal code (the text before the colon)
create function pg_temp.apply(p_wo text, p_tpl text) returns text language plpgsql as $$
declare m text;
begin
  return 'ok ' || apply_billing_step_template_to_work_order(('31450000-0000-0000-0000-0000000000' || p_wo)::uuid, ('31450000-0000-0000-0000-0000000000' || p_tpl)::uuid);
exception when others then get stacked diagnostics m = message_text; return sqlstate || ' ' || split_part(m, ':', 1); end $$;
-- every copied value of an order's list, with its document slots, in order
create function pg_temp.shape(p_wo text) returns text language sql as $$
  select string_agg(concat_ws(':', s.position, s.name, coalesce(s.owner_role_key, '-'), coalesce(s.target_days::text, '-'), s.optional, s.claim_evidence_enabled,
                              array_to_string(s.hidden_from_role_keys, '+'), coalesce(s.started_on::text, '-'),
                              (select string_agg(d.position || '.' || d.name || '.' || d.required, '+' order by d.position)
                                 from work_order_billing_step_documents d where d.step_id = s.id)), ',' order by s.position)
    from work_order_billing_steps s where s.work_order_id = ('31450000-0000-0000-0000-0000000000' || p_wo)::uuid $$;
-- the whole rows, to prove that nothing changed
create function pg_temp.rows(p_wo text) returns text language sql as $$
  select string_agg(to_jsonb(s)::text, ',' order by s.position) from work_order_billing_steps s where s.work_order_id = ('31450000-0000-0000-0000-0000000000' || p_wo)::uuid $$;
create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'UTC')::date $$;

-- ── who may not ─────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user('b3');
select is(pg_temp.apply('31', 'd1'), '42501 WBS_APPLY_ROLE', '#3514 a project manager is refused');
select pg_temp.as_user('b4');
select is(pg_temp.apply('31', 'd1'), '42501 WBS_APPLY_ROLE', '#3514 a person who runs billing steps but does not administer templates is refused');
select pg_temp.as_user('b6');
select is(pg_temp.apply('31', 'd1'), '42501 WBS_APPLY_ROLE', '#3514 a role that may not see billing steps is refused');
select pg_temp.as_user('b7');
select is(pg_temp.apply('31', 'd1'), '42501 LIGHT_ACCOUNT', '#3514 a field account is refused');
select pg_temp.as_user('b0');
select is(pg_temp.apply('31', 'd1'), 'P0002 WBS_ORDER_NOT_FOUND', '#3514 another organisation cannot reach the work order');
select is(pg_temp.apply('31', 'd4'), 'P0002 WBS_ORDER_NOT_FOUND', '#3514 nor with its own template');
reset role;
select is(has_function_privilege('anon', 'public.apply_billing_step_template_to_work_order(uuid,uuid)', 'execute'), false, '#3514 a visitor who is not signed in cannot call it');
select is(has_function_privilege('authenticated', 'public.copy_billing_step_template_to_work_order(uuid,uuid,uuid,uuid)', 'execute'), false, '#3514 the copy itself, which checks no caller, is not callable by a signed-in person');

-- ── what cannot be applied, and where ───────────────────────────────────────────────────────────────────────
select pg_temp.as_user('b2');
select is(pg_temp.apply('31', 'd4'), 'P0002 WBS_TEMPLATE_NOT_FOUND', '#3514 another organisation''s template is not found');
select is(pg_temp.apply('31', 'd3'), 'P0002 WBS_TEMPLATE_NOT_FOUND', '#3514 an archived template is not found');
select is(pg_temp.apply('31', 'd2'), '22023 WBS_APPLY_EMPTY', '#3514 a template with no steps is refused');
select is(pg_temp.apply('34', 'd1'), '55000 WBS_NOT_ISSUED', '#3514 a Draft takes its steps when it is issued');
select is(pg_temp.apply('35', 'd1'), '55000 WBS_NOT_ISSUED', '#3514 a closed work order is refused');
select is((select count(*)::int from work_order_billing_steps where work_order_id = '31450000-0000-0000-0000-000000000036'), 0, '#3514 the billing officer does not see the step that is hidden from the role');
select is(pg_temp.apply('36', 'd1'), '55000 WBS_HAS_STEPS', '#3514 a hidden step still counts: the order has steps');
reset role;
select is((select count(*)::int from work_order_billing_steps where org_id = '31450000-0000-0000-0000-0000000000a1'), 1, '#3514 no refusal left a step behind');

-- ── the job: the billing officer applies the template ───────────────────────────────────────────────────────
select pg_temp.as_user('b2');
select is(pg_temp.apply('31', 'd1'), 'ok 3', '#3514 the billing officer applies the template to an order issued before it existed');
reset role;
select is(pg_temp.shape('31'), format('1:Survey:quantity_surveyor:3:f:f::%s,2:Certified quantity:-:5:f:t:quality_manager:-:1.Signed sheet.true+2.Photo.false,3:Invoice pack:-:-:t:f::-', pg_temp.today()),
  '#3514 the steps, their owners, targets, marks and document slots are copied, and only the first step is current');
select is((select count(*)::int from notifications where owner_id = '31450000-0000-0000-0000-0000000000b4' and title = 'A billing step is waiting for you'), 1, '#3514 the holder of the first step is told');
select is((select count(*)::int from audit_events where action = 'wo_billing_steps.apply_template' and org_id = '31450000-0000-0000-0000-0000000000a1'), 1, '#3514 the action is in the audit log once, and no refusal is');
select pg_temp.as_user('b1');
select is(pg_temp.apply('32', 'd1'), 'ok 3', '#3514 an Admin applies it to another order');

-- ── who reads the applied steps ─────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user('b5');
select is((select string_agg(position::text, ',' order by position) from work_order_billing_steps where work_order_id = '31450000-0000-0000-0000-000000000031'), '1,3', '#3514 a role the step is hidden from reads the other steps');
select pg_temp.as_user('b6');
select is((select string_agg(position::text, ',' order by position) from work_order_billing_steps where work_order_id = '31450000-0000-0000-0000-000000000031'), null, '#3514 a role that may not see billing steps reads none');
select pg_temp.as_user('b0');
select is((select string_agg(position::text, ',' order by position) from work_order_billing_steps where work_order_id = '31450000-0000-0000-0000-000000000031'), null, '#3514 another organisation reads none');

-- ── an order that has steps never changes ───────────────────────────────────────────────────────────────────
select pg_temp.as_user('b1');
select lives_ok(format('select complete_work_order_step(%L, %L)', (select id from work_order_billing_steps where work_order_id = '31450000-0000-0000-0000-000000000031' and position = 1), pg_temp.today()),
  '#3514 the first step is finished and the second one starts');
reset role;
select set_config('abt.before', pg_temp.rows('31'), true);
select pg_temp.as_user('b2');
select is(pg_temp.apply('31', 'd1'), '55000 WBS_HAS_STEPS', '#3514 an order whose steps have started is refused');
select is(pg_temp.apply('32', 'd1'), '55000 WBS_HAS_STEPS', '#3514 an order whose steps have only been copied is refused too');
reset role;
select is(pg_temp.rows('31'), current_setting('abt.before'), '#3514 the done step, the started step and the waiting step are as they were');

-- ── one copy rule: the issue trigger gives the same list ────────────────────────────────────────────────────
insert into org_billing_step_settings (org_id, default_template_id) values ('31450000-0000-0000-0000-0000000000a1', '31450000-0000-0000-0000-0000000000d1');
update work_orders set status = 'Issued', issued_at = now() where id = '31450000-0000-0000-0000-000000000034';
select is(pg_temp.shape('34'), pg_temp.shape('32'), '#3514 a work order takes the same list when it is issued as when the template is applied');
select is(pg_temp.shape('33'), null, '#3514 an order nobody applied a template to still has no steps');

select * from finish();
rollback;
