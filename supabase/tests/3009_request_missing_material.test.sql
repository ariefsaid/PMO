-- 3009_request_missing_material.test.sql — request_missing_material tells exactly the people who can already add a catalogue item in the caller's own organisation (#3564).
-- AC-RMM-001 recipients = the profiles for which stock_master_writer() is true (checked person by person), minus the requester, nobody from another organisation, nobody disabled, no other role ·
-- 002 the same request id again adds nothing · 003 no catalogue item is created · 004 a bad name is refused · 005 anon cannot run it, authenticated cannot run the recipient function ·
-- 006 an organisation where nobody may add materials gets P0002 and no notification · 007 a requester reads no one else's notification · 008 20 requests an hour at most ·
-- 009 the notification is in the recipient's language and carries the destination the bell opens.
-- 010 an organisation with the stock module off is refused with feature_off and nobody is told · 011 an organisation whose only material maintainer is disabled gets P0002 ·
-- 012 the same request id in a second organisation is its own request: that organisation's maintainer is told once and the first organisation's notifications are unchanged.
-- MUTATION: change `>= 20` to `>= 0` -> 001 goes red (Engineer Two is notified and stock_master_writer() is false for them); drop `public.is_active_member(p.id)` -> 001 goes red (the disabled PM is notified);
-- drop `p.org_id = p_org` -> 001 goes red (the other organisation is notified).
begin;
create extension if not exists pgtap;
select plan(18);

insert into organizations (id, name, default_currency, default_timezone) values
  ('30090000-0000-0000-0000-0000000000a1', 'RMM Org', 'USD', 'UTC'), ('30090000-0000-0000-0000-0000000000a2', 'RMM Other', 'USD', 'UTC'), ('30090000-0000-0000-0000-0000000000a3', 'RMM Nobody', 'USD', 'UTC'),
  ('30090000-0000-0000-0000-0000000000a4', 'RMM Stock Off', 'USD', 'UTC'), ('30090000-0000-0000-0000-0000000000a5', 'RMM Only Disabled', 'USD', 'UTC');
insert into org_features (org_id, feature_key, enabled) values ('30090000-0000-0000-0000-0000000000a4', 'stock', false);
insert into auth.users (id, email) values
  ('30090000-0000-0000-0000-0000000000b1', 'rmm-eng@example.invalid'), ('30090000-0000-0000-0000-0000000000b2', 'rmm-eng2@example.invalid'),
  ('30090000-0000-0000-0000-0000000000b3', 'rmm-pm@example.invalid'), ('30090000-0000-0000-0000-0000000000b4', 'rmm-admin@example.invalid'),
  ('30090000-0000-0000-0000-0000000000b5', 'rmm-other-admin@example.invalid'), ('30090000-0000-0000-0000-0000000000b6', 'rmm-lone-eng@example.invalid'),
  ('30090000-0000-0000-0000-0000000000b7', 'rmm-fin@example.invalid'), ('30090000-0000-0000-0000-0000000000b8', 'rmm-exec@example.invalid'),
  ('30090000-0000-0000-0000-0000000000b9', 'rmm-gone-pm@example.invalid'),
  ('30090000-0000-0000-0000-0000000000c1', 'rmm-off-eng@example.invalid'), ('30090000-0000-0000-0000-0000000000c2', 'rmm-off-admin@example.invalid'),
  ('30090000-0000-0000-0000-0000000000c3', 'rmm-gone-eng@example.invalid'), ('30090000-0000-0000-0000-0000000000c4', 'rmm-gone-only-pm@example.invalid'),
  ('30090000-0000-0000-0000-0000000000c5', 'rmm-other-eng@example.invalid');
insert into profiles (id, org_id, full_name, email, role, status, locale) values
  ('30090000-0000-0000-0000-0000000000b1', '30090000-0000-0000-0000-0000000000a1', 'RMM Requester', 'rmm-eng@example.invalid', 'Engineer', 'active', null),
  ('30090000-0000-0000-0000-0000000000b2', '30090000-0000-0000-0000-0000000000a1', 'RMM Engineer Two', 'rmm-eng2@example.invalid', 'Engineer', 'active', null),
  ('30090000-0000-0000-0000-0000000000b3', '30090000-0000-0000-0000-0000000000a1', 'RMM PM', 'rmm-pm@example.invalid', 'Project Manager', 'active', 'id'),
  ('30090000-0000-0000-0000-0000000000b4', '30090000-0000-0000-0000-0000000000a1', 'RMM Admin', 'rmm-admin@example.invalid', 'Admin', 'active', null),
  ('30090000-0000-0000-0000-0000000000b5', '30090000-0000-0000-0000-0000000000a2', 'RMM Other Admin', 'rmm-other-admin@example.invalid', 'Admin', 'active', null),
  ('30090000-0000-0000-0000-0000000000b6', '30090000-0000-0000-0000-0000000000a3', 'RMM Lone Engineer', 'rmm-lone-eng@example.invalid', 'Engineer', 'active', null),
  ('30090000-0000-0000-0000-0000000000b7', '30090000-0000-0000-0000-0000000000a1', 'RMM Finance', 'rmm-fin@example.invalid', 'Finance', 'active', null),
  ('30090000-0000-0000-0000-0000000000b8', '30090000-0000-0000-0000-0000000000a1', 'RMM Executive', 'rmm-exec@example.invalid', 'Executive', 'active', null),
  ('30090000-0000-0000-0000-0000000000b9', '30090000-0000-0000-0000-0000000000a1', 'RMM Disabled PM', 'rmm-gone-pm@example.invalid', 'Project Manager', 'disabled', null),
  ('30090000-0000-0000-0000-0000000000c1', '30090000-0000-0000-0000-0000000000a4', 'RMM Off Engineer', 'rmm-off-eng@example.invalid', 'Engineer', 'active', null),
  ('30090000-0000-0000-0000-0000000000c2', '30090000-0000-0000-0000-0000000000a4', 'RMM Off Admin', 'rmm-off-admin@example.invalid', 'Admin', 'active', null),
  ('30090000-0000-0000-0000-0000000000c3', '30090000-0000-0000-0000-0000000000a5', 'RMM Gone Engineer', 'rmm-gone-eng@example.invalid', 'Engineer', 'active', null),
  ('30090000-0000-0000-0000-0000000000c4', '30090000-0000-0000-0000-0000000000a5', 'RMM Only Disabled PM', 'rmm-gone-only-pm@example.invalid', 'Project Manager', 'disabled', null),
  ('30090000-0000-0000-0000-0000000000c5', '30090000-0000-0000-0000-0000000000a2', 'RMM Other Engineer', 'rmm-other-eng@example.invalid', 'Engineer', 'active', null);

select is((select count(*) from stock_items where org_id = '30090000-0000-0000-0000-0000000000a1'), 0::bigint, 'AC-RMM-003 setup: the organisation has no catalogue items');

set local role authenticated;
set local request.jwt.claims = '{"sub":"30090000-0000-0000-0000-0000000000b1","role":"authenticated"}';

select is(public.request_missing_material('30090000-0000-0000-0000-0000000000f1', 'Galvanised elbow 2 in', 'long radius', 'WO-7', null), 4, 'AC-RMM-001 four people are notified: Project Manager, Admin, Finance and Executive');
select is(public.request_missing_material('30090000-0000-0000-0000-0000000000f1', 'Galvanised elbow 2 in', 'long radius', 'WO-7', null), 0, 'AC-RMM-002 the same request id again adds nothing');
select throws_ok($$select public.request_missing_material('30090000-0000-0000-0000-0000000000f2', ' x ', null, null, null)$$, '22023', null, 'AC-RMM-004 a name that is too short is refused');
select is((select count(*) from notifications), 0::bigint, 'AC-RMM-007 the requester reads none of the notifications');

reset role;
-- Person by person: a profile of this organisation was notified exactly when stock_master_writer() is true for it. stock_master_writer reads auth.uid(), so the claim is set per person.
create temp table rmm_writer (id uuid, writer boolean);
do $$
declare r record;
begin
  for r in select id from profiles where org_id = '30090000-0000-0000-0000-0000000000a1' and id <> '30090000-0000-0000-0000-0000000000b1' loop
    perform set_config('request.jwt.claims', jsonb_build_object('sub', r.id, 'role', 'authenticated')::text, true);
    insert into rmm_writer values (r.id, public.stock_master_writer());
  end loop;
end $$;
select is((select array_agg(id::text order by id::text) from rmm_writer w where w.writer),
  (select array_agg(owner_id::text order by owner_id::text) from notifications where metadata->>'request_id' = '30090000-0000-0000-0000-0000000000f1'),
  'AC-RMM-001 the people notified are exactly the people for whom stock_master_writer() is true');
select is((select count(*) from rmm_writer where not writer), 2::bigint, 'AC-RMM-001 and the people it skipped are the other Engineer and the disabled Project Manager');
select is((select count(*) from notifications where org_id <> '30090000-0000-0000-0000-0000000000a1' and metadata->>'kind' = 'missing_material'), 0::bigint, 'AC-RMM-001 nobody in another organisation was told');
select is((select count(*) from stock_items where org_id = '30090000-0000-0000-0000-0000000000a1'), 0::bigint, 'AC-RMM-003 the request created no catalogue item');
select is((select title from notifications where owner_id = '30090000-0000-0000-0000-0000000000b3' and metadata->>'kind' = 'missing_material'), 'Permintaan material yang belum ada', 'AC-RMM-009 a recipient whose language is Indonesian gets it in Indonesian');
select is((select title || ' | ' || (metadata->'entity'->>'type') || ' | ' || (metadata->'entity'->>'label') from notifications where owner_id = '30090000-0000-0000-0000-0000000000b4' and metadata->>'kind' = 'missing_material'),
  'Missing material requested | missing_material_request | Galvanised elbow 2 in', 'AC-RMM-009 the default is English, and it carries the destination the bell opens (type and requested name)');
select ok(not has_function_privilege('anon', 'public.request_missing_material(uuid,text,text,text,text)', 'execute')
  and not has_function_privilege('authenticated', 'public.material_request_recipients(uuid,uuid)', 'execute'), 'AC-RMM-005 anon cannot run the request, and nobody signed in can run the recipient function directly');

set local role authenticated;
set local request.jwt.claims = '{"sub":"30090000-0000-0000-0000-0000000000b6","role":"authenticated"}';
select throws_ok($$select public.request_missing_material('30090000-0000-0000-0000-0000000000f3', 'Valve', null, null, null)$$, 'P0002', null, 'AC-RMM-006 an organisation where nobody may add materials gets P0002');

set local request.jwt.claims = '{"sub":"30090000-0000-0000-0000-0000000000c1","role":"authenticated"}';
select throws_ok($$select public.request_missing_material('30090000-0000-0000-0000-0000000000f4', 'Valve', null, null, null)$$, 'P0001', 'feature_off', 'AC-RMM-010 an organisation with the stock module off is refused with feature_off');
set local request.jwt.claims = '{"sub":"30090000-0000-0000-0000-0000000000c3","role":"authenticated"}';
select throws_ok($$select public.request_missing_material('30090000-0000-0000-0000-0000000000f5', 'Valve', null, null, null)$$, 'P0002', null, 'AC-RMM-011 an organisation whose only material maintainer is disabled gets P0002');
set local request.jwt.claims = '{"sub":"30090000-0000-0000-0000-0000000000c5","role":"authenticated"}';
select is(public.request_missing_material('30090000-0000-0000-0000-0000000000f1', 'Galvanised elbow 2 in', null, null, null), 1, 'AC-RMM-012 the same request id in a second organisation is its own request: its one maintainer is told');
reset role;
select is((select count(*) from notifications where metadata->>'request_id' = '30090000-0000-0000-0000-0000000000f1' and org_id = '30090000-0000-0000-0000-0000000000a1'), 4::bigint, 'AC-RMM-012 and the first organisation''s four notifications are unchanged');
set local role authenticated;
set local request.jwt.claims = '{"sub":"30090000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select throws_ok($$select (select count(*) from generate_series(1, 20) g where public.request_missing_material(gen_random_uuid(), 'Item ' || g, null, null, null) > 0)$$, '54000', null, 'AC-RMM-008 the twenty-first request in the hour is refused (the first one already counted)');

select * from finish();
rollback;
