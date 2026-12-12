begin;
select plan(13);
insert into organizations (id, name) values ('29950000-0000-0000-0000-000000000001', 'Paging test');
insert into auth.users (id, email) values
 ('29950000-0000-0000-0000-000000000002', 'paging-admin@example.com'),
 ('29950000-0000-0000-0000-000000000003', 'paging-engineer@example.com');
insert into profiles (id, org_id, full_name, email, role) values
 ('29950000-0000-0000-0000-000000000002', '29950000-0000-0000-0000-000000000001', 'Admin', 'paging-admin@example.com', 'Admin'),
 ('29950000-0000-0000-0000-000000000003', '29950000-0000-0000-0000-000000000001', 'Engineer', 'paging-engineer@example.com', 'Engineer');
insert into projects (id, org_id, code, name, status, project_manager_id) values
 ('29950000-0000-0000-0000-000000000004', '29950000-0000-0000-0000-000000000001', 'PAGE', 'Paging', 'Ongoing Project', '29950000-0000-0000-0000-000000000002');
set local role authenticated;
set local request.jwt.claims = '{"sub":"29950000-0000-0000-0000-000000000002","role":"authenticated"}';
select create_document_category('Restricted', array['Admin']::user_role[]);
reset role;
insert into project_documents (id, org_id, project_id, category, title, parent_document_id) values
 ('29950000-0000-0000-0000-000000000010', '29950000-0000-0000-0000-000000000001', '29950000-0000-0000-0000-000000000004', 'Drawing', 'Visible 2', null),
 ('29950000-0000-0000-0000-000000000011', '29950000-0000-0000-0000-000000000001', '29950000-0000-0000-0000-000000000004', 'Drawing', 'Visible 10', '29950000-0000-0000-0000-000000000010'),
 ('29950000-0000-0000-0000-000000000012', '29950000-0000-0000-0000-000000000001', '29950000-0000-0000-0000-000000000004', 'Restricted', 'Visible secret', null);
set local role authenticated;
set local request.jwt.claims = '{"sub":"29950000-0000-0000-0000-000000000003","role":"authenticated"}';
select is((select count(*)::int from project_documents where project_id = '29950000-0000-0000-0000-000000000004' and title ilike '%visible%'), 2, 'the role sees two matching documents');
select is((project_document_register_page('29950000-0000-0000-0000-000000000004', '{"page":1,"pageSize":1,"search":"visible"}') ->> 'total')::int,
 (select count(*)::int from project_documents where project_id = '29950000-0000-0000-0000-000000000004' and title ilike '%visible%'), 'first page total equals caller visible filtered set');
select is((project_document_register_page('29950000-0000-0000-0000-000000000004', '{"page":2,"pageSize":1,"search":"visible"}') ->> 'total')::int, 2, 'second page total excludes restricted document');
select is((project_document_register_page('29950000-0000-0000-0000-000000000004', '{"page":3,"pageSize":1,"search":"visible"}') ->> 'total')::int, 2, 'empty page retains full filtered total');
select is(jsonb_array_length(project_document_register_page('29950000-0000-0000-0000-000000000004', '{"page":1,"pageSize":1,"search":"visible"}') -> 'rows'), 1, 'the requested page is bounded');
select isnt(project_document_register_page('29950000-0000-0000-0000-000000000004', '{"page":1,"pageSize":1,"search":"visible"}') -> 'rows' -> 0 ->> 'id',
 project_document_register_page('29950000-0000-0000-0000-000000000004', '{"page":2,"pageSize":1,"search":"visible"}') -> 'rows' -> 0 ->> 'id', 'pages hold distinct rows');
select is((project_document_register_page('29950000-0000-0000-0000-000000000004', '{"page":1,"pageSize":1,"status":"Draft"}') ->> 'total')::int, 2, 'status filter retains uploaded documents');
select is((project_document_register_page('29950000-0000-0000-0000-000000000004', '{"page":1,"pageSize":1,"category":"Drawing","source":"upload"}') ->> 'total')::int, 2, 'category and source filters use the whole visible set');
select is((project_document_register_page('29950000-0000-0000-0000-000000000004', '{"search":"gambar","categoryLabels":{"Drawing":"Gambar"}}') ->> 'total')::int, 2, 'search matches a translated category');
select is((project_document_register_page('29950000-0000-0000-0000-000000000004', '{"search":"2 drawing"}') ->> 'total')::int, 0, 'search does not match across two fields');
select is(project_document_register_page('29950000-0000-0000-0000-000000000004', '{"page":1,"pageSize":1,"sortKey":"title","sortDirection":"asc"}') -> 'rows' -> 0 ->> 'title', 'Visible 2', 'titles use natural numeric ordering');
select ok((project_document_register_page('29950000-0000-0000-0000-000000000004', '{"page":1,"pageSize":1,"sortKey":"title"}') -> 'lineage') @> '[{"id":"29950000-0000-0000-0000-000000000011"}]'::jsonb, 'first page contains its successor on another page');
select ok((project_document_register_page('29950000-0000-0000-0000-000000000004', '{"page":2,"pageSize":1,"sortKey":"title"}') -> 'lineage') @> '[{"id":"29950000-0000-0000-0000-000000000010"}]'::jsonb, 'second page contains its predecessor on another page');
select * from finish();
rollback;
