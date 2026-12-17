-- 3011_answer_missing_material.test.sql — a maintainer answers a missing-material request and the requester is told once (#3564).
-- AC-AMM-001 a catalogue maintainer links the request to a same-organisation item: the requester gets one notification, in their language, and the link is stored with the requester read from the request ·
-- 002 the same answer again, and another maintainer answering the same request, add nothing · 003 a person who cannot add materials is refused (42501) and nothing is stored ·
-- 004 an item of another organisation, an archived item and an unknown item are refused (P0002) · 005 a request of another organisation is unknown to the caller (P0002) ·
-- 006 the requester cannot answer their own request · 007 anon cannot run it and no signed-in role reads or writes the answers table.
-- MUTATION: drop the stock_master_writer() check -> 003 goes red; drop `i.org_id = v_org` -> 004 goes red; drop the on conflict -> 002 goes red (unique violation).
begin;
create extension if not exists pgtap;
select plan(20);

insert into organizations (id, name, default_currency, default_timezone) values
  ('30100000-0000-0000-0000-0000000000a1', 'AMM Org', 'USD', 'UTC'), ('30100000-0000-0000-0000-0000000000a2', 'AMM Other', 'USD', 'UTC');
insert into auth.users (id, email) values
  ('30100000-0000-0000-0000-0000000000b1', 'amm-eng@example.invalid'), ('30100000-0000-0000-0000-0000000000b2', 'amm-eng2@example.invalid'),
  ('30100000-0000-0000-0000-0000000000b3', 'amm-pm@example.invalid'), ('30100000-0000-0000-0000-0000000000b4', 'amm-admin@example.invalid'),
  ('30100000-0000-0000-0000-0000000000b5', 'amm-other-admin@example.invalid');
insert into profiles (id, org_id, full_name, email, role, status, locale) values
  ('30100000-0000-0000-0000-0000000000b1', '30100000-0000-0000-0000-0000000000a1', 'AMM Requester', 'amm-eng@example.invalid', 'Engineer', 'active', 'id'),
  ('30100000-0000-0000-0000-0000000000b2', '30100000-0000-0000-0000-0000000000a1', 'AMM Engineer Two', 'amm-eng2@example.invalid', 'Engineer', 'active', null),
  ('30100000-0000-0000-0000-0000000000b3', '30100000-0000-0000-0000-0000000000a1', 'AMM PM', 'amm-pm@example.invalid', 'Project Manager', 'active', null),
  ('30100000-0000-0000-0000-0000000000b4', '30100000-0000-0000-0000-0000000000a1', 'AMM Admin', 'amm-admin@example.invalid', 'Admin', 'active', null),
  ('30100000-0000-0000-0000-0000000000b5', '30100000-0000-0000-0000-0000000000a2', 'AMM Other Admin', 'amm-other-admin@example.invalid', 'Admin', 'active', null);
insert into stock_units (id, org_id, code, name, whole_only) values
  ('30100000-0000-0000-0000-0000000000d1', '30100000-0000-0000-0000-0000000000a1', 'EA', 'Each', true), ('30100000-0000-0000-0000-0000000000d2', '30100000-0000-0000-0000-0000000000a2', 'EA', 'Each', true);
insert into stock_items (id, org_id, code, name, unit_id, archived_at) values
  ('30100000-0000-0000-0000-0000000000e1', '30100000-0000-0000-0000-0000000000a1', 'ELB-2', 'Galvanised elbow 2 in', '30100000-0000-0000-0000-0000000000d1', null),
  ('30100000-0000-0000-0000-0000000000e2', '30100000-0000-0000-0000-0000000000a2', 'ELB-2', 'Other org elbow', '30100000-0000-0000-0000-0000000000d2', null),
  ('30100000-0000-0000-0000-0000000000e3', '30100000-0000-0000-0000-0000000000a1', 'OLD-1', 'Archived elbow', '30100000-0000-0000-0000-0000000000d1', now());

set local role authenticated;
set local request.jwt.claims = '{"sub":"30100000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is(public.request_missing_material('30100000-0000-0000-0000-0000000000f1', 'Galvanised elbow 2 in', null, null, null), 2, 'setup: the request reaches the PM and the Admin and nobody else');
set local request.jwt.claims = '{"sub":"30100000-0000-0000-0000-0000000000b2","role":"authenticated"}';
select throws_ok($$select public.answer_missing_material('30100000-0000-0000-0000-0000000000f1', '30100000-0000-0000-0000-0000000000e1')$$, '42501', null, 'AC-AMM-003 a person who cannot add materials is refused');
set local request.jwt.claims = '{"sub":"30100000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select throws_ok($$select public.answer_missing_material('30100000-0000-0000-0000-0000000000f1', '30100000-0000-0000-0000-0000000000e1')$$, '42501', null, 'AC-AMM-006 the requester cannot answer their own request (and cannot add materials either)');

set local request.jwt.claims = '{"sub":"30100000-0000-0000-0000-0000000000b3","role":"authenticated"}';
select throws_ok($$select public.answer_missing_material('30100000-0000-0000-0000-0000000000f1', '30100000-0000-0000-0000-0000000000e2')$$, 'P0002', null, 'AC-AMM-004 an item of another organisation is refused');
select throws_ok($$select public.answer_missing_material('30100000-0000-0000-0000-0000000000f1', '30100000-0000-0000-0000-0000000000e3')$$, 'P0002', null, 'AC-AMM-004 an archived item is refused');
select throws_ok($$select public.answer_missing_material('30100000-0000-0000-0000-0000000000f1', gen_random_uuid())$$, 'P0002', null, 'AC-AMM-004 an unknown item is refused');
select throws_ok($$select public.answer_missing_material(gen_random_uuid(), '30100000-0000-0000-0000-0000000000e1')$$, 'P0002', null, 'AC-AMM-005 an unknown request is refused');
select is(public.answer_missing_material('30100000-0000-0000-0000-0000000000f1', '30100000-0000-0000-0000-0000000000e1'), 1, 'AC-AMM-001 the first maintainer to answer tells the requester');
select is(public.answer_missing_material('30100000-0000-0000-0000-0000000000f1', '30100000-0000-0000-0000-0000000000e1'), 0, 'AC-AMM-002 the same answer again adds nothing');
set local request.jwt.claims = '{"sub":"30100000-0000-0000-0000-0000000000b4","role":"authenticated"}';
select is(public.answer_missing_material('30100000-0000-0000-0000-0000000000f1', '30100000-0000-0000-0000-0000000000e1'), 0, 'AC-AMM-002 another maintainer answering the same request adds nothing');
set local request.jwt.claims = '{"sub":"30100000-0000-0000-0000-0000000000b5","role":"authenticated"}';
select throws_ok($$select public.answer_missing_material('30100000-0000-0000-0000-0000000000f1', '30100000-0000-0000-0000-0000000000e2')$$, 'P0002', null, 'AC-AMM-005 an administrator of another organisation does not know the request');

reset role;
select is((select count(*) from notifications where metadata->>'kind' = 'missing_material_answer'), 1::bigint, 'AC-AMM-001 exactly one answer notification exists');
select is((select owner_id::text || ' | ' || title || ' | ' || (metadata->>'item_id') from notifications where metadata->>'kind' = 'missing_material_answer'),
  '30100000-0000-0000-0000-0000000000b1 | Material yang Anda minta sudah ada | 30100000-0000-0000-0000-0000000000e1', 'AC-AMM-001 it is the requester''s (read from the request), in their language, and names the item');
select is((select requested_by::text || ' ' || item_id::text || ' ' || answered_by::text from material_request_answers where request_id = '30100000-0000-0000-0000-0000000000f1'),
  '30100000-0000-0000-0000-0000000000b1 30100000-0000-0000-0000-0000000000e1 30100000-0000-0000-0000-0000000000b3', 'AC-AMM-001 the stored link is request, requester, item and the answering maintainer');
select ok(not has_function_privilege('anon', 'public.answer_missing_material(uuid,uuid)', 'execute')
  and not has_table_privilege('authenticated', 'public.material_request_answers', 'select')
  and not has_table_privilege('authenticated', 'public.material_request_answers', 'insert'), 'AC-AMM-007 anon cannot run it and no signed-in role reads or writes the answers table');

-- AC-AMM-009 the answer brings the requester back to the screen they were on: an in-app path is kept, anything else is dropped.
set local role authenticated;
set local request.jwt.claims = '{"sub":"30100000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is(public.request_missing_material('30100000-0000-0000-0000-0000000000f2', 'Gate valve 3 in', null, null, '/material-requests/new?draft=1'), 2, 'AC-AMM-009 setup: a request sent with the screen the requester was on');
select is(public.request_missing_material('30100000-0000-0000-0000-0000000000f3', 'Check valve 3 in', null, null, '//evil.example/x'), 2, 'AC-AMM-009 setup: a request with an outside address is still sent');
set local request.jwt.claims = '{"sub":"30100000-0000-0000-0000-0000000000b3","role":"authenticated"}';
select public.answer_missing_material('30100000-0000-0000-0000-0000000000f2', '30100000-0000-0000-0000-0000000000e1');
select public.answer_missing_material('30100000-0000-0000-0000-0000000000f3', '30100000-0000-0000-0000-0000000000e1');
reset role;
select is((select metadata->'entity'->>'type' || ' ' || (metadata->'entity'->>'path') from notifications where metadata->>'request_id' = '30100000-0000-0000-0000-0000000000f2' and metadata->>'kind' = 'missing_material_answer'),
  'missing_material_answer /material-requests/new?draft=1', 'AC-AMM-009 the requester''s notification opens the screen they sent the request from');
select is((select count(*) from notifications where metadata->>'request_id' = '30100000-0000-0000-0000-0000000000f3' and metadata->>'kind' = 'missing_material_answer' and metadata ? 'entity'), 0::bigint, 'AC-AMM-009 an address outside the app is dropped: no destination is stored');
select ok(not has_function_privilege('anon', 'public.request_missing_material(uuid,text,text,text,text)', 'execute'), 'AC-AMM-009 anon cannot run the five-argument request');

select * from finish();
rollback;
