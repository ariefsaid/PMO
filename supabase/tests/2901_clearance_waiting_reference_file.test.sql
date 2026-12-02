-- 2901_clearance_waiting_reference_file.test.sql — a checklist item can wait, carry the client's reference and hold its proof file (#3120, #3119),
-- and the clearance due list reads the people's documents in one read (2900, #3121). Migrations under test: 2900, 2901.
-- Role contract: the HR Officer JOB ROLE (access level Engineer + built_in_role 'hr_officer') does every step; a Storekeeper, a field account,
-- a Finance reader and another organisation's HR Officer are the refused sides.
-- MUTATION NOTES (remove the tagged condition in the migration; the named assertion must go red; restore):
--   mut:waiting_shape ... 2901 constraint person_clearances_waiting ......... 'AC-CLR-021 WAIT-02' and 'AC-CLR-021 WAIT-03'
--   mut:waiting_open .... 2901 summary, drop "c.done_on is not null" ......... 'AC-CLR-021 WAIT-05 a waiting required item does not clear the person'
--   mut:file_scope ...... 2901 guard, drop the org/person/shape test ......... 'FILE-02', 'FILE-03', 'FILE-04'
--   mut:file_write ...... 2901 clearance_file_object_writable, drop the tick right ... 'AC-CLR-022 FILE-06' and 'FILE-12'
--   mut:file_read ....... 2901 clearance_file_object_readable, drop the role test ..... 'AC-CLR-022 FILE-13'
--   mut:reader .......... 2900 clearance_documents_done, drop the reader test ......... 'AC-CLR-023 DUE-03 a Project Manager is answered the same'
begin;
create extension if not exists pgtap;
select plan(34);

insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled, clearance_checklist_enabled) values
  ('29010000-0000-0000-0000-00000000000a', 'WAIT Org A', 'IDR', 'UTC', true, true),
  ('29010000-0000-0000-0000-00000000000b', 'WAIT Org B', 'IDR', 'UTC', true, true);
insert into auth.users (id, email)
select ('29010000-0000-0000-0000-0000000000' || k)::uuid, 'wait-' || k || '@example.com' from unnest(array['a1','a2','a3','a4','a5','a6','a7','b1']) k;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('29010000-0000-0000-0000-0000000000a1', '29010000-0000-0000-0000-00000000000a', 'Admin',      'wait-a1@example.com', 'Admin', 'active', null),
  ('29010000-0000-0000-0000-0000000000a2', '29010000-0000-0000-0000-00000000000a', 'HR officer', 'wait-a2@example.com', 'Engineer', 'active', 'hr_officer'),
  ('29010000-0000-0000-0000-0000000000a3', '29010000-0000-0000-0000-00000000000a', 'PM',         'wait-a3@example.com', 'Project Manager', 'active', null),
  ('29010000-0000-0000-0000-0000000000a4', '29010000-0000-0000-0000-00000000000a', 'Store',      'wait-a4@example.com', 'Engineer', 'active', 'storekeeper'),
  ('29010000-0000-0000-0000-0000000000a5', '29010000-0000-0000-0000-00000000000a', 'Field',      'wait-a5@example.com', 'Engineer', 'active', 'field_user'),
  ('29010000-0000-0000-0000-0000000000a6', '29010000-0000-0000-0000-00000000000a', 'Finance',    'wait-a6@example.com', 'Finance', 'active', null),
  ('29010000-0000-0000-0000-0000000000a7', '29010000-0000-0000-0000-00000000000a', 'HR other',   'wait-a7@example.com', 'Engineer', 'active', 'hr_officer'),
  ('29010000-0000-0000-0000-0000000000b1', '29010000-0000-0000-0000-00000000000b', 'HR org B',   'wait-b1@example.com', 'Engineer', 'active', 'hr_officer');
insert into people (id, org_id, code, name, profile_id, manager_id) values
  ('29010000-0000-0000-0000-000000000051', '29010000-0000-0000-0000-00000000000a', 'W1', 'Worker one', null, null),
  ('29010000-0000-0000-0000-000000000052', '29010000-0000-0000-0000-00000000000a', 'W2', 'HR officer self', '29010000-0000-0000-0000-0000000000a2', null),
  ('29010000-0000-0000-0000-000000000053', '29010000-0000-0000-0000-00000000000a', 'W3', 'Worker three', null, null),
  ('29010000-0000-0000-0000-000000000054', '29010000-0000-0000-0000-00000000000b', 'XB', 'Other org worker', null, null);
insert into people (id, org_id, code, name, manager_id) values
  ('29010000-0000-0000-0000-000000000055', '29010000-0000-0000-0000-00000000000a', 'W5', 'Managed by the storekeeper', '29010000-0000-0000-0000-0000000000a4');
insert into document_types (id, org_id, name, applies_to, is_medical) values
  ('29010000-0000-0000-0000-000000000091', '29010000-0000-0000-0000-00000000000a', 'Site pass', 'person', false);
insert into clearance_items (id, org_id, name, is_required, sort_order, target_days) values
  ('29010000-0000-0000-0000-000000000061', '29010000-0000-0000-0000-00000000000a', 'Induction', true, 1, 1),
  ('29010000-0000-0000-0000-000000000062', '29010000-0000-0000-0000-00000000000a', 'Optional item', false, 2, null);
insert into clearance_items (id, org_id, name, is_required, sort_order, document_type_id) values
  ('29010000-0000-0000-0000-000000000063', '29010000-0000-0000-0000-00000000000a', 'Pass on file', true, 3, '29010000-0000-0000-0000-000000000091');
insert into clearance_items (id, org_id, name, is_required, sort_order) values
  ('29010000-0000-0000-0000-000000000064', '29010000-0000-0000-0000-00000000000b', 'Org B item', true, 1);
-- W1 holds a live pass; W3 does not.
insert into expiry_documents (org_id, subject_kind, person_id, type_id, expires_on) values
  ('29010000-0000-0000-0000-00000000000a', 'person', '29010000-0000-0000-0000-000000000051', '29010000-0000-0000-0000-000000000091', current_date + 90);

create function pg_temp.err(p_user text, p_sql text) returns text language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"sub":"29010000-0000-0000-0000-0000000000' || p_user || '","role":"authenticated"}', true);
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
  perform set_config('request.jwt.claims', '{"sub":"29010000-0000-0000-0000-0000000000' || p_user || '","role":"authenticated"}', true);
  execute 'set local role authenticated';
  execute p_sql into v;
  execute 'reset role';
  return v;
end $$;
create function pg_temp.pc(p_person text, p_item text, p_cols text, p_vals text) returns text language sql as $$
  select format('insert into person_clearances (person_id, item_id, %s) values (%L, %L, %s)', p_cols,
                '29010000-0000-0000-0000-0000000000' || p_person, '29010000-0000-0000-0000-0000000000' || p_item, p_vals) $$;
create function pg_temp.up(p_user text, p_name text) returns text language sql as $$
  select pg_temp.err(p_user, format('insert into storage.objects (bucket_id, name) values (%L, %L)', 'expiry-documents', p_name)) $$;

-- ── 2900: the due list in one read, per job role ─────────────────────────────────────────────────────────────────────────────────
-- the due day only exists for an item with a target; the document-tied item gets one so the list has something to say.
update clearance_items set target_days = 1 where id = '29010000-0000-0000-0000-000000000063';
select is(pg_temp.val('a2', $$select count(*)::text from person_clearance_due() where item_id = '29010000-0000-0000-0000-000000000063' and person_id = '29010000-0000-0000-0000-000000000051'$$), '0',
  'AC-CLR-023 DUE-01 the HR Officer''s due list leaves out the item a person holds a live document for');
select is(pg_temp.val('a2', $$select count(*)::text from person_clearance_due() where item_id = '29010000-0000-0000-0000-000000000063' and person_id = '29010000-0000-0000-0000-000000000053'$$), '1',
  'AC-CLR-023 DUE-02 and lists it for the person with no document');
select is(pg_temp.val('a4', $$select count(*)::text from public.clearance_documents_done()$$), '0',
  'AC-CLR-023 DUE-02 a Storekeeper is answered about nobody');
select is(pg_temp.val('a2', $$select count(*)::text from public.clearance_documents_done()$$), '1',
  'AC-CLR-023 DUE-04 the HR Officer is answered about the live pass of their own organisation only');
select is(pg_temp.val('a3', $$select count(*)::text from public.clearance_documents_done()$$), '1',
  'AC-CLR-023 DUE-03 a Project Manager is answered the same (the access levels that read the checklist)');
select is(pg_temp.val('b1', $$select count(*)::text from public.clearance_documents_done()$$), '0',
  'AC-CLR-023 DUE-05 another organisation''s HR Officer is answered about none of it');

-- ── #3120: waiting, reference ────────────────────────────────────────────────────────────────────────────────────────────────────
select is(pg_temp.err('a2', pg_temp.pc('51', '61', 'expected_on, reference', $$current_date + 10, 'CLIENT-REF-7'$$)), 'ok',
  'AC-CLR-021 WAIT-01 the HR Officer saves an item as waiting: an expected date and the client''s reference, no done date');
select is(pg_temp.err('a2', pg_temp.pc('53', '61', 'done_on', 'null')), '23514 new row for relation "person_clearances" violates check constraint "person_clearances_waiting"',
  'AC-CLR-021 WAIT-02 a waiting item names a reason or an expected date');
select is(pg_temp.err('a2', pg_temp.pc('53', '61', 'expected_on, expires_on', $$current_date + 3, current_date + 30$$)), '23514 new row for relation "person_clearances" violates check constraint "person_clearances_waiting"',
  'AC-CLR-021 WAIT-03 a waiting item carries no expiry');
select is(pg_temp.err('a2', pg_temp.pc('53', '61', 'note, reference', $$'Booked for the next intake', repeat('x', 101)$$)), '23514 new row for relation "person_clearances" violates check constraint "person_clearances_reference_check"',
  'AC-CLR-021 WAIT-04 the reference is 100 characters at most');
select is(pg_temp.val('a2', $$select state from person_clearance_items('29010000-0000-0000-0000-000000000051') where item_id = '29010000-0000-0000-0000-000000000061'$$), 'waiting',
  'AC-CLR-021 WAIT-06 the checklist reads the item as waiting, with its reference');
select is(pg_temp.val('a2', $$select reference from person_clearance_items('29010000-0000-0000-0000-000000000051') where item_id = '29010000-0000-0000-0000-000000000061'$$), 'CLIENT-REF-7',
  'AC-CLR-021 WAIT-06 the reference reads back');
select is(pg_temp.val('a2', $$select satisfied_count::text from person_clearance_summary() where person_id = '29010000-0000-0000-0000-000000000051'$$), '1',
  'AC-CLR-021 WAIT-05 a waiting required item does not count as done (only the pass does)');
select is(pg_temp.val('a2', $$select count(*)::text from person_clearance_due() where item_id = '29010000-0000-0000-0000-000000000061' and person_id = '29010000-0000-0000-0000-000000000051'$$), '1',
  'AC-CLR-021 WAIT-07 a waiting item stays on the due list');
select is(pg_temp.err('a2', $$update person_clearances set done_on = current_date, expected_on = null where item_id = '29010000-0000-0000-0000-000000000061'$$), 'ok',
  'AC-CLR-021 WAIT-08 the HR Officer then records it done');
select is(pg_temp.val('a2', $$select cleared::text from person_clearance_summary() where person_id = '29010000-0000-0000-0000-000000000051'$$), 'true',
  'AC-CLR-021 WAIT-09 with the required items done the person reads cleared');
select is(pg_temp.err('a4', pg_temp.pc('53', '61', 'expected_on', 'current_date + 5')), '42501 new row violates row-level security policy for table "person_clearances"',
  'AC-CLR-021 WAIT-10 a Storekeeper cannot save a waiting item');

-- the overdue runner still tells about a waiting item, never about a done one
set local session_replication_role = replica;
update clearance_items set target_set_at = now() - interval '40 days' where id = '29010000-0000-0000-0000-000000000061';
update people set created_at = now() - interval '20 days' where id in ('29010000-0000-0000-0000-000000000053', '29010000-0000-0000-0000-000000000051');
set local session_replication_role = origin;
delete from person_clearances where item_id = '29010000-0000-0000-0000-000000000061';
insert into person_clearances (org_id, person_id, item_id, expected_on) values
  ('29010000-0000-0000-0000-00000000000a', '29010000-0000-0000-0000-000000000053', '29010000-0000-0000-0000-000000000061', current_date + 5);
insert into person_clearances (org_id, person_id, item_id, done_on) values
  ('29010000-0000-0000-0000-00000000000a', '29010000-0000-0000-0000-000000000051', '29010000-0000-0000-0000-000000000061', current_date);
select is((select count(*)::int from person_clearance_overdue_notices where item_id = '29010000-0000-0000-0000-000000000061'), 0, 'AC-CLR-021 WAIT-11 before the run, no notice');
do $$ begin perform public.notify_overdue_clearance_items(); end $$;
select is((select string_agg(person_id::text, ',') from person_clearance_overdue_notices where item_id = '29010000-0000-0000-0000-000000000061'),
  '29010000-0000-0000-0000-000000000053', 'AC-CLR-021 WAIT-12 the runner tells about the waiting item and not about the done one');

-- ── #3119: a file on the item ────────────────────────────────────────────────────────────────────────────────────────────────────
select is(pg_temp.err('a2', pg_temp.pc('53', '62', 'done_on, file_path', $$current_date, '29010000-0000-0000-0000-00000000000a/clearance/29010000-0000-0000-0000-000000000053/f1/cert.pdf'$$)), 'ok',
  'AC-CLR-022 FILE-01 the HR Officer attaches a file under the person');
select is(pg_temp.err('a2', pg_temp.pc('51', '62', 'done_on, file_path', $$current_date, '29010000-0000-0000-0000-00000000000a/clearance/29010000-0000-0000-0000-000000000053/f2/cert.pdf'$$)), '23514 CLR_FILE',
  'AC-CLR-022 FILE-02 a file kept under another person is refused');
select is(pg_temp.err('a2', pg_temp.pc('51', '62', 'done_on, file_path', $$current_date, '29010000-0000-0000-0000-00000000000b/clearance/29010000-0000-0000-0000-000000000051/f2/cert.pdf'$$)), '23514 CLR_FILE',
  'AC-CLR-022 FILE-03 a file kept under another organisation is refused');
select is(pg_temp.err('a2', pg_temp.pc('51', '62', 'done_on, file_path', $$current_date, '29010000-0000-0000-0000-00000000000a/person/29010000-0000-0000-0000-000000000051/f2/cert.pdf'$$)), '23514 CLR_FILE',
  'AC-CLR-022 FILE-04 a path that is not a clearance file is refused');
select is(pg_temp.up('a2', '29010000-0000-0000-0000-00000000000a/clearance/29010000-0000-0000-0000-000000000053/f1/cert.pdf'), 'ok',
  'AC-CLR-022 FILE-05 the HR Officer uploads the file');
select is(pg_temp.up('a2', '29010000-0000-0000-0000-00000000000a/clearance/29010000-0000-0000-0000-000000000052/f1/own.pdf'), '42501 new row violates row-level security policy for table "objects"',
  'AC-CLR-022 FILE-06 not for their own record');
select is(pg_temp.up('a4', '29010000-0000-0000-0000-00000000000a/clearance/29010000-0000-0000-0000-000000000053/f3/x.pdf'), '42501 new row violates row-level security policy for table "objects"',
  'AC-CLR-022 FILE-07 a Storekeeper cannot upload');
select is(pg_temp.up('a5', '29010000-0000-0000-0000-00000000000a/clearance/29010000-0000-0000-0000-000000000053/f3/x.pdf'), '42501 new row violates row-level security policy for table "objects"',
  'AC-CLR-022 FILE-08 a field account cannot upload');
select is(pg_temp.up('b1', '29010000-0000-0000-0000-00000000000a/clearance/29010000-0000-0000-0000-000000000053/f3/x.pdf'), '42501 new row violates row-level security policy for table "objects"',
  'AC-CLR-022 FILE-09 another organisation''s HR Officer cannot upload into this one');
select is(pg_temp.val('a3', $$select count(*)::text from storage.objects where bucket_id = 'expiry-documents' and name like '%/clearance/%'$$), '1',
  'AC-CLR-022 FILE-10 a Project Manager reads the file');
select is(pg_temp.val('a2', $$select count(*)::text from storage.objects where bucket_id = 'expiry-documents' and name like '%/clearance/%'$$), '1',
  'AC-CLR-022 FILE-10 the HR Officer reads the file');
select is(pg_temp.val('a4', $$select count(*)::text from storage.objects where bucket_id = 'expiry-documents' and name like '%/clearance/%'$$), '0',
  'AC-CLR-022 FILE-11 a Storekeeper reads none');
select is(pg_temp.val('b1', $$select count(*)::text from storage.objects where bucket_id = 'expiry-documents' and name like '%/clearance/%'$$), '0',
  'AC-CLR-022 FILE-11 another organisation''s HR Officer reads none');

-- A person's line manager can read the person, so only the checklist's own rule keeps them out of the file.
select is(pg_temp.up('a4', '29010000-0000-0000-0000-00000000000a/clearance/29010000-0000-0000-0000-000000000055/f4/x.pdf'), '42501 new row violates row-level security policy for table "objects"',
  'AC-CLR-022 FILE-12 a line manager who is not on the checklist cannot upload for their worker');
insert into storage.objects (bucket_id, name) values ('expiry-documents', '29010000-0000-0000-0000-00000000000a/clearance/29010000-0000-0000-0000-000000000055/f5/y.pdf');
select is(pg_temp.val('a4', $$select count(*)::text from storage.objects where bucket_id = 'expiry-documents' and name like '%/clearance/%'$$), '0',
  'AC-CLR-022 FILE-13 and cannot read the worker''s file');

select * from finish();
rollback;
