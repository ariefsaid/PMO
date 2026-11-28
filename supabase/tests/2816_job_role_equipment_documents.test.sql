begin;
create extension if not exists pgtap;
select plan(14);
insert into organizations (id, name, default_currency, built_in_roles_enabled) values ('28160000-0000-0000-0000-000000000001', 'Equipment documents', 'IDR', true);
insert into auth.users (id, email) values ('28160000-0000-0000-0000-000000000011', 'doc-officer@example.com'), ('28160000-0000-0000-0000-000000000012', 'doc-store@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
 ('28160000-0000-0000-0000-000000000011', '28160000-0000-0000-0000-000000000001', 'Officer', 'doc-officer@example.com', 'Engineer', 'active', 'equipment_officer'),
 ('28160000-0000-0000-0000-000000000012', '28160000-0000-0000-0000-000000000001', 'Store', 'doc-store@example.com', 'Engineer', 'active', 'storekeeper');
insert into equipment_assets (id, org_id, code, name) values ('28160000-0000-0000-0000-000000000021', '28160000-0000-0000-0000-000000000001', 'E1', 'Crane');
insert into people (id, org_id, kind, name) values ('28160000-0000-0000-0000-000000000031', '28160000-0000-0000-0000-000000000001', 'own', 'Worker');
insert into document_types (id, org_id, name, applies_to) values
 ('28160000-0000-0000-0000-000000000041', '28160000-0000-0000-0000-000000000001', 'Permit', 'equipment'),
 ('28160000-0000-0000-0000-000000000042', '28160000-0000-0000-0000-000000000001', 'Licence', 'person');
insert into expiry_documents (id, org_id, subject_kind, asset_id, type_id, number, expires_on) values
 ('28160000-0000-0000-0000-000000000051', '28160000-0000-0000-0000-000000000001', 'equipment', '28160000-0000-0000-0000-000000000021', '28160000-0000-0000-0000-000000000041', 'P-1', current_date - 3);
insert into expiry_documents (id, org_id, subject_kind, person_id, type_id, number, expires_on) values
 ('28160000-0000-0000-0000-000000000052', '28160000-0000-0000-0000-000000000001', 'person', '28160000-0000-0000-0000-000000000031', '28160000-0000-0000-0000-000000000042', 'L-1', current_date - 3);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"28160000-0000-0000-0000-000000000011","role":"authenticated"}', true);
select is((select count(*)::int from expiry_documents), 1, 'AC-RR-010 officer reads the equipment document and not the person document');
select is((select count(*)::int from list_expiring_documents(30) where subject_kind = 'equipment'), 1, 'AC-RR-010 the expiring list shows the officer the expired equipment document');
update expiry_documents set expires_on = current_date + 400, number = 'P-2' where id = '28160000-0000-0000-0000-000000000051';
select is((select expires_on from expiry_documents where id = '28160000-0000-0000-0000-000000000051'), current_date + 400, 'AC-RR-010 officer renews the expiry date');
select is((select number from expiry_documents where id = '28160000-0000-0000-0000-000000000051'), 'P-2', 'AC-RR-010 officer renews the number');
select throws_ok($$update expiry_documents set archived_at = now() where id = '28160000-0000-0000-0000-000000000051'$$, '42501', 'EXPD_RENEW_ONLY: the equipment officer renews a document; an Admin or Project Manager archives it', 'officer does not archive');
select throws_ok($$insert into expiry_documents (subject_kind, asset_id, type_id, number, expires_on) values ('equipment', '28160000-0000-0000-0000-000000000021', '28160000-0000-0000-0000-000000000041', 'P-9', current_date + 5)$$, '42501', null, 'officer does not add a document');
select ok(expiry_document_object_renewable('28160000-0000-0000-0000-000000000001/equipment/28160000-0000-0000-0000-000000000021/28160000-0000-0000-0000-0000000000a1/new.pdf'), 'AC-RR-010 officer stores the new version of an equipment file');
select ok(not expiry_document_object_writable('28160000-0000-0000-0000-000000000001/equipment/28160000-0000-0000-0000-000000000021/28160000-0000-0000-0000-0000000000a1/new.pdf'), 'AC-RR-010 officer does not overwrite or delete an equipment file (Admin and Project Manager do)');
select ok(not expiry_document_object_renewable('28160000-0000-0000-0000-000000000001/person/28160000-0000-0000-0000-000000000031/28160000-0000-0000-0000-0000000000a2/new.pdf'), 'officer stores no person file');
select set_config('request.jwt.claims', '{"sub":"28160000-0000-0000-0000-000000000012","role":"authenticated"}', true);
select is((select count(*)::int from expiry_documents), 0, 'AC-RR-010 unrelated role reads no document');
update expiry_documents set number = 'X' where id = '28160000-0000-0000-0000-000000000051';
reset role;
select is((select number from expiry_documents where id = '28160000-0000-0000-0000-000000000051'), 'P-2', 'unrelated role renews nothing');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"28160000-0000-0000-0000-000000000012","role":"authenticated"}', true);
select ok(not expiry_document_object_renewable('28160000-0000-0000-0000-000000000001/equipment/28160000-0000-0000-0000-000000000021/28160000-0000-0000-0000-0000000000a1/new.pdf'), 'unrelated role stores no equipment file');
select set_config('request.jwt.claims', '{"sub":"28160000-0000-0000-0000-000000000011","role":"authenticated"}', true);
update expiry_documents set number = 'Y' where id = '28160000-0000-0000-0000-000000000052';
reset role;
select is((select number from expiry_documents where id = '28160000-0000-0000-0000-000000000052'), 'L-1', 'officer changes no person document');
select is((select archived_at is null from expiry_documents where id = '28160000-0000-0000-0000-000000000051'), true, 'the renewed document stays listed');
select * from finish();
rollback;
