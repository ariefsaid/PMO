# Operator runbook

This page is the public-safe inventory of rare, platform-level operator powers and the RIS provisioning sequence. It describes shipped behavior and current audit facts; it is not an audit design. Never put secrets, credential coordinates, environment-variable names, hosts, organization identifiers, or personal data here. For credential-shaped prerequisites, use the sanctioned `scripts/op-get.sh` procedure without recording what it retrieves.

For client data seeding and day-to-day agent operations through the PMO CLI, follow the [PMO agent operator runbook](runbooks/pmo-cli.md).

To provision a brand-new ERP for a client (company, chart of accounts, taxes, fiscal years and the service user's roles), follow [Set up a brand-new ERP](runbooks/erp-new-site-setup.md).

> **Operator = cross-org, platform-level, rare → guarded RPC + runbook.**  
> **Org-admin = within-org, routine → UI.**

An Operator is a platform grant, not an additional organization role. Reconsider a dedicated operator console only when shared multi-tenancy means a deployment holds more than a handful of organizations and these actions become routine (DD-OPS-1, #442).

## How to use this page

For each power, **Does** says what it changes or reads, **Invoke** says the supported surface and parameter names, **Who may** states the authority, and **Audited today** reports the shipped success-path audit behavior. “Not currently audited” is a finding, not a proposed remediation. Values below are execution-time placeholders; do not put real values in this document.

## Operator powers

### Feature entitlements

- **Does:** Enables or disables a gatable feature for a selected organization. Core features cannot be toggled.
- **Invoke:** In the signed-in Operator's organization, use **Administration → Features**. The UI invokes `operator_toggle_feature(p_org_id, p_key, p_enabled)`. For another organization, use the authenticated guarded RPC/API path with those parameter names; the current UI has no organization picker.
- **Who may:** An active platform Operator; the server re-checks the Operator grant. The organization must exist.
- **Audited today:** **Not currently audited.**

### Organization-targeted invitation

- **Does:** Invites a user with a requested role into a specified organization.
- **Invoke:** Call the `admin-invite-user` API with `email`, `full_name`, `role`, and `p_org_id`. The name is required (up to 200 characters). The current **Administration → Users → Invite user** UI has no alternate-organization selector and invites only the caller's organization.
- **Who may:** A platform Operator may target an organization through the API. An Org-Admin is restricted to their own organization; the UI does not provide cross-organization targeting.
- **Audited today:** **Not currently audited** on the successful invitation path.

### Cross-organization member offboarding and re-enable

- **Does:** Sets a member profile's status to `active` or `disabled`, with protections against self-lockout and removing the sole Admin.
- **Invoke:** Use `admin_set_user_status(p_profile_id, p_status, p_org_id)` through the authenticated guarded RPC/API path. The Users UI supports the caller's visible organization; use the cross-organization path when the target organization differs.
- **Who may:** An Admin for the target organization or a platform Operator; server-side protections still apply.
- **Audited today:** **Not currently audited.**

### Credit grant

- **Does:** Grants credits to an organization and records the operator's note.
- **Invoke:** In **Administration → Credits**, choose **Grant credits**. The UI invokes `operator_grant_credits(p_org_id, p_amount, p_note)`. Cross-organization grants use the authenticated guarded RPC/API path; the current UI has no organization picker.
- **Who may:** An active platform Operator only; the RPC validates the target organization.
- **Audited today:** `credits.grant` in `audit_events`.

### Organization directory and usage statistics

- **Does:** Reads the organization directory, aggregate usage, and agent-run statistics. The current Usage page displays unfiltered aggregate usage.
- **Invoke:** Use **Administration → Usage** for the signed-in Operator's organization context. The available read RPCs are `operator_list_orgs()`, `operator_usage_summary(p_org_id)`, and `operator_agent_run_stats(p_org_id)`. No organization switcher is wired into the current UI.
- **Who may:** A platform Operator; these are read-only guarded RPCs.
- **Audited today:** Read-only access is **not currently audited**. `audit_events` itself remains readable only within the caller's own organization, including for an Operator; it is not a cross-organization audit viewer.

### Direct external domain ownership

- **Does:** Employs or releases an external domain ownership assignment for an organization and tier.
- **Invoke:** Call `operator_set_domain_ownership(p_org_id, p_tier, p_domain, p_action)` through the authenticated guarded RPC path, where `p_action` is `employ` or `release`.
- **Who may:** An active platform Operator only; the RPC validates the target organization.
- **Audited today:** **Not currently audited** for this direct RPC. The separate integration path below has its own audit events and is not interchangeable with this entry point.
- **ERPNext note:** ERPNext activation (Company selection, `external-set-company`) checks that the integration user can read the doctypes of the domains the organization owns **at activation time** (plus the ledgers); a domain employed after activation is not checked, so grant that user read access to the new domain's doctypes first.
- **ERPNext refresh cadence (v0.23.0, owner 2026-10-19):** the five-minute trigger runs the whole sweep during UTC minutes 0–4, or on every tick while any binding eligible for statements under the shipped collector’s existing rules (active, v16-capable, company set) lacks its first published statement generation. Other ticks do no ERP or domain work. Initial statement backfill keeps five-minute progress (about one hour); later ERPNext-side edits can take up to an hour to appear. Adapter-dispatch pushes remain immediate; ClickUp keeps its existing cadence.
- **ERPNext party creation (learned 2026-10-13):** activation checks READ only. When the organization owns the
  `companies` domain, PMO also CREATES Customers/Suppliers, so the integration user needs **Sales Master Manager**
  and **Purchase Master Manager** (Sales/Purchase *Manager* can read parties but not create them). If the site uses
  numbered party IDs, the global defaults `cust_master_name` / `supp_master_name` must be `Naming Series` — saving
  Selling/Buying Settings sets them; property setters alone do not, and new parties are then named by their name.

### Organization creation

- **Does:** Creates an organization and its companion records in one transaction — the organization row, its operating currency, and the organization's first Admin membership. The Admin's email is read from the authentication record rather than supplied, so the two cannot diverge. Locale defaults (`0198`) and lifecycle state (`0191`) are set through their own RPCs. ERPNext Company activation sets the binding's `external_org_bindings.activated_at` once through `activate_external_binding`; use Company selection in Integrations rather than a manual epoch write.
- **Invoke:** Call `operator_create_org(p_name, p_admin_user_id, p_admin_full_name, p_default_currency)` through the authenticated guarded RPC path. The first Admin's authentication record must already exist and must not already have a profile — a person who already has one belongs to an organization, and the answer to a wrong organization is offboard and reinvite, never a move. Full procedure: [`docs/environments.md`](environments.md) § "Creating an org (Operator)". There is no UI, and no hand-written organization-creation SQL belongs in this runbook.
- **Who may:** An active platform Operator only; the server re-checks both the Operator grant and the caller's active standing. ⚑ It therefore cannot create the very first organization on a brand-new deployment, which has no Operator yet — that case stays with the provisioning script.
- **Audited today:** **Not currently audited**, the same as the other direct Operator RPCs on this page.

### Organization lifecycle (shipped — `0191`, #489; on the cloud DB)

- **Does:** Holds `organizations.lifecycle_state` and the default-deny wholesale-destruction guard (`DD-ORG-3`). `live` is terminal. Any org-wholesale destructive procedure must call `assert_org_destroyable(p_org_id)` first; an unmarked org is safe by default.
- **Invoke:** `operator_set_org_lifecycle_state(p_org_id, p_state)` through the authenticated RPC path; `assert_org_destroyable(p_org_id)` raises unless the org may be destroyed. There is no direct column write — `organizations` carries no authenticated UPDATE grant on that column.
- **Who may:** An active platform Operator only (re-checked server-side).
- **Audited today:** The RPC is the audited write boundary (see the `0191` header); read the migration before relying on the record shape.

### Platform Operator membership

- **Does:** Grants or revokes the platform-level Operator status represented by a `platform_operators` row. This is distinct from an organization role.
- **Invoke:** An authorized platform administrator provisions or revokes the row through the approved service-side SQL procedure. There is no UI or client API. Use `scripts/op-get.sh` for any credential-shaped prerequisite; do not record credentials here.
- **Who may:** The authorized platform administrator who controls the service-side provisioning path. The row retains `granted_by` and `granted_at` provenance.
- **Audited today:** **Not currently audited** as an `audit_events` record; the row's provenance is not an audit event.

## Additional source findings

These are powers and authority paths discovered in the shipped code in addition to the initial issue list.

### Additional platform/cross-organization actions

| Power | Does / Invoke | Who may | Audited today |
|---|---|---|---|
| `m365_disconnect_cascade(...)` | Disconnects M365 and removes the related connections. Use the controlled integration disconnect procedure; do not copy credentials or request bodies into this page. | Operator cross-organization or Admin for their own organization. | One `m365.connection.revoked` event per deleted connection; an idempotent no-op writes nothing. |
| `admin_change_domain_ownership(...)` | The integration connect/disconnect path employs or releases domain ownership. Use the existing Integration UI or controlled integration procedure. | Operator cross-organization or Admin for their own organization. | `integration.domain_ownership.employ` or `integration.domain_ownership.release`. |
| Credential-custody binding/rotation | Binds or rotates the integration credential reference through the controlled integration procedure. Never record the credential or its coordinates here. | Operator cross-organization or Admin for their own organization. | The integration connect/reconnect event. |
| `finalize_external_connect(...)` | Finalizes an external connection after service-side readiness checks. Use the controlled integration onboarding procedure; this is not a client invocation recipe. | Service-only finalization. | The finalize/cleanup event. |
| `operator_set_payment_request_erp_ready(p_kind, p_ready)` | Releases payment requests for every organization whose ERP of that kind owns supplier bills, or takes the release back. Release a kind only after the bill of a payment request was proved on a test company of that ERP. While a kind is not released, such an organization cannot switch payment requests on. | Service-only: the operator runs it with the service role. | **Not currently audited**; the release row keeps the time of the proof. |
| `recover_external_connect_trap(...)` | Recovers a trapped external connection state. Follow [`docs/runbooks/integration-trap-state-recovery.md`](runbooks/integration-trap-state-recovery.md), which is the detailed procedure. | Service-only ClickUp recovery requiring an Operator actor. | `integration.trap_recovery`. |

An organization Admin can complete ERPNext setup in **Administration → Integrations**: employ the supported domains, save activity and receivable defaults, onboard parties, and follow the budget-account, employee-link and project-link actions. The authenticated setup writer derives the organization and invokes the existing protected `erpnext-onboard` procedure server-side. The named adapter procedures remain the bulk/fallback path described in the [external adapter decision](adr/0065-external-admin-connect.md). Client provisioning, credential custody and historical import retain their controlled service procedures: [`scripts/provision-client.sh`](../scripts/provision-client.sh), the [per-client environment procedure](environments.md#per-client-provisioning-real-production-gtm--adr-0047), and [`scripts/import-historical.mjs`](../scripts/import-historical.mjs). These references do not reproduce credentials, hosts or organization values.

### Operator-recognized own-organization browser operations

These Edge Functions recognize an Operator, but their target is derived from the caller profile. An Operator therefore does **not** gain an arbitrary-organization browser route. Use the current Integration UI and its normal organization context.

| Operation | Does / Invoke | Who may | Audited today |
|---|---|---|---|
| `external-connect` | Connects an external integration in the caller's organization. Use the Integration UI. | Admin of the organization or Operator in that organization context. | Attempts the named integration connect audit action. |
| `external-disconnect` | Disconnects an external integration in the caller's organization. Use the Integration UI. | Admin of the organization or Operator in that organization context. | Attempts `integration.disconnect`; ClickUp ownership release is separately audited through `admin_change_domain_ownership`. |
| `external-companies` | Lists external companies for the caller's organization. Use the Integration UI. | Admin or Operator in the caller's organization context. | Attempts its named integration audit action. |
| `external-set-company` | Selects the external company for the caller's organization. Use the Integration UI. | Admin or Operator in the caller's organization context. | Attempts its named integration audit action. |
| `external-lists` | Lists external lists for the caller's organization. Use the Integration UI. | Admin or Operator in the caller's organization context. | **Not currently audited.** |
| `external-link` | Links a project in the caller's organization. Use the Integration UI. | Admin or Operator in the caller's organization context. | Attempts its named integration audit action. |
| `external-unlink` | Unlinks a project in the caller's organization. Use the Integration UI. | Admin or Operator in the caller's organization context. | Attempts its named integration audit action. |
| M365 organization approval | Approves the M365 organization connection in the caller's organization context. Use the Integration UI. | Admin or Operator in the caller's organization context. | **Not currently audited.** |

### Helpers and ordinary Org-Admin recovery

| Finding | Does / Invoke | Who may | Audited today |
|---|---|---|---|
| `operator_org_exists(...)` | Read-only invite-authorization helper; not a supported operator procedure. | Used by the invitation authorization path. | **Not currently audited.** |
| `org_has_member_email(...)` | Read-only invite-authorization helper; not a supported operator procedure. | Used by the invitation authorization path. | **Not currently audited.** |
| `credits_insert` | Own-organization direct-DML permission. There is no supported UI or runbook route; use the guarded credit-grant RPC instead. | Own-organization permission, not a cross-organization Operator procedure. | **Not currently audited.** |
| `release_outbox_hold` | Releases a same-organization held outbox command for recovery. | Same-organization Admin, not a platform Operator power. | Audited on success. |
| `payment-request-import-links` | Edge Function that checks the document links of one payment request import. Deploy it with the other functions: it needs no secret of its own, and it checks the sign-in itself. The Admin starts it from the import screen. It opens only https addresses on the hosts that the Admin allowed for that import, and never a private address. | Active Admin of the organization that holds the import, not a platform Operator power. | The outcome and its time are stored on each link. |
| `attest_timesheet_no_erp_document` | Attests a same-organization timesheet recovery condition. | Same-organization Admin, not a platform Operator power. | Audited on success. |

## RIS provisioning sequence (DD-RIS-4)

Complete these steps in order. Every dependency is explicit because the destructive guard must be observed working before real data exists.

| Order | Step | Dependency |
|---:|---|---|
| 1 | ~~#489 guard ships.~~ ✅ Shipped (`0191`) and live on the cloud DB. | — |
| 2 | **Backfill existing organization lifecycle states.** | Depends on #489 guard shipment. |
| 3 | ~~Create the RIS organization stamped `live` at creation with its #484 companions.~~ ✅ Done 2026-09-08 (`ris-integrity`; procedure in `docs/environments.md` § Creating an org). |
| 4 | ~~Invite the RIS Admin.~~ ✅ Done 2026-09-08 (GoTrue invite; first Admin active). |
| 5 | **Their Admin invites the rest.** | Depends on the first Admin accepting/accessing the organization. The Operator does not assign the remaining client roles. |
| 6 | **Offboard demo-organization duplicates.** | Depends on RIS members existing as fresh identities; do not move profiles. |
| 7 | **Verify.** | Depends on all preceding steps. Before operational data is loaded, deliberately attempt the wholesale destructive procedure against the real `live` organization and prove that it refuses a wipe. A guard never observed refusing is not a guard. Also verify organization isolation, Admin access, team-invite ownership, and offboarding completion. |

## Related procedure

See [`docs/environments.md`](environments.md) for environment, deployment, and credential-procedure setup. This page is the inventory of rare cross-organization/platform acts and the RIS provisioning sequence.
