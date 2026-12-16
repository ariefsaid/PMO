-- 3515_discard_own_empty_draft_document.test.sql — migration 3010 (#3515).
-- The author discards their OWN Draft document that holds no file, no Microsoft link and no revision lineage, and nobody else
-- gains delete rights. Admin hard-delete through the table policy (0017) is unchanged.
-- MUTATION NOTES (remove the guard in 3010; the named assertion goes red; restore):
--   author check ......... '3515 refuses another user''s Draft'
--   status check ......... '3515 refuses an issued document'
--   file check ........... '3515 refuses a Draft with a file'
--   Microsoft check ...... '3515 refuses a Draft with a Microsoft link'
--   lineage check ........ '3515 refuses a Draft that has a revision' and '3515 refuses a Draft that is a revision'
--   category check ....... '3515 refuses a Draft in a category the caller cannot see'
--   writer-role check .... '3515 an Engineer cannot discard'
--   org check ............ '3515 refuses another organisation'
begin;
create extension if not exists pgtap;
select plan(22);

-- Org A is the default org (a writer need not send org_id). Org B is the cross-org caller.
insert into organizations (id, name) values ('35150000-0000-0000-0000-00000000000b', 'Discard Org B');
insert into auth.users (id, email) values
  ('35150000-0000-0000-0000-0000000000a1', 'dd-pm@example.com'),
  ('35150000-0000-0000-0000-0000000000a2', 'dd-fin@example.com'),
  ('35150000-0000-0000-0000-0000000000a3', 'dd-exec@example.com'),
  ('35150000-0000-0000-0000-0000000000a4', 'dd-eng@example.com'),
  ('35150000-0000-0000-0000-0000000000a5', 'dd-admin@example.com'),
  ('35150000-0000-0000-0000-0000000000a6', 'dd-other-pm@example.com'),
  ('35150000-0000-0000-0000-0000000000b1', 'dd-pm-b@example.com');
insert into profiles (id, org_id, full_name, email, role) values
  ('35150000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000001', 'DD PM', 'dd-pm@example.com', 'Project Manager'),
  ('35150000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-000000000001', 'DD Finance', 'dd-fin@example.com', 'Finance'),
  ('35150000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-000000000001', 'DD Executive', 'dd-exec@example.com', 'Executive'),
  ('35150000-0000-0000-0000-0000000000a4', '00000000-0000-0000-0000-000000000001', 'DD Engineer', 'dd-eng@example.com', 'Engineer'),
  ('35150000-0000-0000-0000-0000000000a5', '00000000-0000-0000-0000-000000000001', 'DD Admin', 'dd-admin@example.com', 'Admin'),
  ('35150000-0000-0000-0000-0000000000a6', '00000000-0000-0000-0000-000000000001', 'DD Other PM', 'dd-other-pm@example.com', 'Project Manager'),
  ('35150000-0000-0000-0000-0000000000b1', '35150000-0000-0000-0000-00000000000b', 'DD PM B', 'dd-pm-b@example.com', 'Project Manager');
insert into projects (id, org_id, code, name, status, project_manager_id) values
  ('35150000-0000-0000-0000-000000000020', '00000000-0000-0000-0000-000000000001', 'DD-PRJ', 'Discard Project', 'Ongoing Project', '35150000-0000-0000-0000-0000000000a1');

-- A category only Finance and Admin may see (the register's own rule: OD-DCV-3).
insert into document_categories (id, org_id, name, sort_order) values
  ('35150000-0000-0000-0000-000000000060', '00000000-0000-0000-0000-000000000001', 'Finance only', 990);
insert into document_category_roles (category_id, org_id, role) values
  ('35150000-0000-0000-0000-000000000060', '00000000-0000-0000-0000-000000000001', 'Finance');

-- Documents (inserted as the table owner). d1x are Drafts the PM authored.
insert into project_documents (id, project_id, category, title, status, author_id) values
  ('35150000-0000-0000-0000-000000000101', '35150000-0000-0000-0000-000000000020', 'Drawing', 'PM empty draft', 'Draft', '35150000-0000-0000-0000-0000000000a1'),
  ('35150000-0000-0000-0000-000000000102', '35150000-0000-0000-0000-000000000020', 'Drawing', 'Finance empty draft', 'Draft', '35150000-0000-0000-0000-0000000000a2'),
  ('35150000-0000-0000-0000-000000000103', '35150000-0000-0000-0000-000000000020', 'Drawing', 'Executive empty draft', 'Draft', '35150000-0000-0000-0000-0000000000a3'),
  ('35150000-0000-0000-0000-000000000104', '35150000-0000-0000-0000-000000000020', 'Drawing', 'PM draft with a label', 'Draft', '35150000-0000-0000-0000-0000000000a1'),
  ('35150000-0000-0000-0000-000000000105', '35150000-0000-0000-0000-000000000020', 'Drawing', 'Other PM draft', 'Draft', '35150000-0000-0000-0000-0000000000a6'),
  ('35150000-0000-0000-0000-000000000106', '35150000-0000-0000-0000-000000000020', 'Drawing', 'PM issued', 'Draft', '35150000-0000-0000-0000-0000000000a1'),
  ('35150000-0000-0000-0000-000000000107', '35150000-0000-0000-0000-000000000020', 'Drawing', 'PM draft with a file', 'Draft', '35150000-0000-0000-0000-0000000000a1'),
  ('35150000-0000-0000-0000-000000000108', '35150000-0000-0000-0000-000000000020', 'Drawing', 'PM draft with a link', 'Draft', '35150000-0000-0000-0000-0000000000a1'),
  ('35150000-0000-0000-0000-000000000109', '35150000-0000-0000-0000-000000000020', 'Drawing', 'PM draft with a revision', 'Draft', '35150000-0000-0000-0000-0000000000a1'),
  ('35150000-0000-0000-0000-00000000010b', '35150000-0000-0000-0000-000000000020', 'Drawing', 'Engineer draft', 'Draft', '35150000-0000-0000-0000-0000000000a4'),
  ('35150000-0000-0000-0000-00000000010c', '35150000-0000-0000-0000-000000000020', 'Drawing', 'Admin empty draft', 'Draft', '35150000-0000-0000-0000-0000000000a5');
update project_documents set revision = 'A' where id = '35150000-0000-0000-0000-000000000104';
update project_documents set file_path = '00000000-0000-0000-0000-000000000001/35150000-0000-0000-0000-000000000020/35150000-0000-0000-0000-000000000107/a.pdf'
 where id = '35150000-0000-0000-0000-000000000107';
update project_documents set source = 'onedrive', ms_drive_id = 'drv', ms_item_id = 'itm', ms_web_url = 'https://example.invalid/x', ms_item_name = 'x.pdf',
       ms_item_kind = 'file', ms_linked_by = '35150000-0000-0000-0000-0000000000a1', ms_linked_at = now()
 where id = '35150000-0000-0000-0000-000000000108';
-- 109 has a child revision; 10a is that revision, authored by the PM and itself a Draft revision with no file.
insert into project_documents (id, project_id, category, title, status, author_id, parent_document_id) values
  ('35150000-0000-0000-0000-00000000010a', '35150000-0000-0000-0000-000000000020', 'Drawing', 'PM draft that is a revision', 'Draft', '35150000-0000-0000-0000-0000000000a1', '35150000-0000-0000-0000-000000000109');
-- An issued document: move the status as the owner (the status column is not writable by clients).
update project_documents set status = 'Issued' where id = '35150000-0000-0000-0000-000000000106';
-- A Draft in the Finance-only category, authored by the PM (who cannot see it).
insert into project_documents (id, project_id, category, category_id, title, status, author_id) values
  ('35150000-0000-0000-0000-00000000010d', '35150000-0000-0000-0000-000000000020', 'Finance only', '35150000-0000-0000-0000-000000000060', 'PM draft in a hidden category', 'Draft', '35150000-0000-0000-0000-0000000000a1');

-- ── the author, for each role that may add documents ───────────────────────────────────────────────────────────────
set local role authenticated;
set local request.jwt.claims = '{"sub":"35150000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select lives_ok($$select discard_own_empty_draft_document('35150000-0000-0000-0000-000000000101')$$, '3515 a Project Manager discards their own empty Draft');
select lives_ok($$select discard_own_empty_draft_document('35150000-0000-0000-0000-000000000104')$$, '3515 a typed Revision label alone does not block the discard (it is not lineage)');
set local request.jwt.claims = '{"sub":"35150000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select lives_ok($$select discard_own_empty_draft_document('35150000-0000-0000-0000-000000000102')$$, '3515 Finance discards their own empty Draft');
set local request.jwt.claims = '{"sub":"35150000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select lives_ok($$select discard_own_empty_draft_document('35150000-0000-0000-0000-000000000103')$$, '3515 an Executive discards their own empty Draft');
set local request.jwt.claims = '{"sub":"35150000-0000-0000-0000-0000000000a5","role":"authenticated"}';
select lives_ok($$select discard_own_empty_draft_document('35150000-0000-0000-0000-00000000010c')$$, '3515 an Admin discards their own empty Draft through the same action');

-- ── refusals: the PM caller ────────────────────────────────────────────────────────────────────────────────────────
set local request.jwt.claims = '{"sub":"35150000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select throws_ok($$select discard_own_empty_draft_document('35150000-0000-0000-0000-000000000105')$$, '42501', 'This document cannot be discarded.', '3515 refuses another user''s Draft');
select throws_ok($$select discard_own_empty_draft_document('35150000-0000-0000-0000-000000000106')$$, '42501', 'This document cannot be discarded.', '3515 refuses an issued document');
select throws_ok($$select discard_own_empty_draft_document('35150000-0000-0000-0000-000000000107')$$, '42501', 'This document cannot be discarded.', '3515 refuses a Draft with a file');
select throws_ok($$select discard_own_empty_draft_document('35150000-0000-0000-0000-000000000108')$$, '42501', 'This document cannot be discarded.', '3515 refuses a Draft with a Microsoft link');
select throws_ok($$select discard_own_empty_draft_document('35150000-0000-0000-0000-000000000109')$$, '42501', 'This document cannot be discarded.', '3515 refuses a Draft that has a revision');
select throws_ok($$select discard_own_empty_draft_document('35150000-0000-0000-0000-00000000010a')$$, '42501', 'This document cannot be discarded.', '3515 refuses a Draft that is a revision');
select throws_ok($$select discard_own_empty_draft_document('35150000-0000-0000-0000-00000000010d')$$, '42501', 'This document cannot be discarded.', '3515 refuses a Draft in a category the caller cannot see');
select throws_ok($$select discard_own_empty_draft_document('35150000-0000-0000-0000-0000000000ff')$$, '42501', 'This document cannot be discarded.', '3515 an unknown id gets the same refusal as a hidden one');
select throws_ok($$select discard_own_empty_draft_document(null)$$, '42501', 'This document cannot be discarded.', '3515 a null id is refused');

-- ── refusals: other callers ────────────────────────────────────────────────────────────────────────────────────────
set local request.jwt.claims = '{"sub":"35150000-0000-0000-0000-0000000000a4","role":"authenticated"}';
select throws_ok($$select discard_own_empty_draft_document('35150000-0000-0000-0000-00000000010b')$$, '42501', 'This document cannot be discarded.', '3515 an Engineer cannot discard, even a Draft they authored');
set local request.jwt.claims = '{"sub":"35150000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select throws_ok($$select discard_own_empty_draft_document('35150000-0000-0000-0000-000000000105')$$, '42501', 'This document cannot be discarded.', '3515 refuses another organisation');
set local role anon;
select throws_ok($$select discard_own_empty_draft_document('35150000-0000-0000-0000-000000000105')$$, '42501', null, '3515 a call with no signed-in user is refused');
reset role;

-- ── the table policy is unchanged: no other path deletes ───────────────────────────────────────────────────────────
set local role authenticated;
set local request.jwt.claims = '{"sub":"35150000-0000-0000-0000-0000000000a6","role":"authenticated"}';
select lives_ok($$delete from project_documents where id = '35150000-0000-0000-0000-000000000105'$$, '3515 a plain DELETE by the author is a silent no-op under the restrictive policy');
reset role;
select is((select count(*)::int from project_documents where id = '35150000-0000-0000-0000-000000000105'), 1, '3515 the author''s plain DELETE removed nothing (Admin only)');
set local role authenticated;
set local request.jwt.claims = '{"sub":"35150000-0000-0000-0000-0000000000a5","role":"authenticated"}';
delete from project_documents where id = '35150000-0000-0000-0000-000000000105';
reset role;
select is((select count(*)::int from project_documents where id = '35150000-0000-0000-0000-000000000105'), 0, '3515 an Admin still deletes through the table policy');

-- ── what is left ───────────────────────────────────────────────────────────────────────────────────────────────────
select is((select count(*)::int from project_documents where id in (
    '35150000-0000-0000-0000-000000000101','35150000-0000-0000-0000-000000000102','35150000-0000-0000-0000-000000000103',
    '35150000-0000-0000-0000-000000000104','35150000-0000-0000-0000-00000000010c')), 0, '3515 the five discarded Drafts are gone');
select is((select count(*)::int from project_documents where id in (
    '35150000-0000-0000-0000-000000000106','35150000-0000-0000-0000-000000000107','35150000-0000-0000-0000-000000000108',
    '35150000-0000-0000-0000-000000000109','35150000-0000-0000-0000-00000000010a','35150000-0000-0000-0000-00000000010b',
    '35150000-0000-0000-0000-00000000010d')), 7, '3515 every refused document is still there');
select * from finish();
rollback;
