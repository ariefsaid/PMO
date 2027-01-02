-- 2822_job_role_work_order_cost.test.sql — the engineer's narrow cost read (money-visibility change, ruled "A, narrow").
-- AC-RR-004 the engineer reads cost and revenue only for work orders they work on (responsible person or a crew member of
--   an assigned crew), masked as a Project Manager's read is, refused while prices are hidden, never through a direct call.
-- Mutation checks: mut:rr_eng_scope / _resp / _crew (scope), mut:rr_eng_wo_filter (rows), mut:rr_eng_mask (privacy), mut:rr_eng_cost.
begin;
create extension if not exists pgtap;
select plan(21);

insert into organizations (id, name, default_currency, built_in_roles_enabled) values ('28220000-0000-0000-0000-0000000000c1', 'Cost read', 'IDR', true);
insert into auth.users (id, email) values
  ('28220000-0000-0000-0000-0000000000c2', 'cost-eng@example.com'),
  ('28220000-0000-0000-0000-0000000000c3', 'cost-store@example.com'),
  ('28220000-0000-0000-0000-0000000000c4', 'cost-site@example.com'),
  ('28220000-0000-0000-0000-0000000000c7', 'cost-fin@example.com'),
  ('28220000-0000-0000-0000-0000000000c8', 'cost-pm@example.com'),
  ('28220000-0000-0000-0000-0000000000c9', 'cost-crew-eng@example.com'),
  ('28220000-0000-0000-0000-0000000000ca', 'cost-crew2-eng@example.com'),
  ('28220000-0000-0000-0000-0000000000d2', 'cost-w1@example.com'),
  ('28220000-0000-0000-0000-0000000000d3', 'cost-w2@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('28220000-0000-0000-0000-0000000000c2', '28220000-0000-0000-0000-0000000000c1', 'Engineer', 'cost-eng@example.com', 'Engineer', 'active', 'engineer'),
  ('28220000-0000-0000-0000-0000000000c3', '28220000-0000-0000-0000-0000000000c1', 'Store', 'cost-store@example.com', 'Engineer', 'active', 'storekeeper'),
  ('28220000-0000-0000-0000-0000000000c4', '28220000-0000-0000-0000-0000000000c1', 'Site', 'cost-site@example.com', 'Engineer', 'active', 'site_supervisor'),
  ('28220000-0000-0000-0000-0000000000c7', '28220000-0000-0000-0000-0000000000c1', 'Fin', 'cost-fin@example.com', 'Finance', 'active', null),
  ('28220000-0000-0000-0000-0000000000c8', '28220000-0000-0000-0000-0000000000c1', 'PM', 'cost-pm@example.com', 'Project Manager', 'active', null),
  ('28220000-0000-0000-0000-0000000000c9', '28220000-0000-0000-0000-0000000000c1', 'Crew engineer', 'cost-crew-eng@example.com', 'Engineer', 'active', 'engineer'),
  ('28220000-0000-0000-0000-0000000000ca', '28220000-0000-0000-0000-0000000000c1', 'Second crew engineer', 'cost-crew2-eng@example.com', 'Engineer', 'active', 'engineer'),
  ('28220000-0000-0000-0000-0000000000d2', '28220000-0000-0000-0000-0000000000c1', 'W1', 'cost-w1@example.com', 'Engineer', 'active', null),
  ('28220000-0000-0000-0000-0000000000d3', '28220000-0000-0000-0000-0000000000c1', 'W2', 'cost-w2@example.com', 'Engineer', 'active', null);
-- P1: the engineer's work order (A) and one they do not work on (B). P2: no work order of theirs. P3: the crew engineer's.
insert into projects (id, org_id, name, status, currency, project_manager_id) values
  ('28220000-0000-0000-0000-0000000000e1', '28220000-0000-0000-0000-0000000000c1', 'P1', 'Ongoing Project', 'IDR', '28220000-0000-0000-0000-0000000000c8'),
  ('28220000-0000-0000-0000-0000000000e2', '28220000-0000-0000-0000-0000000000c1', 'P2', 'Ongoing Project', 'IDR', '28220000-0000-0000-0000-0000000000c8'),
  ('28220000-0000-0000-0000-0000000000e3', '28220000-0000-0000-0000-0000000000c1', 'P3', 'Ongoing Project', 'IDR', '28220000-0000-0000-0000-0000000000c8');
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency) values
  ('28220000-0000-0000-0000-000000000a01', '28220000-0000-0000-0000-0000000000c1', '28220000-0000-0000-0000-0000000000e1', 'WO-A', 'A', 'Issued', 10000, 'exclusive', 0, 'IDR'),
  ('28220000-0000-0000-0000-000000000a02', '28220000-0000-0000-0000-0000000000c1', '28220000-0000-0000-0000-0000000000e1', 'WO-B', 'B', 'Issued', 10000, 'exclusive', 0, 'IDR'),
  ('28220000-0000-0000-0000-000000000a03', '28220000-0000-0000-0000-0000000000c1', '28220000-0000-0000-0000-0000000000e2', 'WO-C', 'C', 'Issued', 10000, 'exclusive', 0, 'IDR'),
  ('28220000-0000-0000-0000-000000000a04', '28220000-0000-0000-0000-0000000000c1', '28220000-0000-0000-0000-0000000000e3', 'WO-D', 'D', 'Issued', 10000, 'exclusive', 0, 'IDR');
update work_orders set responsible_person_id = '28220000-0000-0000-0000-0000000000c2' where id = '28220000-0000-0000-0000-000000000a01';
-- the crew engineer works on WO-D through a crew assigned to it
insert into cost_disciplines (id, org_id, code, name) values ('28220000-0000-0000-0000-000000000501', '28220000-0000-0000-0000-0000000000c1', 'CIV', 'Civil');
insert into crews (id, org_id, code, name, discipline_id) values ('28220000-0000-0000-0000-000000000c01', '28220000-0000-0000-0000-0000000000c1', 'CR-1', 'Crew 1', '28220000-0000-0000-0000-000000000501');
insert into people (id, org_id, kind, code, name, profile_id) values
  ('28220000-0000-0000-0000-000000000f01', '28220000-0000-0000-0000-0000000000c1', 'own', 'P-CE', 'Crew engineer', '28220000-0000-0000-0000-0000000000c9');
insert into crew_members (org_id, crew_id, worker_id, valid_from) values ('28220000-0000-0000-0000-0000000000c1', '28220000-0000-0000-0000-000000000c01', '28220000-0000-0000-0000-000000000f01', '2026-01-01');
insert into work_order_crews (org_id, work_order_id, crew_id, valid_from) values ('28220000-0000-0000-0000-0000000000c1', '28220000-0000-0000-0000-000000000a04', '28220000-0000-0000-0000-000000000c01', '2026-01-01');
-- the second crew engineer works on WO-B of the same project through another crew
insert into crews (id, org_id, code, name, discipline_id) values ('28220000-0000-0000-0000-000000000c02', '28220000-0000-0000-0000-0000000000c1', 'CR-2', 'Crew 2', '28220000-0000-0000-0000-000000000501');
insert into people (id, org_id, kind, code, name, profile_id) values ('28220000-0000-0000-0000-000000000f02', '28220000-0000-0000-0000-0000000000c1', 'own', 'P-CE2', 'Second crew engineer', '28220000-0000-0000-0000-0000000000ca');
insert into crew_members (org_id, crew_id, worker_id, valid_from) values ('28220000-0000-0000-0000-0000000000c1', '28220000-0000-0000-0000-000000000c02', '28220000-0000-0000-0000-000000000f02', '2026-01-01');
insert into work_order_crews (org_id, work_order_id, crew_id, valid_from) values ('28220000-0000-0000-0000-0000000000c1', '28220000-0000-0000-0000-000000000a02', '28220000-0000-0000-0000-000000000c02', '2026-01-01');
-- labour: the switch on, two classes, a role rate and a person rate, approved hours on WO-A (two workers) and WO-B (one)
insert into public.labour_cost_settings (org_id, enabled) values ('28220000-0000-0000-0000-0000000000c1', true);
insert into public.labour_cost_classes (id, org_id, code, name) values
  ('28220000-0000-0000-0000-00000000c001', '28220000-0000-0000-0000-0000000000c1', 'direct', 'Direct'),
  ('28220000-0000-0000-0000-00000000c002', '28220000-0000-0000-0000-0000000000c1', 'guard', 'Guard');
insert into public.labour_cost_rates (org_id, subject_kind, role_key, class_id, basis, amount, effective_from) values
  ('28220000-0000-0000-0000-0000000000c1', 'role', 'Engineer', '28220000-0000-0000-0000-00000000c001', 'hourly', 50000, '2026-11-01');
insert into public.labour_cost_rates (org_id, subject_kind, person_id, class_id, basis, amount, day_hours, effective_from) values
  ('28220000-0000-0000-0000-0000000000c1', 'person', '28220000-0000-0000-0000-0000000000d3', '28220000-0000-0000-0000-00000000c002', 'daily', 800000, 8, '2026-11-01');
set local session_replication_role = replica;
insert into timesheets (id, org_id, user_id, week_start_date, status) values
  ('28220000-0000-0000-0000-000000000701', '28220000-0000-0000-0000-0000000000c1', '28220000-0000-0000-0000-0000000000d2', '2026-11-02', 'Approved'),
  ('28220000-0000-0000-0000-000000000702', '28220000-0000-0000-0000-0000000000c1', '28220000-0000-0000-0000-0000000000d3', '2026-11-02', 'Approved');
insert into timesheet_entries (id, org_id, timesheet_id, project_id, work_order_id, entry_date, hours) values
  ('28220000-0000-0000-0000-000000000711', '28220000-0000-0000-0000-0000000000c1', '28220000-0000-0000-0000-000000000701', '28220000-0000-0000-0000-0000000000e1', '28220000-0000-0000-0000-000000000a01', '2026-11-02', 8),
  ('28220000-0000-0000-0000-000000000712', '28220000-0000-0000-0000-0000000000c1', '28220000-0000-0000-0000-000000000701', '28220000-0000-0000-0000-0000000000e1', '28220000-0000-0000-0000-000000000a01', '2026-11-03', 6),
  ('28220000-0000-0000-0000-000000000721', '28220000-0000-0000-0000-0000000000c1', '28220000-0000-0000-0000-000000000702', '28220000-0000-0000-0000-0000000000e1', '28220000-0000-0000-0000-000000000a01', '2026-11-02', 4),
  ('28220000-0000-0000-0000-000000000731', '28220000-0000-0000-0000-0000000000c1', '28220000-0000-0000-0000-000000000701', '28220000-0000-0000-0000-0000000000e1', '28220000-0000-0000-0000-000000000a02', '2026-11-04', 5);
set local session_replication_role = origin;

-- stock issued to WO-A and WO-B on P1, with the organisation's stock issue costing on
set local session_replication_role = replica;
insert into stock_units (id, org_id, code, name) values ('28220000-0000-0000-0000-000000000851', '28220000-0000-0000-0000-0000000000c1', 'm', 'metre');
insert into stock_items (id, org_id, code, name, unit_id) values ('28220000-0000-0000-0000-000000000852', '28220000-0000-0000-0000-0000000000c1', 'CBL', 'Cable', '28220000-0000-0000-0000-000000000851');
insert into stock_warehouses (id, org_id, code, name, kind, project_id) values ('28220000-0000-0000-0000-000000000801', '28220000-0000-0000-0000-0000000000c1', 'W-C', 'Central', 'central', null);
insert into stock_documents (id, org_id, number, kind, status, warehouse_id, project_id, work_order_id, occurred_on, created_by, posted_by, posted_at) values
  ('28220000-0000-0000-0000-000000000811', '28220000-0000-0000-0000-0000000000c1', 'SI-A', 'issue', 'Posted', '28220000-0000-0000-0000-000000000801', '28220000-0000-0000-0000-0000000000e1', '28220000-0000-0000-0000-000000000a01', '2026-11-16', '28220000-0000-0000-0000-0000000000c7', '28220000-0000-0000-0000-0000000000c7', now()),
  ('28220000-0000-0000-0000-000000000812', '28220000-0000-0000-0000-0000000000c1', 'SI-B', 'issue', 'Posted', '28220000-0000-0000-0000-000000000801', '28220000-0000-0000-0000-0000000000e1', '28220000-0000-0000-0000-000000000a02', '2026-11-16', '28220000-0000-0000-0000-0000000000c7', '28220000-0000-0000-0000-0000000000c7', now());
insert into stock_document_lines (id, org_id, document_id, line_no, item_id, quantity, direction) values
  ('28220000-0000-0000-0000-000000000821', '28220000-0000-0000-0000-0000000000c1', '28220000-0000-0000-0000-000000000811', 1, '28220000-0000-0000-0000-000000000852', 3, 'out'),
  ('28220000-0000-0000-0000-000000000822', '28220000-0000-0000-0000-0000000000c1', '28220000-0000-0000-0000-000000000812', 1, '28220000-0000-0000-0000-000000000852', 2, 'out');
insert into stock_ledger (org_id, document_id, line_id, item_id, warehouse_id, project_id, kind, qty_delta, value_delta, qty_after, value_after, occurred_on, posted_by) values
  ('28220000-0000-0000-0000-0000000000c1', '28220000-0000-0000-0000-000000000811', '28220000-0000-0000-0000-000000000821', '28220000-0000-0000-0000-000000000852', '28220000-0000-0000-0000-000000000801', '28220000-0000-0000-0000-0000000000e1', 'issue', -3, -30, 0, 0, '2026-11-16', '28220000-0000-0000-0000-0000000000c7'),
  ('28220000-0000-0000-0000-0000000000c1', '28220000-0000-0000-0000-000000000812', '28220000-0000-0000-0000-000000000822', '28220000-0000-0000-0000-000000000852', '28220000-0000-0000-0000-000000000801', '28220000-0000-0000-0000-0000000000e1', 'issue', -2, -20, 0, 0, '2026-11-16', '28220000-0000-0000-0000-0000000000c7');
insert into stock_issue_cost_settings (org_id, effective_on) values ('28220000-0000-0000-0000-0000000000c1', '2026-11-01') on conflict (org_id) do update set effective_on = excluded.effective_on;
set local session_replication_role = origin;

create or replace function pg_temp.act_as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
set local role authenticated;

-- controls: Finance reads both work orders; the Project Manager reads the labour in aggregate
select pg_temp.act_as('28220000-0000-0000-0000-0000000000c7');
create temp table fin_cost as select * from public.work_order_cost_amounts('28220000-0000-0000-0000-0000000000e1');
grant select on fin_cost to authenticated;
select ok((select count(*) from fin_cost where work_order_id = '28220000-0000-0000-0000-000000000a02') > 0,
  'control: Finance reads the work order the engineer does not work on');
select pg_temp.act_as('28220000-0000-0000-0000-0000000000c8');
create temp table pm_cost as select * from public.work_order_cost_amounts('28220000-0000-0000-0000-0000000000e1');
grant select on pm_cost to authenticated;

-- the engineer (responsible person of WO-A)
select pg_temp.act_as('28220000-0000-0000-0000-0000000000c2');
create temp table eng_cost as select * from public.work_order_cost_amounts('28220000-0000-0000-0000-0000000000e1');
grant select on eng_cost to authenticated;
select ok((select count(*) from eng_cost where work_order_id = '28220000-0000-0000-0000-000000000a01') > 0,
  'AC-RR-004 the engineer reads the cost of the work order they are responsible for');
select is((select count(*)::int from eng_cost where work_order_id is distinct from '28220000-0000-0000-0000-000000000a01'), 0,
  'AC-RR-004 the engineer reads no other work order of the project');
select is((select count(*)::int from eng_cost where source = 'timesheet_entry' and (person_id is not null or record_id is not null or occurred_on is not null)), 0,
  'AC-RR-004 the engineer''s labour rows carry no person, record or date (masked as a Project Manager''s read is)');
select is((select count(*)::int from eng_cost where source = 'timesheet_entry'),
          (select count(*)::int from pm_cost where source = 'timesheet_entry' and reason <> 'hours-only' and work_order_id = '28220000-0000-0000-0000-000000000a01'),
  'AC-RR-004 the engineer''s labour is the same summed rows a Project Manager reads (without the hours-only rows of the project''s manager)');
select is((select sum(amount::numeric) from eng_cost where source = 'timesheet_entry'),
          (select sum(amount::numeric) from fin_cost where source = 'timesheet_entry' and work_order_id = '28220000-0000-0000-0000-000000000a01'),
  'AC-RR-004 the summed labour equals what Finance reads for that work order');
select is((select count(*)::int from eng_cost where source = 'stock_document'), 1, 'AC-RR-004 the engineer reads the stock issued to their work order');
select is((select count(*)::int from public.stock_issue_cost_lines('28220000-0000-0000-0000-0000000000e1') where work_order_id = '28220000-0000-0000-0000-000000000a02'), 0,
  'AC-RR-004 the stock cost lines hold nothing issued to a work order they do not work on');
select is((select count(*)::int from public.stock_issue_cost_lines('28220000-0000-0000-0000-0000000000e1') where work_order_id = '28220000-0000-0000-0000-000000000a01'), 1,
  'AC-RR-004 the stock cost lines hold what was issued to their work order');
select throws_ok($$select * from work_order_cost_amounts('28220000-0000-0000-0000-0000000000e2')$$, '42501', 'not authorized',
  'AC-RR-004 a project with no work order of theirs is refused');
select throws_ok($$select * from stock_issue_cost_lines('28220000-0000-0000-0000-0000000000e2')$$, '42501', 'not authorized',
  'AC-RR-004 the stock cost lines of a project outside their work orders are refused too');
select throws_ok($$select get_project_finances('28220000-0000-0000-0000-0000000000e1')$$, '42501', 'not authorized', 'engineer cannot read the project finances directly');
select throws_ok($$select * from project_finance_actuals('28220000-0000-0000-0000-0000000000e1')$$, '42501', 'not authorized', 'engineer cannot read the project actuals directly');

-- the crew engineer (member of a crew assigned to WO-D)
select pg_temp.act_as('28220000-0000-0000-0000-0000000000c9');
select lives_ok($$select * from work_order_cost_amounts('28220000-0000-0000-0000-0000000000e3')$$, 'AC-RR-004 a crew member reads the project of the work order their crew is assigned to');
select throws_ok($$select * from work_order_cost_amounts('28220000-0000-0000-0000-0000000000e1')$$, '42501', 'not authorized', 'the crew member reads nothing on the other project');

-- a crew member of another work order of the same project reads that work order only
select pg_temp.act_as('28220000-0000-0000-0000-0000000000ca');
create temp table crew2_cost as select * from public.work_order_cost_amounts('28220000-0000-0000-0000-0000000000e1');
grant select on crew2_cost to authenticated;
select ok((select count(*) from crew2_cost where work_order_id = '28220000-0000-0000-0000-000000000a02') > 0, 'AC-RR-004 a crew member reads the cost of the work order their crew is assigned to');
select is((select count(*)::int from crew2_cost where work_order_id is distinct from '28220000-0000-0000-0000-000000000a02'), 0, 'AC-RR-004 a crew member of another work order of the project reads nothing of this one');

-- roles that are not the engineer stay refused
select pg_temp.act_as('28220000-0000-0000-0000-0000000000c3');
select throws_ok($$select * from work_order_cost_amounts('28220000-0000-0000-0000-0000000000e1')$$, '42501', 'not authorized', 'storekeeper still refused');
select pg_temp.act_as('28220000-0000-0000-0000-0000000000c4');
select throws_ok($$select * from work_order_cost_amounts('28220000-0000-0000-0000-0000000000e1')$$, '42501', 'not authorized', 'site supervisor still refused');

-- the price-hiding rule decides for the engineer
reset role;
update organizations set hide_prices_from_requesters = true where id = '28220000-0000-0000-0000-0000000000c1';
set local role authenticated;
select pg_temp.act_as('28220000-0000-0000-0000-0000000000c2');
select throws_ok($$select * from work_order_cost_amounts('28220000-0000-0000-0000-0000000000e1')$$, '42501', 'not authorized', 'with prices hidden the engineer is refused again');
select ok(not wo_cost_engineer_read('28220000-0000-0000-0000-0000000000e1'), 'the price-hiding rule decides for the engineer');
select * from finish();
rollback;
