-- 2911_approvals_inbox.test.sql
-- The Approvals inbox in ONE read (N7). `approvals_inbox()` must return, for every caller, exactly the
-- rows each per-kind list read of the page returned — same rows, same fields, same visibility, same
-- money gate — and nothing from another organisation. The reference below RESTATES each old list read
-- (the PostgREST selects the page used to send) as independent SQL under the SAME row-level security
-- (an invoker function called by the same login), so a drift in the function's filters, joins, role
-- narrowing or price gate turns an assertion red. Arrays are compared as sets (PostgREST's embedded
-- arrays and list orders carry no promise beyond the ones the page re-sorts itself).
begin;
select plan(45);

-- ── organisations and people ──────────────────────────────────────────────
insert into organizations (id, name, default_currency, leave_requests_enabled, leave_approver_role) values
  ('29110000-0000-0000-0000-00000000000a','2838 org A','USD',true,'Admin'),
  ('29110000-0000-0000-0000-00000000000b','2838 org B','USD',false,'Admin'),
  ('29110000-0000-0000-0000-00000000000c','2838 org C','USD',false,'Admin');
insert into auth.users (id, email) values
  ('29110000-0000-0000-0000-0000000000a1','wfc-a-admin@example.test'),
  ('29110000-0000-0000-0000-0000000000a2','wfc-a-exec@example.test'),
  ('29110000-0000-0000-0000-0000000000a3','wfc-a-pm@example.test'),
  ('29110000-0000-0000-0000-0000000000a4','wfc-a-fin@example.test'),
  ('29110000-0000-0000-0000-0000000000a5','wfc-a-eng@example.test'),
  ('29110000-0000-0000-0000-0000000000a6','wfc-a-gone@example.test'),
  ('29110000-0000-0000-0000-0000000000a7','wfc-a-light@example.test'),
  ('29110000-0000-0000-0000-0000000000b1','wfc-b-admin@example.test'),
  ('29110000-0000-0000-0000-0000000000b2','wfc-b-eng@example.test'),
  ('29110000-0000-0000-0000-0000000000b3','wfc-b-pm@example.test'),
  ('29110000-0000-0000-0000-0000000000c1','wfc-c-admin@example.test'),
  ('29110000-0000-0000-0000-0000000000c2','wfc-c-eng@example.test'),
  ('29110000-0000-0000-0000-0000000000c3','wfc-c-pm@example.test');
insert into profiles (id, org_id, full_name, email, role, status, manager_id) values
  ('29110000-0000-0000-0000-0000000000a1','29110000-0000-0000-0000-00000000000a','A Admin','wfc-a-admin@example.test','Admin','active',null),
  ('29110000-0000-0000-0000-0000000000a2','29110000-0000-0000-0000-00000000000a','A Exec','wfc-a-exec@example.test','Executive','active',null),
  ('29110000-0000-0000-0000-0000000000a3','29110000-0000-0000-0000-00000000000a','A PM','wfc-a-pm@example.test','Project Manager','active',null),
  ('29110000-0000-0000-0000-0000000000a4','29110000-0000-0000-0000-00000000000a','A Finance','wfc-a-fin@example.test','Finance','active',null),
  ('29110000-0000-0000-0000-0000000000a5','29110000-0000-0000-0000-00000000000a','A Eng','wfc-a-eng@example.test','Engineer','active','29110000-0000-0000-0000-0000000000a3'),
  ('29110000-0000-0000-0000-0000000000a6','29110000-0000-0000-0000-00000000000a','A Gone','wfc-a-gone@example.test','Engineer','disabled',null),
  ('29110000-0000-0000-0000-0000000000a7','29110000-0000-0000-0000-00000000000a','A Light','wfc-a-light@example.test','Engineer','active',null),
  ('29110000-0000-0000-0000-0000000000b1','29110000-0000-0000-0000-00000000000b','B Admin','wfc-b-admin@example.test','Admin','active',null),
  ('29110000-0000-0000-0000-0000000000b2','29110000-0000-0000-0000-00000000000b','B Eng','wfc-b-eng@example.test','Engineer','active',null),
  ('29110000-0000-0000-0000-0000000000b3','29110000-0000-0000-0000-00000000000b','B PM','wfc-b-pm@example.test','Project Manager','active',null),
  ('29110000-0000-0000-0000-0000000000c1','29110000-0000-0000-0000-00000000000c','C Admin','wfc-c-admin@example.test','Admin','active',null),
  ('29110000-0000-0000-0000-0000000000c2','29110000-0000-0000-0000-00000000000c','C Eng','wfc-c-eng@example.test','Engineer','active',null),
  ('29110000-0000-0000-0000-0000000000c3','29110000-0000-0000-0000-00000000000c','C PM','wfc-c-pm@example.test','Project Manager','active',null);
update profiles set built_in_role = 'foreman' where id = '29110000-0000-0000-0000-0000000000a7';

-- people + leave types (org A's leave arm has one seeded Pending request)
insert into people (id, org_id, code, name, profile_id, created_by) values
  ('29110000-0000-0000-0000-0000000000d1','29110000-0000-0000-0000-00000000000a','ENG-A5','A Eng (person)','29110000-0000-0000-0000-0000000000a5','29110000-0000-0000-0000-0000000000a1'),
  ('29110000-0000-0000-0000-0000000000d2','29110000-0000-0000-0000-00000000000a','PM-A3','A PM (person)','29110000-0000-0000-0000-0000000000a3','29110000-0000-0000-0000-0000000000a1');
insert into leave_types (id, org_id, name) values
  ('29110000-0000-0000-0000-0000000000d3','29110000-0000-0000-0000-00000000000a','Annual');

-- org A project + budget (imprest floats and the work order need a project)
insert into projects (id, org_id, name, status, currency) values
  ('29110000-0000-0000-0000-00000000000c','29110000-0000-0000-0000-00000000000a','2838 project','Ongoing Project','USD');

-- ── org A seeds ───────────────────────────────────────────────────────────
-- timesheets: the manager queue — plus the ADMIN'S OWN Submitted sheet (d8), so the arm's
-- self-exclusion is provable: deleting `user_id <> v_uid` turns the Admin assertion red (11 vs 10).
insert into timesheets (id, org_id, user_id, week_start_date, status) values
  ('29110000-0000-0000-0000-0000000000d5','29110000-0000-0000-0000-00000000000a','29110000-0000-0000-0000-0000000000a5','2026-06-01','Submitted'),  -- PM's report; Admin too; Exec not
  ('29110000-0000-0000-0000-0000000000d6','29110000-0000-0000-0000-00000000000a','29110000-0000-0000-0000-0000000000a3','2026-06-01','Submitted'),  -- unmanaged; Executive's queue; never the PM's own
  ('29110000-0000-0000-0000-0000000000d7','29110000-0000-0000-0000-00000000000a','29110000-0000-0000-0000-0000000000a5',(date_trunc('week', current_date)::date - 14),'Approved'),     -- decided; nobody's queue
  ('29110000-0000-0000-0000-0000000000d8','29110000-0000-0000-0000-00000000000a','29110000-0000-0000-0000-0000000000a1','2026-06-01','Submitted');  -- the Admin's own sheet: queued, yet never in their count
-- expense claims: flat routes (no project), rank + claimant SoD
insert into expense_claims (id, org_id, title, claimant_id, status) values
  ('29110000-0000-0000-0000-0000000000a8','29110000-0000-0000-0000-00000000000a','e1','29110000-0000-0000-0000-0000000000a5','Submitted'),
  ('29110000-0000-0000-0000-0000000000a9','29110000-0000-0000-0000-00000000000a','e2','29110000-0000-0000-0000-0000000000a5','Submitted'),
  ('29110000-0000-0000-0000-0000000000aa','29110000-0000-0000-0000-00000000000a','e3','29110000-0000-0000-0000-0000000000a1','Submitted'),  -- the Admin's own claim
  ('29110000-0000-0000-0000-0000000000ab','29110000-0000-0000-0000-00000000000a','e4','29110000-0000-0000-0000-0000000000a5','Draft');       -- not Submitted: nobody
-- leave (org A): Pending; the arm counts the visible read's can_decide rows for the viewer
insert into leave_requests (id, org_id, person_id, leave_type_id, start_date, end_date, status, entered_by) values
  ('29110000-0000-0000-0000-0000000000d4','29110000-0000-0000-0000-00000000000a','29110000-0000-0000-0000-0000000000d1','29110000-0000-0000-0000-0000000000d3','2026-12-01','2026-12-02','Pending','29110000-0000-0000-0000-0000000000a5');
-- medical releases: the fixed decider decides, never the enterer, never the person
insert into medical_releases (id, org_id, person_id, release_date, status, entered_by, decider_id) values
  ('29110000-0000-0000-0000-0000000000d8','29110000-0000-0000-0000-00000000000a','29110000-0000-0000-0000-0000000000d1','2026-12-01','Pending','29110000-0000-0000-0000-0000000000a5','29110000-0000-0000-0000-0000000000a3'),
  ('29110000-0000-0000-0000-0000000000d9','29110000-0000-0000-0000-00000000000a','29110000-0000-0000-0000-0000000000d2','2026-12-01','Approved','29110000-0000-0000-0000-0000000000a5','29110000-0000-0000-0000-0000000000a3');
-- site cash: one float custodied by the Executive (so Finance's pay arm is exercised, not custodian-blocked)
insert into imprest_floats (id, org_id, project_id, custodian_id, float_amount, currency, created_by) values
  ('29110000-0000-0000-0000-0000000000f1','29110000-0000-0000-0000-00000000000a','29110000-0000-0000-0000-00000000000c','29110000-0000-0000-0000-0000000000a2',1000,'USD','29110000-0000-0000-0000-0000000000a1');
insert into imprest_plans (id, org_id, float_id, month, status, author_id, submitted_at) values
  ('29110000-0000-0000-0000-0000000000e5','29110000-0000-0000-0000-00000000000a','29110000-0000-0000-0000-0000000000f1','2026-12-01','Submitted','29110000-0000-0000-0000-0000000000a5','2026-11-20 08:00Z'),
  ('29110000-0000-0000-0000-0000000000e6','29110000-0000-0000-0000-00000000000a','29110000-0000-0000-0000-0000000000f1','2026-11-01','Submitted','29110000-0000-0000-0000-0000000000a1','2026-11-21 08:00Z'),  -- the Admin's own plan
  ('29110000-0000-0000-0000-0000000000e7','29110000-0000-0000-0000-00000000000a','29110000-0000-0000-0000-0000000000f1','2026-10-01','Draft','29110000-0000-0000-0000-0000000000a5',null);
insert into imprest_replenishments (id, org_id, float_id, kind, number, status, amount, requested_by, requested_at, approved_by, approved_at) values
  ('29110000-0000-0000-0000-0000000000ec','29110000-0000-0000-0000-00000000000a','29110000-0000-0000-0000-0000000000f1','replenishment','R-1','Requested',100,'29110000-0000-0000-0000-0000000000a5','2026-11-20 08:00Z',null,null),
  ('29110000-0000-0000-0000-0000000000ed','29110000-0000-0000-0000-00000000000a','29110000-0000-0000-0000-0000000000f1','replenishment','R-2','Approved',100,'29110000-0000-0000-0000-0000000000a5','2026-11-19 08:00Z','29110000-0000-0000-0000-0000000000a1','2026-11-21 08:00Z'),  -- Admin approved it: not theirs to pay
  ('29110000-0000-0000-0000-0000000000ee','29110000-0000-0000-0000-00000000000a','29110000-0000-0000-0000-0000000000f1','replenishment','R-3','Requested',100,'29110000-0000-0000-0000-0000000000a4','2026-11-18 08:00Z',null,null);  -- the custodian's own request
-- customer invoices: PMO-native drafts (no external revenue ownership in org A)
insert into sales_invoices (id, org_id, status, pmo_native, author_user_id, tax_treatment, tax_amount, amount, currency, native_lines) values
  ('29110000-0000-0000-0000-0000000000f1','29110000-0000-0000-0000-00000000000a','Draft',true,'29110000-0000-0000-0000-0000000000a5','exclusive',0,100,'USD','[]'::jsonb),
  ('29110000-0000-0000-0000-0000000000f2','29110000-0000-0000-0000-00000000000a','Draft',true,'29110000-0000-0000-0000-0000000000a1','exclusive',0,100,'USD','[]'::jsonb),  -- the Admin authored it
  ('29110000-0000-0000-0000-0000000000f3','29110000-0000-0000-0000-00000000000a','Draft',true,null,'exclusive',0,100,'USD','[]'::jsonb),                                      -- unattributable: nobody
  ('29110000-0000-0000-0000-0000000000f4','29110000-0000-0000-0000-00000000000a','Draft',true,'29110000-0000-0000-0000-0000000000a4','exclusive',0,100,'USD','[]'::jsonb);   -- Finance in the author set
insert into sales_invoice_authors (org_id, sales_invoice_id, user_id) values
  ('29110000-0000-0000-0000-00000000000a','29110000-0000-0000-0000-0000000000f1','29110000-0000-0000-0000-0000000000a5'),
  ('29110000-0000-0000-0000-00000000000a','29110000-0000-0000-0000-0000000000f2','29110000-0000-0000-0000-0000000000a1'),
  ('29110000-0000-0000-0000-00000000000a','29110000-0000-0000-0000-0000000000f4','29110000-0000-0000-0000-0000000000a1'),
  ('29110000-0000-0000-0000-00000000000a','29110000-0000-0000-0000-0000000000f4','29110000-0000-0000-0000-0000000000a4');
-- client acceptance: a Draft BAST on an Issued work order, prepared by the Engineer
insert into work_orders (id, org_id, project_id, title, status, tax_treatment, tax_amount) values
  ('29110000-0000-0000-0000-0000000000db','29110000-0000-0000-0000-00000000000a','29110000-0000-0000-0000-00000000000c','2838 work order','Issued','exclusive',0);
insert into work_order_acceptances (id, org_id, project_id, work_order_id, acceptance_date, status, prepared_by) values
  ('29110000-0000-0000-0000-000000000dc1','29110000-0000-0000-0000-00000000000a','29110000-0000-0000-0000-00000000000c','29110000-0000-0000-0000-0000000000db','2026-11-27','Draft','29110000-0000-0000-0000-0000000000a5');

-- ── org B seeds: the 200-cap, the cap/self order, and Odoo-owned revenue ─────────────
-- 201 Submitted claims by b2 (oldest first) PLUS the Admin's own claim as the NEWEST row: the
-- inbox caps the claimant-agnostic list at 200 FIRST, so the Admin's own claim sits INSIDE the cap
-- and one of b2's claims falls out; the self-SoD applies only after. 199 others for the Admin —
-- never 200.
insert into expense_claims (id, org_id, title, claimant_id, status, created_at)
select ('29110000-0000-0000-0000-0000000b' || lpad(g::text, 4, '0'))::uuid, '29110000-0000-0000-0000-00000000000b', 'cap ' || g,
       '29110000-0000-0000-0000-0000000000b2', 'Submitted', '2026-01-01 00:00Z'::timestamptz + (g || ' minutes')::interval
  from generate_series(1, 201) g;
insert into expense_claims (id, org_id, title, claimant_id, status, created_at) values
  ('29110000-0000-0000-0000-0000000000bf','29110000-0000-0000-0000-00000000000b','own newest','29110000-0000-0000-0000-0000000000b1','Submitted','2026-03-01 00:00Z');
insert into external_domain_ownership (org_id, domain, external_tier) values
  ('29110000-0000-0000-0000-00000000000b','revenue','odoo');
insert into sales_invoices (id, org_id, status, pmo_native, author_user_id, tax_treatment, tax_amount, amount, currency, native_lines) values
  ('29110000-0000-0000-0000-0000000000f6','29110000-0000-0000-0000-00000000000b','Draft',true,'29110000-0000-0000-0000-0000000000b2','exclusive',0,100,'USD','[]'::jsonb),   -- a PMO copy: the ERP tier owns drafts
  ('29110000-0000-0000-0000-0000000000f5','29110000-0000-0000-0000-00000000000b','Draft',false,'29110000-0000-0000-0000-0000000000b2','exclusive',0,100,'USD','[]'::jsonb);  -- the ERP's own draft
insert into sales_invoice_authors (org_id, sales_invoice_id, user_id) values
  ('29110000-0000-0000-0000-00000000000b','29110000-0000-0000-0000-0000000000f5','29110000-0000-0000-0000-0000000000b2');

-- ── org C seeds: the procurement routing mirror ───────────────────────────
select public.seed_purchase_types('29110000-0000-0000-0000-00000000000c');
insert into projects (id, org_id, name, status, currency, deputy_manager_id) values
  ('29110000-0000-0000-0000-00000000000d','29110000-0000-0000-0000-00000000000c','2838 C project','Ongoing Project','USD','29110000-0000-0000-0000-0000000000c3');
insert into budget_versions (id, org_id, project_id, version, name, status, currency) values
  ('29110000-0000-0000-0000-0000000000bd','29110000-0000-0000-0000-00000000000c','29110000-0000-0000-0000-00000000000d',1,'budget','Draft','USD');
insert into budget_line_items (org_id, budget_version_id, category, budgeted_amount) values
  ('29110000-0000-0000-0000-00000000000c','29110000-0000-0000-0000-0000000000bd','Materials',1000);
update budget_versions set status = 'Active' where id = '29110000-0000-0000-0000-0000000000bd';
insert into procurements (id, org_id, title, status, total_value, project_id, currency, budget_category, requested_by_id, purchase_type_id)
select x.id::uuid, '29110000-0000-0000-0000-00000000000c', x.title, 'Requested', x.amount, x.project::uuid, 'USD', 'Materials', x.requester::uuid, t.id
  from (values
    ('29110000-0000-0000-0000-0000000000e8','within budget, deputy named',500::numeric,'29110000-0000-0000-0000-00000000000d','29110000-0000-0000-0000-0000000000c2'),
    ('29110000-0000-0000-0000-0000000000e9','over budget',2000,'29110000-0000-0000-0000-00000000000d','29110000-0000-0000-0000-0000000000c2'),
    ('29110000-0000-0000-0000-0000000000ea','own request',300,'29110000-0000-0000-0000-00000000000d','29110000-0000-0000-0000-0000000000c3'),
    ('29110000-0000-0000-0000-0000000000eb','no project, flat',100,null,'29110000-0000-0000-0000-0000000000c2')
  ) x(id, title, amount, project, requester)
  join purchase_types t on t.org_id = '29110000-0000-0000-0000-00000000000c' and t.name = 'Goods';


-- ── extra seeds the inbox arms need ────────────────────────────────────────────────────
-- timesheet entries (the embedded project/work-order), an ERP mirror, an in-flight push, a sheet past the window
insert into timesheets (id, org_id, user_id, week_start_date, status) values
  ('29110000-0000-0000-0000-0000000000e1','29110000-0000-0000-0000-00000000000a','29110000-0000-0000-0000-0000000000a5',(date_trunc('week', current_date)::date - 21),'Approved'),
  ('29110000-0000-0000-0000-0000000000e2','29110000-0000-0000-0000-00000000000a','29110000-0000-0000-0000-0000000000a5',(date_trunc('week', current_date)::date - 140),'Approved'),
  -- an Approved sheet whose owner has no manager: the Executive's re-open queue holds only this one
  ('29110000-0000-0000-0000-0000000000e7','29110000-0000-0000-0000-00000000000a','29110000-0000-0000-0000-0000000000a3',(date_trunc('week', current_date)::date - 28),'Approved');
-- Seed historical rows that predate the work-order requirement.
set local session_replication_role = replica;
insert into timesheet_entries (id, org_id, timesheet_id, project_id, entry_date, hours) values
  ('29110000-0000-0000-0000-0000000000e3','29110000-0000-0000-0000-00000000000a','29110000-0000-0000-0000-0000000000d5','29110000-0000-0000-0000-00000000000c','2026-06-01',8),
  ('29110000-0000-0000-0000-0000000000e4','29110000-0000-0000-0000-00000000000a','29110000-0000-0000-0000-0000000000d5','29110000-0000-0000-0000-00000000000c','2026-06-02',7.5),
  ('29110000-0000-0000-0000-0000000000e5','29110000-0000-0000-0000-00000000000a','29110000-0000-0000-0000-0000000000d6','29110000-0000-0000-0000-00000000000c','2026-06-01',4),
  ('29110000-0000-0000-0000-0000000000e6','29110000-0000-0000-0000-00000000000a','29110000-0000-0000-0000-0000000000d7','29110000-0000-0000-0000-00000000000c',(date_trunc('week', current_date)::date - 14),6);
set local session_replication_role = origin;
insert into timesheet_erp_mirror (org_id, timesheet_id, ts_number, push_state) values
  ('29110000-0000-0000-0000-00000000000a','29110000-0000-0000-0000-0000000000d7','TS-0001','pushed');
insert into timesheet_erp_mirror (org_id, timesheet_id, ts_number, push_state, push_error) values
  ('29110000-0000-0000-0000-00000000000a','29110000-0000-0000-0000-0000000000e1','TS-0009','failed','ERP said no');
insert into external_command_outbox (org_id, domain, pmo_record_id, idempotency_key, external_tier, operation, state) values
  ('29110000-0000-0000-0000-00000000000a','timesheets','29110000-0000-0000-0000-0000000000e1','k-inflight','erpnext','create','pending'),
  ('29110000-0000-0000-0000-00000000000a','timesheets','29110000-0000-0000-0000-0000000000d7','k-done','erpnext','create','confirmed');

-- org D: price hiding ON; a PM who holds a field role (no price right) and a PM with none; a vendor; a project
insert into organizations (id, name, default_currency, hide_prices_from_requesters, built_in_roles_enabled) values
  ('29110000-0000-0000-0000-00000000000d','2911 org D','USD',true,true);
insert into org_plans (org_id, plan_id) values ('29110000-0000-0000-0000-00000000000d','enterprise');
insert into org_features (org_id, feature_key, enabled) values ('29110000-0000-0000-0000-00000000000d','procurement',true);
-- a Project-Manager-level role that may not see prices (as 2784 withdraws the Construction Manager's grant, inside this rolled-back test)
delete from built_in_role_capabilities where role_key = 'construction_manager' and capability = 'sees_prices';
insert into auth.users (id, email) values
  ('29110000-0000-0000-0000-0000000000d1','inbox-d-admin@example.test'),
  ('29110000-0000-0000-0000-0000000000d2','inbox-d-pm-field@example.test'),
  ('29110000-0000-0000-0000-0000000000d3','inbox-d-fin@example.test');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('29110000-0000-0000-0000-0000000000d1','29110000-0000-0000-0000-00000000000d','D Admin','inbox-d-admin@example.test','Admin','active'),
  ('29110000-0000-0000-0000-0000000000d2','29110000-0000-0000-0000-00000000000d','D PM field','inbox-d-pm-field@example.test','Project Manager','active'),
  ('29110000-0000-0000-0000-0000000000d3','29110000-0000-0000-0000-00000000000d','D Finance','inbox-d-fin@example.test','Finance','active');
update profiles set built_in_role = 'construction_manager' where id = '29110000-0000-0000-0000-0000000000d2';
insert into companies (id, org_id, name, type) values ('29110000-0000-0000-0000-0000000000d4','29110000-0000-0000-0000-00000000000d','D vendor','Vendor');
insert into projects (id, org_id, name, status, currency) values
  ('29110000-0000-0000-0000-0000000000d5','29110000-0000-0000-0000-00000000000d','2911 D project','Ongoing Project','USD');
select public.seed_purchase_types('29110000-0000-0000-0000-00000000000d');
insert into procurements (id, org_id, title, status, total_value, project_id, vendor_id, currency, budget_category, requested_by_id, purchase_type_id)
select '29110000-0000-0000-0000-0000000000d6', '29110000-0000-0000-0000-00000000000d', 'D priced request', 'Requested', 750, '29110000-0000-0000-0000-0000000000d5',
       '29110000-0000-0000-0000-0000000000d4', 'USD', 'Materials', '29110000-0000-0000-0000-0000000000d1', t.id
  from purchase_types t where t.org_id = '29110000-0000-0000-0000-00000000000d' and t.name = 'Goods';
-- org C's procurements get a vendor so the embed is exercised with price hiding OFF
insert into companies (id, org_id, name, type) values ('29110000-0000-0000-0000-0000000000c4','29110000-0000-0000-0000-00000000000c','C vendor','Vendor');
update procurements set vendor_id = '29110000-0000-0000-0000-0000000000c4' where org_id = '29110000-0000-0000-0000-00000000000c';

-- ── the reference: each old per-kind list read, restated ───────────────────────────────
-- (a test-only function; rolled back with the transaction; invoker, so it runs under the caller's row-level security)
create function public.t2911_srt(j jsonb) returns jsonb language plpgsql immutable as $$
declare r jsonb;
begin
  if jsonb_typeof(j) = 'array' then
    select coalesce(jsonb_agg(public.t2911_srt(e) order by public.t2911_srt(e)::text), '[]') into r from jsonb_array_elements(j) e;
    return r;
  elsif jsonb_typeof(j) = 'object' then
    select coalesce(jsonb_object_agg(k, public.t2911_srt(v)), '{}') into r from jsonb_each(j) kv(k, v);
    return r;
  end if;
  return j;
end $$;

create function public.t2911_ref(p_uid uuid, p_role user_role, p_view user_role default null) returns jsonb
language plpgsql stable as $$
declare
  v_view user_role := coalesce(p_view, p_role);
  v_out jsonb := '{}';
  v_part jsonb;
  v_ids uuid[];
  v_hide boolean := coalesce(public.get_hide_prices_enabled(), true);
  v_tier text;
  v_window date := ((now() at time zone 'UTC')::date - 90);
begin
  -- the kinds that were already database reads
  select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v_part from public.my_waiting_decisions() r;  v_out := v_out || jsonb_build_object('decisions', v_part);
  v_out := v_out || jsonb_build_object('standing', public.my_decision_standing());
  select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v_part from public.mrq_waiting_for_me() r;  v_out := v_out || jsonb_build_object('material', v_part);
  if p_role in ('Admin', 'Finance') then
    select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v_part from public.acceptances_awaiting_my_confirmation() r;  v_out := v_out || jsonb_build_object('acceptances', v_part);
  end if;
  select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v_part from public.leave_requests_visible() r;  v_out := v_out || jsonb_build_object('leave', v_part);
  select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v_part from public.medical_releases_visible() r;
  v_out := v_out || jsonb_build_object('medical', v_part, 'medicalCanEnter', public.medical_release_can_enter());

  -- the manager queue: Submitted, never the viewer's own, owner embed inner-joined and narrowed by the viewer role
  select coalesce(jsonb_agg(to_jsonb(t) || jsonb_build_object(
           'owner', jsonb_build_object('full_name', o.full_name, 'manager_id', o.manager_id),
           'entries', en.list)), '[]') into v_part
    from public.timesheets t
    join public.profiles o on o.id = t.user_id
    cross join lateral (
      select coalesce(jsonb_agg(to_jsonb(e) || jsonb_build_object(
               'project', case when pr.id is null then null else jsonb_build_object('name', pr.name, 'short_name', pr.short_name, 'code', pr.code) end,
               'work_order', case when w.id is null then null else jsonb_build_object('wo_number', w.wo_number, 'title', w.title) end)), '[]') as list
        from public.timesheet_entries e
        left join public.projects pr on pr.id = e.project_id
        left join public.work_orders w on w.id = e.work_order_id
       where e.timesheet_id = t.id) en
   where t.status = 'Submitted' and t.user_id <> p_uid
     and case v_view when 'Admin' then true
                     when 'Executive' then (o.manager_id = p_uid or o.manager_id is null)
                     else o.manager_id = p_uid end;
  v_out := v_out || jsonb_build_object('timesheets', v_part);

  -- the correction surface: Approved, inside the 90-day window, newest 100, with mirror + in-flight push state
  select coalesce(jsonb_agg(x.j), '[]') into v_part from (
    select to_jsonb(t) || jsonb_build_object(
             'owner', jsonb_build_object('full_name', o.full_name, 'manager_id', o.manager_id),
             'entries', en.list,
             'mirror', case when m.id is null then null else jsonb_build_object('ts_number', m.ts_number, 'push_state', m.push_state,
                         'erp_cancelled_at', m.erp_cancelled_at, 'post_submit_unknown_at', m.post_submit_unknown_at) end,
             'push_command_state', ob.state) as j
      from public.timesheets t
      join public.profiles o on o.id = t.user_id
      left join public.timesheet_erp_mirror m on m.timesheet_id = t.id
      left join lateral (select max(c.state) as state from public.external_command_outbox c
                          where c.domain = 'timesheets' and c.pmo_record_id = t.id::text
                            and c.state in ('pending','committing','committed','quarantined','held')) ob on true
      cross join lateral (
        select coalesce(jsonb_agg(to_jsonb(e) || jsonb_build_object(
                 'project', case when pr.id is null then null else jsonb_build_object('name', pr.name, 'short_name', pr.short_name, 'code', pr.code) end)), '[]') as list
          from public.timesheet_entries e left join public.projects pr on pr.id = e.project_id
         where e.timesheet_id = t.id) en
     where t.status = 'Approved' and t.user_id <> p_uid and t.week_start_date >= v_window
       and case v_view when 'Admin' then true
                       when 'Executive' then (o.manager_id = p_uid or o.manager_id is null)
                       else o.manager_id = p_uid end
     order by t.week_start_date desc limit 100) x;
  v_out := v_out || jsonb_build_object('reopenable', v_part);

  -- the "needs attention" strip: failed or held pushes, joined to their sheet's week and owner
  select coalesce(jsonb_agg(jsonb_build_object('timesheet_id', m.timesheet_id, 'push_state', m.push_state, 'push_error', m.push_error, 'ts_number', m.ts_number,
           'week_start_date', coalesce(t.week_start_date::text, ''), 'approved_by', t.approved_by, 'owner_name', coalesce(o.full_name, 'Unknown'))), '[]') into v_part
    from public.timesheet_erp_mirror m
    left join public.timesheets t on t.id = m.timesheet_id
    left join public.profiles o on o.id = t.user_id
   where m.push_state in ('failed', 'held');
  v_out := v_out || jsonb_build_object('pushes', v_part);

  if p_role in ('Admin', 'Executive', 'Project Manager', 'Finance') then
    -- Requested purchases: the masked view unless the organisation switched price hiding off
    if v_hide then
      select coalesce(jsonb_agg(to_jsonb(p) || jsonb_build_object(
               'project', case when pr.id is null then null else jsonb_build_object('name', pr.name, 'short_name', pr.short_name, 'code', pr.code) end,
               'vendor', case when c.id is null then null else jsonb_build_object('name', c.name) end,
               'requested_by', case when pf.id is null then null else jsonb_build_object('full_name', pf.full_name) end,
               'open_commitment', public.procurement_open_commitment_masked(p))), '[]'),
             coalesce(array_agg(p.id), '{}') into v_part, v_ids
        from public.procurements_masked p
        left join public.projects pr on pr.id = p.project_id
        left join public.companies c on c.id = p.vendor_id
        left join public.profiles pf on pf.id = p.requested_by_id
       where p.status = 'Requested';
    else
      select coalesce(jsonb_agg(to_jsonb(p) || jsonb_build_object(
               'project', case when pr.id is null then null else jsonb_build_object('name', pr.name, 'short_name', pr.short_name, 'code', pr.code) end,
               'vendor', case when c.id is null then null else jsonb_build_object('name', c.name) end,
               'requested_by', case when pf.id is null then null else jsonb_build_object('full_name', pf.full_name) end,
               'open_commitment', public.procurement_open_commitment(p))), '[]'),
             coalesce(array_agg(p.id), '{}') into v_part, v_ids
        from public.procurements p
        left join public.projects pr on pr.id = p.project_id
        left join public.companies c on c.id = p.vendor_id
        left join public.profiles pf on pf.id = p.requested_by_id
       where p.status = 'Requested';
    end if;
    v_out := v_out || jsonb_build_object('procurements', v_part);
    select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v_part from public.get_procurement_approval_routes(v_ids) r;
    v_out := v_out || jsonb_build_object('procurementRoutes', v_part);

    -- Submitted expense claims: the newest 200, then their routes
    select coalesce(jsonb_agg(to_jsonb(w) || jsonb_build_object(
             'rejecter', case when rj.id is null then null else jsonb_build_object('full_name', rj.full_name) end,
             'claimant', case when cl.id is null then null else jsonb_build_object('full_name', cl.full_name) end,
             'project', case when pr.id is null then null else jsonb_build_object('name', pr.name, 'short_name', pr.short_name) end,
             'float', case when f.id is null then null else jsonb_build_object('currency', f.currency, 'custodian_id', f.custodian_id) end)), '[]'),
           coalesce(array_agg(w.id), '{}') into v_part, v_ids
      from (select e.* from public.expense_claims e where e.status = 'Submitted' order by e.created_at desc, e.id desc limit 200) w
      left join public.profiles rj on rj.id = w.rejected_by
      left join public.profiles cl on cl.id = w.claimant_id
      left join public.projects pr on pr.id = w.project_id
      left join public.imprest_floats f on f.id = w.imprest_float_id;
    v_out := v_out || jsonb_build_object('expenses', v_part);
    select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v_part from public.get_expense_claim_approval_routes(v_ids) r;
    v_out := v_out || jsonb_build_object('expenseRoutes', v_part);

    -- site cash
    select coalesce(jsonb_agg(to_jsonb(w) || jsonb_build_object('float', case when f.id is null then null else
             jsonb_build_object('custodian_id', f.custodian_id, 'currency', f.currency,
               'project', case when pr.id is null then null else jsonb_build_object('name', pr.name) end) end)), '[]') into v_part
      from (select p.* from public.imprest_plans p where p.status = 'Submitted' order by p.submitted_at limit 200) w
      left join public.imprest_floats f on f.id = w.float_id
      left join public.projects pr on pr.id = f.project_id;
    v_out := v_out || jsonb_build_object('imprestPlans', v_part);
    select coalesce(jsonb_agg(to_jsonb(w) || jsonb_build_object('float', case when f.id is null then null else
             jsonb_build_object('custodian_id', f.custodian_id, 'currency', f.currency,
               'project', case when pr.id is null then null else jsonb_build_object('name', pr.name) end) end)), '[]') into v_part
      from (select r.* from public.imprest_replenishments r where r.status in ('Requested', 'Approved') order by r.requested_at limit 200) w
      left join public.imprest_floats f on f.id = w.float_id
      left join public.projects pr on pr.id = f.project_id;
    v_out := v_out || jsonb_build_object('imprestReplenishments', v_part);
  end if;

  if p_role in ('Admin', 'Finance') then
    select external_tier into v_tier from public.external_domain_ownership where domain = 'revenue' limit 1;
    v_out := v_out || jsonb_build_object('invoiceTier', coalesce(v_tier, 'native'));
    select coalesce(jsonb_agg(to_jsonb(s) || jsonb_build_object(
             'retention_held', public.retention_held(s),
             'companies', case when c.id is null then null else jsonb_build_object('erp_payment_terms_days', c.erp_payment_terms_days, 'name', c.name, 'short_name', c.short_name) end,
             'sales_invoice_authors', au.list,
             'project', case when pr.id is null then null else jsonb_build_object('subject_to_vat', pr.subject_to_vat, 'receipt_withholding_article', pr.receipt_withholding_article) end)), '[]') into v_part
      from public.sales_invoices s
      left join public.companies c on c.id = s.customer_id
      left join public.projects pr on pr.id = s.project_id
      cross join lateral (select coalesce(jsonb_agg(jsonb_build_object('user_id', a.user_id)), '[]') as list
                            from public.sales_invoice_authors a where a.sales_invoice_id = s.id) au
     where s.status = 'Draft' and s.paired_erp_invoice_id is null
       and ((v_tier is null and s.pmo_native is true) or v_tier = 'odoo');
    v_out := v_out || jsonb_build_object('invoices', v_part);
  end if;
  return v_out;
end $$;

grant execute on function public.t2911_srt(jsonb), public.t2911_ref(uuid, user_role, user_role) to authenticated;

-- ── the calls ─────────────────────────────────────────────────────────────
select is(has_function_privilege('anon', 'public.approvals_inbox(user_role)', 'execute'), false, 'anon cannot execute the inbox read');
select is(has_function_privilege('authenticated', 'public.approvals_inbox(user_role)', 'execute'), true, 'authenticated can execute the inbox read');

set local role authenticated;

set local request.jwt.claims = '{"sub":"29110000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is(public.t2911_srt(public.approvals_inbox() - 'failed'), public.t2911_srt(public.t2911_ref('29110000-0000-0000-0000-0000000000a1', 'Admin')), 'org A Admin: the inbox equals the restated per-kind reads, row for row');
select is(public.approvals_inbox() -> 'failed', '[]'::jsonb, 'org A Admin: no kind failed');

set local request.jwt.claims = '{"sub":"29110000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(public.t2911_srt(public.approvals_inbox() - 'failed'), public.t2911_srt(public.t2911_ref('29110000-0000-0000-0000-0000000000a2', 'Executive')), 'org A Executive: the inbox equals the restated per-kind reads, row for row');
select is(public.approvals_inbox() -> 'failed', '[]'::jsonb, 'org A Executive: no kind failed');

set local request.jwt.claims = '{"sub":"29110000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select is(public.t2911_srt(public.approvals_inbox() - 'failed'), public.t2911_srt(public.t2911_ref('29110000-0000-0000-0000-0000000000a3', 'Project Manager')), 'org A PM: the inbox equals the restated per-kind reads, row for row');
select is(public.approvals_inbox() -> 'failed', '[]'::jsonb, 'org A PM: no kind failed');

set local request.jwt.claims = '{"sub":"29110000-0000-0000-0000-0000000000a4","role":"authenticated"}';
select is(public.t2911_srt(public.approvals_inbox() - 'failed'), public.t2911_srt(public.t2911_ref('29110000-0000-0000-0000-0000000000a4', 'Finance')), 'org A Finance: the inbox equals the restated per-kind reads, row for row');
select is(public.approvals_inbox() -> 'failed', '[]'::jsonb, 'org A Finance: no kind failed');

set local request.jwt.claims = '{"sub":"29110000-0000-0000-0000-0000000000a5","role":"authenticated"}';
select is(public.t2911_srt(public.approvals_inbox() - 'failed'), public.t2911_srt(public.t2911_ref('29110000-0000-0000-0000-0000000000a5', 'Engineer')), 'org A Engineer: the inbox equals the restated per-kind reads, row for row');
select is(public.approvals_inbox() -> 'failed', '[]'::jsonb, 'org A Engineer: no kind failed');

set local request.jwt.claims = '{"sub":"29110000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is(public.t2911_srt(public.approvals_inbox() - 'failed'), public.t2911_srt(public.t2911_ref('29110000-0000-0000-0000-0000000000b1', 'Admin')), 'org B Admin (200-row cap, Odoo revenue tier): the inbox equals the restated per-kind reads, row for row');
select is(public.approvals_inbox() -> 'failed', '[]'::jsonb, 'org B Admin (200-row cap, Odoo revenue tier): no kind failed');

set local request.jwt.claims = '{"sub":"29110000-0000-0000-0000-0000000000b3","role":"authenticated"}';
select is(public.t2911_srt(public.approvals_inbox() - 'failed'), public.t2911_srt(public.t2911_ref('29110000-0000-0000-0000-0000000000b3', 'Project Manager')), 'org B PM: the inbox equals the restated per-kind reads, row for row');
select is(public.approvals_inbox() -> 'failed', '[]'::jsonb, 'org B PM: no kind failed');

set local request.jwt.claims = '{"sub":"29110000-0000-0000-0000-0000000000c1","role":"authenticated"}';
select is(public.t2911_srt(public.approvals_inbox() - 'failed'), public.t2911_srt(public.t2911_ref('29110000-0000-0000-0000-0000000000c1', 'Admin')), 'org C Admin (routed purchases): the inbox equals the restated per-kind reads, row for row');
select is(public.approvals_inbox() -> 'failed', '[]'::jsonb, 'org C Admin (routed purchases): no kind failed');

set local request.jwt.claims = '{"sub":"29110000-0000-0000-0000-0000000000c2","role":"authenticated"}';
select is(public.t2911_srt(public.approvals_inbox() - 'failed'), public.t2911_srt(public.t2911_ref('29110000-0000-0000-0000-0000000000c2', 'Engineer')), 'org C Engineer: the inbox equals the restated per-kind reads, row for row');
select is(public.approvals_inbox() -> 'failed', '[]'::jsonb, 'org C Engineer: no kind failed');

set local request.jwt.claims = '{"sub":"29110000-0000-0000-0000-0000000000c3","role":"authenticated"}';
select is(public.t2911_srt(public.approvals_inbox() - 'failed'), public.t2911_srt(public.t2911_ref('29110000-0000-0000-0000-0000000000c3', 'Project Manager')), 'org C PM (a named deputy): the inbox equals the restated per-kind reads, row for row');
select is(public.approvals_inbox() -> 'failed', '[]'::jsonb, 'org C PM (a named deputy): no kind failed');

set local request.jwt.claims = '{"sub":"29110000-0000-0000-0000-0000000000d1","role":"authenticated"}';
select is(public.t2911_srt(public.approvals_inbox() - 'failed'), public.t2911_srt(public.t2911_ref('29110000-0000-0000-0000-0000000000d1', 'Admin')), 'org D Admin (prices hidden org-wide, Admin keeps them): the inbox equals the restated per-kind reads, row for row');
select is(public.approvals_inbox() -> 'failed', '[]'::jsonb, 'org D Admin (prices hidden org-wide, Admin keeps them): no kind failed');

set local request.jwt.claims = '{"sub":"29110000-0000-0000-0000-0000000000d2","role":"authenticated"}';
select is(public.t2911_srt(public.approvals_inbox() - 'failed'), public.t2911_srt(public.t2911_ref('29110000-0000-0000-0000-0000000000d2', 'Project Manager')), 'org D PM without the price right: the inbox equals the restated per-kind reads, row for row');
select is(public.approvals_inbox() -> 'failed', '[]'::jsonb, 'org D PM without the price right: no kind failed');

set local request.jwt.claims = '{"sub":"29110000-0000-0000-0000-0000000000d3","role":"authenticated"}';
select is(public.t2911_srt(public.approvals_inbox() - 'failed'), public.t2911_srt(public.t2911_ref('29110000-0000-0000-0000-0000000000d3', 'Finance')), 'org D Finance: the inbox equals the restated per-kind reads, row for row');
select is(public.approvals_inbox() -> 'failed', '[]'::jsonb, 'org D Finance: no kind failed');

-- the impersonation narrowing: an Admin whose page filtered as another role gets that role's manager queue
set local request.jwt.claims = '{"sub":"29110000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is(public.t2911_srt((public.approvals_inbox('Project Manager') - 'failed') -> 'timesheets'), public.t2911_srt(public.t2911_ref('29110000-0000-0000-0000-0000000000a1', 'Admin', 'Project Manager') -> 'timesheets'),
  'Admin viewing as Project Manager: the timesheet queue is the PM-narrowed one (only sheets whose owner they manage)');

-- not vacuous: the figures the equalities above compare are real
select is(jsonb_array_length(public.approvals_inbox() -> 'timesheets'), 2, 'Admin: the two other people''s Submitted sheets (their own d8 is not offered)');
select is(jsonb_array_length(public.approvals_inbox() -> 'reopenable'), 3, 'Admin: three Approved sheets inside the 90-day window (the 140-day-old one is out)');
select is((select r -> 'mirror' ->> 'ts_number' from jsonb_array_elements(public.approvals_inbox() -> 'reopenable') r where r ->> 'id' = '29110000-0000-0000-0000-0000000000d7'), 'TS-0001', 'the pushed sheet carries its ERP mirror');
select is((select r ->> 'push_command_state' from jsonb_array_elements(public.approvals_inbox() -> 'reopenable') r where r ->> 'id' = '29110000-0000-0000-0000-0000000000e1'), 'pending', 'a push still in flight shows its command state (a settled one does not)');
select is((public.approvals_inbox() -> 'pushes' -> 0 ->> 'owner_name') || '/' || (public.approvals_inbox() -> 'pushes' -> 0 ->> 'push_state'), 'A Eng/failed', 'Admin: the failed ERP push names its sheet''s owner');
set local request.jwt.claims = '{"sub":"29110000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(jsonb_array_length(public.approvals_inbox() -> 'timesheets'), 2, 'Executive: the sheets of the two unmanaged owners (the Admin''s own sheet is theirs to decide)');
select is((select jsonb_agg(r ->> 'id') from jsonb_array_elements(public.approvals_inbox() -> 'reopenable') r), '["29110000-0000-0000-0000-0000000000e7"]'::jsonb, 'Executive: only the Approved sheet of the unmanaged owner is theirs to re-open');
set local request.jwt.claims = '{"sub":"29110000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select is(jsonb_array_length(public.approvals_inbox() -> 'timesheets'), 1, 'Project Manager: only the sheet of the person they manage');
set local request.jwt.claims = '{"sub":"29110000-0000-0000-0000-0000000000a5","role":"authenticated"}';
select ok(not (public.approvals_inbox() ?| array['procurements', 'expenses', 'imprestPlans', 'imprestReplenishments', 'invoices', 'acceptances']), 'Engineer: the kinds their role never read are absent');
set local request.jwt.claims = '{"sub":"29110000-0000-0000-0000-0000000000c1","role":"authenticated"}';
select is(jsonb_array_length(public.approvals_inbox() -> 'procurements'), 4, 'org C Admin: the four Requested purchases');
set local request.jwt.claims = '{"sub":"29110000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is(jsonb_array_length(public.approvals_inbox() -> 'expenses'), 200, 'org B Admin: the list''s own cap of 200');
set local request.jwt.claims = '{"sub":"29110000-0000-0000-0000-0000000000d1","role":"authenticated"}';
select is(public.approvals_inbox() -> 'procurements' -> 0 -> 'total_value', '750'::jsonb, 'org D Admin keeps the price while the organisation hides prices from requesters');
set local request.jwt.claims = '{"sub":"29110000-0000-0000-0000-0000000000d2","role":"authenticated"}';
select ok((public.approvals_inbox() -> 'procurements' -> 0 -> 'total_value') = 'null'::jsonb and (public.approvals_inbox() -> 'procurements' -> 0 -> 'vendor') = 'null'::jsonb,
  'org D PM without the price right: price and vendor come back empty, as the masked view gave them');
-- isolation: another organisation's ids never appear
set local request.jwt.claims = '{"sub":"29110000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select ok(position('29110000-0000-0000-0000-0000000000d5' in public.approvals_inbox()::text) = 0 and position('29110000-0000-0000-0000-0000000000a5' in public.approvals_inbox()::text) = 0, 'org B Admin: no org A or org D row anywhere in the inbox');

-- a light account and an offboarded member FAIL the read, as their list reads did
set local request.jwt.claims = '{"sub":"29110000-0000-0000-0000-0000000000a7","role":"authenticated"}';
select throws_ok('select public.approvals_inbox()', '42501');
set local request.jwt.claims = '{"sub":"29110000-0000-0000-0000-0000000000a6","role":"authenticated"}';
select throws_ok('select public.approvals_inbox()', '42501');

select * from finish();
rollback;
