-- 2825_role_setting_defaults.test.sql — working defaults for WHO ACTS (RR-3, owner ruling 28 Nov 2026).
-- Spec docs/specs/role-setting-defaults.spec.md. Migration under test: 2825_role_setting_defaults.sql
-- (the daily-report validator, keeper and crew-tool default branches).
-- AC-RSD-003 daily-report validators · AC-RSD-006 keeper fallback · AC-RSD-007 crew field-controller fallback ·
-- AC-RSD-008 PCM scheduled reports default on · AC-RSD-009 no process CONTENT ships to any organisation.
-- (FR-RSD-001/002/004/005 are content: they reach an organisation through RR-3-apply-org.sql, not this migration.)
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   mut:rsd_dsr_default_keys ...... 'AC-RSD-003 the route names the default validator roles while nothing is set'
--   mut:rsd_dsr_default_includes .. 'AC-RSD-003 an unkeyed Engineer validates by default (level inclusion)'
--   mut:rsd_dsr_admin_wins ........ 'AC-RSD-003 an unkeyed Engineer is refused once the Admin set their own list'
--   mut:rsd_queue_author .......... 'AC-RSD-003 the report''s author does not see their own report in the validation queue'
--   mut:rsd_keeper_default ........ 'AC-RSD-006 an unkeyed Engineer passes the keeper guard on their work order''s keeperless site'
--   mut:rsd_keeper_wo_scope ....... (widen to `return true`) 'AC-RSD-006 an unkeyed Engineer is refused at the keeperless central store',
--                                   '... at another project''s keeperless site', and the two receive refusals
--   mut:rsd_keeper_scoped ......... 'AC-RSD-006 a warehouse with a named keeper refuses another storekeeper'
--   mut:rsd_transfer_receive ...... 'AC-RSD-006 an unkeyed Engineer may receive for their work order''s keeperless site'
--   mut:rsd_tool_default .......... 'AC-RSD-007 an unkeyed Engineer reports a tool for a controllerless crew'
--   mut:rsd_tool_named ............ 'AC-RSD-007 a crew with a named controller refuses another site supervisor'
begin;
create extension if not exists pgtap;
select plan(50);

-- ── Fixtures (written as the table owner; RLS is bypassed here, functions run as the actor) ──────────────────
-- Org A: built-in roles OFF (level holders only — the shape of an organisation that never turned keys on).
-- Org B: built-in roles ON with keyed people.
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  ('28030000-0000-0000-0000-0000000000a1', 'RSD Org Level', 'IDR', 'UTC', false),
  ('28030000-0000-0000-0000-0000000000a2', 'RSD Org Keys',  'IDR', 'UTC', true),
  ('28030000-0000-0000-0000-0000000000a3', 'RSD Org Sole',  'IDR', 'UTC', true);
insert into auth.users (id, email) values
  ('28030000-0000-0000-0000-0000000000b1', 'rsd-a-admin@example.com'),
  ('28030000-0000-0000-0000-0000000000b2', 'rsd-a-auth@example.com'),
  ('28030000-0000-0000-0000-0000000000b3', 'rsd-a-eng2@example.com'),
  ('28030000-0000-0000-0000-0000000000b4', 'rsd-a-pm@example.com'),
  ('28030000-0000-0000-0000-0000000000b5', 'rsd-a-fin@example.com'),
  ('28030000-0000-0000-0000-0000000000c1', 'rsd-b-admin@example.com'),
  ('28030000-0000-0000-0000-0000000000c2', 'rsd-b-mc@example.com'),
  ('28030000-0000-0000-0000-0000000000c4', 'rsd-b-qs@example.com'),
  ('28030000-0000-0000-0000-0000000000c6', 'rsd-b-eng@example.com'),
  ('28030000-0000-0000-0000-0000000000c8', 'rsd-b-ss@example.com'),
  ('28030000-0000-0000-0000-0000000000c9', 'rsd-b-sk@example.com'),
  ('28030000-0000-0000-0000-0000000000ca', 'rsd-b-auth@example.com'),
  ('28030000-0000-0000-0000-0000000000d1', 'rsd-c-admin@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('28030000-0000-0000-0000-0000000000b1', '28030000-0000-0000-0000-0000000000a1', 'A Admin',  'rsd-a-admin@example.com', 'Admin',           'active', null),
  ('28030000-0000-0000-0000-0000000000b2', '28030000-0000-0000-0000-0000000000a1', 'A Author', 'rsd-a-auth@example.com',  'Engineer',        'active', null),
  ('28030000-0000-0000-0000-0000000000b3', '28030000-0000-0000-0000-0000000000a1', 'A Eng2',   'rsd-a-eng2@example.com',  'Engineer',        'active', null),
  ('28030000-0000-0000-0000-0000000000b4', '28030000-0000-0000-0000-0000000000a1', 'A PM',     'rsd-a-pm@example.com',    'Project Manager', 'active', null),
  ('28030000-0000-0000-0000-0000000000b5', '28030000-0000-0000-0000-0000000000a1', 'A Fin',    'rsd-a-fin@example.com',   'Finance',         'active', null),
  ('28030000-0000-0000-0000-0000000000c1', '28030000-0000-0000-0000-0000000000a2', 'B Admin',  'rsd-b-admin@example.com', 'Admin',           'active', null),
  ('28030000-0000-0000-0000-0000000000c2', '28030000-0000-0000-0000-0000000000a2', 'B MC',     'rsd-b-mc@example.com',    'Engineer',        'active', 'material_coordinator'),
  ('28030000-0000-0000-0000-0000000000c4', '28030000-0000-0000-0000-0000000000a2', 'B QS',     'rsd-b-qs@example.com',    'Engineer',        'active', 'quantity_surveyor'),
  ('28030000-0000-0000-0000-0000000000c6', '28030000-0000-0000-0000-0000000000a2', 'B Eng',    'rsd-b-eng@example.com',   'Engineer',        'active', null),
  ('28030000-0000-0000-0000-0000000000c8', '28030000-0000-0000-0000-0000000000a2', 'B SS',     'rsd-b-ss@example.com',    'Engineer',        'active', 'site_supervisor'),
  ('28030000-0000-0000-0000-0000000000c9', '28030000-0000-0000-0000-0000000000a2', 'B SK',     'rsd-b-sk@example.com',    'Engineer',        'active', 'storekeeper'),
  ('28030000-0000-0000-0000-0000000000ca', '28030000-0000-0000-0000-0000000000a2', 'B Author', 'rsd-b-auth@example.com',  'Engineer',        'active', null),
  ('28030000-0000-0000-0000-0000000000d1', '28030000-0000-0000-0000-0000000000a3', 'C Sole',   'rsd-c-admin@example.com', 'Admin',           'active', null);

insert into projects (id, org_id, name, status, project_manager_id) values
  ('28030000-0000-0000-0000-0000000000e1', '28030000-0000-0000-0000-0000000000a1', 'RSD Proj A', 'Ongoing Project', '28030000-0000-0000-0000-0000000000b4'),
  ('28030000-0000-0000-0000-0000000000e2', '28030000-0000-0000-0000-0000000000a2', 'RSD Proj B', 'Ongoing Project', null),
  ('28030000-0000-0000-0000-0000000000e3', '28030000-0000-0000-0000-0000000000a3', 'RSD Proj C', 'Ongoing Project', null),
  ('28030000-0000-0000-0000-0000000000e4', '28030000-0000-0000-0000-0000000000a1', 'RSD Proj A2', 'Ongoing Project', null);

insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('28030000-0000-0000-0000-000000000110', '28030000-0000-0000-0000-0000000000a1', '28030000-0000-0000-0000-0000000000e1', 'RSD DSR WO A', 'Issued', 10000, 'exclusive', 0),
  ('28030000-0000-0000-0000-000000000111', '28030000-0000-0000-0000-0000000000a2', '28030000-0000-0000-0000-0000000000e2', 'RSD DSR WO B', 'Issued', 10000, 'exclusive', 0),
  ('28030000-0000-0000-0000-000000000112', '28030000-0000-0000-0000-0000000000a3', '28030000-0000-0000-0000-0000000000e3', 'RSD DSR WO C', 'Issued', 10000, 'exclusive', 0);

insert into stock_warehouses (id, org_id, code, name, kind, project_id) values
  ('28030000-0000-0000-0000-000000000220', '28030000-0000-0000-0000-0000000000a1', 'RSD-C', 'Central', 'central', null),
  ('28030000-0000-0000-0000-000000000221', '28030000-0000-0000-0000-0000000000a1', 'RSD-S', 'Site A',  'site', '28030000-0000-0000-0000-0000000000e1'),
  ('28030000-0000-0000-0000-000000000222', '28030000-0000-0000-0000-0000000000a2', 'RSD-B', 'Store B', 'central', null),
  ('28030000-0000-0000-0000-000000000224', '28030000-0000-0000-0000-0000000000a1', 'RSD-S2', 'Site A own', 'site', '28030000-0000-0000-0000-0000000000e1'),
  ('28030000-0000-0000-0000-000000000225', '28030000-0000-0000-0000-0000000000a1', 'RSD-S3', 'Site A2',   'site', '28030000-0000-0000-0000-0000000000e4');
-- the unkeyed Engineer b3 works on WO 113 (responsible person), whose site location is the keeperless 224; WO 114 (another
-- project, nobody's) names the keeperless 225. The level default reaches 224 only (actor_engineer_work_orders, 2822).
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount, responsible_person_id, site_warehouse_id) values
  ('28030000-0000-0000-0000-000000000113', '28030000-0000-0000-0000-0000000000a1', '28030000-0000-0000-0000-0000000000e1', 'RSD own WO', 'Issued', 0, 'exclusive', 0,
   '28030000-0000-0000-0000-0000000000b3', '28030000-0000-0000-0000-000000000224'),
  ('28030000-0000-0000-0000-000000000114', '28030000-0000-0000-0000-0000000000a1', '28030000-0000-0000-0000-0000000000e4', 'RSD other WO', 'Issued', 0, 'exclusive', 0,
   null, '28030000-0000-0000-0000-000000000225');
-- a named keeper only on 221 (the keeperless fallback is per warehouse)
insert into stock_warehouse_keepers (org_id, warehouse_id, user_id) values
  ('28030000-0000-0000-0000-0000000000a1', '28030000-0000-0000-0000-000000000221', '28030000-0000-0000-0000-0000000000b5');

-- ── two-step transfers: one addressed to a keepered destination, one to a keeperless one ─────────────────────
select set_config('pmo.stock_system_write', 'on', true);
insert into stock_warehouses (id, org_id, code, name, kind) values
  ('28030000-0000-0000-0000-000000000223', '28030000-0000-0000-0000-0000000000a1', 'RSD-T', 'Transit A', 'transit');
select set_config('pmo.stock_system_write', 'off', true);
insert into stock_transfers (org_id, number, from_warehouse_id, to_warehouse_id, transit_warehouse_id, status, sent_by) values
  ('28030000-0000-0000-0000-0000000000a1', 'TST-RSD-A', '28030000-0000-0000-0000-000000000220', '28030000-0000-0000-0000-000000000221', '28030000-0000-0000-0000-000000000223', 'Sent', '28030000-0000-0000-0000-0000000000b3'),
  ('28030000-0000-0000-0000-0000000000a1', 'TST-RSD-B', '28030000-0000-0000-0000-000000000221', '28030000-0000-0000-0000-000000000220', '28030000-0000-0000-0000-000000000223', 'Sent', '28030000-0000-0000-0000-0000000000b3'),
  ('28030000-0000-0000-0000-0000000000a1', 'TST-RSD-C', '28030000-0000-0000-0000-000000000220', '28030000-0000-0000-0000-000000000224', '28030000-0000-0000-0000-000000000223', 'Sent', '28030000-0000-0000-0000-0000000000b1'),
  ('28030000-0000-0000-0000-0000000000a1', 'TST-RSD-D', '28030000-0000-0000-0000-000000000220', '28030000-0000-0000-0000-000000000225', '28030000-0000-0000-0000-000000000223', 'Sent', '28030000-0000-0000-0000-0000000000b1');

-- ── crews and tool lines (the field-controller fallback) ─────────────────────────────────────────────────────
insert into crews (id, org_id, code, name, field_controller_id) values
  ('28030000-0000-0000-0000-000000000300', '28030000-0000-0000-0000-0000000000a1', 'CA', 'Crew no controller', null),
  ('28030000-0000-0000-0000-000000000301', '28030000-0000-0000-0000-0000000000a1', 'CB', 'Crew with controller', '28030000-0000-0000-0000-0000000000b4'),
  ('28030000-0000-0000-0000-000000000302', '28030000-0000-0000-0000-0000000000a2', 'CC', 'Crew B no controller', null);
insert into crew_tool_lines (id, org_id, crew_id, name, serial, held_qty) values
  ('28030000-0000-0000-0000-000000000310', '28030000-0000-0000-0000-0000000000a1', '28030000-0000-0000-0000-000000000300', 'Hammer A', null, 5),
  ('28030000-0000-0000-0000-000000000311', '28030000-0000-0000-0000-0000000000a1', '28030000-0000-0000-0000-000000000301', 'Hammer B', null, 5),
  ('28030000-0000-0000-0000-000000000312', '28030000-0000-0000-0000-0000000000a2', '28030000-0000-0000-0000-000000000302', 'Hammer C', null, 5);

-- ── daily site reports: submitted reports whose author is never the validator ─────────────────────────────────
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) values
  ('28030000-0000-0000-0000-000000000230', '28030000-0000-0000-0000-0000000000a1', '28030000-0000-0000-0000-0000000000e1', 'L-A', 'Priced pipe', 'm', 100, 100),
  ('28030000-0000-0000-0000-000000000231', '28030000-0000-0000-0000-0000000000a2', '28030000-0000-0000-0000-0000000000e2', 'L-B', 'Priced trench', 'm', 100, 80),
  ('28030000-0000-0000-0000-000000000232', '28030000-0000-0000-0000-0000000000a3', '28030000-0000-0000-0000-0000000000e3', 'L-C', 'Priced weld', 'm', 100, 60);
insert into work_order_lines (id, org_id, work_order_id, boq_item_id, quantity) values
  ('28030000-0000-0000-0000-000000000241', '28030000-0000-0000-0000-0000000000a1', '28030000-0000-0000-0000-000000000110', '28030000-0000-0000-0000-000000000230', 100),
  ('28030000-0000-0000-0000-000000000242', '28030000-0000-0000-0000-0000000000a2', '28030000-0000-0000-0000-000000000111', '28030000-0000-0000-0000-000000000231', 100),
  ('28030000-0000-0000-0000-000000000243', '28030000-0000-0000-0000-0000000000a3', '28030000-0000-0000-0000-000000000112', '28030000-0000-0000-0000-000000000232', 100);
insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, author_id, status, submitted_at) values
  ('28030000-0000-0000-0000-000000000400', '28030000-0000-0000-0000-0000000000a1', '28030000-0000-0000-0000-0000000000e1',
   '28030000-0000-0000-0000-000000000110', current_date - 1, '28030000-0000-0000-0000-0000000000b2', 'submitted', now()),
  ('28030000-0000-0000-0000-000000000401', '28030000-0000-0000-0000-0000000000a1', '28030000-0000-0000-0000-0000000000e1',
   '28030000-0000-0000-0000-000000000110', current_date - 2, '28030000-0000-0000-0000-0000000000b2', 'submitted', now()),
  ('28030000-0000-0000-0000-000000000402', '28030000-0000-0000-0000-0000000000a2', '28030000-0000-0000-0000-0000000000e2',
   '28030000-0000-0000-0000-000000000111', current_date - 1, '28030000-0000-0000-0000-0000000000ca', 'submitted', now()),
  ('28030000-0000-0000-0000-000000000403', '28030000-0000-0000-0000-0000000000a2', '28030000-0000-0000-0000-0000000000e2',
   '28030000-0000-0000-0000-000000000111', current_date - 2, '28030000-0000-0000-0000-0000000000ca', 'submitted', now()),
  ('28030000-0000-0000-0000-000000000404', '28030000-0000-0000-0000-0000000000a3', '28030000-0000-0000-0000-0000000000e3',
   '28030000-0000-0000-0000-000000000112', current_date - 1, '28030000-0000-0000-0000-0000000000d1', 'submitted', now()),
  ('28030000-0000-0000-0000-000000000405', '28030000-0000-0000-0000-0000000000a1', '28030000-0000-0000-0000-0000000000e1',
   '28030000-0000-0000-0000-000000000110', current_date - 3, '28030000-0000-0000-0000-0000000000b2', 'submitted', now()),
  ('28030000-0000-0000-0000-000000000406', '28030000-0000-0000-0000-0000000000a2', '28030000-0000-0000-0000-0000000000e2',
   '28030000-0000-0000-0000-000000000111', current_date - 3, '28030000-0000-0000-0000-0000000000ca', 'submitted', now());
insert into dsr_progress_lines (id, org_id, report_id, position, work_order_line_id, quantity, unit) values
  ('28030000-0000-0000-0000-000000000410', '28030000-0000-0000-0000-0000000000a1', '28030000-0000-0000-0000-000000000400', 1, '28030000-0000-0000-0000-000000000241', 5, 'm'),
  ('28030000-0000-0000-0000-000000000411', '28030000-0000-0000-0000-0000000000a1', '28030000-0000-0000-0000-000000000401', 1, '28030000-0000-0000-0000-000000000241', 5, 'm'),
  ('28030000-0000-0000-0000-000000000412', '28030000-0000-0000-0000-0000000000a2', '28030000-0000-0000-0000-000000000402', 1, '28030000-0000-0000-0000-000000000242', 5, 'm'),
  ('28030000-0000-0000-0000-000000000413', '28030000-0000-0000-0000-0000000000a2', '28030000-0000-0000-0000-000000000403', 1, '28030000-0000-0000-0000-000000000242', 5, 'm'),
  ('28030000-0000-0000-0000-000000000414', '28030000-0000-0000-0000-0000000000a3', '28030000-0000-0000-0000-000000000404', 1, '28030000-0000-0000-0000-000000000243', 5, 'm'),
  ('28030000-0000-0000-0000-000000000415', '28030000-0000-0000-0000-0000000000a1', '28030000-0000-0000-0000-000000000405', 1, '28030000-0000-0000-0000-000000000241', 5, 'm'),
  ('28030000-0000-0000-0000-000000000416', '28030000-0000-0000-0000-0000000000a2', '28030000-0000-0000-0000-000000000406', 1, '28030000-0000-0000-0000-000000000242', 5, 'm');
insert into storage.objects (bucket_id, name, owner) values
  ('site-report-photos', '28030000-0000-0000-0000-0000000000a1/28030000-0000-0000-0000-000000000400/28030000-0000-0000-0000-0000000004f0/form.jpg', '28030000-0000-0000-0000-0000000000b2'),
  ('site-report-photos', '28030000-0000-0000-0000-0000000000a1/28030000-0000-0000-0000-000000000401/28030000-0000-0000-0000-0000000004f1/form.jpg', '28030000-0000-0000-0000-0000000000b2'),
  ('site-report-photos', '28030000-0000-0000-0000-0000000000a2/28030000-0000-0000-0000-000000000402/28030000-0000-0000-0000-0000000004f2/form.jpg', '28030000-0000-0000-0000-0000000000ca'),
  ('site-report-photos', '28030000-0000-0000-0000-0000000000a2/28030000-0000-0000-0000-000000000403/28030000-0000-0000-0000-0000000004f3/form.jpg', '28030000-0000-0000-0000-0000000000ca'),
  ('site-report-photos', '28030000-0000-0000-0000-0000000000a1/28030000-0000-0000-0000-000000000405/28030000-0000-0000-0000-0000000004f5/form.jpg', '28030000-0000-0000-0000-0000000000b2'),
  ('site-report-photos', '28030000-0000-0000-0000-0000000000a2/28030000-0000-0000-0000-000000000406/28030000-0000-0000-0000-0000000004f6/form.jpg', '28030000-0000-0000-0000-0000000000ca'),
  ('site-report-photos', '28030000-0000-0000-0000-0000000000a3/28030000-0000-0000-0000-000000000404/28030000-0000-0000-0000-0000000004f4/form.jpg', '28030000-0000-0000-0000-0000000000d1');
insert into dsr_photos (org_id, report_id, kind, file_path) values
  ('28030000-0000-0000-0000-0000000000a1', '28030000-0000-0000-0000-000000000400', 'paper_form', '28030000-0000-0000-0000-0000000000a1/28030000-0000-0000-0000-000000000400/28030000-0000-0000-0000-0000000004f0/form.jpg'),
  ('28030000-0000-0000-0000-0000000000a1', '28030000-0000-0000-0000-000000000401', 'paper_form', '28030000-0000-0000-0000-0000000000a1/28030000-0000-0000-0000-000000000401/28030000-0000-0000-0000-0000000004f1/form.jpg'),
  ('28030000-0000-0000-0000-0000000000a2', '28030000-0000-0000-0000-000000000402', 'paper_form', '28030000-0000-0000-0000-0000000000a2/28030000-0000-0000-0000-000000000402/28030000-0000-0000-0000-0000000004f2/form.jpg'),
  ('28030000-0000-0000-0000-0000000000a2', '28030000-0000-0000-0000-000000000403', 'paper_form', '28030000-0000-0000-0000-0000000000a2/28030000-0000-0000-0000-000000000403/28030000-0000-0000-0000-0000000004f3/form.jpg'),
  ('28030000-0000-0000-0000-0000000000a1', '28030000-0000-0000-0000-000000000405', 'paper_form', '28030000-0000-0000-0000-0000000000a1/28030000-0000-0000-0000-000000000405/28030000-0000-0000-0000-0000000004f5/form.jpg'),
  ('28030000-0000-0000-0000-0000000000a2', '28030000-0000-0000-0000-000000000406', 'paper_form', '28030000-0000-0000-0000-0000000000a2/28030000-0000-0000-0000-000000000406/28030000-0000-0000-0000-0000000004f6/form.jpg'),
  ('28030000-0000-0000-0000-0000000000a3', '28030000-0000-0000-0000-000000000404', 'paper_form', '28030000-0000-0000-0000-0000000000a3/28030000-0000-0000-0000-000000000404/28030000-0000-0000-0000-0000000004f4/form.jpg');

-- ── helpers ───────────────────────────────────────────────────────────────────────────────────────────────────
create or replace function pg_temp.as_user(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
create or replace function pg_temp.err(p_uid uuid, p_sql text) returns text language plpgsql as $$
begin
  perform pg_temp.as_user(p_uid);
  execute p_sql;
  return 'ok';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end $$;
create or replace function pg_temp.val(p_uid uuid, p_sql text) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.as_user(p_uid);
  execute p_sql into v;
  return coalesce(v, '<null>');
exception when others then
  return 'error ' || sqlstate || ' ' || sqlerrm;
end $$;

-- ── §1 no process CONTENT ships (AC-RSD-009; the 28 Nov ruling) ───────────────────────────────────────────────
select lives_ok($$ select public.seed_org_defaults('28030000-0000-0000-0000-0000000000a1') $$,
  'seed_org_defaults runs unchanged (pipeline rows only)');
select lives_ok($$ select public.seed_org_defaults('28030000-0000-0000-0000-0000000000a2') $$,
  'seed_org_defaults runs for the second organisation');
select is((select (select count(*)::text from work_order_checklist_items where org_id = '28030000-0000-0000-0000-0000000000a1')
        || '|' || (select count(*)::text from approval_chain_steps where org_id = '28030000-0000-0000-0000-0000000000a1')
        || '|' || (select count(*)::text from closeout_checklist_templates where org_id = '28030000-0000-0000-0000-0000000000a1')
        || '|' || (select count(*)::text from billing_step_templates where org_id = '28030000-0000-0000-0000-0000000000a1')
        || '|' || (select count(*)::text from work_order_checklist_items where org_id = '28030000-0000-0000-0000-0000000000a2')
        || '|' || (select count(*)::text from approval_chain_steps where org_id = '28030000-0000-0000-0000-0000000000a2')
        || '|' || (select count(*)::text from closeout_checklist_templates where org_id = '28030000-0000-0000-0000-0000000000a2')
        || '|' || (select count(*)::text from billing_step_templates where org_id = '28030000-0000-0000-0000-0000000000a2')),
  '0|0|0|0|0|0|0|0',
  'AC-RSD-009 no organisation receives check lines, chain steps, close-out items or a billing template');
select is((select pcm_scheduled_reports_enabled from organizations
            where id = '28030000-0000-0000-0000-0000000000a1'), true,
  'AC-RSD-008 the Project Control Manager scheduled reports ship enabled (2580, unchanged)');

-- ── §2 the daily-report validators (AC-RSD-003) ───────────────────────────────────────────────────────────────
-- Org A, no setting: an unkeyed Engineer fills quantity_surveyor; an unkeyed PM fills project_control_manager.
select is(pg_temp.val('28030000-0000-0000-0000-0000000000b3',
  $$ select exists (select 1 from public.dsr_validation_queue() q
                     where q.report_id = '28030000-0000-0000-0000-000000000401') $$), 'true',
  'AC-RSD-003 a default validator sees the report in the validation queue');
select is(pg_temp.val('28030000-0000-0000-0000-0000000000b2',
  $$ select exists (select 1 from public.dsr_validation_queue() q
                     where q.report_id = '28030000-0000-0000-0000-000000000401') $$), 'false',
  'AC-RSD-003 the report''s author does not see their own report in the validation queue');  -- mut:rsd_queue_author
select is(pg_temp.val('28030000-0000-0000-0000-0000000000b4',
  $$ select (public.get_dsr_validation_route('28030000-0000-0000-0000-000000000401'))->>'route_kind' $$),
  'project_manager',
  'AC-RSD-003 the validation route still names the project''s manager first');
select is(pg_temp.val('28030000-0000-0000-0000-0000000000b4',
  $$ select coalesce((public.get_dsr_validation_route('28030000-0000-0000-0000-000000000401')->'validate_roles')::text, 'absent') $$),
  '["project_control_manager", "quantity_surveyor"]',
  'AC-RSD-003 the route names the default validator roles while nothing is set');  -- mut:rsd_dsr_default_keys
select is(pg_temp.err('28030000-0000-0000-0000-0000000000b3',
  $$ select public.dsr_validate('28030000-0000-0000-0000-000000000400') $$), 'ok',
  'AC-RSD-003 an unkeyed Engineer validates by default (fills quantity_surveyor)');  -- mut:rsd_dsr_default_includes
select is(pg_temp.err('28030000-0000-0000-0000-0000000000b2',
  $$ select public.dsr_validate('28030000-0000-0000-0000-000000000401') $$),
  '42501 the author of a report cannot validate it',
  'AC-RSD-003 the author never validates their own report (unchanged SoD)');
select is(pg_temp.err('28030000-0000-0000-0000-0000000000b4',
  $$ select public.dsr_validate('28030000-0000-0000-0000-000000000401') $$), 'ok',
  'AC-RSD-003 an unkeyed Project Manager validates by default (fills project_control_manager)');
select is(pg_temp.err('28030000-0000-0000-0000-0000000000b5',
  $$ select public.dsr_validate('28030000-0000-0000-0000-000000000405') $$), 'ok',
  'AC-RSD-003 Finance still validates (unchanged path)');

-- Org B, nothing set: the keyed quantity surveyor validates too (the default is keyed on the same role keys).
select is(pg_temp.err('28030000-0000-0000-0000-0000000000c4',
  $$ select public.dsr_validate('28030000-0000-0000-0000-000000000406') $$), 'ok',
  'AC-RSD-003 a keyed quantity_surveyor validates by default before any Admin list exists');  -- mut:rsd_dsr_default_includes

-- Org B: an Admin list overrides the default and admits key holders only.
select is(pg_temp.err('28030000-0000-0000-0000-0000000000c1',
  $$ select public.set_daily_report_validate_roles(array['quantity_surveyor']::text[]) $$), 'ok',
  'AC-RSD-003 an Admin sets the validator roles');
select is(pg_temp.err('28030000-0000-0000-0000-0000000000c6',
  $$ select public.dsr_validate('28030000-0000-0000-0000-000000000402') $$),
  '42501 you cannot validate site reports on this project',
  'AC-RSD-003 an unkeyed Engineer is refused once the Admin set their own list');  -- mut:rsd_dsr_admin_wins
select is(pg_temp.err('28030000-0000-0000-0000-0000000000c4',
  $$ select public.dsr_validate('28030000-0000-0000-0000-000000000402') $$), 'ok',
  'AC-RSD-003 the Admin''s keyed quantity surveyor validates');
select is(pg_temp.err('28030000-0000-0000-0000-0000000000c1',
  $$ select public.set_daily_report_validate_roles(array['hr_officer']::text[]) $$), 'ok',
  'AC-RSD-003 the Admin names a role with no holder');
select is(pg_temp.val('28030000-0000-0000-0000-0000000000c1',
  $$ select (public.get_dsr_validation_route('28030000-0000-0000-0000-000000000403'))->>'route_kind' $$),
  'finance_admin', 'AC-RSD-003 the route falls back to the Finance/Admin audience');
-- Org C: its sole Admin is the report's author, so neither the Admin arm nor a role holder can validate — the
-- report waits, and the route resolves as nobody.
select is(pg_temp.err('28030000-0000-0000-0000-0000000000d1',
  $$ select public.set_daily_report_validate_roles(array['hr_officer']::text[]) $$), 'ok',
  'AC-RSD-003 the sole Admin names a role with no holder');
-- The queue is the validators' worklist: with the author excluded (and this org's sole Admin being the author),
-- nobody sees the row at all — there is no validator to wait for.
select is(pg_temp.val('28030000-0000-0000-0000-0000000000d1',
  $$ select exists (select 1 from public.dsr_validation_queue() q
                     where q.report_id = '28030000-0000-0000-0000-000000000404') $$), 'false',
  'AC-RSD-003 the author does not see their own report even when no other validator exists');
select is(pg_temp.val('28030000-0000-0000-0000-0000000000d1',
  $$ select (public.get_dsr_validation_route('28030000-0000-0000-0000-000000000404'))->>'route_kind' $$),
  'nobody', 'AC-RSD-003 the route resolves as nobody with no eligible validator');

-- ── §3 the keeper fallback (AC-RSD-006) ───────────────────────────────────────────────────────────────────────
select is(pg_temp.val('28030000-0000-0000-0000-0000000000b3',
  $$ select public.stock_assert_keeper('28030000-0000-0000-0000-0000000000a1', '28030000-0000-0000-0000-000000000224',
                                       '28030000-0000-0000-0000-0000000000b3') $$), 'false',
  'AC-RSD-006 an unkeyed Engineer passes the keeper guard on their work order''s keeperless site');  -- mut:rsd_keeper_default
select is(pg_temp.err('28030000-0000-0000-0000-0000000000b3',
  $$ select public.stock_assert_keeper('28030000-0000-0000-0000-0000000000a1', '28030000-0000-0000-0000-000000000220',
                                       '28030000-0000-0000-0000-0000000000b3') $$),
  'P0001 STK_NOT_KEEPER: you do not keep this warehouse',
  'AC-RSD-006 an unkeyed Engineer is refused at the keeperless central store');  -- mut:rsd_keeper_wo_scope
select is(pg_temp.err('28030000-0000-0000-0000-0000000000b3',
  $$ select public.stock_assert_keeper('28030000-0000-0000-0000-0000000000a1', '28030000-0000-0000-0000-000000000225',
                                       '28030000-0000-0000-0000-0000000000b3') $$),
  'P0001 STK_NOT_KEEPER: you do not keep this warehouse',
  'AC-RSD-006 an unkeyed Engineer is refused at another project''s keeperless site');  -- mut:rsd_keeper_wo_scope
select is(pg_temp.val('28030000-0000-0000-0000-0000000000b3',
  $$ select string_agg(w::text, ',') from unnest(public.stock_my_default_kept_warehouses()) w $$), '28030000-0000-0000-0000-000000000224',
  'AC-RSD-006 the screens'' list of default-kept locations is the work order''s keeperless site only');
select is(pg_temp.err('28030000-0000-0000-0000-0000000000b4',
  $$ select public.stock_assert_keeper('28030000-0000-0000-0000-0000000000a1', '28030000-0000-0000-0000-000000000220',
                                       '28030000-0000-0000-0000-0000000000b4') $$),
  'P0001 STK_NOT_KEEPER: you do not keep this warehouse',
  'AC-RSD-006 a Project Manager level person is still refused (not a storekeeper)');
select is(pg_temp.err('28030000-0000-0000-0000-0000000000b3',
  $$ select public.stock_assert_keeper('28030000-0000-0000-0000-0000000000a1', '28030000-0000-0000-0000-000000000221',
                                       '28030000-0000-0000-0000-0000000000b3') $$),
  'P0001 STK_NOT_KEEPER: you do not keep this warehouse',
  'AC-RSD-006 a warehouse with a named keeper refuses another storekeeper');  -- mut:rsd_keeper_scoped
select is(pg_temp.val('28030000-0000-0000-0000-0000000000b5',
  $$ select public.stock_assert_keeper('28030000-0000-0000-0000-0000000000a1', '28030000-0000-0000-0000-000000000221',
                                       '28030000-0000-0000-0000-0000000000b5') $$), 'false',
  'AC-RSD-006 the named keeper still passes');
select is(pg_temp.val('28030000-0000-0000-0000-0000000000b1',
  $$ select public.stock_assert_keeper('28030000-0000-0000-0000-0000000000a1', '28030000-0000-0000-0000-000000000220',
                                       '28030000-0000-0000-0000-0000000000b1') $$), 'true',
  'AC-RSD-006 the Admin override still returns true (and audits)');
select is(pg_temp.val('28030000-0000-0000-0000-0000000000c9',
  $$ select public.stock_assert_keeper('28030000-0000-0000-0000-0000000000a2', '28030000-0000-0000-0000-000000000222',
                                       '28030000-0000-0000-0000-0000000000c9') $$), 'false',
  'AC-RSD-006 the keyed storekeeper passes on their keeperless warehouse');

-- ── §3b the receive side of a two-step transfer (AC-RSD-006; stock_transfer_actor_ok, 1308) ───────────────────
select is(pg_temp.val('28030000-0000-0000-0000-0000000000b3',
  $$ select public.stock_transfer_actor_ok((select t from stock_transfers t where t.number = 'TST-RSD-C'), 'receive') $$), 'true',
  'AC-RSD-006 an unkeyed Engineer may receive for their work order''s keeperless site');  -- mut:rsd_transfer_receive
select is(pg_temp.val('28030000-0000-0000-0000-0000000000b3',
  $$ select public.stock_transfer_actor_ok((select t from stock_transfers t where t.number = 'TST-RSD-B'), 'receive') $$), 'false',
  'AC-RSD-006 an unkeyed Engineer may not receive at the keeperless central store');  -- mut:rsd_keeper_wo_scope
select is(pg_temp.val('28030000-0000-0000-0000-0000000000b3',
  $$ select public.stock_transfer_actor_ok((select t from stock_transfers t where t.number = 'TST-RSD-D'), 'receive') $$), 'false',
  'AC-RSD-006 an unkeyed Engineer may not receive at another project''s keeperless site');  -- mut:rsd_keeper_wo_scope
select is(pg_temp.val('28030000-0000-0000-0000-0000000000b5',
  $$ select public.stock_transfer_actor_ok((select t from stock_transfers t where t.number = 'TST-RSD-C'), 'receive') $$), 'false',
  'AC-RSD-006 a Finance member may not receive it');
select is(pg_temp.val('28030000-0000-0000-0000-0000000000b3',
  $$ select public.stock_transfer_actor_ok((select t from stock_transfers t where t.number = 'TST-RSD-A'), 'receive') $$), 'false',
  'AC-RSD-006 a destination that names a keeper keeps the named-only rule');
select is(pg_temp.err('28030000-0000-0000-0000-0000000000b3',
  $$ select public.stock_assert_not_self_receive((select t from stock_transfers t where t.number = 'TST-RSD-B')) $$),
  'P0001 STK_SELF_RECEIVE: the person who sent a transfer cannot be the one who receives it',
  'AC-RSD-006 the fallback never lifts the self-receive refusal: the sender stays out (FR-TST-024, unchanged)');

-- ── §4 the crew field-controller fallback (AC-RSD-007) ────────────────────────────────────────────────────────
select is(pg_temp.err('28030000-0000-0000-0000-0000000000b3',
  $$ select public.report_crew_tool(gen_random_uuid(), '28030000-0000-0000-0000-000000000310', 'lost', 1, 'stolen from store', null) $$), 'ok',
  'AC-RSD-007 an unkeyed Engineer reports a tool for a crew with no field controller');  -- mut:rsd_tool_default
select is(pg_temp.err('28030000-0000-0000-0000-0000000000b5',
  $$ select public.report_crew_tool(gen_random_uuid(), '28030000-0000-0000-0000-000000000310', 'lost', 1, 'second loss', null) $$),
  '42501 CTR_NOT_ALLOWED: only the crew''s field controller or site supervisor, a crew manager or the keeper of its site store reports a tool',
  'AC-RSD-007 a Finance member is still refused (not a site supervisor, not a crew manager)');
select is(pg_temp.err('28030000-0000-0000-0000-0000000000b3',
  $$ select public.report_crew_tool(gen_random_uuid(), '28030000-0000-0000-0000-000000000311', 'lost', 1, 'loss on controlled crew', null) $$),
  '42501 CTR_NOT_ALLOWED: only the crew''s field controller or site supervisor, a crew manager or the keeper of its site store reports a tool',
  'AC-RSD-007 a crew with a named controller refuses another site supervisor');  -- mut:rsd_tool_named
select is(pg_temp.err('28030000-0000-0000-0000-0000000000b4',
  $$ select public.report_crew_tool(gen_random_uuid(), '28030000-0000-0000-0000-000000000311', 'lost', 1, 'controller reports', null) $$), 'ok',
  'AC-RSD-007 the named field controller still reports');
select is(pg_temp.err('28030000-0000-0000-0000-0000000000c8',
  $$ select public.report_crew_tool(gen_random_uuid(), '28030000-0000-0000-0000-000000000312', 'lost', 1, 'keyed supervisor', null) $$), 'ok',
  'AC-RSD-007 the keyed site supervisor reports for the controllerless crew');
select is(pg_temp.err('28030000-0000-0000-0000-0000000000c2',
  $$ select public.report_crew_tool(gen_random_uuid(), '28030000-0000-0000-0000-000000000312', 'lost', 1, 'keyed coordinator', null) $$),
  '42501 CTR_NOT_ALLOWED: only the crew''s field controller or site supervisor, a crew manager or the keeper of its site store reports a tool',
  'AC-RSD-007 a keyed member of another role is refused (a keyed person is judged by their key alone)');
-- diagnostics (the keyed coordinator above must not fill site_supervisor; pin the arms separately)
select is(pg_temp.val('28030000-0000-0000-0000-0000000000c2',
  $$ select public.holds_job_role('28030000-0000-0000-0000-0000000000c2', 'site_supervisor') $$), 'false',
  'diagnostic: holds_job_role answers false for a keyed coordinator asking for site_supervisor');
select is(pg_temp.val('28030000-0000-0000-0000-0000000000c2',
  $$ select public.crew_tool_may_manage('28030000-0000-0000-0000-000000000302') $$), 'false',
  'diagnostic: crew_tool_may_manage answers false for the keyed coordinator on the controllerless crew');
select is(pg_temp.val('28030000-0000-0000-0000-0000000000c2',
  $$ select position('site_supervisor' in (select prosrc from pg_proc where proname = 'report_crew_tool' and pronamespace = 'public'::regnamespace limit 1)) > 0 $$), 'true',
  'diagnostic: the live report_crew_tool body carries the fallback arm');
-- The photo gates read the same identity: a damaged report needs its photo, so the fallback reaches the upload
-- (crew_tool_is_reporter, 1158) and the report's file rows (crew_tool_can_report, 2041) too.
select is(pg_temp.val('28030000-0000-0000-0000-0000000000c8',
  $$ select public.crew_tool_is_reporter() $$), 'true',
  'AC-RSD-007 the site supervisor of an organisation with a controllerless crew may upload a report photo');
select is(pg_temp.val('28030000-0000-0000-0000-0000000000c9',
  $$ select public.crew_tool_is_reporter() $$), 'false',
  'AC-RSD-007 a keyed storekeeper is not a photo reporter (judged by their key alone)');
select is(pg_temp.val('28030000-0000-0000-0000-0000000000c8',
  $$ select public.crew_tool_can_report('28030000-0000-0000-0000-000000000312') $$), 'true',
  'AC-RSD-007 the site supervisor may add a file to the controllerless crew''s open report');
select is(pg_temp.val('28030000-0000-0000-0000-0000000000c2',
  $$ select public.crew_tool_can_report('28030000-0000-0000-0000-000000000312') $$), 'false',
  'AC-RSD-007 a keyed coordinator may not add files to that report');

-- ── §5 hygiene ────────────────────────────────────────────────────────────────────────────────────────────────
select is((select string_agg(proname || ':' || coalesce((proconfig[array_upper(proconfig, 1)] ~ '^search_path=.*pg_temp$')::text, 'false'), ',' order by proname)
             from pg_proc where pronamespace = 'public'::regnamespace
              and proname in ('stock_assert_keeper', 'stock_transfer_actor_ok', 'report_crew_tool', 'actor_has_role_capability',
                              'dsr_validation_queue', 'get_dsr_validation_route', 'dsr_fills_validate_role',
                              'crew_tool_is_reporter', 'crew_tool_can_report', 'stock_default_keeper', 'stock_my_default_kept_warehouses')),
  'actor_has_role_capability:true,crew_tool_can_report:true,crew_tool_is_reporter:true,dsr_fills_validate_role:true,dsr_validation_queue:true,get_dsr_validation_route:true,report_crew_tool:true,stock_assert_keeper:true,stock_default_keeper:true,stock_my_default_kept_warehouses:true,stock_transfer_actor_ok:true',
  'every function this round touches sets its search path with pg_temp last');

select * from finish();
rollback;
