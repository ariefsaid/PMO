-- 3189_daily_sales_reads.test.sql. Migration under test: 3189_daily_sales_reads.sql (story #3953: REQ-24, REQ-26, REQ-28 to REQ-33, REQ-35, REQ-38, REQ-39, INV-2, INV-4, INV-5).
-- Every role reads the page and the totals. The money form of each row equals the revenue gate for that person and project. The rows equal a direct select
-- as that person. Money exists only for projects the caller may read, and nothing from which a person can subtract a hidden amount.
-- MUTATION NOTES (break the line tagged in 3189; the named assertion must go red; restore):
--   mut:dsp_light ................ 'REQ-30 a light account is refused the page'
--   mut:dsp_member ............... 'REQ-30 a disabled member is refused the page'
--   mut:dsp_gate ................. 'INV-4 the money form of every row equals the revenue gate, for every role'
--   mut:dsp_gate_any ............. 'INV-4 a period with only projects the caller may not read keeps the lock and money access some'
--   mut:dsp_org_reports .......... 'INV-2 a person of another organisation reads no row of this one'
--   mut:dsp_org_lines ............ 'INV-2 the lines of another organisation are never joined'
--   mut:dsp_org_columns .......... 'REQ-35 the columns are those of the caller''s own organisation'
--   mut:dsp_listed ............... 'REQ-28 a draft and an archived report are not listed'
--   mut:dsp_correction_hidden .... 'REQ-29 a correction that waits is not listed, its validated original is'
--   mut:dsp_money_only ........... 'INV-4 money_only lists readable projects only'
--   mut:dsp_no_rate_readable ..... 'INV-4 the no_rate filter never returns a row of a project the caller may not read'
--   mut:dsp_cursor ............... 'REQ-28 a cursor walk returns every row once'
--   mut:dsp_days_readable ........ 'INV-4 the day figures add readable lines only'
--   mut:dsp_money_form ........... 'INV-4 a hidden row carries money_hidden and no other money key'
--   mut:dst_light ................ 'REQ-30 a light account is refused the totals'
--   mut:dst_member ............... 'REQ-30 a disabled member is refused the totals'
--   mut:dst_gate ................. 'INV-4 the totals amounts equal the gate, for every role'
--   mut:dst_gate_any ............. 'INV-4 totals of a period with only projects the caller may not read keep money access some'
--   mut:dst_org_reports .......... 'INV-2 the totals of another organisation hold none of this one'
--   mut:dst_org_lines ............ 'INV-2 the totals of another organisation hold none of this one'
--   mut:dst_listed ............... 'REQ-28 the totals count listed rows only'
--   mut:dst_correction_hidden .... 'REQ-29 the totals leave out a correction that waits'
--   mut:dst_money_only ........... 'INV-4 the totals under money_only count readable projects only'
--   mut:dst_amounts_readable ..... 'INV-4 the totals add readable lines only'
--   mut:dsp_archived / dst_archived ........ 'REQ-30 the rows of the page equal a direct select' / 'REQ-33 the Admin''s totals'
--   mut:dsp_superseded / dst_superseded .... the same two
--   mut:dsp_org_wo / dst_org_wo ............ 'INV-2 a report that names a work order of another organisation is not listed' / 'the count of the page equals the count of the totals'
--   mut:dsp_org_project / dst_org_project .. 'the count of the page equals the count of the totals'
--   mut:dsp_f_projects ..................... 'INV-4 and no day of it carries an amount'     mut:dst_f_projects: 'INV-4 a filter on a hidden project'
--   mut:dsp_f_work_order / f_foreman / f_crew / f_status ... 'REQ-31 the work order filter' / 'the foreman filter' / 'the crew filter' / 'REQ-32 the validated view'
--   mut:dst_f_work_order / f_foreman / f_crew .... 'REQ-31 the totals take the work order / foreman / crew filter'
--   mut:dsp_org_wl / bi / fp / cr / rr / sw .... 'INV-2 a work order line / an item / a foreman and a crew / the frozen rate / the stage weights of another organisation'
begin;
create extension if not exists pgtap;
select plan(152);

create function pg_temp.i(s text) returns uuid language sql immutable as $$ select ('31890000-0000-0000-0000-00000000' || s)::uuid $$;

insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  (pg_temp.i('000a'), 'DS Org', 'IDR', 'UTC', true), (pg_temp.i('000b'), 'DS Other', 'IDR', 'UTC', true);
insert into auth.users (id, email)
select pg_temp.i('00' || k), 'ds-' || k || '@example.com' from unnest(array['a1','a2','a3','a4','a5','a6','a7','a8','a9','b1','b2','b3','b4','b8','b9']) k;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  (pg_temp.i('00a1'), pg_temp.i('000a'), 'Admin',        'ds-a1@example.com', 'Admin', 'active', null),
  (pg_temp.i('00a2'), pg_temp.i('000a'), 'Finance',      'ds-a2@example.com', 'Finance', 'active', null),
  (pg_temp.i('00a3'), pg_temp.i('000a'), 'Executive',    'ds-a3@example.com', 'Executive', 'active', null),
  (pg_temp.i('00a4'), pg_temp.i('000a'), 'PM of c1',     'ds-a4@example.com', 'Project Manager', 'active', null),
  (pg_temp.i('00a5'), pg_temp.i('000a'), 'PM of c2',     'ds-a5@example.com', 'Project Manager', 'active', null),
  (pg_temp.i('00a6'), pg_temp.i('000a'), 'PCM',          'ds-a6@example.com', 'Project Manager', 'active', 'project_control_manager'),
  (pg_temp.i('00a7'), pg_temp.i('000a'), 'OM',           'ds-a7@example.com', 'Project Manager', 'active', 'operational_manager'),
  (pg_temp.i('00a8'), pg_temp.i('000a'), 'Construction', 'ds-a8@example.com', 'Project Manager', 'active', 'construction_manager'),
  (pg_temp.i('00a9'), pg_temp.i('000a'), 'Engineer',     'ds-a9@example.com', 'Engineer', 'active', null),
  (pg_temp.i('00b1'), pg_temp.i('000a'), 'QS',           'ds-b1@example.com', 'Engineer', 'active', 'quantity_surveyor'),
  (pg_temp.i('00b2'), pg_temp.i('000a'), 'Field',        'ds-b2@example.com', 'Engineer', 'active', 'field_user'),
  (pg_temp.i('00b3'), pg_temp.i('000a'), 'OM disabled',  'ds-b3@example.com', 'Project Manager', 'disabled', 'operational_manager'),
  (pg_temp.i('00b4'), pg_temp.i('000a'), 'Planner',      'ds-b4@example.com', 'Engineer', 'active', 'planner'),
  (pg_temp.i('00b8'), pg_temp.i('000b'), 'Other Finance', 'ds-b8@example.com', 'Finance', 'active', null),
  (pg_temp.i('00b9'), pg_temp.i('000b'), 'Other OM',     'ds-b9@example.com', 'Project Manager', 'active', 'operational_manager');
insert into projects (id, org_id, name, status, currency, project_manager_id) values
  (pg_temp.i('00c1'), pg_temp.i('000a'), 'DS site one', 'Ongoing Project', 'IDR', pg_temp.i('00a4')),
  (pg_temp.i('00c2'), pg_temp.i('000a'), 'DS site two', 'Ongoing Project', 'USD', pg_temp.i('00a5')),
  (pg_temp.i('00c9'), pg_temp.i('000b'), 'DS other org', 'Ongoing Project', 'IDR', null);
-- a project that is archived, and a project without a manager (review of the reads: money access is judged on them too)
insert into projects (id, org_id, name, status, currency, project_manager_id, archived_at) values
  (pg_temp.i('00c3'), pg_temp.i('000a'), 'DS archived site', 'Ongoing Project', 'IDR', pg_temp.i('00a4'), now()),
  (pg_temp.i('00c4'), pg_temp.i('000a'), 'DS site without manager', 'Ongoing Project', 'IDR', null, null);
set local session_replication_role = replica;
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency, start_date, end_date) values
  (pg_temp.i('0401'), pg_temp.i('000a'), pg_temp.i('00c1'), 'WO-1', 'Pipe run', 'Issued', 10000, 'exclusive', 0, 'IDR', '2026-11-01', '2026-11-30'),
  (pg_temp.i('0402'), pg_temp.i('000a'), pg_temp.i('00c2'), 'WO-2', 'Bridge',   'Issued', 10000, 'exclusive', 0, 'USD', '2026-11-01', '2026-11-30'),
  (pg_temp.i('0409'), pg_temp.i('000b'), pg_temp.i('00c9'), 'WO-9', 'Other',    'Issued', 10000, 'exclusive', 0, 'IDR', '2026-11-01', '2026-11-30');
-- the catalogue item of the staged line: 1,000 a unit, a Weld stage of 60% and a Test stage of 40% (a later set of 50 and 50 is not in force in November)
insert into rate_catalogue_variants (id, org_id, project_id, name, is_default) values (pg_temp.i('0a01'), pg_temp.i('000a'), pg_temp.i('00c1'), 'Standard', true);
insert into rate_catalogue_items (id, org_id, project_id, item_code, description, unit) values (pg_temp.i('0a02'), pg_temp.i('000a'), pg_temp.i('00c1'), 'CAT1', 'Staged weld', 'm');
insert into rate_catalogue_rates (id, org_id, item_id, variant_id, rate, effective_from) values (pg_temp.i('0a03'), pg_temp.i('000a'), pg_temp.i('0a02'), pg_temp.i('0a01'), 1000, '2026-01-01');
insert into rate_catalogue_stage_weights (org_id, item_id, effective_from, position, stage, weight_pct) values
  (pg_temp.i('000a'), pg_temp.i('0a02'), '2026-01-01', 1, 'Weld', 60), (pg_temp.i('000a'), pg_temp.i('0a02'), '2026-01-01', 2, 'Test', 40),
  (pg_temp.i('000a'), pg_temp.i('0a02'), '2026-12-01', 1, 'Weld', 50), (pg_temp.i('000a'), pg_temp.i('0a02'), '2026-12-01', 2, 'Test', 50);
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) values
  (pg_temp.i('0501'), pg_temp.i('000a'), pg_temp.i('00c1'), 'D1', 'Weld pipe',   'm', 1000, 10),
  (pg_temp.i('0502'), pg_temp.i('000a'), pg_temp.i('00c1'), 'D2', 'Unpriced',    'm', 1000, 0),
  (pg_temp.i('0503'), pg_temp.i('000a'), pg_temp.i('00c2'), 'D3', 'Bridge bolt', 'ea', 1000, 4),
  (pg_temp.i('0504'), pg_temp.i('000a'), pg_temp.i('00c1'), 'D4', 'Staged weld', 'm', 1000, 1000);
update boq_items set catalogue_item_id = pg_temp.i('0a02'), catalogue_variant_id = pg_temp.i('0a01'), catalogue_priced_as_of = '2026-01-01' where id = pg_temp.i('0504');
insert into work_order_lines (id, org_id, work_order_id, boq_item_id, quantity) values
  (pg_temp.i('0601'), pg_temp.i('000a'), pg_temp.i('0401'), pg_temp.i('0501'), 100), (pg_temp.i('0602'), pg_temp.i('000a'), pg_temp.i('0401'), pg_temp.i('0502'), 100),
  (pg_temp.i('0603'), pg_temp.i('000a'), pg_temp.i('0402'), pg_temp.i('0503'), 100), (pg_temp.i('0604'), pg_temp.i('000a'), pg_temp.i('0401'), pg_temp.i('0504'), 100);
insert into people (id, org_id, code, name) values (pg_temp.i('1f01'), pg_temp.i('000a'), 'F1', 'Rudi Foreman');
insert into crews (id, org_id, code, name) values (pg_temp.i('1c01'), pg_temp.i('000a'), 'C1', 'Crew One');
-- organisation columns: two active, one archived
insert into dsr_line_columns (id, org_id, label, kind, options, sort_order, archived_at) values
  (pg_temp.i('2c01'), pg_temp.i('000a'), 'Sub item', 'text', null, 1, null),
  (pg_temp.i('2c02'), pg_temp.i('000a'), 'Weld inch', 'number', null, 2, null),
  (pg_temp.i('2c03'), pg_temp.i('000a'), 'Old column', 'text', null, 3, now());
-- reports: id, date, work order, status, flags
insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, status, author_id, validated_by, validated_at, submitted_at, foreman_person_id, crew_id, start_time, end_time, note, archived_at, superseded_at, supersedes_id, correction_reason) values
  (pg_temp.i('0701'), pg_temp.i('000a'), pg_temp.i('00c1'), pg_temp.i('0401'), '2026-11-10', 'validated',     pg_temp.i('00a9'), pg_temp.i('00a2'), now(), now(), pg_temp.i('1f01'), pg_temp.i('1c01'), '07:00', '11:00', null, null, null, null, null),
  (pg_temp.i('0702'), pg_temp.i('000a'), pg_temp.i('00c2'), pg_temp.i('0402'), '2026-11-10', 'validated',     pg_temp.i('00a9'), pg_temp.i('00a2'), now(), now(), null, null, null, null, null, null, null, null, null),
  (pg_temp.i('0703'), pg_temp.i('000a'), pg_temp.i('00c1'), pg_temp.i('0401'), '2026-11-11', 'submitted',     pg_temp.i('00a9'), null, null, now(), null, null, null, null, null, null, null, null, null),
  (pg_temp.i('0704'), pg_temp.i('000a'), pg_temp.i('00c2'), pg_temp.i('0402'), '2026-11-11', 'waiting_check', pg_temp.i('00a9'), null, null, now(), null, null, null, null, null, null, null, null, null),
  (pg_temp.i('0705'), pg_temp.i('000a'), pg_temp.i('00c1'), pg_temp.i('0401'), '2026-11-12', 'returned',      pg_temp.i('00a9'), null, null, now(), null, null, '07:00', '09:00', 'Rain stopped work', null, null, null, null),
  (pg_temp.i('0706'), pg_temp.i('000a'), pg_temp.i('00c1'), pg_temp.i('0401'), '2026-11-13', 'draft',         pg_temp.i('00a9'), null, null, null, null, null, null, null, null, null, null, null, null),
  (pg_temp.i('0707'), pg_temp.i('000a'), pg_temp.i('00c1'), pg_temp.i('0401'), '2026-11-14', 'submitted',     pg_temp.i('00a9'), null, null, now(), null, null, null, null, null, now(), null, null, null),
  (pg_temp.i('0708'), pg_temp.i('000a'), pg_temp.i('00c1'), pg_temp.i('0401'), '2026-11-15', 'validated',     pg_temp.i('00a9'), pg_temp.i('00a2'), now(), now(), null, null, null, null, null, null, now(), null, null),
  (pg_temp.i('0709'), pg_temp.i('000a'), pg_temp.i('00c1'), pg_temp.i('0401'), '2026-11-15', 'validated',     pg_temp.i('00a9'), pg_temp.i('00a2'), now(), now(), null, null, null, null, null, null, null, pg_temp.i('0708'), 'wrong quantity'),
  (pg_temp.i('0710'), pg_temp.i('000a'), pg_temp.i('00c1'), pg_temp.i('0401'), '2026-11-16', 'validated',     pg_temp.i('00a9'), pg_temp.i('00a2'), now(), now(), null, null, null, null, null, null, null, null, null),
  (pg_temp.i('0711'), pg_temp.i('000a'), pg_temp.i('00c1'), pg_temp.i('0401'), '2026-11-16', 'submitted',     pg_temp.i('00a9'), null, null, now(), null, null, null, null, null, null, null, pg_temp.i('0710'), 'wrong quantity'),
  (pg_temp.i('0712'), pg_temp.i('000a'), pg_temp.i('00c1'), pg_temp.i('0401'), '2026-11-17', 'validated',     pg_temp.i('00a9'), pg_temp.i('00a2'), now(), now(), null, null, null, null, null, null, null, null, null),
  (pg_temp.i('0713'), pg_temp.i('000a'), pg_temp.i('00c1'), pg_temp.i('0401'), '2026-11-17', 'waiting_check', pg_temp.i('00a9'), null, null, now(), null, null, null, null, null, null, null, pg_temp.i('0712'), 'wrong quantity'),
  (pg_temp.i('0714'), pg_temp.i('000a'), pg_temp.i('00c1'), pg_temp.i('0401'), '2026-11-18', 'validated',     pg_temp.i('00a9'), pg_temp.i('00a2'), now(), now(), null, null, null, null, null, null, null, null, null),
  (pg_temp.i('0715'), pg_temp.i('000a'), pg_temp.i('00c1'), pg_temp.i('0401'), '2026-11-18', 'draft',         pg_temp.i('00a9'), null, null, null, null, null, null, null, null, null, null, pg_temp.i('0714'), 'wrong quantity'),
  (pg_temp.i('0791'), pg_temp.i('000b'), pg_temp.i('00c9'), pg_temp.i('0409'), '2026-11-10', 'validated',     pg_temp.i('00b9'), pg_temp.i('00b8'), now(), now(), null, null, null, null, null, null, null, null, null),
  -- a report of the other organisation that names a work order of this one: no read of this organisation may list it, whatever the join does
  (pg_temp.i('0792'), pg_temp.i('000b'), pg_temp.i('00c1'), pg_temp.i('0401'), '2026-11-19', 'validated',     pg_temp.i('00b9'), pg_temp.i('00b8'), now(), now(), null, null, null, null, null, null, null, null, null);

-- lines. Validated lines carry the frozen amount. The columns that every line has: org, report, position, item, stage, quantity, unit, reported, frozen
insert into dsr_progress_lines (id, org_id, report_id, work_order_id, position, work_order_line_id, sub_stage, quantity, unit, reported_quantity, reported_unit, description, removed, extra, frozen_rate, frozen_rate_id, frozen_rate_source, frozen_amount, frozen_at) values
  (pg_temp.i('0801'), pg_temp.i('000a'), pg_temp.i('0701'), (select work_order_id from daily_site_reports where id = pg_temp.i('0701')), 1, pg_temp.i('0601'), null,   10,   'm', 10, 'm', null, false, jsonb_build_object(pg_temp.i('2c02')::text, 6, pg_temp.i('2c03')::text, 'old'), 10, null, 'contract', 100.00, now()),
  (pg_temp.i('0802'), pg_temp.i('000a'), pg_temp.i('0701'), (select work_order_id from daily_site_reports where id = pg_temp.i('0701')), 2, null, null, null, null, null, null, 'Clean site', false, '{}', null, null, null, null, null),
  (pg_temp.i('0803'), pg_temp.i('000a'), pg_temp.i('0701'), (select work_order_id from daily_site_reports where id = pg_temp.i('0701')), 3, pg_temp.i('0601'), null,   0,    'm', 5, 'm', null, true, '{}', null, null, null, 0, now()),
  (pg_temp.i('0804'), pg_temp.i('000a'), pg_temp.i('0701'), (select work_order_id from daily_site_reports where id = pg_temp.i('0701')), 4, pg_temp.i('0604'), 'Weld', 2,    'm', 2, 'm', null, false, '{}', 600, pg_temp.i('0a03'), 'catalogue', 1200.00, now()),
  (pg_temp.i('0811'), pg_temp.i('000a'), pg_temp.i('0702'), (select work_order_id from daily_site_reports where id = pg_temp.i('0702')), 1, pg_temp.i('0603'), null,   5,    'ea', 5, 'ea', null, false, '{}', 4, null, 'contract', 20.00, now()),
  (pg_temp.i('0821'), pg_temp.i('000a'), pg_temp.i('0703'), (select work_order_id from daily_site_reports where id = pg_temp.i('0703')), 1, pg_temp.i('0601'), null,   3,    'm', 3, 'm', null, false, '{}', null, null, null, null, null),
  (pg_temp.i('0822'), pg_temp.i('000a'), pg_temp.i('0703'), (select work_order_id from daily_site_reports where id = pg_temp.i('0703')), 2, pg_temp.i('0602'), null,   2,    'm', 2, 'm', null, false, '{}', null, null, null, null, null),
  (pg_temp.i('0823'), pg_temp.i('000a'), pg_temp.i('0703'), (select work_order_id from daily_site_reports where id = pg_temp.i('0703')), 3, null, null, 7, 'm', 7, 'm', 'Loose quantity', false, '{}', null, null, null, null, null),
  (pg_temp.i('0824'), pg_temp.i('000a'), pg_temp.i('0703'), (select work_order_id from daily_site_reports where id = pg_temp.i('0703')), 4, pg_temp.i('0604'), 'Test', 1,    'm', 1, 'm', null, false, '{}', null, null, null, null, null),
  (pg_temp.i('0825'), pg_temp.i('000a'), pg_temp.i('0703'), (select work_order_id from daily_site_reports where id = pg_temp.i('0703')), 5, pg_temp.i('0601'), null,   null, null, null, null, null, false, '{}', null, null, null, null, null),
  (pg_temp.i('0831'), pg_temp.i('000a'), pg_temp.i('0704'), (select work_order_id from daily_site_reports where id = pg_temp.i('0704')), 1, pg_temp.i('0603'), null,   2,    'ea', 2, 'ea', null, false, '{}', null, null, null, null, null),
  (pg_temp.i('0841'), pg_temp.i('000a'), pg_temp.i('0706'), (select work_order_id from daily_site_reports where id = pg_temp.i('0706')), 1, pg_temp.i('0601'), null,   99,   'm', null, null, null, false, '{}', null, null, null, null, null),
  (pg_temp.i('0851'), pg_temp.i('000a'), pg_temp.i('0707'), (select work_order_id from daily_site_reports where id = pg_temp.i('0707')), 1, pg_temp.i('0601'), null,   88,   'm', 88, 'm', null, false, '{}', null, null, null, null, null),
  (pg_temp.i('0861'), pg_temp.i('000a'), pg_temp.i('0708'), (select work_order_id from daily_site_reports where id = pg_temp.i('0708')), 1, pg_temp.i('0601'), null,   1000, 'm', 1000, 'm', null, false, '{}', 10, null, 'contract', 10000.00, now()),
  (pg_temp.i('0871'), pg_temp.i('000a'), pg_temp.i('0709'), (select work_order_id from daily_site_reports where id = pg_temp.i('0709')), 1, pg_temp.i('0601'), null,   8,    'm', 1000, 'm', null, false, '{}', 10, null, 'contract', 80.00, now()),
  (pg_temp.i('0881'), pg_temp.i('000a'), pg_temp.i('0710'), (select work_order_id from daily_site_reports where id = pg_temp.i('0710')), 1, pg_temp.i('0601'), null,   5,    'm', 5, 'm', null, false, '{}', 10, null, 'contract', 50.00, now()),
  (pg_temp.i('0882'), pg_temp.i('000a'), pg_temp.i('0710'), (select work_order_id from daily_site_reports where id = pg_temp.i('0710')), 2, pg_temp.i('0602'), null,   3,    'm', 3, 'm', null, false, '{}', null, null, null, null, now()),
  (pg_temp.i('0891'), pg_temp.i('000a'), pg_temp.i('0711'), (select work_order_id from daily_site_reports where id = pg_temp.i('0711')), 1, pg_temp.i('0601'), null,   50,   'm', 5, 'm', null, false, '{}', null, null, null, null, null),
  (pg_temp.i('0901'), pg_temp.i('000a'), pg_temp.i('0712'), (select work_order_id from daily_site_reports where id = pg_temp.i('0712')), 1, pg_temp.i('0601'), null,   1,    'm', 1, 'm', null, false, '{}', 10, null, 'contract', 10.00, now()),
  (pg_temp.i('0902'), pg_temp.i('000a'), pg_temp.i('0713'), (select work_order_id from daily_site_reports where id = pg_temp.i('0713')), 1, pg_temp.i('0601'), null,   9,    'm', 1, 'm', null, false, '{}', null, null, null, null, null),
  (pg_temp.i('0911'), pg_temp.i('000a'), pg_temp.i('0714'), (select work_order_id from daily_site_reports where id = pg_temp.i('0714')), 1, pg_temp.i('0601'), null,   2,    'm', 2, 'm', null, false, '{}', 10, null, 'contract', 20.00, now()),
  (pg_temp.i('0912'), pg_temp.i('000a'), pg_temp.i('0715'), (select work_order_id from daily_site_reports where id = pg_temp.i('0715')), 1, pg_temp.i('0601'), null,   3,    'm', 2, 'm', null, false, '{}', null, null, null, null, null),
  (pg_temp.i('0922'), pg_temp.i('000b'), pg_temp.i('0714'), (select work_order_id from daily_site_reports where id = pg_temp.i('0714')), 2, null, null, 1, 'm', 1, 'm', 'A line of another organisation on a report of this one', false, '{}', null, null, null, null, null),
  (pg_temp.i('0921'), pg_temp.i('000b'), pg_temp.i('0791'), (select work_order_id from daily_site_reports where id = pg_temp.i('0791')), 1, null, null, 1, 'm', 1, 'm', 'Other organisation', false, '{}', null, null, null, null, null);

-- ── January 2027 fixtures (review of the reads): a fractional in-process report, a report of this organisation that names a work order of the other
-- one, and a validated report that names people, crew, work order lines, items, a rate and stage weights of the other organisation.
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency, start_date, end_date) values
  (pg_temp.i('0403'), pg_temp.i('000a'), pg_temp.i('00c1'), 'WO-3', 'Names others', 'Issued', 10000, 'exclusive', 0, 'IDR', '2027-01-01', '2027-01-31');
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) values
  (pg_temp.i('0505'), pg_temp.i('000a'), pg_temp.i('00c1'), 'D5', 'Fractional', 'm', 1000, 12.35),
  (pg_temp.i('0506'), pg_temp.i('000a'), pg_temp.i('00c1'), 'D6', 'Names a catalogue item of the other organisation', 'm', 1000, 7),
  (pg_temp.i('0509'), pg_temp.i('000b'), pg_temp.i('00c9'), 'X1', 'Item of the other organisation', 'm', 1000, 3);
insert into work_order_lines (id, org_id, work_order_id, boq_item_id, quantity) values
  (pg_temp.i('0605'), pg_temp.i('000a'), pg_temp.i('0401'), pg_temp.i('0505'), 100),
  (pg_temp.i('0606'), pg_temp.i('000a'), pg_temp.i('0403'), pg_temp.i('0506'), 100),
  (pg_temp.i('0607'), pg_temp.i('000a'), pg_temp.i('0403'), pg_temp.i('0509'), 100),
  (pg_temp.i('0608'), pg_temp.i('000b'), pg_temp.i('0409'), pg_temp.i('0501'), 100);
insert into people (id, org_id, code, name) values (pg_temp.i('1f09'), pg_temp.i('000b'), 'FX', 'Foreman of the other organisation');
insert into crews (id, org_id, code, name) values (pg_temp.i('1c09'), pg_temp.i('000b'), 'CX', 'Crew of the other organisation');
insert into rate_catalogue_variants (id, org_id, project_id, name, is_default) values (pg_temp.i('0a08'), pg_temp.i('000b'), pg_temp.i('00c9'), 'Standard', true);
insert into rate_catalogue_items (id, org_id, project_id, item_code, description, unit) values (pg_temp.i('0a09'), pg_temp.i('000b'), pg_temp.i('00c9'), 'XC1', 'Catalogue item of the other organisation', 'm');
insert into rate_catalogue_rates (id, org_id, item_id, variant_id, rate, effective_from) values (pg_temp.i('0a0b'), pg_temp.i('000b'), pg_temp.i('0a09'), pg_temp.i('0a08'), 500, '2026-01-01');
insert into rate_catalogue_stage_weights (org_id, item_id, effective_from, position, stage, weight_pct) values
  (pg_temp.i('000b'), pg_temp.i('0a09'), '2026-01-01', 1, 'Weld', 10), (pg_temp.i('000b'), pg_temp.i('0a09'), '2026-01-01', 2, 'Test', 90);
update boq_items set catalogue_item_id = pg_temp.i('0a09'), catalogue_variant_id = pg_temp.i('0a08'), catalogue_priced_as_of = '2026-01-01' where id = pg_temp.i('0506');
insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, status, author_id, validated_by, validated_at, submitted_at, foreman_person_id, crew_id, start_time, end_time, note, archived_at, superseded_at, supersedes_id, correction_reason) values
  (pg_temp.i('0716'), pg_temp.i('000a'), pg_temp.i('00c1'), pg_temp.i('0401'), '2027-01-05', 'submitted', pg_temp.i('00a9'), null, null, now(), null, null, null, null, null, null, null, null, null),
  (pg_temp.i('0793'), pg_temp.i('000a'), pg_temp.i('00c1'), pg_temp.i('0409'), '2027-01-06', 'submitted', pg_temp.i('00a9'), null, null, now(), null, null, null, null, null, null, null, null, null),
  (pg_temp.i('0795'), pg_temp.i('000a'), pg_temp.i('00c9'), pg_temp.i('0401'), '2027-01-08', 'submitted', pg_temp.i('00a9'), null, null, now(), null, null, null, null, null, null, null, null, null),
  (pg_temp.i('0794'), pg_temp.i('000a'), pg_temp.i('00c1'), pg_temp.i('0403'), '2027-01-07', 'validated', pg_temp.i('00a9'), pg_temp.i('00a2'), now(), now(), pg_temp.i('1f09'), pg_temp.i('1c09'), null, null, null, null, null, null, null);
insert into dsr_progress_lines (id, org_id, report_id, work_order_id, position, work_order_line_id, sub_stage, quantity, unit, reported_quantity, reported_unit, description, removed, extra, frozen_rate, frozen_rate_id, frozen_rate_source, frozen_amount, frozen_at) values
  (pg_temp.i('0a11'), pg_temp.i('000a'), pg_temp.i('0716'), pg_temp.i('0401'), 1, pg_temp.i('0605'), null,   2.375, 'm', 2.375, 'm', null, false, '{}', null, null, null, null, null),
  (pg_temp.i('0a12'), pg_temp.i('000a'), pg_temp.i('0716'), pg_temp.i('0401'), 2, pg_temp.i('0604'), 'Weld', 1.5,   'm', 1.5,   'm', null, false, '{}', null, null, null, null, null),
  (pg_temp.i('0a21'), pg_temp.i('000a'), pg_temp.i('0793'), pg_temp.i('0409'), 1, null, null, 4, 'm', 4, 'm', 'A report that names a work order of another organisation', false, '{}', null, null, null, null, null),
  (pg_temp.i('0a22'), pg_temp.i('000a'), pg_temp.i('0795'), pg_temp.i('0401'), 1, null, null, 6, 'm', 6, 'm', 'A report that names a project of another organisation', false, '{}', null, null, null, null, null),
  (pg_temp.i('0a31'), pg_temp.i('000a'), pg_temp.i('0794'), pg_temp.i('0403'), 1, pg_temp.i('0608'), null,   2, 'm', 2, 'm', null, false, '{}', 5, pg_temp.i('0a0b'), 'catalogue', 10.00, now()),
  (pg_temp.i('0a32'), pg_temp.i('000a'), pg_temp.i('0794'), pg_temp.i('0403'), 2, pg_temp.i('0606'), 'Weld', 1, 'm', 1, 'm', null, false, '{}', 7, null, 'contract', 7.00, now()),
  (pg_temp.i('0a33'), pg_temp.i('000a'), pg_temp.i('0794'), pg_temp.i('0403'), 3, pg_temp.i('0607'), null,   1, 'm', 1, 'm', null, false, '{}', 3, null, 'contract', 3.00, now());
set local session_replication_role = origin;

-- ── asking as a person ──────────────────────────────────────────────────────────────────────────────
-- ans keeps the answer (or the refusal as "sqlstate message") of each call. Rows are asked for at one limit, so one answer holds the whole range.
create temp table ans (k text primary key, j jsonb, err text);
create function pg_temp.ask(p_k text, p_user text, p_fn text, p jsonb) returns void language plpgsql as $$
declare v jsonb;
begin
  delete from ans where k = p_k;
  perform set_config('request.jwt.claims', '{"sub":"31890000-0000-0000-0000-00000000' || p_user || '","role":"authenticated"}', true);
  execute 'set local role authenticated';
  execute format('select %I($1)', p_fn) into v using p;
  execute 'reset role';
  insert into ans values (p_k, v, null);
exception when others then
  execute 'reset role';
  insert into ans values (p_k, null, sqlstate || ' ' || sqlerrm);
end $$;
create function pg_temp.val(p_user text, p_sql text) returns text language plpgsql as $$
declare v text;
begin
  perform set_config('request.jwt.claims', '{"sub":"31890000-0000-0000-0000-00000000' || p_user || '","role":"authenticated"}', true);
  execute 'set local role authenticated';
  execute p_sql into v;
  execute 'reset role';
  return v;
exception when others then
  execute 'reset role';
  return 'ERR ' || sqlstate;
end $$;
create function pg_temp.rng(extra jsonb default '{}') returns jsonb language sql as $$ select '{"from":"2026-11-01","to":"2026-11-30"}'::jsonb || extra $$;
-- the row of one line in one answer
create function pg_temp.row_of(p_k text, p_line text) returns jsonb language sql as $$
  select r from ans a, jsonb_array_elements(a.j -> 'rows') r where a.k = p_k and r ->> 'line_id' = pg_temp.i(p_line)::text $$;
create function pg_temp.row_of_report(p_k text, p_report text) returns jsonb language sql as $$
  select r from ans a, jsonb_array_elements(a.j -> 'rows') r where a.k = p_k and r ->> 'report_id' = pg_temp.i(p_report)::text limit 1 $$;
create function pg_temp.keys(p_k text) returns text language sql as $$
  select string_agg((r ->> 'report_id') || ':' || (r ->> 'position'), ',' order by o) from ans a, jsonb_array_elements(a.j -> 'rows') with ordinality t(r, o) where a.k = p_k $$;
-- every person, the whole range, the page and the totals
do $$
declare u text;
begin
  foreach u in array array['a1','a2','a3','a4','a5','a6','a7','a8','a9','b1','b2','b3','b4','b9'] loop
    perform pg_temp.ask('page_' || u, '00' || u, 'daily_sales_page', pg_temp.rng('{"limit":1000}'));
    perform pg_temp.ask('tot_' || u, '00' || u, 'daily_sales_totals', pg_temp.rng());
  end loop;
end $$;

-- ── who may ask (REQ-30) ────────────────────────────────────────────────────────────────────────────
select is((select left(err, 5) from ans where k = 'page_b2'), '42501', 'REQ-30 a light account is refused the page');
select is((select left(err, 5) from ans where k = 'tot_b2'), '42501', 'REQ-30 a light account is refused the totals');
select is((select left(err, 5) from ans where k = 'page_b3'), '42501', 'REQ-30 a disabled member is refused the page');
select is((select left(err, 5) from ans where k = 'tot_b3'), '42501', 'REQ-30 a disabled member is refused the totals');
select is((select count(*)::int from ans where k in ('page_b3', 'tot_b3', 'page_b2', 'tot_b2') and err !~ '^42501 '), 0, 'REQ-30 no refusal of these four names anything else');
-- a refused person gets the refusal before the input is read, so a bad filter does not tell them anything either
do $$ begin perform pg_temp.ask('light_bad', '00b2', 'daily_sales_page', '{"from":"junk"}'); end $$;
select is((select left(err, 5) from ans where k = 'light_bad'), '42501', 'REQ-30 a light account with a bad filter is still refused with 42501, not 22023');
select is(has_function_privilege('anon', 'public.daily_sales_page(jsonb)', 'execute') or has_function_privilege('anon', 'public.daily_sales_totals(jsonb)', 'execute'), false, 'no grant to anon');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('daily_sales_page', 'daily_sales_totals')
            and exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0)), 0, 'no grant to public');
select is(has_function_privilege('authenticated', 'public.daily_sales_page(jsonb)', 'execute') and has_function_privilege('authenticated', 'public.daily_sales_totals(jsonb)', 'execute'), true,
  'a signed-in person may call both reads');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('dsr_sales_filter', 'dsr_sales_date', 'dsr_sales_uuid')
            and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))), 0, 'the three helpers are callable by no client');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('daily_sales_page', 'daily_sales_totals')
            and p.prosecdef and p.proconfig @> array['search_path=public, pg_temp']), 2, 'both reads are security definer with a fixed search path');

-- ── the rows equal a direct select as the same person (REQ-30, REQ-28) ────────────────────────────────
create temp table direct_keys (u text, keys text);
insert into direct_keys
select u, pg_temp.val('00' || u, $q$select string_agg(d.id::text || ':' || coalesce(l.position, 0)::text, ',' order by d.work_date desc, d.id desc, coalesce(l.position, 0))
    from daily_site_reports d left join dsr_progress_lines l on l.report_id = d.id
   where d.work_date between '2026-11-01' and '2026-11-30' and d.archived_at is null and d.superseded_at is null
     and d.status in ('waiting_check', 'submitted', 'returned', 'validated') and not (d.supersedes_id is not null and d.status <> 'validated')$q$)
  from unnest(array['a1','a2','a3','a4','a5','a6','a7','a8','a9','b1','b4']) u;
select is((select count(*)::int from direct_keys d where d.keys is null or d.keys like 'ERR%'), 0, 'the direct select works for every person who reads rows');
select is((select count(*)::int from direct_keys d where d.keys is distinct from pg_temp.keys('page_' || d.u)), 0,
  'REQ-30 the rows of the page equal a direct select, for every role');
select is((select array_length(string_to_array(keys, ','), 1) from direct_keys where u = 'a1'), 17, 'REQ-28 seventeen rows in the range for an organisation member');
select is(pg_temp.keys('page_a1'),
  (select string_agg(pg_temp.i(split_part(x, ':', 1))::text || ':' || split_part(x, ':', 2), ',' order by o)
     from unnest(array['0714:1', '0712:1', '0710:1', '0710:2', '0709:1', '0705:0', '0704:1', '0703:1', '0703:2', '0703:3', '0703:4', '0703:5', '0702:1', '0701:1', '0701:2', '0701:3', '0701:4']) with ordinality t(x, o)),
  'REQ-28 the order is date, report and position: a draft, an archived report, a replaced version and the corrections that wait are not listed');
select is((select (j ->> 'lines_all')::int from ans where k = 'page_a1'), 17, 'REQ-28 the page names the rows of the whole filter');
select is((select j ->> 'money_access' from ans where k = 'page_a1'), 'some', 'the Admin reads money on some project');

-- ── the money form of every row equals the revenue gate, for every role (INV-4, REQ-24, REQ-27, REQ-30) ───
create temp table gate (u text, project uuid, g boolean);
insert into gate
select u, pr, pg_temp.val('00' || u, format('select dsr_may_see_daily_revenue(%L)::text', pr))::boolean
  from unnest(array['a1','a2','a3','a4','a5','a6','a7','a8','a9','b1','b4']) u cross join (values (pg_temp.i('00c1')), (pg_temp.i('00c2'))) v(pr);
select is((select array_agg(u order by u) from gate where g and project = pg_temp.i('00c1')), array['a1', 'a2', 'a3', 'a4', 'a6', 'a7'],
  'REQ-24 on its own project: Admin, Finance, Executive, that project''s manager, the Project Control Manager and the Operational Manager read revenue');
select is((select array_agg(u order by u) from gate where g and project = pg_temp.i('00c2')), array['a1', 'a2', 'a3', 'a5', 'a6', 'a7'],
  'REQ-24 on the other project the other manager reads it and the first does not');
create temp table forms as
select g.u, g.project, g.g,
       count(x.r) as n,
       count(x.r) filter (where x.r ? 'money_hidden') as hidden_n,
       count(x.r) filter (where x.r ? 'rate' and x.r ? 'revenue' and x.r ? 'no_rate' and x.r ? 'stage_weight_pct' and x.r ? 'currency' and not x.r ? 'money_hidden') as full_n,
       count(x.r) filter (where not (x.r ? 'money_hidden' or x.r ? 'rate' or x.r ? 'revenue' or x.r ? 'no_rate' or x.r ? 'stage_weight_pct' or x.r ? 'currency')) as none_n
  from gate g join ans a on a.k = 'page_' || g.u
  left join lateral (select r from jsonb_array_elements(a.j -> 'rows') r where r ->> 'project_id' = g.project::text) x on true
 group by g.u, g.project, g.g;
select is((select count(*)::int from forms f
            where f.n <> case when f.project = pg_temp.i('00c1') then 15 else 2 end
               or case when f.g then f.full_n <> f.n
                       when (select bool_or(g2.g) from gate g2 where g2.u = f.u) then f.hidden_n <> f.n
                       else f.none_n <> f.n end), 0,
  'INV-4 the money form of every row equals the revenue gate, for every role: five keys, the lock only, or no money key at all');
select is((select count(*)::int from forms f where f.u in ('a8', 'a9', 'b1', 'b4') and f.none_n = f.n), 4 * 2,
  'REQ-27 REQ-30 a Construction Manager, an Engineer, the Quantity Surveyor and a Planner read no money key on any row');
select is((select j ->> 'money_access' from ans where k = 'page_a9'), 'none', 'INV-4 an Engineer: money access none');
select is((select array_agg(u order by u) from forms where project = pg_temp.i('00c1') and hidden_n = n), array['a5'], 'INV-4 only the manager of the other project sees the lock on the first project');
select is((select array_agg(u order by u) from forms where project = pg_temp.i('00c2') and hidden_n = n), array['a4'], 'INV-4 and the reverse');

-- ── what one row holds, as the Admin (REQ-28, REQ-39, REQ-13, REQ-07) ────────────────────────────────
select is((select array_agg(k order by k collate "C") from jsonb_object_keys(pg_temp.row_of('page_a1', '0801')) k),
  array['contract_item_code', 'contract_item_name', 'correction_waiting', 'crew_name', 'currency', 'description', 'end_time', 'extra', 'foreman_name', 'line_id', 'no_rate', 'note', 'position', 'project_id', 'project_name', 'quantity', 'rate', 'remark', 'removed', 'report_id', 'reported_quantity', 'revenue', 'scope_of_work', 'stage_label', 'stage_weight_pct', 'start_time', 'status', 'sub_area', 'unit', 'work_date', 'work_order_id', 'work_order_label'],
  'the row of a readable line has exactly the keys of the contract: the 27 base keys and the five money keys');
select is((select jsonb_build_object('rate', r -> 'rate', 'revenue', r -> 'revenue', 'no_rate', r -> 'no_rate', 'w', r -> 'stage_weight_pct', 'cur', r -> 'currency') from (select pg_temp.row_of('page_a1', '0801') r) x),
  '{"rate": 10, "revenue": 100, "no_rate": false, "w": null, "cur": "IDR"}'::jsonb, 'INV-5 a validated line: the contract rate, the frozen amount, no weight');
select is((select r -> 'work_order_label' from (select pg_temp.row_of('page_a1', '0801') r) x), '"WO-1 · Pipe run"'::jsonb, 'the work order label is its number and title');
select is((select jsonb_build_object('p', r -> 'project_name', 'f', r -> 'foreman_name', 'c', r -> 'crew_name', 's', r -> 'start_time', 'e', r -> 'end_time', 'code', r -> 'contract_item_code', 'name', r -> 'contract_item_name', 'q', r -> 'quantity', 'rq', r -> 'reported_quantity', 'u', r -> 'unit')
             from (select pg_temp.row_of('page_a1', '0801') r) x),
  '{"p": "DS site one", "f": "Rudi Foreman", "c": "Crew One", "s": "07:00", "e": "11:00", "code": "D1", "name": "Weld pipe", "q": 10, "rq": 10, "u": "m"}'::jsonb,
  'the names, the times, the item and the quantities of a line');
select is((select jsonb_build_object('rate', r -> 'rate', 'revenue', r -> 'revenue', 'no_rate', r -> 'no_rate', 'w', r -> 'stage_weight_pct', 'stage', r -> 'stage_label') from (select pg_temp.row_of('page_a1', '0804') r) x),
  '{"rate": 1000, "revenue": 1200, "no_rate": false, "w": 60, "stage": "Weld"}'::jsonb, 'a validated stage line: the full rate before the weight, the frozen amount, 60 percent');
select is((select jsonb_build_object('rate', r -> 'rate', 'revenue', r -> 'revenue', 'no_rate', r -> 'no_rate', 'w', r -> 'stage_weight_pct') from (select pg_temp.row_of('page_a1', '0824') r) x),
  '{"rate": 1000, "revenue": 400, "no_rate": false, "w": 40}'::jsonb, 'a stage line in process: revenue 400 at the weight in force on the work date (40, not the 50 of a later set)');
select is((select jsonb_build_object('rate', r -> 'rate', 'revenue', r -> 'revenue', 'no_rate', r -> 'no_rate') from (select pg_temp.row_of('page_a1', '0821') r) x),
  '{"rate": 10, "revenue": 30, "no_rate": false}'::jsonb, 'a line in process: the rate in force times the quantity');
select is((select jsonb_build_object('rate', r -> 'rate', 'revenue', r -> 'revenue', 'no_rate', r -> 'no_rate') from (select pg_temp.row_of('page_a1', '0822') r) x),
  '{"rate": null, "revenue": null, "no_rate": true}'::jsonb, 'REQ-39 an item without a rate in process: no rate, nothing added');
select is((select jsonb_build_object('rate', r -> 'rate', 'revenue', r -> 'revenue', 'no_rate', r -> 'no_rate') from (select pg_temp.row_of('page_a1', '0882') r) x),
  '{"rate": null, "revenue": null, "no_rate": true}'::jsonb, 'REQ-39 an item without a rate on a validated report: no rate, nothing added');
select is((select jsonb_build_object('rate', r -> 'rate', 'revenue', r -> 'revenue', 'no_rate', r -> 'no_rate', 'desc', r -> 'description', 'q', r -> 'quantity') from (select pg_temp.row_of('page_a1', '0823') r) x),
  '{"rate": null, "revenue": null, "no_rate": false, "desc": "Loose quantity", "q": 7}'::jsonb, 'a quantity without an item: no revenue, and not marked as lacking a rate');
select is((select jsonb_build_object('rate', r -> 'rate', 'revenue', r -> 'revenue', 'no_rate', r -> 'no_rate', 'q', r -> 'quantity', 'u', r -> 'unit') from (select pg_temp.row_of('page_a1', '0825') r) x),
  '{"rate": null, "revenue": 0, "no_rate": false, "q": null, "u": null}'::jsonb, 'an item without a quantity: revenue 0');
select is((select jsonb_build_object('rate', r -> 'rate', 'revenue', r -> 'revenue', 'no_rate', r -> 'no_rate', 'desc', r -> 'description', 'q', r -> 'quantity', 'item', r -> 'contract_item_name')
             from (select pg_temp.row_of('page_a1', '0802') r) x),
  '{"rate": null, "revenue": 0, "no_rate": false, "desc": "Clean site", "q": null, "item": null}'::jsonb, 'REQ-07 an activity line is a row, with revenue 0');
select is((select jsonb_build_object('revenue', r -> 'revenue', 'q', r -> 'quantity', 'rq', r -> 'reported_quantity', 'removed', r -> 'removed', 'rate', r -> 'rate', 'no_rate', r -> 'no_rate') from (select pg_temp.row_of('page_a1', '0803') r) x),
  '{"revenue": 0, "q": 0, "rq": 5, "removed": true, "rate": null, "no_rate": false}'::jsonb, 'REQ-13 a removed line is a row with quantity 0, its reported quantity and revenue 0');
select is((select count(*)::int from ans a, jsonb_array_elements(a.j -> 'rows') r where a.k = 'page_a1' and r ->> 'report_id' = pg_temp.i('0701')::text), 4, 'REQ-28 a normal, an activity, a removed and a stage line are four rows');
select is((select jsonb_build_object('line', r -> 'line_id', 'pos', r -> 'position', 'note', r -> 'note', 'rate', r -> 'rate', 'revenue', r -> 'revenue', 'no_rate', r -> 'no_rate',
                                      'w', r -> 'stage_weight_pct', 'cur', r -> 'currency', 's', r -> 'start_time', 'e', r -> 'end_time', 'status', r -> 'status')
             from (select pg_temp.row_of_report('page_a1', '0705') r) x),
  '{"line": null, "pos": 0, "note": "Rain stopped work", "rate": null, "revenue": null, "no_rate": false, "w": null, "cur": "IDR", "s": "07:00", "e": "09:00", "status": "returned"}'::jsonb,
  'REQ-38 a report without a line is one row with its own times and its note, in the form of its project');
select is((select jsonb_build_object('cur', r -> 'currency', 'rate', r -> 'rate', 'revenue', r -> 'revenue') from (select pg_temp.row_of('page_a1', '0811') r) x),
  '{"cur": "USD", "rate": 4, "revenue": 20}'::jsonb, 'REQ-33 a line of a work order in another currency carries that currency');
-- corrections
select is((select array_agg(distinct r ->> 'report_id') from ans a, jsonb_array_elements(a.j -> 'rows') r where a.k = 'page_a1' and (r -> 'correction_waiting')::boolean),
  array[pg_temp.i('0710')::text, pg_temp.i('0712')::text], 'REQ-29 a validated report whose correction waits (sent, or waiting for its check) is listed with the mark, and nothing else is marked');
select is((select count(*)::int from ans a, jsonb_array_elements(a.j -> 'rows') r where a.k = 'page_a1' and r ->> 'report_id' in (pg_temp.i('0711')::text, pg_temp.i('0713')::text, pg_temp.i('0715')::text, pg_temp.i('0708')::text,
            pg_temp.i('0706')::text, pg_temp.i('0707')::text)), 0, 'REQ-28 REQ-29 neither a correction that waits, a draft correction, a replaced version, a draft nor an archived report is listed');
select is((select jsonb_build_object('q', r -> 'quantity', 'rev', r -> 'revenue', 'cw', r -> 'correction_waiting') from (select pg_temp.row_of('page_a1', '0871') r) x),
  '{"q": 8, "rev": 80, "cw": false}'::jsonb, 'REQ-28 a validated correction is listed in place of the version it replaced');
select is((select jsonb_build_object('q', r -> 'quantity', 'rev', r -> 'revenue', 'cw', r -> 'correction_waiting') from (select pg_temp.row_of('page_a1', '0881') r) x),
  '{"q": 5, "rev": 50, "cw": true}'::jsonb, 'REQ-29 the validated lines stay while a correction waits, never the lines of the correction');
-- organisation columns
select is((select j -> 'columns' from ans where k = 'page_a1'),
  jsonb_build_array(jsonb_build_object('id', pg_temp.i('2c01'), 'label', 'Sub item', 'kind', 'text', 'options', '[]'::jsonb, 'sort_order', 1),
                    jsonb_build_object('id', pg_temp.i('2c02'), 'label', 'Weld inch', 'kind', 'number', 'options', '[]'::jsonb, 'sort_order', 2)),
  'REQ-35 the page names the active organisation columns in order, and not the archived one');
select is((select r -> 'extra' from (select pg_temp.row_of('page_a1', '0801') r) x), jsonb_build_object(pg_temp.i('2c01')::text, null, pg_temp.i('2c02')::text, 6),
  'REQ-11 the value of each active column, a null for an empty one, and no key for the archived column');
select is((select r -> 'extra' from (select pg_temp.row_of('page_a1', '0821') r) x), jsonb_build_object(pg_temp.i('2c01')::text, null, pg_temp.i('2c02')::text, null), 'REQ-11 a line without values has a key for every active column');
select is((select r -> 'extra' from (select pg_temp.row_of_report('page_a1', '0705') r) x), jsonb_build_object(pg_temp.i('2c01')::text, null, pg_temp.i('2c02')::text, null), 'REQ-11 so does a report without lines');
select is((select count(*)::int from ans where k like 'page_%' and j::text ~* 'cost|margin|profit'), 0, 'REQ-26 no answer holds a cost figure');

-- ── totals (REQ-33, INV-5, INV-4) ────────────────────────────────────────────────────────────────────
select is((select j from ans where k = 'tot_a1'),
  '{"money_access": "some", "lines_all": 17, "lines_readable": 17, "lines_hidden": 0,
    "validated": {"lines_all": 10, "lines_readable": 10, "amounts": [{"currency": "IDR", "amount": 1460.00, "lines": 9}, {"currency": "USD", "amount": 20.00, "lines": 1}]},
    "in_process": {"lines_all": 7, "lines_readable": 7, "amounts": [{"currency": "IDR", "amount": 430.00, "lines": 6}, {"currency": "USD", "amount": 8.00, "lines": 1}]},
    "no_rate_lines": 2, "not_checked_lines": 1, "status_counts": {"waiting_check": 1, "submitted": 5, "returned": 1, "validated": 10}}'::jsonb,
  'REQ-33 the Admin''s totals: validated apart from in process, one amount for each currency, never added together');
select is((select count(*)::int from ans where k in ('tot_a2', 'tot_a3', 'tot_a6', 'tot_a7') and j is distinct from (select j from ans where k = 'tot_a1')), 0,
  'REQ-24 Finance, the Executive, the Project Control Manager and the Operational Manager read the same totals as the Admin');
select is((select count(*)::int from ans where k in ('page_a2', 'page_a3', 'page_a6', 'page_a7') and j is distinct from (select j from ans where k = 'page_a1')), 0,
  'REQ-24 and the same page');
select is((select j from ans where k = 'tot_a4'),
  '{"money_access": "some", "lines_all": 17, "lines_readable": 15, "lines_hidden": 2,
    "validated": {"lines_all": 10, "lines_readable": 9, "amounts": [{"currency": "IDR", "amount": 1460.00, "lines": 9}]},
    "in_process": {"lines_all": 7, "lines_readable": 6, "amounts": [{"currency": "IDR", "amount": 430.00, "lines": 6}]},
    "no_rate_lines": 2, "not_checked_lines": 1, "status_counts": {"waiting_check": 1, "submitted": 5, "returned": 1, "validated": 10}}'::jsonb,
  'INV-4 a Project Manager of one project: the counts of every project, the money and the currencies of the managed project only');
select is((select j from ans where k = 'tot_a5'),
  '{"money_access": "some", "lines_all": 17, "lines_readable": 2, "lines_hidden": 15,
    "validated": {"lines_all": 10, "lines_readable": 1, "amounts": [{"currency": "USD", "amount": 20.00, "lines": 1}]},
    "in_process": {"lines_all": 7, "lines_readable": 1, "amounts": [{"currency": "USD", "amount": 8.00, "lines": 1}]},
    "no_rate_lines": 0, "not_checked_lines": 1, "status_counts": {"waiting_check": 1, "submitted": 5, "returned": 1, "validated": 10}}'::jsonb,
  'INV-4 the other manager: no rupiah amount, no unrated line of the first project, and a currency of the managed project only');
select is((select count(*)::int from ans where k in ('tot_a8', 'tot_a9', 'tot_b1', 'tot_b4')
            and j is distinct from '{"money_access": "none", "lines_all": 17, "validated": {"lines_all": 10}, "in_process": {"lines_all": 7}, "not_checked_lines": 1,
                                      "status_counts": {"waiting_check": 1, "submitted": 5, "returned": 1, "validated": 10}}'::jsonb), 0,
  'INV-4 REQ-27 REQ-30 who reads no revenue gets counts and no money key: no amount, no readable count, no hidden count, no unrated count');
select is((select j from ans where k = 'tot_b9'),
  '{"money_access": "some", "lines_all": 1, "lines_readable": 1, "lines_hidden": 0,
    "validated": {"lines_all": 1, "lines_readable": 1, "amounts": [{"currency": "IDR", "amount": 0, "lines": 1}]},
    "in_process": {"lines_all": 0, "lines_readable": 0},
    "no_rate_lines": 0, "not_checked_lines": 0, "status_counts": {"waiting_check": 0, "submitted": 0, "returned": 0, "validated": 1}}'::jsonb,
  'INV-2 a person of another organisation reads that organisation only, and none of this one');
-- INV-5: the validated total equals the validated revenue of the same work orders over all dates
select is((select (a ->> 'amount')::numeric from ans t, jsonb_array_elements(t.j -> 'validated' -> 'amounts') a where t.k = 'tot_a1' and a ->> 'currency' = 'IDR'),
  pg_temp.val('00a1', format('select work_order_validated_revenue(%L)', pg_temp.i('0401')))::numeric, 'INV-5 the validated total of the first currency equals the validated revenue of its work order');
select is((select (a ->> 'amount')::numeric from ans t, jsonb_array_elements(t.j -> 'validated' -> 'amounts') a where t.k = 'tot_a1' and a ->> 'currency' = 'USD'),
  pg_temp.val('00a1', format('select work_order_validated_revenue(%L)', pg_temp.i('0402')))::numeric, 'INV-5 and of the other');
select is((select sum((r ->> 'revenue')::numeric) from ans a, jsonb_array_elements(a.j -> 'rows') r where a.k = 'page_a1' and r ->> 'status' = 'validated' and r ->> 'currency' = 'IDR'),
  (select (a ->> 'amount')::numeric from ans t, jsonb_array_elements(t.j -> 'validated' -> 'amounts') a where t.k = 'tot_a1' and a ->> 'currency' = 'IDR'), 'INV-5 the rows add up to the validated total');

-- ── the day figures, over the whole day (INV-4) ─────────────────────────────────────────────────────
select is((select d from ans a, jsonb_array_elements(a.j -> 'days') d where a.k = 'page_a1' and d ->> 'work_date' = '2026-11-10'),
  '{"work_date": "2026-11-10", "lines_all": 5, "lines_hidden": 0, "lines_readable": 5,
    "validated": [{"currency": "IDR", "amount": 1300.00, "lines": 4}, {"currency": "USD", "amount": 20.00, "lines": 1}], "in_process": []}'::jsonb,
  'REQ-33 a day of two currencies: one amount for each, never added');
select is((select array_agg(d ->> 'work_date' order by ord) from ans a, jsonb_array_elements(a.j -> 'days') with ordinality t(d, ord) where a.k = 'page_a1'),
  array['2026-11-18', '2026-11-17', '2026-11-16', '2026-11-15', '2026-11-12', '2026-11-11', '2026-11-10'], 'the days are sorted by date, newest first');
select is((select d from ans a, jsonb_array_elements(a.j -> 'days') d where a.k = 'page_a4' and d ->> 'work_date' = '2026-11-10'),
  '{"work_date": "2026-11-10", "lines_all": 5, "lines_hidden": 1, "lines_readable": 4,
    "validated": [{"currency": "IDR", "amount": 1300.00, "lines": 4}], "in_process": []}'::jsonb,
  'INV-4 a day with a line of another project: the day adds managed lines only, and the other currency is absent');
select is((select d from ans a, jsonb_array_elements(a.j -> 'days') d where a.k = 'page_a5' and d ->> 'work_date' = '2026-11-12'),
  '{"work_date": "2026-11-12", "lines_all": 1, "lines_hidden": 1, "lines_readable": 0}'::jsonb,
  'INV-4 a day with no readable line carries no amount, so the screen shows the lock');
select is((select d from ans a, jsonb_array_elements(a.j -> 'days') d where a.k = 'page_a9' and d ->> 'work_date' = '2026-11-10'),
  '{"work_date": "2026-11-10", "lines_all": 5}'::jsonb, 'INV-4 a person who reads no revenue gets the number of lines of a day and nothing more');

-- ── INV-4: a filter on one hidden project returns no figure from which to subtract ───────────────────
do $$ begin perform pg_temp.ask('a4_hidden', '00a4', 'daily_sales_page', pg_temp.rng(jsonb_build_object('project_ids', jsonb_build_array(pg_temp.i('00c2')), 'limit', 1000))); end $$;
do $$ begin perform pg_temp.ask('a4_hidden_t', '00a4', 'daily_sales_totals', pg_temp.rng(jsonb_build_object('project_ids', jsonb_build_array(pg_temp.i('00c2'))))); end $$;
select is((select j from ans where k = 'a4_hidden_t'),
  '{"money_access": "some", "lines_all": 2, "lines_readable": 0, "lines_hidden": 2, "validated": {"lines_all": 1, "lines_readable": 0}, "in_process": {"lines_all": 1, "lines_readable": 0},
    "no_rate_lines": 0, "not_checked_lines": 1, "status_counts": {"waiting_check": 1, "submitted": 0, "returned": 0, "validated": 1}}'::jsonb,
  'INV-4 a filter on a hidden project: the counts stay, there is no amount, no Rp 0 and no unrated count');
select is((select count(*)::int from ans a, jsonb_array_elements(a.j -> 'rows') r where a.k = 'a4_hidden' and r ->> 'money_hidden' = 'true' and (select count(*) from jsonb_object_keys(r) k where k in ('rate', 'revenue', 'no_rate', 'stage_weight_pct', 'currency')) = 0), 2,
  'INV-4 both rows of the hidden project carry money_hidden and no other money key');
select is((select count(*)::int from ans a, jsonb_array_elements(a.j -> 'days') d where a.k = 'a4_hidden' and (d ? 'validated' or d ? 'in_process')), 0, 'INV-4 and no day of it carries an amount');
select is((select (j ->> 'lines_all')::int from ans where k = 'a4_hidden'), 2, 'INV-4 the line count of the filter stays');
-- a period in which the manager's own project has no report: every row is a lock, and the answer still says money access some
do $$ begin perform pg_temp.ask('a5_lock', '00a5', 'daily_sales_page', '{"from": "2026-11-12", "to": "2026-11-12", "limit": 50}'); end $$;
do $$ begin perform pg_temp.ask('a5_lock_t', '00a5', 'daily_sales_totals', '{"from": "2026-11-12", "to": "2026-11-12"}'); end $$;
select is((select j ->> 'money_access' from ans where k = 'a5_lock'), 'some', 'INV-4 a period with only projects the caller may not read keeps money access some, and so the lock and its caption');
select is((select count(*)::int from ans a, jsonb_array_elements(a.j -> 'rows') r where a.k = 'a5_lock' and r ->> 'money_hidden' = 'true'), 1, 'INV-4 and the row carries the lock only');
select is((select j -> 'lines_readable' from ans where k = 'a5_lock_t'), '0'::jsonb, 'INV-4 the totals of that period: money access some, no readable line, no amount');
select is((select j ->> 'money_access' from ans where k = 'a5_lock_t'), 'some', 'INV-4 the totals of that period keep money access some');
-- the no_rate filter and money_only
do $$ begin perform pg_temp.ask('a1_nr', '00a1', 'daily_sales_page', pg_temp.rng('{"no_rate": true, "limit": 1000}')); end $$;
do $$ begin perform pg_temp.ask('a4_nr', '00a4', 'daily_sales_page', pg_temp.rng('{"no_rate": true, "limit": 1000}')); end $$;
do $$ begin perform pg_temp.ask('a5_nr', '00a5', 'daily_sales_page', pg_temp.rng('{"no_rate": true, "limit": 1000}')); end $$;
do $$ begin perform pg_temp.ask('a9_nr', '00a9', 'daily_sales_page', pg_temp.rng('{"no_rate": true, "limit": 1000}')); end $$;
select is(pg_temp.keys('a1_nr'), pg_temp.i('0710')::text || ':2,' || pg_temp.i('0703')::text || ':2', 'REQ-39 the no_rate filter lists the lines without a rate, validated or not');
select is(pg_temp.keys('a4_nr'), pg_temp.keys('a1_nr'), 'REQ-39 the manager of the project sees the same two');
select is((select (j ->> 'lines_all')::int from ans where k = 'a5_nr'), 0, 'INV-4 the no_rate filter never returns a row of a project the caller may not read');
select is((select (j ->> 'lines_all')::int from ans where k = 'a9_nr'), 0, 'INV-4 and a person who reads no revenue gets no row');
do $$ begin perform pg_temp.ask('a4_mo', '00a4', 'daily_sales_page', pg_temp.rng('{"money_only": true, "limit": 1000}')); end $$;
do $$ begin perform pg_temp.ask('a4_mo_t', '00a4', 'daily_sales_totals', pg_temp.rng('{"money_only": true}')); end $$;
do $$ begin perform pg_temp.ask('a9_mo', '00a9', 'daily_sales_page', pg_temp.rng('{"money_only": true, "limit": 1000}')); end $$;
select is((select (j ->> 'lines_all')::int from ans where k = 'a4_mo'), 15, 'INV-4 money_only lists the projects the caller reads revenue of');
select is((select count(*)::int from ans a, jsonb_array_elements(a.j -> 'rows') r where a.k = 'a4_mo' and r ->> 'project_id' <> pg_temp.i('00c1')::text), 0, 'INV-4 and no row of another project');
select is((select (j ->> 'lines_all')::int from ans where k = 'a4_mo_t'), 15, 'INV-4 the totals under money_only count the same rows');
select is((select (j ->> 'lines_all')::int from ans where k = 'a9_mo'), 0, 'INV-4 money_only lists nothing for a person who reads no revenue');

-- ── filters (REQ-31, REQ-32) ─────────────────────────────────────────────────────────────────────────
create function pg_temp.n(p jsonb) returns int language plpgsql as $$
begin
  perform pg_temp.ask('f_n', '00a1', 'daily_sales_page', pg_temp.rng(p || '{"limit": 1000}'));
  return (select (j ->> 'lines_all')::int from ans where k = 'f_n');
end $$;
create function pg_temp.tn(p jsonb) returns int language plpgsql as $$
begin
  perform pg_temp.ask('f_tn', '00a1', 'daily_sales_totals', pg_temp.rng(p));
  return (select (j ->> 'lines_all')::int from ans where k = 'f_tn');
end $$;
create function pg_temp.fk(p jsonb) returns text language plpgsql as $$
begin
  perform pg_temp.ask('f_k', '00a1', 'daily_sales_page', pg_temp.rng(p || '{"limit": 1000}'));
  return pg_temp.keys('f_k');
end $$;
select is(pg_temp.n('{"status": "validated"}'), 10, 'REQ-32 the validated view');
select is(pg_temp.n('{"status": "submitted"}'), 5, 'REQ-32 the not validated view');
select is(pg_temp.n('{"status": "waiting_check"}'), 1, 'REQ-32 the not checked view');
select is(pg_temp.n('{"status": "returned"}'), 1, 'REQ-32 the returned view');
select is(pg_temp.n('{"status": "in_process"}'), 7, 'REQ-32 in process is every listed state that is not validated');
select is(pg_temp.n('{"project_ids": ["31890000-0000-0000-0000-0000000000c2"]}'), 2, 'REQ-31 the project filter');
select is(pg_temp.n('{"work_order_id": "31890000-0000-0000-0000-000000000402"}'), 2, 'REQ-31 the work order filter');
select is(pg_temp.n('{"foreman_person_id": "31890000-0000-0000-0000-000000001f01"}'), 4, 'REQ-31 the foreman filter');
select is(pg_temp.n('{"crew_id": "31890000-0000-0000-0000-000000001c01"}'), 4, 'REQ-31 the crew filter');
select is(pg_temp.tn('{"work_order_id": "31890000-0000-0000-0000-000000000402"}'), 2, 'REQ-31 the totals take the work order filter');
select is(pg_temp.tn('{"foreman_person_id": "31890000-0000-0000-0000-000000001f01"}'), 4, 'REQ-31 the totals take the foreman filter');
select is(pg_temp.tn('{"crew_id": "31890000-0000-0000-0000-000000001c01"}'), 4, 'REQ-31 the totals take the crew filter');
select is(pg_temp.n('{"from": "2026-11-11", "to": "2026-11-11"}'), 6, 'REQ-31 the period is inclusive on both days');
select is(pg_temp.n('{"from": "2026-12-01", "to": "2026-12-31"}'), 0, 'a period without rows is an empty answer');
select is((select j -> 'rows' from ans where k = 'f_n'), '[]'::jsonb, 'an empty period has no rows, and the answer says so');
select is((select j -> 'days' from ans where k = 'f_n'), '[]'::jsonb, 'and no day');
select is((select j -> 'next_cursor' from ans where k = 'f_n'), 'null'::jsonb, 'and no cursor');
select is(pg_temp.n('{"project_ids": ["31890000-0000-0000-0000-0000000000c9"]}'), 0, 'INV-2 a project of another organisation lists nothing');
select is(pg_temp.n('{"project_ids": []}'), 17, 'an empty project list is no filter');
do $$ begin perform pg_temp.ask('a1_pc2', '00a1', 'daily_sales_page', pg_temp.rng('{"project_ids": ["31890000-0000-0000-0000-0000000000c1"], "limit": 1000}')); end $$;
select is((select (j ->> 'project_count')::int from ans where k = 'page_a1'), 2, 'REQ-35 two projects in the list: the project column shows');
select is((select (j ->> 'project_count')::int from ans where k = 'a1_pc2'), 1, 'REQ-35 one project: no project column');
select is((select (j ->> 'project_count')::int from ans where k = 'a4_nr'), 1, 'REQ-35 the project count honours every filter key, the no_rate filter too');
-- the status filter changes the page and its days, and leaves the totals whole
do $$ begin perform pg_temp.ask('a1_val', '00a1', 'daily_sales_page', pg_temp.rng('{"status": "validated", "limit": 1000}')); end $$;
do $$ begin perform pg_temp.ask('a1_val_t', '00a1', 'daily_sales_totals', pg_temp.rng('{"status": "validated", "no_rate": true}')); end $$;
select is((select j from ans where k = 'a1_val_t'), (select j from ans where k = 'tot_a1'), 'REQ-32 the totals ignore the view, so the counts and the figures stay whole');
select is((select count(*)::int from ans a, jsonb_array_elements(a.j -> 'days') d where a.k = 'a1_val' and d ->> 'work_date' = '2026-11-11'), 0, 'REQ-32 a day with no validated row is not in the validated view');
select is((select d -> 'in_process' from ans a, jsonb_array_elements(a.j -> 'days') d where a.k = 'a1_val' and d ->> 'work_date' = '2026-11-10'), '[]'::jsonb,
  'REQ-32 under the validated view the in process amount of a day is an empty list');

-- ── a cursor walk returns every row once, and a day that continues is whole (REQ-28) ─────────────────
do $$
declare c jsonb := null; n int := 0;
begin
  loop
    n := n + 1;
    perform pg_temp.ask('walk_' || n, '00a1', 'daily_sales_page', pg_temp.rng(jsonb_build_object('limit', 5) || case when c is null then '{}'::jsonb else jsonb_build_object('cursor', c) end));
    select j -> 'next_cursor' into c from ans where k = 'walk_' || n;
    exit when c is null or jsonb_typeof(c) = 'null' or n > 10;
  end loop;
end $$;
select is((select count(*)::int from ans where k like 'walk\_%'), 4, 'REQ-28 seventeen rows at five a page are four pages');
select is((select array_agg(jsonb_array_length(j -> 'rows') order by k) from ans where k like 'walk\_%'), array[5, 5, 5, 2], 'REQ-28 the pages hold 5, 5, 5 and 2 rows');
select is((select string_agg(pg_temp.keys(k), ',' order by k) from ans where k like 'walk\_%'), pg_temp.keys('page_a1'), 'REQ-28 the pages together are every row, once, in the same order as one big page');
select is((select j -> 'next_cursor' from ans where k = 'walk_4'), 'null'::jsonb, 'REQ-28 the last page has no cursor');
select is((select j -> 'next_cursor' from ans where k = 'walk_1'), jsonb_build_object('work_date', '2026-11-15', 'report_id', pg_temp.i('0709'), 'position', 1), 'the cursor is the last row of the page');
select is((select count(*)::int from ans where k like 'walk\_%' and (j ->> 'lines_all')::int <> 17), 0, 'every page names the rows of the whole filter');
select is((select d from ans a, jsonb_array_elements(a.j -> 'days') d where a.k = 'walk_2' and d ->> 'work_date' = '2026-11-11'),
  (select d from ans a, jsonb_array_elements(a.j -> 'days') d where a.k = 'walk_3' and d ->> 'work_date' = '2026-11-11'),
  'REQ-33 a day that continues on the next page has the same figures on both pages');
select is((select d from ans a, jsonb_array_elements(a.j -> 'days') d where a.k = 'walk_2' and d ->> 'work_date' = '2026-11-11'),
  '{"work_date": "2026-11-11", "lines_all": 6, "lines_hidden": 0, "lines_readable": 6, "validated": [], "in_process": [{"currency": "IDR", "amount": 430.00, "lines": 5}, {"currency": "USD", "amount": 8.00, "lines": 1}]}'::jsonb,
  'REQ-33 and they cover the whole day, also the rows before and after the page');

-- ── the currency list: the organisation currency first ───────────────────────────────────────────────
update organizations set default_currency = 'USD' where id = pg_temp.i('000a');
do $$ begin perform pg_temp.ask('tot_a1_usd', '00a1', 'daily_sales_totals', pg_temp.rng()); end $$;
update organizations set default_currency = 'IDR' where id = pg_temp.i('000a');
select is((select array_agg(a ->> 'currency' order by ord) from ans t, jsonb_array_elements(t.j -> 'validated' -> 'amounts') with ordinality x(a, ord) where t.k = 'tot_a1_usd'), array['USD', 'IDR'],
  'REQ-33 the organisation currency comes first');
select is((select array_agg(a ->> 'currency' order by ord) from ans t, jsonb_array_elements(t.j -> 'validated' -> 'amounts') with ordinality x(a, ord) where t.k = 'tot_a1'), array['IDR', 'USD'], 'REQ-33 and it is the organisation currency, not the alphabet');

-- ── REQ-27, REQ-30: the checker setting and the Quantity Surveyor switch change nothing here ──────────
update organizations set dsr_checker_sees_revenue = true, qs_report_revenue_enabled = true where id = pg_temp.i('000a');
do $$
declare u text;
begin
  foreach u in array array['a8','a9','b1','b4'] loop
    perform pg_temp.ask('page2_' || u, '00' || u, 'daily_sales_page', pg_temp.rng('{"limit":1000}'));
    perform pg_temp.ask('tot2_' || u, '00' || u, 'daily_sales_totals', pg_temp.rng());
  end loop;
end $$;
select is((select count(*)::int from ans a join ans b on b.k = replace(a.k, 'page2_', 'page_') and b.j is not distinct from a.j where a.k like 'page2\_%'), 4,
  'REQ-27 REQ-30 with the checker setting and the Quantity Surveyor switch on, the page of each of the four is the same: still no money');
select is((select count(*)::int from ans a join ans b on b.k = replace(a.k, 'tot2_', 'tot_') and b.j is not distinct from a.j where a.k like 'tot2\_%'), 4, 'REQ-27 REQ-30 and so are the totals');
update organizations set dsr_checker_sees_revenue = false, qs_report_revenue_enabled = false where id = pg_temp.i('000a');
select is((select prosrc ~ 'dsr_may_see_daily_revenue\(j\.id\)' and prosrc !~ 'dsr_may_see_revenue' and prosrc !~ 'checker_sees' from pg_proc where oid = 'public.daily_sales_page(jsonb)'::regprocedure), true,
  'the page asks the new gate and not the old one, and reads no checker setting');
select is((select prosrc ~ 'dsr_may_see_daily_revenue\(j\.id\)' and prosrc !~ 'dsr_may_see_revenue' and prosrc !~ 'checker_sees' from pg_proc where oid = 'public.daily_sales_totals(jsonb)'::regprocedure), true,
  'and so do the totals');
select is((select (length(prosrc) - length(replace(prosrc, 'dsr_may_see_daily_revenue', ''))) / length('dsr_may_see_daily_revenue') from pg_proc where oid = 'public.daily_sales_page(jsonb)'::regprocedure), 2,
  'INV-4 the gate is asked in two places only in the page: for the projects of the period, and for money access of the organisation');

-- ── tenancy (INV-2) ──────────────────────────────────────────────────────────────────────────────────
select is(pg_temp.keys('page_b9'), pg_temp.i('0791')::text || ':1', 'INV-2 a person of another organisation reads that organisation''s one row');
select is((select j -> 'columns' from ans where k = 'page_b9'), '[]'::jsonb, 'REQ-35 the columns are those of the caller''s own organisation');
select is((select j -> 'days' from ans where k = 'page_b9'),
  '[{"work_date": "2026-11-10", "lines_all": 1, "lines_hidden": 0, "lines_readable": 1, "validated": [{"currency": "IDR", "amount": 0, "lines": 1}], "in_process": []}]'::jsonb,
  'INV-2 and its day holds that row only');
select is((select count(*)::int from ans where k like 'page\_%' and k <> 'page_b9' and j::text like '%' || pg_temp.i('0791')::text || '%'), 0, 'INV-2 no person of this organisation reads a row of the other');
select is((select count(*)::int from ans where k like 'page\_%' and k <> 'page_b9' and j::text like '%another organisation%'), 0, 'INV-2 nor the line of the other organisation that sits on a report of this one');

-- ── bad input is refused with 22023 and a text that never repeats the value ───────────────────────────
create temp table bad (n int, p jsonb);
insert into bad values
  (1, '{}'), (2, '{"from": "2026-11-01"}'), (3, '{"from": "2026-11-30", "to": "2026-11-01"}'), (4, '{"from": "2026-13-45junk", "to": "2026-11-30"}'),
  (5, '{"from": 20261101, "to": "2026-11-30"}'), (6, '{"from": "2026-11-01", "to": "2026-11-30", "project_ids": "junk"}'),
  (7, '{"from": "2026-11-01", "to": "2026-11-30", "project_ids": ["junk-id"]}'), (8, '{"from": "2026-11-01", "to": "2026-11-30", "status": "junk-draft"}'),
  (9, '{"from": "2026-11-01", "to": "2026-11-30", "limit": 0}'), (10, '{"from": "2026-11-01", "to": "2026-11-30", "limit": 1001}'),
  (11, '{"from": "2026-11-01", "to": "2026-11-30", "limit": "junk"}'), (12, '{"from": "2026-11-01", "to": "2026-11-30", "limit": 1.5}'),
  (13, '{"from": "2026-11-01", "to": "2026-11-30", "cursor": {"work_date": "2026-11-10"}}'),
  (14, '{"from": "2026-11-01", "to": "2026-11-30", "cursor": {"work_date": "2026-11-10", "report_id": "31890000-0000-0000-0000-000000000701", "position": -1}}'),
  (15, '{"from": "2026-11-01", "to": "2026-11-30", "work_order_id": "junk-id"}'), (16, '{"from": "2026-11-01", "to": "2026-11-30", "no_rate": "junk-yes"}'),
  (17, '[]'), (18, 'null'), (19, '{"from": "2026-11-01", "to": "2026-11-30", "cursor": {"work_date": "2026-11-10", "report_id": "junk-id", "position": 1}}'),
  (20, '{"from": "2026-11-01", "to": "2026-11-30", "money_only": "junk-yes"}'), (21, '{"from": "2026-11-01", "to": "2026-11-30", "crew_id": 5}'),
  (22, '{"from": "2026-02-30", "to": "2026-11-30"}');
do $$
declare r record;
begin
  for r in select * from bad loop
    perform pg_temp.ask('bad_p_' || r.n, '00a1', 'daily_sales_page', r.p);
    perform pg_temp.ask('bad_t_' || r.n, '00a1', 'daily_sales_totals', r.p);
  end loop;
  perform pg_temp.ask('bad_p_null', '00a1', 'daily_sales_page', null);
  perform pg_temp.ask('bad_t_null', '00a1', 'daily_sales_totals', null);
  perform pg_temp.ask('bad_p_501', '00a1', 'daily_sales_page', pg_temp.rng(jsonb_build_object('project_ids', (select jsonb_agg(pg_temp.i('00c1')) from generate_series(1, 501)))));
end $$;
select is((select count(*)::int from ans where k like 'bad\_p\_%' and err !~ '^22023 '), 0, 'a bad page filter is always refused with 22023');
select is((select count(*)::int from ans where k like 'bad\_t\_%' and k not in ('bad_t_9', 'bad_t_10', 'bad_t_11', 'bad_t_12', 'bad_t_13', 'bad_t_14', 'bad_t_19') and err !~ '^22023 '), 0,
  'a bad totals filter is always refused with 22023 (the page keys, limit and cursor, are not read by the totals)');
select is((select count(*)::int from ans where k like 'bad\_%' and (err ~* 'junk|2026-13|2026-02-30|20261101|invalid input|syntax' or err is null) and k not in ('bad_t_9', 'bad_t_10', 'bad_t_11', 'bad_t_12', 'bad_t_13', 'bad_t_14', 'bad_t_19')), 0,
  'a refusal never repeats the value that was sent, and never shows a raw cast error');
select is((select count(*)::int from ans where k in ('bad_t_9', 'bad_t_10', 'bad_t_11', 'bad_t_12', 'bad_t_13', 'bad_t_14', 'bad_t_19') and err is not null), 0, 'the totals do not read limit or cursor');
select is((select err from ans where k = 'bad_p_1'), '22023 daily sales: from is required', 'a missing from is named');
select is((select err from ans where k = 'bad_p_2'), '22023 daily sales: to is required', 'a missing to is named');
select is((select err from ans where k = 'bad_p_3'), '22023 daily sales: from is after to', 'a from after to is named');
select is((select err from ans where k = 'bad_p_501'), '22023 daily sales: project_ids must be a list of at most 500 ids', 'a list of more than 500 projects is refused');
select is((select count(*)::int from ans where k in ('bad_p_null', 'bad_t_null') and err ~ '^22023 '), 2, 'no filter at all is refused with 22023');

-- ── review of the reads: whole numbers sent as 1.0 or 1e2, amounts, other organisations, money access ──────────────────────
do $$ begin
  perform pg_temp.ask('lim_1', '00a1', 'daily_sales_page', pg_temp.rng('{"limit": 1.0}'));
  perform pg_temp.ask('lim_2', '00a1', 'daily_sales_page', pg_temp.rng('{"limit": 1e2}'));
  perform pg_temp.ask('lim_3', '00a1', 'daily_sales_page', pg_temp.rng(jsonb_build_object('limit', 5, 'cursor', jsonb_build_object('work_date', '2026-11-18', 'report_id', pg_temp.i('0714'), 'position', 1.0))));
  perform pg_temp.ask('dec_a1', '00a1', 'daily_sales_page', '{"from":"2027-01-01","to":"2027-01-31","limit":1000}');
  perform pg_temp.ask('dect_a1', '00a1', 'daily_sales_totals', '{"from":"2027-01-01","to":"2027-01-31"}');
end $$;
select is((select jsonb_array_length(j -> 'rows') from ans where k = 'lim_1'), 1, 'a limit sent as 1.0 is the whole number 1');
select is((select err from ans where k = 'lim_2'), null, 'a limit sent as 1e2 is accepted as 100');
select is((select err from ans where k = 'lim_3'), null, 'a cursor position sent as 1.0 is accepted');
-- INV-5: the amounts of an in-process report equal dsr_report_revenue, with a fractional quantity, a fractional rate and a stage
select is((select sum((r ->> 'revenue')::numeric) from ans a, jsonb_array_elements(a.j -> 'rows') r where a.k = 'dec_a1' and r ->> 'report_id' = pg_temp.i('0716')::text),
  pg_temp.val('00a1', format('select sum(amount) from dsr_report_revenue(%L)', pg_temp.i('0716')))::numeric, 'INV-5 the in-process amounts of a report equal dsr_report_revenue, fractional quantity and rate');
select is((select jsonb_agg((r ->> 'revenue')::numeric order by (r ->> 'position')::int) from ans a, jsonb_array_elements(a.j -> 'rows') r where a.k = 'dec_a1' and r ->> 'report_id' = pg_temp.i('0716')::text),
  '[29.33, 750.00]'::jsonb, 'INV-5 2.375 at 12.35 is 29.33 and 1.5 at the stage rate of the day is 750');
select is((select (a ->> 'amount')::numeric from ans t, jsonb_array_elements(t.j -> 'in_process' -> 'amounts') a where t.k = 'dect_a1' and a ->> 'currency' = 'IDR'), 779.33,
  'INV-5 the in-process total of January is the sum of the two amounts');
-- a report of this organisation that names a work order of another organisation: nowhere, and the count equals the rows
select is((select count(*)::int from ans a, jsonb_array_elements(a.j -> 'rows') r where a.k = 'dec_a1' and r ->> 'report_id' = pg_temp.i('0793')::text), 0, 'INV-2 a report that names a work order of another organisation is not listed');
select is((select (j ->> 'lines_all')::int from ans where k = 'dec_a1'), (select jsonb_array_length(j -> 'rows') from ans where k = 'dec_a1'), 'the count of the page equals its rows');
select is((select (j ->> 'lines_all')::int from ans where k = 'dec_a1'),
  (select (select sum(v::int) from jsonb_each_text(t.j -> 'status_counts') e(k, v))::int from ans t where t.k = 'dect_a1'), 'the count of the page equals the count of the totals');
select is((select count(*)::int from ans a, jsonb_array_elements(a.j -> 'rows') r where a.k = 'dec_a1' and r ->> 'report_id' = pg_temp.i('0795')::text), 0, 'INV-2 a report that names a project of another organisation is not listed');
-- names, items, rates and weights of another organisation are never joined
select is((select jsonb_build_object('f', r -> 'foreman_name', 'c', r -> 'crew_name') from ans a, jsonb_array_elements(a.j -> 'rows') r where a.k = 'dec_a1' and r ->> 'line_id' = pg_temp.i('0a31')::text),
  '{"f": null, "c": null}'::jsonb, 'INV-2 a foreman and a crew of another organisation have no name here');
select is((select r -> 'contract_item_name' from ans a, jsonb_array_elements(a.j -> 'rows') r where a.k = 'dec_a1' and r ->> 'line_id' = pg_temp.i('0a31')::text),
  'null'::jsonb, 'INV-2 a work order line of another organisation names no item');
select is((select r -> 'contract_item_name' from ans a, jsonb_array_elements(a.j -> 'rows') r where a.k = 'dec_a1' and r ->> 'line_id' = pg_temp.i('0a33')::text),
  'null'::jsonb, 'INV-2 an item of another organisation is not named');
select is((select r -> 'stage_weight_pct' from ans a, jsonb_array_elements(a.j -> 'rows') r where a.k = 'dec_a1' and r ->> 'line_id' = pg_temp.i('0a32')::text),
  'null'::jsonb, 'INV-2 the stage weights of another organisation are not used');
select is((select r -> 'rate' from ans a, jsonb_array_elements(a.j -> 'rows') r where a.k = 'dec_a1' and r ->> 'line_id' = pg_temp.i('0a31')::text),
  '5'::jsonb, 'INV-2 the frozen rate of a validated line is its own, whatever rate row it names');
-- money_access equals the gate asked for every project of the organisation, as each person, with built-in roles on and off
create temp table gate_say (state text, u text, expected text);
create function pg_temp.gate_fill(p_state text) returns void language plpgsql as $$
declare u text; pr record; e boolean;
begin
  foreach u in array array['a1','a2','a3','a4','a5','a6','a7','a8','a9','b1','b4'] loop
    e := false;
    for pr in select id from projects where org_id = pg_temp.i('000a') loop
      if pg_temp.val('00' || u, format('select dsr_may_see_daily_revenue(%L)', pr.id)) = 'true' then e := true; end if;
    end loop;
    insert into gate_say values (p_state, u, case when e then 'some' else 'none' end);
    perform pg_temp.ask('ma_' || p_state || '_' || u, '00' || u, 'daily_sales_totals', '{"from":"2031-01-01","to":"2031-01-31"}');
  end loop;
end $$;
select pg_temp.gate_fill('on');
update organizations set built_in_roles_enabled = false where id = pg_temp.i('000a');
select pg_temp.gate_fill('off');
update organizations set built_in_roles_enabled = true where id = pg_temp.i('000a');
select is((select count(*)::int from gate_say g where g.state = 'on' and g.expected is distinct from (select j ->> 'money_access' from ans where k = 'ma_on_' || g.u)), 0,
  'INV-4 money_access equals the gate asked for every project, for every role, on an empty period');
select is((select count(*)::int from gate_say g where g.state = 'off' and g.expected is distinct from (select j ->> 'money_access' from ans where k = 'ma_off_' || g.u)), 0,
  'INV-4 money_access equals the gate with built-in roles off, for every role');
select is((select count(distinct expected)::int from gate_say where state = 'on'), 2, 'the roles tested include some the gate admits and some it does not');

select * from finish();
rollback;
