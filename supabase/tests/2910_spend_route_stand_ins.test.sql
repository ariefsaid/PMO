-- 2910_spend_route_stand_ins.test.sql — a project manager's stand-in, marked for spending, decides the spending routed to that
-- manager (#3233; OD-SCOPE-3 amendment, Director 30 Nov 2026). Migration under test: 2910_spend_route_stand_ins.sql.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   v_ids union -> skip the union (mut:standin_applied) .................................... 'SRS-001 the stand-in is named ...'
--   delete `and s.covers_spending` (mut:standin_flag) ...................................... 'SRS-010 ...'
--   `p_route = 'project'` -> `true` (mut:standin_routes) ................................... 'SRS-014 ...', 'SRS-016 ...' (SRS-013 is also held by the within line)
--   `p_reason = 'within_budget'` -> `true` (mut:standin_within) ............................ 'SRS-012 ...'
--   delete the tiers line (mut:standin_no_tiers) ........................................... 'SRS-011 ...'
--   pass v_route instead of r.route to spend_route_stand_ins ............................... 'SRS-014 ...'
--   delete the manager line (mut:standin_manager) .......................................... 'SRS-015 ...'
--   drop `j.deputy_manager_id` from the manager line ....................................... 'SRS-015 the deputy ...'
--   delete the window line (mut:standin_window) ............................................ 'SRS-005 ...'
--   delete the authority line (mut:standin_rank) ........................................... 'SRS-004 ...'
--   delete the requester line (mut:standin_not_requester) .................................. 'SRS-003 ...'
--   delete the purchase-requester line (mut:standin_not_purchase_requester) ................ 'SRS-017 ...'
--   delete `and d.status = 'active'` (mut:standin_delegator_active) ........................ 'SRS-018 ...'
--   delete `s.revoked_at is null` .......................................................... 'SRS-006 a revoked ...'
--   delete `s.delegator_id = any (p_ids)` .................................................. 'SRS-007 the project''s manager ...' (a stand-in's stand-in is also held by the manager line)
--   drop an `'acting_for'` line in a decision ............................................... 'SRS-020 ...' to 'SRS-024 ...'
--   set_stand_in_covers_spending: delete the who check (mut:mark_who) ...................... 'SRS-030 ...'
--   set_stand_in_covers_spending: delete the rank check (mut:mark_rank) .................... 'SRS-031 ...'
--   set_stand_in_covers_spending: delete the audit line (mut:mark_audit) ................... 'SRS-032 ...'
--   drop `spend_route_stood_for` on a screen ................................................ 'SRS-008 ...', 'SRS-009 ...'
--   delete the purchase-requester delegator line (mut:delegator_not_purchase_requester) ..... 'SRS-041 ...'
--   (the delegator-is-requester line is also held by `s.delegator_id = any (p_ids)`: the requester is never on the base list)
--   delete the budget-setter block (mut:delegator_not_budget_setter) ....................... 'SRS-040 ...'
--   delete the stood-for arm of procurement_amount_approver (mut:payer_stood_for) ......... 'SRS-042 ...'
--   delete the claim stood-for payer check (mut:claim_payer_stood_for) ..................... 'SRS-043 ...'
--   delete the deputy stand-in arm of actor_money_projects (mut:pm_scope_deputy_standin) ... 'SRS-044 ...'
--   `or public.role_rank(...)` arm -> `or true` (mut:standin_rank_now) ..................... 'SRS-035 ... no longer named'
--   (SRS-019 is held twice: the org line and the caller's row access on stand-ins and profiles; neither alone turns it red)
begin;
create extension if not exists pgtap;
select plan(58);

insert into organizations (id, name, default_currency) values
  ('28760000-0000-0000-0000-00000000000a', 'Stand-in Org', 'IDR'),
  ('28760000-0000-0000-0000-00000000000b', 'Other Org', 'IDR');
insert into auth.users (id, email)
select ('28760000-0000-0000-0000-0000000000' || k)::uuid, 'srs-' || k || '@example.com'
  from unnest(array['a0','a1','a2','a3','a4','a5','a6','a7','a8','a9','aa','ab','ac','ad','ae','af','b1']) k;
insert into profiles (id, org_id, full_name, email, role, status)
select ('28760000-0000-0000-0000-0000000000' || k)::uuid,
       case when k = 'b1' then '28760000-0000-0000-0000-00000000000b' else '28760000-0000-0000-0000-00000000000a' end::uuid,
       n, 'srs-' || k || '@example.com', r::user_role, s::profile_status
  from (values ('a0', 'SRS Admin', 'Admin', 'active'), ('a1', 'SRS Manager Away', 'Project Manager', 'active'),
               ('a2', 'SRS Manager Stand-in', 'Project Manager', 'active'), ('a3', 'SRS Requester', 'Project Manager', 'active'),
               ('a4', 'SRS Second Hop', 'Project Manager', 'active'), ('a5', 'SRS Engineer', 'Engineer', 'active'),
               ('a6', 'SRS Lapsed', 'Project Manager', 'active'), ('a7', 'SRS Revoked', 'Project Manager', 'active'),
               ('a8', 'SRS Disabled', 'Project Manager', 'disabled'), ('a9', 'SRS Deputy', 'Project Manager', 'active'),
               ('aa', 'SRS Deputy Stand-in', 'Project Manager', 'active'), ('ab', 'SRS Other Approver', 'Project Manager', 'active'),
               ('ac', 'SRS Other Stand-in', 'Project Manager', 'active'), ('ad', 'SRS Purchase Requester', 'Project Manager', 'active'),
               ('ae', 'SRS Disabled Manager', 'Project Manager', 'disabled'), ('af', 'SRS Executive', 'Executive', 'active'),
               ('b1', 'SRS Other Org', 'Project Manager', 'active')) v(k, n, r, s);
-- P: the manager away and a deputy; Q: a disabled manager; R: only a disabled named approver (Admin-only on dev, the default
-- fills it); S: no named approver (flat).
insert into projects (id, org_id, name, status, project_manager_id, deputy_manager_id) values
  ('28760000-0000-0000-0000-000000000101', '28760000-0000-0000-0000-00000000000a', 'SRS Project P', 'Ongoing Project', '28760000-0000-0000-0000-0000000000a1', '28760000-0000-0000-0000-0000000000a9'),
  ('28760000-0000-0000-0000-000000000102', '28760000-0000-0000-0000-00000000000a', 'SRS Project Q', 'Ongoing Project', '28760000-0000-0000-0000-0000000000ae', null),
  ('28760000-0000-0000-0000-000000000103', '28760000-0000-0000-0000-00000000000a', 'SRS Project R', 'Ongoing Project', '28760000-0000-0000-0000-0000000000a1', null),
  ('28760000-0000-0000-0000-000000000104', '28760000-0000-0000-0000-00000000000a', 'SRS Project S', 'Ongoing Project', '28760000-0000-0000-0000-0000000000a1', null);
insert into budget_versions (id, org_id, project_id, name, version, status, created_by)
select ('28760000-0000-0000-0000-00000000020' || x)::uuid, '28760000-0000-0000-0000-00000000000a',
       ('28760000-0000-0000-0000-00000000010' || x)::uuid, 'v1', 1, 'Draft', null from unnest(array['1','3','4']) x;
insert into budget_line_items (org_id, budget_version_id, category, budgeted_amount)
select '28760000-0000-0000-0000-00000000000a', ('28760000-0000-0000-0000-00000000020' || x)::uuid, 'Materials', 100000
  from unnest(array['1','3','4']) x;
update budget_versions set status = 'Active' where org_id = '28760000-0000-0000-0000-00000000000a';
insert into spend_approvers (org_id, project_id, profile_id) values
  ('28760000-0000-0000-0000-00000000000a', '28760000-0000-0000-0000-000000000101', '28760000-0000-0000-0000-0000000000a1'),
  ('28760000-0000-0000-0000-00000000000a', '28760000-0000-0000-0000-000000000101', '28760000-0000-0000-0000-0000000000a9'),
  ('28760000-0000-0000-0000-00000000000a', '28760000-0000-0000-0000-000000000101', '28760000-0000-0000-0000-0000000000ab'),
  ('28760000-0000-0000-0000-00000000000a', '28760000-0000-0000-0000-000000000103', '28760000-0000-0000-0000-0000000000a8');
set local session_replication_role = replica;
insert into procurements (id, org_id, title, project_id, requested_by_id, status, total_value, approved_total_value, budget_category, currency) values
  ('28760000-0000-0000-0000-000000000401', '28760000-0000-0000-0000-00000000000a', 'SRS purchase', '28760000-0000-0000-0000-000000000101', '28760000-0000-0000-0000-0000000000a3', 'Requested', 400, null, 'Materials', 'IDR'),
  ('28760000-0000-0000-0000-000000000402', '28760000-0000-0000-0000-00000000000a', 'SRS own purchase', '28760000-0000-0000-0000-000000000101', '28760000-0000-0000-0000-0000000000a3', 'Requested', 400, null, 'Materials', 'IDR'),
  ('28760000-0000-0000-0000-000000000403', '28760000-0000-0000-0000-00000000000a', 'SRS over budget', '28760000-0000-0000-0000-000000000101', '28760000-0000-0000-0000-0000000000a3', 'Requested', 500000, null, 'Materials', 'IDR'),
  ('28760000-0000-0000-0000-000000000404', '28760000-0000-0000-0000-00000000000a', 'SRS raised by another', '28760000-0000-0000-0000-000000000101', '28760000-0000-0000-0000-0000000000ad', 'Requested', 400, null, 'Materials', 'IDR'),
  ('28760000-0000-0000-0000-000000000405', '28760000-0000-0000-0000-00000000000a', 'SRS default-filled', '28760000-0000-0000-0000-000000000103', '28760000-0000-0000-0000-0000000000a3', 'Requested', 400, null, 'Materials', 'IDR'),
  ('28760000-0000-0000-0000-000000000406', '28760000-0000-0000-0000-00000000000a', 'SRS flat', '28760000-0000-0000-0000-000000000104', '28760000-0000-0000-0000-0000000000a3', 'Requested', 400, null, 'Materials', 'IDR'),
  ('28760000-0000-0000-0000-000000000407', '28760000-0000-0000-0000-00000000000a', 'SRS ordered', '28760000-0000-0000-0000-000000000101', '28760000-0000-0000-0000-0000000000ad', 'Ordered', 400, 400, 'Materials', 'IDR'),
  ('28760000-0000-0000-0000-000000000408', '28760000-0000-0000-0000-00000000000a', 'SRS billed', '28760000-0000-0000-0000-000000000101', '28760000-0000-0000-0000-0000000000a3', 'Vendor Invoiced', 400, 400, 'Materials', 'IDR'),
  ('28760000-0000-0000-0000-000000000409', '28760000-0000-0000-0000-00000000000a', 'SRS own right', '28760000-0000-0000-0000-000000000101', '28760000-0000-0000-0000-0000000000a3', 'Requested', 400, null, 'Materials', 'IDR'),
  ('28760000-0000-0000-0000-000000000410', '28760000-0000-0000-0000-00000000000a', 'SRS raised by the deputy', '28760000-0000-0000-0000-000000000101', '28760000-0000-0000-0000-0000000000a9', 'Requested', 400, null, 'Materials', 'IDR');
insert into purchase_orders (id, org_id, procurement_id, status, currency) values
  ('28760000-0000-0000-0000-000000000601', '28760000-0000-0000-0000-00000000000a', '28760000-0000-0000-0000-000000000407', 'Issued', 'IDR');
insert into po_variations (id, org_id, po_id, procurement_id, project_id, number, origin, status, reason, amount, requested_by) values
  ('28760000-0000-0000-0000-000000000701', '28760000-0000-0000-0000-00000000000a', '28760000-0000-0000-0000-000000000601', '28760000-0000-0000-0000-000000000407',
   '28760000-0000-0000-0000-000000000101', 'VAR-SRS-1', 'pre_work', 'Requested', 'More fenders', 100, '28760000-0000-0000-0000-0000000000a3');
insert into expense_claims (id, org_id, kind, claimant_id, title, amount, currency, status, claim_number, project_id, budget_category, submitted_at) values
  ('28760000-0000-0000-0000-000000000501', '28760000-0000-0000-0000-00000000000a', 'claim', '28760000-0000-0000-0000-0000000000a3', 'SRS claim', 300, 'IDR', 'Submitted', 'EXP-28760001',
   '28760000-0000-0000-0000-000000000101', 'Materials', now());
insert into imprest_floats (id, org_id, project_id, custodian_id, float_amount, currency, created_by) values
  ('28760000-0000-0000-0000-000000000801', '28760000-0000-0000-0000-00000000000a', '28760000-0000-0000-0000-000000000101',
   '28760000-0000-0000-0000-0000000000a5', 1000, 'IDR', '28760000-0000-0000-0000-0000000000a0');
insert into imprest_plans (id, org_id, float_id, month, status, total, author_id, submitted_at) values
  ('28760000-0000-0000-0000-000000000802', '28760000-0000-0000-0000-00000000000a', '28760000-0000-0000-0000-000000000801',
   date_trunc('month', now())::date, 'Submitted', 200, '28760000-0000-0000-0000-0000000000a3', now());
insert into imprest_plan_lines (org_id, plan_id, budget_category, planned_amount) values
  ('28760000-0000-0000-0000-00000000000a', '28760000-0000-0000-0000-000000000802', 'Materials', 200);
set local session_replication_role = origin;

create or replace function pg_temp._as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp._as(uuid) to authenticated;
create or replace function pg_temp.route(p_proc uuid, p_requester uuid default null) returns table (route text, ids uuid[]) language sql as $$
  select r.route, r.approver_ids from public.procurements p
   cross join lateral public.spend_approval_route(p.org_id, p.project_id, p.budget_category, p.total_value, p.currency,
                                                  coalesce(p_requester, p.requested_by_id), auth.uid(), null, p.id) r
   where p.id = p_proc
$$;
grant execute on function pg_temp.route(uuid, uuid) to authenticated;
create or replace function pg_temp.has(p_proc uuid, p_who text, p_requester uuid default null) returns boolean language sql as $$
  select ('28760000-0000-0000-0000-0000000000' || p_who)::uuid = any (coalesce((select ids from pg_temp.route(p_proc, p_requester)), '{}'::uuid[]))
$$;
grant execute on function pg_temp.has(uuid, text, uuid) to authenticated;
create temp table srs_day as select public.org_today('28760000-0000-0000-0000-00000000000a') as t;
grant select on srs_day to authenticated;
set local role authenticated;

select pg_temp._as('28760000-0000-0000-0000-0000000000a0');
select is((select ids from pg_temp.route('28760000-0000-0000-0000-000000000401')),
  array['28760000-0000-0000-0000-0000000000a1', '28760000-0000-0000-0000-0000000000a9', '28760000-0000-0000-0000-0000000000ab']::uuid[],
  'SRS-000 with no stand-in the purchase goes to the project''s named approvers alone');

-- The manager away names a stand-in (the material-request action): not marked for spending, it decides no spending.
select pg_temp._as('28760000-0000-0000-0000-0000000000a1');
select lives_ok($$select public.mrq_set_stand_in('28760000-0000-0000-0000-0000000000a1', '28760000-0000-0000-0000-0000000000a2',
                  (select t from srs_day), (select t from srs_day) + 3)$$,
  'SRS-010 the manager away names a stand-in');
select pg_temp._as('28760000-0000-0000-0000-0000000000a2');
select ok(not pg_temp.has('28760000-0000-0000-0000-000000000401', 'a2'),
  'SRS-010 a stand-in not marked for spending is not named on a purchase (existing stand-ins gain nothing)');
select throws_ok($$select public.set_stand_in_covers_spending((select id from approval_stand_ins where stand_in_id = '28760000-0000-0000-0000-0000000000a2'), true)$$,
  '42501', null, 'SRS-030 the stand-in cannot mark themselves for spending');
select pg_temp._as('28760000-0000-0000-0000-0000000000a1');
select lives_ok($$select public.set_stand_in_covers_spending((select id from approval_stand_ins where stand_in_id = '28760000-0000-0000-0000-0000000000a2'), true)$$,
  'SRS-030 the manager away marks their stand-in for spending');
select pg_temp._as('28760000-0000-0000-0000-0000000000a2');
select ok(pg_temp.has('28760000-0000-0000-0000-000000000401', 'a2'),
  'SRS-001 the stand-in is named on the route beside the manager away');
select is((select a->>'for_name' from public.get_procurement_approval_routes(array['28760000-0000-0000-0000-000000000401']::uuid[]) r,
                  jsonb_array_elements(r.approvers) a where a->>'id' = '28760000-0000-0000-0000-0000000000a2'),
  'SRS Manager Away', 'SRS-008 the purchase screen names the stand-in "for" the manager away');

-- Other stand-in rows, all marked for spending (written directly: the set action refuses an ended range).
reset role;
select is((select count(*)::int from audit_events where action = 'approval_stand_in.covers_spending_set'
            and actor_id = '28760000-0000-0000-0000-0000000000a1' and detail->>'covers_spending' = 'true'), 1,
  'SRS-032 marking a stand-in for spending is audited');
insert into approval_stand_ins (org_id, delegator_id, stand_in_id, starts_on, ends_on, created_by, revoked_at, covers_spending)
select '28760000-0000-0000-0000-00000000000a', ('28760000-0000-0000-0000-0000000000' || d)::uuid, ('28760000-0000-0000-0000-0000000000' || s)::uuid,
       (select t from srs_day) + f, (select t from srs_day) + e, '28760000-0000-0000-0000-0000000000a0', case when rv then now() end, true
  from (values ('a1', 'a3', -1, 3, false), ('a1', 'a5', -1, 3, false), ('a1', 'a6', -10, -5, false), ('a1', 'a7', -1, 3, true),
               ('a1', 'a8', -1, 3, false), ('a2', 'a4', -1, 3, false), ('a9', 'aa', -1, 3, false), ('ab', 'ac', -1, 3, false),
               ('a1', 'ad', -1, 3, false), ('ae', 'a2', -1, 3, false)) v(d, s, f, e, rv);
insert into approval_stand_ins (org_id, delegator_id, stand_in_id, starts_on, ends_on, created_by)
values ('28760000-0000-0000-0000-00000000000a', '28760000-0000-0000-0000-0000000000a1', '28760000-0000-0000-0000-0000000000af',
        (select t from srs_day), (select t from srs_day) + 3, '28760000-0000-0000-0000-0000000000a1');
set local role authenticated;
select pg_temp._as('28760000-0000-0000-0000-0000000000a0');
select is((select ids from pg_temp.route('28760000-0000-0000-0000-000000000401')),
  array['28760000-0000-0000-0000-0000000000a1', '28760000-0000-0000-0000-0000000000a2', '28760000-0000-0000-0000-0000000000a9',
        '28760000-0000-0000-0000-0000000000aa', '28760000-0000-0000-0000-0000000000ab', '28760000-0000-0000-0000-0000000000ad']::uuid[],
  'SRS-002 within budget: the manager''s and the deputy''s marked, in-window stand-ins are added, nobody else');
select ok(not pg_temp.has('28760000-0000-0000-0000-000000000401', 'a3'), 'SRS-003 a stand-in who raised the purchase is never named on it');
select ok(not pg_temp.has('28760000-0000-0000-0000-000000000401', 'a5'), 'SRS-004 an Engineer stand-in is not named: a stand-in needs the access level that decides spend');
select ok(not pg_temp.has('28760000-0000-0000-0000-000000000401', 'a6'), 'SRS-005 a lapsed stand-in is not named');
select ok(not pg_temp.has('28760000-0000-0000-0000-000000000401', 'a7'), 'SRS-006 a revoked stand-in is not named');
select ok(not pg_temp.has('28760000-0000-0000-0000-000000000401', 'a8'), 'SRS-006 a disabled stand-in is not named');
select ok(not pg_temp.has('28760000-0000-0000-0000-000000000401', 'a4'), 'SRS-007 one hop: the stand-in''s own stand-in is not named');
select ok(not pg_temp.has('28760000-0000-0000-0000-000000000401', 'ac'),
  'SRS-015 a named approver who is not the project''s manager or deputy brings no stand-in');
select ok(pg_temp.has('28760000-0000-0000-0000-000000000401', 'aa'), 'SRS-015 the deputy''s marked stand-in is named');
select ok(not pg_temp.has('28760000-0000-0000-0000-000000000401', 'af'), 'SRS-010 the unmarked Executive stand-in is not named');

-- Never on a tiered, over-budget, default-filled (Admin-only on dev) or flat route.
reset role;
insert into spend_approval_settings (org_id, tiers_enabled) values ('28760000-0000-0000-0000-00000000000a', true);
set local role authenticated;
select is((select array[(select route from pg_temp.route('28760000-0000-0000-0000-000000000401')), pg_temp.has('28760000-0000-0000-0000-000000000401', 'a2')::text]),
  array['project', 'false'], 'SRS-011 with amount tiers on the project route takes no stand-in');
reset role;
delete from spend_approval_settings where org_id = '28760000-0000-0000-0000-00000000000a';
set local role authenticated;
select is((select array[(select route from pg_temp.route('28760000-0000-0000-0000-000000000403')), pg_temp.has('28760000-0000-0000-0000-000000000403', 'a1')::text,
                        pg_temp.has('28760000-0000-0000-0000-000000000403', 'a2')::text]),
  array['project', 'true', 'false'], 'SRS-012 an over-budget purchase routed to the manager takes no stand-in');
select is((select array[(select route from pg_temp.route('28760000-0000-0000-0000-000000000405')), pg_temp.has('28760000-0000-0000-0000-000000000405', 'a1')::text,
                        pg_temp.has('28760000-0000-0000-0000-000000000405', 'a2')::text]),
  array['project', 'true', 'false'], 'SRS-014 a route the default approver fills where dev would need an Admin takes no stand-in');
select is((select array[(select route from pg_temp.route('28760000-0000-0000-0000-000000000406')), pg_temp.has('28760000-0000-0000-0000-000000000406', 'a1')::text,
                        pg_temp.has('28760000-0000-0000-0000-000000000406', 'a2')::text]),
  array['flat', 'true', 'false'], 'SRS-016 a flat route names no stand-in');
-- The purchase's own requester (ad) is never named on a variation or top-up raised by someone else (a3)...
select ok(not pg_temp.has('28760000-0000-0000-0000-000000000404', 'ad', '28760000-0000-0000-0000-0000000000a3'),
  'SRS-017 the purchase''s own requester, a stand-in of the manager, is not named on a decision raised by another');
select ok(pg_temp.has('28760000-0000-0000-0000-000000000401', 'ad'), 'SRS-017 control: the same stand-in is named on a purchase they did not raise');
-- A manager who is not named on the route brings no stand-in (one hop: only the named approvers' own stand-ins).
select is(public.spend_route_stand_ins('28760000-0000-0000-0000-00000000000a', '28760000-0000-0000-0000-000000000101', 'project', 'within_budget',
            array['28760000-0000-0000-0000-0000000000ab']::uuid[], null, null), '[]'::jsonb,
  'SRS-007 the project''s manager, when not named on the route, brings no stand-in');
-- ...and a disabled manager's stand-in row adds nobody.
select is(public.spend_route_stand_ins('28760000-0000-0000-0000-00000000000a', '28760000-0000-0000-0000-000000000102', 'project', 'within_budget',
            array['28760000-0000-0000-0000-0000000000ae']::uuid[], null, null), '[]'::jsonb,
  'SRS-018 a disabled manager''s stand-in is not named');

-- Decisions.
select pg_temp._as('28760000-0000-0000-0000-0000000000a3');
select throws_ok($$select transition_procurement('28760000-0000-0000-0000-000000000402', 'Approved')$$, '42501', null,
  'SRS-003 the requester, though a stand-in of the approver, cannot approve their own purchase');
select pg_temp._as('28760000-0000-0000-0000-0000000000a4');
select throws_ok($$select transition_procurement('28760000-0000-0000-0000-000000000401', 'Approved')$$, '42501', null,
  'SRS-007 the second hop cannot approve');
select pg_temp._as('28760000-0000-0000-0000-0000000000b1');
select throws_ok($$select transition_procurement('28760000-0000-0000-0000-000000000401', 'Approved')$$, '42501', null,
  'SRS-019 a manager of another organisation cannot decide the purchase');
select is(public.spend_route_stand_ins('28760000-0000-0000-0000-00000000000a', '28760000-0000-0000-0000-000000000101', 'project', 'within_budget',
            array['28760000-0000-0000-0000-0000000000a1']::uuid[], null, null), '[]'::jsonb,
  'SRS-019 another organisation''s caller learns no stand-in of this organisation');
select pg_temp._as('28760000-0000-0000-0000-0000000000a2');
select lives_ok($$select transition_procurement('28760000-0000-0000-0000-000000000401', 'Approved')$$,
  'SRS-001 the stand-in approves the purchase routed to the manager away');
select pg_temp._as('28760000-0000-0000-0000-0000000000a1');
select lives_ok($$select transition_procurement('28760000-0000-0000-0000-000000000409', 'Approved')$$,
  'SRS-020 control: the manager approves a purchase in their own right');
select pg_temp._as('28760000-0000-0000-0000-0000000000a2');
select is((select a->>'for_name' from public.get_expense_claim_approval_routes(array['28760000-0000-0000-0000-000000000501']::uuid[]) r,
                  jsonb_array_elements(r.approvers) a where a->>'id' = '28760000-0000-0000-0000-0000000000a2'),
  'SRS Manager Away', 'SRS-009 the claim screen names the stand-in "for" the manager away');
select ok(not exists (select 1 from public.get_expense_claim_approval_routes(array['28760000-0000-0000-0000-000000000501']::uuid[]) r,
                  jsonb_array_elements(r.approvers) a where a->>'id' = '28760000-0000-0000-0000-0000000000a3'),
  'SRS-003 a claimant who is also a stand-in of the approver is never named on their own claim');
select lives_ok($$select transition_expense_claim('28760000-0000-0000-0000-000000000501', 'Approved')$$,
  'SRS-009 the stand-in approves the expense claim routed to the manager away');
select lives_ok($$select approve_procurement_amount('28760000-0000-0000-0000-000000000408', 500)$$,
  'SRS-022 the stand-in approves a billed top-up routed to the manager away');
select lives_ok($$select decide_po_variation('28760000-0000-0000-0000-000000000701', false, 'not needed')$$,
  'SRS-023 the stand-in decides a variation routed to the manager away');
select lives_ok($$select transition_imprest_plan('28760000-0000-0000-0000-000000000802', 'Rejected', 'not this month')$$,
  'SRS-024 the stand-in decides a site cash plan routed to the manager away');

-- The decision record says who the stand-in acted for.
reset role;
select is((select array_agg(a.detail->'acting_for' order by a.entity_id) from audit_events a
            where a.action = 'procurement.approval_route' and a.entity_id in ('28760000-0000-0000-0000-000000000401', '28760000-0000-0000-0000-000000000409')),
  array['["28760000-0000-0000-0000-0000000000a1"]'::jsonb, '[]'::jsonb],
  'SRS-020 a purchase approved by a stand-in records acting_for the manager away; one decided in one''s own right records none');
select is((select a.detail->'acting_for' from audit_events a where a.action = 'expense_claim.approval_route'
            and a.entity_id = '28760000-0000-0000-0000-000000000501'), '["28760000-0000-0000-0000-0000000000a1"]'::jsonb,
  'SRS-021 an expense claim approved by a stand-in records acting_for the manager away');
select is((select a.detail->'acting_for' from audit_events a where a.action = 'procurement.amount_approved'
            and a.entity_id = '28760000-0000-0000-0000-000000000408'), '["28760000-0000-0000-0000-0000000000a1"]'::jsonb,
  'SRS-022 a top-up approved by a stand-in records acting_for the manager away');
select is((select a.detail->'acting_for' from audit_events a where a.action = 'po_variation.reject'
            and a.entity_id = '28760000-0000-0000-0000-000000000701'), '["28760000-0000-0000-0000-0000000000a1"]'::jsonb,
  'SRS-023 a variation decided by a stand-in records acting_for the manager away');
select is((select a.detail->'lines'->0->'acting_for' from audit_events a where a.action = 'imprest_plan.approval_route'
            and a.entity_id = '28760000-0000-0000-0000-000000000802'), '["28760000-0000-0000-0000-0000000000a1"]'::jsonb,
  'SRS-024 a site cash plan decided by a stand-in records acting_for the manager away on its line');

-- A senior route takes no stand-in, even when the person away sits in the senior set.
insert into spend_approvers (org_id, project_id, profile_id) values
  ('28760000-0000-0000-0000-00000000000a', null, '28760000-0000-0000-0000-0000000000a1');
set local role authenticated;
select pg_temp._as('28760000-0000-0000-0000-0000000000a0');
select is((select array[(select route from pg_temp.route('28760000-0000-0000-0000-000000000403')), pg_temp.has('28760000-0000-0000-0000-000000000403', 'a1')::text,
                        pg_temp.has('28760000-0000-0000-0000-000000000403', 'a2')::text]),
  array['org', 'true', 'false'], 'SRS-013 a senior route takes no stand-in');

-- The person away's own separation of duties travels with the stand-in.
select ok(not pg_temp.has('28760000-0000-0000-0000-000000000410', 'aa', '28760000-0000-0000-0000-0000000000a3'),
  'SRS-041 no stand-in for a person away who raised the purchase (a decision on it raised by another)');
reset role;
insert into audit_events (org_id, actor_id, action, entity_type, entity_id, detail) values
  ('28760000-0000-0000-0000-00000000000a', '28760000-0000-0000-0000-0000000000a9', 'budget_version.update', 'budget_version',
   '28760000-0000-0000-0000-000000000201', '{"from_status": "Draft", "to_status": "Active"}');
select ok(public.procurement_amount_approver('28760000-0000-0000-0000-000000000401', '28760000-0000-0000-0000-0000000000a1'),
  'SRS-042 the person a stand-in approved for counts as its approver at payment (approver is not payer)');
select ok(not public.procurement_amount_approver('28760000-0000-0000-0000-000000000401', '28760000-0000-0000-0000-0000000000a9'),
  'SRS-042 control: another manager does not');
update profiles set role = 'Admin' where id = '28760000-0000-0000-0000-0000000000a1';
set local role authenticated;
select pg_temp._as('28760000-0000-0000-0000-0000000000a0');
select is(array[pg_temp.has('28760000-0000-0000-0000-000000000409', 'aa')::text, pg_temp.has('28760000-0000-0000-0000-000000000409', 'a9')::text],
  array['false', 'true'], 'SRS-040 no stand-in for a person away who activated the project''s active budget');
select pg_temp._as('28760000-0000-0000-0000-0000000000a1');
select throws_like($$select transition_expense_claim('28760000-0000-0000-0000-000000000501', 'Paid', null, 'REF-SRS-1')$$,
  'separation of duties%', 'SRS-043 the person a stand-in approved a claim for cannot pay it');
reset role;
update profiles set role = 'Project Manager' where id = '28760000-0000-0000-0000-0000000000a1';
set local role authenticated;
-- A deputy's stand-in marked for spending reads the project's money page.
select pg_temp._as('28760000-0000-0000-0000-0000000000aa');
select ok('28760000-0000-0000-0000-000000000101'::uuid in (select public.actor_money_projects()),
  'SRS-044 the deputy''s stand-in reads the project''s money page');

-- The mark: another organisation's row, an ended or revoked stand-in.
select pg_temp._as('28760000-0000-0000-0000-0000000000b1');
select throws_ok($$select public.set_stand_in_covers_spending((select id from approval_stand_ins where stand_in_id = '28760000-0000-0000-0000-0000000000a2' and delegator_id = '28760000-0000-0000-0000-0000000000a1'), false)$$,
  'P0002', null, 'SRS-033 another organisation cannot touch the mark');
select pg_temp._as('28760000-0000-0000-0000-0000000000a0');
select throws_ok($$select public.set_stand_in_covers_spending((select id from approval_stand_ins where stand_in_id = '28760000-0000-0000-0000-0000000000a6'), true)$$,
  'P0001', null, 'SRS-034 an ended stand-in cannot be marked');
select throws_ok($$select public.set_stand_in_covers_spending((select id from approval_stand_ins where stand_in_id = '28760000-0000-0000-0000-0000000000a7'), true)$$,
  'P0001', null, 'SRS-034 a revoked stand-in cannot be marked');

-- Who may mark: the person away at their access level or below, or an Admin.
select pg_temp._as('28760000-0000-0000-0000-0000000000a1');
select throws_ok($$select public.set_stand_in_covers_spending((select id from approval_stand_ins where stand_in_id = '28760000-0000-0000-0000-0000000000af'), true)$$,
  '42501', null, 'SRS-031 a manager cannot mark a stand-in above their own access level for spending');
select pg_temp._as('28760000-0000-0000-0000-0000000000a0');
select lives_ok($$select public.set_stand_in_covers_spending((select id from approval_stand_ins where stand_in_id = '28760000-0000-0000-0000-0000000000af'), true)$$,
  'SRS-031 an Admin marks any stand-in for spending');

-- The access level is checked again at decision time for a mark the person away set; an Admin's mark stands.
select ok(pg_temp.has('28760000-0000-0000-0000-000000000404', 'a2'), 'SRS-035 control: the manager''s own mark names the stand-in');
reset role;
update profiles set role = 'Executive' where id = '28760000-0000-0000-0000-0000000000a2';
set local role authenticated;
select pg_temp._as('28760000-0000-0000-0000-0000000000a0');
select ok(not pg_temp.has('28760000-0000-0000-0000-000000000404', 'a2'),
  'SRS-035 a stand-in the manager marked who now holds a higher access level is no longer named');
select ok(pg_temp.has('28760000-0000-0000-0000-000000000404', 'af'), 'SRS-035 the Admin''s mark of a higher-level stand-in stands');

select * from finish();
rollback;
