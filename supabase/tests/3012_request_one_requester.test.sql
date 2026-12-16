-- 3012_request_one_requester.test.sql — one request id has one requester (#3564).
-- AC-ROR-001 a second person sending an id that already has a requester is refused (42501) and nobody is notified again · 002 the same person sending it again adds nothing ·
-- 003 the second person's own different id still works · 004 the answer tells the first requester, not the second · 005 the refusal says nothing about whose request it is ·
-- 006 an answer finds only a stored request · 007 an answer to a request whose requester no longer exists tells nobody and does not fail.
-- MUTATION: delete the `requested_by <> v_uid` refusal -> 001 goes red (the second person's send is accepted); scope the answer lookup away from the requester -> 004 goes red; read the requester from anywhere but the stored request -> 006 goes red.
begin;
create extension if not exists pgtap;
select plan(11);

insert into organizations (id, name, default_currency, default_timezone) values ('30102000-0000-0000-0000-0000000000a1', 'ROR Org', 'USD', 'UTC');
insert into auth.users (id, email) values ('30102000-0000-0000-0000-0000000000b1', 'ror-a@example.invalid'), ('30102000-0000-0000-0000-0000000000b2', 'ror-b@example.invalid'), ('30102000-0000-0000-0000-0000000000b3', 'ror-pm@example.invalid');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('30102000-0000-0000-0000-0000000000b1', '30102000-0000-0000-0000-0000000000a1', 'ROR First', 'ror-a@example.invalid', 'Engineer', 'active'),
  ('30102000-0000-0000-0000-0000000000b2', '30102000-0000-0000-0000-0000000000a1', 'ROR Second', 'ror-b@example.invalid', 'Engineer', 'active'),
  ('30102000-0000-0000-0000-0000000000b3', '30102000-0000-0000-0000-0000000000a1', 'ROR PM', 'ror-pm@example.invalid', 'Project Manager', 'active');
insert into stock_units (id, org_id, code, name, whole_only) values ('30102000-0000-0000-0000-0000000000d1', '30102000-0000-0000-0000-0000000000a1', 'EA', 'Each', true);
insert into stock_items (id, org_id, code, name, unit_id) values ('30102000-0000-0000-0000-0000000000e1', '30102000-0000-0000-0000-0000000000a1', 'ELB-2', 'Galvanised elbow 2 in', '30102000-0000-0000-0000-0000000000d1');

set local role authenticated;
set local request.jwt.claims = '{"sub":"30102000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is(public.request_missing_material('30102000-0000-0000-0000-0000000000f1', 'Galvanised elbow 2 in', null, null, null), 1, 'setup: the first person sends the request, the PM is told');
select is(public.request_missing_material('30102000-0000-0000-0000-0000000000f1', 'Galvanised elbow 2 in', null, null, null), 0, 'AC-ROR-002 the same person sending the same id again adds nothing');
set local request.jwt.claims = '{"sub":"30102000-0000-0000-0000-0000000000b2","role":"authenticated"}';
select throws_ok($$select public.request_missing_material('30102000-0000-0000-0000-0000000000f1', 'Something else', null, null, null)$$, '42501', 'this request could not be sent', 'AC-ROR-001 the second person sending the same id is refused, with a message that says nothing about whose it is');
select is(public.request_missing_material('30102000-0000-0000-0000-0000000000f2', 'Gate valve', null, null, null), 1, 'AC-ROR-003 the second person''s own id still works');
set local request.jwt.claims = '{"sub":"30102000-0000-0000-0000-0000000000b3","role":"authenticated"}';
select is(public.answer_missing_material('30102000-0000-0000-0000-0000000000f1', '30102000-0000-0000-0000-0000000000e1'), 1, 'setup: the PM answers the first request');
insert into notifications (org_id, owner_id, severity, title, body, metadata) values ('30102000-0000-0000-0000-0000000000a1', '30102000-0000-0000-0000-0000000000b3', 'info', 'x', 'x',
  jsonb_build_object('kind', 'missing_material', 'request_id', '30102000-0000-0000-0000-0000000000f9', 'requested_by', '30102000-0000-0000-0000-0000000000b2', 'return_path', '/stock'));
select throws_ok($$select public.answer_missing_material('30102000-0000-0000-0000-0000000000f9', '30102000-0000-0000-0000-0000000000e1')$$, 'P0002', 'no such material request', 'AC-ROR-006 an answer to an unknown request is refused');
reset role;
delete from auth.users where id = '30102000-0000-0000-0000-0000000000b2';
set local role authenticated;
set local request.jwt.claims = '{"sub":"30102000-0000-0000-0000-0000000000b3","role":"authenticated"}';
select is(public.answer_missing_material('30102000-0000-0000-0000-0000000000f2', '30102000-0000-0000-0000-0000000000e1'), 0, 'AC-ROR-007 an answer to a request whose requester no longer exists tells nobody');
reset role;
select is((select owner_id::text from notifications where metadata->>'kind' = 'missing_material_answer' and metadata->>'request_id' = '30102000-0000-0000-0000-0000000000f1'), '30102000-0000-0000-0000-0000000000b1', 'AC-ROR-004 the answer tells the first requester');
select is((select count(*) from notifications where metadata->>'kind' = 'missing_material' and metadata->>'request_id' = '30102000-0000-0000-0000-0000000000f1'), 1::bigint, 'AC-ROR-001 only one notification exists for the contested id');
select is((select count(*) from notifications where metadata->>'kind' = 'missing_material_answer' and metadata->>'request_id' = '30102000-0000-0000-0000-0000000000f9'), 0::bigint, 'AC-ROR-006 nobody is told about an unknown request');
select is((select count(*) from notifications where metadata->>'kind' = 'missing_material_answer' and metadata->>'request_id' = '30102000-0000-0000-0000-0000000000f2'), 0::bigint, 'AC-ROR-007 no answer notice exists for the removed requester');

select * from finish();
rollback;
