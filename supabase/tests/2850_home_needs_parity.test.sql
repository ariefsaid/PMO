-- 2846_waiting_for_you_count.test.sql
-- The badge's ONE count read (#3043): per role, my_waiting_for_you_count() sums exactly the population
-- the Approvals inbox builds from its list reads — every arm's SoD, rank and routing rule holds, the
-- 200-row list caps hold, another organisation's rows never count, and a light or inactive account
-- fails the read (never a quiet 0). Arms that ARE existing database reads (leave, BAST, mrq, the
-- eleven kinds) are counted through those functions, so their rules stay proven by their own tests;
-- here their wiring into the sum is proven, and the client-mirrored arms (timesheets, expense,
-- invoice, imprest, procurement) are proven rule by rule.
begin;
select no_plan();

-- ── organisations and people ──────────────────────────────────────────────
insert into organizations (id, name, default_currency, leave_requests_enabled, leave_approver_role) values
  ('28500000-0000-0000-0000-00000000000a','2838 org A','USD',true,'Admin'),
  ('28500000-0000-0000-0000-00000000000b','2838 org B','USD',false,'Admin'),
  ('28500000-0000-0000-0000-00000000000c','2838 org C','USD',false,'Admin');
insert into auth.users (id, email) values
  ('28500000-0000-0000-0000-0000000000a1','wfc-a-admin@example.test'),
  ('28500000-0000-0000-0000-0000000000a2','wfc-a-exec@example.test'),
  ('28500000-0000-0000-0000-0000000000a3','wfc-a-pm@example.test'),
  ('28500000-0000-0000-0000-0000000000a4','wfc-a-fin@example.test'),
  ('28500000-0000-0000-0000-0000000000a5','wfc-a-eng@example.test'),
  ('28500000-0000-0000-0000-0000000000a6','wfc-a-gone@example.test'),
  ('28500000-0000-0000-0000-0000000000a7','wfc-a-light@example.test'),
  ('28500000-0000-0000-0000-0000000000b1','wfc-b-admin@example.test'),
  ('28500000-0000-0000-0000-0000000000b2','wfc-b-eng@example.test'),
  ('28500000-0000-0000-0000-0000000000b3','wfc-b-pm@example.test'),
  ('28500000-0000-0000-0000-0000000000c1','wfc-c-admin@example.test'),
  ('28500000-0000-0000-0000-0000000000c2','wfc-c-eng@example.test'),
  ('28500000-0000-0000-0000-0000000000c3','wfc-c-pm@example.test');
insert into profiles (id, org_id, full_name, email, role, status, manager_id) values
  ('28500000-0000-0000-0000-0000000000a1','28500000-0000-0000-0000-00000000000a','A Admin','wfc-a-admin@example.test','Admin','active',null),
  ('28500000-0000-0000-0000-0000000000a2','28500000-0000-0000-0000-00000000000a','A Exec','wfc-a-exec@example.test','Executive','active',null),
  ('28500000-0000-0000-0000-0000000000a3','28500000-0000-0000-0000-00000000000a','A PM','wfc-a-pm@example.test','Project Manager','active',null),
  ('28500000-0000-0000-0000-0000000000a4','28500000-0000-0000-0000-00000000000a','A Finance','wfc-a-fin@example.test','Finance','active',null),
  ('28500000-0000-0000-0000-0000000000a5','28500000-0000-0000-0000-00000000000a','A Eng','wfc-a-eng@example.test','Engineer','active','28500000-0000-0000-0000-0000000000a3'),
  ('28500000-0000-0000-0000-0000000000a6','28500000-0000-0000-0000-00000000000a','A Gone','wfc-a-gone@example.test','Engineer','disabled',null),
  ('28500000-0000-0000-0000-0000000000a7','28500000-0000-0000-0000-00000000000a','A Light','wfc-a-light@example.test','Engineer','active',null),
  ('28500000-0000-0000-0000-0000000000b1','28500000-0000-0000-0000-00000000000b','B Admin','wfc-b-admin@example.test','Admin','active',null),
  ('28500000-0000-0000-0000-0000000000b2','28500000-0000-0000-0000-00000000000b','B Eng','wfc-b-eng@example.test','Engineer','active',null),
  ('28500000-0000-0000-0000-0000000000b3','28500000-0000-0000-0000-00000000000b','B PM','wfc-b-pm@example.test','Project Manager','active',null),
  ('28500000-0000-0000-0000-0000000000c1','28500000-0000-0000-0000-00000000000c','C Admin','wfc-c-admin@example.test','Admin','active',null),
  ('28500000-0000-0000-0000-0000000000c2','28500000-0000-0000-0000-00000000000c','C Eng','wfc-c-eng@example.test','Engineer','active',null),
  ('28500000-0000-0000-0000-0000000000c3','28500000-0000-0000-0000-00000000000c','C PM','wfc-c-pm@example.test','Project Manager','active',null);
update profiles set built_in_role = 'foreman' where id = '28500000-0000-0000-0000-0000000000a7';

-- people + leave types (org A's leave arm has one seeded Pending request)
insert into people (id, org_id, code, name, profile_id, created_by) values
  ('28500000-0000-0000-0000-0000000000d1','28500000-0000-0000-0000-00000000000a','ENG-A5','A Eng (person)','28500000-0000-0000-0000-0000000000a5','28500000-0000-0000-0000-0000000000a1'),
  ('28500000-0000-0000-0000-0000000000d2','28500000-0000-0000-0000-00000000000a','PM-A3','A PM (person)','28500000-0000-0000-0000-0000000000a3','28500000-0000-0000-0000-0000000000a1');
insert into leave_types (id, org_id, name) values
  ('28500000-0000-0000-0000-0000000000d3','28500000-0000-0000-0000-00000000000a','Annual');

-- org A project + budget (imprest floats and the work order need a project)
insert into projects (id, org_id, name, status, currency) values
  ('28500000-0000-0000-0000-00000000000c','28500000-0000-0000-0000-00000000000a','2838 project','Ongoing Project','USD');

-- ── org A seeds ───────────────────────────────────────────────────────────
-- timesheets: the manager queue — plus the ADMIN'S OWN Submitted sheet (d8), so the arm's
-- self-exclusion is provable: deleting `user_id <> v_uid` turns the Admin assertion red (11 vs 10).
insert into timesheets (id, org_id, user_id, week_start_date, status) values
  ('28500000-0000-0000-0000-0000000000d5','28500000-0000-0000-0000-00000000000a','28500000-0000-0000-0000-0000000000a5','2026-11-23','Submitted'),  -- PM's report; Admin too; Exec not
  ('28500000-0000-0000-0000-0000000000d6','28500000-0000-0000-0000-00000000000a','28500000-0000-0000-0000-0000000000a3','2026-11-23','Submitted'),  -- unmanaged; Executive's queue; never the PM's own
  ('28500000-0000-0000-0000-0000000000d7','28500000-0000-0000-0000-00000000000a','28500000-0000-0000-0000-0000000000a5','2026-11-16','Approved'),     -- decided; nobody's queue
  ('28500000-0000-0000-0000-0000000000d8','28500000-0000-0000-0000-00000000000a','28500000-0000-0000-0000-0000000000a1','2026-11-23','Submitted');  -- the Admin's own sheet: queued, yet never in their count
-- expense claims: flat routes (no project), rank + claimant SoD
insert into expense_claims (id, org_id, title, claimant_id, status) values
  ('28500000-0000-0000-0000-0000000000a8','28500000-0000-0000-0000-00000000000a','e1','28500000-0000-0000-0000-0000000000a5','Submitted'),
  ('28500000-0000-0000-0000-0000000000a9','28500000-0000-0000-0000-00000000000a','e2','28500000-0000-0000-0000-0000000000a5','Submitted'),
  ('28500000-0000-0000-0000-0000000000aa','28500000-0000-0000-0000-00000000000a','e3','28500000-0000-0000-0000-0000000000a1','Submitted'),  -- the Admin's own claim
  ('28500000-0000-0000-0000-0000000000ab','28500000-0000-0000-0000-00000000000a','e4','28500000-0000-0000-0000-0000000000a5','Draft');       -- not Submitted: nobody
-- leave (org A): Pending; the arm counts the visible read's can_decide rows for the viewer
insert into leave_requests (id, org_id, person_id, leave_type_id, start_date, end_date, status, entered_by) values
  ('28500000-0000-0000-0000-0000000000d4','28500000-0000-0000-0000-00000000000a','28500000-0000-0000-0000-0000000000d1','28500000-0000-0000-0000-0000000000d3','2026-12-01','2026-12-02','Pending','28500000-0000-0000-0000-0000000000a5');
-- medical releases: the fixed decider decides, never the enterer, never the person
insert into medical_releases (id, org_id, person_id, release_date, status, entered_by, decider_id) values
  ('28500000-0000-0000-0000-0000000000d8','28500000-0000-0000-0000-00000000000a','28500000-0000-0000-0000-0000000000d1','2026-12-01','Pending','28500000-0000-0000-0000-0000000000a5','28500000-0000-0000-0000-0000000000a3'),
  ('28500000-0000-0000-0000-0000000000d9','28500000-0000-0000-0000-00000000000a','28500000-0000-0000-0000-0000000000d2','2026-12-01','Approved','28500000-0000-0000-0000-0000000000a5','28500000-0000-0000-0000-0000000000a3');
-- site cash: one float custodied by the Executive (so Finance's pay arm is exercised, not custodian-blocked)
insert into imprest_floats (id, org_id, project_id, custodian_id, float_amount, currency, created_by) values
  ('28500000-0000-0000-0000-0000000000f1','28500000-0000-0000-0000-00000000000a','28500000-0000-0000-0000-00000000000c','28500000-0000-0000-0000-0000000000a2',1000,'USD','28500000-0000-0000-0000-0000000000a1');
insert into imprest_plans (id, org_id, float_id, month, status, author_id, submitted_at) values
  ('28500000-0000-0000-0000-0000000000e5','28500000-0000-0000-0000-00000000000a','28500000-0000-0000-0000-0000000000f1','2026-12-01','Submitted','28500000-0000-0000-0000-0000000000a5','2026-11-20 08:00Z'),
  ('28500000-0000-0000-0000-0000000000e6','28500000-0000-0000-0000-00000000000a','28500000-0000-0000-0000-0000000000f1','2026-11-01','Submitted','28500000-0000-0000-0000-0000000000a1','2026-11-21 08:00Z'),  -- the Admin's own plan
  ('28500000-0000-0000-0000-0000000000e7','28500000-0000-0000-0000-00000000000a','28500000-0000-0000-0000-0000000000f1','2026-10-01','Draft','28500000-0000-0000-0000-0000000000a5',null);
insert into imprest_replenishments (id, org_id, float_id, kind, number, status, amount, requested_by, requested_at, approved_by, approved_at) values
  ('28500000-0000-0000-0000-0000000000ec','28500000-0000-0000-0000-00000000000a','28500000-0000-0000-0000-0000000000f1','replenishment','R-1','Requested',100,'28500000-0000-0000-0000-0000000000a5','2026-11-20 08:00Z',null,null),
  ('28500000-0000-0000-0000-0000000000ed','28500000-0000-0000-0000-00000000000a','28500000-0000-0000-0000-0000000000f1','replenishment','R-2','Approved',100,'28500000-0000-0000-0000-0000000000a5','2026-11-19 08:00Z','28500000-0000-0000-0000-0000000000a1','2026-11-21 08:00Z'),  -- Admin approved it: not theirs to pay
  ('28500000-0000-0000-0000-0000000000ee','28500000-0000-0000-0000-00000000000a','28500000-0000-0000-0000-0000000000f1','replenishment','R-3','Requested',100,'28500000-0000-0000-0000-0000000000a4','2026-11-18 08:00Z',null,null);  -- the custodian's own request
-- customer invoices: PMO-native drafts (no external revenue ownership in org A)
insert into sales_invoices (id, org_id, status, pmo_native, author_user_id, tax_treatment, tax_amount, amount, currency, native_lines) values
  ('28500000-0000-0000-0000-0000000000f1','28500000-0000-0000-0000-00000000000a','Draft',true,'28500000-0000-0000-0000-0000000000a5','exclusive',0,100,'USD','[]'::jsonb),
  ('28500000-0000-0000-0000-0000000000f2','28500000-0000-0000-0000-00000000000a','Draft',true,'28500000-0000-0000-0000-0000000000a1','exclusive',0,100,'USD','[]'::jsonb),  -- the Admin authored it
  ('28500000-0000-0000-0000-0000000000f3','28500000-0000-0000-0000-00000000000a','Draft',true,null,'exclusive',0,100,'USD','[]'::jsonb),                                      -- unattributable: nobody
  ('28500000-0000-0000-0000-0000000000f4','28500000-0000-0000-0000-00000000000a','Draft',true,'28500000-0000-0000-0000-0000000000a4','exclusive',0,100,'USD','[]'::jsonb);   -- Finance in the author set
insert into sales_invoice_authors (org_id, sales_invoice_id, user_id) values
  ('28500000-0000-0000-0000-00000000000a','28500000-0000-0000-0000-0000000000f1','28500000-0000-0000-0000-0000000000a5'),
  ('28500000-0000-0000-0000-00000000000a','28500000-0000-0000-0000-0000000000f2','28500000-0000-0000-0000-0000000000a1'),
  ('28500000-0000-0000-0000-00000000000a','28500000-0000-0000-0000-0000000000f4','28500000-0000-0000-0000-0000000000a1'),
  ('28500000-0000-0000-0000-00000000000a','28500000-0000-0000-0000-0000000000f4','28500000-0000-0000-0000-0000000000a4');
-- client acceptance: a Draft BAST on an Issued work order, prepared by the Engineer
insert into work_orders (id, org_id, project_id, title, status, tax_treatment, tax_amount) values
  ('28500000-0000-0000-0000-0000000000db','28500000-0000-0000-0000-00000000000a','28500000-0000-0000-0000-00000000000c','2838 work order','Issued','exclusive',0);
insert into work_order_acceptances (id, org_id, project_id, work_order_id, acceptance_date, status, prepared_by) values
  ('28500000-0000-0000-0000-000000000dc1','28500000-0000-0000-0000-00000000000a','28500000-0000-0000-0000-00000000000c','28500000-0000-0000-0000-0000000000db','2026-11-27','Draft','28500000-0000-0000-0000-0000000000a5');

-- ── org B seeds: the 200-cap, the cap/self order, and Odoo-owned revenue ─────────────
-- 201 Submitted claims by b2 (oldest first) PLUS the Admin's own claim as the NEWEST row: the
-- inbox caps the claimant-agnostic list at 200 FIRST, so the Admin's own claim sits INSIDE the cap
-- and one of b2's claims falls out; the self-SoD applies only after. 199 others for the Admin —
-- never 200.
insert into expense_claims (id, org_id, title, claimant_id, status, created_at)
select ('28500000-0000-0000-0000-0000000b' || lpad(g::text, 4, '0'))::uuid, '28500000-0000-0000-0000-00000000000b', 'cap ' || g,
       '28500000-0000-0000-0000-0000000000b2', 'Submitted', '2026-01-01 00:00Z'::timestamptz + (g || ' minutes')::interval
  from generate_series(1, 201) g;
insert into expense_claims (id, org_id, title, claimant_id, status, created_at) values
  ('28500000-0000-0000-0000-0000000000bf','28500000-0000-0000-0000-00000000000b','own newest','28500000-0000-0000-0000-0000000000b1','Submitted','2026-03-01 00:00Z');
insert into external_domain_ownership (org_id, domain, external_tier) values
  ('28500000-0000-0000-0000-00000000000b','revenue','odoo');
insert into sales_invoices (id, org_id, status, pmo_native, author_user_id, tax_treatment, tax_amount, amount, currency, native_lines) values
  ('28500000-0000-0000-0000-0000000000f6','28500000-0000-0000-0000-00000000000b','Draft',true,'28500000-0000-0000-0000-0000000000b2','exclusive',0,100,'USD','[]'::jsonb),   -- a PMO copy: the ERP tier owns drafts
  ('28500000-0000-0000-0000-0000000000f5','28500000-0000-0000-0000-00000000000b','Draft',false,'28500000-0000-0000-0000-0000000000b2','exclusive',0,100,'USD','[]'::jsonb);  -- the ERP's own draft
insert into sales_invoice_authors (org_id, sales_invoice_id, user_id) values
  ('28500000-0000-0000-0000-00000000000b','28500000-0000-0000-0000-0000000000f5','28500000-0000-0000-0000-0000000000b2');

-- ── org C seeds: the procurement routing mirror ───────────────────────────
select public.seed_purchase_types('28500000-0000-0000-0000-00000000000c');
insert into projects (id, org_id, name, status, currency, deputy_manager_id) values
  ('28500000-0000-0000-0000-00000000000d','28500000-0000-0000-0000-00000000000c','2838 C project','Ongoing Project','USD','28500000-0000-0000-0000-0000000000c3');
insert into budget_versions (id, org_id, project_id, version, name, status, currency) values
  ('28500000-0000-0000-0000-0000000000bd','28500000-0000-0000-0000-00000000000c','28500000-0000-0000-0000-00000000000d',1,'budget','Draft','USD');
insert into budget_line_items (org_id, budget_version_id, category, budgeted_amount) values
  ('28500000-0000-0000-0000-00000000000c','28500000-0000-0000-0000-0000000000bd','Materials',1000);
update budget_versions set status = 'Active' where id = '28500000-0000-0000-0000-0000000000bd';
insert into procurements (id, org_id, title, status, total_value, project_id, currency, budget_category, requested_by_id, purchase_type_id)
select x.id::uuid, '28500000-0000-0000-0000-00000000000c', x.title, 'Requested', x.amount, x.project::uuid, 'USD', 'Materials', x.requester::uuid, t.id
  from (values
    ('28500000-0000-0000-0000-0000000000e8','within budget, deputy named',500::numeric,'28500000-0000-0000-0000-00000000000d','28500000-0000-0000-0000-0000000000c2'),
    ('28500000-0000-0000-0000-0000000000e9','over budget',2000,'28500000-0000-0000-0000-00000000000d','28500000-0000-0000-0000-0000000000c2'),
    ('28500000-0000-0000-0000-0000000000ea','own request',300,'28500000-0000-0000-0000-00000000000d','28500000-0000-0000-0000-0000000000c3'),
    ('28500000-0000-0000-0000-0000000000eb','no project, flat',100,null,'28500000-0000-0000-0000-0000000000c2'),
    ('28500000-0000-0000-0000-0000000000e0','legacy requester absent',100,null,null)
  ) x(id, title, amount, project, requester)
  join purchase_types t on t.org_id = '28500000-0000-0000-0000-00000000000c' and t.name = 'Goods';

-- ── the calls ─────────────────────────────────────────────────────────────
-- The grants: exactly authenticated may execute this read — never anon, never the public role.
-- (Privilege inspection of another role needs the connection owner, so this runs before the JWT blocks.)
select is(has_function_privilege('anon', 'public.my_home_needs(user_role,boolean)', 'execute'), false, 'anon cannot execute the waiting count');
select is(has_function_privilege('authenticated', 'public.my_home_needs(user_role,boolean)', 'execute'), true, 'authenticated can execute the waiting count');

set local role authenticated;

-- Org A: every arm's rule holds, per role. Expected sums (float custodied by the Executive):
--   Admin:  timesheets 2 (t1 + unmanaged t2; own d8 sheet excluded) + expense 2 (rank; own e3
--           excluded) + imprest 3 (i1 + r1 + r3; own i2 and r2's pay excluded) + invoice 1 (v1; v2
--           own, v3 unattributable, v4 in the author set) + BAST 1 + leave can_decide (the read's
--           own rule)
--   Exec:   timesheets 2 (the unmanaged owners t2 and t4) + expense 3 + imprest 0 (they custody the float)
--   PM:     timesheets 1 (t1; own t2 excluded) + expense 3 + imprest 2 + medical 1
--   Finance:expense 3 + imprest 4 (i1, i2, r1, r2 pay) + invoice 2 + BAST 1
--   Engineer: nothing (requester/author/claimant SoD everywhere + rank gates)
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is(jsonb_array_length(public.my_home_needs()->'sources'->'approvals')::bigint,
  2 + 2 + 3 + 1 + 1 + (select count(*) from public.leave_requests_visible() where can_decide),
  'Admin: queue + rank + SoD arms plus the leave read''s own can_decide rows — their own queued sheet d8 never counts');

set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(jsonb_array_length(public.my_home_needs()->'sources'->'approvals')::bigint, (2 + 3 + 0)::bigint, 'Executive: both unmanaged sheets + flat claims; the float they custody keeps every site-cash row away');

set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select is(jsonb_array_length(public.my_home_needs()->'sources'->'approvals')::bigint, (1 + 3 + 2 + 1)::bigint, 'PM: line-manager queue + claims + plans + the medical release they decide');

set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a4","role":"authenticated"}';
select is(jsonb_array_length(public.my_home_needs()->'sources'->'approvals')::bigint, (3 + 4 + 2 + 1)::bigint, 'Finance: claims + both plans + r1 + r2 pay + native drafts + BAST; their own claim e3 and r3 stay away');

set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a5","role":"authenticated"}';
select is(jsonb_array_length(public.my_home_needs()->'sources'->'approvals')::bigint,
  (select count(*) from public.leave_requests_visible() where can_decide),
  'Engineer: own requests, claims and sheets never count; rank keeps the rest away');

-- Org B: the 200-row expense cap holds and the ERP tier owns the invoice arm.
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is(jsonb_array_length(public.my_home_needs()->'sources'->'approvals')::bigint, (199 + 1)::bigint, 'Org B Admin: cap FIRST (claimant-agnostic 200 newest), own newest claim dropped after — 199 of 201 others + the Odoo draft, never the PMO copy');

set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000b3","role":"authenticated"}';
select is(jsonb_array_length(public.my_home_needs()->'sources'->'approvals')::bigint, 200::bigint, 'Org B PM: the cap includes the Admin''s own claim (claimant-agnostic), no invoice role');

-- Org C: the procurement mirror. For each caller, the arm equals the route read's own predicate —
-- the rank gate, the requester SoD and the route kinds — with the route read called under the same
-- JWT. An Engineer never counts a procurement at all.
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000c1","role":"authenticated"}';
select is(jsonb_array_length(public.my_home_needs()->'sources'->'approvals')::bigint, (
  with wanted as (
    select p.id from public.procurements p
     where p.org_id = '28500000-0000-0000-0000-00000000000c'
       and p.status = 'Requested' and p.requested_by_id is distinct from '28500000-0000-0000-0000-0000000000c1'
     order by p.id),
  routes as (select r.* from public.get_procurement_approval_routes(array(select id from wanted)) r)
  select count(*)::bigint from wanted w left join routes rr on rr.procurement_id = w.id
   where rr.route is null or rr.route = 'flat'
      or (rr.route = 'admin' and exists (select 1 from jsonb_array_elements(rr.approvers) a where a->>'id' = '28500000-0000-0000-0000-0000000000c1'))
      or (rr.route in ('project','org') and exists (select 1 from jsonb_array_elements(rr.approvers) a where a->>'id' = '28500000-0000-0000-0000-0000000000c1'))
), 'Org C Admin: the count equals the route read''s predicate (routing + requester SoD)');

set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000c3","role":"authenticated"}';
select is(jsonb_array_length(public.my_home_needs()->'sources'->'approvals')::bigint, (
  with wanted as (
    select p.id from public.procurements p
     where p.org_id = '28500000-0000-0000-0000-00000000000c'
       and p.status = 'Requested' and p.requested_by_id is distinct from '28500000-0000-0000-0000-0000000000c3'
     order by p.id),
  routes as (select r.* from public.get_procurement_approval_routes(array(select id from wanted)) r)
  select count(*)::bigint from wanted w left join routes rr on rr.procurement_id = w.id
   where rr.route is null or rr.route = 'flat'
      or (rr.route = 'admin' and exists (select 1 from jsonb_array_elements(rr.approvers) a where a->>'id' = '28500000-0000-0000-0000-0000000000c3'))
      or (rr.route in ('project','org') and exists (select 1 from jsonb_array_elements(rr.approvers) a where a->>'id' = '28500000-0000-0000-0000-0000000000c3'))
), 'Org C PM: same mirror for a named deputy; their own request never counts');

set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000c2","role":"authenticated"}';
select is(jsonb_array_length(public.my_home_needs()->'sources'->'approvals')::bigint, 0::bigint, 'Org C Engineer: the badge never counts procurement for a role that cannot raise or decide it');

-- Isolation: org A's rows never reach org B or C.
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is(jsonb_array_length(public.my_home_needs()->'sources'->'approvals')::bigint, 200::bigint, 'Org B Admin: exactly org B''s 199 capped claims + 1 ERP draft — no org A kind leaks in');
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000c1","role":"authenticated"}';
select is_empty($sql$
  select e from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e
  where not exists (select 1 from public.procurements p
    where p.org_id = '28500000-0000-0000-0000-00000000000c' and e->>'key' = 'procurement:' || p.id)
$sql$, 'Org C receives only its own procurement records, including the legacy requester-absent fixture');

-- A light account and an offboarded member FAIL the read, as their list reads do — never a quiet 0.
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a7","role":"authenticated"}';
select throws_ok('select public.my_home_needs()', '42501');
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a6","role":"authenticated"}';
select throws_ok('select public.my_home_needs()', '42501');

-- Module-disabled parity: with leave switched off, the read it mirrors returns nothing, so the
-- count's leave arm adds nothing — the Admin's number drops to the non-leave arms alone.
reset role;  -- the settings write is an operator action; organizations RLS keeps members read-only
update organizations set leave_requests_enabled = false where id = '28500000-0000-0000-0000-00000000000a';
set local role authenticated;
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is(jsonb_array_length(public.my_home_needs()->'sources'->'approvals')::bigint, 9::bigint, 'Leave off: the module-disabled arm adds nothing — 2+2+3+1+1, no leave rows');

set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is(public.my_home_needs()->'failed', '[]'::jsonb, 'Admin: every source answered');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='material' order by 1$actual$, $legacy$select 'material:' || request_id as key from public.mrq_waiting_for_me() order by 1$legacy$, 'Admin: material rows agree with legacy source');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='work_order_acceptance' order by 1$actual$, $legacy$select 'work_order_acceptance:' || id as key from public.acceptances_awaiting_my_confirmation() order by 1$legacy$, 'Admin: work_order_acceptance rows agree with legacy source');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='leave' order by 1$actual$, $legacy$select 'leave:' || id as key from public.leave_requests_visible() where can_decide order by 1$legacy$, 'Admin: leave rows agree with legacy source');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='medical_release' order by 1$actual$, $legacy$select 'medical_release:' || id as key from public.medical_releases_visible() where status='Pending' and can_decide order by 1$legacy$, 'Admin: medical_release rows agree with legacy source');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind' in (select distinct kind from public.my_waiting_decisions()) order by 1$actual$, $legacy$select kind || ':' || record_id from public.my_waiting_decisions() order by 1$legacy$, 'Admin: all database-listed decision rows agree');
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(public.my_home_needs()->'failed', '[]'::jsonb, 'Executive: every source answered');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='material' order by 1$actual$, $legacy$select 'material:' || request_id as key from public.mrq_waiting_for_me() order by 1$legacy$, 'Executive: material rows agree with legacy source');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='work_order_acceptance' order by 1$actual$, $legacy$select 'work_order_acceptance:' || id as key from public.acceptances_awaiting_my_confirmation() order by 1$legacy$, 'Executive: work_order_acceptance rows agree with legacy source');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='leave' order by 1$actual$, $legacy$select 'leave:' || id as key from public.leave_requests_visible() where can_decide order by 1$legacy$, 'Executive: leave rows agree with legacy source');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='medical_release' order by 1$actual$, $legacy$select 'medical_release:' || id as key from public.medical_releases_visible() where status='Pending' and can_decide order by 1$legacy$, 'Executive: medical_release rows agree with legacy source');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind' in (select distinct kind from public.my_waiting_decisions()) order by 1$actual$, $legacy$select kind || ':' || record_id from public.my_waiting_decisions() order by 1$legacy$, 'Executive: all database-listed decision rows agree');
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select is(public.my_home_needs()->'failed', '[]'::jsonb, 'PM: every source answered');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='material' order by 1$actual$, $legacy$select 'material:' || request_id as key from public.mrq_waiting_for_me() order by 1$legacy$, 'PM: material rows agree with legacy source');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='work_order_acceptance' order by 1$actual$, $legacy$select 'work_order_acceptance:' || id as key from public.acceptances_awaiting_my_confirmation() order by 1$legacy$, 'PM: work_order_acceptance rows agree with legacy source');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='leave' order by 1$actual$, $legacy$select 'leave:' || id as key from public.leave_requests_visible() where can_decide order by 1$legacy$, 'PM: leave rows agree with legacy source');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='medical_release' order by 1$actual$, $legacy$select 'medical_release:' || id as key from public.medical_releases_visible() where status='Pending' and can_decide order by 1$legacy$, 'PM: medical_release rows agree with legacy source');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind' in (select distinct kind from public.my_waiting_decisions()) order by 1$actual$, $legacy$select kind || ':' || record_id from public.my_waiting_decisions() order by 1$legacy$, 'PM: all database-listed decision rows agree');
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a4","role":"authenticated"}';
select is(public.my_home_needs()->'failed', '[]'::jsonb, 'Finance: every source answered');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='material' order by 1$actual$, $legacy$select 'material:' || request_id as key from public.mrq_waiting_for_me() order by 1$legacy$, 'Finance: material rows agree with legacy source');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='work_order_acceptance' order by 1$actual$, $legacy$select 'work_order_acceptance:' || id as key from public.acceptances_awaiting_my_confirmation() order by 1$legacy$, 'Finance: work_order_acceptance rows agree with legacy source');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='leave' order by 1$actual$, $legacy$select 'leave:' || id as key from public.leave_requests_visible() where can_decide order by 1$legacy$, 'Finance: leave rows agree with legacy source');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='medical_release' order by 1$actual$, $legacy$select 'medical_release:' || id as key from public.medical_releases_visible() where status='Pending' and can_decide order by 1$legacy$, 'Finance: medical_release rows agree with legacy source');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind' in (select distinct kind from public.my_waiting_decisions()) order by 1$actual$, $legacy$select kind || ':' || record_id from public.my_waiting_decisions() order by 1$legacy$, 'Finance: all database-listed decision rows agree');
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a5","role":"authenticated"}';
select is(public.my_home_needs()->'failed', '[]'::jsonb, 'Engineer: every source answered');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='material' order by 1$actual$, $legacy$select 'material:' || request_id as key from public.mrq_waiting_for_me() order by 1$legacy$, 'Engineer: material rows agree with legacy source');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='work_order_acceptance' order by 1$actual$, $legacy$select 'work_order_acceptance:' || id as key from public.acceptances_awaiting_my_confirmation() order by 1$legacy$, 'Engineer: work_order_acceptance rows agree with legacy source');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='leave' order by 1$actual$, $legacy$select 'leave:' || id as key from public.leave_requests_visible() where can_decide order by 1$legacy$, 'Engineer: leave rows agree with legacy source');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='medical_release' order by 1$actual$, $legacy$select 'medical_release:' || id as key from public.medical_releases_visible() where status='Pending' and can_decide order by 1$legacy$, 'Engineer: medical_release rows agree with legacy source');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind' in (select distinct kind from public.my_waiting_decisions()) order by 1$actual$, $legacy$select kind || ':' || record_id from public.my_waiting_decisions() order by 1$legacy$, 'Engineer: all database-listed decision rows agree');

set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is(array(select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind' in ('timesheets','expense','imprest','invoice') order by 1), array['expense:28500000-0000-0000-0000-0000000000a8','expense:28500000-0000-0000-0000-0000000000a9','imprest:plan:28500000-0000-0000-0000-0000000000e5','imprest:rep:28500000-0000-0000-0000-0000000000ec','imprest:rep:28500000-0000-0000-0000-0000000000ee','invoice:28500000-0000-0000-0000-0000000000f1','timesheets:28500000-0000-0000-0000-0000000000d5','timesheets:28500000-0000-0000-0000-0000000000d6']::text[], 'Admin: exact eligible legacy client-composed keys');
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(array(select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind' in ('timesheets','expense','imprest','invoice') order by 1), array['expense:28500000-0000-0000-0000-0000000000a8','expense:28500000-0000-0000-0000-0000000000a9','expense:28500000-0000-0000-0000-0000000000aa','timesheets:28500000-0000-0000-0000-0000000000d6','timesheets:28500000-0000-0000-0000-0000000000d8']::text[], 'Executive: exact eligible legacy client-composed keys');
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select is(array(select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind' in ('timesheets','expense','imprest','invoice') order by 1), array['expense:28500000-0000-0000-0000-0000000000a8','expense:28500000-0000-0000-0000-0000000000a9','expense:28500000-0000-0000-0000-0000000000aa','imprest:plan:28500000-0000-0000-0000-0000000000e5','imprest:plan:28500000-0000-0000-0000-0000000000e6','timesheets:28500000-0000-0000-0000-0000000000d5']::text[], 'PM: exact eligible legacy client-composed keys');
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a4","role":"authenticated"}';
select is(array(select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind' in ('timesheets','expense','imprest','invoice') order by 1), array['expense:28500000-0000-0000-0000-0000000000a8','expense:28500000-0000-0000-0000-0000000000a9','expense:28500000-0000-0000-0000-0000000000aa','imprest:plan:28500000-0000-0000-0000-0000000000e5','imprest:plan:28500000-0000-0000-0000-0000000000e6','imprest:rep:28500000-0000-0000-0000-0000000000ec','imprest:rep:28500000-0000-0000-0000-0000000000ed','invoice:28500000-0000-0000-0000-0000000000f1','invoice:28500000-0000-0000-0000-0000000000f2']::text[], 'Finance: exact eligible legacy client-composed keys');
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a5","role":"authenticated"}';
select is(array(select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind' in ('timesheets','expense','imprest','invoice') order by 1), array[]::text[], 'Engineer: exact eligible legacy client-composed keys');

set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000c1","role":"authenticated"}';
select ok(exists(select from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'key' = 'procurement:28500000-0000-0000-0000-0000000000e0'), 'legacy requester-absent purchase remains in the same client population');
select is(public.my_home_needs(null, true)->'sources', jsonb_build_object('approvals', public.my_home_needs()->'sources'->'approvals'), 'queue-only read preserves rows without other home sources');

-- Hidden-price full member: the home offers their own queues, with no company money sources.
reset role;
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a1","role":"authenticated"}';
update organizations set hide_prices_from_requesters = true where id = '28500000-0000-0000-0000-00000000000a';
update profiles set built_in_role = 'quantity_surveyor' where id = '28500000-0000-0000-0000-0000000000a5';
set local role authenticated;
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a5","role":"authenticated"}';
select is(public.actor_may_see_prices_now(), false, 'fixture is a full member without price right');
select is((public.my_home_needs()->'sources') ?| array['dashboard','salesInvoices','supplierTotals','workOrders','budgetReview','pmBudgetPositions'], false, 'hidden-price member receives no money sources');
select throws_ok($sql$select public.my_home_needs('Finance')$sql$, '42501', 'Home role is unavailable', 'presentation parameter cannot select a higher access home');

-- The two site-cash caps precede self-exclusion, exactly as the old client list.
reset role;
insert into imprest_plans (org_id, float_id, month, status, author_id, submitted_at)
select '28500000-0000-0000-0000-00000000000a', '28500000-0000-0000-0000-0000000000f1',
       ('1990-01-01'::date + make_interval(months => g))::date, 'Submitted',
       case when g = 0 then '28500000-0000-0000-0000-0000000000a1'::uuid else '28500000-0000-0000-0000-0000000000a5'::uuid end,
       '1990-01-01'::timestamptz + make_interval(days => g)
  from generate_series(0, 201) g;
insert into imprest_replenishments (org_id, float_id, kind, number, status, amount, requested_by, requested_at)
select '28500000-0000-0000-0000-00000000000a', '28500000-0000-0000-0000-0000000000f1', 'replenishment',
       'CAP-' || g, 'Requested', 1,
       case when g = 0 then '28500000-0000-0000-0000-0000000000a1'::uuid else '28500000-0000-0000-0000-0000000000a5'::uuid end,
       '1990-01-01'::timestamptz + make_interval(days => g)
  from generate_series(0, 201) g;
set local role authenticated;
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is((select count(*) from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'key' like 'imprest:plan:%'), 199::bigint, 'plan cap precedes author exclusion');
select is((select count(*) from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'key' like 'imprest:rep:%'), 199::bigint, 'replenishment cap precedes requester exclusion');

-- AC-S21-004: preserve the sole-member exception; adding a second active member removes it.
reset role;
update work_order_acceptances set prepared_by = '28500000-0000-0000-0000-0000000000a1'
 where id = '28500000-0000-0000-0000-000000000dc1';
update profiles set status = 'disabled'
 where org_id = '28500000-0000-0000-0000-00000000000a' and id <> '28500000-0000-0000-0000-0000000000a1';
set local role authenticated;
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is((public.my_home_needs()->'counts'->>'work_order_acceptance')::int, 1, 'sole Admin preparer sees own BAST');
reset role;
update profiles set status = 'active' where id = '28500000-0000-0000-0000-0000000000a4';
set local role authenticated;
select is(coalesce((public.my_home_needs()->'counts'->>'work_order_acceptance')::int, 0), 0, 'second active member excludes own BAST');
reset role;
update profiles set status = 'disabled' where id = '28500000-0000-0000-0000-0000000000a1';
update work_order_acceptances set prepared_by = '28500000-0000-0000-0000-0000000000a4'
 where id = '28500000-0000-0000-0000-000000000dc1';
set local role authenticated;
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a4","role":"authenticated"}';
select is((public.my_home_needs()->'counts'->>'work_order_acceptance')::int, 1, 'sole Finance preparer sees own BAST');
reset role;
update profiles set status = 'active' where id = '28500000-0000-0000-0000-0000000000a1';
set local role authenticated;
select is(coalesce((public.my_home_needs()->'counts'->>'work_order_acceptance')::int, 0), 0, 'second active member excludes Finance own BAST');
-- Optional route hints have the same fallback as the old two client adapters.
reset role;
create or replace function public.get_procurement_approval_routes(p_ids uuid[])
returns table (procurement_id uuid, route text, reason text, approvers jsonb,
               request_amount numeric, line_budget numeric, line_used numeric)
language plpgsql stable security invoker as $$ begin raise exception 'test route hint unavailable'; end $$;
create or replace function public.get_expense_claim_approval_routes(p_ids uuid[])
returns table (claim_id uuid, route text, reason text, approvers jsonb,
               request_amount numeric, line_budget numeric, line_used numeric, is_exception boolean)
language plpgsql stable security invoker as $$ begin raise exception 'test route hint unavailable'; end $$;
set local role authenticated;
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000c1","role":"authenticated"}';
select is((public.my_home_needs()->'counts'->>'procurement')::int, 5, 'unavailable procurement hints preserve the legacy unrouted population');
select is((public.my_home_needs()->'failed') ? 'procurement', false, 'an optional route hint failure is not a failed procurement list');
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is((public.my_home_needs()->'counts'->>'expense')::int, 199, 'unavailable expense hints preserve the same capped claimant-excluded population');
select is((public.my_home_needs()->'failed') ? 'expense', false, 'an optional route hint failure is not a failed expense list');
select * from finish();
rollback;
