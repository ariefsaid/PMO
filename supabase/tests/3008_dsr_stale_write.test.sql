-- 3008_dsr_stale_write.test.sql — dsr_save_draft refuses a save based on an old revision, atomically (#3570).
-- AC-DSR-STALE-001 current revision saves · 002 old revision refused with DS002, data unchanged · 003 a missing or null revision on an existing report is refused
-- with DS002, data unchanged · 004 malformed revision refused · 005 another organisation still sees 'not found' with or without a revision (the check does not leak) ·
-- 006 a sent report is still refused as not editable, with or without a revision (status guard wins) · 007 a create and the replay of a create need no revision.
-- NOTE: now() is fixed inside one test transaction, so "someone else saved" is simulated by moving updated_at, as a later transaction's now() would.
-- MUTATION NOTES: delete the `v_expected is null or ...` block -> 'AC-DSR-STALE-002' and '007' go red; move the check before the `for update` select -> still green here
-- (a single session cannot race) and is proven by the concurrent run listed in the handback; change `is distinct from` to `<>` -> 'AC-DSR-STALE-001' stays green but a null updated_at row would pass.
begin;
create extension if not exists pgtap;
select plan(15);

insert into organizations (id, name, default_currency, default_timezone) values
  ('30080000-0000-0000-0000-0000000000a1', 'Stale Org', 'USD', 'UTC'), ('30080000-0000-0000-0000-0000000000a2', 'Stale Other', 'USD', 'UTC');
insert into auth.users (id, email) values ('30080000-0000-0000-0000-0000000000b1', 'stale-eng@example.com'), ('30080000-0000-0000-0000-0000000000b2', 'stale-out@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('30080000-0000-0000-0000-0000000000b1', '30080000-0000-0000-0000-0000000000a1', 'Stale Engineer', 'stale-eng@example.com', 'Engineer', 'active'),
  ('30080000-0000-0000-0000-0000000000b2', '30080000-0000-0000-0000-0000000000a2', 'Stale Outsider', 'stale-out@example.com', 'Engineer', 'active');
insert into projects (id, org_id, name, status, currency) values ('30080000-0000-0000-0000-0000000000c1', '30080000-0000-0000-0000-0000000000a1', 'Stale Contract', 'Ongoing Project', 'USD');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('30080000-0000-0000-0000-0000000000e1', '30080000-0000-0000-0000-0000000000a1', '30080000-0000-0000-0000-0000000000c1', 'WO', 'Issued', 1000, 'exclusive', 0);

create temp table ids (k text primary key, v uuid) on commit drop;
create temp table seen (k text primary key, v timestamptz) on commit drop;
grant all on ids to authenticated;
grant all on seen to authenticated;
set local role authenticated;
set local request.jwt.claims = '{"sub":"30080000-0000-0000-0000-0000000000b1","role":"authenticated"}';

insert into ids select 'r', public.dsr_save_draft(jsonb_build_object('work_order_id', '30080000-0000-0000-0000-0000000000e1', 'work_date', '2026-04-01', 'note', 'first'));
insert into seen select 'rev0', updated_at from daily_site_reports where id = (select v from ids where k = 'r');

select lives_ok($$select public.dsr_save_draft(jsonb_build_object('id', (select v from ids where k = 'r'), 'work_order_id', '30080000-0000-0000-0000-0000000000e1',
  'work_date', '2026-04-01', 'note', 'second', 'expected_revision', (select v from seen where k = 'rev0')))$$,
  'AC-DSR-STALE-001 a save based on the current revision is accepted');
select is((select note from daily_site_reports where id = (select v from ids where k = 'r')), 'second', 'AC-DSR-STALE-001 the note is stored');

-- someone else saved meanwhile
reset role;
update daily_site_reports set updated_at = updated_at + interval '5 seconds', note = 'theirs' where id = (select v from ids where k = 'r');
set local role authenticated;
set local request.jwt.claims = '{"sub":"30080000-0000-0000-0000-0000000000b1","role":"authenticated"}';

select throws_ok($$select public.dsr_save_draft(jsonb_build_object('id', (select v from ids where k = 'r'), 'work_order_id', '30080000-0000-0000-0000-0000000000e1',
  'work_date', '2026-04-01', 'note', 'mine', 'expected_revision', (select v from seen where k = 'rev0')))$$, 'DS002', null,
  'AC-DSR-STALE-002 a save based on an old revision is refused');
select is((select note from daily_site_reports where id = (select v from ids where k = 'r')), 'theirs', 'AC-DSR-STALE-002 the refused save changed nothing');

insert into seen select 'rev1', updated_at from daily_site_reports where id = (select v from ids where k = 'r');
select lives_ok($$select public.dsr_save_draft(jsonb_build_object('id', (select v from ids where k = 'r'), 'work_order_id', '30080000-0000-0000-0000-0000000000e1',
  'work_date', '2026-04-01', 'note', 'mine', 'expected_revision', (select v from seen where k = 'rev1')))$$,
  'AC-DSR-STALE-002 after reading the new revision the same save is accepted');

select throws_ok($$select public.dsr_save_draft(jsonb_build_object('id', (select v from ids where k = 'r'), 'work_order_id', '30080000-0000-0000-0000-0000000000e1',
  'work_date', '2026-04-01', 'note', 'legacy'))$$, 'DS002', null, 'AC-DSR-STALE-003 a save of an existing report without a revision is refused');
select throws_ok($$select public.dsr_save_draft(jsonb_build_object('id', (select v from ids where k = 'r'), 'work_order_id', '30080000-0000-0000-0000-0000000000e1',
  'work_date', '2026-04-01', 'note', 'legacy', 'expected_revision', null))$$, 'DS002', null, 'AC-DSR-STALE-003 a null revision is refused too');
select is((select note from daily_site_reports where id = (select v from ids where k = 'r')), 'mine', 'AC-DSR-STALE-003 the refused saves changed nothing');

select throws_ok($$select public.dsr_save_draft(jsonb_build_object('id', (select v from ids where k = 'r'), 'work_order_id', '30080000-0000-0000-0000-0000000000e1',
  'work_date', '2026-04-01', 'expected_revision', 'not a time'))$$, '22023', null, 'AC-DSR-STALE-004 a malformed revision is refused as a malformed field');

-- a create needs no revision, and the replay of a create returns the same report
select lives_ok($$select public.dsr_save_draft(jsonb_build_object('client_request_id', '30080000-0000-0000-0000-0000000000f1', 'work_order_id', '30080000-0000-0000-0000-0000000000e1',
  'work_date', '2026-04-02', 'note', 'new'))$$, 'AC-DSR-STALE-007 a create without a revision is accepted');
select is(public.dsr_save_draft(jsonb_build_object('client_request_id', '30080000-0000-0000-0000-0000000000f1', 'work_order_id', '30080000-0000-0000-0000-0000000000e1',
  'work_date', '2026-04-02', 'note', 'new')), (select id from daily_site_reports where client_request_id = '30080000-0000-0000-0000-0000000000f1'),
  'AC-DSR-STALE-007 the replay of that create returns the same report');

-- another organisation learns nothing from the revision check
set local request.jwt.claims = '{"sub":"30080000-0000-0000-0000-0000000000b2","role":"authenticated"}';
select throws_ok($$select public.dsr_save_draft(jsonb_build_object('id', (select v from ids where k = 'r'), 'work_order_id', '30080000-0000-0000-0000-0000000000e1',
  'work_date', '2026-04-01', 'expected_revision', (select v from seen where k = 'rev0')))$$, 'P0002', null, 'AC-DSR-STALE-005 another organisation still gets not found');
select throws_ok($$select public.dsr_save_draft(jsonb_build_object('id', (select v from ids where k = 'r'), 'work_order_id', '30080000-0000-0000-0000-0000000000e1',
  'work_date', '2026-04-01'))$$, 'P0002', null, 'AC-DSR-STALE-005 and without a revision');

-- a sent report is refused for being sent, before any revision is compared
set local request.jwt.claims = '{"sub":"30080000-0000-0000-0000-0000000000b1","role":"authenticated"}';
reset role;
update daily_site_reports set status = 'submitted', submitted_at = now() where id = (select v from ids where k = 'r');
set local role authenticated;
set local request.jwt.claims = '{"sub":"30080000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select throws_ok($$select public.dsr_save_draft(jsonb_build_object('id', (select v from ids where k = 'r'), 'work_order_id', '30080000-0000-0000-0000-0000000000e1',
  'work_date', '2026-04-01', 'expected_revision', (select v from seen where k = 'rev0')))$$, '42501', null, 'AC-DSR-STALE-006 a sent report is still refused as not editable');
select throws_ok($$select public.dsr_save_draft(jsonb_build_object('id', (select v from ids where k = 'r'), 'work_order_id', '30080000-0000-0000-0000-0000000000e1',
  'work_date', '2026-04-01'))$$, '42501', null, 'AC-DSR-STALE-006 and without a revision, the status guard still wins');

select * from finish();
rollback;
