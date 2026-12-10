-- 2977_work_order_equipment.test.sql — #3097 (first part): a machine on a work order is a record; the unit carries the
-- client's reference and pass status. Reads follow the equipment audience, writes the unit's existing edit roles, and no
-- role gains a right it did not hold.
begin;
create extension if not exists pgtap;
select plan(21);

insert into organizations (id, name, default_currency, default_timezone) values
  ('29770000-0000-0000-0000-0000000000a0', 'Woeq Org A', 'IDR', 'UTC'),
  ('29770000-0000-0000-0000-0000000000b0', 'Woeq Org B', 'IDR', 'UTC');
insert into auth.users (id, email) values
  ('29770000-0000-0000-0000-0000000000a1', 'woeq-admin@example.com'),
  ('29770000-0000-0000-0000-0000000000a2', 'woeq-pm@example.com'),
  ('29770000-0000-0000-0000-0000000000a3', 'woeq-eng@example.com'),
  ('29770000-0000-0000-0000-0000000000a4', 'woeq-fin@example.com'),
  ('29770000-0000-0000-0000-0000000000b2', 'woeq-b-pm@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('29770000-0000-0000-0000-0000000000a1', '29770000-0000-0000-0000-0000000000a0', 'Woeq Admin', 'woeq-admin@example.com', 'Admin', 'active'),
  ('29770000-0000-0000-0000-0000000000a2', '29770000-0000-0000-0000-0000000000a0', 'Woeq PM', 'woeq-pm@example.com', 'Project Manager', 'active'),
  ('29770000-0000-0000-0000-0000000000a3', '29770000-0000-0000-0000-0000000000a0', 'Woeq Eng', 'woeq-eng@example.com', 'Engineer', 'active'),
  ('29770000-0000-0000-0000-0000000000a4', '29770000-0000-0000-0000-0000000000a0', 'Woeq Fin', 'woeq-fin@example.com', 'Finance', 'active'),
  ('29770000-0000-0000-0000-0000000000b2', '29770000-0000-0000-0000-0000000000b0', 'Woeq B PM', 'woeq-b-pm@example.com', 'Project Manager', 'active');

insert into projects (id, org_id, name, status) values
  ('29770000-0000-0000-0000-0000000000c1', '29770000-0000-0000-0000-0000000000a0', 'Woeq Site', 'Ongoing Project');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('29770000-0000-0000-0000-0000000000d1', '29770000-0000-0000-0000-0000000000a0', '29770000-0000-0000-0000-0000000000c1', 'Woeq Order', 'Issued', 0, 'exclusive', 0),
  ('29770000-0000-0000-0000-0000000000d2', '29770000-0000-0000-0000-0000000000a0', '29770000-0000-0000-0000-0000000000c1', 'Woeq Cancelled', 'Cancelled', 0, 'exclusive', 0);
insert into equipment_assets (id, org_id, code, name) values
  ('29770000-0000-0000-0000-0000000000e1', '29770000-0000-0000-0000-0000000000a0', 'WOEQ-1', 'Excavator'),
  ('29770000-0000-0000-0000-0000000000e2', '29770000-0000-0000-0000-0000000000a0', 'WOEQ-2', 'Roller'),
  ('29770000-0000-0000-0000-0000000000f1', '29770000-0000-0000-0000-0000000000b0', 'WOEQ-B1', 'Foreign crane');

create or replace function pg_temp.act_as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
set local role authenticated;

-- ── the assignment (Admin), and its one-live-row rule ──
select pg_temp.act_as('29770000-0000-0000-0000-0000000000a1');
select lives_ok(
  $$ insert into work_order_equipment (work_order_id, asset_id) values ('29770000-0000-0000-0000-0000000000d1', '29770000-0000-0000-0000-0000000000e1') $$,
  'AC-WOEQ-001 an Admin puts a machine on a work order as a record');
select is((select assigned_by from work_order_equipment where work_order_id = '29770000-0000-0000-0000-0000000000d1' and asset_id = '29770000-0000-0000-0000-0000000000e1'), '29770000-0000-0000-0000-0000000000a1'::uuid,
  'AC-WOEQ-001 the record names who assigned the machine');
select throws_ok(
  $$ insert into work_order_equipment (work_order_id, asset_id) values ('29770000-0000-0000-0000-0000000000d1', '29770000-0000-0000-0000-0000000000e1') $$,
  '23505', null, 'AC-WOEQ-001 a machine is on the same order once');

-- ── who may assign: the roles that already edit the unit, and only them ──
select pg_temp.act_as('29770000-0000-0000-0000-0000000000a2');
select lives_ok(
  $$ insert into work_order_equipment (work_order_id, asset_id) values ('29770000-0000-0000-0000-0000000000d1', '29770000-0000-0000-0000-0000000000e2') $$,
  'AC-WOEQ-002 a Project Manager also assigns a machine');
select pg_temp.act_as('29770000-0000-0000-0000-0000000000a3');
select throws_ok(
  $$ insert into work_order_equipment (work_order_id, asset_id) values ('29770000-0000-0000-0000-0000000000d1', '29770000-0000-0000-0000-0000000000e2') $$,
  '42501', null, 'AC-WOEQ-002 an Engineer cannot assign a machine');
select pg_temp.act_as('29770000-0000-0000-0000-0000000000a4');
select throws_ok(
  $$ insert into work_order_equipment (work_order_id, asset_id) values ('29770000-0000-0000-0000-0000000000d1', '29770000-0000-0000-0000-0000000000e2') $$,
  '42501', null, 'AC-WOEQ-002 Finance cannot assign a machine');

-- ── both parents must be in the row's own organisation, and a cancelled order takes no machine ──
select pg_temp.act_as('29770000-0000-0000-0000-0000000000b2');
select throws_ok(
  $$ insert into work_order_equipment (work_order_id, asset_id) values ('29770000-0000-0000-0000-0000000000d1', '29770000-0000-0000-0000-0000000000f1') $$,
  '23514', null, 'AC-WOEQ-003 another organisation''s manager cannot reach this work order');
select pg_temp.act_as('29770000-0000-0000-0000-0000000000a2');
select throws_ok(
  $$ insert into work_order_equipment (work_order_id, asset_id) values ('29770000-0000-0000-0000-0000000000d1', '29770000-0000-0000-0000-0000000000f1') $$,
  '23514', null, 'AC-WOEQ-003 a machine of another organisation cannot be assigned');
select throws_ok(
  $$ insert into work_order_equipment (work_order_id, asset_id) values ('29770000-0000-0000-0000-0000000000d2', '29770000-0000-0000-0000-0000000000e2') $$,
  '23514', null, 'AC-WOEQ-003 a cancelled work order takes no machine');

-- ── the read: the equipment audience, scoped to its own organisation ──
select pg_temp.act_as('29770000-0000-0000-0000-0000000000a3');
select is((select count(*)::int from work_order_equipment where work_order_id = '29770000-0000-0000-0000-0000000000d1'), 2,
  'AC-WOEQ-004 an Engineer reads the machines on the order');
select pg_temp.act_as('29770000-0000-0000-0000-0000000000b2');
select is((select count(*)::int from work_order_equipment), 0,
  'AC-WOEQ-004 another organisation reads no assignment');

-- ── taking a machine off archives the record; the machine may then be put back ──
select pg_temp.act_as('29770000-0000-0000-0000-0000000000a2');
select lives_ok(
  $$ update work_order_equipment set archived_at = now() where work_order_id = '29770000-0000-0000-0000-0000000000d1' and asset_id = '29770000-0000-0000-0000-0000000000e1' $$,
  'AC-WOEQ-005 a Project Manager takes a machine off the order');
select is((select count(*)::int from work_order_equipment where archived_at is null), 1,
  'AC-WOEQ-005 the archived record leaves the live set');
select lives_ok(
  $$ insert into work_order_equipment (work_order_id, asset_id) values ('29770000-0000-0000-0000-0000000000d1', '29770000-0000-0000-0000-0000000000e1') $$,
  'AC-WOEQ-005 the same machine can be put back on the order');

-- ── deleting stays with the Admin; the manager's delete removes nothing ──
select pg_temp.act_as('29770000-0000-0000-0000-0000000000a2');
delete from work_order_equipment where asset_id = '29770000-0000-0000-0000-0000000000e2';
select is((select count(*)::int from work_order_equipment where asset_id = '29770000-0000-0000-0000-0000000000e2'), 1,
  'AC-WOEQ-006 a Project Manager cannot delete the record');
select pg_temp.act_as('29770000-0000-0000-0000-0000000000a1');
delete from work_order_equipment where asset_id = '29770000-0000-0000-0000-0000000000e2';
select is((select count(*)::int from work_order_equipment where asset_id = '29770000-0000-0000-0000-0000000000e2'), 0,
  'AC-WOEQ-006 an Admin deletes the record');

-- ── the unit's client reference and pass status: written by the unit's editors, read by the audience ──
select is((select client_pass_status from equipment_assets where id = '29770000-0000-0000-0000-0000000000e2'), 'not_required',
  'AC-WOEQ-007 a machine with no client pass says so');
select pg_temp.act_as('29770000-0000-0000-0000-0000000000a2');
select lives_ok(
  $$ update equipment_assets set client_ref = 'CL-77', client_pass_status = 'approved' where id = '29770000-0000-0000-0000-0000000000e1' $$,
  'AC-WOEQ-007 a Project Manager records the client''s reference and pass status');
select pg_temp.act_as('29770000-0000-0000-0000-0000000000a3');
select is((select client_ref from equipment_assets where id = '29770000-0000-0000-0000-0000000000e1'), 'CL-77',
  'AC-WOEQ-007 an Engineer reads the client''s reference');
select pg_temp.act_as('29770000-0000-0000-0000-0000000000a2');
select throws_ok(
  $$ update equipment_assets set client_pass_status = 'maybe' where id = '29770000-0000-0000-0000-0000000000e1' $$,
  '23514', null, 'AC-WOEQ-007 the pass status admits only its four values');
select pg_temp.act_as('29770000-0000-0000-0000-0000000000a3');
update equipment_assets set client_ref = 'ENG-1' where id = '29770000-0000-0000-0000-0000000000e1';
select is((select client_ref from equipment_assets where id = '29770000-0000-0000-0000-0000000000e1'), 'CL-77',
  'AC-WOEQ-007 an Engineer cannot write the client''s reference');

select * from finish();
rollback;
