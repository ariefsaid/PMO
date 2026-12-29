-- 3119_expiry_document_tasks.test.sql — #3850: an expiry warning can start a task. Migration under test: 3119.
-- Fixtures are written as the owner role; assertions run as the actor.
-- ⚑ Row-changing assertions COUNT ROWS where an RLS-denied write is a silent no-op.
begin;
select plan(27);

insert into organizations (id, name, built_in_roles_enabled) values
  ('31190000-0000-0000-0000-00000000000a', 'EDT Org A', true),
  ('31190000-0000-0000-0000-00000000000b', 'EDT Org B', true);
insert into auth.users (id, email) values
  ('31190000-0000-0000-0000-0000000000a1', 'edt-officer@example.com'),
  ('31190000-0000-0000-0000-0000000000a2', 'edt-other@example.com'),
  ('31190000-0000-0000-0000-0000000000a3', 'edt-plain@example.com'),
  ('31190000-0000-0000-0000-0000000000a4', 'edt-admin@example.com'),
  ('31190000-0000-0000-0000-0000000000b1', 'edt-officer-b@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('31190000-0000-0000-0000-0000000000a1', '31190000-0000-0000-0000-00000000000a', 'Officer A', 'edt-officer@example.com', 'Engineer', 'active', 'equipment_officer'),
  ('31190000-0000-0000-0000-0000000000a2', '31190000-0000-0000-0000-00000000000a', 'Other A', 'edt-other@example.com', 'Engineer', 'active', null),
  ('31190000-0000-0000-0000-0000000000a3', '31190000-0000-0000-0000-00000000000a', 'Plain A', 'edt-plain@example.com', 'Engineer', 'active', null),
  ('31190000-0000-0000-0000-0000000000a4', '31190000-0000-0000-0000-00000000000a', 'Admin A', 'edt-admin@example.com', 'Admin', 'active', null),
  ('31190000-0000-0000-0000-0000000000b1', '31190000-0000-0000-0000-00000000000b', 'Officer B', 'edt-officer-b@example.com', 'Engineer', 'active', 'equipment_officer');
insert into equipment_assets (id, org_id, code, name) values
  ('31190000-0000-0000-0000-000000000021', '31190000-0000-0000-0000-00000000000a', 'EDT-1', 'Truck');
insert into people (id, org_id, kind, name) values
  ('31190000-0000-0000-0000-000000000031', '31190000-0000-0000-0000-00000000000a', 'own', 'Driver');
insert into document_types (id, org_id, name, applies_to, is_medical, notify_roles) values
  ('31190000-0000-0000-0000-000000000041', '31190000-0000-0000-0000-00000000000a', 'Road permit', 'equipment', false, '{Admin}'),
  ('31190000-0000-0000-0000-000000000042', '31190000-0000-0000-0000-00000000000a', 'Medical check', 'person', true, '{Admin}');
-- d1, d2, d3: equipment documents (expired / due). d4: a medical document (Admin only). dB: another organisation's.
insert into expiry_documents (id, org_id, subject_kind, asset_id, type_id, number, expires_on) values
  ('31190000-0000-0000-0000-000000000051', '31190000-0000-0000-0000-00000000000a', 'equipment', '31190000-0000-0000-0000-000000000021', '31190000-0000-0000-0000-000000000041', 'D-1', current_date - 3),
  ('31190000-0000-0000-0000-000000000052', '31190000-0000-0000-0000-00000000000a', 'equipment', '31190000-0000-0000-0000-000000000021', '31190000-0000-0000-0000-000000000041', 'D-2', current_date + 5),
  ('31190000-0000-0000-0000-000000000053', '31190000-0000-0000-0000-00000000000a', 'equipment', '31190000-0000-0000-0000-000000000021', '31190000-0000-0000-0000-000000000041', 'D-3', current_date + 6);
insert into expiry_documents (id, org_id, subject_kind, person_id, type_id, medical_status, expires_on) values
  ('31190000-0000-0000-0000-000000000054', '31190000-0000-0000-0000-00000000000a', 'person', '31190000-0000-0000-0000-000000000031', '31190000-0000-0000-0000-000000000042', 'fit', current_date - 1);

create or replace function pg_temp.act_as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;

-- ── the officer creates a task from an expired document and assigns another member ───────────────────────
set local role authenticated;
select pg_temp.act_as('31190000-0000-0000-0000-0000000000a1');
select lives_ok($$insert into tasks (id, org_id, project_id, name, status, assignee_id, end_date, created_by, expiry_document_id) values
  ('31190000-0000-0000-0000-000000000101', '31190000-0000-0000-0000-00000000000a', null, 'Renew Road permit', 'To Do',
   '31190000-0000-0000-0000-0000000000a1', current_date, '31190000-0000-0000-0000-0000000000a1', '31190000-0000-0000-0000-000000000051')$$,
  'AC-EDT-001 the equipment officer creates a project-less task that follows an expiry document');
select lives_ok($$insert into tasks (id, org_id, project_id, name, status, assignee_id, created_by, expiry_document_id) values
  ('31190000-0000-0000-0000-000000000102', '31190000-0000-0000-0000-00000000000a', null, 'Renew Road permit 2', 'To Do',
   '31190000-0000-0000-0000-0000000000a2', '31190000-0000-0000-0000-0000000000a1', '31190000-0000-0000-0000-000000000052')$$,
  'AC-EDT-002 the officer may assign the task to another active member on insert');

-- ── one open task per document ────────────────────────────────────────────────────────────────────────────
select throws_ok($$insert into tasks (org_id, project_id, name, status, created_by, expiry_document_id) values
  ('31190000-0000-0000-0000-00000000000a', null, 'Second', 'To Do', '31190000-0000-0000-0000-0000000000a1', '31190000-0000-0000-0000-000000000051')$$,
  '23505', 'an open task already exists for this record', 'AC-EDT-003 a second open task for the same document is refused');

-- ── the link guard ────────────────────────────────────────────────────────────────────────────────────────
select throws_ok($$insert into tasks (org_id, project_id, name, status, created_by, expiry_document_id) values
  ('31190000-0000-0000-0000-00000000000a', null, 'Medical', 'To Do', '31190000-0000-0000-0000-0000000000a1', '31190000-0000-0000-0000-000000000054')$$,
  '42501', 'choose a record you can open', 'AC-EDT-004 a medical document the officer cannot read is refused like a missing one');
select throws_ok($$insert into tasks (org_id, project_id, name, status, created_by, expiry_document_id) values
  ('31190000-0000-0000-0000-00000000000a', null, 'Missing', 'To Do', '31190000-0000-0000-0000-0000000000a1', '31190000-0000-0000-0000-0000000000ff')$$,
  '42501', 'choose a record you can open', 'AC-EDT-004 a missing document gives the same answer');
select ok((select pg_get_constraintdef(oid) from pg_constraint where conname = 'tasks_one_record_link') like '%expiry_document_id%', 'AC-EDT-005 the one-link check counts the document link');

-- ── the list: one read, with the task fields ──────────────────────────────────────────────────────────────
select is((select count(*)::int from list_expiring_documents(30) where task_id is not null), 2, 'AC-EDT-006 the list returns the open task of two rows');
select is((select task_assignee_name from list_expiring_documents(30) where id = '31190000-0000-0000-0000-000000000051'), 'Officer A', 'AC-EDT-006 the assignee name comes with the row');
select is((select task_status from list_expiring_documents(30) where id = '31190000-0000-0000-0000-000000000051'), 'To Do', 'AC-EDT-006 the task status comes with the row');
select is((select task_end_date from list_expiring_documents(30) where id = '31190000-0000-0000-0000-000000000051'), current_date, 'AC-EDT-006 the task end date comes with the row');
select is((select task_id from list_expiring_documents(30) where id = '31190000-0000-0000-0000-000000000053'), null, 'AC-EDT-006 a row without a task has no task fields');
select is((select count(*)::int from list_expiring_documents(30) where is_medical), 0, 'AC-EDT-007 the officer still sees no medical row');

-- ── another person reads the task fields only if they could read the task ────────────────────────────────
select pg_temp.act_as('31190000-0000-0000-0000-0000000000b1');
select is((select count(*)::int from list_expiring_documents(30)), 0, 'AC-EDT-008 another organisation sees no row and no task');

-- ── close on renewal and on archive ───────────────────────────────────────────────────────────────────────
select pg_temp.act_as('31190000-0000-0000-0000-0000000000a1');
update expiry_documents set expires_on = current_date + 400 where id = '31190000-0000-0000-0000-000000000051';
reset role;
select is((select status::text from tasks where id = '31190000-0000-0000-0000-000000000101'), 'Done', 'AC-EDT-009 renewing the document closes its open task');
select is((select closed_by_record_type || '/' || closed_by_record_status from tasks where id = '31190000-0000-0000-0000-000000000101'), 'expiry_document/renewed', 'AC-EDT-009 the close reason says renewed');
select is((select status::text from tasks where id = '31190000-0000-0000-0000-000000000102'), 'To Do', 'AC-EDT-009 a task of another document stays open');

-- a document with no open task again: a new task is allowed (one OPEN task, not one task)
set local role authenticated;
select pg_temp.act_as('31190000-0000-0000-0000-0000000000a4');
update expiry_documents set archived_at = now() where id = '31190000-0000-0000-0000-000000000052';
reset role;
select is((select closed_by_record_status from tasks where id = '31190000-0000-0000-0000-000000000102'), 'archived', 'AC-EDT-010 archiving the document closes its open task');
set local role authenticated;
select pg_temp.act_as('31190000-0000-0000-0000-0000000000a1');
select throws_ok($$insert into tasks (org_id, project_id, name, status, created_by, expiry_document_id) values
  ('31190000-0000-0000-0000-00000000000a', null, 'Late', 'To Do', '31190000-0000-0000-0000-0000000000a1', '31190000-0000-0000-0000-000000000052')$$,
  '23514', 'this record is already finished', 'AC-EDT-011 an archived document takes no new task (the officer can still read it, and it is finished)');
select lives_ok($$insert into tasks (id, org_id, project_id, name, status, created_by, expiry_document_id) values
  ('31190000-0000-0000-0000-000000000103', '31190000-0000-0000-0000-00000000000a', null, 'After done', 'To Do', '31190000-0000-0000-0000-0000000000a1', '31190000-0000-0000-0000-000000000051')$$,
  'AC-EDT-012 a document whose last task is Done takes a new task');

-- ── an expiry date moved EARLIER is not a renewal ─────────────────────────────────────────────────────────
select lives_ok($$insert into tasks (id, org_id, project_id, name, status, assignee_id, created_by, expiry_document_id) values
  ('31190000-0000-0000-0000-000000000104', '31190000-0000-0000-0000-00000000000a', null, 'Renew Road permit 3', 'To Do',
   '31190000-0000-0000-0000-0000000000a2', '31190000-0000-0000-0000-0000000000a1', '31190000-0000-0000-0000-000000000053')$$,
  'AC-EDT-015 the officer starts a task on the third document');
update expiry_documents set expires_on = current_date + 2 where id = '31190000-0000-0000-0000-000000000053';
reset role;
select is((select status::text from tasks where id = '31190000-0000-0000-0000-000000000104'), 'To Do', 'AC-EDT-015 moving the expiry date earlier leaves the task open');

-- ── a Done task followed by a new task on the same document: one open task, two tasks ─────────────────────
select is((select count(*)::int from tasks where expiry_document_id = '31190000-0000-0000-0000-000000000051'), 2, 'AC-EDT-016 the first document now has its closed task and a new one');
select is((select count(*)::int from tasks where expiry_document_id = '31190000-0000-0000-0000-000000000051' and status <> 'Done'), 1, 'AC-EDT-016 and only one of them is open');

-- ── the assignee keeps the status right they have on every task, and cannot forge the system close ───────
set local role authenticated;
select pg_temp.act_as('31190000-0000-0000-0000-0000000000a2');
select throws_ok($$update tasks set status = 'Done', closed_by_record_type = 'expiry_document', closed_by_record_status = 'renewed', closed_by_record_at = now()
  where id = '31190000-0000-0000-0000-000000000104'$$, '42501', null, 'AC-EDT-017 an assignee cannot mark the task Done with the system close reason, without a renewal');
select is((select status::text from tasks where id = '31190000-0000-0000-0000-000000000104'), 'To Do', 'AC-EDT-017 and the task stays open');
select pg_temp.act_as('31190000-0000-0000-0000-0000000000a1');

-- ── no new rights: the close reason is the system's; a member without the officer job role cannot link the document ─────
select throws_ok($$update tasks set closed_by_record_type = 'expiry_document', closed_by_record_status = 'renewed', closed_by_record_at = now() where id = '31190000-0000-0000-0000-000000000103'$$,
  '42501', null, 'AC-EDT-014 a client cannot write the close reason, not even the task creator');
select pg_temp.act_as('31190000-0000-0000-0000-0000000000a3');
select throws_ok($$insert into tasks (org_id, project_id, name, status, created_by, expiry_document_id) values
  ('31190000-0000-0000-0000-00000000000a', null, 'Plain', 'To Do', '31190000-0000-0000-0000-0000000000a3', '31190000-0000-0000-0000-000000000053')$$,
  '42501', 'choose a record you can open', 'AC-EDT-013 an Engineer without the officer job role cannot read the document, so cannot link it');

select * from finish();
rollback;
