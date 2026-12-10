-- csr_requisition.test.sql — #2585 client material requisitions: header, lines, send, cancel, reservations, access.
-- Spec docs/specs/client-material-requisitions.spec.md · plan docs/plans/2026-11-20-client-material-requisitions.md.
-- Migrations under test: 1162_client_requisitions.sql (tables), 1163_client_requisition_rpcs.sql (RPCs).
-- AC-CSR-004 reserved may not exceed requested · AC-CSR-013 send freezes lines and is replay-safe; a cancelled
-- requisition takes no reservation or release · AC-CSR-014 an allocation row of another work order, or a closed work
-- order, is refused · AC-CSR-015 a reservation notifies the creator · AC-CSR-016 no client role writes any of the four
-- tables or the append-only event log · AC-CSR-017 another organisation reads and writes nothing; a same-org role
-- without the action is refused, reads follow the material-request audience · FR-CSR-001/005 create + idempotency.
begin;
create extension if not exists pgtap;
select plan(10);

insert into organizations (id, name, default_currency, default_timezone) values
  ('25850000-0000-0000-0000-00000000020a', 'CSR Req Org', 'IDR', 'Asia/Jakarta'),
  ('25850000-0000-0000-0000-00000000020b', 'CSR Req Other Org', 'IDR', 'Asia/Jakarta');
insert into auth.users (id, email) values
  ('25850000-0000-0000-0000-0000000002a1', 'csrr-admin@example.com'),
  ('25850000-0000-0000-0000-0000000002a2', 'csrr-creator@example.com'),
  ('25850000-0000-0000-0000-0000000002a3', 'csrr-pm@example.com'),
  ('25850000-0000-0000-0000-0000000002a4', 'csrr-eng@example.com'),
  ('25850000-0000-0000-0000-0000000002b1', 'csrr-xorg@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('25850000-0000-0000-0000-0000000002a1', '25850000-0000-0000-0000-00000000020a', 'CSRR Admin',   'csrr-admin@example.com',   'Admin', 'active'),
  ('25850000-0000-0000-0000-0000000002a2', '25850000-0000-0000-0000-00000000020a', 'CSRR Creator', 'csrr-creator@example.com', 'Engineer', 'active'),
  ('25850000-0000-0000-0000-0000000002a3', '25850000-0000-0000-0000-00000000020a', 'CSRR PM',      'csrr-pm@example.com',      'Project Manager', 'active'),
  ('25850000-0000-0000-0000-0000000002a4', '25850000-0000-0000-0000-00000000020a', 'CSRR Eng',     'csrr-eng@example.com',     'Engineer', 'active'),
  ('25850000-0000-0000-0000-0000000002b1', '25850000-0000-0000-0000-00000000020b', 'CSRR XOrg',    'csrr-xorg@example.com',    'Admin', 'active');
update profiles set built_in_role = 'storekeeper' where id = '25850000-0000-0000-0000-0000000002a4';
insert into projects (id, org_id, name, status, project_manager_id) values
  ('25850000-0000-0000-0000-0000000002d1', '25850000-0000-0000-0000-00000000020a', 'CSRR P1', 'Ongoing Project', '25850000-0000-0000-0000-0000000002a3'),
  ('25850000-0000-0000-0000-0000000002d2', '25850000-0000-0000-0000-00000000020a', 'CSRR P2', 'Ongoing Project', '25850000-0000-0000-0000-0000000002a3');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('25850000-0000-0000-0000-000000002401', '25850000-0000-0000-0000-00000000020a', '25850000-0000-0000-0000-0000000002d1', 'CSRR WO1', 'Issued', 10000, 'exclusive', 0),
  ('25850000-0000-0000-0000-000000002402', '25850000-0000-0000-0000-00000000020a', '25850000-0000-0000-0000-0000000002d2', 'CSRR WO2', 'Issued', 10000, 'exclusive', 0);
set local session_replication_role = replica;
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount, currency) values
  ('25850000-0000-0000-0000-000000002403', '25850000-0000-0000-0000-00000000020a', '25850000-0000-0000-0000-0000000002d1', 'CSRR WO closed', 'Closed', 0, 'exclusive', 0, 'IDR');
set local session_replication_role = origin;
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) values
  ('25850000-0000-0000-0000-000000002201', '25850000-0000-0000-0000-00000000020a', '25850000-0000-0000-0000-0000000002d1', 'B1', 'Slab', 'm3', 10, 1000),
  ('25850000-0000-0000-0000-000000002202', '25850000-0000-0000-0000-00000000020a', '25850000-0000-0000-0000-0000000002d2', 'B2', 'Wall', 'm3', 10, 1000);
insert into work_order_lines (id, org_id, work_order_id, boq_item_id, quantity) values
  ('25850000-0000-0000-0000-000000002211', '25850000-0000-0000-0000-00000000020a', '25850000-0000-0000-0000-000000002401', '25850000-0000-0000-0000-000000002201', 10),
  ('25850000-0000-0000-0000-000000002212', '25850000-0000-0000-0000-00000000020a', '25850000-0000-0000-0000-000000002402', '25850000-0000-0000-0000-000000002202', 10);
insert into stock_units (id, org_id, code, name, whole_only) values
  ('25850000-0000-0000-0000-000000002301', '25850000-0000-0000-0000-00000000020a', 'BAG', 'Bag', true);
insert into stock_tags (id, org_id, name, zero_cost) values
  ('25850000-0000-0000-0000-000000002321', '25850000-0000-0000-0000-00000000020a', 'Client supplied', true),
  ('25850000-0000-0000-0000-000000002322', '25850000-0000-0000-0000-00000000020a', 'Own stock', false);
insert into stock_items (id, org_id, code, name, unit_id, tag_id) values
  ('25850000-0000-0000-0000-000000002311', '25850000-0000-0000-0000-00000000020a', 'CEM', 'Cement', '25850000-0000-0000-0000-000000002301', '25850000-0000-0000-0000-000000002321'),
  ('25850000-0000-0000-0000-000000002312', '25850000-0000-0000-0000-00000000020a', 'STL', 'Steel',  '25850000-0000-0000-0000-000000002301', '25850000-0000-0000-0000-000000002322'),
  ('25850000-0000-0000-0000-000000002313', '25850000-0000-0000-0000-00000000020a', 'SND', 'Sand',   '25850000-0000-0000-0000-000000002301', null);

create or replace function pg_temp._as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp._as(uuid) to authenticated;
create temp table t_ids (k text primary key, v uuid);
grant all on t_ids to authenticated;
create temp table file_label_check (like public.stock_document_files including defaults including constraints);
grant insert on file_label_check to authenticated;
select lives_ok($$ insert into file_label_check (document_id, file_path, label) values ('25850000-0000-0000-0000-000000003301', 'slip', 'Picking slip · ' || repeat('A', 200)) $$, 'a slip label can keep its type and a full reference');

set local role authenticated;
select pg_temp._as('25850000-0000-0000-0000-0000000002a2');
insert into t_ids values ('r1', public.csr_create(jsonb_build_object('work_order_id', '25850000-0000-0000-0000-000000002401'), '[{"stock_item_id":"25850000-0000-0000-0000-000000002311","takeoff_quantity":10}]'::jsonb));
select public.csr_send((select v from t_ids where k = 'r1'));
insert into tasks (id, project_id, name, assignee_id, end_date) values ('25850000-0000-0000-0000-000000003301', '25850000-0000-0000-0000-0000000002d1', 'Collect material', '25850000-0000-0000-0000-0000000002a4', '2026-12-20');
insert into tasks (id, project_id, name, assignee_id, end_date) values ('25850000-0000-0000-0000-000000003302', '25850000-0000-0000-0000-0000000002d1', 'Other task', '25850000-0000-0000-0000-0000000002a2', '2026-12-20');
select throws_ok($$ select public.csr_schedule_pickup((select v from t_ids where k = 'r1'), '2026-12-20', '25850000-0000-0000-0000-000000003302') $$, 'P0001', null, 'a task assigned to someone other than a storekeeper is refused');
select lives_ok($$ select public.csr_schedule_pickup((select v from t_ids where k = 'r1'), '2026-12-20', '25850000-0000-0000-0000-000000003301') $$, 'the author links a scheduled pickup task');
select is((select pickup_on from client_requisitions where id = (select v from t_ids where k = 'r1')), '2026-12-20'::date, 'the date is saved');
select is((select pickup_task_id from client_requisitions where id = (select v from t_ids where k = 'r1')), '25850000-0000-0000-0000-000000003301'::uuid, 'the task is saved');
select lives_ok($$ select public.csr_schedule_pickup((select v from t_ids where k = 'r1'), '2026-12-20', '25850000-0000-0000-0000-000000003301') $$, 'a retry of the same schedule is safe');
select throws_ok($$ select public.csr_schedule_pickup((select v from t_ids where k = 'r1'), '2026-12-21', '25850000-0000-0000-0000-000000003301') $$, 'P0001', null, 'a task with a different due date is refused');
select throws_ok($$ select public.csr_schedule_pickup((select v from t_ids where k = 'r1'), '2026-12-20', '25850000-0000-0000-0000-000000003399') $$, 'P0001', null, 'an unknown task is refused');
select pg_temp._as('25850000-0000-0000-0000-0000000002a4');
select throws_ok($$ select public.csr_schedule_pickup((select v from t_ids where k = 'r1'), '2026-12-20', '25850000-0000-0000-0000-000000003301') $$, '42501', null, 'another engineer cannot change the call-off');
reset role;
update profiles set built_in_role = 'field_user' where id = '25850000-0000-0000-0000-0000000002a2';
set local role authenticated;
select pg_temp._as('25850000-0000-0000-0000-0000000002a2');
select throws_ok($$ select public.csr_schedule_pickup((select v from t_ids where k = 'r1'), '2026-12-20', '25850000-0000-0000-0000-000000003301') $$, '42501', null, 'a light account cannot change the call-off');
select * from finish();
rollback;
