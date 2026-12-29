-- 3103_site_corrections_and_org_day.test.sql — #3804.
-- REQ-28 a corrected safety day keeps its officer entries (and a new child table cannot be forgotten),
-- REQ-29 a checkpoint late after midnight is reminded and an old one stays silent,
-- REQ-31 the procurement number carries the organisation's day and does not cut at 10,000,
-- REQ-32 one request id stores one toolbox talk.
begin;
create extension if not exists pgtap;
select plan(25);

insert into organizations (id, name, default_currency, default_timezone) values
  ('31030000-0000-0000-0000-0000000000a1', 'S3103 Jakarta', 'USD', 'Asia/Jakarta'),
  ('31030000-0000-0000-0000-0000000000a2', 'S3103 UTC', 'USD', 'UTC');
insert into auth.users (id, email) values
  ('31030000-0000-0000-0000-0000000000b2', 's3103-eng@example.com'),
  ('31030000-0000-0000-0000-0000000000b4', 's3103-pm@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('31030000-0000-0000-0000-0000000000b2', '31030000-0000-0000-0000-0000000000a1', 'S Eng', 's3103-eng@example.com', 'Engineer', 'active'),
  ('31030000-0000-0000-0000-0000000000b4', '31030000-0000-0000-0000-0000000000a1', 'S PM', 's3103-pm@example.com', 'Project Manager', 'active');
insert into projects (id, org_id, name, status, currency, project_manager_id) values
  ('31030000-0000-0000-0000-0000000000c1', '31030000-0000-0000-0000-0000000000a1', 'S P1', 'Ongoing Project', 'USD', '31030000-0000-0000-0000-0000000000b4');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('31030000-0000-0000-0000-0000000000e1', '31030000-0000-0000-0000-0000000000a1', '31030000-0000-0000-0000-0000000000c1', 'WO issued', 'Issued', 1000, 'exclusive', 0);
insert into crews (id, org_id, code, name) values
  ('31030000-0000-0000-0000-000000000c01', '31030000-0000-0000-0000-0000000000a1', 'S3103-A', 'S Crew A');
insert into work_order_crews (org_id, work_order_id, crew_id, valid_from) values
  ('31030000-0000-0000-0000-0000000000a1', '31030000-0000-0000-0000-0000000000e1', '31030000-0000-0000-0000-000000000c01', '2026-01-01');
insert into safety_list_items (org_id, kind, label, position) values
  ('31030000-0000-0000-0000-0000000000a1', 'checklist_item', 'Area barricaded', 1);
create temp table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated;

-- ── REQ-28: a correction keeps the officer entries ────────────────────────────────────────────────
set local role authenticated;
set local request.jwt.claims = '{"sub":"31030000-0000-0000-0000-0000000000b2","role":"authenticated"}';
insert into safety_days (work_order_id, work_date) values ('31030000-0000-0000-0000-0000000000e1', '2026-03-10');
insert into ids select 'd1', id from safety_days where work_date = '2026-03-10';
insert into safety_officer_entries (day_id, body, near_misses, observations)
  select v, 'two near misses', 2, 1 from ids where k = 'd1';
insert into safety_officer_entries (day_id, body, near_misses, observations)
  select v, 'one more near miss', 1, 0 from ids where k = 'd1';
update safety_checklist_answers set answer = 'yes' where day_id = (select v from ids where k = 'd1');
set local request.jwt.claims = '{"sub":"31030000-0000-0000-0000-0000000000b4","role":"authenticated"}';
select lives_ok($$select public.submit_safety_day((select v from ids where k = 'd1'))$$, 'the day is locked');
select is(public.get_safety_summary(null, '2026-03-01')->>'near_misses', '3', 'the month counts three near misses before the correction');
set local request.jwt.claims = '{"sub":"31030000-0000-0000-0000-0000000000b2","role":"authenticated"}';
insert into ids select 'd1v2', public.correct_safety_day((select v from ids where k = 'd1'), 'typo');
select is((select count(*)::int from safety_officer_entries where day_id = (select v from ids where k = 'd1v2')), 2,
  'REQ-28 the correction carries both officer entries');
select is((select sum(near_misses)::int from safety_officer_entries where day_id = (select v from ids where k = 'd1v2')), 3,
  'REQ-28 the correction keeps the near-miss count');
select is((select count(*)::int from safety_officer_entries e where e.day_id = (select v from ids where k = 'd1v2')
            and exists (select 1 from safety_officer_entries o where o.day_id = (select v from ids where k = 'd1')
                         and o.body = e.body and o.author_id = e.author_id and o.observations = e.observations)), 2,
  'REQ-28 text, author and observations are copied unchanged');
set local request.jwt.claims = '{"sub":"31030000-0000-0000-0000-0000000000b4","role":"authenticated"}';
select lives_ok($$select public.submit_safety_day((select v from ids where k = 'd1v2'))$$, 'the correction is locked');
select is(public.get_safety_summary(null, '2026-03-01')->>'near_misses', '3', 'REQ-28 the month still counts three near misses after the correction');

-- ── REQ-28: every child table of a safety day is handled by the correction ───────────────────────────
reset role;
select is((select coalesce(string_agg(c.conrelid::regclass::text, ', ' order by 1), '')
             from pg_constraint c
            where c.contype = 'f' and c.confrelid = 'public.safety_days'::regclass and c.conrelid <> 'public.safety_days'::regclass
              and position(('public.' || (c.conrelid::regclass)::text) in (select prosrc from pg_proc where oid = 'public.correct_safety_day(uuid,text)'::regprocedure)) = 0
              and position(((c.conrelid::regclass)::text) in (select prosrc from pg_proc where oid = 'public.correct_safety_day(uuid,text)'::regprocedure)) = 0),
  '', 'REQ-28 correct_safety_day names every table with a foreign key to safety_days (a new child table must be added there)');

-- ── REQ-29: a checkpoint late after midnight is reminded; a week-old one stays silent ──────────────────
insert into site_checkpoint_templates (org_id, position, name, due_time, grace_minutes) values
  ('31030000-0000-0000-0000-0000000000a1', 1, 'Night rounds', '23:00', 90);
-- the job runs for every organisation, so the rows of this test's own organisation are counted, not the job's total
do $$ begin perform materialise_site_checkpoints('2026-03-03 15:00:00+00'); end $$;
select is((select count(*)::int from site_checkpoints where org_id = '31030000-0000-0000-0000-0000000000a1' and work_date = '2026-03-03'), 1, 'a checkpoint is made a week earlier (due 23:00 on 3 March, Jakarta)');
do $$ begin perform materialise_site_checkpoints('2026-03-10 15:00:00+00'); end $$;
select is((select count(*)::int from site_checkpoints where org_id = '31030000-0000-0000-0000-0000000000a1' and work_date = '2026-03-10'), 1, 'a checkpoint is made for 10 March');
select is(remind_late_site_checkpoints('2026-03-10 16:30:00+00'), 0, 'before the grace time ends nothing is late');
select is(remind_late_site_checkpoints('2026-03-10 17:45:00+00'), 1, 'REQ-29 at 00:45 Jakarta on 11 March the checkpoint of 10 March is reminded');
select is((select count(*)::int from site_checkpoints where org_id = '31030000-0000-0000-0000-0000000000a1' and work_date = '2026-03-10' and late_notified_at is not null), 1, 'the 10 March checkpoint is marked reminded');
select is((select count(*)::int from site_checkpoints where work_date = '2026-03-03' and late_notified_at is null), 1,
  'REQ-29 the week-old checkpoint stays silent');

-- ── REQ-31: the procurement number carries the organisation's day ───────────────────────────────────
select is(next_procurement_doc_number_at('31030000-0000-0000-0000-0000000000a1', 'PO', '2025-12-31 23:00:00+00'),
  'PO-2601010001', 'REQ-31 06:00 on 1 January in Jakarta is the 1st in the number');
select is(next_procurement_doc_number_at('31030000-0000-0000-0000-0000000000a2', 'PO', '2025-12-31 23:00:00+00'),
  'PO-2512310001', 'an organisation in UTC still gets 31 December at that instant');
-- a counter row the old UTC-day function left for the same day carries on, so no number repeats
insert into procurement_doc_counters (org_id, prefix, doc_date, last_seq) values ('31030000-0000-0000-0000-0000000000a1', 'PR', '2026-01-02', 41);
select is(next_procurement_doc_number_at('31030000-0000-0000-0000-0000000000a1', 'PR', '2026-01-02 02:00:00+00'),
  'PR-2601020042', 'REQ-31 an existing counter of that day carries on (no repeat on the deploy day)');
update procurement_doc_counters set last_seq = 9999 where org_id = '31030000-0000-0000-0000-0000000000a1' and prefix = 'PR';
select is(next_procurement_doc_number_at('31030000-0000-0000-0000-0000000000a1', 'PR', '2026-01-02 02:00:00+00'),
  'PR-26010210000', 'the sequence does not cut at 10,000');
select is(next_procurement_doc_number('31030000-0000-0000-0000-0000000000a1', 'PO'),
  'PO-' || to_char(org_today('31030000-0000-0000-0000-0000000000a1'), 'YYMMDD') || '0001', 'the two-argument minter uses the organisation day of now');

-- ── REQ-32: one request id stores one toolbox talk ──────────────────────────────────────────────────
insert into safety_days (org_id, work_order_id, work_date, author_id) values
  ('31030000-0000-0000-0000-0000000000a1', '31030000-0000-0000-0000-0000000000e1', '2026-03-11', '31030000-0000-0000-0000-0000000000b2');
insert into ids select 'd2', id from safety_days where work_date = '2026-03-11';
set local role authenticated;
set local request.jwt.claims = '{"sub":"31030000-0000-0000-0000-0000000000b2","role":"authenticated"}';
insert into ids select 't1', public.safety_save_talk((select v from ids where k = 'd2'), 'Ladders', 'Eng', '2026-03-11 01:00:00+00',
  '[{"visitor_name":"V1"}]'::jsonb, '31030000-0000-0000-0000-00000000f001'::uuid);
insert into ids select 't1b', public.safety_save_talk((select v from ids where k = 'd2'), 'Ladders', 'Eng', '2026-03-11 01:00:00+00',
  '[{"visitor_name":"V1"}]'::jsonb, '31030000-0000-0000-0000-00000000f001'::uuid);
select is((select v from ids where k = 't1b'), (select v from ids where k = 't1'), 'REQ-32 the retry returns the first talk');
select is((select count(*)::int from safety_toolbox_talks where day_id = (select v from ids where k = 'd2')), 1, 'REQ-32 one talk is stored');
select is((select count(*)::int from safety_toolbox_attendees where day_id = (select v from ids where k = 'd2')), 1, 'REQ-32 one attendee row is stored');
insert into ids select 't2', public.safety_save_talk((select v from ids where k = 'd2'), 'Scaffold', 'Eng', '2026-03-11 02:00:00+00', '[{"visitor_name":"V2"}]'::jsonb);
select isnt((select v from ids where k = 't2'), (select v from ids where k = 't1'), 'the old five-argument call still stores a talk');
-- ── REQ-30: the dispatcher reads the organisation's zone, as the service role only ──────────────────────
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select is(public.service_org_timezone('31030000-0000-0000-0000-0000000000a1'), 'Asia/Jakarta', 'REQ-30 the service role reads the zone of the organisation');
select set_config('request.jwt.claims', '{"sub":"31030000-0000-0000-0000-0000000000b2","role":"authenticated"}', true);
select throws_ok($$select public.service_org_timezone('31030000-0000-0000-0000-0000000000a1')$$, '42501', 'service_role_only', 'REQ-30 a signed-in person cannot read it through this function');
select * from finish();
rollback;
