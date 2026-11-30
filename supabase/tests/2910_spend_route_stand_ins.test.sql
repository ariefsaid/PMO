-- 2910_spend_route_stand_ins.test.sql — a manager's stand-in decides purchases and expense claims routed to that manager (#3233).
-- Migration under test: 2910_spend_route_stand_ins.sql.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   2910: return v_ids instead of spend_route_stand_ins(...) (mut:standin_applied) ........ 'SRS-001 ...', 'SRS-002 ...'
--   2910: delete the window line (mut:standin_window) ..................................... 'SRS-005 a lapsed stand-in ...'
--   2910: delete the authority line (mut:standin_rank) .................................... 'SRS-004 an Engineer stand-in ...'
--   2910: delete the requester line (mut:standin_not_requester) ........................... 'SRS-003 a claimant ...' (a purchase also has its own requester line)
--   2910: delete `s.revoked_at is null` ................................................... 'SRS-006 a revoked stand-in ...'
--   2910: `s.delegator_id = any (p_ids)` -> `true` ........................................ 'SRS-007 one hop ...'
--   (SRS-009 is held twice: the org line and the caller's row access on stand-ins and profiles; neither alone turns it red)
--   2910: drop `, null::uuid` in get_expense_claim_approval_routes ......................... 'SRS-008 the claim screen ...'
begin;
create extension if not exists pgtap;
select plan(19);

insert into organizations (id, name, default_currency) values
  ('28760000-0000-0000-0000-00000000000a', 'Stand-in Org', 'IDR'),
  ('28760000-0000-0000-0000-00000000000b', 'Other Org', 'IDR');
insert into auth.users (id, email) values
  ('28760000-0000-0000-0000-0000000000a0', 'srs-admin@example.com'), ('28760000-0000-0000-0000-0000000000a1', 'srs-pm1@example.com'),
  ('28760000-0000-0000-0000-0000000000a2', 'srs-pm2@example.com'), ('28760000-0000-0000-0000-0000000000a3', 'srs-pm3@example.com'),
  ('28760000-0000-0000-0000-0000000000a4', 'srs-pm4@example.com'), ('28760000-0000-0000-0000-0000000000a5', 'srs-eng@example.com'),
  ('28760000-0000-0000-0000-0000000000a6', 'srs-pm6@example.com'), ('28760000-0000-0000-0000-0000000000a7', 'srs-pm7@example.com'),
  ('28760000-0000-0000-0000-0000000000a8', 'srs-pm8@example.com'), ('28760000-0000-0000-0000-0000000000b1', 'srs-pm-b@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('28760000-0000-0000-0000-0000000000a0', '28760000-0000-0000-0000-00000000000a', 'SRS Admin', 'srs-admin@example.com', 'Admin', 'active'),
  ('28760000-0000-0000-0000-0000000000a1', '28760000-0000-0000-0000-00000000000a', 'SRS Manager Away', 'srs-pm1@example.com', 'Project Manager', 'active'),
  ('28760000-0000-0000-0000-0000000000a2', '28760000-0000-0000-0000-00000000000a', 'SRS Manager Stand-in', 'srs-pm2@example.com', 'Project Manager', 'active'),
  ('28760000-0000-0000-0000-0000000000a3', '28760000-0000-0000-0000-00000000000a', 'SRS Requester', 'srs-pm3@example.com', 'Project Manager', 'active'),
  ('28760000-0000-0000-0000-0000000000a4', '28760000-0000-0000-0000-00000000000a', 'SRS Second Hop', 'srs-pm4@example.com', 'Project Manager', 'active'),
  ('28760000-0000-0000-0000-0000000000a5', '28760000-0000-0000-0000-00000000000a', 'SRS Engineer', 'srs-eng@example.com', 'Engineer', 'active'),
  ('28760000-0000-0000-0000-0000000000a6', '28760000-0000-0000-0000-00000000000a', 'SRS Lapsed', 'srs-pm6@example.com', 'Project Manager', 'active'),
  ('28760000-0000-0000-0000-0000000000a7', '28760000-0000-0000-0000-00000000000a', 'SRS Revoked', 'srs-pm7@example.com', 'Project Manager', 'active'),
  ('28760000-0000-0000-0000-0000000000a8', '28760000-0000-0000-0000-00000000000a', 'SRS Disabled', 'srs-pm8@example.com', 'Project Manager', 'disabled'),
  ('28760000-0000-0000-0000-0000000000b1', '28760000-0000-0000-0000-00000000000b', 'SRS Other Org', 'srs-pm-b@example.com', 'Project Manager', 'active');
insert into projects (id, org_id, name, status) values
  ('28760000-0000-0000-0000-000000000101', '28760000-0000-0000-0000-00000000000a', 'SRS Project', 'Ongoing Project');
-- The project's named approver is the manager away; no senior set (so the route is 'project').
insert into spend_approvers (org_id, project_id, profile_id) values
  ('28760000-0000-0000-0000-00000000000a', '28760000-0000-0000-0000-000000000101', '28760000-0000-0000-0000-0000000000a1');
insert into procurements (id, org_id, title, project_id, requested_by_id, status, total_value, budget_category, currency) values
  ('28760000-0000-0000-0000-000000000401', '28760000-0000-0000-0000-00000000000a', 'SRS purchase', '28760000-0000-0000-0000-000000000101', '28760000-0000-0000-0000-0000000000a3', 'Requested', 400, 'Materials', 'IDR'),
  ('28760000-0000-0000-0000-000000000402', '28760000-0000-0000-0000-00000000000a', 'SRS own purchase', '28760000-0000-0000-0000-000000000101', '28760000-0000-0000-0000-0000000000a3', 'Requested', 400, 'Materials', 'IDR');
set local session_replication_role = replica;
insert into expense_claims (id, org_id, kind, claimant_id, title, amount, currency, status, claim_number, project_id, budget_category, submitted_at) values
  ('28760000-0000-0000-0000-000000000501', '28760000-0000-0000-0000-00000000000a', 'claim', '28760000-0000-0000-0000-0000000000a3', 'SRS claim', 300, 'IDR', 'Submitted', 'EXP-28760001',
   '28760000-0000-0000-0000-000000000101', 'Materials', now());
set local session_replication_role = origin;

create or replace function pg_temp._as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp._as(uuid) to authenticated;
create or replace function pg_temp.route_ids(p_proc uuid) returns uuid[] language sql as $$
  select r.approver_ids from public.procurements p
   cross join lateral public.spend_approval_route(p.org_id, p.project_id, p.budget_category, p.total_value, p.currency,
                                                  p.requested_by_id, auth.uid(), null, p.id) r
   where p.id = p_proc
$$;
grant execute on function pg_temp.route_ids(uuid) to authenticated;
create temp table srs_day as select public.org_today('28760000-0000-0000-0000-00000000000a') as t;
grant select on srs_day to authenticated;
set local role authenticated;

select pg_temp._as('28760000-0000-0000-0000-0000000000a0');
select is(pg_temp.route_ids('28760000-0000-0000-0000-000000000401'), array['28760000-0000-0000-0000-0000000000a1']::uuid[],
  'SRS-000 with no stand-in the purchase goes to the named manager alone');
-- The manager away names a manager stand-in for today.
select pg_temp._as('28760000-0000-0000-0000-0000000000a1');
select lives_ok($$select public.mrq_set_stand_in('28760000-0000-0000-0000-0000000000a1', '28760000-0000-0000-0000-0000000000a2',
                  (select t from srs_day), (select t from srs_day) + 3)$$,
  'SRS-001 the manager away names a stand-in');
select pg_temp._as('28760000-0000-0000-0000-0000000000a2');
select is(pg_temp.route_ids('28760000-0000-0000-0000-000000000401'),
  array['28760000-0000-0000-0000-0000000000a1', '28760000-0000-0000-0000-0000000000a2']::uuid[],
  'SRS-001 the stand-in is named on the route beside the manager away');
select ok(exists (select 1 from public.get_procurement_approval_routes(array['28760000-0000-0000-0000-000000000401']::uuid[]) r,
                  jsonb_array_elements(r.approvers) a where a->>'id' = '28760000-0000-0000-0000-0000000000a2'),
  'SRS-001 the purchase screen names the stand-in as an approver');

-- Unrelated stand-in rows that must add nobody (written directly: the set action refuses an ended range).
reset role;
insert into approval_stand_ins (org_id, delegator_id, stand_in_id, starts_on, ends_on, created_by, revoked_at) values
  ('28760000-0000-0000-0000-00000000000a', '28760000-0000-0000-0000-0000000000a1', '28760000-0000-0000-0000-0000000000a3', (select t from srs_day) - 1, (select t from srs_day) + 3, '28760000-0000-0000-0000-0000000000a0', null),
  ('28760000-0000-0000-0000-00000000000a', '28760000-0000-0000-0000-0000000000a1', '28760000-0000-0000-0000-0000000000a5', (select t from srs_day) - 1, (select t from srs_day) + 3, '28760000-0000-0000-0000-0000000000a0', null),
  ('28760000-0000-0000-0000-00000000000a', '28760000-0000-0000-0000-0000000000a1', '28760000-0000-0000-0000-0000000000a6', (select t from srs_day) - 10, (select t from srs_day) - 5, '28760000-0000-0000-0000-0000000000a0', null),
  ('28760000-0000-0000-0000-00000000000a', '28760000-0000-0000-0000-0000000000a1', '28760000-0000-0000-0000-0000000000a7', (select t from srs_day) - 1, (select t from srs_day) + 3, '28760000-0000-0000-0000-0000000000a0', now()),
  ('28760000-0000-0000-0000-00000000000a', '28760000-0000-0000-0000-0000000000a1', '28760000-0000-0000-0000-0000000000a8', (select t from srs_day) - 1, (select t from srs_day) + 3, '28760000-0000-0000-0000-0000000000a0', null),
  ('28760000-0000-0000-0000-00000000000a', '28760000-0000-0000-0000-0000000000a2', '28760000-0000-0000-0000-0000000000a4', (select t from srs_day) - 1, (select t from srs_day) + 3, '28760000-0000-0000-0000-0000000000a0', null);
set local role authenticated;
select pg_temp._as('28760000-0000-0000-0000-0000000000a0');
create temp table ids_now as select unnest(pg_temp.route_ids('28760000-0000-0000-0000-000000000401')) as id;
select is((select array_agg(id order by id) from ids_now),
  array['28760000-0000-0000-0000-0000000000a1', '28760000-0000-0000-0000-0000000000a2']::uuid[],
  'SRS-002 only the in-window manager stand-in is added');
select ok(not exists (select 1 from ids_now where id = '28760000-0000-0000-0000-0000000000a3'),
  'SRS-003 a stand-in who raised the purchase is never named on it (no self-approval)');
select ok(not exists (select 1 from ids_now where id = '28760000-0000-0000-0000-0000000000a5'),
  'SRS-004 an Engineer stand-in is not named: a stand-in needs the access level that decides spend');
select ok(not exists (select 1 from ids_now where id = '28760000-0000-0000-0000-0000000000a6'),
  'SRS-005 a lapsed stand-in is not named');
select ok(not exists (select 1 from ids_now where id = '28760000-0000-0000-0000-0000000000a7'),
  'SRS-006 a revoked stand-in is not named');
select ok(not exists (select 1 from ids_now where id = '28760000-0000-0000-0000-0000000000a8'),
  'SRS-006 a disabled stand-in is not named');
select ok(not exists (select 1 from ids_now where id = '28760000-0000-0000-0000-0000000000a4'),
  'SRS-007 one hop: the stand-in''s own stand-in is not named');

-- Decisions.
select pg_temp._as('28760000-0000-0000-0000-0000000000a3');
select throws_ok($$select transition_procurement('28760000-0000-0000-0000-000000000402', 'Approved')$$, '42501', null,
  'SRS-003 the requester, though a stand-in of the approver, cannot approve their own purchase');
select pg_temp._as('28760000-0000-0000-0000-0000000000a4');
select throws_ok($$select transition_procurement('28760000-0000-0000-0000-000000000401', 'Approved')$$, '42501', null,
  'SRS-007 the second hop cannot approve');
select pg_temp._as('28760000-0000-0000-0000-0000000000b1');
select throws_ok($$select transition_procurement('28760000-0000-0000-0000-000000000401', 'Approved')$$, '42501', null,
  'SRS-009 a manager of another organisation cannot decide the purchase');
select is(public.spend_route_stand_ins('28760000-0000-0000-0000-00000000000a', 'project', array['28760000-0000-0000-0000-0000000000a1']::uuid[], null, null),
  array['28760000-0000-0000-0000-0000000000a1']::uuid[],
  'SRS-009 another organisation''s caller learns no stand-in of this organisation');
select pg_temp._as('28760000-0000-0000-0000-0000000000a2');
select lives_ok($$select transition_procurement('28760000-0000-0000-0000-000000000401', 'Approved')$$,
  'SRS-001 the stand-in approves the purchase routed to the manager away');
select ok(exists (select 1 from public.get_expense_claim_approval_routes(array['28760000-0000-0000-0000-000000000501']::uuid[]) r,
                  jsonb_array_elements(r.approvers) a where a->>'id' = '28760000-0000-0000-0000-0000000000a2'),
  'SRS-008 the claim screen names the stand-in as an approver');
select ok(not exists (select 1 from public.get_expense_claim_approval_routes(array['28760000-0000-0000-0000-000000000501']::uuid[]) r,
                  jsonb_array_elements(r.approvers) a where a->>'id' = '28760000-0000-0000-0000-0000000000a3'),
  'SRS-003 a claimant who is also a stand-in of the approver is never named on their own claim');
select lives_ok($$select transition_expense_claim('28760000-0000-0000-0000-000000000501', 'Approved')$$,
  'SRS-008 the stand-in approves the expense claim routed to the manager away');

select * from finish();
rollback;
