begin;
create extension if not exists pgtap;
select plan(12);
insert into organizations (id, name, default_currency, built_in_roles_enabled) values
 ('28360000-0000-0000-0000-000000000001', 'Add documents', 'IDR', true),
 ('28360000-0000-0000-0000-000000000002', 'Other documents', 'IDR', true);
insert into auth.users (id, email) values ('28360000-0000-0000-0000-000000000011', 'add-officer@example.com'), ('28360000-0000-0000-0000-000000000012', 'add-store@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
 ('28360000-0000-0000-0000-000000000011', '28360000-0000-0000-0000-000000000001', 'Officer', 'add-officer@example.com', 'Engineer', 'active', 'equipment_officer'),
 ('28360000-0000-0000-0000-000000000012', '28360000-0000-0000-0000-000000000001', 'Store', 'add-store@example.com', 'Engineer', 'active', 'storekeeper');
insert into equipment_assets (id, org_id, code, name) values
 ('28360000-0000-0000-0000-000000000021', '28360000-0000-0000-0000-000000000001', 'E1', 'Crane'),
 ('28360000-0000-0000-0000-000000000022', '28360000-0000-0000-0000-000000000002', 'E2', 'Other crane');
insert into people (id, org_id, kind, name) values ('28360000-0000-0000-0000-000000000031', '28360000-0000-0000-0000-000000000001', 'own', 'Worker');
insert into document_types (id, org_id, name, applies_to) values
 ('28360000-0000-0000-0000-000000000041', '28360000-0000-0000-0000-000000000001', 'Permit', 'equipment'),
 ('28360000-0000-0000-0000-000000000042', '28360000-0000-0000-0000-000000000001', 'Licence', 'person'),
 ('28360000-0000-0000-0000-000000000043', '28360000-0000-0000-0000-000000000002', 'Permit', 'equipment');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"28360000-0000-0000-0000-000000000011","role":"authenticated"}', true);
-- mut:eo_doc_add (the insert policy term): removing it turns the next four checks red
select lives_ok($$insert into expiry_documents (id, subject_kind, asset_id, type_id, number, issued_on, expires_on, location_note) values ('28360000-0000-0000-0000-000000000051', 'equipment', '28360000-0000-0000-0000-000000000021', '28360000-0000-0000-0000-000000000041', 'P-1', current_date - 10, current_date + 300, 'Site office')$$, 'AC-EO-ADD-001 officer adds an equipment document');
select is((select number || '/' || expires_on::text from expiry_documents where id = '28360000-0000-0000-0000-000000000051'), 'P-1/' || (current_date + 300)::text, 'AC-EO-ADD-001 the added document is stored with its number and expiry date');
select is((select org_id from expiry_documents where id = '28360000-0000-0000-0000-000000000051'), '28360000-0000-0000-0000-000000000001'::uuid, 'AC-EO-ADD-001 the document belongs to the officer''s organisation');
select is((select count(*)::int from expiry_documents where subject_kind = 'equipment'), 1, 'AC-EO-ADD-001 the officer reads the document they added');
select ok(expiry_document_object_renewable('28360000-0000-0000-0000-000000000001/equipment/28360000-0000-0000-0000-000000000021/28360000-0000-0000-0000-0000000000a1/permit.pdf'), 'AC-EO-ADD-001 officer stores the file of the new document');
select throws_ok($$insert into expiry_documents (subject_kind, person_id, type_id, number, expires_on) values ('person', '28360000-0000-0000-0000-000000000031', '28360000-0000-0000-0000-000000000042', 'L-9', current_date + 5)$$, '42501', null, 'AC-EO-ADD-001 officer does not add a person document');
select throws_ok($$insert into expiry_documents (subject_kind, asset_id, type_id, number, expires_on) values ('equipment', '28360000-0000-0000-0000-000000000022', '28360000-0000-0000-0000-000000000043', 'X-1', current_date + 5)$$, '22023', null, 'AC-EO-ADD-001 officer adds nothing to another organisation''s unit (the unit is not found in their organisation)');
select throws_ok($$update expiry_documents set archived_at = now() where id = '28360000-0000-0000-0000-000000000051'$$, '42501', 'EXPD_RENEW_ONLY: the equipment officer renews a document; an Admin or Project Manager archives it', 'AC-EO-ADD-001 officer does not archive');
select ok(not expiry_document_object_writable('28360000-0000-0000-0000-000000000001/equipment/28360000-0000-0000-0000-000000000021/28360000-0000-0000-0000-0000000000a1/permit.pdf'), 'AC-EO-ADD-001 officer does not overwrite or delete a stored file');
select set_config('request.jwt.claims', '{"sub":"28360000-0000-0000-0000-000000000012","role":"authenticated"}', true);
select throws_ok($$insert into expiry_documents (subject_kind, asset_id, type_id, number, expires_on) values ('equipment', '28360000-0000-0000-0000-000000000021', '28360000-0000-0000-0000-000000000041', 'S-1', current_date + 5)$$, '42501', null, 'AC-EO-ADD-001 a member without the job role adds no document');
reset role;
select is((select count(*)::int from expiry_documents where org_id in ('28360000-0000-0000-0000-000000000001', '28360000-0000-0000-0000-000000000002')), 1, 'AC-EO-ADD-001 only the officer''s document exists');
select is((select archived_at is null from expiry_documents where id = '28360000-0000-0000-0000-000000000051'), true, 'AC-EO-ADD-001 the added document stays listed');
select * from finish();
rollback;
