-- 3159_document_expiry_warning_language.test.sql — #3850: an expiry warning is stored as a template key with values, so the app can
-- show it in the reader's language, and the warnings of one run are read soonest expiry first. Recipients do not change.
begin;
create extension if not exists pgtap;
select plan(12);

insert into organizations (id, name, default_currency, default_timezone) values
  ('38500000-0000-0000-0000-00000000000a', 'DXL Org', 'IDR', 'UTC');
insert into auth.users (id, email) values
  ('38500000-0000-0000-0000-0000000000a1', 'dxl-admin@example.com'),
  ('38500000-0000-0000-0000-0000000000a2', 'dxl-manager@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('38500000-0000-0000-0000-0000000000a1', '38500000-0000-0000-0000-00000000000a', 'DXL Admin', 'dxl-admin@example.com', 'Admin', 'active'),
  ('38500000-0000-0000-0000-0000000000a2', '38500000-0000-0000-0000-00000000000a', 'DXL Manager', 'dxl-manager@example.com', 'Engineer', 'active');
insert into people (id, org_id, code, name, manager_id) values
  ('38500000-0000-0000-0000-0000000000e1', '38500000-0000-0000-0000-00000000000a', 'P-1', 'Person One', '38500000-0000-0000-0000-0000000000a2');
insert into document_types (id, org_id, name, applies_to, is_medical) values
  ('38500000-0000-0000-0000-0000000000f1', '38500000-0000-0000-0000-00000000000a', 'Work permit', 'person', false),
  ('38500000-0000-0000-0000-0000000000f2', '38500000-0000-0000-0000-00000000000a', 'Medical check', 'person', true);
-- Entered out of date order on purpose: the order read must come from the expiry date, not from the order of entry.
insert into expiry_documents (org_id, subject_kind, person_id, type_id, number, expires_on) values
  ('38500000-0000-0000-0000-00000000000a', 'person', '38500000-0000-0000-0000-0000000000e1', '38500000-0000-0000-0000-0000000000f1', 'WP-2', '2026-12-10'),
  ('38500000-0000-0000-0000-00000000000a', 'person', '38500000-0000-0000-0000-0000000000e1', '38500000-0000-0000-0000-0000000000f1', 'WP-1', '2026-12-03'),
  ('38500000-0000-0000-0000-00000000000a', 'person', '38500000-0000-0000-0000-0000000000e1', '38500000-0000-0000-0000-0000000000f1', 'WP-4', '2026-12-28'),
  ('38500000-0000-0000-0000-00000000000a', 'person', '38500000-0000-0000-0000-0000000000e1', '38500000-0000-0000-0000-0000000000f1', 'WP-3', '2026-12-20');
insert into expiry_documents (org_id, subject_kind, person_id, type_id, medical_status, expires_on) values
  ('38500000-0000-0000-0000-00000000000a', 'person', '38500000-0000-0000-0000-0000000000e1', '38500000-0000-0000-0000-0000000000f2', 'fit', '2026-12-15');

select is(public.run_document_expiry_warnings('2026-12-01'), 10, 'five documents warn the manager and the Admin once each');

select is((select count(*)::int from notifications where org_id = '38500000-0000-0000-0000-00000000000a' and message_key = 'documentExpiryWarning'), 10,
  'every expiry warning, medical or not, is stored under its template key');
select is((select message_params from notifications where owner_id = '38500000-0000-0000-0000-0000000000a1' and body like '%3 Dec 2026%'),
  '{"subject":"Person One","type":"Work permit","expires_on":"2026-12-03"}'::jsonb, 'a warning carries the values the app needs');
select is((select message_params from notifications where owner_id = '38500000-0000-0000-0000-0000000000a2' and body like '%Medical check%'),
  '{"subject":"Person One","type":"Medical check","expires_on":"2026-12-15"}'::jsonb, 'a medical warning carries who, which type and when, and no status');
select is((select title || ' | ' || body from notifications where owner_id = '38500000-0000-0000-0000-0000000000a1' and body like '%3 Dec 2026%'),
  'Work permit expires in 2 days | Person One — Work permit expires 3 Dec 2026.', 'the stored title and text, which the email uses, are unchanged');
select is((select metadata - 'entity' from notifications where owner_id = '38500000-0000-0000-0000-0000000000a1' and body like '%3 Dec 2026%'),
  '{"email_event":"document_expiry"}'::jsonb, 'the email event is unchanged');
select is((select metadata->'entity'->>'label' from notifications where owner_id = '38500000-0000-0000-0000-0000000000a1' and body like '%3 Dec 2026%'),
  'Person One — Work permit', 'the record label is unchanged');

-- The inbox reads `created_at desc, id desc`.
select results_eq(
  $$select message_params->>'expires_on' from notifications where owner_id = '38500000-0000-0000-0000-0000000000a1' order by created_at desc, id desc$$,
  array['2026-12-03','2026-12-10','2026-12-15','2026-12-20','2026-12-28'], 'the Admin reads one run soonest expiry first');
select results_eq(
  $$select message_params->>'expires_on' from notifications where owner_id = '38500000-0000-0000-0000-0000000000a2' order by created_at desc, id desc$$,
  array['2026-12-03','2026-12-10','2026-12-15','2026-12-20','2026-12-28'], 'the manager reads one run soonest expiry first');
select ok((select bool_and(created_at between now() - interval '1 second' and now()) from notifications where org_id = '38500000-0000-0000-0000-00000000000a'),
  'the order does not move a warning away from the time of its run');

-- A signed-in account cannot choose the template.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"38500000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
insert into notifications (org_id, owner_id, severity, title, body, message_key, message_params) values
  ('38500000-0000-0000-0000-00000000000a', '38500000-0000-0000-0000-0000000000a1', 'info', 'Mine', 'My words', 'documentExpiryWarning', '{"subject":"x"}');
select is((select message_key from notifications where title = 'Mine'), 'literal', 'a signed-in account cannot store the template key');
reset role;
select is(public.run_document_expiry_warnings('2026-12-01'), 0, 'a second run on the same day sends nothing');

select * from finish();
rollback;
