-- seed.sql — single-tenant solar-EPC demo seed (canonical, local-only).
-- "today" anchor ≈ 2026-06-15. Covers every app feature.
-- PRESERVE all auth/profile fixtures (a1-a5, b1-b4) for e2e isolation.
-- Do NOT apply to prod. Run via: supabase db reset (from repo root).

-- ============================================================
-- §A  auth.users  (local-dev only; password = Passw0rd!dev)
--     Token columns MUST be '' not NULL (GoTrue Go driver scans as non-null).
-- ============================================================

insert into auth.users
  (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
   raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
   confirmation_token, recovery_token, email_change, email_change_token_new,
   email_change_token_current, reauthentication_token)
values
  ('00000000-0000-0000-0000-000000000000','00000000-0000-0000-0000-0000000000a1',
   'authenticated','authenticated','exec@acme.test',
   crypt('Passw0rd!dev', gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', '{}', now(), now(),
   '', '', '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000','00000000-0000-0000-0000-0000000000a2',
   'authenticated','authenticated','pm@acme.test',
   crypt('Passw0rd!dev', gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', '{}', now(), now(),
   '', '', '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000','00000000-0000-0000-0000-0000000000a3',
   'authenticated','authenticated','finance@acme.test',
   crypt('Passw0rd!dev', gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', '{}', now(), now(),
   '', '', '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000','00000000-0000-0000-0000-0000000000a4',
   'authenticated','authenticated','engineer@acme.test',
   crypt('Passw0rd!dev', gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', '{}', now(), now(),
   '', '', '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000','00000000-0000-0000-0000-0000000000c1',
   'authenticated','authenticated','tse-021-eng@acme.test',
   crypt('Passw0rd!dev', gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', '{}', now(), now(),
   '', '', '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000','00000000-0000-0000-0000-0000000000a5',
   'authenticated','authenticated','admin@acme.test',
   crypt('Passw0rd!dev', gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', '{}', now(), now(),
   '', '', '', '', '', ''),
  -- AC-911 ISOLATION: b1 dedicated engineer, b2 dedicated PM
  ('00000000-0000-0000-0000-000000000000','00000000-0000-0000-0000-0000000000b1',
   'authenticated','authenticated','ts-approve-eng@acme.test',
   crypt('Passw0rd!dev', gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', '{}', now(), now(),
   '', '', '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000','00000000-0000-0000-0000-0000000000b2',
   'authenticated','authenticated','ts-approve-mgr@acme.test',
   crypt('Passw0rd!dev', gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', '{}', now(), now(),
   '', '', '', '', '', ''),
  -- AC-IXD-TS-001 ISOLATION: b3 dedicated engineer (no seeded timesheet)
  ('00000000-0000-0000-0000-000000000000','00000000-0000-0000-0000-0000000000b3',
   'authenticated','authenticated','ts-colocated-eng@acme.test',
   crypt('Passw0rd!dev', gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', '{}', now(), now(),
   '', '', '', '', '', ''),
  -- AC-IXD-TS-W5-3 ISOLATION: b4 pure seed actor (no identity row — can never sign in)
  ('00000000-0000-0000-0000-000000000000','00000000-0000-0000-0000-0000000000b4',
   'authenticated','authenticated','wave5-bulkeng@acme.test',
   crypt('Passw0rd!dev', gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', '{}', now(), now(),
   '', '', '', '', '', '')
on conflict (id) do nothing;

-- ============================================================
-- §B  auth.identities
-- ============================================================

insert into auth.identities
  (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
values
  ('exec@acme.test','00000000-0000-0000-0000-0000000000a1',
   jsonb_build_object('sub','00000000-0000-0000-0000-0000000000a1','email','exec@acme.test'),
   'email', now(), now(), now()),
  ('pm@acme.test','00000000-0000-0000-0000-0000000000a2',
   jsonb_build_object('sub','00000000-0000-0000-0000-0000000000a2','email','pm@acme.test'),
   'email', now(), now(), now()),
  ('finance@acme.test','00000000-0000-0000-0000-0000000000a3',
   jsonb_build_object('sub','00000000-0000-0000-0000-0000000000a3','email','finance@acme.test'),
   'email', now(), now(), now()),
  ('engineer@acme.test','00000000-0000-0000-0000-0000000000a4',
   jsonb_build_object('sub','00000000-0000-0000-0000-0000000000a4','email','engineer@acme.test'),
   'email', now(), now(), now()),
  ('tse-021-eng@acme.test','00000000-0000-0000-0000-0000000000c1',
   jsonb_build_object('sub','00000000-0000-0000-0000-0000000000c1','email','tse-021-eng@acme.test'),
   'email', now(), now(), now()),
  ('admin@acme.test','00000000-0000-0000-0000-0000000000a5',
   jsonb_build_object('sub','00000000-0000-0000-0000-0000000000a5','email','admin@acme.test'),
   'email', now(), now(), now()),
  ('ts-approve-eng@acme.test','00000000-0000-0000-0000-0000000000b1',
   jsonb_build_object('sub','00000000-0000-0000-0000-0000000000b1','email','ts-approve-eng@acme.test'),
   'email', now(), now(), now()),
  ('ts-approve-mgr@acme.test','00000000-0000-0000-0000-0000000000b2',
   jsonb_build_object('sub','00000000-0000-0000-0000-0000000000b2','email','ts-approve-mgr@acme.test'),
   'email', now(), now(), now()),
  ('ts-colocated-eng@acme.test','00000000-0000-0000-0000-0000000000b3',
   jsonb_build_object('sub','00000000-0000-0000-0000-0000000000b3','email','ts-colocated-eng@acme.test'),
   'email', now(), now(), now())
  -- b4 intentionally has NO identity row (pure seed actor, never logs in)
on conflict (provider_id, provider) do nothing;

-- ============================================================
-- §C  companies — Solaris Grid EPC (Internal) + clients + vendors
-- ============================================================

insert into companies (id, name, type) values
  -- Internal firm
  ('c0000000-0000-0000-0000-000000000001', 'Solaris Grid EPC',          'Internal'),
  -- Clients
  ('c0000000-0000-0000-0000-000000000002', 'Meridian Steelworks',       'Client'),
  ('c0000000-0000-0000-0000-000000000003', 'Cascade Foods Processing',  'Client'),
  ('c0000000-0000-0000-0000-000000000004', 'Atlas Chemicals Plant',     'Client'),
  ('c0000000-0000-0000-0000-000000000005', 'Harbor Logistics Park',     'Client'),
  ('c0000000-0000-0000-0000-000000000006', 'Northgate Mills Ltd',       'Client'),
  ('c0000000-0000-0000-0000-000000000007', 'Riverside Plastics Co.',    'Client'),
  -- Vendors
  ('c0000000-0000-0000-0000-000000000008', 'SunVolt Modules Co.',       'Vendor'),
  ('c0000000-0000-0000-0000-000000000009', 'VoltEdge Inverters',        'Vendor'),
  ('c0000000-0000-0000-0000-000000000010', 'RackMount Structures',      'Vendor'),
  ('c0000000-0000-0000-0000-000000000011', 'CableCore Electrical',      'Vendor'),
  -- Additional synthetic clients keep unrelated seeded projects distinct
  ('c0000000-0000-0000-0000-000000000012', 'Pinecrest Paper Products',  'Client'),
  ('c0000000-0000-0000-0000-000000000013', 'Westhaven Data Services',   'Client'),
  ('c0000000-0000-0000-0000-000000000014', 'Stonebridge Cold Storage',  'Client'),
  ('c0000000-0000-0000-0000-000000000015', 'Redwood Transit Group',     'Client'),
  ('c0000000-0000-0000-0000-000000000016', 'Lakeside Packaging Works',  'Client'),
  ('c0000000-0000-0000-0000-000000000017', 'Brighton Medical Supply',   'Client'),
  ('c0000000-0000-0000-0000-000000000018', 'Fairview Building Partners','Client'),
  ('c0000000-0000-0000-0000-000000000019', 'Cedar Grove Research',      'Client'),
  ('c0000000-0000-0000-0000-000000000020', 'Summit Valley Retail',      'Client'),
  ('c0000000-0000-0000-0000-000000000021', 'Brookfield Civic Services', 'Client')
on conflict (id) do nothing;

-- ============================================================
-- §D  profiles (solar personas + isolation actors)
-- ============================================================

insert into profiles (id, company_id, full_name, email, role, title, location, skills, utilization) values
  ('00000000-0000-0000-0000-0000000000a1','c0000000-0000-0000-0000-000000000001',
   'Mara Lindqvist',    'exec@acme.test',    'Executive',       'Managing Director',       'HQ',           '{"PMP"}',          60),
  ('00000000-0000-0000-0000-0000000000a2','c0000000-0000-0000-0000-000000000001',
   'Diego Salvatierra', 'pm@acme.test',      'Project Manager', 'Senior Project Manager',  'HQ',           '{"PMP","PMI-SP"}', 85),
  ('00000000-0000-0000-0000-0000000000a3','c0000000-0000-0000-0000-000000000001',
   'Priya Ramanathan',  'finance@acme.test', 'Finance',         'Finance Controller',      'HQ',           '{"CPA"}',          75),
  ('00000000-0000-0000-0000-0000000000a4','c0000000-0000-0000-0000-000000000001',
   'Tomas Beck',        'engineer@acme.test','Engineer',        'Lead PV Engineer',        'Site A',       '{"PE"}',           90),
  ('00000000-0000-0000-0000-0000000000a5','c0000000-0000-0000-0000-000000000001',
   'Erin Adebayo',      'admin@acme.test',   'Admin',           'System Administrator',    'HQ',           '{}',               10),
  -- AC-911 isolation
  ('00000000-0000-0000-0000-0000000000b1','c0000000-0000-0000-0000-000000000001',
   'Grace TSApprove',   'ts-approve-eng@acme.test','Engineer',  'Project Engineer',        'Site B',       '{"PE"}',           90),
  ('00000000-0000-0000-0000-0000000000b2','c0000000-0000-0000-0000-000000000001',
   'Heidi TSManager',   'ts-approve-mgr@acme.test','Project Manager','Senior PM',          'HQ',           '{"PMP"}',          80),
  -- AC-IXD-TS-001 isolation (no seeded timesheet)
  ('00000000-0000-0000-0000-0000000000b3','c0000000-0000-0000-0000-000000000001',
   'Ivan TSColocated',  'ts-colocated-eng@acme.test','Engineer','Project Engineer',        'Site B',       '{"PE"}',           88),
  -- AC-IXD-TS-W5-3 isolation (pure seed actor — already-submitted prior-week sheet)
  ('00000000-0000-0000-0000-0000000000b4','c0000000-0000-0000-0000-000000000001',
   'Wave5 BulkEng',     'wave5-bulkeng@acme.test','Engineer',   'Project Engineer',        'Site B',       '{"PE"}',           90),
  -- AC-TSE-021 isolation: dedicated engineer for timesheet log/edit/delete/submit journey
  ('00000000-0000-0000-0000-0000000000c1','c0000000-0000-0000-0000-000000000001',
   'TSE-021 Engineer',   'tse-021-eng@acme.test','Engineer',   'Project Engineer',        'Site B',       '{"PE"}',           85)
on conflict (id) do nothing;

-- Manager chain (post-insert UPDATEs to avoid forward-FK issues)
update profiles set manager_id = '00000000-0000-0000-0000-0000000000a2'
  where id = '00000000-0000-0000-0000-0000000000a4';   -- Tomas → Diego
update profiles set manager_id = '00000000-0000-0000-0000-0000000000a1'
  where id in ('00000000-0000-0000-0000-0000000000a2',
               '00000000-0000-0000-0000-0000000000a3'); -- Diego, Priya → Mara
update profiles set manager_id = '00000000-0000-0000-0000-0000000000b2'
  where id = '00000000-0000-0000-0000-0000000000b1';   -- Grace → Heidi
update profiles set manager_id = '00000000-0000-0000-0000-0000000000a2'
  where id = '00000000-0000-0000-0000-0000000000b4';   -- Wave5 BulkEng → Diego (pm@)
update profiles set manager_id = '00000000-0000-0000-0000-0000000000a2'
  where id = '00000000-0000-0000-0000-0000000000c1';   -- TSE-021 Engineer → Diego (pm@)


-- ============================================================
-- §E  projects — full lifecycle (pipeline + delivery + won/lost)
-- ============================================================
-- UUID prefix 40000000-... (existing e2e fixtures preserved: P001-P004, P011-P013)
-- SV-2310 replaces the old P010 code; New solar projects use 41000000-... namespace

-- #513: contract_value now states its own tax basis (0197). 'exclusive' + 0 is the arithmetically
-- INERT pair — net equals gross — so every seeded drawdown renders exactly the figure it did before,
-- and no fixture silently encodes a tax posture nobody chose.
insert into projects
  (id, code, name, status, client_id, project_manager_id,
   contract_value, tax_treatment, tax_amount, budget, spent, start_date, end_date)
values
  -- ── Delivery (on-hand) projects ──────────────────────────────────────────────
  -- SP-2401: healthy, ~50% delivery
  ('41000000-0000-0000-0000-000000000001','SP-2401',
   'Meridian Steelworks 4.2 MW Rooftop PV',   'Ongoing Project',
   'c0000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-0000000000a2',
   5250000,'exclusive',0,4500000,0,'2025-09-01','2026-06-30'),
  -- SP-2402: at-risk (committed spend > budget), ~80% delivery but behind schedule
  --   original end was 2026-04-30; overrunning — extended to 2026-07-31
  ('41000000-0000-0000-0000-000000000002','SP-2402',
   'Cascade Foods 6.0 MW Ground-Mount PV',    'Ongoing Project',
   'c0000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-0000000000a2',
   7800000,'exclusive',0,6900000,0,'2025-06-01','2026-07-31'),
  -- SP-2403: Close Out — 100% complete
  ('41000000-0000-0000-0000-000000000003','SP-2403',
   'Atlas Chemicals 2.8 MW Carport PV',       'Close Out',
   'c0000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-0000000000a2',
   3600000,'exclusive',0,3000000,0,'2025-03-01','2025-12-15'),
  -- SP-2404: Won, Pending KoM — recently won, ~20% delivery
  ('41000000-0000-0000-0000-000000000004','SP-2404',
   'Harbor Logistics 5.5 MW Rooftop PV',      'Won, Pending KoM',
   'c0000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-0000000000a2',
   6400000,'exclusive',0,5800000,0,'2026-05-01','2027-02-28'),
  -- ── Pipeline projects ─────────────────────────────────────────────────────────
  -- SP-2405: Negotiation stage
  ('41000000-0000-0000-0000-000000000005','SP-2405',
   'Northgate Mills 3.5 MW Rooftop PV',       'Negotiation',
   'c0000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-0000000000a2',
   4100000,'exclusive',0,0,0,null,null),
  -- SP-2406: Tender Submitted
  ('41000000-0000-0000-0000-000000000006','SP-2406',
   'Riverside Plastics 2.1 MW Carport PV',    'Tender Submitted',
   'c0000000-0000-0000-0000-000000000007','00000000-0000-0000-0000-0000000000a2',
   2900000,'exclusive',0,0,0,null,null),
  -- SP-2407: PQ Submitted
  ('41000000-0000-0000-0000-000000000007','SP-2407',
   'Cascade Foods Phase 2 — 4.0 MW Extension','PQ Submitted',
   'c0000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-0000000000a2',
   4800000,'exclusive',0,0,0,null,null),
  -- SP-2408: Leads
  ('41000000-0000-0000-0000-000000000008','SP-2408',
   'Meridian East Wing Solar Scoping',        'Leads',
   'c0000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-0000000000a2',
   1800000,'exclusive',0,0,0,null,null),
  -- SP-2409: Loss Tender (win-rate denominator)
  ('41000000-0000-0000-0000-000000000009','SP-2409',
   'Harbor Cold Store Bid — Lost',            'Loss Tender',
   'c0000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-0000000000a2',
   3200000,'exclusive',0,0,0,null,null),
  -- ── e2e isolation fixtures (UNCHANGED — only budgets added below) ─────────────
  -- P011 used exclusively by AC-SP drilldown spec
  ('40000000-0000-0000-0000-000000000011','P011','Highfield Bridge Survey','Tender Submitted',
   'c0000000-0000-0000-0000-000000000019','00000000-0000-0000-0000-0000000000a2',
   950000,'exclusive',0,0,0,null,null),
  -- P012 used exclusively by AC-1011 win-a-deal e2e
  ('40000000-0000-0000-0000-000000000012','P012','Eastgate Depot Upgrade','Tender Submitted',
   'c0000000-0000-0000-0000-000000000020','00000000-0000-0000-0000-0000000000a2',
   1000000,'exclusive',0,0,0,null,null),
  -- P013 used exclusively by AC-DEL-022 delivery-milestones e2e (zero milestones intentional)
  ('40000000-0000-0000-0000-000000000013','P013','Seabridge Terminal Delivery','Ongoing Project',
   'c0000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-0000000000a2',
   2000000,'exclusive',0,2000000,0,null,null),
  -- P002 Tender Submitted (stale last_update for AC-1117 / pipeline attention)
  ('40000000-0000-0000-0000-000000000002','P002','Northwind ERP Rollout','Tender Submitted',
   'c0000000-0000-0000-0000-000000000016','00000000-0000-0000-0000-0000000000a2',
   1200000,'exclusive',0,0,0,null,null),
  -- SV-2310 PQ Submitted (pipeline fixture for AC-IXD-WP-001/002 procurement specs)
  ('40000000-0000-0000-0000-000000000003','SV-2310','Riverside Plastics Phase 2 Scoping','PQ Submitted',
   'c0000000-0000-0000-0000-000000000017','00000000-0000-0000-0000-0000000000a2',
   800000,'exclusive',0,0,0,null,null),
  -- P001 Ongoing (timesheet / task fixture for e2e)
  ('40000000-0000-0000-0000-000000000001','P001','Innovate Corp HQ Fit-Out','Ongoing Project',
   'c0000000-0000-0000-0000-000000000015','00000000-0000-0000-0000-0000000000a2',
   5000000,'exclusive',0,4700000,2100000,'2026-01-06','2026-12-18'),
  -- P003 Ongoing (additional on-hand fixture for margin)
  ('40000000-0000-0000-0000-000000000004','P003','Acme Internal Platform','Ongoing Project',
   null,'00000000-0000-0000-0000-0000000000a2',
   3000000,'exclusive',0,2000000,1900000,'2026-02-01','2026-11-30'),
  -- P004 Loss Tender (win-rate denominator)
  ('40000000-0000-0000-0000-000000000005','P004','Coastal Depot Bid','Loss Tender',
   'c0000000-0000-0000-0000-000000000018','00000000-0000-0000-0000-0000000000a2',
   650000,'exclusive',0,0,0,null,null)
on conflict (id) do nothing;

-- Contract-value witness fixtures (ADR-0070; migrations 0177, 0181, and 0183).
-- The witness exists so the money SoD can answer who authored a value before a Project Manager
-- turns that value into revenue: a senior/line-manager witness makes the happy path legal, while
-- 0181 refuses a PM who authored the value themselves and 0183 requires a human witness to remain
-- active. Seeding runs as postgres without a JWT, so the 0177 INSERT trigger records auth.uid()
-- as NULL. The witness columns therefore cannot be supplied in the INSERT column list: that same
-- trigger overwrites them. This separate UPDATE targets only the witness columns; because the trigger
-- is `UPDATE OF contract_value`, leaving contract_value out of the SET list means it does not fire
-- and does not clobber the fixture attribution.
--
-- DEFAULT: Mara (a1, Executive) witnesses every priced project. She outranks Diego (a2, Project
-- Manager), so may_approve_work_of(a1, a2) passes and the demo exercises the legitimate happy path.
-- SP-2408 (Meridian East Wing Solar Scoping, the low-value Leads deal) is the ONE intentional
-- exception: it is self-witnessed by its own PM, Diego (a2). Winning it as Diego must fail with
-- 0181's self-authored refusal; winning it as Mara, Priya, or Erin is the accountable-role path.
-- This deliberately makes the SoD reproducible instead of leaving it as an abstract control.
-- DO NOT 'fix' the seeded NULL/self-witness cases — they are intentional fixtures.
update projects
set contract_value_set_by = case
      when code = 'SP-2408' then '00000000-0000-0000-0000-0000000000a2'::uuid -- Diego, deliberate self-witness
      else '00000000-0000-0000-0000-0000000000a1'::uuid                         -- Mara, default witness
    end,
    contract_value_set_at = coalesce(
      (start_date - 1)::timestamptz,
      '2026-01-15T09:00:00Z'::timestamptz
    )
where contract_value > 0;

-- Win/loss backfill: contract refs + decided_at
update projects set
  customer_contract_ref = 'MSW-PO-2501', contract_date = '2025-08-15',
  decided_at = '2025-08-15T00:00:00Z'
  where id = '41000000-0000-0000-0000-000000000001'; -- SP-2401

update projects set
  customer_contract_ref = 'CFP-PO-2506', contract_date = '2025-05-20',
  decided_at = '2025-05-20T00:00:00Z'
  where id = '41000000-0000-0000-0000-000000000002'; -- SP-2402

update projects set
  customer_contract_ref = 'ACP-PO-2502', contract_date = '2025-02-10',
  decided_at = '2025-02-10T00:00:00Z'
  where id = '41000000-0000-0000-0000-000000000003'; -- SP-2403

update projects set
  customer_contract_ref = 'HLP-PO-2605', contract_date = '2026-05-01',
  decided_at = '2026-05-01T00:00:00Z'
  where id = '41000000-0000-0000-0000-000000000004'; -- SP-2404 Won, Pending KoM

update projects set
  decided_at = '2026-03-10T00:00:00Z'
  where id = '41000000-0000-0000-0000-000000000009'; -- SP-2409 Loss

-- Stale pipeline last_update (attention flag, mirrors AC-1117 / pgTAP 0057 pattern)
update projects set last_update = now() - interval '45 days'
  where id = '40000000-0000-0000-0000-000000000002'; -- P002 Northwind

-- e2e fixture win/loss backfill
update projects set
  customer_contract_ref = 'CPO-2026-001', contract_date = '2026-01-06',
  decided_at = '2026-01-06T00:00:00Z'
  where id = '40000000-0000-0000-0000-000000000001'; -- P001

update projects set
  customer_contract_ref = 'CPO-2026-003', contract_date = '2026-02-01',
  decided_at = '2026-02-01T00:00:00Z'
  where id = '40000000-0000-0000-0000-000000000004'; -- P003

update projects set
  decided_at = '2026-02-20T00:00:00Z'
  where id = '40000000-0000-0000-0000-000000000005'; -- P004 Loss


-- ============================================================
-- §F  budget_versions + budget_line_items
--     Pattern: insert Draft → insert line items → promote Active
--     Trigger enforce_draft_line_item rejects inserts on non-Draft versions.
-- ============================================================

-- ── Solar delivery projects ───────────────────────────────────────────────────

insert into budget_versions (id, project_id, version, name, status) values
  ('51000000-0000-0000-0000-000000000001','41000000-0000-0000-0000-000000000001',1,'Initial Budget','Archived'),
  ('51000000-0000-0000-0000-000000000002','41000000-0000-0000-0000-000000000001',2,'Revised Budget','Draft'),
  ('51000000-0000-0000-0000-000000000003','41000000-0000-0000-0000-000000000002',1,'Initial Budget','Draft'),
  ('51000000-0000-0000-0000-000000000004','41000000-0000-0000-0000-000000000003',1,'Initial Budget','Draft'),
  ('51000000-0000-0000-0000-000000000005','41000000-0000-0000-0000-000000000004',1,'Initial Budget','Draft')
on conflict (id) do nothing;

insert into budget_line_items
  (id, budget_version_id, category, description, budgeted_amount, actual_amount)
select vals.id, vals.bvid, vals.cat, vals.dsc, vals.budg, vals.act
from (values
  -- SP-2401 Revised (4,500,000 total — healthy)
  ('51000000-0000-0000-0000-000000001001'::uuid,'51000000-0000-0000-0000-000000000002'::uuid,
   'Materials'::budget_category,'PV modules — 7,800x 540W panels',2400000::numeric,1300000::numeric),
  ('51000000-0000-0000-0000-000000001002','51000000-0000-0000-0000-000000000002',
   'Equipment','String inverters & combiner boxes',700000,300000),
  ('51000000-0000-0000-0000-000000001003','51000000-0000-0000-0000-000000000002',
   'Subcontractors','Roof mounting structures & install',650000,250000),
  ('51000000-0000-0000-0000-000000001004','51000000-0000-0000-0000-000000000002',
   'Labor','Engineering & site supervision',400000,180000),
  ('51000000-0000-0000-0000-000000001005','51000000-0000-0000-0000-000000000002',
   'Permits & Fees','Grid connection & permits',150000,90000),
  ('51000000-0000-0000-0000-000000001006','51000000-0000-0000-0000-000000000002',
   'Contingency','Reserve',200000,0),
  -- SP-2402 Initial (6,900,000 total — at-risk: actuals run high)
  ('51000000-0000-0000-0000-000000002001','51000000-0000-0000-0000-000000000003',
   'Materials','PV modules — 11,200x 540W panels',3600000,3400000),
  ('51000000-0000-0000-0000-000000002002','51000000-0000-0000-0000-000000000003',
   'Equipment','Central inverters & transformers',1300000,1250000),
  ('51000000-0000-0000-0000-000000002003','51000000-0000-0000-0000-000000000003',
   'Subcontractors','Ground-mount piling & racking',1100000,1050000),
  ('51000000-0000-0000-0000-000000002004','51000000-0000-0000-0000-000000000003',
   'Labor','Engineering & construction crew',500000,470000),
  ('51000000-0000-0000-0000-000000002005','51000000-0000-0000-0000-000000000003',
   'Permits & Fees','Environmental & grid permits',200000,180000),
  ('51000000-0000-0000-0000-000000002006','51000000-0000-0000-0000-000000000003',
   'Contingency','Reserve',200000,40000),
  -- SP-2403 Close Out (3,000,000 — fully spent)
  ('51000000-0000-0000-0000-000000003001','51000000-0000-0000-0000-000000000004',
   'Materials','PV modules — 5,200x 540W panels',1500000,1500000),
  ('51000000-0000-0000-0000-000000003002','51000000-0000-0000-0000-000000000004',
   'Equipment','Carport inverters',600000,600000),
  ('51000000-0000-0000-0000-000000003003','51000000-0000-0000-0000-000000000004',
   'Subcontractors','Carport steel structures',650000,650000),
  ('51000000-0000-0000-0000-000000003004','51000000-0000-0000-0000-000000000004',
   'Labor','Engineering & install',200000,200000),
  ('51000000-0000-0000-0000-000000003005','51000000-0000-0000-0000-000000000004',
   'Contingency','Reserve',50000,0),
  -- SP-2404 Won, Pending KoM (5,800,000 — early spend)
  ('51000000-0000-0000-0000-000000004001','51000000-0000-0000-0000-000000000005',
   'Materials','PV modules — 10,200x 540W panels',3200000,180000),
  ('51000000-0000-0000-0000-000000004002','51000000-0000-0000-0000-000000000005',
   'Equipment','Central inverters & SCADA',1200000,0),
  ('51000000-0000-0000-0000-000000004003','51000000-0000-0000-0000-000000000005',
   'Subcontractors','Rooftop mounting & civil works',900000,0),
  ('51000000-0000-0000-0000-000000004004','51000000-0000-0000-0000-000000000005',
   'Labor','Engineering & commissioning',400000,80000),
  ('51000000-0000-0000-0000-000000004005','51000000-0000-0000-0000-000000000005',
   'Contingency','Reserve',100000,0)
) as vals(id,bvid,cat,dsc,budg,act)
join budget_versions bv on bv.id = vals.bvid and bv.status = 'Draft'
where not exists (select 1 from budget_line_items x where x.id = vals.id);

update budget_versions set status = 'Active'
  where id in (
    '51000000-0000-0000-0000-000000000002',
    '51000000-0000-0000-0000-000000000003',
    '51000000-0000-0000-0000-000000000004',
    '51000000-0000-0000-0000-000000000005');

-- ============================================================
-- §F.1  ⚑ MEDIUM-2 (money-safety audit round 7) — ONE PROJECT-YEAR WITH A GENUINELY PUSHED BUDGET.
--
-- `/projects/:id/budget` mounts the ERP projection panel, and the panel renders its money table only
-- when a fiscal year is ON RECORD for the Active version (`budget_version_erp_mirror.fiscal_year` —
-- the only in-DB authority for "which year was this budget filed under"). The seed had NO mirror row,
-- NO actuals snapshot and NO ETC anywhere, so after the round-6 year-scoping fix every seeded project
-- rendered the "no fiscal year on record" empty state and the money table NEVER MOUNTED. Both visual
-- oracles (AC-VISUAL-ICON-001 and the AC-MOBILE-OVERFLOW-001 no-bleed gate, which points at exactly
-- this route on MERIDIAN) were therefore measuring an empty panel — including for the responsive
-- stacked-card rework they were added to protect. "Gates green" was not evidence about that surface.
--
-- So Meridian's Active version (51..0002) is seeded as a real, landed push: the org employs the
-- `budget` domain on the erpnext tier, the categories are mapped to real ERP accounts, the mirror row
-- records the year, the ledger has actually been READ (`as_of` — without it every actual is NULL by
-- design, not zero), and one category carries a PMO ETC so the forward-view columns are exercised too.
-- ============================================================

-- The org employs ERPNext via an ACTIVE binding — without this the projection panel does not mount at
-- all (LOW-2a). ⚑ FR-BUD-006(a)/FR-BUD-010: employment is the BINDING, NEVER a
-- `domain_externally_owned('budget')` flip (budget is Posture B — PMO stays SoT and that row is
-- forbidden). The FE gate reads `status='active'`; the `get_budget_push_status` / dispatch authGuard
-- gates read `activated_at is not null` — set both so the seeded surface renders via the spec-faithful
-- signal.
--
-- ⚑ The credential-bearing fields carry the LOCAL-BENCH working values (site_url/secret_ref/version/
-- webhook + company) — byte-for-byte what every live-bench e2e helper (`_budHelpers`/`_sarHelpers`/…)
-- upserts. Those helpers snapshot the prior binding and RESTORE it on cleanup, so the seed's resting
-- values must be the working ones, not placeholders (a fake secret_ref would strand a later lane's push
-- as "credentials unresolved"). In plain local dev with no bench, the panel still RENDERS (gated on
-- `status='active'`); only a live push needs the bench, which is present exactly when the e2e run it.
insert into external_org_bindings (org_id, external_tier, site_url, secret_ref, webhook_secret_ref, version_major, config, status, connected_at, activated_at)
values
  ('00000000-0000-0000-0000-000000000001','erpnext','http://host.docker.internal:8080','local-bench','DEMO_ERP_WEBHOOK_SECRET',15,
   '{"company":"PMO Smoke Co"}'::jsonb,'active', now(), now())
on conflict (org_id, external_tier) do update set status = 'active', activated_at = now();

-- One applied company-defaults request, so the standing isolation proof can probe its by-id read and update (#1599 ECX-3).
insert into erp_company_default_requests (org_id, binding_id, external_tier, company, idempotency_key, chosen, state, requested_by, decided_at)
select b.org_id, b.id, b.external_tier, 'PMO Smoke Co', 'seed-company-defaults-1', '{}'::jsonb, 'applied',
       (select id from profiles where org_id = b.org_id and role = 'Admin' order by created_at limit 1), now()
  from external_org_bindings b
 where b.org_id = '00000000-0000-0000-0000-000000000001' and b.external_tier = 'erpnext'
on conflict (org_id, idempotency_key) do nothing;
insert into erp_cost_centre_mirror (org_id, company, erp_name, is_group, disabled)
values ('00000000-0000-0000-0000-000000000001', 'PMO Smoke Co', 'Main - PSC', false, false)
on conflict (org_id, company, erp_name) do nothing;

-- FR-BUD-110/111 + #768: PMO category → the client's own ERP account(s). An UNMAPPED category's actuals are
-- deliberately NULL ("no account to look at"), never 0 — 'Contingency' is left unmapped on purpose so the
-- seeded screen shows BOTH states side by side.
-- ⚑ An ERP account still belongs to ONE category (`unique (org_id, erp_account)`), and a category has at most
-- ONE push account (partial unique index, 0246). So these accounts MUST NOT collide with the ones the budget
-- e2e lane binds per run (`e2e/serial/_budHelpers.ts`: LABOR_ACCOUNT = 'Administrative Expenses - PSC',
-- LABOR_SIBLING_ACCOUNT = 'Travel Expenses - PSC', MATERIALS_ACCOUNT = 'Commission on Sales - PSC').
-- `on conflict do nothing` has no target on purpose: 0246 replaced the (org_id, category) constraint with a
-- partial index, which a bare conflict target cannot name.
insert into budget_category_account_map (org_id, category, erp_account, is_push_target) values
  ('00000000-0000-0000-0000-000000000001','Materials','Cost of Goods Sold - PSC', true),
  ('00000000-0000-0000-0000-000000000001','Labor','Salary - PSC', true),
  ('00000000-0000-0000-0000-000000000001','Equipment','Expenses Included In Asset Valuation - PSC', true),
  -- Mapped but with NO GL rows below -> a REAL, computed zero, which is a DIFFERENT fact from
  -- 'Contingency'/'Subcontractors' (unmapped -> unobtainable/NULL). The seeded screen shows all three.
  ('00000000-0000-0000-0000-000000000001','Permits & Fees','Entertainment Expenses - PSC', true),
  -- SP-2402's ledger Actual is complete for every budgeted category so the seeded risk signal
  -- remains valid under DD-MONEY completeness (mapped categories with no rows are known zero).
  ('00000000-0000-0000-0000-000000000001','Subcontractors','Subcontractor Costs - PSC', true),
  ('00000000-0000-0000-0000-000000000001','Contingency','Contingency Costs - PSC', true),
  -- #768: Labor's second, READ-ONLY account — its actuals count toward Labor, its budget is never pushed.
  -- No GL rows below, so no seeded figure changes; the account map shows a multi-account category.
  ('00000000-0000-0000-0000-000000000001','Labor','Payroll Allowances - PSC', false)
on conflict do nothing;

-- The landed push itself.
insert into budget_version_erp_mirror
  (org_id, budget_version_id, fiscal_year, push_state, erp_budget_name, erp_docstatus, pushed_at)
values
  ('00000000-0000-0000-0000-000000000001','51000000-0000-0000-0000-000000000002','2026',
   'pushed','BUDGET-2026-00001',1, now() - interval '3 days')
on conflict (org_id, budget_version_id, fiscal_year) do nothing;

-- The ERP ledger reading. `as_of` is the knowability test for every actual on the screen: with no
-- reading on record the column is UNOBTAINABLE (NULL), which is a different fact from a real zero.
insert into erp_actuals_snapshot
  (org_id, project_id, account, fiscal_year, debit, credit, net, as_of, snapshot_id)
values
  ('00000000-0000-0000-0000-000000000001','41000000-0000-0000-0000-000000000001',
   'Cost of Goods Sold - PSC','2026',1300000.00,0,1300000.00, now() - interval '1 day',
   '5a000000-0000-0000-0000-000000000001'),
  ('00000000-0000-0000-0000-000000000001','41000000-0000-0000-0000-000000000001',
   'Salary - PSC','2026',180000.00,0,180000.00, now() - interval '1 day',
   '5a000000-0000-0000-0000-000000000001'),
  ('00000000-0000-0000-0000-000000000001','41000000-0000-0000-0000-000000000001',
   'Expenses Included In Asset Valuation - PSC','2026',300000.00,0,300000.00, now() - interval '1 day',
   '5a000000-0000-0000-0000-000000000001'),
  -- Synthetic mapped ledger Actual keeps SP-2402 above its Active-budget risk threshold for UXS-013.
  ('00000000-0000-0000-0000-000000000001','41000000-0000-0000-0000-000000000002',
   'Salary - PSC','2026',7000000.00,0,7000000.00, now() - interval '1 day',
   '5a000000-0000-0000-0000-000000000001'),
  -- SP-2402 has a complete mapped-category read; mapped accounts without spend
  -- are explicit synthetic zeroes so the PM at-risk signal remains actionable.
  ('00000000-0000-0000-0000-000000000001','41000000-0000-0000-0000-000000000002',
   'Cost of Goods Sold - PSC','2026',0,0,0, now() - interval '1 day',
   '5a000000-0000-0000-0000-000000000001'),
  ('00000000-0000-0000-0000-000000000001','41000000-0000-0000-0000-000000000002',
   'Expenses Included In Asset Valuation - PSC','2026',0,0,0, now() - interval '1 day',
   '5a000000-0000-0000-0000-000000000001'),
  ('00000000-0000-0000-0000-000000000001','41000000-0000-0000-0000-000000000002',
   'Entertainment Expenses - PSC','2026',0,0,0, now() - interval '1 day',
   '5a000000-0000-0000-0000-000000000001'),
  ('00000000-0000-0000-0000-000000000001','41000000-0000-0000-0000-000000000002',
   'Subcontractor Costs - PSC','2026',100000.00,0,100000.00, now() - interval '1 day',
   '5a000000-0000-0000-0000-000000000001'),
  ('00000000-0000-0000-0000-000000000001','41000000-0000-0000-0000-000000000002',
   'Contingency Costs - PSC','2026',100000.00,0,100000.00, now() - interval '1 day',
   '5a000000-0000-0000-0000-000000000001')
  -- ⚑ NOTE the deliberate absence: 'Entertainment Expenses - PSC' (Permits & Fees) is MAPPED but has no
  -- row here, so its actual is a real, computed 0 — the third state.
on conflict do nothing;

-- Cascade's project milestones sum to the original $7.7m of billed work. Receipts
-- derive from each invoice's known balance, so their arithmetic stays in sync.
with milestones as (
  select * from (values
    (1, 400000, date '2025-06-15'), (2, 450000, date '2025-07-15'),
    (3, 500000, date '2025-08-15'), (4, 550000, date '2025-09-15'),
    (5, 600000, date '2025-10-15'), (6, 650000, date '2026-01-15'),
    (7, 650000, date '2026-02-15'), (8, 700000, date '2026-03-15'),
    (9, 650000, date '2026-04-15'), (10, 650000, date '2026-05-15'),
    (11, 600000, date '2026-06-01'), (12, 550000, date '2026-06-15'),
    (13, 400000, date '2026-07-01'), (14, 350000, date '2026-07-15')
  ) as m(k, amount, issued)
)
insert into sales_invoices
  (id, org_id, project_id, customer_id, si_number, invoice_date, erp_due_date,
   amount, tax_amount, tax_treatment, currency, status, erp_docstatus, erp_outstanding_amount, pmo_native)
select ('b5000000-0000-0000-0000-' || lpad(k::text,12,'0'))::uuid,
       '00000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000002',
       'c0000000-0000-0000-0000-000000000003', 'DEMO-SI-2402-' || lpad(k::text,3,'0'),
       issued, issued + 45,
       amount, 0, 'exclusive', 'USD', case when k <= 12 then 'Paid' else 'Unpaid' end, 1,
       case when k <= 12 then 0 when k = 13 then amount / 2 else amount end, false
from milestones on conflict (id) do nothing;

insert into incoming_payments
  (id, org_id, customer_id, sales_invoice_id, ip_number, date, amount, received_amount,
   withheld_amount, currency, status, erp_docstatus, pmo_native)
select ('b5010000-0000-0000-0000-' || right(si.id::text,12))::uuid, si.org_id, si.customer_id, si.id,
       replace(si.si_number, 'DEMO-SI-', 'DEMO-IP-'), si.invoice_date + 45,
       si.amount - si.erp_outstanding_amount, si.amount - si.erp_outstanding_amount,
       0, si.currency, 'Paid', 1, false
from sales_invoices si
where si.project_id = '41000000-0000-0000-0000-000000000002'
  and si.si_number like 'DEMO-SI-2402-%' and si.amount > si.erp_outstanding_amount
on conflict (id) do nothing;

-- The first live ERP ledger refresh replaces the whole snapshot generation, so synthetic actuals vanish on a connected bench.
insert into erp_actuals_snapshot (org_id, project_id, account, fiscal_year, debit, credit, net, as_of, snapshot_id)
select '00000000-0000-0000-0000-000000000001'::uuid, project_id::uuid, 'Salary - PSC', '2026', amount, 0, amount, now() - interval '1 day', '5a000000-0000-0000-0000-000000000001'::uuid
from (values ('41000000-0000-0000-0000-000000000004',260000), ('40000000-0000-0000-0000-000000000001',600000), ('41000000-0000-0000-0000-000000000003',2800000)) v(project_id,amount)
on conflict do nothing;

-- Monthly local-only demonstration facts; the newest invoice is unpaid, the next is partly paid and not due, and one older invoice is overdue.
with months as (
  select k, (public.org_current_month(o.default_timezone, now()) - make_interval(months => k))::date + 10 as issued,
         (330000 + 10000*k - case when k = 1 then 4000 else 0 end)::numeric as total
  from public.organizations o cross join generate_series(1,12) k
  where o.id = '00000000-0000-0000-0000-000000000001'
)
insert into sales_invoices (id, org_id, project_id, customer_id, si_number, invoice_date, erp_due_date, amount, tax_amount, tax_treatment, currency, status, erp_docstatus, erp_outstanding_amount, pmo_native)
select ('b5110000-0000-0000-0000-' || lpad(k::text,12,'0'))::uuid, '00000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000002',
       'DEMO-SI-2401-' || lpad(k::text,3,'0'), issued, case when k <= 2 then current_date + 30 when k in (5,9) then issued + 7 else issued + 20 end,
       total, 0, 'exclusive', 'USD', case when k <= 3 then 'Unpaid' else 'Paid' end, 1,
       case when k = 1 then total when k = 2 then total / 2 when k = 3 then total / 4 else 0 end, false
from months on conflict (id) do nothing;

-- Split a small part of the latest Meridian billing into one unknown-balance
-- invoice; total billed work remains unchanged and the unknown state stays visible.
insert into sales_invoices (id, org_id, project_id, customer_id, si_number, invoice_date, erp_due_date, amount, tax_amount, tax_treatment, currency, status, erp_docstatus, erp_outstanding_amount, pmo_native)
select 'b5130000-0000-0000-0000-000000000001', org_id, project_id, customer_id,
       'DEMO-SI-2401-013', invoice_date, erp_due_date, 330000 + 10000 - amount, 0, 'exclusive', currency, 'Unpaid', 1, null, false
from sales_invoices where id = 'b5110000-0000-0000-0000-000000000001'
on conflict (id) do nothing;

with months as (
  select k, si.invoice_date as issued, si.amount as total
  from generate_series(1,12) k
  join sales_invoices si on si.id = ('b5110000-0000-0000-0000-' || lpad(k::text,12,'0'))::uuid
), receipts as (
  select k, k as invoice_k, case when extract(month from issued) = 12 then issued + 20
                                      else (issued + interval '1 month')::date + 12 end as paid_date,
         case when k = 2 then total / 4 when k = 3 then total * 3 / 4 else total end as paid
  from months where k >= 2
  union all
  select 1, 2, current_date, total / 4 from months where k = 2
)
insert into incoming_payments (id, org_id, customer_id, sales_invoice_id, ip_number, date, amount, received_amount, withheld_amount, currency, status, erp_docstatus, pmo_native)
select ('b5120000-0000-0000-0000-' || lpad(k::text,12,'0'))::uuid, '00000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000002',
       ('b5110000-0000-0000-0000-' || lpad(invoice_k::text,12,'0'))::uuid, 'DEMO-IP-2401-' || lpad(k::text,3,'0'), paid_date, paid, paid, 0, 'USD', 'Paid', 1, false
from receipts on conflict (id) do nothing;

-- PMO's own forward estimate (FR-BUD-151) — never pushed to ERP (FR-BUD-160).
insert into budget_projections (org_id, project_id, fiscal_year, category, pmo_etc) values
  ('00000000-0000-0000-0000-000000000001','41000000-0000-0000-0000-000000000001','2026','Materials',1000000.00),
  ('00000000-0000-0000-0000-000000000001','41000000-0000-0000-0000-000000000001','2026','Labor',250000.00)
on conflict (org_id, project_id, fiscal_year, category) do nothing;

-- ── Pipeline/Loss budget stubs ────────────────────────────────────────────────

insert into budget_versions (id, project_id, version, name, status) values
  ('51000000-0000-0000-0000-000000000011','41000000-0000-0000-0000-000000000005',1,'Tender Budget','Draft'),
  ('51000000-0000-0000-0000-000000000012','41000000-0000-0000-0000-000000000006',1,'Tender Budget','Draft'),
  ('51000000-0000-0000-0000-000000000013','41000000-0000-0000-0000-000000000007',1,'Tender Budget','Draft'),
  ('51000000-0000-0000-0000-000000000014','41000000-0000-0000-0000-000000000008',1,'Scoping Budget','Draft'),
  ('51000000-0000-0000-0000-000000000015','41000000-0000-0000-0000-000000000009',1,'Pipeline Budget','Draft')
on conflict (id) do nothing;

insert into budget_line_items
  (id, budget_version_id, category, description, budgeted_amount, actual_amount)
select vals.id, vals.bvid, vals.cat, vals.dsc, vals.budg, vals.act
from (values
  ('51000000-0000-0000-0000-000000001101'::uuid,'51000000-0000-0000-0000-000000000011'::uuid,
   'Labor'::budget_category,'Tender preparation & design',4100000::numeric,0::numeric),
  ('51000000-0000-0000-0000-000000001201','51000000-0000-0000-0000-000000000012',
   'Labor','Tender preparation & design',2900000,0),
  ('51000000-0000-0000-0000-000000001301','51000000-0000-0000-0000-000000000013',
   'Labor','PQ tender preparation',4800000,0),
  ('51000000-0000-0000-0000-000000001401','51000000-0000-0000-0000-000000000014',
   'Labor','Scoping & feasibility',1800000,0),
  ('51000000-0000-0000-0000-000000001501','51000000-0000-0000-0000-000000000015',
   'Labor','Tender preparation',3200000,0)
) as vals(id,bvid,cat,dsc,budg,act)
join budget_versions bv on bv.id = vals.bvid and bv.status = 'Draft'
where not exists (select 1 from budget_line_items x where x.id = vals.id);

update budget_versions set status = 'Active'
  where id in (
    '51000000-0000-0000-0000-000000000011',
    '51000000-0000-0000-0000-000000000012',
    '51000000-0000-0000-0000-000000000013',
    '51000000-0000-0000-0000-000000000014',
    '51000000-0000-0000-0000-000000000015');

-- ── e2e isolation project budgets (P001, P002/SV-2310, P003, P004, P011, P012, P013) ──

insert into budget_versions (id, project_id, version, name, status) values
  ('50000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001',1,'Initial Budget','Archived'),
  ('50000000-0000-0000-0000-000000000002','40000000-0000-0000-0000-000000000001',2,'Revised Budget','Draft'),
  ('50000000-0000-0000-0000-000000000003','40000000-0000-0000-0000-000000000002',1,'Initial Budget','Draft'),
  ('50000000-0000-0000-0000-000000000004','40000000-0000-0000-0000-000000000004',1,'Initial Budget','Draft'),
  ('50000000-0000-0000-0000-000000000005','40000000-0000-0000-0000-000000000003',1,'Initial Budget','Draft'),
  ('50000000-0000-0000-0000-000000000006','40000000-0000-0000-0000-000000000005',1,'Tender Budget','Draft'),
  ('50000000-0000-0000-0000-000000000011','40000000-0000-0000-0000-000000000011',1,'Tender Budget','Draft'),
  ('50000000-0000-0000-0000-000000000012','40000000-0000-0000-0000-000000000012',1,'Tender Budget','Draft'),
  ('50000000-0000-0000-0000-000000000013','40000000-0000-0000-0000-000000000013',1,'Delivery Budget','Draft')
on conflict (id) do nothing;

insert into budget_line_items (budget_version_id, category, description, budgeted_amount, actual_amount) values
  ('50000000-0000-0000-0000-000000000002','Labor','Project team',2000000,1200000),
  ('50000000-0000-0000-0000-000000000002','Materials','Fit-out materials',1700000,900000),
  ('50000000-0000-0000-0000-000000000002','Contingency','Reserve',1000000,0),
  ('50000000-0000-0000-0000-000000000003','Labor','ERP implementation team',700000,0),
  ('50000000-0000-0000-0000-000000000003','Materials','Software licenses & infrastructure',300000,0),
  ('50000000-0000-0000-0000-000000000004','Labor','Platform development team',1400000,1200000),
  ('50000000-0000-0000-0000-000000000004','Materials','Infrastructure & tooling',400000,500000),
  ('50000000-0000-0000-0000-000000000004','Contingency','Reserve',200000,200000),
  ('50000000-0000-0000-0000-000000000005','Labor','Program management',250000,0),
  ('50000000-0000-0000-0000-000000000005','Subcontractors','Field delivery partners',350000,0),
  ('50000000-0000-0000-0000-000000000006','Labor','Tender preparation',5000,0),
  ('50000000-0000-0000-0000-000000000011','Labor','Survey preparation',950000,0),
  ('50000000-0000-0000-0000-000000000012','Labor','Tender preparation',1000000,0),
  ('50000000-0000-0000-0000-000000000013','Labor','Delivery works',2000000,0);

update budget_versions set status = 'Active'
  where id in (
    '50000000-0000-0000-0000-000000000002',
    '50000000-0000-0000-0000-000000000003',
    '50000000-0000-0000-0000-000000000004',
    '50000000-0000-0000-0000-000000000005',
    '50000000-0000-0000-0000-000000000006',
    '50000000-0000-0000-0000-000000000011',
    '50000000-0000-0000-0000-000000000012',
    '50000000-0000-0000-0000-000000000013');


-- ============================================================
-- §G  project_milestones — 4-phase EPC model per delivery project
--     Weights: Engineering 15 / Procurement 35 / Construction 40 / Commissioning 10
-- ============================================================

insert into project_milestones
  (id, project_id, name, sort_order, target_date, weight, input_pct)
values
  -- ── SP-2401 (Meridian Steelworks — healthy, ~50% delivery) ──────────────────
  -- Engineering 100% (2/2 Done tasks), Procurement ~71% (5/7 Done), Construction 25% (1/4), Comm 0%
  ('71000000-0000-0000-0000-000000000001','41000000-0000-0000-0000-000000000001',
   'Engineering Design', 1,'2025-10-15',15,null),
  ('71000000-0000-0000-0000-000000000002','41000000-0000-0000-0000-000000000001',
   'Procurement',        2,'2026-01-31',35,null),
  ('71000000-0000-0000-0000-000000000003','41000000-0000-0000-0000-000000000001',
   'Construction',       3,'2026-04-30',40,null),
  ('71000000-0000-0000-0000-000000000004','41000000-0000-0000-0000-000000000001',
   'Commissioning & Grid Connection',4,'2026-06-30',10,null),

  -- ── SP-2402 (Cascade Foods — at-risk, behind schedule) ──────────────────────
  -- Engineering 100%, Procurement 100%, Construction: input_pct=70 (PM) vs 40% calc (2/5 Done) DIVERGE
  -- target_dates PAST-DUE to show schedule pressure; project overran to 2026-07-31
  ('71000000-0000-0000-0000-000000000005','41000000-0000-0000-0000-000000000002',
   'Engineering Design', 1,'2025-08-15',15,null),
  ('71000000-0000-0000-0000-000000000006','41000000-0000-0000-0000-000000000002',
   'Procurement',        2,'2025-11-30',35,null),
  ('71000000-0000-0000-0000-000000000007','41000000-0000-0000-0000-000000000002',
   'Construction',       3,'2026-04-16',40,70),
  ('71000000-0000-0000-0000-000000000008','41000000-0000-0000-0000-000000000002',
   'Commissioning & Grid Connection',4,'2026-07-15',10,null),

  -- ── SP-2403 (Atlas Chemicals — Close Out, 100%) ───────────────────────────────
  ('71000000-0000-0000-0000-000000000009','41000000-0000-0000-0000-000000000003',
   'Engineering Design', 1,'2025-04-15',15,null),
  ('71000000-0000-0000-0000-000000000010','41000000-0000-0000-0000-000000000003',
   'Procurement',        2,'2025-06-30',35,null),
  ('71000000-0000-0000-0000-000000000011','41000000-0000-0000-0000-000000000003',
   'Construction',       3,'2025-10-31',40,null),
  ('71000000-0000-0000-0000-000000000012','41000000-0000-0000-0000-000000000003',
   'Commissioning & Grid Connection',4,'2025-12-15',10,null),

  -- ── SP-2404 (Harbor Logistics — Won, ~20% delivery) ──────────────────────────
  ('71000000-0000-0000-0000-000000000013','41000000-0000-0000-0000-000000000004',
   'Engineering Design', 1,'2026-07-31',15,null),
  ('71000000-0000-0000-0000-000000000014','41000000-0000-0000-0000-000000000004',
   'Procurement',        2,'2026-10-31',35,null),
  ('71000000-0000-0000-0000-000000000015','41000000-0000-0000-0000-000000000004',
   'Construction',       3,'2026-12-31',40,null),
  ('71000000-0000-0000-0000-000000000016','41000000-0000-0000-0000-000000000004',
   'Commissioning & Grid Connection',4,'2027-02-28',10,null)

on conflict (id) do update set
  name=excluded.name, sort_order=excluded.sort_order,
  target_date=excluded.target_date, weight=excluded.weight, input_pct=excluded.input_pct;


-- ============================================================
-- §H  tasks — EPC phases for all 4 delivery projects
--     SP-2401: ~50% — ENG done, PROC 5/7, CONST 1/4, COMM 0
--     SP-2402: at-risk — ENG done, PROC done, CONST 2/5+In Progress, COMM not started
--     SP-2403: Close Out — all Done
--     SP-2404: Won — ENG 1/2 In Progress, rest To Do
--     Plus undated tasks (Gantt undated footer) and e2e fixture tasks
-- ============================================================

insert into tasks (id, project_id, name, start_date, end_date, assignee_id, status) values

  -- ── SP-2401 Engineering Design (2 Done) ─────────────────────────────────────
  ('81000000-0000-0000-0000-000000000001','41000000-0000-0000-0000-000000000001',
   'ENG — Detail Design Package','2025-09-01','2025-10-10','00000000-0000-0000-0000-0000000000a4','Done'),
  ('81000000-0000-0000-0000-000000000002','41000000-0000-0000-0000-000000000001',
   'ENG — Single Line Diagram','2025-09-01','2025-09-25','00000000-0000-0000-0000-0000000000a4','Done'),

  -- ── SP-2401 Procurement (5 Done + 2 In Progress = 5/7) ──────────────────────
  ('81000000-0000-0000-0000-000000000003','41000000-0000-0000-0000-000000000001',
   'PROC — Issue RFQ for Panels & Inverters','2025-10-11','2025-10-25','00000000-0000-0000-0000-0000000000a2','Done'),
  ('81000000-0000-0000-0000-000000000004','41000000-0000-0000-0000-000000000001',
   'PROC — Evaluate Panel Vendor Quotations','2025-10-15','2025-10-31','00000000-0000-0000-0000-0000000000a2','Done'),
  ('81000000-0000-0000-0000-000000000005','41000000-0000-0000-0000-000000000001',
   'PROC — Place PV Module Purchase Order','2025-11-01','2025-11-10','00000000-0000-0000-0000-0000000000a2','Done'),
  ('81000000-0000-0000-0000-000000000006','41000000-0000-0000-0000-000000000001',
   'PROC — Confirm Inverter Delivery Schedule','2025-11-05','2025-11-15','00000000-0000-0000-0000-0000000000a2','Done'),
  ('81000000-0000-0000-0000-000000000007','41000000-0000-0000-0000-000000000001',
   'PROC — Receive & Inspect PV Modules at Site','2025-12-15','2025-12-30','00000000-0000-0000-0000-0000000000a4','Done'),
  ('81000000-0000-0000-0000-000000000008','41000000-0000-0000-0000-000000000001',
   'PROC — Panel & Inverter Procurement','2025-10-11','2026-01-31','00000000-0000-0000-0000-0000000000a2','In Progress'),
  ('81000000-0000-0000-0000-000000000009','41000000-0000-0000-0000-000000000001',
   'PROC — Mounting Structure Procurement','2025-10-11','2026-01-31','00000000-0000-0000-0000-0000000000a2','In Progress'),
  -- AC-SCA-014 isolation: dedicated In-Progress task on SP-2401 (reserved for this spec)
  ('81000000-0000-0000-0000-000000000019','41000000-0000-0000-0000-000000000001',
   'PROC — AC-SCA-014 Dedicated Procurement Task','2025-10-11','2026-01-31','00000000-0000-0000-0000-0000000000a2','In Progress'),

  -- ── SP-2401 Construction (1 Done + 3 To Do = 1/4) ───────────────────────────
  ('81000000-0000-0000-0000-000000000010','41000000-0000-0000-0000-000000000001',
   'CONST — Site Survey & Geotech Rooftop','2026-01-05','2026-01-25','00000000-0000-0000-0000-0000000000a4','Done'),
  ('81000000-0000-0000-0000-000000000011','41000000-0000-0000-0000-000000000001',
   'CONST — Structural Load Calc & Racking Design','2026-01-26','2026-02-20','00000000-0000-0000-0000-0000000000a4','To Do'),
  ('81000000-0000-0000-0000-000000000012','41000000-0000-0000-0000-000000000001',
   'CONST — Roof Mounting Install','2026-02-21','2026-04-15','00000000-0000-0000-0000-0000000000a4','To Do'),
  ('81000000-0000-0000-0000-000000000013','41000000-0000-0000-0000-000000000001',
   'CONST — Electrical Termination','2026-04-16','2026-04-30','00000000-0000-0000-0000-0000000000a4','To Do'),

  -- ── SP-2401 Commissioning (3 To Do = 0/3) ───────────────────────────────────
  ('81000000-0000-0000-0000-000000000014','41000000-0000-0000-0000-000000000001',
   'COMM — Inverter Energization & String Testing','2026-05-01','2026-05-31','00000000-0000-0000-0000-0000000000a4','To Do'),
  ('81000000-0000-0000-0000-000000000015','41000000-0000-0000-0000-000000000001',
   'COMM — Grid Interconnection Witness Test','2026-06-01','2026-06-15','00000000-0000-0000-0000-0000000000a4','To Do'),
  ('81000000-0000-0000-0000-000000000016','41000000-0000-0000-0000-000000000001',
   'COMM — Performance Ratio Test & Handover','2026-06-16','2026-06-30','00000000-0000-0000-0000-0000000000a4','To Do'),

  -- ── SP-2401 undated tasks (Gantt footer) ────────────────────────────────────
  ('81000000-0000-0000-0000-000000000017','41000000-0000-0000-0000-000000000001',
   'Risk register update',null,null,'00000000-0000-0000-0000-0000000000a2','To Do'),
  ('81000000-0000-0000-0000-000000000018','41000000-0000-0000-0000-000000000001',
   'Stakeholder communication plan',null,null,'00000000-0000-0000-0000-0000000000a2','To Do'),

  -- ── SP-2402 Engineering Design (2 Done) ─────────────────────────────────────
  ('81000000-0000-0000-0000-000000000021','41000000-0000-0000-0000-000000000002',
   'ENG — Detail Design Package','2025-06-01','2025-07-15','00000000-0000-0000-0000-0000000000a4','Done'),
  ('81000000-0000-0000-0000-000000000022','41000000-0000-0000-0000-000000000002',
   'ENG — Single Line Diagram','2025-06-01','2025-06-30','00000000-0000-0000-0000-0000000000a4','Done'),

  -- ── SP-2402 Procurement (4 Done = 4/4) ──────────────────────────────────────
  ('81000000-0000-0000-0000-000000000023','41000000-0000-0000-0000-000000000002',
   'PROC — Panel & Inverter Procurement','2025-07-16','2025-09-30','00000000-0000-0000-0000-0000000000a2','Done'),
  ('81000000-0000-0000-0000-000000000024','41000000-0000-0000-0000-000000000002',
   'PROC — Mounting Structure Procurement','2025-07-16','2025-10-31','00000000-0000-0000-0000-0000000000a2','Done'),
  ('81000000-0000-0000-0000-000000000025','41000000-0000-0000-0000-000000000002',
   'PROC — Receive & Inspect Central Inverters','2025-09-15','2025-09-30','00000000-0000-0000-0000-0000000000a4','Done'),
  ('81000000-0000-0000-0000-000000000026','41000000-0000-0000-0000-000000000002',
   'PROC — Confirm HV Cable & Grid-Kit Delivery','2025-10-01','2025-10-15','00000000-0000-0000-0000-0000000000a2','Done'),

  -- ── SP-2402 Construction (2 Done + 1 In Progress + 2 To Do = 2/5 calc, input=70%) ──
  ('81000000-0000-0000-0000-000000000027','41000000-0000-0000-0000-000000000002',
   'CONST — Site Survey & Geotech Field Block A','2025-10-16','2025-11-10','00000000-0000-0000-0000-0000000000a4','Done'),
  ('81000000-0000-0000-0000-000000000028','41000000-0000-0000-0000-000000000002',
   'CONST — Drive Steel Piles Block A (600 piles)','2025-11-11','2026-01-15','00000000-0000-0000-0000-0000000000a4','Done'),
  ('81000000-0000-0000-0000-000000000029','41000000-0000-0000-0000-000000000002',
   'CONST — Mount PV Array Block B Racking','2026-01-16','2026-03-31','00000000-0000-0000-0000-0000000000a4','In Progress'),
  ('81000000-0000-0000-0000-000000000030','41000000-0000-0000-0000-000000000002',
   'CONST — Ground Mounting Install','2025-11-01','2026-03-31','00000000-0000-0000-0000-0000000000a4','In Progress'),
  ('81000000-0000-0000-0000-000000000031','41000000-0000-0000-0000-000000000002',
   'CONST — Electrical Termination & HV Connection','2026-03-01','2026-04-30','00000000-0000-0000-0000-0000000000a4','To Do'),

  -- ── SP-2402 Commissioning (3 To Do — overrunning, revised to Jun-Jul 2026) ──
  ('81000000-0000-0000-0000-000000000032','41000000-0000-0000-0000-000000000002',
   'COMM — Install DC String Cabling All Blocks','2026-05-16','2026-06-15','00000000-0000-0000-0000-0000000000a4','To Do'),
  ('81000000-0000-0000-0000-000000000033','41000000-0000-0000-0000-000000000002',
   'COMM — Inverter Energization & Relay Test','2026-06-16','2026-06-30','00000000-0000-0000-0000-0000000000a4','To Do'),
  ('81000000-0000-0000-0000-000000000034','41000000-0000-0000-0000-000000000002',
   'COMM — Grid Interconnection Witness Test','2026-07-01','2026-07-15','00000000-0000-0000-0000-0000000000a4','To Do'),

  -- ── SP-2402 undated tasks ────────────────────────────────────────────────────
  ('81000000-0000-0000-0000-000000000035','41000000-0000-0000-0000-000000000002',
   'Subcontractor performance review',null,null,'00000000-0000-0000-0000-0000000000a2','To Do'),

  -- ── SP-2403 Close Out — All Done ─────────────────────────────────────────────
  ('81000000-0000-0000-0000-000000000041','41000000-0000-0000-0000-000000000003',
   'ENG — Site Survey & Geotech Assessment','2025-03-01','2025-03-20','00000000-0000-0000-0000-0000000000a4','Done'),
  ('81000000-0000-0000-0000-000000000042','41000000-0000-0000-0000-000000000003',
   'ENG — Detail Design Package Carport 2.8 MW','2025-03-01','2025-04-15','00000000-0000-0000-0000-0000000000a4','Done'),
  ('81000000-0000-0000-0000-000000000043','41000000-0000-0000-0000-000000000003',
   'PROC — Place PV Module & Inverter Purchase Orders','2025-04-16','2025-04-30','00000000-0000-0000-0000-0000000000a2','Done'),
  ('81000000-0000-0000-0000-000000000044','41000000-0000-0000-0000-000000000003',
   'PROC — Receive Carport Steel Structures on Site','2025-05-01','2025-05-31','00000000-0000-0000-0000-0000000000a4','Done'),
  ('81000000-0000-0000-0000-000000000045','41000000-0000-0000-0000-000000000003',
   'CONST — Erect Carport Steel Columns & Beams','2025-06-01','2025-08-15','00000000-0000-0000-0000-0000000000a4','Done'),
  ('81000000-0000-0000-0000-000000000046','41000000-0000-0000-0000-000000000003',
   'CONST — Mount PV Panels on Carport Structure','2025-08-16','2025-10-10','00000000-0000-0000-0000-0000000000a4','Done'),
  ('81000000-0000-0000-0000-000000000047','41000000-0000-0000-0000-000000000003',
   'CONST — Install DC String Cabling & Combiner Boxes','2025-09-01','2025-10-31','00000000-0000-0000-0000-0000000000a4','Done'),
  ('81000000-0000-0000-0000-000000000048','41000000-0000-0000-0000-000000000003',
   'COMM — Inverter Energization & String Testing','2025-11-01','2025-11-25','00000000-0000-0000-0000-0000000000a4','Done'),
  ('81000000-0000-0000-0000-000000000049','41000000-0000-0000-0000-000000000003',
   'COMM — Grid Interconnection Witness Test & Handover','2025-11-26','2025-12-15','00000000-0000-0000-0000-0000000000a4','Done'),

  -- ── SP-2404 Won, Pending KoM (1 In Progress + rest To Do = ~20%) ─────────────
  ('81000000-0000-0000-0000-000000000051','41000000-0000-0000-0000-000000000004',
   'ENG — Site Survey & Geotech Rooftop','2026-05-01','2026-05-31','00000000-0000-0000-0000-0000000000a4','In Progress'),
  ('81000000-0000-0000-0000-000000000052','41000000-0000-0000-0000-000000000004',
   'ENG — Detail Design Package 5.5 MW','2026-05-15','2026-07-31','00000000-0000-0000-0000-0000000000a4','To Do'),
  ('81000000-0000-0000-0000-000000000053','41000000-0000-0000-0000-000000000004',
   'PROC — Issue RFQ Panels & Inverters','2026-07-01','2026-08-15','00000000-0000-0000-0000-0000000000a2','To Do'),
  ('81000000-0000-0000-0000-000000000054','41000000-0000-0000-0000-000000000004',
   'PROC — Panel & Inverter Procurement','2026-08-01','2026-10-31','00000000-0000-0000-0000-0000000000a2','To Do'),
  ('81000000-0000-0000-0000-000000000055','41000000-0000-0000-0000-000000000004',
   'CONST — Roof Mounting Install','2026-11-01','2026-12-31','00000000-0000-0000-0000-0000000000a4','To Do'),
  ('81000000-0000-0000-0000-000000000056','41000000-0000-0000-0000-000000000004',
   'COMM — Commissioning & Grid Connection','2027-01-01','2027-02-28','00000000-0000-0000-0000-0000000000a4','To Do'),
  -- Undated
  ('81000000-0000-0000-0000-000000000057','41000000-0000-0000-0000-000000000004',
   'KoM preparation & internal kick-off',null,null,'00000000-0000-0000-0000-0000000000a2','To Do'),

  -- ── e2e fixture tasks (P001, preserved from original seed) ───────────────────
  ('80000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001',
   'Demolition','2026-01-06','2026-02-06','00000000-0000-0000-0000-0000000000a4','Done'),
  ('80000000-0000-0000-0000-000000000002','40000000-0000-0000-0000-000000000001',
   'Fit-out','2026-02-09','2026-06-30','00000000-0000-0000-0000-0000000000a4','In Progress')

on conflict (id) do nothing;

-- ── completion dates for the S-curve actual line (ADR-0032 / migration 0034) ──
-- The `stamp_task_completed_at` trigger stamps `now()` on every INSERT-as-Done, so the
-- Done tasks above would all complete "today" → the S-curve actual line collapses to a
-- single dot. For a believable demo, give each Done task a historical completion date =
-- its scheduled finish (`end_date`), exactly as the migration-0034 backfill does for real
-- pre-existing prod data. Trigger disabled so it doesn't overwrite with now(); re-enabled
-- after. (Local/demo seed only — never prod business data; see docs/environments.md.)
alter table tasks disable trigger trg_stamp_task_completed_at;
update tasks set completed_at = task_completion_proxy(end_date, created_at) where status = 'Done';
alter table tasks enable trigger trg_stamp_task_completed_at;

-- ── task_dependencies ────────────────────────────────────────────────────────

-- Priorities and two subtasks on SP-2401, so the task tree and priority badges can be seen on a rendered screen.
update tasks set priority = 'Urgent' where id in ('81000000-0000-0000-0000-000000000016');
update tasks set priority = 'High'   where id in ('81000000-0000-0000-0000-000000000017','81000000-0000-0000-0000-000000000001');
update tasks set priority = 'Normal' where id in ('81000000-0000-0000-0000-000000000018','81000000-0000-0000-0000-000000000002');
insert into tasks (id, project_id, name, start_date, end_date, assignee_id, status, parent_task_id) values
  ('81000000-0000-0000-0000-0000000000f1','41000000-0000-0000-0000-000000000001',
   'Review open risks with site team',null,null,'00000000-0000-0000-0000-0000000000a2','To Do','81000000-0000-0000-0000-000000000017'),
  ('81000000-0000-0000-0000-0000000000f2','41000000-0000-0000-0000-000000000001',
   'Update mitigation owners',null,null,'00000000-0000-0000-0000-0000000000a2','To Do','81000000-0000-0000-0000-000000000017');

insert into task_dependencies (task_id, depends_on_id) values
  -- SP-2401: PROC depends on ENG-Detail, CONST depends on PROC-Panel, COMM depends on CONST-Mount
  ('81000000-0000-0000-0000-000000000003','81000000-0000-0000-0000-000000000001'),
  ('81000000-0000-0000-0000-000000000008','81000000-0000-0000-0000-000000000001'),
  ('81000000-0000-0000-0000-000000000009','81000000-0000-0000-0000-000000000001'),
  ('81000000-0000-0000-0000-000000000010','81000000-0000-0000-0000-000000000008'),
  ('81000000-0000-0000-0000-000000000012','81000000-0000-0000-0000-000000000010'),
  ('81000000-0000-0000-0000-000000000014','81000000-0000-0000-0000-000000000012'),
  -- SP-2402: chain
  ('81000000-0000-0000-0000-000000000023','81000000-0000-0000-0000-000000000021'),
  ('81000000-0000-0000-0000-000000000024','81000000-0000-0000-0000-000000000021'),
  ('81000000-0000-0000-0000-000000000027','81000000-0000-0000-0000-000000000023'),
  ('81000000-0000-0000-0000-000000000030','81000000-0000-0000-0000-000000000024'),
  ('81000000-0000-0000-0000-000000000032','81000000-0000-0000-0000-000000000029'),
  -- SP-2404: ENG→PROC→CONST→COMM
  ('81000000-0000-0000-0000-000000000053','81000000-0000-0000-0000-000000000051'),
  ('81000000-0000-0000-0000-000000000055','81000000-0000-0000-0000-000000000054'),
  ('81000000-0000-0000-0000-000000000056','81000000-0000-0000-0000-000000000055'),
  -- e2e P001 fixture
  ('80000000-0000-0000-0000-000000000002','80000000-0000-0000-0000-000000000001')
on conflict (task_id, depends_on_id) do nothing;

-- ── Wire tasks to milestones ──────────────────────────────────────────────────

-- SP-2401
update tasks set milestone_id = '71000000-0000-0000-0000-000000000001'
  where id in ('81000000-0000-0000-0000-000000000001','81000000-0000-0000-0000-000000000002');
update tasks set milestone_id = '71000000-0000-0000-0000-000000000002'
  where id in ('81000000-0000-0000-0000-000000000003','81000000-0000-0000-0000-000000000004',
               '81000000-0000-0000-0000-000000000005','81000000-0000-0000-0000-000000000006',
               '81000000-0000-0000-0000-000000000007','81000000-0000-0000-0000-000000000008',
               '81000000-0000-0000-0000-000000000009','81000000-0000-0000-0000-000000000019');
update tasks set milestone_id = '71000000-0000-0000-0000-000000000003'
  where id in ('81000000-0000-0000-0000-000000000010','81000000-0000-0000-0000-000000000011',
               '81000000-0000-0000-0000-000000000012','81000000-0000-0000-0000-000000000013');
update tasks set milestone_id = '71000000-0000-0000-0000-000000000004'
  where id in ('81000000-0000-0000-0000-000000000014','81000000-0000-0000-0000-000000000015',
               '81000000-0000-0000-0000-000000000016');
-- SP-2402
update tasks set milestone_id = '71000000-0000-0000-0000-000000000005'
  where id in ('81000000-0000-0000-0000-000000000021','81000000-0000-0000-0000-000000000022');
update tasks set milestone_id = '71000000-0000-0000-0000-000000000006'
  where id in ('81000000-0000-0000-0000-000000000023','81000000-0000-0000-0000-000000000024',
               '81000000-0000-0000-0000-000000000025','81000000-0000-0000-0000-000000000026');
update tasks set milestone_id = '71000000-0000-0000-0000-000000000007'
  where id in ('81000000-0000-0000-0000-000000000027','81000000-0000-0000-0000-000000000028',
               '81000000-0000-0000-0000-000000000029','81000000-0000-0000-0000-000000000030',
               '81000000-0000-0000-0000-000000000031');
update tasks set milestone_id = '71000000-0000-0000-0000-000000000008'
  where id in ('81000000-0000-0000-0000-000000000032','81000000-0000-0000-0000-000000000033',
               '81000000-0000-0000-0000-000000000034');
-- SP-2403
update tasks set milestone_id = '71000000-0000-0000-0000-000000000009'
  where id in ('81000000-0000-0000-0000-000000000041','81000000-0000-0000-0000-000000000042');
update tasks set milestone_id = '71000000-0000-0000-0000-000000000010'
  where id in ('81000000-0000-0000-0000-000000000043','81000000-0000-0000-0000-000000000044');
update tasks set milestone_id = '71000000-0000-0000-0000-000000000011'
  where id in ('81000000-0000-0000-0000-000000000045','81000000-0000-0000-0000-000000000046',
               '81000000-0000-0000-0000-000000000047');
update tasks set milestone_id = '71000000-0000-0000-0000-000000000012'
  where id in ('81000000-0000-0000-0000-000000000048','81000000-0000-0000-0000-000000000049');
-- SP-2404
update tasks set milestone_id = '71000000-0000-0000-0000-000000000013'
  where id in ('81000000-0000-0000-0000-000000000051','81000000-0000-0000-0000-000000000052');
update tasks set milestone_id = '71000000-0000-0000-0000-000000000014'
  where id in ('81000000-0000-0000-0000-000000000053','81000000-0000-0000-0000-000000000054');
update tasks set milestone_id = '71000000-0000-0000-0000-000000000015'
  where id = '81000000-0000-0000-0000-000000000055';
update tasks set milestone_id = '71000000-0000-0000-0000-000000000016'
  where id = '81000000-0000-0000-0000-000000000056';


-- ============================================================
-- §I  procurements — solar P2P lifecycle across delivery projects
--     Plus all original e2e isolation fixtures (PROC-2026-001..008) PRESERVED
-- ============================================================

-- ── Solar procurement headers ─────────────────────────────────────────────────

insert into procurements
  (id, code, title, project_id, requested_by_id, status, total_value, vendor_id, created_at)
values
  -- SP-2401 healthy flagship: Paid / Ordered / Vendor Quoted / Approved
  ('61000000-0000-0000-0000-000000000001','SP2401-001',
   'PV Modules — Meridian 4.2 MW',
   '41000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000a2',
   'Paid',1680000,'c0000000-0000-0000-0000-000000000008','2025-09-10T00:00:00Z'),
  ('61000000-0000-0000-0000-000000000002','SP2401-002',
   'String Inverters & Combiner Boxes',
   '41000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000a2',
   'Ordered',680000,'c0000000-0000-0000-0000-000000000009','2025-10-05T00:00:00Z'),
  ('61000000-0000-0000-0000-000000000003','SP2401-003',
   'Roof Mounting Structures',
   '41000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000a2',
   'Vendor Quoted',540000,null,'2025-11-01T00:00:00Z'),
  ('61000000-0000-0000-0000-000000000004','SP2401-004',
   'DC/AC Cabling & Balance of System',
   '41000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000a2',
   'Approved',150000,null,'2026-01-10T00:00:00Z'),

  -- SP-2402 at-risk: Paid / Ordered / Received / Requested
  -- committed (Ordered+Received+Paid) = 3,700,000+1,350,000+1,250,000 = 6,300,000 vs 6,900,000 budget
  ('61000000-0000-0000-0000-000000000005','SP2402-001',
   'PV Modules — Cascade 6.0 MW',
   '41000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-0000000000a2',
   'Paid',3700000,'c0000000-0000-0000-0000-000000000008','2025-06-10T00:00:00Z'),
  ('61000000-0000-0000-0000-000000000006','SP2402-002',
   'Central Inverters & Transformers',
   '41000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-0000000000a2',
   'Ordered',1350000,'c0000000-0000-0000-0000-000000000009','2025-08-02T00:00:00Z'),
  ('61000000-0000-0000-0000-000000000007','SP2402-003',
   'Ground-Mount Piling & Racking',
   '41000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-0000000000a2',
   'Received',1250000,'c0000000-0000-0000-0000-000000000010','2025-08-20T00:00:00Z'),
  ('61000000-0000-0000-0000-000000000008','SP2402-004',
   'HV Cabling & Grid Connection Kit',
   '41000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-0000000000a4',
   'Requested',210000,null,now() - interval '3 days'),

  -- SP-2403 Close Out: two Paid
  ('61000000-0000-0000-0000-000000000009','SP2403-001',
   'PV Modules — Atlas 2.8 MW',
   '41000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-0000000000a2',
   'Paid',1440000,'c0000000-0000-0000-0000-000000000008','2025-04-01T00:00:00Z'),
  ('61000000-0000-0000-0000-000000000010','SP2403-002',
   'Carport Steel Structures & Mounting',
   '41000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-0000000000a2',
   'Paid',630000,'c0000000-0000-0000-0000-000000000010','2025-05-05T00:00:00Z'),

  -- SP-2404 Won: one early Draft + one Requested awaiting approval
  ('61000000-0000-0000-0000-000000000011','SP2404-001',
   'EPC Scope Definition & Initial RFQ',
   '41000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-0000000000a2',
   'Draft',100000,null,'2026-05-10T00:00:00Z'),
  ('61000000-0000-0000-0000-000000000012','SP2404-002',
   'Preliminary PV Module Order — 200 panels',
   '41000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-0000000000a4',
   'Requested',56000,null,now() - interval '8 days')
on conflict (id) do nothing;

-- ── procurement_items (solar-themed line items) ───────────────────────────────

insert into procurement_items
  (id, procurement_id, name, description, quantity, rate) values
  -- SP2401-001 Paid: 6,000x panels @ $280
  ('61000000-0000-0000-0000-000000001001','61000000-0000-0000-0000-000000000001',
   '540W Monocrystalline Panel','SunVolt SVX-540 bifacial panel',6000,280),
  -- SP2401-002 Ordered: 24x inverters + 8x combiners
  ('61000000-0000-0000-0000-000000001002','61000000-0000-0000-0000-000000000002',
   'String Inverter 50kW','VoltEdge VSI-50 string inverter',24,25000),
  ('61000000-0000-0000-0000-000000001003','61000000-0000-0000-0000-000000000002',
   'DC Combiner Box 16-string','VoltEdge CB-16 combiner',8,10000),
  -- SP2401-003 Vendor Quoted: mounting lots
  ('61000000-0000-0000-0000-000000001004','61000000-0000-0000-0000-000000000003',
   'L-foot & Rail Mounting Kit','Racking per 10 kW block',420,1285.71),
  -- SP2401-004 Approved: cabling
  ('61000000-0000-0000-0000-000000001005','61000000-0000-0000-0000-000000000004',
   'DC Cable 6mm twin-core','CableCore 6mm per 100m roll',300,500),
  -- SP2402-001 Paid: 12,000x panels
  ('61000000-0000-0000-0000-000000001006','61000000-0000-0000-0000-000000000005',
   '540W Monocrystalline Panel','SunVolt SVX-540 bifacial panel',12000,308.33),
  -- SP2402-002 Ordered: 4x central inverters
  ('61000000-0000-0000-0000-000000001007','61000000-0000-0000-0000-000000000006',
   'Central Inverter 500kW','VoltEdge VCI-500',4,337500),
  -- SP2402-003 Received: ground-mount piling
  ('61000000-0000-0000-0000-000000001008','61000000-0000-0000-0000-000000000007',
   'Driven Steel Pile + Racking','Ground-mount per 10 kW block',600,2083.33),
  -- SP2402-004 Requested: HV cable
  ('61000000-0000-0000-0000-000000001009','61000000-0000-0000-0000-000000000008',
   'HV Cable 95mm XLPE','Grid-connection 11kV cable per 100m',120,1750),
  -- SP2403-001 Paid: 5,200x panels
  ('61000000-0000-0000-0000-000000001010','61000000-0000-0000-0000-000000000009',
   '540W Monocrystalline Panel','SunVolt SVX-540 bifacial panel',5200,276.92),
  -- SP2403-002 Paid: carport steel
  ('61000000-0000-0000-0000-000000001011','61000000-0000-0000-0000-000000000010',
   'Carport Column & Beam Kit','RackMount CM-10 carport per 10 kW',420,1500),
  -- SP2404-001 Draft: scope doc
  ('61000000-0000-0000-0000-000000001012','61000000-0000-0000-0000-000000000011',
   'EPC Scope Document','Engineering feasibility & design scope',1,100000),
  -- SP2404-002 Requested: 200 preliminary panels
  ('61000000-0000-0000-0000-000000001013','61000000-0000-0000-0000-000000000012',
   '540W Monocrystalline Panel','SunVolt SVX-540 — preliminary order',200,280)
on conflict (id) do nothing;

-- ── quotations ────────────────────────────────────────────────────────────────

insert into procurement_quotations
  (id, procurement_id, vendor_id, reference, total_amount, received_date, is_selected, vq_number)
values
  -- SP2401-001 Paid: selected from SunVolt (received 2 days after procurement created 2025-09-10)
  ('61000000-0000-0000-0000-000000002001','61000000-0000-0000-0000-000000000001',
   'c0000000-0000-0000-0000-000000000008','SVX-Q-2501-01',1680000,'2025-09-12',true,'VQ-2509120001'),
  -- SP2401-002 Ordered: selected from VoltEdge (received 2 days after procurement created 2025-10-05)
  ('61000000-0000-0000-0000-000000002002','61000000-0000-0000-0000-000000000002',
   'c0000000-0000-0000-0000-000000000009','VEI-Q-2501-01',680000,'2025-10-07',true,'VQ-2510070001'),
  -- SP2401-003 Vendor Quoted: two competing (neither selected)
  ('61000000-0000-0000-0000-000000002003','61000000-0000-0000-0000-000000000003',
   'c0000000-0000-0000-0000-000000000010','RMS-Q-2501-01',545000,'2025-11-05',false,null),
  ('61000000-0000-0000-0000-000000002004','61000000-0000-0000-0000-000000000003',
   'c0000000-0000-0000-0000-000000000011','CCE-Q-2501-01',538000,'2025-11-06',false,null),
  -- SP2402-001 Paid: selected from SunVolt (received 3 days after procurement created 2025-06-10)
  ('61000000-0000-0000-0000-000000002005','61000000-0000-0000-0000-000000000005',
   'c0000000-0000-0000-0000-000000000008','SVX-Q-2502-01',3700000,'2025-06-13',true,'VQ-2506130001'),
  -- SP2402-002 Ordered: selected from VoltEdge (received 3 days after procurement created 2025-08-02)
  ('61000000-0000-0000-0000-000000002006','61000000-0000-0000-0000-000000000006',
   'c0000000-0000-0000-0000-000000000009','VEI-Q-2502-01',1350000,'2025-08-05',true,'VQ-2508050001'),
  -- SP2402-003 Received: selected from RackMount (received 2 days after procurement created 2025-08-20)
  ('61000000-0000-0000-0000-000000002007','61000000-0000-0000-0000-000000000007',
   'c0000000-0000-0000-0000-000000000010','RMS-Q-2502-01',1250000,'2025-08-22',true,'VQ-2508220001'),
  -- SP2403-001 Paid: selected from SunVolt (received 3 days after procurement created 2025-04-01)
  ('61000000-0000-0000-0000-000000002009','61000000-0000-0000-0000-000000000009',
   'c0000000-0000-0000-0000-000000000008','SVX-Q-2503-01',1440000,'2025-04-04',true,'VQ-2504040001'),
  -- SP2403-002 Paid: selected from RackMount (received 3 days after procurement created 2025-05-05)
  ('61000000-0000-0000-0000-000000002010','61000000-0000-0000-0000-000000000010',
   'c0000000-0000-0000-0000-000000000010','RMS-Q-2503-01',630000,'2025-05-08',true,'VQ-2505080001')
on conflict (id) do nothing;

-- ── receipts + invoices ───────────────────────────────────────────────────────

insert into procurement_receipts (id, procurement_id, gr_number, receipt_date, status) values
  ('61000000-0000-0000-0000-000000003001','61000000-0000-0000-0000-000000000001','GR-2511150001','2025-11-15','Complete'),
  ('61000000-0000-0000-0000-000000003002','61000000-0000-0000-0000-000000000002','GR-2601100001','2026-01-10','Partial'),
  ('61000000-0000-0000-0000-000000003005','61000000-0000-0000-0000-000000000005','GR-2511250001','2025-11-25','Complete'),
  ('61000000-0000-0000-0000-000000003006','61000000-0000-0000-0000-000000000006','GR-2602150001','2026-02-15','Partial'),
  ('61000000-0000-0000-0000-000000003007','61000000-0000-0000-0000-000000000007','GR-2602200001','2026-02-20','Complete'),
  ('61000000-0000-0000-0000-000000003009','61000000-0000-0000-0000-000000000009','GR-2506100001','2025-06-10','Complete'),
  ('61000000-0000-0000-0000-000000003010','61000000-0000-0000-0000-000000000010','GR-2507050001','2025-07-05','Complete')
on conflict (id) do nothing;

-- #505: tax_treatment/tax_amount are NOT NULL with no default — seeded rows state them like any
-- other author would. 'inclusive' + 0 keeps these fixtures arithmetically identical to before.
insert into procurement_invoices (id, procurement_id, vi_number, invoice_date, status, tax_treatment, tax_amount) values
  ('61000000-0000-0000-0000-000000004001','61000000-0000-0000-0000-000000000001','VI-2511200001','2025-11-20','Paid','inclusive',0),
  ('61000000-0000-0000-0000-000000004005','61000000-0000-0000-0000-000000000005','VI-2512010001','2025-12-01','Paid','inclusive',0),
  ('61000000-0000-0000-0000-000000004009','61000000-0000-0000-0000-000000000009','VI-2506150001','2025-06-15','Paid','inclusive',0),
  ('61000000-0000-0000-0000-000000004010','61000000-0000-0000-0000-000000000010','VI-2507100001','2025-07-10','Paid','inclusive',0)
on conflict (id) do nothing;

-- ── doc-numbers + approvers (static fixture strings) ─────────────────────────

update procurements set pr_number='PR-2509100001', po_number='PO-2509200001',
  approved_by_id='00000000-0000-0000-0000-0000000000a3'
  where id='61000000-0000-0000-0000-000000000001'; -- SP2401-001 Paid

update procurements set pr_number='PR-2510050001', po_number='PO-2510100001',
  approved_by_id='00000000-0000-0000-0000-0000000000a3'
  where id='61000000-0000-0000-0000-000000000002'; -- SP2401-002 Ordered

update procurements set pr_number='PR-2601100001',
  approved_by_id='00000000-0000-0000-0000-0000000000a1'
  where id='61000000-0000-0000-0000-000000000004'; -- SP2401-004 Approved

update procurements set pr_number='PR-2506100001', po_number='PO-2506200001',
  approved_by_id='00000000-0000-0000-0000-0000000000a1',
  vendor_invoiced_at = '2025-11-28T00:00:00Z'
  where id='61000000-0000-0000-0000-000000000005'; -- SP2402-001 Paid (at-risk SoD demo)

update procurements set pr_number='PR-2508020001', po_number='PO-2508050001',
  approved_by_id='00000000-0000-0000-0000-0000000000a3'
  where id='61000000-0000-0000-0000-000000000006'; -- SP2402-002 Ordered

update procurements set pr_number='PR-2508200001', po_number='PO-2508250001',
  approved_by_id='00000000-0000-0000-0000-0000000000a1'
  where id='61000000-0000-0000-0000-000000000007'; -- SP2402-003 Received

update procurements set pr_number='PR-2511100001'
  where id='61000000-0000-0000-0000-000000000008'; -- SP2402-004 Requested (no approver yet)

update procurements set pr_number='PR-2504010001', po_number='PO-2504100001',
  approved_by_id='00000000-0000-0000-0000-0000000000a3'
  where id='61000000-0000-0000-0000-000000000009'; -- SP2403-001

update procurements set pr_number='PR-2505050001', po_number='PO-2505100001',
  approved_by_id='00000000-0000-0000-0000-0000000000a1'
  where id='61000000-0000-0000-0000-000000000010'; -- SP2403-002

update procurements set pr_number='PR-2606010001'
  where id='61000000-0000-0000-0000-000000000012'; -- SP2404-002 Requested

-- ============================================================
-- §J  e2e isolation procurement fixtures (UNCHANGED from original seed.sql)
--     These rows are referenced by specific AC-xxx e2e tests; preserve exactly.
-- ============================================================

insert into procurements (id, code, title, project_id, requested_by_id, status, total_value, vendor_id, created_at) values
  ('60000000-0000-0000-0000-000000000001','PROC-2026-004','Site CCTV & Access Control Systems',
   '40000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000a2',
   'Vendor Quoted',150000,null,'2026-02-05T00:00:00Z'),
  ('60000000-0000-0000-0000-000000000002','PROC-2026-001','HV Switchgear & Protection Relays',
   '40000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000a2',
   'Ordered',85000,'c0000000-0000-0000-0000-000000000010','2026-01-10T00:00:00Z'),
  -- PROC-2026-002: dedicated for AC-IXD-WP-002 (Requested → Approved confirm)
  ('60000000-0000-0000-0000-000000000003','PROC-2026-002','Safety Equipment & PPE',
   '40000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-0000000000a4',
   'Requested',22500,null,now() - interval '30 days'),
  ('60000000-0000-0000-0000-000000000004','PROC-2026-003','PV Monitoring & SCADA Software',
   '40000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-0000000000a2',
   'Draft',9800,null,'2026-01-25T00:00:00Z'),
  ('60000000-0000-0000-0000-000000000005','PROC-2026-005','Earthing & Lightning Protection Kit',
   '40000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000a2',
   'Paid',320000,'c0000000-0000-0000-0000-000000000011','2025-12-01T00:00:00Z'),
  -- PROC-2026-006: dedicated for AC-CONFIRM-001
  ('60000000-0000-0000-0000-000000000006','PROC-2026-006','AC Distribution Board & Metering',
   '40000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000a2',
   'Draft',12000,null,'2026-02-20T00:00:00Z'),
  -- PROC-2026-007: dedicated for AC-IXD-WP-001 (Approved→Vendor Quoted routine step)
  ('60000000-0000-0000-0000-000000000007','PROC-2026-007','Cable Tray & Conduit Supply',
   '40000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-0000000000a2',
   'Approved',45000,null,'2026-02-22T00:00:00Z'),
  -- PROC-2026-008: dedicated for AC-IXD-WP-002 (Vendor Invoiced → Paid confirm)
  -- vendor_id = its selected quote's vendor (RMS-PAY-08, RackMount Structures), matching the state
  -- select_procurement_quote leaves behind — the seed inserts that selection directly (see §J quotations).
  ('60000000-0000-0000-0000-000000000008','PROC-2026-008','Surge Protection Devices & Fusing',
   '40000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-0000000000a2',
   'Vendor Invoiced',30000,'c0000000-0000-0000-0000-000000000010','2026-02-24T00:00:00Z'),
  -- PROC-2026-009: dedicated for AC-816 (Draft procurement for full procure-to-pay journey)
  ('60000000-0000-0000-0000-000000000009','PROC-2026-009','AC-816 Dedicated Procurement',
   '40000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000a2',
   'Draft',50000,null,'2026-03-01T00:00:00Z')
on conflict (id) do nothing;

insert into procurement_items (procurement_id, name, description, quantity, rate) values
  ('60000000-0000-0000-0000-000000000001','IP Camera Dome Unit','4K IP dome camera for site perimeter',50,1500),
  ('60000000-0000-0000-0000-000000000001','Access Control Panel','8-door access control panel',5,15000),
  ('60000000-0000-0000-0000-000000000004','SCADA Software License','Annual per-site monitoring licence',1,9800),
  ('60000000-0000-0000-0000-000000000006','AC Distribution Board 630A','Main LV distribution board with metering',1,12000),
  ('60000000-0000-0000-0000-000000000003','Safety helmets','Hard hat PPE',30,250),
  ('60000000-0000-0000-0000-000000000003','Hi-vis vests','Class 3 reflective vests',60,175),
  ('60000000-0000-0000-0000-000000000003','Safety boots','Steel-toe boots',15,300),
  -- PROC-2026-009 line item (dedicated for AC-816 full procure-to-pay journey)
  ('60000000-0000-0000-0000-000000000009','AC-816 Procurement Line','Dedicated line item for the AC-816 Draft→Paid journey',1,50000);

insert into procurement_quotations (procurement_id, vendor_id, reference, total_amount, received_date, is_selected) values
  ('60000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000010','RMS-Q-101',152000,'2026-02-10',false),
  ('60000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000011','CCE-Q-220',148000,'2026-02-11',false);

insert into procurement_documents (procurement_id, type, reference_number, status, date) values
  ('60000000-0000-0000-0000-000000000001','RFQ','RFQ-2026-004','Issued','2026-02-05');

-- doc-number + approver UPDATEs for e2e fixtures
update procurements set pr_number='PR-2601100001', po_number='PO-2601100001',
  approved_by_id='00000000-0000-0000-0000-0000000000a3'
  where id='60000000-0000-0000-0000-000000000002';

insert into procurement_quotations (procurement_id, vendor_id, reference, total_amount, received_date, is_selected, vq_number) values
  ('60000000-0000-0000-0000-000000000002','c0000000-0000-0000-0000-000000000010','RMS-NET-55',85000,'2026-01-08',true,'VQ-2601100001');
insert into procurement_receipts (procurement_id, gr_number, receipt_date, status) values
  ('60000000-0000-0000-0000-000000000002','GR-2601100001','2026-01-10','Partial');

update procurements set pr_number='PR-2601200001'
  where id='60000000-0000-0000-0000-000000000003';

update procurements set pr_number='PR-2602220001', approved_by_id='00000000-0000-0000-0000-0000000000a1'
  where id='60000000-0000-0000-0000-000000000007';

update procurements set pr_number='PR-2602240001', po_number='PO-2602240001',
  approved_by_id='00000000-0000-0000-0000-0000000000a1',
  vendor_invoiced_at = now() - interval '12 days'
  where id='60000000-0000-0000-0000-000000000008';

insert into procurement_quotations (procurement_id, vendor_id, reference, total_amount, received_date, is_selected, vq_number) values
  ('60000000-0000-0000-0000-000000000008','c0000000-0000-0000-0000-000000000010','RMS-PAY-08',30000,'2026-02-23',true,'VQ-2602240001');
insert into procurement_receipts (procurement_id, gr_number, receipt_date, status) values
  ('60000000-0000-0000-0000-000000000008','GR-2602240001','2026-02-24','Complete');
insert into procurement_invoices (procurement_id, vi_number, invoice_date, status, amount, tax_treatment, tax_amount) values
  ('60000000-0000-0000-0000-000000000008','VI-2602240001',current_date - 12,'Received',30000,'inclusive',0);

update procurements set pr_number='PR-2512010001', po_number='PO-2512010001',
  approved_by_id='00000000-0000-0000-0000-0000000000a3'
  where id='60000000-0000-0000-0000-000000000005';

insert into procurement_quotations (procurement_id, vendor_id, reference, total_amount, received_date, is_selected, vq_number) values
  ('60000000-0000-0000-0000-000000000005','c0000000-0000-0000-0000-000000000011','CCE-FURN-01',320000,'2025-11-25',true,'VQ-2512010001');
insert into procurement_invoices (procurement_id, vi_number, invoice_date, status, tax_treatment, tax_amount) values
  ('60000000-0000-0000-0000-000000000005','VI-2512010001','2025-12-15','Paid','inclusive',0);


-- Additional local-only payable cases exercise a spread of invoice ages.
insert into procurements (id, code, title, project_id, requested_by_id, status, total_value, vendor_id, created_at, vendor_invoiced_at)
select ('62000000-0000-0000-0000-' || lpad(k::text,12,'0'))::uuid,
       'DEMO-PAY-' || lpad(k::text,3,'0'), title, '41000000-0000-0000-0000-000000000001',
       '00000000-0000-0000-0000-0000000000a2', 'Vendor Invoiced', amount,
       'c0000000-0000-0000-0000-000000000010', now() - make_interval(days => age + 15),
       now() - make_interval(days => age)
from (values (1, 'Site consumables', 18000, 38), (2, 'Electrical installation', 42000, 75),
             (3, 'Inspection services', 9000, 105)) as v(k, title, amount, age)
on conflict (id) do nothing;

insert into procurement_invoices (id, procurement_id, vi_number, invoice_date, status, amount, tax_treatment, tax_amount)
select ('62100000-0000-0000-0000-' || right(p.id::text,12))::uuid, p.id,
       replace(p.code, 'DEMO-PAY-', 'DEMO-VI-'), p.vendor_invoiced_at::date,
       'Received', p.total_value, 'inclusive', 0
from procurements p where p.code like 'DEMO-PAY-%'
on conflict (id) do nothing;


-- ============================================================
-- §K  timesheets + entries
--     DATE-DRIFT FIX: week_start RELATIVE to current_date (always UTC Monday).
--     TIMEZONE CONTRACT: browser pinned to UTC in playwright.config.ts.
-- ============================================================

insert into timesheets (id, user_id, week_start_date, status) values
  -- Current-week Draft: engineer (a4) + PM (a2)
  ('70000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000a4',
   date_trunc('week', current_date)::date,'Draft'),
  ('70000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-0000000000a2',
   date_trunc('week', current_date)::date,'Draft'),
  -- Finance (a3) current-week Draft (additional coverage — no seed conflict)
  ('70000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-0000000000a3',
   date_trunc('week', current_date)::date,'Draft'),
  -- Engineer (a4) prior-week Submitted
  ('70000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-0000000000a4',
   (date_trunc('week', current_date) - interval '7 days')::date,'Submitted'),
  -- PM (a2) prior-week Approved
  ('70000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-0000000000a2',
   (date_trunc('week', current_date) - interval '7 days')::date,'Approved'),
  -- AC-911 ISOLATION: Grace (b1) current-week Draft — sole sheet mutated by AC-911 submit→approve e2e
  ('70000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000b1',
   date_trunc('week', current_date)::date,'Draft'),
  -- AC-IXD-TS-W5-3 ISOLATION: Wave5 BulkEng (b4) prior-week ALREADY-SUBMITTED sheet
  ('70000000-0000-0000-0000-0000000000b4','00000000-0000-0000-0000-0000000000b4',
   (date_trunc('week', current_date) - interval '7 days')::date,'Submitted')
on conflict (user_id, week_start_date) do nothing;

insert into timesheet_entries (timesheet_id, project_id, entry_date, hours, notes) values
  -- Engineer current-week entries (on SP-2401 + SP-2402 solar projects)
  ('70000000-0000-0000-0000-000000000001','41000000-0000-0000-0000-000000000001',
   date_trunc('week', current_date)::date,8,'Site survey at Meridian Steelworks rooftop'),
  ('70000000-0000-0000-0000-000000000001','41000000-0000-0000-0000-000000000002',
   date_trunc('week', current_date)::date+1,8,'Inverter commissioning review at Cascade Foods'),
  -- PM current-week entries
  ('70000000-0000-0000-0000-000000000002','41000000-0000-0000-0000-000000000001',
   date_trunc('week', current_date)::date,6,'Client progress meeting — Meridian Steelworks'),
  ('70000000-0000-0000-0000-000000000002','41000000-0000-0000-0000-000000000002',
   date_trunc('week', current_date)::date+1,4,'Procurement review — Cascade Foods at-risk tracking'),
  -- Finance current-week entries
  ('70000000-0000-0000-0000-000000000003','41000000-0000-0000-0000-000000000001',
   date_trunc('week', current_date)::date,4,'Budget variance review — Meridian Steelworks'),
  ('70000000-0000-0000-0000-000000000003','41000000-0000-0000-0000-000000000002',
   date_trunc('week', current_date)::date+1,6,'Invoice processing — Cascade Foods at-risk cost tracking'),
  -- Engineer prior-week Submitted entries
  ('70000000-0000-0000-0000-000000000004','41000000-0000-0000-0000-000000000001',
   (date_trunc('week', current_date)-interval '7 days')::date,8,'Structural load calc review'),
  ('70000000-0000-0000-0000-000000000004','41000000-0000-0000-0000-000000000002',
   (date_trunc('week', current_date)-interval '7 days')::date+1,8,'Ground-mount structural inspection at Cascade'),
  ('70000000-0000-0000-0000-000000000004','41000000-0000-0000-0000-000000000002',
   (date_trunc('week', current_date)-interval '7 days')::date+2,6,'HV cable routing survey'),
  -- PM prior-week Approved entries
  ('70000000-0000-0000-0000-000000000005','41000000-0000-0000-0000-000000000001',
   (date_trunc('week', current_date)-interval '7 days')::date,5,'PV module delivery coordination'),
  ('70000000-0000-0000-0000-000000000005','41000000-0000-0000-0000-000000000003',
   (date_trunc('week', current_date)-interval '7 days')::date+1,6,'Close-out documentation — Atlas Chemicals'),
  -- Grace (b1) AC-911 isolation entries (8h + 8h submittable Draft)
  ('70000000-0000-0000-0000-0000000000b1','41000000-0000-0000-0000-000000000001',
   date_trunc('week', current_date)::date,8,'Site survey'),
  ('70000000-0000-0000-0000-0000000000b1','41000000-0000-0000-0000-000000000001',
   date_trunc('week', current_date)::date+1,8,'Report drafting'),
  -- Wave5 BulkEng (b4) prior-week Submitted entries
  ('70000000-0000-0000-0000-0000000000b4','41000000-0000-0000-0000-000000000001',
   (date_trunc('week', current_date)-interval '7 days')::date,6,'Safety audit'),
  ('70000000-0000-0000-0000-0000000000b4','41000000-0000-0000-0000-000000000001',
   (date_trunc('week', current_date)-interval '7 days')::date+1,8,'Site walkthrough');

-- Set approved_by on the Approved timesheet (PM prior-week approved by exec)
update timesheets set
  approved_by = '00000000-0000-0000-0000-0000000000a1',
  approved_at = now() - interval '3 days'
where id = '70000000-0000-0000-0000-000000000005';

-- ============================================================
-- §L  CRM contacts
-- ============================================================

insert into contacts (id, company_id, full_name, title, email, phone) values
  -- Meridian Steelworks (Client)
  ('ce000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000002',
   'Priya Mehta','Head of Engineering','priya.mehta@meridian-steel.example','+44 7700 900001'),
  ('ce000000-0000-0000-0000-000000000002','c0000000-0000-0000-0000-000000000002',
   'James Harlow','Procurement Director','j.harlow@meridian-steel.example','+44 7700 900002'),
  ('ce000000-0000-0000-0000-000000000003','c0000000-0000-0000-0000-000000000002',
   'Sandra Reyes','Plant Manager','s.reyes@meridian-steel.example','+44 7700 900003'),
  -- Cascade Foods (Client)
  ('ce000000-0000-0000-0000-000000000004','c0000000-0000-0000-0000-000000000003',
   'Lucas van den Berg','Project Director','lucas.vdb@cascadefoods.example','+31 20 900004'),
  ('ce000000-0000-0000-0000-000000000005','c0000000-0000-0000-0000-000000000003',
   'Amara Osei','Sustainability Lead','a.osei@cascadefoods.example','+31 20 900005'),
  -- Atlas Chemicals (Client)
  ('ce000000-0000-0000-0000-000000000006','c0000000-0000-0000-0000-000000000004',
   'Kenji Tanaka','EHS Manager','k.tanaka@atlas-chem.example','+81 3 900006'),
  ('ce000000-0000-0000-0000-000000000007','c0000000-0000-0000-0000-000000000004',
   'Fatima Al-Amin','Procurement Lead','f.alamin@atlas-chem.example','+81 3 900007'),
  -- Harbor Logistics (Client)
  ('ce000000-0000-0000-0000-000000000008','c0000000-0000-0000-0000-000000000005',
   'Raj Patel','Development Director','r.patel@harborlogistics.example','+65 6900 0008'),
  ('ce000000-0000-0000-0000-000000000009','c0000000-0000-0000-0000-000000000005',
   'Nicole Dubois','Contracts Manager','n.dubois@harborlogistics.example','+65 6900 0009'),
  -- SunVolt Modules (Vendor)
  ('ce000000-0000-0000-0000-000000000010','c0000000-0000-0000-0000-000000000008',
   'Lena Bauer','Key Account Manager','lena.bauer@sunvolt.example','+49 30 900010'),
  ('ce000000-0000-0000-0000-000000000011','c0000000-0000-0000-0000-000000000008',
   'Tariq Al-Rashid','Technical Sales Engineer','tariq@sunvolt.example','+49 30 900011'),
  -- VoltEdge Inverters (Vendor)
  ('ce000000-0000-0000-0000-000000000012','c0000000-0000-0000-0000-000000000009',
   'Ingrid Sorensen','Regional Sales Manager','i.sorensen@voltedge.example','+47 21 900012'),
  ('ce000000-0000-0000-0000-000000000013','c0000000-0000-0000-0000-000000000009',
   'Marco Bertoli','Application Engineer','m.bertoli@voltedge.example','+47 21 900013'),
  -- Northgate Mills (Client)
  ('ce000000-0000-0000-0000-000000000014','c0000000-0000-0000-0000-000000000006',
   'Chen Wei','Operations Director','c.wei@northgatemills.example','+86 10 900014'),
  ('ce000000-0000-0000-0000-000000000015','c0000000-0000-0000-0000-000000000006',
   'Hannah Fischer','Capex Manager','h.fischer@northgatemills.example','+86 10 900015')
on conflict (id) do nothing;

-- ============================================================
-- §M  crm_activities (24+ entries spanning Feb–Jun 2026)
-- ============================================================

insert into crm_activities (id, contact_id, company_id, project_id, kind, subject, body, occurred_at, logged_by_id) values
  -- Meridian Steelworks — Priya Mehta (contacts SP-2401 delivery)
  ('ca000000-0000-0000-0000-000000000001',
   'ce000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000002',
   '41000000-0000-0000-0000-000000000001','Meeting',
   'Kick-off alignment — PV layout approval',
   'Reviewed the single-line diagram and agreed panel orientation. Priya confirmed procurement schedule aligns with civil works.',
   now()-interval '110 days','00000000-0000-0000-0000-0000000000a2'),
  ('ca000000-0000-0000-0000-000000000002',
   'ce000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000002',
   '41000000-0000-0000-0000-000000000001','Email',
   'RE: IEC 61215 compliance certificates',
   'Priya requested documentary proof for the panels before milestone sign-off. Forwarded SunVolt IEC certs.',
   now()-interval '60 days','00000000-0000-0000-0000-0000000000a2'),
  ('ca000000-0000-0000-0000-000000000003',
   'ce000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000002',
   '41000000-0000-0000-0000-000000000001','Call',
   'Mounting structure delivery window confirmed',
   'Priya confirmed Q1 2026 delivery slot. Structural consultant to visit site 15 Jan.',
   now()-interval '30 days','00000000-0000-0000-0000-0000000000a2'),

  -- Meridian Steelworks — James Harlow
  ('ca000000-0000-0000-0000-000000000004',
   'ce000000-0000-0000-0000-000000000002','c0000000-0000-0000-0000-000000000002',
   '41000000-0000-0000-0000-000000000001','Call',
   'Change order discussion — roof access scaffold',
   'James raised a site-access restriction that may require a scaffold variation. Agreed to submit CO by Friday.',
   now()-interval '75 days','00000000-0000-0000-0000-0000000000a2'),
  ('ca000000-0000-0000-0000-000000000005',
   'ce000000-0000-0000-0000-000000000002','c0000000-0000-0000-0000-000000000002',
   '41000000-0000-0000-0000-000000000001','Note',
   'ATTN: budget approval gate Q1',
   'James confirmed capex committee meets 15 Jan. All POs must land before that date to secure FY budget.',
   now()-interval '10 days','00000000-0000-0000-0000-0000000000a2'),

  -- Meridian Steelworks — Sandra Reyes (operations)
  ('ca000000-0000-0000-0000-000000000006',
   'ce000000-0000-0000-0000-000000000003','c0000000-0000-0000-0000-000000000002',
   '41000000-0000-0000-0000-000000000001','Meeting',
   'Site access & safety induction',
   'Sandra walked us through plant safety rules. All contractors require full PPE on rooftop. Fire permit required for hot-works.',
   now()-interval '90 days','00000000-0000-0000-0000-0000000000a4'),

  -- Cascade Foods — Lucas van den Berg (at-risk project)
  ('ca000000-0000-0000-0000-000000000007',
   'ce000000-0000-0000-0000-000000000004','c0000000-0000-0000-0000-000000000003',
   '41000000-0000-0000-0000-000000000002','Meeting',
   'At-risk review — construction delay',
   'Lucas expressed concern about the piling schedule slipping. Agreed to weekly site progress calls and a revised S-curve.',
   now()-interval '45 days','00000000-0000-0000-0000-0000000000a2'),
  ('ca000000-0000-0000-0000-000000000008',
   'ce000000-0000-0000-0000-000000000004','c0000000-0000-0000-0000-000000000003',
   '41000000-0000-0000-0000-000000000002','Email',
   'Revised programme submitted',
   'Sent updated EPC programme to Lucas. New commissioning date pushed to end of April subject to grid connection approval.',
   now()-interval '20 days','00000000-0000-0000-0000-0000000000a2'),

  -- Cascade Foods — Amara Osei (sustainability angle)
  ('ca000000-0000-0000-0000-000000000009',
   'ce000000-0000-0000-0000-000000000005','c0000000-0000-0000-0000-000000000003',
   '41000000-0000-0000-0000-000000000002','Call',
   'Carbon reporting data request',
   'Amara needs embodied carbon figures for the PV modules for their ESG report. Requested data sheet from SunVolt.',
   now()-interval '15 days','00000000-0000-0000-0000-0000000000a2'),

  -- Atlas Chemicals — Kenji Tanaka (close-out project)
  ('ca000000-0000-0000-0000-000000000010',
   'ce000000-0000-0000-0000-000000000006','c0000000-0000-0000-0000-000000000004',
   '41000000-0000-0000-0000-000000000003','Meeting',
   'Final handover meeting — SP-2403 Close Out',
   'Grid export confirmed at 2.8 MW. Kenji signed off the performance ratio report. Asset transferred to facilities team.',
   now()-interval '180 days','00000000-0000-0000-0000-0000000000a2'),
  ('ca000000-0000-0000-0000-000000000011',
   'ce000000-0000-0000-0000-000000000007','c0000000-0000-0000-0000-000000000004',
   '41000000-0000-0000-0000-000000000003','Email',
   'O&M contract scope for discussion',
   'Fatima asked for a 5-year O&M proposal post-handover. Forwarded to our service team.',
   now()-interval '120 days','00000000-0000-0000-0000-0000000000a2'),

  -- Harbor Logistics — Raj Patel (Won, Pending KoM)
  ('ca000000-0000-0000-0000-000000000012',
   'ce000000-0000-0000-0000-000000000008','c0000000-0000-0000-0000-000000000005',
   '41000000-0000-0000-0000-000000000004','Meeting',
   'Contract award meeting & KoM preparation',
   'Raj confirmed board approval for 5.5 MW award. KoM planned for 15 June. Full NTP by 1 July.',
   now()-interval '25 days','00000000-0000-0000-0000-0000000000a2'),
  ('ca000000-0000-0000-0000-000000000013',
   'ce000000-0000-0000-0000-000000000009','c0000000-0000-0000-0000-000000000005',
   '41000000-0000-0000-0000-000000000004','Call',
   'Insurance & performance bond discussion',
   'Nicole confirmed the bond requirement is 10% of contract value. Mara to arrange by NTP.',
   now()-interval '12 days','00000000-0000-0000-0000-0000000000a2'),

  -- SunVolt Modules — Lena Bauer (vendor relationship)
  ('ca000000-0000-0000-0000-000000000014',
   'ce000000-0000-0000-0000-000000000010','c0000000-0000-0000-0000-000000000008',
   '41000000-0000-0000-0000-000000000001','Call',
   'Lead time confirmation — Q1 2026 module delivery',
   'Lena confirmed 10-week lead time from PO placement. Agreed Incoterms DAP and IEC insurance certificate.',
   now()-interval '120 days','00000000-0000-0000-0000-0000000000a2'),
  ('ca000000-0000-0000-0000-000000000015',
   'ce000000-0000-0000-0000-000000000010','c0000000-0000-0000-0000-000000000008',
   null,'Email',
   'Revised datasheet — SV-540M bifacial module',
   'Lena sent updated datasheet for SV-540M with higher bifacial gain. Forwarded to Priya for spec sign-off.',
   now()-interval '85 days','00000000-0000-0000-0000-0000000000a2'),
  ('ca000000-0000-0000-0000-000000000016',
   'ce000000-0000-0000-0000-000000000010','c0000000-0000-0000-0000-000000000008',
   '41000000-0000-0000-0000-000000000004','Email',
   'Harbor Logistics preliminary order — feasibility',
   'Lena quoted 12-week lead for 10,200 panels. Price locked until end of June. PO required by 15 July.',
   now()-interval '8 days','00000000-0000-0000-0000-0000000000a2'),

  -- SunVolt — Tariq Al-Rashid (technical)
  ('ca000000-0000-0000-0000-000000000017',
   'ce000000-0000-0000-0000-000000000011','c0000000-0000-0000-0000-000000000008',
   '41000000-0000-0000-0000-000000000001','Meeting',
   'String inverter sizing review — Meridian',
   'Tariq walked through string configuration for the 4.2 MW array. Recommended SVX-50k upgrade for peak irradiance.',
   now()-interval '65 days','00000000-0000-0000-0000-0000000000a2'),
  ('ca000000-0000-0000-0000-000000000018',
   'ce000000-0000-0000-0000-000000000011','c0000000-0000-0000-0000-000000000008',
   null,'Note',
   'Follow-up: MPPT warranty terms',
   'Tariq to provide 10-year extended warranty terms by end of week for attachment to the PO.',
   now()-interval '40 days','00000000-0000-0000-0000-0000000000a2'),

  -- VoltEdge — Ingrid Sorensen
  ('ca000000-0000-0000-0000-000000000019',
   'ce000000-0000-0000-0000-000000000012','c0000000-0000-0000-0000-000000000009',
   '41000000-0000-0000-0000-000000000002','Call',
   'Central inverter delivery date — Cascade at-risk',
   'Ingrid flagged 3-week delay on VCI-500 due to semiconductor shortage. Partial shipment of 2 units by March.',
   now()-interval '35 days','00000000-0000-0000-0000-0000000000a2'),
  ('ca000000-0000-0000-0000-000000000020',
   'ce000000-0000-0000-0000-000000000013','c0000000-0000-0000-0000-000000000009',
   '41000000-0000-0000-0000-000000000002','Meeting',
   'Commissioning support plan — Cascade 6 MW',
   'Marco outlined the VCI-500 commissioning requirements: 3 days per inverter station, power analyser required on site.',
   now()-interval '22 days','00000000-0000-0000-0000-0000000000a4'),

  -- Northgate Mills — pipeline CRM
  ('ca000000-0000-0000-0000-000000000021',
   'ce000000-0000-0000-0000-000000000014','c0000000-0000-0000-0000-000000000006',
   '41000000-0000-0000-0000-000000000005','Meeting',
   'Negotiation kick-off — Northgate 3.5 MW',
   'Chen Wei confirmed Northgate board is aligning on the EPC contract. Final negotiation on EPC fee in 2 weeks.',
   now()-interval '18 days','00000000-0000-0000-0000-0000000000a2'),
  ('ca000000-0000-0000-0000-000000000022',
   'ce000000-0000-0000-0000-000000000015','c0000000-0000-0000-0000-000000000006',
   '41000000-0000-0000-0000-000000000005','Email',
   'Capex approval timeline',
   'Hannah confirmed capex approval requires executive sign-off by 30 June for FY2026 budget cycle.',
   now()-interval '5 days','00000000-0000-0000-0000-0000000000a2'),

  -- Harbor Logistics — Nicole Dubois (pipeline→won)
  ('ca000000-0000-0000-0000-000000000023',
   'ce000000-0000-0000-0000-000000000009','c0000000-0000-0000-0000-000000000005',
   '41000000-0000-0000-0000-000000000004','Email',
   'Contract execution schedule',
   'Nicole sent the signed EPC contract. Instructed to begin mobilisation upon receipt of 10% advance payment.',
   now()-interval '20 days','00000000-0000-0000-0000-0000000000a3'),

  -- Atlas Chemicals — Fatima Al-Amin (post close-out follow-up)
  ('ca000000-0000-0000-0000-000000000024',
   'ce000000-0000-0000-0000-000000000007','c0000000-0000-0000-0000-000000000004',
   null,'Call',
   'O&M contract finalisation',
   'Fatima approved the 3-year O&M scope. Contract to be signed next week. First monitoring report due in 30 days.',
   now()-interval '7 days','00000000-0000-0000-0000-0000000000a2')
on conflict (id) do nothing;

-- ============================================================
-- §N  incident_reports
-- ============================================================

-- issue-closing-measure: each distinct type the seeded issues use is on the organisation's kept list (migration 1820/1821).
insert into incident_types (org_id, label) values
  ('00000000-0000-0000-0000-000000000001', 'Incident'),
  ('00000000-0000-0000-0000-000000000001', 'Near Miss'),
  ('00000000-0000-0000-0000-000000000001', 'Unsafe Condition')
on conflict do nothing;

insert into incident_reports (id, incident_date, type, severity, location, description, status, reported_by) values
  ('d5000000-0000-0000-0000-000000000001',
   current_date-interval '10 days',
   'Near Miss','Medium',
   'Cascade Foods Ground-Mount Site — Array Block C',
   'Contractor working at height without harness clip-in during racking install. Corrected immediately; crew retrained on fall-protection protocol.',
   'Open','00000000-0000-0000-0000-0000000000a4'),
  ('d5000000-0000-0000-0000-000000000002',
   current_date-interval '45 days',
   'Unsafe Condition','Low',
   'Meridian Steelworks Rooftop — East Wing',
   'Unmarked tripping hazard from cable tray installation. Hazard marked and cleared; daily housekeeping checklist updated.',
   'Closed','00000000-0000-0000-0000-0000000000a4'),
  ('d5000000-0000-0000-0000-000000000003',
   current_date-interval '3 days',
   'Incident','High',
   'Cascade Foods Ground-Mount — Block B',
   'Panel dropped during installation due to inadequate panel gripper. No injuries. Equipment replaced; incident report submitted to HSE.',
   'Investigating','00000000-0000-0000-0000-0000000000a4'),
  ('d5000000-0000-0000-0000-000000000004',
   current_date-interval '90 days',
   'Near Miss','Low',
   'Atlas Chemicals Carport — Column Line 5',
   'Forklift path crossed with pedestrian zone without warning. Exclusion zones now clearly marked and enforced.',
   'Closed','00000000-0000-0000-0000-0000000000a4')
on conflict (id) do nothing;

-- ============================================================
-- §O  project_documents
-- ============================================================

insert into project_documents (id, project_id, code, category, title, revision, status, doc_date, author_id) values
  ('d6000000-0000-0000-0000-000000000001','41000000-0000-0000-0000-000000000001',
   'SP2401-ENG-001','Engineering','Single Line Diagram — 4.2 MW Rooftop PV','C','Approved','2025-10-10','00000000-0000-0000-0000-0000000000a4'),
  ('d6000000-0000-0000-0000-000000000002','41000000-0000-0000-0000-000000000001',
   'SP2401-ENG-002','Engineering','Detail Design Package — Meridian Steelworks','B','Issued','2025-10-15','00000000-0000-0000-0000-0000000000a4'),
  ('d6000000-0000-0000-0000-000000000003','41000000-0000-0000-0000-000000000002',
   'SP2402-ENG-001','Engineering','Single Line Diagram — 6.0 MW Ground-Mount PV','B','Approved','2025-07-15','00000000-0000-0000-0000-0000000000a4'),
  ('d6000000-0000-0000-0000-000000000004','41000000-0000-0000-0000-000000000002',
   'SP2402-ENG-002','Engineering','Structural Analysis Report — Ground-Mount Piling','A','Issued','2025-08-01','00000000-0000-0000-0000-0000000000a4'),
  ('d6000000-0000-0000-0000-000000000005','41000000-0000-0000-0000-000000000003',
   'SP2403-ENG-001','Engineering','As-Built — Atlas Chemicals 2.8 MW Carport PV','D','Approved','2025-12-10','00000000-0000-0000-0000-0000000000a4'),
  -- e2e P001 fixture doc (preserved from original seed)
  ('d6000000-0000-0000-0000-000000000099','40000000-0000-0000-0000-000000000001',
   'DOC-001','Drawing','Floor Plan Rev B','B','Issued','2026-01-20','00000000-0000-0000-0000-0000000000a2')
on conflict (id) do nothing;

-- ============================================================
-- §P  Sales pipeline attention (P002 stale — already done above via last_update backdate)
-- ============================================================

-- ============================================================
-- §Q  pipeline_stage_config already seeded by migration 0008_project_revenue.sql
--     (default win-probabilities for the default org). Nothing to do here.
-- ============================================================

-- ============================================================
-- §R  Procurement record enrichment — purchase_requests / rfqs / purchase_orders /
--     payments / procurement_status_events
--
--     Migration 0038 backfill already created bare purchase_requests + purchase_orders
--     rows (pr_number, Submitted/Issued, created_at date) for every procurement that has
--     a pr_number/po_number. Here we:
--       (a) UPDATE those backfilled rows with reference_number + amount;
--       (b) INSERT rfqs rows (not created by any backfill);
--       (c) UPDATE procurement_quotations.rfq_id (same-case — trigger enforces it);
--       (d) UPDATE procurement_receipts.po_id  (same-case);
--       (e) UPDATE procurement_invoices.po_id  (same-case);
--       (f) INSERT payments for Paid procurements;
--       (g) INSERT procurement_status_events for one showcase case (full transition history).
--
--     Same-case invariant (0039 triggers): every FK we set here must reference a record
--     whose procurement_id matches the child row's own procurement_id.
--
--     Showcase cases enriched:
--       SP2401-001 (id 61000000-...-001): Paid, 1,680,000 — full timeline + status events
--       SP2402-001 (id 61000000-...-005): Paid, 3,700,000
--       SP2403-001 (id 61000000-...-009): Paid, 1,440,000
--       SP2401-002 (id 61000000-...-002): Ordered, 680,000
--       SP2402-003 (id 61000000-...-007): Received, 1,250,000
-- ============================================================

-- ── (a) Insert purchase_requests for the 5 showcase cases ────────────────────────
-- The migration-0038 backfill runs against zero rows (migrations execute before
-- seed.sql); we must insert these records directly. org_id is filled by the BEFORE
-- INSERT trigger from the parent procurement row; seed runs as superuser (RLS off).

insert into purchase_requests
  (procurement_id, pr_number, reference_number, status, date, amount)
values
  -- SP2401-001 Paid
  ('61000000-0000-0000-0000-000000000001',
   'PR-2509100001', 'REQ-2025-0142', 'Approved', '2025-09-10', 1680000),
  -- SP2402-001 Paid
  ('61000000-0000-0000-0000-000000000005',
   'PR-2506100001', 'REQ-2025-0209', 'Approved', '2025-06-10', 3700000),
  -- SP2403-001 Paid
  ('61000000-0000-0000-0000-000000000009',
   'PR-2504010001', 'REQ-2025-0078', 'Approved', '2025-04-01', 1440000),
  -- SP2401-002 Ordered
  ('61000000-0000-0000-0000-000000000002',
   'PR-2510050001', 'REQ-2025-0156', 'Approved', '2025-10-05', 680000),
  -- SP2402-003 Received
  ('61000000-0000-0000-0000-000000000007',
   'PR-2508200001', 'REQ-2025-0221', 'Approved', '2025-08-20', 1250000)
on conflict do nothing;

-- ── (a2) Insert purchase_orders for the 5 showcase cases ─────────────────────────
-- Same rationale: no rows exist at seed time; insert rather than update.

insert into purchase_orders
  (procurement_id, po_number, reference_number, status, date, amount)
values
  -- SP2401-001 Paid
  ('61000000-0000-0000-0000-000000000001',
   'PO-2509200001', 'PO-SV-2509-0142', 'Issued', '2025-09-20', 1680000),
  -- SP2402-001 Paid
  ('61000000-0000-0000-0000-000000000005',
   'PO-2506200001', 'PO-SV-2506-0209', 'Issued', '2025-06-20', 3700000),
  -- SP2403-001 Paid
  ('61000000-0000-0000-0000-000000000009',
   'PO-2504100001', 'PO-SV-2504-0078', 'Issued', '2025-04-10', 1440000),
  -- SP2401-002 Ordered
  ('61000000-0000-0000-0000-000000000002',
   'PO-2510100001', 'PO-VE-2510-0156', 'Issued', '2025-10-10', 680000),
  -- SP2402-003 Received
  ('61000000-0000-0000-0000-000000000007',
   'PO-2508250001', 'PO-RM-2508-0221', 'Issued', '2025-08-25', 1250000)
on conflict do nothing;

-- ── (b) Insert rfqs (one per showcase case that sourced quotations) ───────────────
-- Each rfq gets a stable id so we can set rfq_id on quotations in step (c).

insert into rfqs
  (id, procurement_id, rfq_number, reference_number, status, date, amount)
values
  -- SP2401-001 Paid — RFQ to SunVolt for PV modules
  ('62000000-0000-0000-0000-000000000001',
   '61000000-0000-0000-0000-000000000001',
   'RFQ-2509110001', 'SVX-RFQ-2501', 'Closed', '2025-09-11', 1680000),
  -- SP2402-001 Paid — RFQ to SunVolt for 6 MW modules
  ('62000000-0000-0000-0000-000000000005',
   '61000000-0000-0000-0000-000000000005',
   'RFQ-2506110001', 'SVX-RFQ-2502', 'Closed', '2025-06-11', 3700000),
  -- SP2403-001 Paid — RFQ to SunVolt for Atlas carport modules
  ('62000000-0000-0000-0000-000000000009',
   '61000000-0000-0000-0000-000000000009',
   'RFQ-2504020001', 'SVX-RFQ-2503', 'Closed', '2025-04-02', 1440000),
  -- SP2401-002 Ordered — RFQ to VoltEdge for inverters
  ('62000000-0000-0000-0000-000000000002',
   '61000000-0000-0000-0000-000000000002',
   'RFQ-2510060001', 'VEI-RFQ-2501', 'Closed', '2025-10-06', 680000),
  -- SP2402-003 Received — RFQ to RackMount for ground-mount piling
  ('62000000-0000-0000-0000-000000000007',
   '61000000-0000-0000-0000-000000000007',
   'RFQ-2508210001', 'RMS-RFQ-2502', 'Closed', '2025-08-21', 1250000)
on conflict (id) do nothing;

-- ── (c) Link procurement_quotations.rfq_id (same-case; 0039 trigger guards) ─────
-- Each update sets rfq_id to the rfqs row for the same procurement_id.

update procurement_quotations set rfq_id = '62000000-0000-0000-0000-000000000001'
  where id = '61000000-0000-0000-0000-000000002001';  -- SVX-Q-2501-01 (SP2401-001)

update procurement_quotations set rfq_id = '62000000-0000-0000-0000-000000000005'
  where id = '61000000-0000-0000-0000-000000002005';  -- SVX-Q-2502-01 (SP2402-001)

update procurement_quotations set rfq_id = '62000000-0000-0000-0000-000000000009'
  where id = '61000000-0000-0000-0000-000000002009';  -- SVX-Q-2503-01 (SP2403-001)

update procurement_quotations set rfq_id = '62000000-0000-0000-0000-000000000002'
  where id = '61000000-0000-0000-0000-000000002002';  -- VEI-Q-2501-01 (SP2401-002)

update procurement_quotations set rfq_id = '62000000-0000-0000-0000-000000000007'
  where id = '61000000-0000-0000-0000-000000002007';  -- RMS-Q-2502-01 (SP2402-003)

-- ── (d) Link procurement_receipts.po_id (same-case; 0039 trigger guards) ─────────
-- GR row → its own procurement's PO row.

update procurement_receipts set
  po_id = (select id from purchase_orders
            where procurement_id = '61000000-0000-0000-0000-000000000001'
              and po_number = 'PO-2509200001')
where id = '61000000-0000-0000-0000-000000003001';  -- GR for SP2401-001

update procurement_receipts set
  po_id = (select id from purchase_orders
            where procurement_id = '61000000-0000-0000-0000-000000000005'
              and po_number = 'PO-2506200001')
where id = '61000000-0000-0000-0000-000000003005';  -- GR for SP2402-001

update procurement_receipts set
  po_id = (select id from purchase_orders
            where procurement_id = '61000000-0000-0000-0000-000000000007'
              and po_number = 'PO-2508250001')
where id = '61000000-0000-0000-0000-000000003007';  -- GR for SP2402-003

update procurement_receipts set
  po_id = (select id from purchase_orders
            where procurement_id = '61000000-0000-0000-0000-000000000009'
              and po_number = 'PO-2504100001')
where id = '61000000-0000-0000-0000-000000003009';  -- GR for SP2403-001

-- ── (e) Link procurement_invoices.po_id (same-case; 0039 trigger guards) ─────────

update procurement_invoices set
  po_id = (select id from purchase_orders
            where procurement_id = '61000000-0000-0000-0000-000000000001'
              and po_number = 'PO-2509200001')
where id = '61000000-0000-0000-0000-000000004001';  -- VI for SP2401-001

update procurement_invoices set
  po_id = (select id from purchase_orders
            where procurement_id = '61000000-0000-0000-0000-000000000005'
              and po_number = 'PO-2506200001')
where id = '61000000-0000-0000-0000-000000004005';  -- VI for SP2402-001

update procurement_invoices set
  po_id = (select id from purchase_orders
            where procurement_id = '61000000-0000-0000-0000-000000000009'
              and po_number = 'PO-2504100001')
where id = '61000000-0000-0000-0000-000000004009';  -- VI for SP2403-001

-- ── (f) Insert payments for Paid procurements ─────────────────────────────────────
-- pay_number mirrors the PAY-prefix convention from next_procurement_doc_number.
-- invoice_id FK must point at same-case invoice (create_payment RPC guard — same rule for direct insert).

insert into payments
  (id, procurement_id, invoice_id, pay_number, reference_number, status, date, amount)
values
  -- SP2401-001 Paid — settled VI-2511200001
  ('63000000-0000-0000-0000-000000000001',
   '61000000-0000-0000-0000-000000000001',
   '61000000-0000-0000-0000-000000004001',
   'PAY-2511250001', 'TT-SV-2025-0142', 'Paid', '2025-11-25', 1680000),
  -- SP2402-001 Paid — settled VI-2512010001
  ('63000000-0000-0000-0000-000000000005',
   '61000000-0000-0000-0000-000000000005',
   '61000000-0000-0000-0000-000000004005',
   'PAY-2512080001', 'TT-SV-2025-0209', 'Paid', '2025-12-08', 3700000),
  -- SP2403-001 Paid — settled VI-2506150001
  ('63000000-0000-0000-0000-000000000009',
   '61000000-0000-0000-0000-000000000009',
   '61000000-0000-0000-0000-000000004009',
   'PAY-2506200001', 'TT-SV-2025-0078', 'Paid', '2025-06-20', 1440000)
on conflict (id) do nothing;

-- ── (g) procurement_status_events — full transition history for SP2401-001 ────────
-- Direct seed insert (superuser bypasses force-RLS; no write policy on this table anyway).
-- Actors: PM (a2) submits/orders/receives; Finance (a3) approves/invoices/pays; Exec (a1) approves.
-- Timestamps ascend from the procurement's created_at (2025-09-10).

insert into procurement_status_events
  (id, procurement_id, from_status, to_status, actor_id, notes, created_at)
values
  ('64000000-0000-0000-0000-000000000001',
   '61000000-0000-0000-0000-000000000001',
   'Draft', 'Requested',
   '00000000-0000-0000-0000-0000000000a2',
   'Initial request for 6,000 PV modules — Meridian Steelworks 4.2 MW rooftop.',
   '2025-09-10T09:00:00Z'),
  ('64000000-0000-0000-0000-000000000002',
   '61000000-0000-0000-0000-000000000001',
   'Requested', 'Approved',
   '00000000-0000-0000-0000-0000000000a3',
   'Budget verified against SP-2401 active budget version. Approved.',
   '2025-09-11T14:30:00Z'),
  ('64000000-0000-0000-0000-000000000003',
   '61000000-0000-0000-0000-000000000001',
   'Approved', 'Vendor Quoted',
   '00000000-0000-0000-0000-0000000000a2',
   'RFQ issued to SunVolt; quote SVX-Q-2501-01 received at 1,680,000.',
   '2025-09-12T10:15:00Z'),
  ('64000000-0000-0000-0000-000000000004',
   '61000000-0000-0000-0000-000000000001',
   'Vendor Quoted', 'Quote Selected',
   '00000000-0000-0000-0000-0000000000a2',
   'SunVolt quote selected — best price and certified IEC 61215.',
   '2025-09-15T11:00:00Z'),
  ('64000000-0000-0000-0000-000000000005',
   '61000000-0000-0000-0000-000000000001',
   'Quote Selected', 'Ordered',
   '00000000-0000-0000-0000-0000000000a2',
   'PO-2509200001 raised and sent to SunVolt. Delivery expected Dec 2025.',
   '2025-09-20T09:45:00Z'),
  ('64000000-0000-0000-0000-000000000006',
   '61000000-0000-0000-0000-000000000001',
   'Ordered', 'Received',
   '00000000-0000-0000-0000-0000000000a4',
   'GR-2511150001 — all 6,000 panels received and inspected at site. No damage observed.',
   '2025-11-15T16:00:00Z'),
  ('64000000-0000-0000-0000-000000000007',
   '61000000-0000-0000-0000-000000000001',
   'Received', 'Vendor Invoiced',
   '00000000-0000-0000-0000-0000000000a3',
   'VI-2511200001 received from SunVolt. 30-day payment terms.',
   '2025-11-20T10:00:00Z'),
  ('64000000-0000-0000-0000-000000000008',
   '61000000-0000-0000-0000-000000000001',
   'Vendor Invoiced', 'Paid',
   '00000000-0000-0000-0000-0000000000a3',
   'TT-SV-2025-0142 — bank transfer 1,680,000 executed. Case closed.',
   '2025-11-25T13:30:00Z')
on conflict (id) do nothing;

-- ============================================================
-- §S  GR reference_number + VI reference_number / amount enrichment (migration 0040).
--     Populates the new columns for the showcase showcase cases so the ledger File
--     column and External ref column show real data on db reset.
--     These are plain UPDATEs — no RLS concern (seed runs as superuser).
-- ============================================================

-- ── GR delivery-note numbers ─────────────────────────────────────────────────
update procurement_receipts set reference_number = 'DN-SVX-2025-1115'
  where id = '61000000-0000-0000-0000-000000003001';  -- SP2401-001 GR (Complete)

update procurement_receipts set reference_number = 'DN-SVX-2025-1125'
  where id = '61000000-0000-0000-0000-000000003005';  -- SP2402-001 GR (Complete)

update procurement_receipts set reference_number = 'DN-SVX-2025-0610'
  where id = '61000000-0000-0000-0000-000000003009';  -- SP2403-001 GR (Complete)

-- ── VI reference_number + amount ─────────────────────────────────────────────
update procurement_invoices set reference_number = 'INV-SVX-2025-4201', amount = 1680000
  where id = '61000000-0000-0000-0000-000000004001';  -- SP2401-001 VI (1,680,000)

update procurement_invoices set reference_number = 'INV-SVX-2025-5092', amount = 3700000
  where id = '61000000-0000-0000-0000-000000004005';  -- SP2402-001 VI (3,700,000)

update procurement_invoices set reference_number = 'INV-SVX-2025-0781', amount = 1440000
  where id = '61000000-0000-0000-0000-000000004009';  -- SP2403-001 VI (1,440,000)

-- ── File rows for showcase case SP2401-001 ───────────────────────────────────
-- One file per record type for the full-lifecycle SP2401-001 case so the File
-- column renders "View" links when the Director renders the ledger. File paths
-- use the 5-segment convention: {org_id}/{procurement_id}/{phase}/{file_id}/{filename}.
-- org_id for the default org = '00000000-0000-0000-0000-000000000001'.

-- GR file (procurement_receipt_files)
insert into procurement_receipt_files
  (id, org_id, receipt_id, file_path, title)
values
  ('65000000-0000-0000-0000-000000000001',
   '00000000-0000-0000-0000-000000000001',
   '61000000-0000-0000-0000-000000003001',
   '00000000-0000-0000-0000-000000000001/61000000-0000-0000-0000-000000000001/receipt/65000000-0000-0000-0000-000000000001/delivery-note.pdf',
   'Delivery Note DN-SVX-2025-1115')
on conflict (id) do nothing;

-- VI file (procurement_invoice_files)
insert into procurement_invoice_files
  (id, org_id, invoice_id, file_path, title)
values
  ('65000000-0000-0000-0000-000000000002',
   '00000000-0000-0000-0000-000000000001',
   '61000000-0000-0000-0000-000000004001',
   '00000000-0000-0000-0000-000000000001/61000000-0000-0000-0000-000000000001/invoice/65000000-0000-0000-0000-000000000002/invoice.pdf',
   'Invoice INV-SVX-2025-4201')
on conflict (id) do nothing;

-- ============================================================
-- §T  Full-record-set enrichment for advanced showcase cases
--
--     Covers cases that were missing PR/PO/RFQ records, payments,
--     or status_events so that Ordered/Received/Paid cases show
--     a complete ledger and a real timeline progression.
--
--     Cases enriched:
--       SP2402-002 (id 61000000-...-006): Ordered, 1,350,000 — PR+PO+RFQ
--       SP2403-002 (id 61000000-...-010): Paid, 630,000 — PR+PO+RFQ+Payment
--       PROC-2026-005 (id 60000000-...-005): Paid, 320,000 — PR+PO+RFQ+GR+Payment
--       SP2402-001 (id 61000000-...-005): Paid — condensed status_events
--       SP2403-001 (id 61000000-...-009): Paid — condensed status_events
--
--     Same-case FK invariant: every FK points within the same procurement_id.
--     Trigger 0039 will raise 42501 on any cross-case FK — supabase db reset
--     proves correctness. Seed runs as superuser (RLS off).
-- ============================================================

-- ── (t1) SP2402-002 Ordered (61000000-...-006): add PR + PO + RFQ ────────────
-- Dates: PR 2025-08-02, RFQ 2025-08-03, PO 2025-08-05 (matches header po_number)

insert into purchase_requests
  (procurement_id, pr_number, reference_number, status, date, amount)
values
  ('61000000-0000-0000-0000-000000000006',
   'PR-2508020001', 'REQ-2025-0198', 'Approved', '2025-08-02', 1350000)
on conflict do nothing;

insert into purchase_orders
  (procurement_id, po_number, reference_number, status, date, amount)
values
  ('61000000-0000-0000-0000-000000000006',
   'PO-2508050001', 'PO-VE-2508-0198', 'Issued', '2025-08-05', 1350000)
on conflict do nothing;

insert into rfqs
  (id, procurement_id, rfq_number, reference_number, status, date, amount)
values
  ('62000000-0000-0000-0000-000000000006',
   '61000000-0000-0000-0000-000000000006',
   'RFQ-2508030001', 'VEI-RFQ-2502', 'Closed', '2025-08-03', 1350000)
on conflict (id) do nothing;

-- Link the existing VQ for SP2402-002 to its new RFQ (same-case guard)
update procurement_quotations set rfq_id = '62000000-0000-0000-0000-000000000006'
  where id = '61000000-0000-0000-0000-000000002006';  -- VEI-Q-2502-01 (SP2402-002)

-- Link the existing GR for SP2402-002 to its new PO (same-case guard)
update procurement_receipts set
  po_id = (select id from purchase_orders
            where procurement_id = '61000000-0000-0000-0000-000000000006'
              and po_number = 'PO-2508050001')
where id = '61000000-0000-0000-0000-000000003006';  -- GR for SP2402-002

-- ── (t2) SP2403-002 Paid (61000000-...-010): add PR + PO + RFQ + Payment ─────
-- Dates: PR 2025-05-05, RFQ 2025-05-06, PO 2025-05-10 (matches header po_number)
-- VI exists (61000000-0000-0000-0000-000000004010), GR exists (61000000-0000-0000-0000-000000003010)

insert into purchase_requests
  (procurement_id, pr_number, reference_number, status, date, amount)
values
  ('61000000-0000-0000-0000-000000000010',
   'PR-2505050001', 'REQ-2025-0094', 'Approved', '2025-05-05', 630000)
on conflict do nothing;

insert into purchase_orders
  (procurement_id, po_number, reference_number, status, date, amount)
values
  ('61000000-0000-0000-0000-000000000010',
   'PO-2505100001', 'PO-RM-2505-0094', 'Closed', '2025-05-10', 630000)
on conflict do nothing;

insert into rfqs
  (id, procurement_id, rfq_number, reference_number, status, date, amount)
values
  ('62000000-0000-0000-0000-000000000010',
   '61000000-0000-0000-0000-000000000010',
   'RFQ-2505060001', 'RMS-RFQ-2503', 'Closed', '2025-05-06', 630000)
on conflict (id) do nothing;

-- Link VQ for SP2403-002 to its RFQ
update procurement_quotations set rfq_id = '62000000-0000-0000-0000-000000000010'
  where id = '61000000-0000-0000-0000-000000002010';  -- RMS-Q-2503-01 (SP2403-002)

-- Link GR + VI for SP2403-002 to the new PO
update procurement_receipts set
  po_id = (select id from purchase_orders
            where procurement_id = '61000000-0000-0000-0000-000000000010'
              and po_number = 'PO-2505100001')
where id = '61000000-0000-0000-0000-000000003010';  -- GR for SP2403-002

update procurement_invoices set
  po_id = (select id from purchase_orders
            where procurement_id = '61000000-0000-0000-0000-000000000010'
              and po_number = 'PO-2505100001')
where id = '61000000-0000-0000-0000-000000004010';  -- VI for SP2403-002

-- Enrich VI reference_number + amount for SP2403-002
update procurement_invoices
  set reference_number = 'INV-RM-2025-0630', amount = 630000
  where id = '61000000-0000-0000-0000-000000004010';

-- Payment for SP2403-002 (PAY-2507150001 = ~7 days after VI 2025-07-10)
insert into payments
  (id, procurement_id, invoice_id, pay_number, reference_number, status, date, amount)
values
  ('63000000-0000-0000-0000-000000000010',
   '61000000-0000-0000-0000-000000000010',
   '61000000-0000-0000-0000-000000004010',
   'PAY-2507150001', 'TT-RM-2025-0094', 'Paid', '2025-07-15', 630000)
on conflict (id) do nothing;

-- ── (t3) PROC-2026-005 Paid (60000000-...-005): add PR + PO + RFQ + GR + Payment ─
-- Dates: PR 2025-12-01, RFQ 2025-11-25 (VQ is 2025-11-25), PO 2025-12-01
-- VI exists (auto-id, VI-2512010001, paid). Need to use subquery for invoice_id.

insert into purchase_requests
  (procurement_id, pr_number, reference_number, status, date, amount)
values
  ('60000000-0000-0000-0000-000000000005',
   'PR-2512010001', 'REQ-2025-1130', 'Approved', '2025-12-01', 320000)
on conflict do nothing;

insert into purchase_orders
  (procurement_id, po_number, reference_number, status, date, amount)
values
  ('60000000-0000-0000-0000-000000000005',
   'PO-2512010001', 'PO-CE-2512-1130', 'Closed', '2025-12-01', 320000)
on conflict do nothing;

insert into rfqs
  (id, procurement_id, rfq_number, reference_number, status, date, amount)
values
  ('62000000-0000-0000-0000-000000000011',
   '60000000-0000-0000-0000-000000000005',
   'RFQ-2511260001', 'CCE-RFQ-2511', 'Closed', '2025-11-26', 320000)
on conflict (id) do nothing;

-- Link VQ for PROC-2026-005 to its RFQ
update procurement_quotations set rfq_id = '62000000-0000-0000-0000-000000000011'
  where procurement_id = '60000000-0000-0000-0000-000000000005' and is_selected = true;

-- PROC-2026-005 had only a VI but no GR — add GR so the stepper reads complete
insert into procurement_receipts
  (id, procurement_id, gr_number, receipt_date, status, reference_number)
values
  ('61000000-0000-0000-0000-000000003015',
   '60000000-0000-0000-0000-000000000005',
   'GR-2512101001', '2025-12-10', 'Complete', 'DN-CE-2025-1210')
on conflict (id) do nothing;

-- Link new GR to the PO
update procurement_receipts set
  po_id = (select id from purchase_orders
            where procurement_id = '60000000-0000-0000-0000-000000000005'
              and po_number = 'PO-2512010001')
where id = '61000000-0000-0000-0000-000000003015';

-- Link the existing VI for PROC-2026-005 to the PO
update procurement_invoices set
  po_id = (select id from purchase_orders
            where procurement_id = '60000000-0000-0000-0000-000000000005'
              and po_number = 'PO-2512010001')
where procurement_id = '60000000-0000-0000-0000-000000000005';

-- Enrich VI reference_number + amount for PROC-2026-005
update procurement_invoices
  set reference_number = 'INV-CE-2025-3200', amount = 320000
  where procurement_id = '60000000-0000-0000-0000-000000000005';

-- Payment for PROC-2026-005 — reference invoice by procurement_id (auto-id)
insert into payments
  (id, procurement_id, invoice_id, pay_number, reference_number, status, date, amount)
values
  ('63000000-0000-0000-0000-000000000015',
   '60000000-0000-0000-0000-000000000005',
   (select id from procurement_invoices
     where procurement_id = '60000000-0000-0000-0000-000000000005' limit 1),
   'PAY-2512221001', 'TT-CE-2025-1130', 'Paid', '2025-12-22', 320000)
on conflict (id) do nothing;

-- ── (t4) procurement_status_events — condensed history for SP2402-001 ────────
-- Actors: PM (a2) submits/sources/orders; Exec (a1) approves; Finance (a3) invoices/pays.
-- Timestamps from procurement created_at 2025-06-10.

insert into procurement_status_events
  (id, procurement_id, from_status, to_status, actor_id, notes, created_at)
values
  ('64000000-0000-0000-0000-000000000010',
   '61000000-0000-0000-0000-000000000005',
   'Draft', 'Requested',
   '00000000-0000-0000-0000-0000000000a2',
   'Initial request for 12,000 PV modules — Cascade Foods 6.0 MW ground-mount.',
   '2025-06-10T08:30:00Z'),
  ('64000000-0000-0000-0000-000000000011',
   '61000000-0000-0000-0000-000000000005',
   'Requested', 'Approved',
   '00000000-0000-0000-0000-0000000000a1',
   'Approved against Cascade Foods active budget. Large module order — priority delivery.',
   '2025-06-11T11:00:00Z'),
  ('64000000-0000-0000-0000-000000000012',
   '61000000-0000-0000-0000-000000000005',
   'Approved', 'Vendor Quoted',
   '00000000-0000-0000-0000-0000000000a2',
   'RFQ issued to SunVolt. Quote SVX-Q-2502-01 received at 3,700,000.',
   '2025-06-13T09:45:00Z'),
  ('64000000-0000-0000-0000-000000000013',
   '61000000-0000-0000-0000-000000000005',
   'Vendor Quoted', 'Quote Selected',
   '00000000-0000-0000-0000-0000000000a2',
   'SunVolt selected — volume pricing and IEC 61215 certified.',
   '2025-06-13T14:00:00Z'),
  ('64000000-0000-0000-0000-000000000014',
   '61000000-0000-0000-0000-000000000005',
   'Quote Selected', 'Ordered',
   '00000000-0000-0000-0000-0000000000a2',
   'PO-2506200001 raised. Delivery window Nov 2025 — DAP Incoterms agreed.',
   '2025-06-20T10:00:00Z'),
  ('64000000-0000-0000-0000-000000000015',
   '61000000-0000-0000-0000-000000000005',
   'Ordered', 'Received',
   '00000000-0000-0000-0000-0000000000a4',
   'GR-2511250001 — all 12,000 panels received at Cascade Foods site. Inspection passed.',
   '2025-11-25T15:30:00Z'),
  ('64000000-0000-0000-0000-000000000016',
   '61000000-0000-0000-0000-000000000005',
   'Received', 'Vendor Invoiced',
   '00000000-0000-0000-0000-0000000000a3',
   'VI-2512010001 received from SunVolt. 30-day payment terms.',
   '2025-12-01T09:00:00Z'),
  ('64000000-0000-0000-0000-000000000017',
   '61000000-0000-0000-0000-000000000005',
   'Vendor Invoiced', 'Paid',
   '00000000-0000-0000-0000-0000000000a3',
   'TT-SV-2025-0209 — 3,700,000 settled by bank transfer. Case closed.',
   '2025-12-08T13:00:00Z')
on conflict (id) do nothing;

-- ── (t5) procurement_status_events — condensed history for SP2403-001 ────────
-- SP2403-001 Paid — Atlas Chemicals 2.8 MW carport.
-- Timestamps from procurement created_at 2025-04-01.

insert into procurement_status_events
  (id, procurement_id, from_status, to_status, actor_id, notes, created_at)
values
  ('64000000-0000-0000-0000-000000000020',
   '61000000-0000-0000-0000-000000000009',
   'Draft', 'Requested',
   '00000000-0000-0000-0000-0000000000a2',
   'Initial request for 5,200 PV modules — Atlas Chemicals 2.8 MW carport.',
   '2025-04-01T09:00:00Z'),
  ('64000000-0000-0000-0000-000000000021',
   '61000000-0000-0000-0000-000000000009',
   'Requested', 'Approved',
   '00000000-0000-0000-0000-0000000000a3',
   'Approved. Budget confirmed for Atlas Chemicals close-out project.',
   '2025-04-02T10:00:00Z'),
  ('64000000-0000-0000-0000-000000000022',
   '61000000-0000-0000-0000-000000000009',
   'Approved', 'Vendor Quoted',
   '00000000-0000-0000-0000-0000000000a2',
   'RFQ issued to SunVolt. Quote SVX-Q-2503-01 received at 1,440,000.',
   '2025-04-04T11:30:00Z'),
  ('64000000-0000-0000-0000-000000000023',
   '61000000-0000-0000-0000-000000000009',
   'Vendor Quoted', 'Quote Selected',
   '00000000-0000-0000-0000-0000000000a2',
   'SunVolt selected.',
   '2025-04-04T14:00:00Z'),
  ('64000000-0000-0000-0000-000000000024',
   '61000000-0000-0000-0000-000000000009',
   'Quote Selected', 'Ordered',
   '00000000-0000-0000-0000-0000000000a2',
   'PO-2504100001 issued to SunVolt.',
   '2025-04-10T09:00:00Z'),
  ('64000000-0000-0000-0000-000000000025',
   '61000000-0000-0000-0000-000000000009',
   'Ordered', 'Received',
   '00000000-0000-0000-0000-0000000000a4',
   'GR-2506100001 — all panels received at Atlas Chemicals carport site.',
   '2025-06-10T16:00:00Z'),
  ('64000000-0000-0000-0000-000000000026',
   '61000000-0000-0000-0000-000000000009',
   'Received', 'Vendor Invoiced',
   '00000000-0000-0000-0000-0000000000a3',
   'VI-2506150001 received. 10-day net terms.',
   '2025-06-15T10:00:00Z'),
  ('64000000-0000-0000-0000-000000000027',
   '61000000-0000-0000-0000-000000000009',
   'Vendor Invoiced', 'Paid',
   '00000000-0000-0000-0000-0000000000a3',
   'TT-SV-2025-0078 — 1,440,000 settled. Case closed.',
   '2025-06-20T11:00:00Z')
on conflict (id) do nothing;



-- §U  platform operator (ADR-0049; FR-OPR-003). Seeded Operator = operator@pmo.test.
--     Mirror in docs/environments.md provisioning runbook (ADR-0047) for real projects.
--     FK note: platform_operators.user_id → profiles(id); profiles seeded in §D above, so this
--     end-of-file append is FK-safe.
insert into auth.users
  (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
   raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
   confirmation_token, recovery_token, email_change, email_change_token_new,
   email_change_token_current, reauthentication_token)
values
  ('00000000-0000-0000-0000-000000000000','00000000-0000-0000-0000-0000000000ff',
   'authenticated','authenticated','operator@pmo.test',
   crypt('Passw0rd!dev', gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', '{}', now(), now(),
   '', '', '', '', '', '')
on conflict (id) do nothing;

insert into profiles (id, org_id, full_name, email, role, title) values
  ('00000000-0000-0000-0000-0000000000ff',
   '00000000-0000-0000-0000-000000000001',
   'Platform Operator','operator@pmo.test','Admin','Platform Operator')
on conflict (id) do nothing;

insert into platform_operators (user_id, granted_by) values
  ('00000000-0000-0000-0000-0000000000ff','00000000-0000-0000-0000-0000000000ff')
on conflict (user_id) do nothing;

-- ─────────────────────────────────────────────────────────────────────────────────────────────────
-- ⚑ Local-only: the ERPNext webhook secret, in VAULT.
--
-- ADR-0061 / #355 / #357 moved per-org secret resolution to VAULT-ONLY: `resolvePerOrgSecret` used to
-- fall back to `Deno.env.get(webhook_secret_ref)`, and that fallback is gone. The served
-- `erpnext-webhook` therefore resolves NO employing org when the ref is missing from Vault, and every
-- inbound event answers 401 — which looks exactly like a bad HMAC and reads as a product defect.
--
-- The e2e binding names `webhook_secret_ref = 'DEMO_ERP_WEBHOOK_SECRET'`; this seeds that name with the
-- value the specs sign with. Seeded HERE (not from a spec) because `create_vault_secret_for_org` is
-- Admin-gated on `auth.uid()` and a service_role caller gets 42501 — while `seed.sql` runs as
-- `postgres` on `db reset`, which is exactly the privilege this needs. `seed.sql` is LOCAL ONLY and is
-- never applied to a cloud project (docs/environments.md).
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'DEMO_ERP_WEBHOOK_SECRET') then
    perform vault.create_secret('local-e2e-webhook-secret', 'DEMO_ERP_WEBHOOK_SECRET',
      'ERPNext webhook HMAC secret for the local e2e lane (see supabase/seed.sql)');
  end if;
end $$;

-- ============================================================
-- §V  meetings (#526) — the rendered gates need a POPULATED page (I2, spec review 2026-08-24)
--     Both AUTHORED BY pm@acme.test (a2): reads are attendance ∪ author ∪ grant ∪ Admin
--     (0205/DD-MTG-7), so meetings authored by anyone else would BLANK the list for the
--     axe/no-bleed users and the gates would certify an empty shell. The engineer (a4)
--     attends EE-1 so engineer-role journeys see a populated list too. LOCAL-ONLY file.
--     notes_text / notes_search are trigger-maintained on insert — never seeded by hand.
-- ============================================================

insert into meetings (id, project_id, title, occurred_at, location, notes, is_template, created_by_id) values
  -- EE-1: projected meeting on SP-2401 (Meridian), several-block minute, 2 attendees below.
  ('ee000000-0000-0000-0000-000000000001',
   '41000000-0000-0000-0000-000000000001',
   'Meridian PV — weekly site coordination',
   now()-interval '9 days','Meridian site office',
   '[{"type":"p","text":"Reviewed the crane schedule against the civil works handover."},
     {"type":"p","text":"Priya confirmed the inverter delivery window slips one week."},
     {"type":"p","text":"Agreed to re-sequence string testing ahead of the switchgear inspection."},
     {"type":"p","text":"Open risk: the access road closure overlaps the module delivery days."}]'::jsonb,
   false,'00000000-0000-0000-0000-0000000000a2'),
  -- EE-2: project-less TEMPLATE (excluded from the default list; the template flag path).
  ('ee000000-0000-0000-0000-000000000002',
   null,
   'Weekly coordination template',
   now()-interval '30 days',null,
   '[{"type":"p","text":"Attendance and safety moment."},
     {"type":"p","text":"Progress vs plan."},
     {"type":"p","text":"Risks and decisions."}]'::jsonb,
   true,'00000000-0000-0000-0000-0000000000a2')
on conflict (id) do nothing;

insert into meeting_attendees (id, meeting_id, profile_id, contact_id, display_name) values
  ('ee100000-0000-0000-0000-000000000001','ee000000-0000-0000-0000-000000000001',
   '00000000-0000-0000-0000-0000000000a4',null,null),                                   -- Tomas (Engineer)
  ('ee100000-0000-0000-0000-000000000002','ee000000-0000-0000-0000-000000000001',
   null,'ce000000-0000-0000-0000-000000000001',null)                                    -- Priya Mehta (contact)
on conflict (id) do nothing;

-- Approved seed procurements carry the approved amount their approval would have stamped (0349).
select public.backfill_procurement_approved_total();

-- #1512 stock master data (S1). Master data only: no ledger rows (S2a seeds opening stock through the posting RPC).
-- Fixed 1512.... ids (15121000 prefix, distinct from the pgTAP fixtures' 15120000); org = the seed org; keepers are the seeded Engineer and Project Manager accounts.
insert into public.stock_units (id, org_id, code, name, whole_only) values
  ('15121000-0000-0000-0000-0000000000d1','00000000-0000-0000-0000-000000000001','bag','Bag',true),
  ('15121000-0000-0000-0000-0000000000d2','00000000-0000-0000-0000-000000000001','m','Metre',false),
  ('15121000-0000-0000-0000-0000000000d3','00000000-0000-0000-0000-000000000001','kg','Kilogram',false),
  ('15121000-0000-0000-0000-0000000000d4','00000000-0000-0000-0000-000000000001','pcs','Piece',true),
  ('15121000-0000-0000-0000-0000000000d5','00000000-0000-0000-0000-000000000001','L','Litre',false)
on conflict do nothing;
insert into public.stock_items (id, org_id, code, name, unit_id, lead_time_days) values
  ('15121000-0000-0000-0000-000000001001','00000000-0000-0000-0000-000000000001','CEM-50','Cement 50kg','15121000-0000-0000-0000-0000000000d1',7),
  ('15121000-0000-0000-0000-000000001002','00000000-0000-0000-0000-000000000001','REBAR-12','Rebar 12mm','15121000-0000-0000-0000-0000000000d3',14),
  ('15121000-0000-0000-0000-000000001003','00000000-0000-0000-0000-000000000001','CABLE-4','Cable 4mm','15121000-0000-0000-0000-0000000000d2',10),
  ('15121000-0000-0000-0000-000000001004','00000000-0000-0000-0000-000000000001','CABLE-10','Cable 10mm','15121000-0000-0000-0000-0000000000d2',10),
  ('15121000-0000-0000-0000-000000001005','00000000-0000-0000-0000-000000000001','SAND','Sand','15121000-0000-0000-0000-0000000000d3',3),
  ('15121000-0000-0000-0000-000000001006','00000000-0000-0000-0000-000000000001','GRAVEL','Gravel','15121000-0000-0000-0000-0000000000d3',3),
  ('15121000-0000-0000-0000-000000001007','00000000-0000-0000-0000-000000000001','PAINT-W','White paint','15121000-0000-0000-0000-0000000000d5',5),
  ('15121000-0000-0000-0000-000000001008','00000000-0000-0000-0000-000000000001','DIESEL','Diesel','15121000-0000-0000-0000-0000000000d5',2),
  ('15121000-0000-0000-0000-000000001009','00000000-0000-0000-0000-000000000001','BRICK','Brick','15121000-0000-0000-0000-0000000000d4',7),
  ('15121000-0000-0000-0000-00000000100a','00000000-0000-0000-0000-000000000001','BOLT-M12','Bolt M12','15121000-0000-0000-0000-0000000000d4',21),
  ('15121000-0000-0000-0000-00000000100b','00000000-0000-0000-0000-000000000001','PIPE-PVC','PVC pipe 3in','15121000-0000-0000-0000-0000000000d2',10),
  ('15121000-0000-0000-0000-00000000100c','00000000-0000-0000-0000-000000000001','PANEL-PV','Solar panel mounting rail','15121000-0000-0000-0000-0000000000d4',30)
on conflict do nothing;
insert into public.stock_warehouses (id, org_id, code, name, kind, project_id) values
  ('15121000-0000-0000-0000-000000002001','00000000-0000-0000-0000-000000000001','CENTRAL','Central store','central',null),
  ('15121000-0000-0000-0000-000000002002','00000000-0000-0000-0000-000000000001','SITE-A','Site A store','site','40000000-0000-0000-0000-000000000001'),
  ('15121000-0000-0000-0000-000000002003','00000000-0000-0000-0000-000000000001','SITE-B','Site B store','site','40000000-0000-0000-0000-000000000004'),
  ('15121000-0000-0000-0000-000000002004','00000000-0000-0000-0000-000000000001','SITE-C','Site C store','site','40000000-0000-0000-0000-000000000013')
on conflict do nothing;
insert into public.stock_warehouse_keepers (org_id, warehouse_id, user_id) values
  ('00000000-0000-0000-0000-000000000001','15121000-0000-0000-0000-000000002002','00000000-0000-0000-0000-0000000000a4'),
  ('00000000-0000-0000-0000-000000000001','15121000-0000-0000-0000-000000002003','00000000-0000-0000-0000-0000000000a2')
on conflict do nothing;

-- #1512 S2a opening stock, posted THROUGH the posting RPC as the seeded Admin (no direct ledger write: the seed obeys the
-- single-writer invariant it tests). Fixed client_request_ids make a re-run a no-op (FR-STK-015). Unit costs are in the seed org's currency (USD).
do $$
declare c text := '15121000-0000-0000-0000-'; w_cen uuid := '15121000-0000-0000-0000-000000002001';
begin
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}', true);
  perform public.create_stock_document(jsonb_build_object('kind','receive','warehouse_id',w_cen,'note','Opening stock'),
    jsonb_build_array(
      jsonb_build_object('item_id',c||'000000001001','quantity',400,  'unit_cost',8.50),
      jsonb_build_object('item_id',c||'000000001002','quantity',5000, 'unit_cost',0.95),
      jsonb_build_object('item_id',c||'000000001003','quantity',1500, 'unit_cost',1.20),
      jsonb_build_object('item_id',c||'000000001004','quantity',600,  'unit_cost',3.50),
      jsonb_build_object('item_id',c||'000000001005','quantity',20000,'unit_cost',0.03),
      jsonb_build_object('item_id',c||'000000001006','quantity',25000,'unit_cost',0.035),
      jsonb_build_object('item_id',c||'000000001007','quantity',200,  'unit_cost',9.00),
      jsonb_build_object('item_id',c||'000000001008','quantity',2000, 'unit_cost',1.10),
      jsonb_build_object('item_id',c||'000000001009','quantity',10000,'unit_cost',0.45),
      jsonb_build_object('item_id',c||'00000000100a','quantity',800,  'unit_cost',0.60),
      jsonb_build_object('item_id',c||'00000000100b','quantity',300,  'unit_cost',4.50),
      jsonb_build_object('item_id',c||'00000000100c','quantity',120,  'unit_cost',28.00)),
    true, (c||'0000000f0001')::uuid);
  perform public.create_stock_document(jsonb_build_object('kind','transfer','warehouse_id',w_cen,'to_warehouse_id',c||'000000002002'),
    jsonb_build_array(jsonb_build_object('item_id',c||'000000001001','quantity',80),
                      jsonb_build_object('item_id',c||'000000001002','quantity',1200),
                      jsonb_build_object('item_id',c||'000000001003','quantity',400)), true, (c||'0000000f0002')::uuid);
  perform public.create_stock_document(jsonb_build_object('kind','transfer','warehouse_id',w_cen,'to_warehouse_id',c||'000000002003'),
    jsonb_build_array(jsonb_build_object('item_id',c||'000000001005','quantity',5000),
                      jsonb_build_object('item_id',c||'000000001006','quantity',6000),
                      jsonb_build_object('item_id',c||'000000001009','quantity',3000)), true, (c||'0000000f0003')::uuid);
  perform public.create_stock_document(jsonb_build_object('kind','transfer','warehouse_id',w_cen,'to_warehouse_id',c||'000000002004'),
    jsonb_build_array(jsonb_build_object('item_id',c||'00000000100a','quantity',200),
                      jsonb_build_object('item_id',c||'00000000100c','quantity',40),
                      jsonb_build_object('item_id',c||'000000001008','quantity',500)), true, (c||'0000000f0004')::uuid);
  perform set_config('request.jwt.claims', '', true);
end $$;

-- #1512 S5 BoQ + allowances. P001 (Innovate Corp HQ Fit-Out, Ongoing) takes the demo: its SITE-A store holds cement, rebar and
-- cable, and no BoQ / progress test reads P001 (P013 is kept BoQ-free for the delivery-milestone journey). Issues are posted
-- THROUGH the RPC in two months relative to the org's today, so the consumption report always has last month and this month.
-- Cement on FO-01 ends over its allowance (67 issued - 3 returned = 64 vs 60); rebar on FO-04 has no allowance (unplanned).
insert into public.boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate, line_no) values
  ('15121000-0000-0000-0000-00000000b001','00000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','FO-01','Floor screed','m2',1200,18,1),
  ('15121000-0000-0000-0000-00000000b002','00000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','FO-02','Blockwork partitions','m2',800,32,2),
  ('15121000-0000-0000-0000-00000000b003','00000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','FO-03','Electrical first fix','m',2500,6,3),
  ('15121000-0000-0000-0000-00000000b004','00000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','FO-04','Structural reinforcement','kg',6000,2.1,4)
on conflict do nothing;
insert into public.boq_material_allowances (id, org_id, boq_item_id, item_id, planned_quantity) values
  ('15121000-0000-0000-0000-00000000a001','00000000-0000-0000-0000-000000000001','15121000-0000-0000-0000-00000000b001','15121000-0000-0000-0000-000000001001',60),
  ('15121000-0000-0000-0000-00000000a002','00000000-0000-0000-0000-000000000001','15121000-0000-0000-0000-00000000b003','15121000-0000-0000-0000-000000001003',300)
on conflict do nothing;
do $$
declare c text := '15121000-0000-0000-0000-'; w_a uuid := '15121000-0000-0000-0000-000000002002'; p uuid := '40000000-0000-0000-0000-000000000001';
  m0 date := date_trunc('month', public.stock_org_today('00000000-0000-0000-0000-000000000001'))::date; m1 date; v_doc uuid; v_line uuid;
begin
  m1 := (m0 - interval '1 month')::date;
  -- last month, by the Admin (may date any past day)
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}', true);
  perform public.create_stock_document(jsonb_build_object('kind','issue','warehouse_id',w_a,'project_id',p,'occurred_on',(m1 + 4)::text),
    jsonb_build_array(jsonb_build_object('item_id',c||'000000001001','quantity',20,'boq_item_id',c||'00000000b001')), true, (c||'0000000f0101')::uuid);
  perform public.create_stock_document(jsonb_build_object('kind','issue','warehouse_id',w_a,'project_id',p,'occurred_on',(m1 + 19)::text),
    jsonb_build_array(jsonb_build_object('item_id',c||'000000001001','quantity',25,'boq_item_id',c||'00000000b001'),
                      jsonb_build_object('item_id',c||'000000001003','quantity',150,'boq_item_id',c||'00000000b003')), true, (c||'0000000f0102')::uuid);
  -- this month (day 1, never in the future), by the SITE-A keeper
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}', true);
  v_doc := public.create_stock_document(jsonb_build_object('kind','issue','warehouse_id',w_a,'project_id',p,'occurred_on',m0::text),
    jsonb_build_array(jsonb_build_object('item_id',c||'000000001001','quantity',22,'boq_item_id',c||'00000000b001'),
                      jsonb_build_object('item_id',c||'000000001002','quantity',120,'boq_item_id',c||'00000000b004')), true, (c||'0000000f0103')::uuid);
  select id into v_line from public.stock_document_lines where document_id = v_doc and item_id = (c||'000000001001')::uuid;
  perform public.create_stock_document(jsonb_build_object('kind','return','warehouse_id',w_a,'occurred_on',m0::text),
    jsonb_build_array(jsonb_build_object('item_id',c||'000000001001','quantity',3,'source_line_id',v_line)), true, (c||'0000000f0104')::uuid);
  perform set_config('request.jwt.claims', '', true);
end $$;

-- #1512 S6 reorder levels, set THROUGH the RPC as the seeded Admin. Cement at Site A (16 on hand) and sand at Site B (5,000) end below
-- their level and so appear on the worklist; rebar and cable sit above theirs. History is too short for a suggestion on any seeded pair.
do $$
declare c text := '15121000-0000-0000-0000-';
begin
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}', true);
  perform public.set_stock_reorder_level((c||'000000002002')::uuid, (c||'000000001001')::uuid, 60, 100);
  perform public.set_stock_reorder_level((c||'000000002003')::uuid, (c||'000000001005')::uuid, 6000, 10000);
  perform public.set_stock_reorder_level((c||'000000002002')::uuid, (c||'000000001002')::uuid, 800, 1500);
  perform public.set_stock_reorder_level((c||'000000002002')::uuid, (c||'000000001003')::uuid, 200, 400);
  perform set_config('request.jwt.claims', '', true);
end $$;

-- Stable submitted claim for expense-detail route captures.
insert into public.expense_claims (id, claimant_id, project_id, budget_category, title, currency, amount, status, submitted_at)
values ('fe251100-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a2',
        '41000000-0000-0000-0000-000000000001', 'Materials', 'Approval route review', 'IDR', 0, 'Submitted', '2026-11-19 00:00:00+00')
on conflict (id) do nothing;

-- §W  record-surface fixtures — deterministic synthetic local records for measurement routes/states.
--     These rows address expense, imprest, equipment, stock and saved-view records, plus archived
--     warehouse/company history. Use fixed fixture IDs where callers need a stable deep link; use the
--     shipped RPC idempotency keys for generated stock-history documents. Preserve the local seed's
--     existing defaults and probes. The seed is for local reset only.
--     Rows follow the neighbouring sections: org 00000000-…0001, Engineer a4, PM a2, Finance a3,
--     Admin a5, project P001 40000000-…0001, the USD org default, and the §"stock master data" items/warehouses.
-- ============================================================

-- W.1 — expense claim (/expenses/:claimId). Money: filed by the seeded ENGINEER (a4) on P001 and LEFT
-- SUBMITTED, because the record's approval surface is the point — Finance (a3) and the PM read it in the
-- approver queue, while the claimant sees the Engineer's own edit/withdraw surface. Created as a Draft with
-- its lines, then moved by the REAL RPC (transition_expense_claim): the amount is the sum of the lines and
-- the claim number is minted at submit, exactly as the app does it (no forged Submitted row, no hand-set
-- amount — 0247 §2/§3 would refuse both from a client).
insert into expense_claims (id, org_id, kind, claimant_id, project_id, budget_category, title, purpose)
values ('5eed0000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','claim',
        '00000000-0000-0000-0000-0000000000a4','40000000-0000-0000-0000-000000000001',
        'Travel & accommodation','Site survey — Meridian switchgear room',
        'Two-day survey of the Meridian switchgear room ahead of string testing.')
on conflict (id) do nothing;

insert into expense_claim_lines (id, claim_id, expense_date, expense_type, description, amount) values
  ('5eed0000-0000-0000-0000-000000000011','5eed0000-0000-0000-0000-000000000001',
   current_date - 9,'Travel','Rail fare to site and back',148.50),
  ('5eed0000-0000-0000-0000-000000000012','5eed0000-0000-0000-0000-000000000001',
   current_date - 9,'Local transport','Taxi from the station to the switchgear room',96.00)
on conflict (id) do nothing;

do $$
begin
  -- Re-run safe: only a claim still in Draft is submitted (a second run is a no-op).
  if exists (select 1 from public.expense_claims
              where id = '5eed0000-0000-0000-0000-000000000001' and status = 'Draft') then
    perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}', true);
    perform public.transition_expense_claim('5eed0000-0000-0000-0000-000000000001', 'Submitted');
    perform set_config('request.jwt.claims', '', true);
  end if;
end $$;

-- W.2 — imprest float (/imprest/:floatId). Finance (a3) proposes the amount, the project's manager (a2)
-- holds the cash, and Admin (a5) decides it. The fixture rows keep stable IDs; the decision itself goes
-- through decide_imprest_float_change(), which enforces proposer/custodian separation (0422 §3/DD-IMP-7).
insert into org_imprest_settings (org_id, procurement_limit, updated_by)
values ('00000000-0000-0000-0000-000000000001', 25000, '00000000-0000-0000-0000-0000000000a5')
on conflict (org_id) do nothing;

insert into imprest_floats (id, org_id, project_id, custodian_id, float_amount, currency, created_by)
values ('5eed0000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001',
        '40000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000a2',
        0,'USD','00000000-0000-0000-0000-0000000000a3')
on conflict (id) do nothing;

insert into imprest_float_changes
  (id, org_id, float_id, proposed_amount, status, proposed_by)
values ('5eed0000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000001',
        '5eed0000-0000-0000-0000-000000000002',12000,'Proposed',
        '00000000-0000-0000-0000-0000000000a3')
on conflict (id) do nothing;

do $$
begin
  if exists (select 1 from public.imprest_float_changes
              where id = '5eed0000-0000-0000-0000-000000000021' and status = 'Proposed') then
    perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}', true);
    perform public.decide_imprest_float_change(
      '5eed0000-0000-0000-0000-000000000021', true, 'Reviewed synthetic fixture amount');
    perform set_config('request.jwt.claims', '', true);
  end if;
end $$;

-- W.3 — equipment asset (/equipment/assets/:assetId). The thin asset reference an Admin/PM keeps by hand
-- (FR-EQU-022), plus a short history so the record is not an empty shell: three APPROVED usage entries over
-- two months and one hire-rate costing setting. The Engineer (a4) authors usage and the project's PM (a2)
-- approves through transition_equipment_usage() — approver ≠ author (0447 equipment_usage_sod). The costing
-- setting is written through save_equipment_costing (0460: Admin/Finance only) and list_equipment_allocations
-- charges approved hours at the hire rate, so the allocations card has two months of rows.
insert into equipment_assets (id, org_id, code, name, default_unit, created_by)
values ('5eed0000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000001',
        'EQ-EXC-01','Excavator 20t — Meridian civil works','hours','00000000-0000-0000-0000-0000000000a5')
on conflict (id) do nothing;

insert into equipment_usage_entries
  (id, org_id, asset_id, project_id, work_date, quantity, unit, kind, note, status, author_id)
values
  ('5eed0000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000001',
   '5eed0000-0000-0000-0000-000000000003','40000000-0000-0000-0000-000000000001',
   (date_trunc('month', current_date - interval '2 months') + interval '11 days')::date,7.5,'hours','work',
   'Synthetic earthworks sample','Draft','00000000-0000-0000-0000-0000000000a4'),
  ('5eed0000-0000-0000-0000-000000000032','00000000-0000-0000-0000-000000000001',
   '5eed0000-0000-0000-0000-000000000003','40000000-0000-0000-0000-000000000001',
   (date_trunc('month', current_date - interval '1 month') + interval '2 days')::date,8,'hours','work',
   'Synthetic trenching sample','Draft','00000000-0000-0000-0000-0000000000a4'),
  ('5eed0000-0000-0000-0000-000000000033','00000000-0000-0000-0000-000000000001',
   '5eed0000-0000-0000-0000-000000000003','40000000-0000-0000-0000-000000000001',
   (date_trunc('month', current_date - interval '1 month') + interval '16 days')::date,6,'hours','work',
   'Synthetic internal yard sample','Draft','00000000-0000-0000-0000-0000000000a4')
on conflict (id) do nothing;

do $$
begin
  if not exists (select 1 from public.equipment_costing_settings
                  where asset_id = '5eed0000-0000-0000-0000-000000000003' and is_current) then
    perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}', true);
    perform public.save_equipment_costing(jsonb_build_object(
      'asset_id','5eed0000-0000-0000-0000-000000000003','basis','hire_rate','work_rate',95,
      'rate_unit','hours','charge_category','Equipment',
      'effective_from',(date_trunc('month', current_date - interval '2 months'))::date::text));
    perform set_config('request.jwt.claims', '', true);
  end if;
end $$;

do $$
declare v_entry record; v_status text;
begin
  for v_entry in
    select id, status from public.equipment_usage_entries
     where id in ('5eed0000-0000-0000-0000-000000000031',
                  '5eed0000-0000-0000-0000-000000000032',
                  '5eed0000-0000-0000-0000-000000000033')
     order by work_date, id
  loop
    v_status := v_entry.status;
    if v_status = 'Draft' then
      perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}', true);
      perform public.transition_equipment_usage(v_entry.id, 'Submitted', null);
      v_status := 'Submitted';
    end if;
    if v_status = 'Submitted' then
      perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}', true);
      perform public.transition_equipment_usage(v_entry.id, 'Approved', 'Reviewed synthetic fixture usage');
    end if;
  end loop;
  perform set_config('request.jwt.claims', '', true);
end $$;

-- W.4 — stock receive document (/stock/documents/:documentId and …/:documentId/edit). One line, DRAFT.
-- The seed's other receipts are POSTED through create_stock_document() (§"opening stock"), which mints its own
-- random id — unusable as a citable seed record. A DRAFT is written directly and deliberately: a draft owns
-- NO ledger row and NO balance, so the single-writer invariant (0413/FR-STK-072: only stock_write_entry writes
-- the ledger) still holds, and the record page renders its real Draft state (Post action, one line, no
-- entries). Authored by the SITE-A keeper (a4 — §"stock master data" keepers), so the row is one the RPCs
-- would themselves accept (PQ-1: a receive is authored by the warehouse's keeper or an Admin). Posting it is
-- the storekeeper's action, not the seed's.
insert into stock_documents (id, org_id, number, kind, status, warehouse_id, note, occurred_on, created_by)
values ('5eed0000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000001',
        'RCV-SEED-0001','receive','Draft','15121000-0000-0000-0000-000000002002',
        'Site delivery awaiting the storekeeper''s count', current_date - 3,
        '00000000-0000-0000-0000-0000000000a4')
on conflict (id) do nothing;

insert into stock_document_lines (id, org_id, document_id, line_no, item_id, quantity, unit_cost)
values ('5eed0000-0000-0000-0000-000000000041','00000000-0000-0000-0000-000000000001',
        '5eed0000-0000-0000-0000-000000000004',1,
        '15121000-0000-0000-0000-00000000100c',24,28.00)
on conflict (id) do nothing;

-- W.4b — DRAFT STOCK COUNT (/stock/documents/:documentId/edit). NR-DS-19 asks for a draft count authored by
-- one keeper and viewed by another: SITE-A's keeper (a4) drafted it, so a4 sees the editable post count and
-- a2 (SITE-B's keeper, a PM) sees it read-only. Same reasoning as W.4 for writing a Draft directly: no ledger
-- row, so the single-writer invariant holds; a count line carries counted_quantity (never quantity) and the
-- expected quantity it was drawn against (0413 §1 shape check).
insert into stock_documents (id, org_id, number, kind, status, warehouse_id, note, occurred_on, created_by)
values ('5eed0000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000001',
        'CNT-SEED-0001','count','Draft','15121000-0000-0000-0000-000000002002',
        'Month-end count of the SITE-A store', current_date,
        '00000000-0000-0000-0000-0000000000a4')
on conflict (id) do nothing;

insert into stock_document_lines (id, org_id, document_id, line_no, item_id, counted_quantity, expected_quantity)
values ('5eed0000-0000-0000-0000-000000000061','00000000-0000-0000-0000-000000000001',
        '5eed0000-0000-0000-0000-000000000006',1,
        '15121000-0000-0000-0000-000000001001',21,22)
on conflict (id) do nothing;

-- W.4c — ARCHIVED WAREHOUSE (/stock, /stock/ledger, /stock/setup). NR-DS-17: every seeded warehouse is active,
-- so the archived case never rendered. The archive guard refuses a warehouse that still holds stock (0413
-- guard_stock_archive), and stock_validate_payload refuses to post INTO an archived warehouse (STK_ARCHIVED) —
-- "an archived warehouse with a positive balance" is a state the product cannot reach at all. What IS reachable
-- is a retired store that keeps its HISTORY: a receipt and a write-off that nets to zero, then the archive.
-- Both postings go through create_stock_document (single writer); the write-off is posted by the PM, not its
-- Admin author (0416/FR-STK-062), and the archive is a plain column update made once the balance is zero.
insert into stock_warehouses (id, org_id, code, name, kind, project_id) values
  ('5eed0000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000001',
   'SITE-OLD','Retired site store','site','40000000-0000-0000-0000-000000000001')
on conflict (id) do nothing;

insert into stock_warehouse_keepers (org_id, warehouse_id, user_id) values
  ('00000000-0000-0000-0000-000000000001','5eed0000-0000-0000-0000-000000000005',
   '00000000-0000-0000-0000-0000000000a4')
on conflict do nothing;

do $$
declare c text := '15121000-0000-0000-0000-'; w uuid := '5eed0000-0000-0000-0000-000000000005'; v_doc uuid; v_rev int;
begin
  if not exists (select 1 from public.stock_documents where org_id = '00000000-0000-0000-0000-000000000001'
                    and warehouse_id = w and kind = 'receive') then
    -- The Admin receives 10 bags for the retiring store (Admin author override is audited by the RPC).
    perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}', true);
    perform public.create_stock_document(jsonb_build_object('kind','receive','warehouse_id',w,
        'note','Final delivery to the retiring store'), jsonb_build_array(jsonb_build_object(
        'item_id',c||'000000001001','quantity',10,'unit_cost',8.50)), true, (c||'0000000f0901')::uuid);
    -- …then writes the 10 bags off (draft), and the PM posts the write-off (author ≠ poster; pin the draft's
    -- revision, which the post RPC compares or refuses with STK_STALE).
    v_doc := public.create_stock_document(jsonb_build_object('kind','adjustment','warehouse_id',w,
        'reason','Damaged bags written off as the store was retired'), jsonb_build_array(jsonb_build_object(
        'item_id',c||'000000001001','quantity',10,'direction','out')), false, (c||'0000000f0902')::uuid);
    select revision into v_rev from public.stock_documents where id = v_doc;
    perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}', true);
    perform public.post_stock_document(v_doc, v_rev);
    perform set_config('request.jwt.claims', '', true);
  end if;
  -- Zero on hand now, so the archive guard allows the retire (it is an update, not an insert: the guard has a say).
  -- Stamped after the movements, so the store's history reads in order.
  update public.stock_warehouses set archived_at = now()
   where id = w and archived_at is null;
end $$;

-- W.5 — saved views (/views/:viewId and …/:viewId/edit). TWO rows, because the cells need both sides of
-- ownership (0045: read = owner OR shared_org, edit = owner OR Admin):
--   A. owned by the ADMIN (a5) and SHARED with the org  → the owner's renderer/edit cells (129–132) and the
--      D12 "You cannot edit this view" state for any non-owner non-Admin, and NR-GLM-08's "shared view whose
--      author is not the viewer" for the PM and the Executive;
--   B. owned by the PROJECT MANAGER (a2), PRIVATE       → the PM's own view, so /views/:viewId/edit opens in
--      EDIT mode for its author (NR-GLM-05/06; NR-GLM-07 needs a second session archiving it).
-- Panels are the shape ViewBuilderPage writes, over the view DSL's whitelisted entities, so the renderer
-- compiles them and returns rows.
insert into user_views (id, org_id, user_id, name, description, scope, spec, created_at, updated_at) values
  ('5eed0000-0000-0000-0000-000000000007','00000000-0000-0000-0000-000000000001',
   '00000000-0000-0000-0000-0000000000a5','Delivery projects',
   'Projects in delivery with their code, name and status.',
   'shared_org',
   '{"version":1,"panels":[{"id":"p1","primitive":"DataTable","querySpec":{"entity":"projects","select":["code","name","status"],"filters":[{"column":"status","op":"in","value":["Ongoing Project","Close Out","Won, Pending KoM"]}],"orderBy":{"column":"code","dir":"asc"},"limit":20}}]}'::jsonb,
   now() - interval '12 days', now() - interval '12 days'),
  ('5eed0000-0000-0000-0000-000000000008','00000000-0000-0000-0000-000000000001',
   '00000000-0000-0000-0000-0000000000a2','Projects by status',
   'How the portfolio splits across pipeline and delivery stages.',
   'private',
   '{"version":1,"panels":[{"id":"p1","primitive":"StatTiles","querySpec":{"entity":"projects","select":["id"],"groupBy":"status","aggregate":{"fn":"count","column":"id","alias":"projects"},"limit":50}}]}'::jsonb,
   now() - interval '9 days', now() - interval '9 days')
on conflict (id) do nothing;

-- W.6 — ARCHIVED COMPANY + a synthetic contact still pointing at it (/contacts/:id, /companies/:id).
-- NR-DS-04's "archived company" half, and the state ContactDetail renders when the company is outside the live
-- directory: the fact row resolves the archived row through the single-company read and labels it
-- "Archived". The directory filters archived rows out (0012), so nothing else in the demo changes.
insert into companies (id, org_id, name, type, archived_at) values
  ('5eed0000-0000-0000-0000-000000000009','00000000-0000-0000-0000-000000000001',
   'Sample Archive Client','Client', now() - interval '4 months')
on conflict (id) do nothing;

insert into contacts (id, org_id, company_id, full_name, title, email, phone) values
  ('5eed0000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-000000000001',
   '5eed0000-0000-0000-0000-000000000009','Sample Record Contact','Synthetic archive fixture',
   'record-contact@example.invalid','+1 202-555-0101')
on conflict (id) do nothing;

-- W.7 — (withdrawn) The Microsoft 365 entitlement stays OFF in the seed: e2e journeys assume the unentitled
-- default and entitle one page at a time (e2e/helpers.ts grantM365EntitlementFixture). Measure the M365 card the
-- same way, by rewriting the org_features read for that page only.

-- Module switches (1670): a fresh database runs the migration with no data, which turns every module off for the demo
-- organisation. The demo shows everything, so turn them on here. Local seed only.
update public.organizations set module_people_crews = true, module_site_day = true, module_stock = true,
  module_purchasing_extras = true, module_billing_extras = true;
