# Role-setting working defaults (RR-3, 28 Nov 2026; revised same day)

Owner rulings: (1) settings must work out of the box — a working default fills an empty who-acts setting;
(2) revised: only WHO-ACTS defaults ship for every organisation. A process's CONTENT — which checks, which
close-out items, which request-chain steps, which billing template — is organisation data, never seeded or
backfilled; it reaches an organisation through `docs/private/build-1215/RR-3-apply-org.sql` (sample org; later the
client's real one) or its own Admin. Existing organisations' behaviour changes only where a who-acts default fills
an empty setting.

Sources re-traced at origin/dev `9f16436de` (latest bodies): `2290`+`2043`+`2441` (daily-report validation),
`1322` (keeper guard), `2041`+`1158` (crew tool report and photo gates), `2580` (PCM scheduled reports),
`2680`/`1001`+`1841`/`1365`+`1770`+`1773`/`1400`+`2040`+`2383` (the content surfaces, unchanged by this round).
RLS stays the authority (ADR-0016); `policy.ts` mirrors for UX only.

Job-role semantics (1840 `holds_job_role`): a person fills a role when they hold its key, or hold no key and have
the role's base access level. Orgs that never turned built-in roles on therefore get live defaults through level
inclusion; orgs that assign keys get exact routing.

## Requirements (EARS)

### FR-RSD-003 Daily-report validation roles (who acts — ships for every organisation)
- While `organizations.daily_report_validate_roles` is empty, the system SHALL admit as validators the holders of
  quantity_surveyor and project_control_manager (key held, or no key and the base level), besides today's Admin,
  Finance and the project's own manager.
- When an Admin sets validator roles, the system SHALL admit only those roles' key holders (2290 rule unchanged).
- The author SHALL never validate their own report (dsr_validate, unchanged).
- The validation queue's "waiting for validator" flag and the validation route SHALL honour the same effective
  role set.

### FR-RSD-006 Warehouse keeper fallback (who acts — ships for every organisation)
- When no keeper is named for a warehouse, the system SHALL let a member who fills storekeeper act as its keeper:
  post stock for that warehouse, and — on the receive side of a two-step transfer — receive a transfer addressed to
  it (`stock_transfer_actor_ok`, receive side). Scope (`stock_default_keeper`): a storekeeper key holder keeps any
  keeperless warehouse of the organisation; a member filling it by level only (an Engineer holding no key) keeps only
  the keeperless site location of a work order they work on (responsible person or current crew,
  `actor_engineer_work_orders`) — never the central store, another project's site or another work order's site.
  Light accounts get no level default. The screens read the same list (`stock_my_default_kept_warehouses`).
- When a keeper IS named for the warehouse, the system SHALL let only the named keepers (and an Admin, audited as
  the override) act — today's rules (1322 for posting, 1308 for receiving). The sender of a transfer still never
  receives their own shipment (FR-TST-024, unchanged).
- The fallback SHALL NOT count as the Admin override: no override audit is recorded for it.

### FR-RSD-007 Crew field controller fallback (who acts — ships for every organisation)
- When a crew names no field controller, the system SHALL let a member who fills site_supervisor (key held, or no
  key and the Engineer level) report the crew's tool damage/loss (report_crew_tool), upload its photo
  (crew_tool_is_reporter) and add its report files (crew_tool_can_report).
- When a crew DOES name a field controller, the system SHALL let only that person (besides the shipped crew-manager
  and keeping-storekeeper paths) act — today's rule (2041).
- A member holding a DIFFERENT job-role key SHALL NOT fill site_supervisor (1840: a keyed person is judged by their
  key alone).

### FR-RSD-008 Project Control Manager scheduled reports (ships default-on)
- Already shipped on dev (2580): `organizations.pcm_scheduled_reports_enabled` defaults to true. This round
  re-verifies and documents it; no change.

### FR-RSD-001/002/004/005 Process content — NOT seeded (apply-org only)
- Which standard checks exist (FR-RSD-001), which request-chain steps exist (FR-RSD-002), which billing template
  and QC-report step exists with `quality_inspector` as owner (FR-RSD-004), which close-out items exist with
  `project_control_manager` / `storekeeper` owners (FR-RSD-005): organisation data. The migration SHALL NOT create
  or backfill any of them; `seed_org_defaults` SHALL NOT gain content rows.
- `RR-3-apply-org.sql` SHALL set all of them explicitly for one organisation by id, idempotently, with a dry-run
  select first.
- Where an existing billing step or close-out item names no owner role, the shipped who-acts fallbacks stay
  (billing: Admin; close-out: Admin/Finance/the project's own manager) until an owner key is set.

## Acceptance criteria (Given/When/Then)

- **AC-RSD-003** Given no Admin setting, an unkeyed Engineer (level) and a keyed quantity_surveyor validate a
  submitted report and appear in the queue/route; the author is refused; when the Admin sets `{quantity_surveyor}`
  only, an unkeyed Engineer is refused and a keyed quantity_surveyor still validates.
- **AC-RSD-006** Given a warehouse with no keepers, a member filling storekeeper passes the keeper guard (no
  override audit) — an unkeyed Engineer only at their own work order's keeperless site, refused (keep and receive) at
  the keeperless central store and at another project's keeperless site; given a keeper named on that warehouse, the same member is refused and the named keeper passes;
  the Admin override still returns true.
- **AC-RSD-007** Given a crew with no field controller, a keyed site_supervisor and an unkeyed Engineer report a
  tool; a keyed buyer (same base level, different key) is refused; given a named field controller, only that
  person (besides shipped paths) reports.
- **AC-RSD-008** A new organisation has `pcm_scheduled_reports_enabled = true` (2580, unchanged).
- **AC-RSD-009** After `seed_org_defaults` runs for an organisation, it carries zero check lines, chain steps,
  close-out items and billing templates — another organisation is unchanged by this round.

## Layering (ADR-0010)

Every AC is owned by one pgTAP proof (`supabase/tests/2825_role_setting_defaults.test.sql`, mutation-checked per
the mut: notes in that file). The role-job screen tests: quantity_surveyor validates on the daily-report screen, a
storekeeper moves stock on the stock screen, a site_supervisor reports on the crew-tools screen, a
material_coordinator decides on the request screen (its chain set as an Admin would, restored after — content is
per-org). `pmo-portal/e2e/JOB-RSD-*.spec.ts`. FE gates mirror the database in `policy.ts`, `useStock.ts` and
`workOrderBillingSteps.ts` (UX only; RLS/RPC decide).
