// Luna money audit — BLOCK 4: server-side authorization gate for erpnext-tier commands.
// Extracted as a pure/testable module so the dispatch-path enforcement is unit-provable.
// The adapter-dispatch edge function MUST invoke this BEFORE any adapter/outbox/ERP write,
// and the erpnext-sweep's RECOVERY pass MUST invoke `checkOutboxReplayAuthorization` (B6) before
// replaying a frozen outbox command — ONE rule, two entry points.
//
// Checks (in order):
// (a) caller's org owns the command's domain ON THE ERPNEXT TIER →
//     public.domain_owned_by_tier(orgId, domain, 'erpnext') (mig 0117; B9)
// (b) the actor is an ACTIVE member of that org and their CURRENT role is permitted for a money write
//     IN THAT DOMAIN → public.actor_authorization_state(orgId, userId) + moneyWriteRolesForDomain(domain)
// (c) command.domain matches KIND_DOMAIN[erp_doc_kind] → rejects cross-domain kinds (e.g. domain:'procurement' with erp_doc_kind:'incoming-payment')
import { BILLING_OFFICER_REFUSAL, actorIsBillingOfficer, billingOfficerAllowedCommand } from './billingOfficerGuard.ts';
import { checkPaymentRequestRules } from './paymentRequestGuard.ts';
import { KIND_DOMAIN } from '../../../pmo-portal/src/lib/adapterSeam/erpnext/feedKinds.ts';
import { EQUIPMENT_KIND_DOMAIN } from '../../../pmo-portal/src/lib/adapterSeam/odoo/assets/kinds.ts';
import { ERPNEXT_TIER } from '../../../pmo-portal/src/lib/adapterSeam/erpnext/adapter.ts';
import { ODOO_TIER } from '../../../pmo-portal/src/lib/adapterSeam/odoo/connectAdapter.ts';
import { INVENTORY_DOMAIN, STOCK_DOC_KIND } from '../../../pmo-portal/src/lib/adapterSeam/odoo/stock/constants.ts';
import type { SupabaseClient } from '@supabase/supabase-js';
// The per-domain money-write role map itself lives in _shared/moneyWriteRoles.ts (#919) so read-only
// functions can apply the SAME rule without loading this dispatch guard.
import { moneyWriteRolesForDomain } from '../_shared/moneyWriteRoles.ts';

/**
 * P3b (FR-TSP-011) — the domains whose ACTOR rule is enforced by a DB gate instead of by a role list.
 *
 * `timesheets` is the first: a legitimate pusher is the sheet's approver, who is very often an
 * **Engineer-role LINE MANAGER** (`profiles.manager_id`; `0007` A2/A4) — reusing the money-write set
 * would refuse the PRIMARY approval path. The real rule ("`approved_by` OR a privileged role, on an
 * **Approved** sheet, in the caller's own org") is enforced by `approved_timesheet_for_push`
 * (migration 0138) under the caller's own JWT, i.e. in the DB against DB truth, by `approvalGuard.ts`
 * — which the dispatch runs on exactly the same commands, before any outbox/ERP work.
 *
 * This is a DELEGATION, never a waiver, and never the default: check (a) domain-ownership-on-tier and
 * the ACTIVE-membership half of check (b) still run for these domains, and an unlisted domain still
 * resolves to the empty (fail-closed) role set.
 */
// #775 phase B: `expenses` — the approver (approval rank) or payer (Finance/Admin) is re-checked by
// expense_posting_for_push (0270 §5) against the recorded actor's CURRENT role before every fresh posting.
// #1508: `inventory` — keeper is not a role; the 0879 outbox guard decides it from the stored actor against the document's warehouse.
const ROLE_RULE_DELEGATED_TO_DB_GATE = new Set(['timesheets', 'expenses', 'inventory']);

/**
 * ⚑ AC-BUD-003 / FR-BUD-006(a) / FR-BUD-010 — the Posture-B domains, whose employ signal for gate (a) is
 * an ACTIVE ERPNext BINDING, NOT a `domain_externally_owned` flip.
 *
 * `budget` is Posture B (ADR-0059): PMO stays SoT and NO `domain_externally_owned('budget')` row is ever
 * created (the spec forbids it, twice-stated). Employment is asserted by the binding + the push route.
 * So gate (a) resolves `org_has_active_erpnext_binding` (byte-for-byte `orgEmploysErpnext`'s predicate:
 * `external_org_bindings` active on the erpnext tier) for these domains, never `domain_owned_by_tier` —
 * which reads exactly that forbidden row. Every OTHER (Posture-A) domain keeps the tier-scoped ownership
 * check unchanged. Gate (b)/(c) are identical for all domains.
 */
const BINDING_GATED_DOMAINS = new Set(['budget']);

/**
 * DD-OPP-1 / FR-OPP-004: the tiers that can own a domain, in lookup order. The gates below are keyed on the command's PMO shape
 * (domain, kind, role), never on a tier name, so one implementation serves every tier; this table only says which ownership rows
 * to ask about. A domain not listed is the ERPNext tier's alone (byte for byte). One ERP per domain is enforced where it is
 * employed (`admin_change_domain_ownership`, 0505 and 0510 for revenue), so at most one answer is true; ERPNext is asked first and wins a tie.
 */
const OWNING_TIERS: Readonly<Record<string, readonly string[]>> = {
  procurement: [ERPNEXT_TIER, ODOO_TIER], revenue: [ERPNEXT_TIER, ODOO_TIER], companies: [ERPNEXT_TIER, ODOO_TIER],
  // #1511 D5/D7: the equipment register exists under Odoo only (FR-OFM-002), so ERPNext is never asked about it.
  equipment: [ODOO_TIER],
  // #1508: connected stock exists under Odoo only.
  [INVENTORY_DOMAIN]: [ODOO_TIER],
};

/** Every ERP document kind a command may name, and the domain it belongs to: the ERPNext feed's kinds plus the register's (#1511). */
const KIND_DOMAINS: Readonly<Record<string, string>> = { ...KIND_DOMAIN, ...EQUIPMENT_KIND_DOMAIN, [STOCK_DOC_KIND]: INVENTORY_DOMAIN };

/** Structural client for the two authorization RPCs (`domain_owned_by_tier`,
 *  `actor_authorization_state` — mig 0117). Satisfied by the deputy (caller-JWT) client on the
 *  synchronous path and by the service client on the sweep's recovery path. */
export interface AuthorizationClient {
  rpc(fn: string, args: Record<string, unknown>): Promise<{ data: unknown; error: { code?: string; message: string } | null }>;
}

export interface AuthorizationResult {
  ok: boolean;
  status: number;
  message: string;
  /** The tier that owns the command's domain for the caller's org (set when `ok`); selects the adapter and the outbox. */
  tier?: string;
}

/**
 * Enforce the three authorization gates for any external-tier command (ERPNext, or Odoo where an org employs it).
 * Returns {ok:true, status:200, tier} when all pass; otherwise {ok:false, status, message}.
 * Does NOT throw — the caller maps the result to an HTTP response.
 */
export async function checkCommandAuthorization(
  client: AuthorizationClient,
  orgId: string,
  userId: string,
  // The authorization-relevant projection of the command: which domain it writes and what kind of
  // ERP document it names. The guards read nothing else, so callers pass nothing else.
  command: { domain: string; record: { erp_doc_kind?: unknown } },
  /** Pin the answer to one tier (the ERPNext sweep's own entry points); omitted ⇒ whichever listed tier owns the domain. */
  onlyTier?: string,
): Promise<AuthorizationResult> {
  // (a) Employment on the ERPNEXT tier — the org must actually employ this domain externally.
  //
  // ⚑ AC-BUD-003 / FR-BUD-010: a Posture-B domain (`budget`) asserts employment via the ACTIVE BINDING,
  // NOT a `domain_externally_owned` row (which the spec forbids it from ever creating). Every Posture-A
  // domain keeps the tier-scoped OWNERSHIP check. See `BINDING_GATED_DOMAINS`.
  let tier: string = ERPNEXT_TIER;
  if (BINDING_GATED_DOMAINS.has(command.domain)) {
    const employed = await client.rpc('org_has_active_erpnext_binding', { p_org_id: orgId });
    if (employed.error || employed.data !== true) {
      return { ok: false, status: 403, message: `org ${orgId} has no active "${ERPNEXT_TIER}" binding to employ domain "${command.domain}"` };
    }
  } else {
    // Round-7 B9: `domain_externally_owned(org, domain)` (0087) ignores `external_tier`, so an org that
    // had moved `revenue` to another external system while keeping an ERPNext binding still passed here
    // — this surface would accept + post money for a domain ERPNext no longer owns. The sweep already
    // scopes its ownership read by tier; this is the one place the tier was dropped.
    let owner: string | null = null;
    for (const candidate of onlyTier ? [onlyTier] : OWNING_TIERS[command.domain] ?? [ERPNEXT_TIER]) {
      const domainOwned = await client.rpc('domain_owned_by_tier', { p_org_id: orgId, p_domain: command.domain, p_tier: candidate });
      // An unreadable answer from the first tier refuses (as before); it is never read as "ask the next tier".
      if (domainOwned.error) break;
      if (domainOwned.data === true) { owner = candidate; break; }
    }
    if (!owner) {
      return { ok: false, status: 403, message: `org ${orgId} does not own domain "${command.domain}" on the "${onlyTier ?? ERPNEXT_TIER}" tier` };
    }
    tier = owner;
  }

  // (b) Actor authorization: the actor must be an ACTIVE member of this org, and their CURRENT role
  // must be one of THIS DOMAIN's money-write roles. `actor_authorization_state` (0117) is SECURITY
  // DEFINER — profiles.role + profiles.status + auth.users.banned_until (the `is_active_member()`
  // predicate, which a service-role client cannot evaluate through RLS) in one round trip, so the
  // recovery path can re-assert the identical rule for the outbox row's recorded actor.
  const { data: actorState, error: actorError } = await client.rpc('actor_authorization_state', {
    p_org_id: orgId,
    p_user_id: userId,
  });

  if (actorError || !actorState) {
    return { ok: false, status: 403, message: 'caller role not resolvable' };
  }

  const { role, active } = actorState as { role: string | null; active: boolean };
  if (!active) {
    return { ok: false, status: 403, message: `actor ${userId} is not an active member of org ${orgId}` };
  }
  // P3b: a DB-gated domain skips the ROLE half only (the active-member check above still applied) —
  // its actor rule is re-asserted from DB truth by that domain's own gate before any ERP work.
  if (!ROLE_RULE_DELEGATED_TO_DB_GATE.has(command.domain) && (!role || !moneyWriteRolesForDomain(command.domain).includes(role))) {
    return { ok: false, status: 403, message: `role "${role ?? 'null'}" not authorized for a "${command.domain}" money write` };
  }

  // (c) Domain-kind consistency: the command's domain must match the kind's canonical domain.
  const kind = command.record.erp_doc_kind;
  if (typeof kind !== 'string' || !(kind in KIND_DOMAINS)) {
    return { ok: false, status: 422, message: `missing or unknown erp_doc_kind on record: ${String(kind)}` };
  }
  const expectedDomain = KIND_DOMAINS[kind];
  if (command.domain !== expectedDomain) {
    return {
      ok: false,
      status: 422,
      message: `command domain "${command.domain}" does not match erp_doc_kind "${kind}" domain "${expectedDomain}"`,
    };
  }

  return { ok: true, status: 200, message: '', tier };
}

/** The shipped name and behaviour, kept for the ERPNext sweep's callers: it answers for the ERPNext tier only. */
export const checkErpnextCommandAuthorization = (
  client: AuthorizationClient, orgId: string, userId: string, command: { domain: string; record: { erp_doc_kind?: unknown } },
): Promise<AuthorizationResult> => checkCommandAuthorization(client, orgId, userId, command, ERPNEXT_TIER);

// ════════════════════════════════════════════════════════════════════════════════════════════════
// Round-7 cross-family audit, B6 — RE-ASSERT authorization at recovery time.
//
// The sweep's recovery pass reconstructs the command from the FROZEN outbox payload and calls
// `dispatchMoneyWrite` directly, so a replay re-runs NONE of the dispatch gates. 0112 bounded WHICH
// rows may replay (attempt budget + max age + terminal transition rejections) and the sweep gained a
// domain-ownership snapshot check, but the ORIGINAL ACTOR's current standing was never re-evaluated:
// a user could issue a money command, be demoted / deactivated / have their org's domain ownership
// revoked, and still have the cron post it up to 24 hours later.
//
// This entry point re-runs `checkErpnextCommandAuthorization` (the ERPNext tier of `checkCommandAuthorization`) — the SAME implementation the
// synchronous path runs — against the outbox row's recorded `actor_user_id` (0108 §C) and the
// CURRENT ownership/role/active state. The rule is not forked; only the actor's source differs
// (verified request JWT vs the persisted verified actor).
//
// ⚑ A refusal never DROPS a money row. The caller (`reconcileOrgOutbox`) records it as a per-candidate
// error and leaves the row byte-for-byte as it is — org-member-SELECT-able with its `last_error`, and
// surfaced in the sweep response as `reconcile:<id>:<message>` — exactly like the existing
// `domain-not-owned` hold. Re-granting the role/domain resumes it on the next tick.
// ════════════════════════════════════════════════════════════════════════════════════════════════

/** The outbox row a recovery pass wants to replay (the sweep's camelCase projection + the columns it
 *  re-reads for the command reconstruction: `operation`, `payload`, `actor_user_id`). */
export interface OutboxReplayCandidate {
  id: string;
  state: string;
  domain: string;
  operation: string;
  pmoRecordId: string;
  /** The verified dispatching user persisted at insert (0108 §C). `null` for pre-0108 / machine rows. */
  actorUserId: string | null;
  /** The frozen command payload (carries `erp_doc_kind`). */
  payload: Record<string, unknown> | null;
  /** The tier stored with this command; absent keeps the existing ERPNext replay behavior. */
  tier?: string;
}

/**
 * Does replaying a row in this state possibly issue a NEW ERP write?
 *
 * `pending` (never claimed ⇒ no ERP document) and `failed` (a rejected attempt) are the two states
 * whose replay can MINT money — they are the ones that must satisfy CURRENT authorization.
 *
 * `committed` (finalize-only: ref → mirror → confirm) and the F1 safety transitions
 * (`committing`-past-lease → quarantine, `quarantined`-past-window → adopt-or-hold) issue no new ERP
 * write: the ERP document already exists or is being made visible. Gating those on the actor's current
 * standing would strand a REAL posted money document unmirrored forever — strictly worse than the risk
 * being closed. Same taxonomy as `outbox_reconcile_candidates` (0112).
 */
export function replayMayIssueErpWrite(state: string): boolean {
  return state === 'pending' || state === 'failed';
}

/**
 * Re-assert authorization for an automatic (sweep) replay of a frozen outbox command.
 * `{ok:true}` ⇒ the replay may proceed; `{ok:false}` ⇒ HOLD the row for an operator (never drop it).
 */
export async function checkOutboxReplayAuthorization(
  client: AuthorizationClient,
  orgId: string,
  candidate: OutboxReplayCandidate,
): Promise<AuthorizationResult> {
  if (!replayMayIssueErpWrite(candidate.state)) return { ok: true, status: 200, message: '' };

  if (!candidate.actorUserId) {
    return {
      ok: false,
      status: 403,
      message: `outbox row ${candidate.id} has no recorded actor — an unattributable money command is held for an operator, not replayed`,
    };
  }

  const payload = candidate.payload ?? {};
  const result = await checkCommandAuthorization(client, orgId, candidate.actorUserId, {
    domain: candidate.domain,
    record: { erp_doc_kind: payload.erp_doc_kind },
  }, candidate.tier ?? ERPNEXT_TIER);
  if (result.ok) {
    // 2895: a stored command by a Billing Officer outside the allowlist (raising a customer invoice) is not replayed (fail closed).
    if (!billingOfficerAllowedCommand(candidate.domain, candidate.operation, payload) && await actorIsBillingOfficer(client, candidate.actorUserId)) {
      return { ok: false, status: 403, message: `outbox row ${candidate.id} not replayed — ${BILLING_OFFICER_REFUSAL}` };
    }
    // The stored actor may have requested or approved a payment request of this purchase since the command was stored, the purchase may have another
    // bill by now, and the release of the ERP may be taken back.
    const rules = await checkPaymentRequestRules(client as never, orgId, candidate.tier ?? ERPNEXT_TIER, candidate.actorUserId, { domain: candidate.domain, operation: candidate.operation, record: payload });
    if (!rules.ok) return { ok: false, status: rules.status, message: `outbox row ${candidate.id} not replayed — ${rules.message}` };
    return result;
  }
  return {
    ...result,
    message: `outbox row ${candidate.id} not replayed — recovery re-authorization failed: ${result.message}`,
  };
}
