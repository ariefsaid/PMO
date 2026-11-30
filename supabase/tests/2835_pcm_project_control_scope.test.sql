-- 2835_pcm_project_control_scope.test.sql — the Project Control Manager acts on project-control steps on every project (migration 2835,
-- spec docs/specs/pcm-project-control-scope.spec.md). The project here is managed by someone else; the control manager:
--   (a) attaches to, names the person on, marks done and adds a work-order billing step;
--   (b) validates someone else's daily report, never their own;
--   (c) reads and sets the work order plan and reads plan against actual.
-- Refused: a Project Manager level member without the job role (another project's manager), a member of another organisation,
-- a field account, and a Project Manager right outside the three (entering a daily report on a project they do not manage).
-- BREAK THE RULE: the last section removes each 2835 arm in place (pg_temp.mutate) and the control manager is refused; then restores.
--   mut:pcm_wbs_step ... 'AC-PCM-006 without the 2835 arm the control manager is refused a step on a project they do not manage'
--   mut:pcm_wbs_add .... 'AC-PCM-006 without the 2835 arm the control manager is refused adding a step'
--   mut:pcm_dsr_validate 'AC-PCM-006 without the 2835 arm the control manager does not validate'
begin;
create extension if not exists pgtap;
select plan(28);

insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled, work_order_checklist_enabled) values
  ('28350000-0000-0000-0000-00000000000a', 'PCM Org',   'IDR', 'UTC', true, true),
  ('28350000-0000-0000-0000-00000000000b', 'PCM Other', 'IDR', 'UTC', true, true);
insert into auth.users (id, email)
select ('28350000-0000-0000-0000-0000000000' || k)::uuid, 'pcm-' || k || '@example.com'
  from unnest(array['a1','a2','a3','a4','a5','a6','a7','b1']) k;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('28350000-0000-0000-0000-0000000000a1', '28350000-0000-0000-0000-00000000000a', 'Admin',        'pcm-a1@example.com', 'Admin', 'active', null),
  ('28350000-0000-0000-0000-0000000000a2', '28350000-0000-0000-0000-00000000000a', 'Control',      'pcm-a2@example.com', 'Project Manager', 'active', 'project_control_manager'),
  ('28350000-0000-0000-0000-0000000000a3', '28350000-0000-0000-0000-00000000000a', 'Manager',      'pcm-a3@example.com', 'Project Manager', 'active', 'project_manager'),
  ('28350000-0000-0000-0000-0000000000a4', '28350000-0000-0000-0000-00000000000a', 'Engineer',     'pcm-a4@example.com', 'Engineer', 'active', null),
  ('28350000-0000-0000-0000-0000000000a5', '28350000-0000-0000-0000-00000000000a', 'Other PM',     'pcm-a5@example.com', 'Project Manager', 'active', 'project_manager'),
  ('28350000-0000-0000-0000-0000000000a6', '28350000-0000-0000-0000-00000000000a', 'Construction', 'pcm-a6@example.com', 'Project Manager', 'active', 'construction_manager'),
  ('28350000-0000-0000-0000-0000000000a7', '28350000-0000-0000-0000-00000000000a', 'Field',        'pcm-a7@example.com', 'Engineer', 'active', 'field_user'),
  ('28350000-0000-0000-0000-0000000000b1', '28350000-0000-0000-0000-00000000000b', 'Other control','pcm-b1@example.com', 'Project Manager', 'active', 'project_control_manager');
-- the project is managed by a3; the control manager (a2) manages nothing
insert into projects (id, org_id, name, status, currency, contract_value, tax_treatment, tax_amount, project_manager_id) values
  ('28350000-0000-0000-0000-0000000000c1', '28350000-0000-0000-0000-00000000000a', 'PCM project', 'Ongoing Project', 'IDR', 1000000, 'exclusive', 0, '28350000-0000-0000-0000-0000000000a3');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('28350000-0000-0000-0000-000000000031', '28350000-0000-0000-0000-00000000000a', '28350000-0000-0000-0000-0000000000c1', 'PCM WO', 'Issued', 10000, 'exclusive', 0);
insert into work_order_billing_steps (id, org_id, work_order_id, project_id, position, name, started_on) values
  ('28350000-0000-0000-0000-000000000041', '28350000-0000-0000-0000-00000000000a', '28350000-0000-0000-0000-000000000031', '28350000-0000-0000-0000-0000000000c1', 1, 'Measure', (now() at time zone 'UTC')::date),
  ('28350000-0000-0000-0000-000000000042', '28350000-0000-0000-0000-00000000000a', '28350000-0000-0000-0000-000000000031', '28350000-0000-0000-0000-0000000000c1', 2, 'Certify', null),
  ('28350000-0000-0000-0000-000000000043', '28350000-0000-0000-0000-00000000000a', '28350000-0000-0000-0000-000000000031', '28350000-0000-0000-0000-0000000000c1', 3, 'Invoice', null);
insert into project_documents (id, org_id, project_id, category, title, status, author_id, file_path) values
  ('28350000-0000-0000-0000-000000000f01', '28350000-0000-0000-0000-00000000000a', '28350000-0000-0000-0000-0000000000c1', 'Acceptance', 'PCM survey sheet', 'Approved',
   '28350000-0000-0000-0000-0000000000a4', '28350000-0000-0000-0000-00000000000a/28350000-0000-0000-0000-0000000000c1/28350000-0000-0000-0000-000000000f01/doc.pdf');
-- two submitted reports: one by the engineer, one by the control manager
insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, author_id, status) values
  ('28350000-0000-0000-0000-000000000051', '28350000-0000-0000-0000-00000000000a', '28350000-0000-0000-0000-0000000000c1',
   '28350000-0000-0000-0000-000000000031', current_date - 1, '28350000-0000-0000-0000-0000000000a4', 'submitted'),
  ('28350000-0000-0000-0000-000000000052', '28350000-0000-0000-0000-00000000000a', '28350000-0000-0000-0000-0000000000c1',
   '28350000-0000-0000-0000-000000000031', current_date - 2, '28350000-0000-0000-0000-0000000000a2', 'submitted');

-- run one statement as a user: 'ok', or the sqlstate and the refusal (the text before any colon)
create function pg_temp.err(p_user text, p_sql text) returns text language plpgsql as $$
declare m text;
begin
  perform set_config('request.jwt.claims', '{"sub":"28350000-0000-0000-0000-0000000000' || p_user || '","role":"authenticated"}', true);
  execute 'set local role authenticated';
  execute p_sql;
  execute 'reset role';
  return 'ok';
exception when others then
  get stacked diagnostics m = message_text;
  execute 'reset role';
  return sqlstate || ' ' || split_part(m, ':', 1);
end $$;
create function pg_temp.val(p_user text, p_sql text) returns text language plpgsql as $$
declare v text;
begin
  perform set_config('request.jwt.claims', '{"sub":"28350000-0000-0000-0000-0000000000' || p_user || '","role":"authenticated"}', true);
  execute 'set local role authenticated';
  execute p_sql into v;
  execute 'reset role';
  return v;
end $$;
create function pg_temp.mutate(p_sig text, p_from text, p_to text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_sig::regprocedure);
begin
  if position(p_from in v) = 0 then raise exception 'mutation target not in %: %', p_sig, p_from; end if;
  execute replace(v, p_from, p_to);
end $$;
create function pg_temp.today() returns text language sql as $$ select ((now() at time zone 'UTC')::date)::text $$;

-- ── (a) billing steps on a project the control manager does not manage ──────────────────────────────────────────────────────────
select is(pg_temp.err('a2', $$select attach_work_order_step_document('28350000-0000-0000-0000-000000000041', null, '28350000-0000-0000-0000-000000000f01')$$), 'ok',
  'AC-PCM-001 the control manager attaches a document to a billing step on a project they do not manage');
select is(pg_temp.err('a2', $$select assign_work_order_step('28350000-0000-0000-0000-000000000041', '28350000-0000-0000-0000-0000000000a1')$$), 'ok',
  'AC-PCM-001 the control manager names the person on the step');
select is(pg_temp.err('a2', format('select complete_work_order_step(%L, %L)', '28350000-0000-0000-0000-000000000041', pg_temp.today())), 'ok',
  'AC-PCM-001 the control manager marks the step done');
select is((select done_by::text from work_order_billing_steps where id = '28350000-0000-0000-0000-000000000041'), '28350000-0000-0000-0000-0000000000a2',
  'AC-PCM-001 the step records the control manager as the person who finished it');
select is(pg_temp.err('a2', $$select add_work_order_step('28350000-0000-0000-0000-000000000031', 2, '{"name":"Control check"}'::jsonb)$$), 'ok',
  'AC-PCM-001 the control manager adds a step to the checklist');
select is(pg_temp.err('a5', format('select complete_work_order_step(%L, %L)', '28350000-0000-0000-0000-000000000042', pg_temp.today())), '42501 WBS_NOT_PM',
  'AC-PCM-004 another project''s manager (no control job role) is still refused the step');
select is(pg_temp.err('a5', $$select add_work_order_step('28350000-0000-0000-0000-000000000031', 3, '{"name":"Not his"}'::jsonb)$$), '42501 WBS_STEP_ADD_PM',
  'AC-PCM-004 and is still refused adding a step');
select is(pg_temp.err('a6', format('select complete_work_order_step(%L, %L)', '28350000-0000-0000-0000-000000000042', pg_temp.today())), '42501 WBS_NOT_YOURS',
  'AC-PCM-004 a Construction Manager at the same access level is refused');
select is(pg_temp.err('b1', format('select complete_work_order_step(%L, %L)', '28350000-0000-0000-0000-000000000042', pg_temp.today())), 'P0002 WBS_NOT_FOUND',
  'AC-PCM-005 another organisation''s control manager is refused');
select is(pg_temp.err('a7', format('select complete_work_order_step(%L, %L)', '28350000-0000-0000-0000-000000000042', pg_temp.today())), '42501 LIGHT_ACCOUNT',
  'AC-PCM-005 a field account is refused');

-- ── (b) daily-report validation (the gate is passed when the next refusal is the missing paper-form photo) ──────────────────────
select is(pg_temp.err('a2', $$select dsr_validate('28350000-0000-0000-0000-000000000051')$$), '23514 a photo of the paper form is required to validate',
  'AC-PCM-002 the control manager validates someone else''s report on a project they do not manage');
select is(pg_temp.err('a2', $$select dsr_validate('28350000-0000-0000-0000-000000000052')$$), '42501 the author of a report cannot validate it',
  'AC-PCM-002 the control manager never validates their own report');
select is(pg_temp.err('a2', $$select dsr_return('28350000-0000-0000-0000-000000000052', 'redo')$$), '42501 you cannot return this report',
  'AC-PCM-002 nor returns their own report');
select is(pg_temp.err('a5', $$select dsr_validate('28350000-0000-0000-0000-000000000051')$$), '42501 you cannot validate site reports on this project',
  'AC-PCM-004 another project''s manager (no control job role) still does not validate');
select is(pg_temp.err('b1', $$select dsr_validate('28350000-0000-0000-0000-000000000051')$$), 'P0002 report not found',
  'AC-PCM-005 another organisation''s control manager does not validate');
select is(pg_temp.err('a7', $$select dsr_validate('28350000-0000-0000-0000-000000000051')$$), '42501 LIGHT_ACCOUNT',
  'AC-PCM-005 a field account does not validate');

-- ── (c) plan against actual ──────────────────────────────────────────────────────────────────────────────────────────────────────
select is(pg_temp.val('a2', $$select set_work_order_plan('28350000-0000-0000-0000-0000000000c1', '28350000-0000-0000-0000-000000000031',
  '[{"kind":"direct_budget","value":"5000"}]'::jsonb)::text$$), '1', 'AC-PCM-003 the control manager sets the work order plan on a project they do not manage');
select is(pg_temp.val('a2', $$select count(*)::text from work_order_plan_lines where work_order_id = '28350000-0000-0000-0000-000000000031'$$), '1',
  'AC-PCM-003 the control manager reads the plan');
select is(pg_temp.err('a2', $$select * from work_order_cost_amounts('28350000-0000-0000-0000-0000000000c1')$$), 'ok',
  'AC-PCM-003 the control manager reads plan against actual (the cost amounts)');
select is(pg_temp.err('a4', $$select set_work_order_plan('28350000-0000-0000-0000-0000000000c1', '28350000-0000-0000-0000-000000000031',
  '[{"kind":"direct_budget","value":"1"}]'::jsonb)$$), '42501 not authorized', 'AC-PCM-004 a member without the job role or a plan level is refused the plan');
select is(pg_temp.err('b1', $$select set_work_order_plan('28350000-0000-0000-0000-0000000000c1', '28350000-0000-0000-0000-000000000031',
  '[{"kind":"direct_budget","value":"1"}]'::jsonb)$$), 'P0002 work order not found', 'AC-PCM-005 another organisation''s control manager is refused the plan');
select is(pg_temp.val('b1', $$select count(*)::text from work_order_plan_lines where work_order_id = '28350000-0000-0000-0000-000000000031'$$), '0',
  'AC-PCM-005 and reads none of it');

-- ── no other Project Manager right widens ────────────────────────────────────────────────────────────────────────────────────────
select is(pg_temp.val('a2', $$select dsr_may_enter('28350000-0000-0000-0000-0000000000c1')::text$$), 'false',
  'AC-PCM-004 the control manager does not gain a project manager''s own-project right (entering a daily report)');

-- ── performance: the control manager's plan read plans the role tests once per query ────────────────────────────────────────────
create function pg_temp.plan_as(p_user text, p_sql text) returns text language plpgsql as $$
declare r record; v text := '';
begin
  perform set_config('request.jwt.claims', '{"sub":"28350000-0000-0000-0000-0000000000' || p_user || '","role":"authenticated"}', true);
  execute 'set local role authenticated';
  for r in execute 'explain (costs off) ' || p_sql loop v := v || r."QUERY PLAN" || E'\n'; end loop;
  execute 'reset role';
  return v;
end $$;
select ok((select p ~ 'InitPlan' and p !~ 'actor_holds_job_role\(' and p !~ 'auth_role\(' from pg_temp.plan_as('a2', 'select * from work_order_plan_lines') p),
  'AC-PCM-007 the plan-line read runs its role tests once per query (InitPlan), never per row');

-- ── break the rule: each 2835 arm removed, the control manager is refused; restored, they act again ──────────────────────────────
create temp table saved_defs as
  select x.sig, pg_get_functiondef(x.sig::regprocedure) as def
    from unnest(array['public.lock_wo_billing_step(uuid)', 'public.add_work_order_step(uuid,integer,jsonb)', 'public.dsr_may_validate(uuid)']) x(sig);
select pg_temp.mutate('public.lock_wo_billing_step(uuid)', 'and not public.actor_holds_job_role(''project_control_manager'')', 'and true');
select is(pg_temp.err('a2', format('select complete_work_order_step(%L, %L)', '28350000-0000-0000-0000-000000000042', pg_temp.today())), '42501 WBS_NOT_PM',
  'AC-PCM-006 without the 2835 arm the control manager is refused a step on a project they do not manage');
select pg_temp.mutate('public.add_work_order_step(uuid,integer,jsonb)', 'and not public.actor_holds_job_role(''project_control_manager'')', 'and true');
select is(pg_temp.err('a2', $$select add_work_order_step('28350000-0000-0000-0000-000000000031', 3, '{"name":"Mutated"}'::jsonb)$$), '42501 WBS_STEP_ADD_PM',
  'AC-PCM-006 without the 2835 arm the control manager is refused adding a step');
select pg_temp.mutate('public.dsr_may_validate(uuid)', 'or (select public.actor_holds_job_role(''project_control_manager''))', 'or false');
-- the role-setting default (2825) also admits a held control manager through the capability arm; remove it too so the refusal is tested
select pg_temp.mutate('public.dsr_may_validate(uuid)', 'or public.actor_has_role_capability(''daily_report_validate'')', 'or false');
select is(pg_temp.err('a2', $$select dsr_validate('28350000-0000-0000-0000-000000000051')$$), '42501 you cannot validate site reports on this project',
  'AC-PCM-006 without the 2835 arm the control manager does not validate');
do $$ declare d text; begin for d in select def from saved_defs loop execute d; end loop; end $$;
select is(pg_temp.err('a2', format('select complete_work_order_step(%L, %L)', '28350000-0000-0000-0000-000000000042', pg_temp.today())), 'ok',
  'AC-PCM-006 restored, the control manager marks the next step done');
select * from finish();
rollback;
