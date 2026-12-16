-- 3009_request_missing_material.test.sql — request_missing_material tells the material maintainers of the caller's own organisation, and does nothing else (#3564).
-- AC-RMM-001 recipients are the active members who may already add materials (rank >= 20), not the requester, not other roles, not other organisations ·
-- 002 the same request id again adds nothing · 003 no catalogue item is created · 004 a bad name is refused · 005 anon cannot run it ·
-- 006 an organisation where nobody may add materials gets P0002 and no notification · 007 a requester reads no one else's notification · 008 20 requests an hour at most.
-- MUTATION: change `>= 20` to `>= 0` -> 001 goes red (the other Engineer is notified); drop `p.org_id = v_org` from the recipient select -> 001 goes red (the other organisation is notified).
begin;
create extension if not exists pgtap;
select plan(11);

insert into organizations (id, name, default_currency, default_timezone) values
  ('30090000-0000-0000-0000-0000000000a1', 'RMM Org', 'USD', 'UTC'), ('30090000-0000-0000-0000-0000000000a2', 'RMM Other', 'USD', 'UTC'), ('30090000-0000-0000-0000-0000000000a3', 'RMM Nobody', 'USD', 'UTC');
insert into auth.users (id, email) values
  ('30090000-0000-0000-0000-0000000000b1', 'rmm-eng@example.invalid'), ('30090000-0000-0000-0000-0000000000b2', 'rmm-eng2@example.invalid'),
  ('30090000-0000-0000-0000-0000000000b3', 'rmm-pm@example.invalid'), ('30090000-0000-0000-0000-0000000000b4', 'rmm-admin@example.invalid'),
  ('30090000-0000-0000-0000-0000000000b5', 'rmm-other-admin@example.invalid'), ('30090000-0000-0000-0000-0000000000b6', 'rmm-lone-eng@example.invalid');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('30090000-0000-0000-0000-0000000000b1', '30090000-0000-0000-0000-0000000000a1', 'RMM Requester', 'rmm-eng@example.invalid', 'Engineer', 'active'),
  ('30090000-0000-0000-0000-0000000000b2', '30090000-0000-0000-0000-0000000000a1', 'RMM Engineer Two', 'rmm-eng2@example.invalid', 'Engineer', 'active'),
  ('30090000-0000-0000-0000-0000000000b3', '30090000-0000-0000-0000-0000000000a1', 'RMM PM', 'rmm-pm@example.invalid', 'Project Manager', 'active'),
  ('30090000-0000-0000-0000-0000000000b4', '30090000-0000-0000-0000-0000000000a1', 'RMM Admin', 'rmm-admin@example.invalid', 'Admin', 'active'),
  ('30090000-0000-0000-0000-0000000000b5', '30090000-0000-0000-0000-0000000000a2', 'RMM Other Admin', 'rmm-other-admin@example.invalid', 'Admin', 'active'),
  ('30090000-0000-0000-0000-0000000000b6', '30090000-0000-0000-0000-0000000000a3', 'RMM Lone Engineer', 'rmm-lone-eng@example.invalid', 'Engineer', 'active');

select is((select count(*) from stock_items where org_id = '30090000-0000-0000-0000-0000000000a1'), 0::bigint, 'AC-RMM-003 setup: the organisation has no catalogue items');

set local role authenticated;
set local request.jwt.claims = '{"sub":"30090000-0000-0000-0000-0000000000b1","role":"authenticated"}';

select is(public.request_missing_material('30090000-0000-0000-0000-0000000000f1', 'Galvanised elbow 2 in', 'long radius', 'WO-7'), 2, 'AC-RMM-001 two people are notified: the Project Manager and the Admin');
select is(public.request_missing_material('30090000-0000-0000-0000-0000000000f1', 'Galvanised elbow 2 in', 'long radius', 'WO-7'), 0, 'AC-RMM-002 the same request id again adds nothing');
select throws_ok($$select public.request_missing_material('30090000-0000-0000-0000-0000000000f2', ' x ', null, null)$$, '22023', null, 'AC-RMM-004 a name that is too short is refused');
select is((select count(*) from notifications), 0::bigint, 'AC-RMM-007 the requester reads none of the notifications');

reset role;
select is((select array_agg(owner_id::text order by owner_id::text) from notifications where metadata->>'kind' = 'missing_material' and metadata->>'request_id' = '30090000-0000-0000-0000-0000000000f1'),
  array['30090000-0000-0000-0000-0000000000b3', '30090000-0000-0000-0000-0000000000b4'], 'AC-RMM-001 recipients are the PM and the Admin of this organisation only (not the requester, the other Engineer or another organisation)');
select is((select count(*) from stock_items where org_id = '30090000-0000-0000-0000-0000000000a1'), 0::bigint, 'AC-RMM-003 the request created no catalogue item');
select ok(not has_function_privilege('anon', 'public.request_missing_material(uuid,text,text,text)', 'execute'), 'AC-RMM-005 anon cannot run it');

set local role authenticated;
set local request.jwt.claims = '{"sub":"30090000-0000-0000-0000-0000000000b6","role":"authenticated"}';
select throws_ok($$select public.request_missing_material('30090000-0000-0000-0000-0000000000f3', 'Valve', null, null)$$, 'P0002', null, 'AC-RMM-006 an organisation where nobody may add materials gets P0002');

set local request.jwt.claims = '{"sub":"30090000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is((select count(*) from generate_series(1, 19) g where public.request_missing_material(gen_random_uuid(), 'Item ' || g, null, null) > 0), 19::bigint, 'AC-RMM-008 nineteen more distinct requests are accepted (twenty in the hour)');
select throws_ok($$select public.request_missing_material(gen_random_uuid(), 'One too many', null, null)$$, '54000', null, 'AC-RMM-008 the twenty-first request in the hour is refused');

select * from finish();
rollback;
