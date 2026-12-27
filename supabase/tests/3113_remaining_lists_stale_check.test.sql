-- 3113_remaining_lists_stale_check.test.sql (#3797). Migration under test: 3113_remaining_lists_stale_check.sql.
-- Ten functions replace a whole saved list. Each refuses a copy that is older than the saved list (SAV02), keeps the saved list,
-- still accepts the current copy, and still accepts a caller that sends no opened copy (OD-SAV-1). An opened list that was empty
-- is a real copy and is checked too. set_work_order_plan writes only the figures it is sent: that is proved at the end.
begin;
create extension if not exists pgtap;
select plan(80);

insert into organizations (id, name, default_currency, default_timezone, hide_prices_from_requesters) values ('31130000-0000-0000-0000-000000000001', 'Rest Org', 'IDR', 'UTC', true);
insert into org_plans (org_id, plan_id) values ('31130000-0000-0000-0000-000000000001', 'enterprise');
insert into org_features (org_id, feature_key, enabled) values ('31130000-0000-0000-0000-000000000001', 'procurement', true) on conflict do nothing;
insert into auth.users (id, email) values
  ('31130000-0000-0000-0000-0000000000a1', 'rl-admin1@example.invalid'), ('31130000-0000-0000-0000-0000000000a2', 'rl-admin2@example.invalid'),
  ('31130000-0000-0000-0000-0000000000f1', 'rl-fin1@example.invalid'), ('31130000-0000-0000-0000-0000000000f2', 'rl-fin2@example.invalid'),
  ('31130000-0000-0000-0000-0000000000b1', 'rl-pm@example.invalid'), ('31130000-0000-0000-0000-0000000000e1', 'rl-eng@example.invalid');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('31130000-0000-0000-0000-0000000000a1', '31130000-0000-0000-0000-000000000001', 'RL Admin1', 'rl-admin1@example.invalid', 'Admin', 'active'),
  ('31130000-0000-0000-0000-0000000000a2', '31130000-0000-0000-0000-000000000001', 'RL Admin2', 'rl-admin2@example.invalid', 'Admin', 'active'),
  ('31130000-0000-0000-0000-0000000000f1', '31130000-0000-0000-0000-000000000001', 'RL Fin1', 'rl-fin1@example.invalid', 'Finance', 'active'),
  ('31130000-0000-0000-0000-0000000000f2', '31130000-0000-0000-0000-000000000001', 'RL Fin2', 'rl-fin2@example.invalid', 'Finance', 'active'),
  ('31130000-0000-0000-0000-0000000000b1', '31130000-0000-0000-0000-000000000001', 'RL PM', 'rl-pm@example.invalid', 'Project Manager', 'active'),
  ('31130000-0000-0000-0000-0000000000e1', '31130000-0000-0000-0000-000000000001', 'RL Eng', 'rl-eng@example.invalid', 'Engineer', 'active');
insert into projects (id, org_id, name, status, start_date, end_date, project_manager_id) values
  ('31130000-0000-0000-0000-0000000000c1', '31130000-0000-0000-0000-000000000001', 'RL P1', 'Ongoing Project', '2027-01-01', '2028-12-31', '31130000-0000-0000-0000-0000000000b1'),
  ('31130000-0000-0000-0000-0000000000c2', '31130000-0000-0000-0000-000000000001', 'RL P2', 'Ongoing Project', '2027-01-01', '2028-12-31', null);
insert into companies (id, org_id, name, type) values ('31130000-0000-0000-0000-0000000000d1', '31130000-0000-0000-0000-000000000001', 'RL Vendor', 'Vendor');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('31130000-0000-0000-0000-0000000000e2', '31130000-0000-0000-0000-000000000001', '31130000-0000-0000-0000-0000000000c1', 'RL WO', 'Issued', 100000, 'exclusive', 0);
-- the request for a quantity change: C 1000, assessed 1040, forecast 1100
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate, earning_basis) values
  ('31130000-0000-0000-0000-0000000000f9', '31130000-0000-0000-0000-000000000001', '31130000-0000-0000-0000-0000000000c1', 'EXC', 'Excavation', 'm3', 1000, 50000, 'unit_rate');
insert into work_order_lines (org_id, work_order_id, boq_item_id, quantity) values ('31130000-0000-0000-0000-000000000001', '31130000-0000-0000-0000-0000000000e2', '31130000-0000-0000-0000-0000000000f9', 600);
insert into project_progress_entries (id, org_id, project_id, month, pct_complete) values ('31130000-0000-0000-0000-000000000d01', '31130000-0000-0000-0000-000000000001', '31130000-0000-0000-0000-0000000000c1', '2026-02-01', 50);
insert into progress_assessment_quantities (org_id, entry_id, boq_item_id, quantity_to_date) values ('31130000-0000-0000-0000-000000000001', '31130000-0000-0000-0000-000000000d01', '31130000-0000-0000-0000-0000000000f9', 1040);
insert into quantity_forecasts (org_id, boq_item_id, quantity) values ('31130000-0000-0000-0000-000000000001', '31130000-0000-0000-0000-0000000000f9', 1100);
-- a material request
insert into stock_units (id, org_id, code, name) values ('31130000-0000-0000-0000-000000003301', '31130000-0000-0000-0000-000000000001', 'KG', 'Kilogram');
insert into stock_items (id, org_id, code, name, unit_id) values ('31130000-0000-0000-0000-000000003311', '31130000-0000-0000-0000-000000000001', 'ROD', 'Rod', '31130000-0000-0000-0000-000000003301');
-- an equipment plan
insert into org_equipment_plan_settings (org_id, enabled) values ('31130000-0000-0000-0000-000000000001', true);
-- a budget
insert into budget_versions (id, org_id, project_id, version, name, status, budget_mode) values
  ('31130000-0000-0000-0000-0000000000b9', '31130000-0000-0000-0000-000000000001', '31130000-0000-0000-0000-0000000000c1', 1, 'RL Draft 1', 'Draft', 'whole_project'),
  ('31130000-0000-0000-0000-0000000000ba', '31130000-0000-0000-0000-000000000001', '31130000-0000-0000-0000-0000000000c2', 1, 'RL Draft 2', 'Draft', 'whole_project');
insert into budget_line_items (org_id, budget_version_id, category, description, budgeted_amount, actual_amount) values
  ('31130000-0000-0000-0000-000000000001', '31130000-0000-0000-0000-0000000000b9', 'Labor', 'Team', 100.00, 0),
  ('31130000-0000-0000-0000-000000000001', '31130000-0000-0000-0000-0000000000ba', 'Labor', 'Team', 100.00, 0);

create function pg_temp.act_as(p text) returns void language sql as $f$ select set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true) $f$;
create temp table s (k text primary key, v text);
grant all on s to authenticated;
create function pg_temp.g(p text) returns text language sql as $f$ select v from s where k = p $f$;
-- reads that ignore row security, so a test can see what the saved list is
create function pg_temp.q(p text) returns text language plpgsql security definer as $f$ declare r text; begin execute p into r; return r; end $f$;
create function pg_temp.ids(p text) returns uuid[] language plpgsql security definer as $f$ declare r uuid[]; begin execute p into r; return r; end $f$;
create function pg_temp.line(p_id uuid, p_extra jsonb default '{}') returns jsonb language sql as $f$
  select jsonb_build_object('id', p_id, 'description', 'Excavator', 'quantity', 2, 'rate', 1000,
    'vendor_id', '31130000-0000-0000-0000-0000000000d1', 'date_from', '2026-03-05', 'date_to', '2026-03-20') || p_extra $f$;
create function pg_temp.dist(p_version uuid, p_a text, p_b text, p_expected timestamptz default null) returns void language sql as $f$
  select public.save_budget_distribution(p_version, 'percent_by_year', jsonb_build_object('FY27', p_a, 'FY28', p_b),
    '{"projectStart":"2027-01-01","projectEnd":"2028-12-31","years":[{"name":"FY27","start":"2027-01-01","end":"2027-12-31"},{"name":"FY28","start":"2028-01-01","end":"2028-12-31"}]}'::jsonb,
    jsonb_build_array(jsonb_build_object('category','Labor','fiscal_year','FY27','ordinal',0,'amount',to_char(p_a::numeric,'FM999990.00'),'method','percent_by_year','is_override',false),
                      jsonb_build_object('category','Labor','fiscal_year','FY28','ordinal',1,'amount',to_char(p_b::numeric,'FM999990.00'),'method','percent_by_year','is_override',false)),
    '{}'::jsonb, p_expected) $f$;
grant execute on function pg_temp.act_as(text), pg_temp.g(text), pg_temp.q(text), pg_temp.ids(text), pg_temp.line(uuid, jsonb), pg_temp.dist(uuid, text, text, timestamptz) to authenticated;

set local role authenticated;

-- the five simple lists (a list of ids is the version)

-- approval chain
select pg_temp.act_as('31130000-0000-0000-0000-0000000000a2');
insert into s select 'approval chain opened empty', coalesce(pg_temp.ids('select array_agg(id) from approval_chain_steps where org_id = ''31130000-0000-0000-0000-000000000001'''), '{}')::text;
select mrq_set_chain('[{"role":"Admin","label":"One"}]'::jsonb);
select pg_temp.act_as('31130000-0000-0000-0000-0000000000a1');
select throws_ok($q$select mrq_set_chain('[{"role":"Admin","label":"Three"}]'::jsonb, p_expected_step_ids => pg_temp.g('approval chain opened empty')::uuid[])$q$, 'SAV02', null, 'approval chain: a list opened empty is still checked, so a colleague''s first save is not erased');
select is((pg_temp.q('select count(*) from approval_chain_steps where org_id = ''31130000-0000-0000-0000-000000000001'''))::int, 1, 'approval chain: the colleague''s first save is still there');
insert into s select 'approval chain opened', pg_temp.ids('select array_agg(id) from approval_chain_steps where org_id = ''31130000-0000-0000-0000-000000000001''')::text;
select pg_temp.act_as('31130000-0000-0000-0000-0000000000a2');
select mrq_set_chain('[{"role":"Admin","label":"One"},{"role":"Finance","label":"Two"}]'::jsonb);
select pg_temp.act_as('31130000-0000-0000-0000-0000000000a1');
select throws_ok($q$select mrq_set_chain('[{"role":"Admin","label":"Three"}]'::jsonb, p_expected_step_ids => pg_temp.g('approval chain opened')::uuid[])$q$, 'SAV02', null, 'approval chain: a save from the older copy is refused');
select is((pg_temp.q('select count(*) from approval_chain_steps where org_id = ''31130000-0000-0000-0000-000000000001'''))::int, 2, 'approval chain: the colleague''s lines are still there');
select lives_ok($q$select mrq_set_chain('[{"role":"Admin","label":"Three"}]'::jsonb, p_expected_step_ids => pg_temp.ids('select array_agg(id) from approval_chain_steps where org_id = ''31130000-0000-0000-0000-000000000001'''))$q$, 'approval chain: a save from the current copy works');
select is((pg_temp.q('select count(*) from approval_chain_steps where org_id = ''31130000-0000-0000-0000-000000000001'''))::int, 1, 'approval chain: and replaces the list');
select lives_ok($q$select mrq_set_chain('[{"role":"Admin","label":"One"}]'::jsonb)$q$, 'approval chain: a caller that sends no opened copy is not checked');

-- billing step template
select pg_temp.act_as('31130000-0000-0000-0000-0000000000f2');
insert into s select 'tpl', save_billing_step_template(null, 'Tpl', '[]'::jsonb)::text;
insert into s select 'billing step template opened empty', coalesce(pg_temp.ids('select array_agg(id) from billing_step_template_steps where template_id = (select v::uuid from s where k = ''tpl'')'), '{}')::text;
select save_billing_step_template((select v::uuid from s where k = 'tpl'), 'Tpl', '[{"name":"S1"}]'::jsonb);
select pg_temp.act_as('31130000-0000-0000-0000-0000000000f1');
select throws_ok($q$select save_billing_step_template((select v::uuid from s where k = 'tpl'), 'Tpl', '[{"name":"S3"}]'::jsonb, p_expected_step_ids => pg_temp.g('billing step template opened empty')::uuid[])$q$, 'SAV02', null, 'billing step template: a list opened empty is still checked, so a colleague''s first save is not erased');
select is((pg_temp.q('select count(*) from billing_step_template_steps where template_id = (select v::uuid from s where k = ''tpl'')'))::int, 1, 'billing step template: the colleague''s first save is still there');
insert into s select 'billing step template opened', pg_temp.ids('select array_agg(id) from billing_step_template_steps where template_id = (select v::uuid from s where k = ''tpl'')')::text;
select pg_temp.act_as('31130000-0000-0000-0000-0000000000f2');
select save_billing_step_template((select v::uuid from s where k = 'tpl'), 'Tpl', '[{"name":"S1"},{"name":"S2"}]'::jsonb);
select pg_temp.act_as('31130000-0000-0000-0000-0000000000f1');
select throws_ok($q$select save_billing_step_template((select v::uuid from s where k = 'tpl'), 'Tpl', '[{"name":"S3"}]'::jsonb, p_expected_step_ids => pg_temp.g('billing step template opened')::uuid[])$q$, 'SAV02', null, 'billing step template: a save from the older copy is refused');
select is((pg_temp.q('select count(*) from billing_step_template_steps where template_id = (select v::uuid from s where k = ''tpl'')'))::int, 2, 'billing step template: the colleague''s lines are still there');
select lives_ok($q$select save_billing_step_template((select v::uuid from s where k = 'tpl'), 'Tpl', '[{"name":"S3"}]'::jsonb, p_expected_step_ids => pg_temp.ids('select array_agg(id) from billing_step_template_steps where template_id = (select v::uuid from s where k = ''tpl'')'))$q$, 'billing step template: a save from the current copy works');
select is((pg_temp.q('select count(*) from billing_step_template_steps where template_id = (select v::uuid from s where k = ''tpl'')'))::int, 1, 'billing step template: and replaces the list');
select lives_ok($q$select save_billing_step_template((select v::uuid from s where k = 'tpl'), 'Tpl', '[{"name":"S1"}]'::jsonb)$q$, 'billing step template: a caller that sends no opened copy is not checked');

-- billing stages
select pg_temp.act_as('31130000-0000-0000-0000-0000000000f2');
insert into s select 'billing stages opened empty', coalesce(pg_temp.ids('select array_agg(id) from billing_stage_templates where project_id = ''31130000-0000-0000-0000-0000000000c1'''), '{}')::text;
select set_billing_stage_template('31130000-0000-0000-0000-0000000000c1', '[{"name":"A","documents":[]}]'::jsonb);
select pg_temp.act_as('31130000-0000-0000-0000-0000000000f1');
select throws_ok($q$select set_billing_stage_template('31130000-0000-0000-0000-0000000000c1', '[{"name":"C","documents":[]}]'::jsonb, p_expected_stage_ids => pg_temp.g('billing stages opened empty')::uuid[])$q$, 'SAV02', null, 'billing stages: a list opened empty is still checked, so a colleague''s first save is not erased');
select is((pg_temp.q('select count(*) from billing_stage_templates where project_id = ''31130000-0000-0000-0000-0000000000c1'''))::int, 1, 'billing stages: the colleague''s first save is still there');
insert into s select 'billing stages opened', pg_temp.ids('select array_agg(id) from billing_stage_templates where project_id = ''31130000-0000-0000-0000-0000000000c1''')::text;
select pg_temp.act_as('31130000-0000-0000-0000-0000000000f2');
select set_billing_stage_template('31130000-0000-0000-0000-0000000000c1', '[{"name":"A","documents":[]},{"name":"B","documents":[]}]'::jsonb);
select pg_temp.act_as('31130000-0000-0000-0000-0000000000f1');
select throws_ok($q$select set_billing_stage_template('31130000-0000-0000-0000-0000000000c1', '[{"name":"C","documents":[]}]'::jsonb, p_expected_stage_ids => pg_temp.g('billing stages opened')::uuid[])$q$, 'SAV02', null, 'billing stages: a save from the older copy is refused');
select is((pg_temp.q('select count(*) from billing_stage_templates where project_id = ''31130000-0000-0000-0000-0000000000c1'''))::int, 2, 'billing stages: the colleague''s lines are still there');
select lives_ok($q$select set_billing_stage_template('31130000-0000-0000-0000-0000000000c1', '[{"name":"C","documents":[]}]'::jsonb, p_expected_stage_ids => pg_temp.ids('select array_agg(id) from billing_stage_templates where project_id = ''31130000-0000-0000-0000-0000000000c1'''))$q$, 'billing stages: a save from the current copy works');
select is((pg_temp.q('select count(*) from billing_stage_templates where project_id = ''31130000-0000-0000-0000-0000000000c1'''))::int, 1, 'billing stages: and replaces the list');
select lives_ok($q$select set_billing_stage_template('31130000-0000-0000-0000-0000000000c1', '[{"name":"A","documents":[]}]'::jsonb)$q$, 'billing stages: a caller that sends no opened copy is not checked');

-- close-out checklist
select pg_temp.act_as('31130000-0000-0000-0000-0000000000a2');
insert into s select 'close-out checklist opened empty', coalesce(pg_temp.ids('select array_agg(id) from closeout_checklist_templates where org_id = ''31130000-0000-0000-0000-000000000001'''), '{}')::text;
select set_closeout_checklist('[{"name":"Item one"}]'::jsonb);
select pg_temp.act_as('31130000-0000-0000-0000-0000000000a1');
select throws_ok($q$select set_closeout_checklist('[{"name":"Item three"}]'::jsonb, p_expected_item_ids => pg_temp.g('close-out checklist opened empty')::uuid[])$q$, 'SAV02', null, 'close-out checklist: a list opened empty is still checked, so a colleague''s first save is not erased');
select is((pg_temp.q('select count(*) from closeout_checklist_templates where org_id = ''31130000-0000-0000-0000-000000000001'''))::int, 1, 'close-out checklist: the colleague''s first save is still there');
insert into s select 'close-out checklist opened', pg_temp.ids('select array_agg(id) from closeout_checklist_templates where org_id = ''31130000-0000-0000-0000-000000000001''')::text;
select pg_temp.act_as('31130000-0000-0000-0000-0000000000a2');
select set_closeout_checklist('[{"name":"Item one"},{"name":"Item two"}]'::jsonb);
select pg_temp.act_as('31130000-0000-0000-0000-0000000000a1');
select throws_ok($q$select set_closeout_checklist('[{"name":"Item three"}]'::jsonb, p_expected_item_ids => pg_temp.g('close-out checklist opened')::uuid[])$q$, 'SAV02', null, 'close-out checklist: a save from the older copy is refused');
select is((pg_temp.q('select count(*) from closeout_checklist_templates where org_id = ''31130000-0000-0000-0000-000000000001'''))::int, 2, 'close-out checklist: the colleague''s lines are still there');
select lives_ok($q$select set_closeout_checklist('[{"name":"Item three"}]'::jsonb, p_expected_item_ids => pg_temp.ids('select array_agg(id) from closeout_checklist_templates where org_id = ''31130000-0000-0000-0000-000000000001'''))$q$, 'close-out checklist: a save from the current copy works');
select is((pg_temp.q('select count(*) from closeout_checklist_templates where org_id = ''31130000-0000-0000-0000-000000000001'''))::int, 1, 'close-out checklist: and replaces the list');
select lives_ok($q$select set_closeout_checklist('[{"name":"Item one"}]'::jsonb)$q$, 'close-out checklist: a caller that sends no opened copy is not checked');

-- site checkpoints
select pg_temp.act_as('31130000-0000-0000-0000-0000000000a2');
insert into s select 'site checkpoints opened empty', coalesce(pg_temp.ids('select array_agg(id) from site_checkpoint_templates where org_id = ''31130000-0000-0000-0000-000000000001'''), '{}')::text;
select set_site_checkpoint_list('[{"name":"A","due_time":"06:00"}]'::jsonb);
select pg_temp.act_as('31130000-0000-0000-0000-0000000000a1');
select throws_ok($q$select set_site_checkpoint_list('[{"name":"C","due_time":"08:00"}]'::jsonb, p_expected_item_ids => pg_temp.g('site checkpoints opened empty')::uuid[])$q$, 'SAV02', null, 'site checkpoints: a list opened empty is still checked, so a colleague''s first save is not erased');
select is((pg_temp.q('select count(*) from site_checkpoint_templates where org_id = ''31130000-0000-0000-0000-000000000001'''))::int, 1, 'site checkpoints: the colleague''s first save is still there');
insert into s select 'site checkpoints opened', pg_temp.ids('select array_agg(id) from site_checkpoint_templates where org_id = ''31130000-0000-0000-0000-000000000001''')::text;
select pg_temp.act_as('31130000-0000-0000-0000-0000000000a2');
select set_site_checkpoint_list('[{"name":"A","due_time":"06:00"},{"name":"B","due_time":"07:00"}]'::jsonb);
select pg_temp.act_as('31130000-0000-0000-0000-0000000000a1');
select throws_ok($q$select set_site_checkpoint_list('[{"name":"C","due_time":"08:00"}]'::jsonb, p_expected_item_ids => pg_temp.g('site checkpoints opened')::uuid[])$q$, 'SAV02', null, 'site checkpoints: a save from the older copy is refused');
select is((pg_temp.q('select count(*) from site_checkpoint_templates where org_id = ''31130000-0000-0000-0000-000000000001'''))::int, 2, 'site checkpoints: the colleague''s lines are still there');
select lives_ok($q$select set_site_checkpoint_list('[{"name":"C","due_time":"08:00"}]'::jsonb, p_expected_item_ids => pg_temp.ids('select array_agg(id) from site_checkpoint_templates where org_id = ''31130000-0000-0000-0000-000000000001'''))$q$, 'site checkpoints: a save from the current copy works');
select is((pg_temp.q('select count(*) from site_checkpoint_templates where org_id = ''31130000-0000-0000-0000-000000000001'''))::int, 1, 'site checkpoints: and replaces the list');
select lives_ok($q$select set_site_checkpoint_list('[{"name":"A","due_time":"06:00"}]'::jsonb)$q$, 'site checkpoints: a caller that sends no opened copy is not checked');

-- the billing terms call the stage list with the same check
select pg_temp.act_as('31130000-0000-0000-0000-0000000000f1');
insert into s select 'terms opened', pg_temp.ids('select array_agg(id) from billing_stage_templates where project_id = ''31130000-0000-0000-0000-0000000000c1''')::text;
select pg_temp.act_as('31130000-0000-0000-0000-0000000000f2');
select set_billing_stage_template('31130000-0000-0000-0000-0000000000c1', '[{"name":"X","documents":[]},{"name":"Y","documents":[]}]'::jsonb);
select pg_temp.act_as('31130000-0000-0000-0000-0000000000f1');
select throws_ok($q$select set_project_billing_terms('31130000-0000-0000-0000-0000000000c1', '[{"name":"Z","documents":[]}]'::jsonb, 20, 4, 5, p_expected_stage_ids => pg_temp.g('terms opened')::uuid[])$q$, 'SAV02', null, 'billing terms: a save from the older stage list is refused');
select is(pg_temp.q('select count(*) from billing_stage_templates where project_id = ''31130000-0000-0000-0000-0000000000c1''')::int, 2, 'billing terms: the colleague''s stages are still there');
select lives_ok($q$select set_project_billing_terms('31130000-0000-0000-0000-0000000000c1', '[{"name":"Z","documents":[]}]'::jsonb, 20, 4, 5, p_expected_stage_ids => pg_temp.ids('select array_agg(id) from billing_stage_templates where project_id = ''31130000-0000-0000-0000-0000000000c1'''))$q$, 'billing terms: a save from the current stage list works');
select is(pg_temp.q('select count(*) from billing_stage_templates where project_id = ''31130000-0000-0000-0000-0000000000c1''')::int, 1, 'billing terms: and replaces the stages');
select lives_ok($q$select set_project_billing_terms('31130000-0000-0000-0000-0000000000c1', '[{"name":"Z","documents":[]}]'::jsonb, 20, 4, 5)$q$, 'billing terms: a caller that sends no opened copy is not checked');

-- quantity change request: the line ids are the version
select pg_temp.act_as('31130000-0000-0000-0000-0000000000b1');
insert into s select 'qcr', qcr_raise('31130000-0000-0000-0000-0000000000e2', null, '[{"boq_item_id":"31130000-0000-0000-0000-0000000000f9","requested_quantity":1100,"reason":"more"}]'::jsonb)::text;
insert into s select 'qcr opened', pg_temp.ids('select array_agg(id) from quantity_change_request_lines where request_id = ''' || pg_temp.g('qcr') || '''')::text;
select pg_temp.act_as('31130000-0000-0000-0000-0000000000a1');
select qcr_update_draft(pg_temp.g('qcr')::uuid, '[{"boq_item_id":"31130000-0000-0000-0000-0000000000f9","requested_quantity":1120,"reason":"colleague"}]'::jsonb, null);
select pg_temp.act_as('31130000-0000-0000-0000-0000000000b1');
select throws_ok($q$select qcr_update_draft(pg_temp.g('qcr')::uuid, '[{"boq_item_id":"31130000-0000-0000-0000-0000000000f9","requested_quantity":1130,"reason":"older"}]'::jsonb, null, p_expected_line_ids => pg_temp.g('qcr opened')::uuid[])$q$, 'SAV02', null, 'quantity change: a save from the older copy is refused');
select is(pg_temp.q('select requested_quantity::numeric from quantity_change_request_lines where request_id = ''' || pg_temp.g('qcr') || '''')::numeric, 1120::numeric, 'quantity change: the colleague''s line is still there');
select lives_ok($q$select qcr_update_draft(pg_temp.g('qcr')::uuid, null, 'a note', p_expected_line_ids => pg_temp.g('qcr opened')::uuid[])$q$, 'quantity change: a note-only save replaces no list, so it is not refused');
select lives_ok($q$select qcr_update_draft(pg_temp.g('qcr')::uuid, '[{"boq_item_id":"31130000-0000-0000-0000-0000000000f9","requested_quantity":1130,"reason":"current"}]'::jsonb, null, p_expected_line_ids => pg_temp.ids('select array_agg(id) from quantity_change_request_lines where request_id = ''' || pg_temp.g('qcr') || ''''))$q$, 'quantity change: a save from the current copy works');
select is(pg_temp.q('select requested_quantity::numeric from quantity_change_request_lines where request_id = ''' || pg_temp.g('qcr') || '''')::numeric, 1130::numeric, 'quantity change: and replaces the lines');
select lives_ok($q$select qcr_update_draft(pg_temp.g('qcr')::uuid, '[{"boq_item_id":"31130000-0000-0000-0000-0000000000f9","requested_quantity":1140,"reason":"unchecked"}]'::jsonb, null)$q$, 'quantity change: a caller that sends no opened copy is not checked');

-- material request draft: the line ids are the version
select pg_temp.act_as('31130000-0000-0000-0000-0000000000e1');
insert into s select 'mrq', mrq_save_draft(null, jsonb_build_object('work_order_id', '31130000-0000-0000-0000-0000000000e2', 'needed_by', current_date + 5),
  jsonb_build_array(jsonb_build_object('item_id', '31130000-0000-0000-0000-000000003311', 'quantity', 1, 'over_plan_reason', 'first')))::text;
insert into s select 'mrq opened', pg_temp.ids('select array_agg(id) from material_request_lines where request_id = ''' || pg_temp.g('mrq') || '''')::text;
select mrq_save_draft(pg_temp.g('mrq')::uuid, jsonb_build_object('work_order_id', '31130000-0000-0000-0000-0000000000e2', 'needed_by', current_date + 5),
  jsonb_build_array(jsonb_build_object('item_id', '31130000-0000-0000-0000-000000003311', 'quantity', 2, 'over_plan_reason', 'second tab')));
select throws_ok($q$select mrq_save_draft(pg_temp.g('mrq')::uuid, jsonb_build_object('work_order_id', '31130000-0000-0000-0000-0000000000e2', 'needed_by', current_date + 5), jsonb_build_array(jsonb_build_object('item_id', '31130000-0000-0000-0000-000000003311', 'quantity', 3, 'over_plan_reason', 'older')), p_expected_line_ids => pg_temp.g('mrq opened')::uuid[])$q$, 'SAV02', null, 'material request: a save from the older copy is refused');
select is(pg_temp.q('select quantity::numeric from material_request_lines where request_id = ''' || pg_temp.g('mrq') || '''')::numeric, 2::numeric, 'material request: the other tab''s line is still there');
select lives_ok($q$select mrq_save_draft(pg_temp.g('mrq')::uuid, jsonb_build_object('work_order_id', '31130000-0000-0000-0000-0000000000e2', 'needed_by', current_date + 5), jsonb_build_array(jsonb_build_object('item_id', '31130000-0000-0000-0000-000000003311', 'quantity', 3, 'over_plan_reason', 'current')), p_expected_line_ids => pg_temp.ids('select array_agg(id) from material_request_lines where request_id = ''' || pg_temp.g('mrq') || ''''))$q$, 'material request: a save from the current copy works');
select is(pg_temp.q('select quantity::numeric from material_request_lines where request_id = ''' || pg_temp.g('mrq') || '''')::numeric, 3::numeric, 'material request: and replaces the lines');
select lives_ok($q$select mrq_save_draft(pg_temp.g('mrq')::uuid, jsonb_build_object('work_order_id', '31130000-0000-0000-0000-0000000000e2', 'needed_by', current_date + 5), jsonb_build_array(jsonb_build_object('item_id', '31130000-0000-0000-0000-000000003311', 'quantity', 4, 'over_plan_reason', 'unchecked')))$q$, 'material request: a caller that sends no opened copy is not checked');

-- equipment plan: a line keeps its id, so the values are compared
select pg_temp.act_as('31130000-0000-0000-0000-0000000000a1');
select is(public.actor_shown_prices(), true, 'equipment plan: fixture: the Admin is shown prices');
select lives_ok($q$select save_equipment_plan('31130000-0000-0000-0000-000000000901', '31130000-0000-0000-0000-0000000000c1', '2026-03-01', jsonb_build_array(pg_temp.line('31130000-0000-0000-0000-000000000d01')), '[]'::jsonb)$q$, 'equipment plan: a first save of a plan opened empty works');
select save_equipment_plan('31130000-0000-0000-0000-000000000901', '31130000-0000-0000-0000-0000000000c1', '2026-03-01', jsonb_build_array(pg_temp.line('31130000-0000-0000-0000-000000000d01', '{"quantity":5}')));
select throws_ok($q$select save_equipment_plan('31130000-0000-0000-0000-000000000901', '31130000-0000-0000-0000-0000000000c1', '2026-03-01', jsonb_build_array(pg_temp.line('31130000-0000-0000-0000-000000000d01', '{"quantity":7}')), jsonb_build_array(pg_temp.line('31130000-0000-0000-0000-000000000d01')))$q$, 'SAV02', null, 'equipment plan: the same line id with other values is refused');
select is(pg_temp.q('select quantity::numeric from equipment_plan_lines where id = ''31130000-0000-0000-0000-000000000d01''')::numeric, 5::numeric, 'equipment plan: the other tab''s figure is still there');
select throws_ok($q$select save_equipment_plan('31130000-0000-0000-0000-000000000901', '31130000-0000-0000-0000-0000000000c1', '2026-03-01', '[]'::jsonb, '[]'::jsonb)$q$, 'SAV02', null, 'equipment plan: an opened empty plan is refused once a line was saved');
select lives_ok($q$select save_equipment_plan('31130000-0000-0000-0000-000000000901', '31130000-0000-0000-0000-0000000000c1', '2026-03-01', jsonb_build_array(pg_temp.line('31130000-0000-0000-0000-000000000d01', '{"quantity":5}'), pg_temp.line('31130000-0000-0000-0000-000000000d02')), jsonb_build_array(pg_temp.line('31130000-0000-0000-0000-000000000d01', '{"quantity":5}')))$q$, 'equipment plan: a save from the current copy works');
select throws_ok($q$select save_equipment_plan('31130000-0000-0000-0000-000000000901', '31130000-0000-0000-0000-0000000000c1', '2026-03-01', jsonb_build_array(pg_temp.line('31130000-0000-0000-0000-000000000d01', '{"quantity":5}')), jsonb_build_array(pg_temp.line('31130000-0000-0000-0000-000000000d01', '{"quantity":5}')))$q$, 'SAV02', null, 'equipment plan: a line another tab added is seen');
select lives_ok($q$select save_equipment_plan('31130000-0000-0000-0000-000000000901', '31130000-0000-0000-0000-0000000000c1', '2026-03-01', jsonb_build_array(pg_temp.line('31130000-0000-0000-0000-000000000d01', '{"quantity":6}')))$q$, 'equipment plan: a caller that sends no opened copy is not checked');
reset role;
update equipment_plan_lines set rate = 1500 where id = '31130000-0000-0000-0000-000000000d01';
set local role authenticated;
select pg_temp.act_as('31130000-0000-0000-0000-0000000000a1');
select throws_ok($q$select save_equipment_plan('31130000-0000-0000-0000-000000000901', '31130000-0000-0000-0000-0000000000c1', '2026-03-01', jsonb_build_array(pg_temp.line('31130000-0000-0000-0000-000000000d01', '{"quantity":6}')), jsonb_build_array(pg_temp.line('31130000-0000-0000-0000-000000000d01', '{"quantity":6}')))$q$, 'SAV02', null, 'equipment plan: a changed rate is seen by a person who is shown prices');
-- a first save by two tabs at the same time
select lives_ok($q$select save_equipment_plan('31130000-0000-0000-0000-000000000902', '31130000-0000-0000-0000-0000000000c1', '2026-04-01', jsonb_build_array(pg_temp.line('31130000-0000-0000-0000-000000000d03', '{"date_from":"2026-04-05","date_to":"2026-04-20"}')), '[]'::jsonb)$q$, 'equipment plan: the first tab saves a new plan it opened empty');
select throws_ok($q$select save_equipment_plan('31130000-0000-0000-0000-000000000903', '31130000-0000-0000-0000-0000000000c1', '2026-04-01', jsonb_build_array(pg_temp.line('31130000-0000-0000-0000-000000000d04', '{"date_from":"2026-04-05","date_to":"2026-04-20"}')), '[]'::jsonb)$q$, 'SAV02', null, 'equipment plan: the second tab that also opened it empty is refused');
-- prices hidden from the person: the rate is not compared
select pg_temp.act_as('31130000-0000-0000-0000-0000000000e1');
select is(public.actor_shown_prices(), false, 'equipment plan: fixture: prices are hidden from the Engineer');
select save_equipment_plan('31130000-0000-0000-0000-000000000904', '31130000-0000-0000-0000-0000000000c1', '2026-05-01', jsonb_build_array(pg_temp.line('31130000-0000-0000-0000-000000000d05', '{"date_from":"2026-05-05","date_to":"2026-05-20"}')));
reset role;
update equipment_plan_lines set rate = 1200 where id = '31130000-0000-0000-0000-000000000d05';
set local role authenticated;
select pg_temp.act_as('31130000-0000-0000-0000-0000000000e1');
select lives_ok($q$select save_equipment_plan('31130000-0000-0000-0000-000000000904', '31130000-0000-0000-0000-0000000000c1', '2026-05-01', jsonb_build_array(pg_temp.line('31130000-0000-0000-0000-000000000d05', '{"quantity":3,"date_from":"2026-05-05","date_to":"2026-05-20"}') - 'rate' - 'vendor_id'), jsonb_build_array(pg_temp.line('31130000-0000-0000-0000-000000000d05', '{"date_from":"2026-05-05","date_to":"2026-05-20"}') - 'rate' - 'vendor_id'))$q$, 'equipment plan: a changed rate is not compared for a person who is not shown prices');
select is(pg_temp.q('select rate::numeric from equipment_plan_lines where id = ''31130000-0000-0000-0000-000000000d05''')::numeric, 1200::numeric, 'equipment plan: and the stored rate stays');

-- budget distribution: the plan's updated_at is the version
select pg_temp.act_as('31130000-0000-0000-0000-0000000000f1');
select pg_temp.dist('31130000-0000-0000-0000-0000000000b9', '40', '60');
insert into s select 'dist opened', pg_temp.q('select updated_at::text from budget_distribution_plans where budget_version_id = ''31130000-0000-0000-0000-0000000000b9''');
select pg_temp.act_as('31130000-0000-0000-0000-0000000000f2');
select pg_temp.dist('31130000-0000-0000-0000-0000000000b9', '70', '30');
reset role;
set local session_replication_role = replica;
update budget_distribution_plans set updated_at = updated_at + interval '1 microsecond' where budget_version_id = '31130000-0000-0000-0000-0000000000b9';
set local session_replication_role = origin;
set local role authenticated;
select pg_temp.act_as('31130000-0000-0000-0000-0000000000f1');
select throws_ok($q$select pg_temp.dist('31130000-0000-0000-0000-0000000000b9', '10', '90', pg_temp.g('dist opened')::timestamptz)$q$, 'SAV02', null, 'budget distribution: a save from the older copy is refused');
select is(pg_temp.q('select inputs->>''FY27'' from budget_distribution_plans where budget_version_id = ''31130000-0000-0000-0000-0000000000b9''')::numeric, 70::numeric, 'budget distribution: the colleague''s inputs are still there');
select is((get_budget_distribution_snapshot('31130000-0000-0000-0000-0000000000b9') ->> 'updated_at')::timestamptz, pg_temp.q('select updated_at::text from budget_distribution_plans where budget_version_id = ''31130000-0000-0000-0000-0000000000b9''')::timestamptz, 'budget distribution: the read returns the version the screen sends back');
select lives_ok($q$select pg_temp.dist('31130000-0000-0000-0000-0000000000b9', '10', '90', (get_budget_distribution_snapshot('31130000-0000-0000-0000-0000000000b9') ->> 'updated_at')::timestamptz)$q$, 'budget distribution: a save from the current copy works');
select lives_ok($q$select pg_temp.dist('31130000-0000-0000-0000-0000000000b9', '40', '60')$q$, 'budget distribution: a caller that sends no opened copy is not checked');
select lives_ok($q$select pg_temp.dist('31130000-0000-0000-0000-0000000000ba', '40', '60', 'epoch')$q$, 'budget distribution: a first save of a version opened with no distribution works');
select throws_ok($q$select pg_temp.dist('31130000-0000-0000-0000-0000000000ba', '70', '30', 'epoch')$q$, 'SAV02', null, 'budget distribution: a second first save from a copy opened with none is refused');

-- work order plan: only the figures the form sends are written, so a colleague's other figures stay
select pg_temp.act_as('31130000-0000-0000-0000-0000000000a1');
select set_work_order_plan('31130000-0000-0000-0000-0000000000c1', '31130000-0000-0000-0000-0000000000e2', '[{"kind":"direct_budget","value":"100","note":null}]'::jsonb);
select pg_temp.act_as('31130000-0000-0000-0000-0000000000a2');
select set_work_order_plan('31130000-0000-0000-0000-0000000000c1', '31130000-0000-0000-0000-0000000000e2', '[{"kind":"indirect_budget","value":"50","note":null}]'::jsonb);
select pg_temp.act_as('31130000-0000-0000-0000-0000000000a1');
select lives_ok($q$select set_work_order_plan('31130000-0000-0000-0000-0000000000c1', '31130000-0000-0000-0000-0000000000e2', '[{"kind":"crew_hours","value":"8","note":null}]'::jsonb)$q$, 'work order plan: a form that opened before a colleague saved writes its own figure');
select is(pg_temp.q('select count(*) from work_order_plan_lines where work_order_id = ''31130000-0000-0000-0000-0000000000e2'' and section_id is null and category_id is null')::int, 3, 'work order plan: the colleague''s figure is still there');
select is(pg_temp.q('select value::numeric from work_order_plan_lines where work_order_id = ''31130000-0000-0000-0000-0000000000e2'' and kind = ''indirect_budget''')::numeric, 50::numeric, 'work order plan: and it keeps its value');

-- document category roles: the one save and the setter under it
select pg_temp.act_as('31130000-0000-0000-0000-0000000000a1');
insert into s select 'cat', create_document_category('RL category', array['Admin', 'Finance']::user_role[])::text;
insert into s select 'cat opened', array['Admin', 'Finance']::user_role[]::text;
select pg_temp.act_as('31130000-0000-0000-0000-0000000000a2');
select set_document_category_access(pg_temp.g('cat')::uuid, array['Admin', 'Finance', 'Engineer']::user_role[], '{}'::text[]);
select pg_temp.act_as('31130000-0000-0000-0000-0000000000a1');
select throws_ok($q$select set_document_category_access(pg_temp.g('cat')::uuid, array['Admin']::user_role[], '{}'::text[], p_expected_roles => pg_temp.g('cat opened')::user_role[])$q$, 'SAV02', null, 'category roles: a save from the older copy is refused');
select throws_ok($q$select set_document_category_roles(pg_temp.g('cat')::uuid, array['Admin']::user_role[], p_expected_roles => pg_temp.g('cat opened')::user_role[])$q$, 'SAV02', null, 'category roles: the setter under the save refuses it too');
select is(pg_temp.q('select count(*) from document_category_roles where category_id = ''' || pg_temp.g('cat') || '''')::int, 3, 'category roles: the colleague''s role is still there');
select lives_ok($q$select set_document_category_access(pg_temp.g('cat')::uuid, array['Admin', 'Executive']::user_role[], '{}'::text[], p_expected_roles => array['Engineer', 'Admin', 'Finance']::user_role[])$q$, 'category roles: a save from the current copy works, in any order');
select lives_ok($q$select set_document_category_access(pg_temp.g('cat')::uuid, array['Admin']::user_role[], '{}'::text[])$q$, 'category roles: a caller that sends no opened copy is not checked');

select * from finish();
rollback;
