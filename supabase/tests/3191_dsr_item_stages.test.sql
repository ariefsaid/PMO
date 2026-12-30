-- 3191_dsr_item_stages.test.sql. Migration under test: 3191_dsr_item_stages.sql.
-- S1 each person's answer for the work order of project one: the people who may enter, check or read the catalogue get the stages, nobody else does ·
-- S2 the answer holds stage names and order only (the column list) · S3 the weight set with the latest start on or before the work date is the one listed ·
-- S4 an item without catalogue stages has no entry · S5 every listed stage finds its rate through dsr_line_rate for the line (same source, same date rule, case-insensitive match) ·
-- S6 another organisation and a work order that does not exist read as not found · S7 a field account is refused.
-- MUTATION NOTES (break the marked line in the migration; the named assertion must go red; restore):
--   mut:dsr_stg_right ... 'S1 ...'  (the Project Manager of another project is let through)
--   mut:dsr_stg_org ..... 'S6 ...'
--   mut:dsr_stg_date .... 'S3 ...'
--   mut:dsr_stg_proj .... 'S8 a line whose contract item belongs to another project is not listed'
--   mut:dsr_stg_wtorg ... 'S9 a weight row of another organisation, on the same start date as the own set, never joins the list'
--   mut:dsr_stg_trim .... 'S10 a stage with outer spaces is not listed'
--   mut:dsr_stg_null .... no assertion goes red: the active-member check before it already refuses every caller whose role would be null. The coalesce is kept as a second guard.
--   Box mutation run: right, org and date each turn S1, S6 and S3 red.
begin;
create extension if not exists pgtap;
select plan(24);

insert into organizations (id, name, default_currency, default_timezone) values ('31910000-0000-0000-0000-0000000000a0', 'ST Org', 'IDR', 'UTC'), ('31910000-0000-0000-0000-0000000000b0', 'ST Other', 'IDR', 'UTC');
create temp table u (k text primary key, id uuid not null) on commit drop;
grant select on u to authenticated;
insert into u values ('admin', '31910000-0000-0000-0000-000000000010'), ('fin', '31910000-0000-0000-0000-000000000011'), ('exec', '31910000-0000-0000-0000-000000000012'), ('pm', '31910000-0000-0000-0000-000000000013'), ('pm2', '31910000-0000-0000-0000-000000000014'), ('eng', '31910000-0000-0000-0000-000000000015'), ('light', '31910000-0000-0000-0000-000000000016'), ('gone', '31910000-0000-0000-0000-000000000017'), ('oadmin', '31910000-0000-0000-0000-000000000018');
insert into auth.users (id, email) select id, 'st-' || k || '@example.com' from u;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('31910000-0000-0000-0000-000000000010', '31910000-0000-0000-0000-0000000000a0', 'ST admin', 'st-admin@example.com', 'Admin', 'active', null),
  ('31910000-0000-0000-0000-000000000011', '31910000-0000-0000-0000-0000000000a0', 'ST fin', 'st-fin@example.com', 'Finance', 'active', null),
  ('31910000-0000-0000-0000-000000000012', '31910000-0000-0000-0000-0000000000a0', 'ST exec', 'st-exec@example.com', 'Executive', 'active', null),
  ('31910000-0000-0000-0000-000000000013', '31910000-0000-0000-0000-0000000000a0', 'ST pm', 'st-pm@example.com', 'Project Manager', 'active', null),
  ('31910000-0000-0000-0000-000000000014', '31910000-0000-0000-0000-0000000000a0', 'ST pm2', 'st-pm2@example.com', 'Project Manager', 'active', null),
  ('31910000-0000-0000-0000-000000000015', '31910000-0000-0000-0000-0000000000a0', 'ST eng', 'st-eng@example.com', 'Engineer', 'active', null),
  ('31910000-0000-0000-0000-000000000016', '31910000-0000-0000-0000-0000000000a0', 'ST light', 'st-light@example.com', 'Engineer', 'active', 'foreman'),
  ('31910000-0000-0000-0000-000000000017', '31910000-0000-0000-0000-0000000000a0', 'ST gone', 'st-gone@example.com', 'Engineer', 'disabled', null),
  ('31910000-0000-0000-0000-000000000018', '31910000-0000-0000-0000-0000000000b0', 'ST oadmin', 'st-oadmin@example.com', 'Admin', 'active', null);
insert into projects (id, org_id, name, status, currency, project_manager_id) values
  ('31910000-0000-0000-0000-0000000000c1', '31910000-0000-0000-0000-0000000000a0', 'ST site one', 'Ongoing Project', 'IDR', '31910000-0000-0000-0000-000000000013'),
  ('31910000-0000-0000-0000-0000000000c2', '31910000-0000-0000-0000-0000000000a0', 'ST site two', 'Ongoing Project', 'IDR', '31910000-0000-0000-0000-000000000014');
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency, start_date, end_date) values
  ('31910000-0000-0000-0000-000000000401', '31910000-0000-0000-0000-0000000000a0', '31910000-0000-0000-0000-0000000000c1', 'WO-1', 'One', 'Issued', 10000, 'exclusive', 0, 'IDR', '2026-01-01', '2026-12-31');
insert into rate_catalogue_variants (id, org_id, project_id, name, is_default) values ('31910000-0000-0000-0000-0000000000d1', '31910000-0000-0000-0000-0000000000a0', '31910000-0000-0000-0000-0000000000c1', 'Remote', true);
insert into rate_catalogue_items (id, org_id, project_id, item_code, description, unit) values ('31910000-0000-0000-0000-0000000000d2', '31910000-0000-0000-0000-0000000000a0', '31910000-0000-0000-0000-0000000000c1', 'W-1', 'Weld', 'm');
insert into rate_catalogue_rates (org_id, item_id, variant_id, rate, effective_from) values ('31910000-0000-0000-0000-0000000000a0', '31910000-0000-0000-0000-0000000000d2', '31910000-0000-0000-0000-0000000000d1', 100, '2026-01-01');
insert into rate_catalogue_stage_weights (org_id, item_id, effective_from, position, stage, weight_pct) values
  ('31910000-0000-0000-0000-0000000000a0', '31910000-0000-0000-0000-0000000000d2', '2026-01-01', 1, 'Fab', 20), ('31910000-0000-0000-0000-0000000000a0', '31910000-0000-0000-0000-0000000000d2', '2026-01-01', 2, 'Weld', 80),
  ('31910000-0000-0000-0000-0000000000a0', '31910000-0000-0000-0000-0000000000d2', '2026-06-01', 1, 'Cut', 10), ('31910000-0000-0000-0000-0000000000a0', '31910000-0000-0000-0000-0000000000d2', '2026-06-01', 2, 'Weld', 60), ('31910000-0000-0000-0000-0000000000a0', '31910000-0000-0000-0000-0000000000d2', '2026-06-01', 3, 'Paint', 30);
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate, catalogue_item_id, catalogue_variant_id, catalogue_priced_as_of) values
  ('31910000-0000-0000-0000-000000000501', '31910000-0000-0000-0000-0000000000a0', '31910000-0000-0000-0000-0000000000c1', 'L1', 'Weld line', 'm', 100, 100, '31910000-0000-0000-0000-0000000000d2', '31910000-0000-0000-0000-0000000000d1', '2026-01-01');
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) values ('31910000-0000-0000-0000-000000000502', '31910000-0000-0000-0000-0000000000a0', '31910000-0000-0000-0000-0000000000c1', 'L2', 'Plain line', 'm', 100, 5);
insert into work_order_lines (id, org_id, work_order_id, boq_item_id, quantity) values
  ('31910000-0000-0000-0000-000000000601', '31910000-0000-0000-0000-0000000000a0', '31910000-0000-0000-0000-000000000401', '31910000-0000-0000-0000-000000000501', 100), ('31910000-0000-0000-0000-000000000602', '31910000-0000-0000-0000-0000000000a0', '31910000-0000-0000-0000-000000000401', '31910000-0000-0000-0000-000000000502', 100);

create function pg_temp.stages_as(p_k text, p_date date) returns text language plpgsql as $$
declare v text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select id from u where k = p_k), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select coalesce(string_agg(stage || '#' || position, ',' order by position), '<none>') into v from public.dsr_item_stages('31910000-0000-0000-0000-000000000401', p_date);
  reset role;
  return v;
exception when others then
  reset role;
  return sqlstate || ':' || left(sqlerrm, 30);
end $$;

select is((select string_agg(k, ',' order by k) from u where pg_temp.stages_as(k, '2026-05-01') = 'Fab#1,Weld#2'), 'admin,eng,exec,fin,pm', 'S1 on project one, exactly Admin, Engineer, Executive, Finance and its own Project Manager get the stages');
select is(pg_temp.stages_as('pm2', '2026-05-01'), '42501:you cannot read stages on this', 'S1 the Project Manager of another project is refused');
select is(left(pg_temp.stages_as('gone', '2026-05-01'), 5), '42501', 'S1 an inactive member is refused');
select is(left(pg_temp.stages_as('light', '2026-05-01'), 5), '42501', 'S7 a field account is refused');
select is(left(pg_temp.stages_as('oadmin', '2026-05-01'), 5), 'P0002', 'S6 an Admin of another organisation reads as not found');
create temp table seen (d date, line uuid, stage text) on commit drop;
grant all on seen to authenticated;
create function pg_temp.fill_seen(p_d date) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select id from u where k = 'eng'), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into seen select p_d, work_order_line_id, stage from public.dsr_item_stages('31910000-0000-0000-0000-000000000401', p_d);
  reset role;
end $$;
select is(pg_temp.stages_as('eng', '2026-07-01'), 'Cut#1,Weld#2,Paint#3', 'S3 after the second weight set starts, its stages are listed');
select is(pg_temp.stages_as('eng', '2025-12-31'), '<none>', 'S3 before any weight set starts nothing is listed');
select pg_temp.fill_seen('2026-05-01'); select pg_temp.fill_seen('2026-07-01');
select is((select count(*)::int from seen where d = '2026-07-01' and line = '31910000-0000-0000-0000-000000000602'), 0, 'S4 a line whose item has no catalogue stages has no entry');
-- dsr_line_rate is not callable by a signed-in person, so the rate is looked up as its owner
select is((select count(*)::int from seen s where d = '2026-07-01' and not exists (select 1 from public.dsr_line_rate(s.line, upper(s.stage), null, '2026-07-01'))), 0, 'S5 every listed stage finds its rate, whatever the case of the name');
select is((select count(*)::int from seen s where d = '2026-05-01' and not exists (select 1 from public.dsr_line_rate(s.line, s.stage, null, '2026-05-01'))), 0, 'S5 the same on the earlier weight set');
select is((select count(*)::int from seen), 5, 'S5 the check looked at every stage of both dates');
select is((select pg_get_function_result(p.oid) from pg_proc p where p.proname = 'dsr_item_stages'), 'TABLE(work_order_line_id uuid, stage text, "position" integer)', 'S2 the answer holds the line, the stage name and its order, and nothing else');

-- ── added after the security review: job role, null arguments, missing work order, grants, rate-less stages, the three joins ──
insert into auth.users (id, email) values ('31910000-0000-0000-0000-000000000019', 'st-named@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values ('31910000-0000-0000-0000-000000000019', '31910000-0000-0000-0000-0000000000a0', 'ST named', 'st-named@example.com', 'Project Manager', 'active', 'construction_manager');
insert into u values ('named', '31910000-0000-0000-0000-000000000019');
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency, start_date, end_date) values
  ('31910000-0000-0000-0000-000000000402', '31910000-0000-0000-0000-0000000000a0', '31910000-0000-0000-0000-0000000000c1', 'WO-2', 'Two', 'Issued', 10000, 'exclusive', 0, 'IDR', '2026-01-01', '2026-12-31');
insert into rate_catalogue_variants (id, org_id, project_id, name, is_default) values ('31910000-0000-0000-0000-0000000000d6', '31910000-0000-0000-0000-0000000000a0', '31910000-0000-0000-0000-0000000000c2', 'Remote two', true);
insert into rate_catalogue_items (id, org_id, project_id, item_code, description, unit) values
  ('31910000-0000-0000-0000-0000000000d3', '31910000-0000-0000-0000-0000000000a0', '31910000-0000-0000-0000-0000000000c1', 'W-3', 'Stages, no rate', 'm'), ('31910000-0000-0000-0000-0000000000d5', '31910000-0000-0000-0000-0000000000a0', '31910000-0000-0000-0000-0000000000c2', 'W-5', 'Other project item', 'm');
insert into rate_catalogue_stage_weights (org_id, item_id, effective_from, position, stage, weight_pct) values
  ('31910000-0000-0000-0000-0000000000a0', '31910000-0000-0000-0000-0000000000d3', '2026-01-01', 1, 'Ok', 50), ('31910000-0000-0000-0000-0000000000a0', '31910000-0000-0000-0000-0000000000d3', '2026-01-01', 2, 'Pad ', 50),
  ('31910000-0000-0000-0000-0000000000a0', '31910000-0000-0000-0000-0000000000d5', '2026-01-01', 1, 'Alien', 100);
set local session_replication_role = replica;
insert into rate_catalogue_stage_weights (org_id, item_id, effective_from, position, stage, weight_pct) values ('31910000-0000-0000-0000-0000000000b0', '31910000-0000-0000-0000-0000000000d2', '2026-06-01', 4, 'Leak', 100);
set local session_replication_role = origin;
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate, catalogue_item_id, catalogue_variant_id, catalogue_priced_as_of) values
  ('31910000-0000-0000-0000-000000000503', '31910000-0000-0000-0000-0000000000a0', '31910000-0000-0000-0000-0000000000c1', 'L3', 'No rate line', 'm', 100, 1, '31910000-0000-0000-0000-0000000000d3', '31910000-0000-0000-0000-0000000000d1', '2026-01-01'),
  ('31910000-0000-0000-0000-000000000504', '31910000-0000-0000-0000-0000000000a0', '31910000-0000-0000-0000-0000000000c2', 'L4', 'Other project line', 'm', 100, 1, '31910000-0000-0000-0000-0000000000d5', '31910000-0000-0000-0000-0000000000d6', '2026-01-01');
-- a trigger keeps a line of another project out, so the row is written past it to prove the join holds on its own
set local session_replication_role = replica;
insert into work_order_lines (id, org_id, work_order_id, boq_item_id, quantity) values
  ('31910000-0000-0000-0000-000000000603', '31910000-0000-0000-0000-0000000000a0', '31910000-0000-0000-0000-000000000402', '31910000-0000-0000-0000-000000000503', 100), ('31910000-0000-0000-0000-000000000604', '31910000-0000-0000-0000-0000000000a0', '31910000-0000-0000-0000-000000000402', '31910000-0000-0000-0000-000000000504', 100);
set local session_replication_role = origin;

create function pg_temp.stages_in(p_k text, p_wo uuid, p_date date, p_line text default null) returns text language plpgsql as $$
declare v text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select id from u where k = p_k), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select coalesce(string_agg(right(work_order_line_id::text, 3) || ':' || stage, ',' order by work_order_line_id, position), '<none>') into v
    from public.dsr_item_stages(p_wo, p_date) where p_line is null or right(work_order_line_id::text, 3) = p_line;
  reset role;
  return v;
exception when others then
  reset role;
  return sqlstate;
end $$;
select is(pg_temp.stages_as('named', '2026-05-01'), '42501:you cannot read stages on this', 'S1 a Project Manager of another project, with no job role named for entering, is refused');
update organizations set built_in_roles_enabled = true, daily_report_enter_roles = array['construction_manager'] where id = '31910000-0000-0000-0000-0000000000a0';
select is(pg_temp.stages_as('named', '2026-05-01'), 'Fab#1,Weld#2', 'S1 the same person is let through when the organisation names their job role for entering');
select is(pg_temp.stages_in('eng', null, '2026-05-01'), '22023', 'S11 a null work order is refused as malformed');
select is(pg_temp.stages_in('eng', '31910000-0000-0000-0000-000000000401', null), '22023', 'S11 a null date is refused as malformed');
select is(pg_temp.stages_in('eng', '31910000-0000-0000-0000-000000000fff', '2026-05-01'), 'P0002', 'S6 a work order that does not exist reads as not found');
select is(has_function_privilege('anon', 'public.dsr_item_stages(uuid, date)', 'execute'), false, 'S12 anon may not run it');
select is((select count(*)::int from pg_proc p cross join lateral aclexplode(p.proacl) a where p.proname = 'dsr_item_stages' and a.grantee = 0), 0, 'S12 public may not run it');
select is(has_function_privilege('authenticated', 'public.dsr_item_stages(uuid, date)', 'execute'), true, 'S12 a signed-in person may run it');
select is(pg_temp.stages_in('eng', '31910000-0000-0000-0000-000000000402', '2026-05-01', '603'), '603:Ok', 'S10 a stage with outer spaces is not listed, the plain one is');
select is((select count(*)::int from public.dsr_line_rate('31910000-0000-0000-0000-000000000603', 'Ok', null, '2026-05-01')), 0, 'S13 a listed stage does not promise a rate: this item has stages and no rate');
select is(pg_temp.stages_in('eng', '31910000-0000-0000-0000-000000000402', '2026-05-01', '604'), '<none>', 'S8 a line whose contract item belongs to another project is not listed');
select is(pg_temp.stages_as('eng', '2026-09-01'), 'Cut#1,Weld#2,Paint#3', 'S9 a weight row of another organisation, on the same start date as the own set, never joins the list');
select * from finish();
rollback;
