-- 3185_dsr_daily_revenue_right.test.sql. Migration under test: 3185_dsr_daily_revenue_right.sql (REQ-24, REQ-25, INV-4).
-- The new gate dsr_may_see_daily_revenue equals dsr_may_see_revenue plus the Operational Manager, for every role and every project.
-- The Operational Manager reads the report revenue, the work order total ("Validated to date") and the queue revenue, and reads no other
-- money read of the design's table. The new gate sits in exactly three functions and in no row policy.
-- MUTATION NOTES (remove or break the line tagged in 3185; the named assertion must go red; restore):
--   mut:ds_om_revenue ............. 'REQ-25 the new gate equals the old gate plus the Operational Manager, for every role and project'
--   mut:ds_report_revenue_gate .... 'REQ-25 the Operational Manager reads the revenue of a validated report'
--   mut:ds_wo_revenue_gate ........ 'REQ-25 the Operational Manager reads Validated to date of a work order'
--   mut:ds_queue_revenue_gate ..... 'REQ-25 the validation queue shows the Operational Manager the revenue of a report'
begin;
create extension if not exists pgtap;
select plan(44);

insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  ('31850000-0000-0000-0000-00000000000a', 'DR Org', 'IDR', 'UTC', true),
  ('31850000-0000-0000-0000-00000000000b', 'DR Other', 'IDR', 'UTC', true);
insert into auth.users (id, email)
select ('31850000-0000-0000-0000-0000000000' || k)::uuid, 'dr-' || k || '@example.com'
  from unnest(array['a1','a2','a3','a4','a5','a6','a7','a8','a9','b1','b2','b3','b4','b9']) k;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('31850000-0000-0000-0000-0000000000a1', '31850000-0000-0000-0000-00000000000a', 'Admin',        'dr-a1@example.com', 'Admin', 'active', null),
  ('31850000-0000-0000-0000-0000000000a2', '31850000-0000-0000-0000-00000000000a', 'Finance',      'dr-a2@example.com', 'Finance', 'active', null),
  ('31850000-0000-0000-0000-0000000000a3', '31850000-0000-0000-0000-00000000000a', 'Executive',    'dr-a3@example.com', 'Executive', 'active', null),
  ('31850000-0000-0000-0000-0000000000a4', '31850000-0000-0000-0000-00000000000a', 'PM of c1',     'dr-a4@example.com', 'Project Manager', 'active', null),
  ('31850000-0000-0000-0000-0000000000a5', '31850000-0000-0000-0000-00000000000a', 'PM of c2',     'dr-a5@example.com', 'Project Manager', 'active', null),
  ('31850000-0000-0000-0000-0000000000a6', '31850000-0000-0000-0000-00000000000a', 'PCM',          'dr-a6@example.com', 'Project Manager', 'active', 'project_control_manager'),
  ('31850000-0000-0000-0000-0000000000a7', '31850000-0000-0000-0000-00000000000a', 'OM',           'dr-a7@example.com', 'Project Manager', 'active', 'operational_manager'),
  ('31850000-0000-0000-0000-0000000000a8', '31850000-0000-0000-0000-00000000000a', 'Construction', 'dr-a8@example.com', 'Project Manager', 'active', 'construction_manager'),
  ('31850000-0000-0000-0000-0000000000a9', '31850000-0000-0000-0000-00000000000a', 'Engineer',     'dr-a9@example.com', 'Engineer', 'active', null),
  ('31850000-0000-0000-0000-0000000000b1', '31850000-0000-0000-0000-00000000000a', 'QS',           'dr-b1@example.com', 'Engineer', 'active', 'quantity_surveyor'),
  ('31850000-0000-0000-0000-0000000000b2', '31850000-0000-0000-0000-00000000000a', 'Field',        'dr-b2@example.com', 'Engineer', 'active', 'field_user'),
  ('31850000-0000-0000-0000-0000000000b3', '31850000-0000-0000-0000-00000000000a', 'OM disabled',  'dr-b3@example.com', 'Project Manager', 'disabled', 'operational_manager'),
  ('31850000-0000-0000-0000-0000000000b4', '31850000-0000-0000-0000-00000000000a', 'Planner',      'dr-b4@example.com', 'Engineer', 'active', 'planner'),
  ('31850000-0000-0000-0000-0000000000b9', '31850000-0000-0000-0000-00000000000b', 'Other OM',     'dr-b9@example.com', 'Project Manager', 'active', 'operational_manager');
insert into projects (id, org_id, name, status, currency, project_manager_id) values
  ('31850000-0000-0000-0000-0000000000c1', '31850000-0000-0000-0000-00000000000a', 'DR site one', 'Ongoing Project', 'IDR', '31850000-0000-0000-0000-0000000000a4'),
  ('31850000-0000-0000-0000-0000000000c2', '31850000-0000-0000-0000-00000000000a', 'DR site two', 'Ongoing Project', 'IDR', '31850000-0000-0000-0000-0000000000a5'),
  ('31850000-0000-0000-0000-0000000000c9', '31850000-0000-0000-0000-00000000000b', 'DR other org', 'Ongoing Project', 'IDR', null);
set local session_replication_role = replica;
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency, start_date, end_date) values
  ('31850000-0000-0000-0000-000000000401', '31850000-0000-0000-0000-00000000000a', '31850000-0000-0000-0000-0000000000c1', 'WO-D', 'Right', 'Issued', 10000, 'exclusive', 0, 'IDR', '2026-03-01', '2026-03-31');
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) values
  ('31850000-0000-0000-0000-000000000501', '31850000-0000-0000-0000-00000000000a', '31850000-0000-0000-0000-0000000000c1', 'D1', 'Line', 'm', 1000, 10);
insert into work_order_lines (id, org_id, work_order_id, boq_item_id, quantity) values
  ('31850000-0000-0000-0000-000000000601', '31850000-0000-0000-0000-00000000000a', '31850000-0000-0000-0000-000000000401', '31850000-0000-0000-0000-000000000501', 100);
insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, status, author_id, validated_by, validated_at, submitted_at) values
  ('31850000-0000-0000-0000-000000000701', '31850000-0000-0000-0000-00000000000a', '31850000-0000-0000-0000-0000000000c1', '31850000-0000-0000-0000-000000000401', '2026-03-02', 'validated', '31850000-0000-0000-0000-0000000000a9', '31850000-0000-0000-0000-0000000000a2', now(), now()),
  ('31850000-0000-0000-0000-000000000702', '31850000-0000-0000-0000-00000000000a', '31850000-0000-0000-0000-0000000000c1', '31850000-0000-0000-0000-000000000401', '2026-03-03', 'submitted', '31850000-0000-0000-0000-0000000000a9', null, null, now());
insert into dsr_progress_lines (id, org_id, report_id, position, work_order_id, work_order_line_id, quantity, unit, frozen_rate, frozen_amount, frozen_at) values
  ('31850000-0000-0000-0000-000000000801', '31850000-0000-0000-0000-00000000000a', '31850000-0000-0000-0000-000000000701', 1, '31850000-0000-0000-0000-000000000401', '31850000-0000-0000-0000-000000000601', 10, 'm', 10, 100.00, now()),
  ('31850000-0000-0000-0000-000000000802', '31850000-0000-0000-0000-00000000000a', '31850000-0000-0000-0000-000000000702', 1, '31850000-0000-0000-0000-000000000401', '31850000-0000-0000-0000-000000000601', 5, 'm', null, null, null);
insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, status, author_id, submitted_at) values
  ('31850000-0000-0000-0000-000000000703', '31850000-0000-0000-0000-00000000000a', '31850000-0000-0000-0000-0000000000c1', '31850000-0000-0000-0000-000000000401', '2026-03-04', 'submitted', '31850000-0000-0000-0000-0000000000a9', now());
-- three lines: an activity without an item, a quantity without an item, and an item whose rate nobody set: only the last one is unrated
insert into dsr_progress_lines (id, org_id, report_id, position, work_order_id, description) values
  ('31850000-0000-0000-0000-000000000811', '31850000-0000-0000-0000-00000000000a', '31850000-0000-0000-0000-000000000703', 1, '31850000-0000-0000-0000-000000000401', 'Site cleaning');
insert into dsr_progress_lines (id, org_id, report_id, position, work_order_id, description, quantity, unit) values
  ('31850000-0000-0000-0000-000000000812', '31850000-0000-0000-0000-00000000000a', '31850000-0000-0000-0000-000000000703', 2, '31850000-0000-0000-0000-000000000401', 'Loose quantity', 3, 'm');
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) values
  ('31850000-0000-0000-0000-000000000502', '31850000-0000-0000-0000-00000000000a', '31850000-0000-0000-0000-0000000000c1', 'D2', 'Unpriced', 'm', 10, 0);
insert into work_order_lines (id, org_id, work_order_id, boq_item_id, quantity) values
  ('31850000-0000-0000-0000-000000000602', '31850000-0000-0000-0000-00000000000a', '31850000-0000-0000-0000-000000000401', '31850000-0000-0000-0000-000000000502', 10);
insert into dsr_progress_lines (id, org_id, report_id, position, work_order_id, work_order_line_id, quantity, unit) values
  ('31850000-0000-0000-0000-000000000813', '31850000-0000-0000-0000-00000000000a', '31850000-0000-0000-0000-000000000703', 3, '31850000-0000-0000-0000-000000000401', '31850000-0000-0000-0000-000000000602', 2, 'm');
set local session_replication_role = origin;
update organizations set performance_indices_enabled = true, discipline_profit_enabled = true,
       daily_report_validate_roles = array['operational_manager', 'construction_manager']
 where id = '31850000-0000-0000-0000-00000000000a';
update org_revenue_plan_settings set enabled = true where org_id = '31850000-0000-0000-0000-00000000000a';

-- one statement as one person: the result text, or the refusal as "sqlstate message"
create function pg_temp.err(p_user text, p_sql text) returns text language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"sub":"31850000-0000-0000-0000-0000000000' || p_user || '","role":"authenticated"}', true);
  execute 'set local role authenticated';
  execute p_sql;
  execute 'reset role';
  return 'ok';
exception when others then
  execute 'reset role';
  return sqlstate || ' ' || split_part(sqlerrm, ':', 1);
end $$;
create function pg_temp.val(p_user text, p_sql text) returns text language plpgsql as $$
declare v text;
begin
  perform set_config('request.jwt.claims', '{"sub":"31850000-0000-0000-0000-0000000000' || p_user || '","role":"authenticated"}', true);
  execute 'set local role authenticated';
  execute p_sql into v;
  execute 'reset role';
  return v;
exception when others then
  execute 'reset role';
  return 'ERR ' || sqlstate;
end $$;

-- both gates, for every person and every project, each asked as that person
create temp table gates (uid text, project uuid, old_gate boolean, new_gate boolean);
insert into gates
select right(p.id::text, 2), pr.id,
       pg_temp.val(right(p.id::text, 2), format('select dsr_may_see_revenue(%L)::text', pr.id))::boolean,
       pg_temp.val(right(p.id::text, 2), format('select dsr_may_see_daily_revenue(%L)::text', pr.id))::boolean
  from profiles p cross join projects pr
 where p.id::text like '31850000-%'
   and pr.id in ('31850000-0000-0000-0000-0000000000c1', '31850000-0000-0000-0000-0000000000c2', '31850000-0000-0000-0000-0000000000c9');

select is((select count(*)::int from gates), 42, 'REQ-25 the comparison covers 14 people on 3 projects');
-- the expected answer is written out per person, not computed from the new function
select is((select count(*)::int from gates g
            where g.new_gate is distinct from (g.old_gate
                  or (g.uid = 'a7' and g.project in ('31850000-0000-0000-0000-0000000000c1', '31850000-0000-0000-0000-0000000000c2'))
                  or (g.uid = 'b9' and g.project = '31850000-0000-0000-0000-0000000000c9'))), 0,
  'REQ-25 the new gate equals the old gate plus the Operational Manager, for every role and project');
select is((select array_agg(distinct g.uid order by g.uid) from gates g where g.new_gate and not g.old_gate), array['a7', 'b9'],
  'REQ-25 the Operational Managers of the two organisations are the only people the new gate adds, each in their own organisation');
select is((select array_agg(distinct g.uid order by g.uid) from gates g where g.old_gate and not g.new_gate), null,
  'REQ-25 nobody loses revenue');
select is((select array_agg(g.uid order by g.uid) from gates g where g.new_gate and g.project = '31850000-0000-0000-0000-0000000000c2'), array['a1','a2','a3','a5','a6','a7'],
  'REQ-24 on a project it does not manage: Admin, Finance, Executive, that project''s manager, the Project Control Manager and the Operational Manager');
select is((select count(*)::int from gates g where g.new_gate and g.uid in ('b3', 'b2', 'b4', 'b1', 'a8', 'a9')), 0,
  'INV-4 a disabled Operational Manager, a field account, a Planner, a Quantity Surveyor, a Construction Manager and an Engineer see none');
select is((select count(*)::int from gates g where g.uid = 'a7' and g.project = '31850000-0000-0000-0000-0000000000c9' and g.new_gate), 0,
  'INV-2 the Operational Manager reads no revenue of another organisation''s project');
select is((select array_agg(g.project::text order by g.project) from gates g where g.uid = 'b9' and g.new_gate), array['31850000-0000-0000-0000-0000000000c9'],
  'INV-2 the other organisation''s Operational Manager reads its own project and neither c1 nor c2');

-- the three reads
select is(pg_temp.val('a7', $$select sum(amount)::text from dsr_report_revenue('31850000-0000-0000-0000-000000000701')$$), '100.00',
  'REQ-25 the Operational Manager reads the revenue of a validated report');
select is(pg_temp.val('a7', $$select count(*)::text from dsr_report_revenue('31850000-0000-0000-0000-000000000702')$$), '1',
  'REQ-25 and of a submitted one');
select is(pg_temp.val('a7', $$select work_order_validated_revenue('31850000-0000-0000-0000-000000000401')::text$$), '100.00',
  'REQ-25 the Operational Manager reads Validated to date of a work order');
select is(pg_temp.val('a1', $$select work_order_validated_revenue('31850000-0000-0000-0000-000000000401')::text$$), '100.00', 'REQ-25 the Admin reads the same figure');
select is(pg_temp.val('a7', $$select total_revenue::text from dsr_validation_queue() where report_id = '31850000-0000-0000-0000-000000000702'$$), '50.00',
  'REQ-25 the validation queue shows the Operational Manager the exact revenue of a report: 5 m at 10');
select is(pg_temp.val('a7', $$select sum(amount)::text from dsr_report_revenue('31850000-0000-0000-0000-000000000702')$$), '50.00',
  'REQ-25 the Operational Manager reads the exact amount of the submitted report');
select is(pg_temp.val('a7', $$select unrated_lines::text from dsr_validation_queue() where report_id = '31850000-0000-0000-0000-000000000703'$$), '1',
  'REQ-25 the queue counts only a line with an item and a quantity as unrated, as the Operational Manager sees it');
select is(pg_temp.val('a8', $$select total_revenue is null from dsr_validation_queue() where report_id = '31850000-0000-0000-0000-000000000702'$$), 'true',
  'INV-4 a validator without the revenue right sees the report in the queue with no revenue');
select is(pg_temp.val('a1', $$select total_revenue is not null from dsr_validation_queue() where report_id = '31850000-0000-0000-0000-000000000702'$$), 'true',
  'REQ-24 the Admin still sees the revenue in the queue');

-- the people who read nothing, and the arms that stay
select is(left(pg_temp.err('a8', $$select * from dsr_report_revenue('31850000-0000-0000-0000-000000000701')$$), 5), '42501', 'INV-4 a Construction Manager is refused the report revenue');
select is(left(pg_temp.err('a9', $$select * from dsr_report_revenue('31850000-0000-0000-0000-000000000702')$$), 5), '42501', 'INV-4 an Engineer is refused the report revenue');
select isnt(pg_temp.err('b2', $$select * from dsr_report_revenue('31850000-0000-0000-0000-000000000701')$$), 'ok', 'INV-4 a field account is refused the report revenue');
select isnt(pg_temp.err('b3', $$select * from dsr_report_revenue('31850000-0000-0000-0000-000000000701')$$), 'ok', 'INV-4 a disabled Operational Manager is refused the report revenue');
select is(left(pg_temp.err('b9', $$select * from dsr_report_revenue('31850000-0000-0000-0000-000000000701')$$), 5), 'P0002', 'INV-2 an Operational Manager of another organisation finds no report');
select is(pg_temp.val('b1', $$select sum(amount)::text from dsr_report_revenue('31850000-0000-0000-0000-000000000701')$$), '100.00',
  'the Quantity Surveyor still reads one validated report');
select is(left(pg_temp.err('b1', $$select * from dsr_report_revenue('31850000-0000-0000-0000-000000000702')$$), 5), '42501', 'and still not a submitted one');
select is(left(pg_temp.err('b1', $$select work_order_validated_revenue('31850000-0000-0000-0000-000000000401')$$), 5), '42501',
  'the Quantity Surveyor still reads no work order figure');
select is(left(pg_temp.err('a8', $$select work_order_validated_revenue('31850000-0000-0000-0000-000000000401')$$), 5), '42501', 'a Construction Manager reads no work order figure');

-- the Operational Manager still reads no other money read of the design's table
select is(left(pg_temp.err('a7', $$select get_work_order_performance('31850000-0000-0000-0000-0000000000c1', '2026-03-10')$$), 5), '42501', 'REQ-25 performance stays refused');
select is(left(pg_temp.err('a7', $$select wo_daily_target_vs_actual('31850000-0000-0000-0000-000000000401', '2026-03-10')$$), 5), '42501', 'REQ-25 the work order daily target stays refused');
select is(left(pg_temp.err('a7', $$select project_daily_target_vs_actual('31850000-0000-0000-0000-0000000000c1', '2026-03-10')$$), 5), '42501', 'REQ-25 the project daily target stays refused');
select is(left(pg_temp.err('a7', $$select wo_revenue_plan_vs_actual('31850000-0000-0000-0000-000000000401', '2026-03-10')$$), 5), '42501', 'REQ-25 the work order revenue plan stays refused');
select is(left(pg_temp.err('a7', $$select project_revenue_plan_vs_actual('31850000-0000-0000-0000-0000000000c1', '2026-03-10')$$), 5), '42501', 'REQ-25 the project revenue plan stays refused');
select is(left(pg_temp.err('a7', $$select * from project_discipline_revenue('31850000-0000-0000-0000-0000000000c1')$$), 5), '42501', 'REQ-25 discipline revenue stays refused');
select is(left(pg_temp.err('a7', $$select * from project_work_order_earned_billed('31850000-0000-0000-0000-0000000000c1')$$), 5), '42501', 'REQ-25 earned and billed stay refused');
-- the helper behind the pack holds no figure of a project the old gate refuses: the Admin gets the figure of c1, the Operational Manager gets nothing
select is(pg_temp.val('a1', $$select earned::text from management_pack_earned() where project_id = '31850000-0000-0000-0000-0000000000c1'$$), '100.00',
  'REQ-25 the management pack helper gives the Admin the earned figure of the project (so an empty answer means something)');
select is(pg_temp.val('a7', $$select count(*)::text from management_pack_earned()$$), '0',
  'REQ-25 the management pack helper holds no figure for the Operational Manager');
select is(left(pg_temp.err('a7', $$select get_management_pack()$$), 5), '42501', 'REQ-25 the management pack itself stays refused');

-- scope: the new gate is called by exactly these functions and by no row policy; the old gate has no new arm
select is((select array_agg(p.proname::text order by p.proname) from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.prosrc like '%dsr_may_see_daily_revenue%'),
  array['daily_sales_page', 'daily_sales_totals', 'dp_may_read', 'dsr_report_revenue', 'dsr_validation_queue', 'work_order_validated_revenue'],
  'REQ-25 only the report revenue, the queue mask, the work order figure, the two daily sales reads (3189) and the daily profit right (3270) ask the new gate');
select is((select count(*)::int from pg_policies where qual like '%dsr_may_see_daily_revenue%' or with_check like '%dsr_may_see_daily_revenue%'), 0,
  'REQ-25 no row policy asks the new gate');
select is((select prosrc like '%operational_manager%' from pg_proc where oid = 'public.dsr_may_see_revenue(uuid)'::regprocedure), false,
  'REQ-25 the old gate has no Operational Manager arm');

-- no project, an archived project, a call without a user
create function pg_temp.nouser(p_sql text) returns text language plpgsql as $$
declare v text;
begin
  perform set_config('request.jwt.claims', '{"role":"authenticated"}', true);
  execute 'set local role authenticated';
  execute p_sql into v;
  execute 'reset role';
  return v;
exception when others then
  execute 'reset role';
  return 'ERR ' || sqlstate;
end $$;
select is(pg_temp.val('a7', $$select dsr_may_see_daily_revenue(null)::text$$) || pg_temp.val('a1', $$select dsr_may_see_daily_revenue(null)::text$$), 'falsefalse',
  'INV-4 no project: the new gate refuses the Operational Manager and the Admin alike');
insert into projects (id, org_id, name, status, currency, project_manager_id, archived_at) values
  ('31850000-0000-0000-0000-0000000000c3', '31850000-0000-0000-0000-00000000000a', 'DR archived', 'Ongoing Project', 'IDR', '31850000-0000-0000-0000-0000000000a4', now());
select is(pg_temp.val('a7', $$select dsr_may_see_daily_revenue('31850000-0000-0000-0000-0000000000c3')::text$$) || pg_temp.val('a8', $$select dsr_may_see_daily_revenue('31850000-0000-0000-0000-0000000000c3')::text$$)
          || pg_temp.val('a7', $$select dsr_may_see_revenue('31850000-0000-0000-0000-0000000000c3')::text$$), 'truefalsefalse',
  'REQ-25 an archived project: the Operational Manager reads it as the old gate''s readers do, a Construction Manager does not');
select is(pg_temp.nouser($$select dsr_may_see_daily_revenue('31850000-0000-0000-0000-0000000000c1')::text$$), 'false', 'INV-4 a call without a user sees no revenue');
select isnt(pg_temp.nouser($$select count(*)::text from dsr_report_revenue('31850000-0000-0000-0000-000000000701')$$), '1', 'INV-4 and reads no report revenue');
-- built-in job roles switched off: the held key stays, so the Operational Manager and the Project Control Manager both keep their right
update organizations set built_in_roles_enabled = false where id = '31850000-0000-0000-0000-00000000000a';
select is(pg_temp.val('a7', $$select dsr_may_see_daily_revenue('31850000-0000-0000-0000-0000000000c2')::text$$) || pg_temp.val('a6', $$select dsr_may_see_revenue('31850000-0000-0000-0000-0000000000c2')::text$$), 'truetrue',
  'with built-in job roles switched off the Operational Manager keeps the right, as the Project Control Manager keeps its right in the old gate');

select * from finish();
rollback;
