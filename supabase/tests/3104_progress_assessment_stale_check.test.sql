-- 3104_progress_assessment_stale_check.test.sql — #3797 REQ-01: a progress assessment refuses an older copy.
-- A second person who opened the month before a colleague's save must not erase the colleague's lines.
-- BoQ of c1: e1 10 km @ 50,000 and e2 5 units @ 100,000. Cast: a4 PM (c1's project manager) · a7 PM2 (not c1's).
begin;
create extension if not exists pgtap;
select plan(11);

insert into organizations (id, name) values ('31040000-0000-0000-0000-000000000001', 'PRG Org');
insert into auth.users (id, email) values
  ('31040000-0000-0000-0000-0000000000a4', 'prg-pm@example.com'),
  ('31040000-0000-0000-0000-0000000000a7', 'prg-pm2@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('31040000-0000-0000-0000-0000000000a4', '31040000-0000-0000-0000-000000000001', 'PRG PM', 'prg-pm@example.com', 'Project Manager', 'active'),
  ('31040000-0000-0000-0000-0000000000a7', '31040000-0000-0000-0000-000000000001', 'PRG PM Two', 'prg-pm2@example.com', 'Project Manager', 'active');
insert into projects (id, org_id, name, status, contract_value, tax_treatment, tax_amount, project_manager_id) values
  ('31040000-0000-0000-0000-0000000000c1', '31040000-0000-0000-0000-000000000001', 'PRG Project', 'Ongoing Project', 1000000, 'exclusive', 0, '31040000-0000-0000-0000-0000000000a4');
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) values
  ('31040000-0000-0000-0000-0000000000e1', '31040000-0000-0000-0000-000000000001', '31040000-0000-0000-0000-0000000000c1', 'SURVEY', 'Route survey', 'km', 10, 50000),
  ('31040000-0000-0000-0000-0000000000e2', '31040000-0000-0000-0000-000000000001', '31040000-0000-0000-0000-0000000000c1', 'STATION', 'Station build', 'unit', 5, 100000);

set local role authenticated;
set local request.jwt.claims = '{"sub":"31040000-0000-0000-0000-0000000000a4","role":"authenticated"}';

-- First save of the month: the person opened it with no lines, and none exist.
select lives_ok($$ select public.record_progress_assessment('31040000-0000-0000-0000-0000000000c1', '2026-09-15',
  '[{"boq_item_id":"31040000-0000-0000-0000-0000000000e1","quantity_to_date":4}]'::jsonb, null, '[]'::jsonb) $$,
  'REQ-01 a first save that opened an empty month is accepted');                                              -- 1
-- Person A adds a line: A opened the month with the first line only.
select lives_ok($$ select public.record_progress_assessment('31040000-0000-0000-0000-0000000000c1', '2026-09-15',
  '[{"boq_item_id":"31040000-0000-0000-0000-0000000000e1","quantity_to_date":4},{"boq_item_id":"31040000-0000-0000-0000-0000000000e2","quantity_to_date":1}]'::jsonb, null,
  '[{"boq_item_id":"31040000-0000-0000-0000-0000000000e1","quantity_to_date":4}]'::jsonb) $$,
  'REQ-01 a save of what the person opened is accepted and adds a line');                                      -- 2
-- Person B opened the month before A's save and still holds only the first line.
select throws_ok($$ select public.record_progress_assessment('31040000-0000-0000-0000-0000000000c1', '2026-09-15',
  '[{"boq_item_id":"31040000-0000-0000-0000-0000000000e1","quantity_to_date":5}]'::jsonb, null,
  '[{"boq_item_id":"31040000-0000-0000-0000-0000000000e1","quantity_to_date":4}]'::jsonb) $$,
  '40001', 'PRG_STALE: the quantities of this month changed since they were opened',
  'REQ-01 an older copy is refused with the stale sentence');                                                  -- 3
select is((select string_agg(q.quantity_to_date::text, ',' order by q.quantity_to_date)
             from progress_assessment_quantities q join project_progress_entries e on e.id = q.entry_id
            where e.project_id = '31040000-0000-0000-0000-0000000000c1' and e.month = '2026-09-01'),
  '1.000,4.000', 'REQ-01 the refused save left the first person''s lines in place');                           -- 4
-- A save with the current lines as its opened copy is accepted again.
select lives_ok($$ select public.record_progress_assessment('31040000-0000-0000-0000-0000000000c1', '2026-09-15',
  '[{"boq_item_id":"31040000-0000-0000-0000-0000000000e1","quantity_to_date":5},{"boq_item_id":"31040000-0000-0000-0000-0000000000e2","quantity_to_date":1}]'::jsonb, null,
  '[{"boq_item_id":"31040000-0000-0000-0000-0000000000e2","quantity_to_date":1.0},{"boq_item_id":"31040000-0000-0000-0000-0000000000e1","quantity_to_date":4}]'::jsonb) $$,
  'REQ-01 the opened copy compares as a set, in any order and at any decimal width');                          -- 5
-- A changed quantity (same lines) is also an older copy.
select throws_ok($$ select public.record_progress_assessment('31040000-0000-0000-0000-0000000000c1', '2026-09-15',
  '[{"boq_item_id":"31040000-0000-0000-0000-0000000000e1","quantity_to_date":6}]'::jsonb, null,
  '[{"boq_item_id":"31040000-0000-0000-0000-0000000000e1","quantity_to_date":4},{"boq_item_id":"31040000-0000-0000-0000-0000000000e2","quantity_to_date":1}]'::jsonb) $$,
  '40001', 'PRG_STALE: the quantities of this month changed since they were opened',
  'REQ-01 a copy that holds an old quantity of a line is refused');                                            -- 6
-- An older caller sends no opened copy: the earlier behaviour (the saved list replaces the month) stays.
select lives_ok($$ select public.record_progress_assessment('31040000-0000-0000-0000-0000000000c1', '2026-09-15',
  '[{"boq_item_id":"31040000-0000-0000-0000-0000000000e1","quantity_to_date":2}]'::jsonb) $$,
  'REQ-01 a call without an opened copy is not checked (CLI and assistant callers)');                           -- 7
select is((select count(*)::int from progress_assessment_quantities q join project_progress_entries e on e.id = q.entry_id
            where e.project_id = '31040000-0000-0000-0000-0000000000c1' and e.month = '2026-09-01'), 1,
  'REQ-01 the unchecked call replaced the list, as before');                                                   -- 8
-- The role check still comes first.
set local request.jwt.claims = '{"sub":"31040000-0000-0000-0000-0000000000a7","role":"authenticated"}';
select throws_ok($$ select public.record_progress_assessment('31040000-0000-0000-0000-0000000000c1', '2026-09-15',
  '[{"boq_item_id":"31040000-0000-0000-0000-0000000000e1","quantity_to_date":1}]'::jsonb, null, '[]'::jsonb) $$,
  '42501', null, 'REQ-01 a person who may not record progress is refused before the version is compared');      -- 9
set local request.jwt.claims = '{"sub":"31040000-0000-0000-0000-0000000000a4","role":"authenticated"}';
select throws_ok($$ select public.record_progress_assessment('31040000-0000-0000-0000-0000000000c1', '2026-09-15',
  '[{"boq_item_id":"31040000-0000-0000-0000-0000000000e1","quantity_to_date":1}]'::jsonb, null, '{"a":1}'::jsonb) $$,
  '22023', 'the opened quantities must be a list', 'REQ-01 an opened copy that is not a list is refused');       -- 10
-- Anonymous users cannot call it.
select is((select has_function_privilege('anon', 'public.record_progress_assessment(uuid,date,jsonb,text,jsonb)', 'execute')), false,
  'REQ-01 anon cannot execute the five-argument function');                                                    -- 11

select * from finish();
rollback;
