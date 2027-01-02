// Luna money audit — BLOCK 4: server-side authorization gate for erpnext-tier commands.
// The dispatch must reject BEFORE any adapter/outbox/ERP write when:
// (a) the caller's org does NOT own the command's domain (public.domain_externally_owned(orgId, domain) is false) → 403
// (b) the caller's role is NOT permitted for a money write (Admin/Executive/Project Manager/Finance) → 403
// (c) command.domain != KIND_DOMAIN[erp_doc_kind] (cross-domain kind, e.g. domain:'procurement' with erp_doc_kind:'incoming-payment') → 422
// Deno-native test idiom (matches sodGuard.test.ts).
// Verify: cd supabase/functions/adapter-dispatch && deno test --allow-all --config deno.json authGuard.test.ts

import { assertEquals, assert } from 'jsr:@std/assert';
import {
  checkCommandAuthorization,
  checkErpnextCommandAuthorization,
  checkOutboxReplayAuthorization,
  replayMayIssueErpWrite,
  type AuthorizationClient,
} from './authGuard.ts';
import { moneyWriteRolesForDomain } from '../_shared/moneyWriteRoles.ts';

/**
 * Fake client resolving the two authorization RPCs:
 *  - `domain_owned_by_tier(org, domain, tier)` — TIER-SPECIFIC ownership (B9);
 *  - `actor_authorization_state(org, user)`    — the actor's CURRENT role + active membership.
 * `ownedByTier` names the (domain, tier) pairs the org actually assigned; anything else is unowned.
 */
function fakeClient(opts: {
  domainOwned: boolean;
  role: string | null;
  active?: boolean;
  /** Restrict ownership to specific `${domain}:${tier}` pairs (default: every domain on `erpnext`). */
  ownedPairs?: readonly string[];
  actorId?: string;
  /**
   * ⚑ Posture-B `budget` (FR-BUD-010): its employ signal is an ACTIVE ERPNext BINDING, NOT a
   * `domain_externally_owned('budget')` row — gate (a) resolves `org_has_active_erpnext_binding` for it,
   * never `domain_owned_by_tier`. Defaults to `true` so a budget test asserting the ROLE half stays about
   * the role; set `false` to prove the binding gate itself refuses a non-employing org.
   */
  hasActiveBinding?: boolean;
  /** What payment_request_payer_refusal answers: null lets the payment go on. */
  payer?: { data?: unknown; error: { code: string; message: string } | null };
  /** Collects what the payer guard asked. */
  payerAsked?: unknown[];
  /** What payment_request_erp_bill_refusal answers: null lets the bill go on. */
  bill?: { data?: unknown; error: { code: string; message: string } | null };
  /** Collects what the bill rule asked. */
  billAsked?: unknown[];
}): AuthorizationClient {
  const actorId = opts.actorId ?? 'user-1';
  return {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      if (fn === 'domain_owned_by_tier') {
        if (!opts.domainOwned) return { data: false, error: null };
        const pair = `${String(args.p_domain)}:${String(args.p_tier)}`;
        const owned = opts.ownedPairs ? opts.ownedPairs.includes(pair) : args.p_tier === 'erpnext';
        return { data: owned, error: null };
      }
      if (fn === 'org_has_active_erpnext_binding') {
        return { data: opts.hasActiveBinding ?? true, error: null };
      }
      if (fn === 'actor_authorization_state') {
        if (args.p_user_id !== actorId) return { data: { role: null, active: false }, error: null };
        return { data: { role: opts.role, active: opts.active ?? opts.role !== null }, error: null };
      }
      if (fn === 'actor_holds_job_role' || fn === 'billing_officer_key_held') return { data: false, error: null };
      if (fn === 'payment_request_payer_refusal') {
        opts.payerAsked?.push(args);
        return (opts.payer ?? { data: null, error: null }) as { data: unknown; error: { code: string; message: string } | null };
      }
      if (fn === 'payment_request_erp_bill_refusal') {
        opts.billAsked?.push(args);
        return (opts.bill ?? { data: null, error: null }) as { data: unknown; error: { code: string; message: string } | null };
      }
      return { data: null, error: { code: 'P0001', message: `unknown rpc: ${fn}` } };
    },
  };
}

Deno.test('checkErpnextCommandAuthorization: ok when org owns domain, role permitted, and domain matches kind', async () => {
  const res = await checkErpnextCommandAuthorization(
    fakeClient({ domainOwned: true, role: 'Admin' }),
    'org-1',
    'user-1',
    { domain: 'revenue', record: { erp_doc_kind: 'sales-invoice' } } as any,
  );
  assertEquals(res.ok, true);
  assertEquals(res.status, 200);
});

Deno.test('checkErpnextCommandAuthorization: 403 when org does NOT own the domain', async () => {
  const res = await checkErpnextCommandAuthorization(
    fakeClient({ domainOwned: false, role: 'Admin' }),
    'org-1',
    'user-1',
    { domain: 'revenue', record: { erp_doc_kind: 'sales-invoice' } } as any,
  );
  assertEquals(res.ok, false);
  assertEquals(res.status, 403);
  assert(res.message.includes('does not own domain') || res.message.includes('not authorized'));
});

Deno.test('checkErpnextCommandAuthorization: 403 when role is NOT permitted for money write (Engineer)', async () => {
  const res = await checkErpnextCommandAuthorization(
    fakeClient({ domainOwned: true, role: 'Engineer' }),
    'org-1',
    'user-1',
    { domain: 'revenue', record: { erp_doc_kind: 'sales-invoice' } } as any,
  );
  assertEquals(res.ok, false);
  assertEquals(res.status, 403);
  assert(res.message.includes('role') || res.message.includes('not authorized'));
});

// An unresolvable actor (no profile row) reports `{role:null, active:false}` — refused as a
// non-active member, which is the same fail-closed outcome with a more precise message.
Deno.test('checkErpnextCommandAuthorization: 403 when the actor is not resolvable (no profile row)', async () => {
  const res = await checkErpnextCommandAuthorization(
    fakeClient({ domainOwned: true, role: null }),
    'org-1',
    'user-1',
    { domain: 'revenue', record: { erp_doc_kind: 'sales-invoice' } } as any,
  );
  assertEquals(res.ok, false);
  assertEquals(res.status, 403);
  assert(
    res.message.includes('role not resolvable') || res.message.includes('not authorized') || res.message.includes('not an active member'),
    res.message,
  );
});

Deno.test('checkErpnextCommandAuthorization: 422 when command.domain mismatches KIND_DOMAIN[erp_doc_kind] (cross-domain kind)', async () => {
  const res = await checkErpnextCommandAuthorization(
    fakeClient({ domainOwned: true, role: 'Admin' }),
    'org-1',
    'user-1',
    { domain: 'procurement', record: { erp_doc_kind: 'incoming-payment' } } as any,
  );
  assertEquals(res.ok, false);
  assertEquals(res.status, 422);
  assert(res.message.includes('domain') || res.message.includes('kind') || res.message.includes('mismatch'));
});

Deno.test('checkErpnextCommandAuthorization: 422 when erp_doc_kind is missing on the record', async () => {
  const res = await checkErpnextCommandAuthorization(
    fakeClient({ domainOwned: true, role: 'Admin' }),
    'org-1',
    'user-1',
    { domain: 'revenue', record: { } } as any,
  );
  assertEquals(res.ok, false);
  assertEquals(res.status, 422);
  assert(res.message.includes('erp_doc_kind') || res.message.includes('missing'));
});

Deno.test('checkErpnextCommandAuthorization: every role in a domain\'s write set is permitted for that domain', async () => {
  for (const domain of ['revenue', 'procurement', 'companies']) {
    const kind = domain === 'revenue' ? 'sales-invoice' : domain === 'procurement' ? 'purchase-invoice' : 'supplier';
    for (const role of moneyWriteRolesForDomain(domain)) {
      const res = await checkErpnextCommandAuthorization(
        fakeClient({ domainOwned: true, role }),
        'org-1',
        'user-1',
        { domain, record: { erp_doc_kind: kind } } as any,
      );
      assertEquals(res.ok, true, `role ${role} should be permitted on ${domain}`);
    }
  }
});

// ════════════════════════════════════════════════════════════════════════════
// Round-6 re-audit, finding 3 — the REVENUE write set must match the owner ruling (2026-07-20:
// revenue write = Admin + Finance, `pmo-portal/src/auth/policy.ts` REVENUE_WRITE).
//
// The defect: one shared 4-role `MONEY_WRITE_ROLES` admitted Executive and Project Manager on EVERY
// erpnext domain. A PM with no revenue affordance in the UI could POST straight to adapter-dispatch
// with a sales-invoice CANCEL transition — `isRevenueSiSubmitTransition` is false for `cancel`, so no
// SoD gate applies either — and reverse a submitted invoice's AR. The FE-stricter-than-RLS principle
// permits a NARROWER front end; it does not permit the BACKEND (the enforcement authority) to be the
// permissive side, which made the ruling unreal.
//
// PROCUREMENT's ruling is different and deliberately unchanged (Admin·Exec·PM·Finance).
// ════════════════════════════════════════════════════════════════════════════

Deno.test('finding 3: a Project Manager is REFUSED a revenue sales-invoice cancel (the owner ruling is enforced server-side)', async () => {
  const res = await checkErpnextCommandAuthorization(
    fakeClient({ domainOwned: true, role: 'Project Manager' }),
    'org-1',
    'user-1',
    { domain: 'revenue', record: { erp_doc_kind: 'sales-invoice', verb: 'cancel' } } as any,
  );
  assertEquals(res.ok, false, 'a PM must not be able to cancel a submitted Sales Invoice / reverse AR');
  assertEquals(res.status, 403);
});

Deno.test('finding 3: an Executive is REFUSED every revenue write (create, update, transition)', async () => {
  for (const operation of ['create', 'update', 'transition']) {
    const res = await checkErpnextCommandAuthorization(
      fakeClient({ domainOwned: true, role: 'Executive' }),
      'org-1',
      'user-1',
      { domain: 'revenue', record: { erp_doc_kind: 'sales-invoice' } } as any,
    );
    assertEquals(res.ok, false, `an Executive must not be able to ${operation} revenue`);
    assertEquals(res.status, 403);
  }
});

Deno.test('finding 3: an incoming payment (revenue) is equally closed to Exec/PM', async () => {
  for (const role of ['Executive', 'Project Manager']) {
    const res = await checkErpnextCommandAuthorization(
      fakeClient({ domainOwned: true, role }),
      'org-1',
      'user-1',
      { domain: 'revenue', record: { erp_doc_kind: 'incoming-payment' } } as any,
    );
    assertEquals(res.ok, false, `${role} must not be able to record a customer receipt`);
  }
});

Deno.test('finding 3: Admin and Finance keep the full revenue write (the ruling is not a lockout)', async () => {
  for (const role of ['Admin', 'Finance']) {
    const res = await checkErpnextCommandAuthorization(
      fakeClient({ domainOwned: true, role }),
      'org-1',
      'user-1',
      { domain: 'revenue', record: { erp_doc_kind: 'sales-invoice', verb: 'cancel' } } as any,
    );
    assertEquals(res.ok, true, `${role} is a revenue writer under the ruling`);
  }
});

Deno.test('finding 3: PROCUREMENT is NOT narrowed — a PM keeps their purchase-invoice + payment writes', async () => {
  for (const kind of ['purchase-invoice', 'purchase-order', 'payment']) {
    const res = await checkErpnextCommandAuthorization(
      fakeClient({ domainOwned: true, role: 'Project Manager' }),
      'org-1',
      'user-1',
      { domain: 'procurement', record: { erp_doc_kind: kind } } as any,
    );
    assertEquals(res.ok, true, `a PM must keep their procurement ${kind} write (that domain's ruling is different)`);
  }
  // …and the companies (party master-data) domain likewise keeps the four master-data roles.
  const party = await checkErpnextCommandAuthorization(
    fakeClient({ domainOwned: true, role: 'Executive' }),
    'org-1',
    'user-1',
    { domain: 'companies', record: { erp_doc_kind: 'customer' } } as any,
  );
  assertEquals(party.ok, true, 'party master data keeps its master-data write set');
});

Deno.test('finding 3: an unmapped erpnext domain FAILS CLOSED (a new domain must opt in to a role set)', async () => {
  assertEquals(moneyWriteRolesForDomain('a-future-domain').length, 0);
});

Deno.test('checkErpnextCommandAuthorization: non-money roles are denied (Engineer, Viewer)', async () => {
  for (const role of ['Engineer', 'Viewer', 'Intern']) {
    const res = await checkErpnextCommandAuthorization(
      fakeClient({ domainOwned: true, role }),
      'org-1',
      'user-1',
      { domain: 'revenue', record: { erp_doc_kind: 'sales-invoice' } } as any,
    );
    assertEquals(res.ok, false, `role ${role} should be denied`);
    assertEquals(res.status, 403);
  }
});
// ════════════════════════════════════════════════════════════════════════════
// Round-7 cross-family audit, B9 — ERP-tier ownership is checked too generically.
//
// `domain_externally_owned(org, domain)` (0087:48-51) ignores `external_tier`, and this guard called it
// without one. So if an org assigns `revenue` to a DIFFERENT external tier (odoo) while an ERPNext
// binding still exists, the ERPNext dispatch surface keeps accepting + posting revenue money commands
// for a domain ERPNext no longer owns. The sweep already scopes its ownership read by tier
// (`erpnext-sweep/index.ts` listEmployingOrgsLive `.eq('external_tier', ERPNEXT_TIER)`) — this guard is
// the one place the tier was dropped. Fixed via `domain_owned_by_tier(org, domain, tier)` (mig 0117).
// ════════════════════════════════════════════════════════════════════════════

Deno.test('B9: a domain owned by ANOTHER external tier is refused on the ERPNext dispatch surface', async () => {
  const res = await checkErpnextCommandAuthorization(
    // revenue is assigned to `odoo`; the org has NO erpnext ownership of revenue.
    fakeClient({ domainOwned: true, role: 'Finance', ownedPairs: ['revenue:odoo', 'procurement:erpnext'] }),
    'org-1',
    'user-1',
    { domain: 'revenue', record: { erp_doc_kind: 'sales-invoice' } } as any,
  );
  assertEquals(res.ok, false, 'ERPNext must not post revenue money for a domain another tier owns');
  assertEquals(res.status, 403);
  assert(res.message.includes('erpnext'), `message should name the tier: ${res.message}`);
});

Deno.test('B9: the SAME domain owned by the erpnext tier is still permitted', async () => {
  const res = await checkErpnextCommandAuthorization(
    fakeClient({ domainOwned: true, role: 'Finance', ownedPairs: ['revenue:erpnext'] }),
    'org-1',
    'user-1',
    { domain: 'revenue', record: { erp_doc_kind: 'sales-invoice' } } as any,
  );
  assertEquals(res.ok, true);
});

Deno.test('B9: a DEACTIVATED actor is refused even with a money-write role', async () => {
  const res = await checkErpnextCommandAuthorization(
    fakeClient({ domainOwned: true, role: 'Finance', active: false }),
    'org-1',
    'user-1',
    { domain: 'revenue', record: { erp_doc_kind: 'sales-invoice' } } as any,
  );
  assertEquals(res.ok, false, 'a deactivated/banned member must not move money');
  assertEquals(res.status, 403);
});

// ════════════════════════════════════════════════════════════════════════════
// Round-7 cross-family audit, B6 — sweep recovery bypasses CURRENT authorization.
//
// The sweep rebuilds the command from the FROZEN outbox payload and calls `dispatchMoneyWrite`
// directly, so a replay re-runs NONE of the dispatch gates. 0112 bounded WHICH rows replay and the
// sweep gained a domain-snapshot check, but the original actor's CURRENT role / active membership was
// never re-evaluated: a user could issue a command, be demoted or deactivated, and still have the cron
// post it up to 24 hours later.
//
// The rule is NOT forked: `checkOutboxReplayAuthorization` reconstructs the command from the row and
// delegates to `checkErpnextCommandAuthorization` — the same function the synchronous path runs.
// A refusal NEVER drops the row: the sweep records it as a per-candidate error and leaves the row
// exactly as it is (operator-visible), per `reconcileOrgOutbox`'s existing domain-not-owned handling.
// ════════════════════════════════════════════════════════════════════════════

const pendingRow = {
  id: 'ob-1',
  state: 'pending',
  domain: 'revenue',
  operation: 'create',
  pmoRecordId: 'si-1',
  actorUserId: 'user-1',
  payload: { id: 'si-1', erp_doc_kind: 'sales-invoice' },
};

Deno.test('B6: replay of a pending row is REFUSED when the original actor has been demoted', async () => {
  const res = await checkOutboxReplayAuthorization(
    fakeClient({ domainOwned: true, role: 'Engineer' }),
    'org-1',
    pendingRow,
  );
  assertEquals(res.ok, false, 'a demoted actor must not have their frozen money command auto-posted');
  assertEquals(res.status, 403);
  assert(res.message.includes('ob-1'), `the message must identify the held row: ${res.message}`);
});

Deno.test('B6: replay of a pending row is REFUSED when the original actor has been deactivated', async () => {
  const res = await checkOutboxReplayAuthorization(
    fakeClient({ domainOwned: true, role: 'Finance', active: false }),
    'org-1',
    pendingRow,
  );
  assertEquals(res.ok, false);
  assertEquals(res.status, 403);
});

Deno.test('B6: replay is REFUSED when the domain is no longer owned by the erpnext tier (TOCTOU-tight: checked at replay, not from a snapshot)', async () => {
  const res = await checkOutboxReplayAuthorization(
    fakeClient({ domainOwned: true, role: 'Finance', ownedPairs: ['revenue:odoo'] }),
    'org-1',
    pendingRow,
  );
  assertEquals(res.ok, false);
  assertEquals(res.status, 403);
});

Deno.test('B6: replay of a pending row with NO recorded actor fails CLOSED (held for an operator)', async () => {
  const res = await checkOutboxReplayAuthorization(
    fakeClient({ domainOwned: true, role: 'Finance' }),
    'org-1',
    { ...pendingRow, actorUserId: null },
  );
  assertEquals(res.ok, false, 'an unattributable money command must never be auto-posted');
  assertEquals(res.status, 403);
  assert(res.message.includes('actor'), res.message);
});

Deno.test('B6: replay of a pending row is ALLOWED when the actor still passes the full synchronous rule', async () => {
  const res = await checkOutboxReplayAuthorization(
    fakeClient({ domainOwned: true, role: 'Finance' }),
    'org-1',
    pendingRow,
  );
  assertEquals(res.ok, true, `an unchanged, still-authorized actor keeps converging: ${res.message}`);
});

Deno.test('B6: a `failed` row (the other state that may issue a NEW ERP write) is re-authorized too', async () => {
  const demoted = await checkOutboxReplayAuthorization(
    fakeClient({ domainOwned: true, role: 'Project Manager' }),
    'org-1',
    { ...pendingRow, state: 'failed', operation: 'update' },
  );
  assertEquals(demoted.ok, false, 'a PM is not a revenue writer — the same ruling as the synchronous path');
  assertEquals(demoted.status, 403);
});

Deno.test('B6: finalize-only / safety states keep converging — re-authorization must not strand posted money', async () => {
  // `committed` (ref + mirror + confirm), `committing`-past-lease (→ quarantine) and `quarantined`
  // (adopt-or-hold) issue NO new ERP write; the money either exists in ERP already or is being made
  // visible. Blocking them on a demoted actor would strand a REAL ERP document unmirrored forever.
  for (const state of ['committed', 'committing', 'quarantined']) {
    assertEquals(replayMayIssueErpWrite(state), false, `${state} issues no new ERP write`);
    const res = await checkOutboxReplayAuthorization(
      fakeClient({ domainOwned: true, role: 'Engineer' }),
      'org-1',
      { ...pendingRow, state, actorUserId: null },
    );
    assertEquals(res.ok, true, `${state} must keep converging regardless of the actor's current role`);
  }
  for (const state of ['pending', 'failed']) {
    assertEquals(replayMayIssueErpWrite(state), true, `${state} may issue a NEW ERP write`);
  }
});

Deno.test('B6: a replay whose frozen payload has an unknown/absent erp_doc_kind is refused 422 (same rule as the synchronous path)', async () => {
  const res = await checkOutboxReplayAuthorization(
    fakeClient({ domainOwned: true, role: 'Finance' }),
    'org-1',
    { ...pendingRow, payload: { id: 'si-1' } },
  );
  assertEquals(res.ok, false);
  assertEquals(res.status, 422);
});

Deno.test('B6: replay authorization is the SAME rule as the synchronous path (parity over every role)', async () => {
  for (const role of ['Admin', 'Finance', 'Executive', 'Project Manager', 'Engineer', 'Viewer']) {
    const sync = await checkErpnextCommandAuthorization(
      fakeClient({ domainOwned: true, role }),
      'org-1',
      'user-1',
      { domain: 'revenue', record: { erp_doc_kind: 'sales-invoice' } } as any,
    );
    const replay = await checkOutboxReplayAuthorization(fakeClient({ domainOwned: true, role }), 'org-1', pendingRow);
    assertEquals(replay.ok, sync.ok, `role ${role}: replay and synchronous verdicts must not diverge`);
  }
});

// ════════════════════════════════════════════════════════════════════════════
// P3c — the `budget` domain (ADR-0055 §6 + ADR-0059 Posture B). Its write set is OD-BUDGET-3, the SAME
// authority that may ACTIVATE a budget version in PMO (Admin/Executive/Project Manager/Finance) — the
// push must not be reachable by anyone who could not have caused it, and must not be narrower than the
// PMO act it propagates either (that would strand legitimate activations as failed pushes).
// ════════════════════════════════════════════════════════════════════════════

Deno.test('AC-BUD-020 budget domain write set is OD-BUDGET-3 (the activation authority), not the revenue pair', async () => {
  assertEquals([...moneyWriteRolesForDomain('budget')], ['Admin', 'Executive', 'Project Manager', 'Finance']);
  for (const role of moneyWriteRolesForDomain('budget')) {
    const res = await checkErpnextCommandAuthorization(
      fakeClient({ domainOwned: true, role }),
      'org-1',
      'user-1',
      { domain: 'budget', record: { erp_doc_kind: 'budget' } } as any,
    );
    assertEquals(res.ok, true, `role ${role} may push a budget (they may activate one)`);
  }
});

Deno.test('AC-BUD-020 an Engineer may not push a budget, and a budget kind may not ride another domain', async () => {
  const engineer = await checkErpnextCommandAuthorization(
    fakeClient({ domainOwned: true, role: 'Engineer' }),
    'org-1',
    'user-1',
    { domain: 'budget', record: { erp_doc_kind: 'budget' } } as any,
  );
  assertEquals(engineer.ok, false);
  assertEquals(engineer.status, 403);

  // kind↔domain consistency (FR-BUD-013): a 'budget' kind smuggled into the revenue domain — whose
  // write set is only Admin+Finance — must be refused on the KIND, not silently accepted.
  const crossDomain = await checkErpnextCommandAuthorization(
    fakeClient({ domainOwned: true, role: 'Finance' }),
    'org-1',
    'user-1',
    { domain: 'revenue', record: { erp_doc_kind: 'budget' } } as any,
  );
  assertEquals(crossDomain.ok, false);
  assertEquals(crossDomain.status, 422);
});

// ── AC-BUD-003 / FR-BUD-006(a) / FR-BUD-010 — budget's employ signal is the BINDING, never a flip ──
// Budget is Posture B (PMO stays SoT). The spec is explicit and twice-stated: no
// `domain_externally_owned('budget')` row is ever created, and employment is asserted by the ACTIVE
// ERPNext binding + the push route. So gate (a) for budget resolves `org_has_active_erpnext_binding`
// (byte-for-byte `orgEmploysErpnext`'s predicate), NEVER `domain_owned_by_tier` — which would read
// exactly the forbidden row.

Deno.test('AC-BUD-003 a budget push authorizes on the ACTIVE ERPNext BINDING, with NO domain-ownership row (never domain_owned_by_tier)', async () => {
  let ownershipConsulted = false;
  const bindingOnly: AuthorizationClient = {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      if (fn === 'domain_owned_by_tier') {
        // ⚑ The whole point: budget must NOT consult the ownership table (the row is forbidden). If it
        // does, answer false so the guard would 403 — and this flag makes the deviation fail loudly.
        ownershipConsulted = true;
        return { data: false, error: null };
      }
      if (fn === 'org_has_active_erpnext_binding') return { data: true, error: null };
      if (fn === 'billing_officer_key_held') return { data: false, error: null }; // 2895: no key
      if (fn === 'actor_authorization_state') return { data: { role: 'Finance', active: true }, error: null };
      return { data: null, error: { code: 'P0001', message: `unknown rpc: ${fn}` } };
    },
  };
  const res = await checkErpnextCommandAuthorization(
    bindingOnly,
    'org-1',
    'user-1',
    { domain: 'budget', record: { erp_doc_kind: 'budget' } } as any,
  );
  assertEquals(res.ok, true, 'an active binding employs budget — the push is authorized without any ownership row');
  assertEquals(ownershipConsulted, false, 'budget must NEVER read domain_owned_by_tier (the ownership row is spec-forbidden, FR-BUD-006(a))');
});

Deno.test('AC-BUD-003 a budget push is REFUSED 403 when the org has NO active ERPNext binding (employment is the binding, FR-BUD-010)', async () => {
  const res = await checkErpnextCommandAuthorization(
    fakeClient({ domainOwned: true, role: 'Finance', hasActiveBinding: false }),
    'org-1',
    'user-1',
    { domain: 'budget', record: { erp_doc_kind: 'budget' } } as any,
  );
  assertEquals(res.ok, false, 'no active binding ⇒ the org does not employ ERPNext for budget ⇒ refused');
  assertEquals(res.status, 403);
  // ⚑ Even a stray domain-ownership row (domainOwned:true here) must NOT rescue the push — the binding
  // is the sole signal for budget, so the ownership table is irrelevant to it.
});

// ── P3b (FR-TSP-011/012) — the `timesheets` domain's role rule is DELIBERATELY not the money one ──

Deno.test('FR-TSP-011: an Engineer may issue a timesheets push — the role list is NOT the authority there', async () => {
  // A legitimate approver is very often an ENGINEER-role LINE MANAGER (profiles.manager_id; 0007 A2/A4).
  // Narrowing the push to the money-write roles would break the PRIMARY approval path. Authorization for
  // this domain lives in `approved_timesheet_for_push` (0138, under the caller's JWT) — the DB, not here.
  const res = await checkErpnextCommandAuthorization(
    fakeClient({ domainOwned: true, role: 'Engineer' }),
    'org-1',
    'user-1',
    { domain: 'timesheets', record: { erp_doc_kind: 'timesheet' } } as any,
  );
  assertEquals(res.ok, true);
});

Deno.test('FR-TSP-011: every OTHER domain keeps its shipped role rule byte-for-byte (an Engineer is still 403)', async () => {
  for (const [domain, kind] of [['revenue', 'sales-invoice'], ['procurement', 'purchase-invoice'], ['companies', 'supplier']] as const) {
    const res = await checkErpnextCommandAuthorization(
      fakeClient({ domainOwned: true, role: 'Engineer' }),
      'org-1',
      'user-1',
      { domain, record: { erp_doc_kind: kind } } as any,
    );
    assertEquals(res.ok, false, `${domain} must still refuse an Engineer`);
    assertEquals(res.status, 403);
  }
});

Deno.test('FR-TSP-011: a timesheets push still requires an ACTIVE member of the org (the deactivation gate is not waived)', async () => {
  const res = await checkErpnextCommandAuthorization(
    fakeClient({ domainOwned: true, role: 'Engineer', active: false }),
    'org-1',
    'user-1',
    { domain: 'timesheets', record: { erp_doc_kind: 'timesheet' } } as any,
  );
  assertEquals(res.ok, false);
  assertEquals(res.status, 403);
});

Deno.test('FR-TSP-011: a timesheets push still requires the org to own `timesheets` ON the erpnext tier', async () => {
  const res = await checkErpnextCommandAuthorization(
    fakeClient({ domainOwned: true, role: 'Engineer', ownedPairs: ['revenue:erpnext'] }),
    'org-1',
    'user-1',
    { domain: 'timesheets', record: { erp_doc_kind: 'timesheet' } } as any,
  );
  assertEquals(res.ok, false);
  assertEquals(res.status, 403);
});

Deno.test('AC-TSP-013 FR-TSP-012: a cross-domain kind is refused 422 in both directions', async () => {
  const wrongKind = await checkErpnextCommandAuthorization(
    fakeClient({ domainOwned: true, role: 'Admin' }),
    'org-1',
    'user-1',
    { domain: 'timesheets', record: { erp_doc_kind: 'incoming-payment' } } as any,
  );
  assertEquals(wrongKind.status, 422);
  const wrongDomain = await checkErpnextCommandAuthorization(
    fakeClient({ domainOwned: true, role: 'Admin' }),
    'org-1',
    'user-1',
    { domain: 'procurement', record: { erp_doc_kind: 'timesheet' } } as any,
  );
  assertEquals(wrongDomain.status, 422);
});

Deno.test('moneyWriteRolesForDomain: an unknown domain still resolves to the EMPTY set (fail closed)', () => {
  assertEquals(moneyWriteRolesForDomain('some-future-domain'), []);
});

// ════════════════════════════════════════════════════════════════════════════
// #1506 O3 C2 (AC-OCI-001/051, FR-OCI-004, DD-OCI-1) — revenue is employable under the Odoo tier too: the tier that owns it for the org
// answers the gate and picks the adapter and the outbox; the role set is the same either way; ERPNext's own entry stays pinned to ERPNext.
// ════════════════════════════════════════════════════════════════════════════

const REVENUE_INVOICE = { domain: 'revenue', record: { erp_doc_kind: 'sales-invoice' } };

Deno.test('AC-OCI-001: revenue owned by the odoo tier is permitted and the answer names the tier', async () => {
  const res = await checkCommandAuthorization(fakeClient({ domainOwned: true, role: 'Finance', ownedPairs: ['revenue:odoo'] }), 'org-1', 'user-1', REVENUE_INVOICE);
  assertEquals([res.ok, res.tier], [true, 'odoo']);
});

Deno.test('AC-OCI-001: revenue owned by the erpnext tier still answers erpnext', async () => {
  const res = await checkCommandAuthorization(fakeClient({ domainOwned: true, role: 'Finance', ownedPairs: ['revenue:erpnext'] }), 'org-1', 'user-1', REVENUE_INVOICE);
  assertEquals([res.ok, res.tier], [true, 'erpnext']);
});

Deno.test('AC-OCI-001: revenue owned by neither tier is refused 403', async () => {
  const res = await checkCommandAuthorization(fakeClient({ domainOwned: true, role: 'Finance', ownedPairs: ['procurement:odoo'] }), 'org-1', 'user-1', REVENUE_INVOICE);
  assertEquals([res.ok, res.status], [false, 403]);
});

Deno.test('AC-OCI-051: the revenue role set is the same under odoo: Admin and Finance write, every other role is refused 403', async () => {
  for (const role of ['Admin', 'Finance']) {
    const res = await checkCommandAuthorization(fakeClient({ domainOwned: true, role, ownedPairs: ['revenue:odoo'] }), 'org-1', 'user-1', REVENUE_INVOICE);
    assertEquals(res.ok, true, role);
  }
  for (const role of ['Executive', 'Project Manager', 'Engineer']) {
    const res = await checkCommandAuthorization(fakeClient({ domainOwned: true, role, ownedPairs: ['revenue:odoo'] }), 'org-1', 'user-1', REVENUE_INVOICE);
    assertEquals([res.ok, res.status], [false, 403], role);
  }
});

Deno.test('AC-OCI-001: the ERPNext sweep entry stays pinned to ERPNext: odoo-owned revenue is not its to replay', async () => {
  const res = await checkErpnextCommandAuthorization(fakeClient({ domainOwned: true, role: 'Finance', ownedPairs: ['revenue:odoo'] }), 'org-1', 'user-1', REVENUE_INVOICE as never);
  assertEquals([res.ok, res.status], [false, 403]);
});

Deno.test('AC-OCI-062: an Odoo sweep replay reauthorizes against Odoo ownership', async () => {
  const res = await checkOutboxReplayAuthorization(
    fakeClient({ domainOwned: true, role: 'Finance', ownedPairs: ['revenue:odoo'] }), 'org-1',
    { ...pendingRow, tier: 'odoo' },
  );
  assertEquals(res.ok, true, res.message);
});

// #1508 — connected stock: `inventory` is owned by the Odoo tier alone, keeper is not a role (the 0879 outbox guard decides it
// from the stored actor), and the `stock-document` kind belongs to the `inventory` domain only.
Deno.test('#1508 inventory: an active Engineer passes the role half under Odoo ownership; the keeper rule is the DB guard\'s', async () => {
  const res = await checkCommandAuthorization(
    fakeClient({ domainOwned: true, role: 'Engineer', ownedPairs: ['inventory:odoo'] }),
    'org-1', 'user-1', { domain: 'inventory', record: { erp_doc_kind: 'stock-document' } } as never,
  );
  assertEquals([res.ok, res.tier], [true, 'odoo']);
});

Deno.test('#1508 inventory: never asked of the ERPNext tier, so an ERPNext-only org is refused 403', async () => {
  const res = await checkCommandAuthorization(
    fakeClient({ domainOwned: true, role: 'Admin', ownedPairs: ['inventory:erpnext'] }),
    'org-1', 'user-1', { domain: 'inventory', record: { erp_doc_kind: 'stock-document' } } as never,
  );
  assertEquals(res.ok, false);
  assertEquals(res.status, 403);
});

Deno.test('#1508 inventory: an inactive actor is still refused (the delegation skips the role half only)', async () => {
  const res = await checkCommandAuthorization(
    fakeClient({ domainOwned: true, role: 'Engineer', active: false, ownedPairs: ['inventory:odoo'] }),
    'org-1', 'user-1', { domain: 'inventory', record: { erp_doc_kind: 'stock-document' } } as never,
  );
  assertEquals([res.ok, res.status], [false, 403]);
});

Deno.test('#1508 the stock-document kind is refused under another domain, and another kind under inventory', async () => {
  const client = fakeClient({ domainOwned: true, role: 'Admin', ownedPairs: ['inventory:odoo', 'procurement:odoo'] });
  assertEquals((await checkCommandAuthorization(client, 'org-1', 'user-1', { domain: 'procurement', record: { erp_doc_kind: 'stock-document' } } as never)).ok, false);
  assertEquals((await checkCommandAuthorization(client, 'org-1', 'user-1', { domain: 'inventory', record: { erp_doc_kind: 'payment' } } as never)).ok, false);
});

// ── Payment requests: the person who requested or approved a request never pays its bill, also when a stored payment is replayed ──

const paymentRow = {
  id: 'ob-pay', state: 'pending', domain: 'procurement', operation: 'create', pmoRecordId: 'pay-1', actorUserId: 'user-1',
  payload: { id: 'pay-1', erp_doc_kind: 'payment', procurementId: 'proc-1', invoiceId: 'inv-1' } as Record<string, unknown>,
};

Deno.test('a replayed payment asks for its stored actor, its purchase and its bill, and goes on when nothing refuses it', async () => {
  const payerAsked: unknown[] = [];
  const res = await checkOutboxReplayAuthorization(fakeClient({ domainOwned: true, role: 'Finance', payerAsked }), 'org-1', paymentRow);
  assertEquals(res.ok, true, res.message);
  assertEquals(payerAsked, [{ p_procurement_id: 'proc-1', p_invoice_id: 'inv-1', p_actor: 'user-1' }]);
});

for (const role of ['Finance', 'Admin']) {
  for (const code of ['PR_PAYER_REQUESTER', 'PR_PAYER_APPROVER']) {
    for (const state of ['pending', 'failed']) {
      Deno.test(`a replayed ${state} payment of ${role} is refused on ${code}`, async () => {
        const res = await checkOutboxReplayAuthorization(
          fakeClient({ domainOwned: true, role, payer: { data: `${code}: a sentence`, error: null } }), 'org-1', { ...paymentRow, state });
        assertEquals([res.ok, res.status], [false, 403]);
        assert(res.message.includes('ob-pay') && res.message.includes(code), res.message);
      });
    }
  }
}

Deno.test('a replayed payment is refused when the payer check fails or gives no answer', async () => {
  for (const payer of [{ data: null, error: { code: '0A000', message: 'PR_NOT_BUILT' } }, { error: null }]) {
    const res = await checkOutboxReplayAuthorization(fakeClient({ domainOwned: true, role: 'Finance', payer }), 'org-1', paymentRow);
    assertEquals([res.ok, res.status], [false, 422]);
  }
});

Deno.test('a replayed change of a payment asks the same rules, and one that cannot be read is held', async () => {
  const res = await checkOutboxReplayAuthorization(fakeClient({ domainOwned: true, role: 'Finance' }), 'org-1', { ...paymentRow, operation: 'update' });
  assertEquals([res.ok, res.status], [false, 422]);
  assert(res.message.includes('payment-request-payer-check-failed'), res.message);
});

// A queued bill waits for the next run, so the rules are asked again before it can make a new ERP document.
const billRow = { ...paymentRow, id: 'ob-bill', pmoRecordId: 'req-1', payload: { id: 'req-1', erp_doc_kind: 'purchase-invoice', procurementId: 'proc-1', paymentRequestId: 'req-1' } as Record<string, unknown> };
for (const state of ['pending', 'failed']) {
  for (const code of ['PR_ERP_OWNED', 'PR_ERP_ONE_BILL']) {
    Deno.test(`a replayed ${state} bill is refused on ${code}`, async () => {
      const billAsked: unknown[] = [];
      const res = await checkOutboxReplayAuthorization(
        fakeClient({ domainOwned: true, role: 'Finance', billAsked, bill: { data: `${code}: a sentence`, error: null } }), 'org-1', { ...billRow, state });
      assertEquals([res.ok, res.status], [false, 422]);
      assert(res.message.includes('ob-bill') && res.message.includes(code), res.message);
      assertEquals(billAsked, [{ p_org_id: 'org-1', p_creates: true, p_record_id: 'req-1', p_key: null, p_procurement_id: 'proc-1', p_payment_request_id: 'req-1' }]);
    });
  }
}
Deno.test('a replayed bill goes on when nothing refuses it, and is held when the rule gives no answer', async () => {
  assertEquals((await checkOutboxReplayAuthorization(fakeClient({ domainOwned: true, role: 'Finance' }), 'org-1', billRow)).ok, true);
  assertEquals((await checkOutboxReplayAuthorization(fakeClient({ domainOwned: true, role: 'Finance', bill: { error: null } }), 'org-1', billRow)).ok, false);
  assertEquals((await checkOutboxReplayAuthorization(fakeClient({ domainOwned: true, role: 'Finance', bill: { data: 'PR_ERP_ONE_BILL: x', error: null } }), 'org-1', { ...billRow, state: 'committed' })).ok, true);
});

Deno.test('the payer check runs for no other replay, and not for money that is already in the ERP', async () => {
  const payerAsked: unknown[] = [];
  const client = fakeClient({ domainOwned: true, role: 'Finance', payerAsked });
  for (const row of [pendingRow, { ...paymentRow, state: 'committed' }, { ...paymentRow, payload: { ...paymentRow.payload, erp_doc_kind: 'purchase-invoice' } }]) {
    assertEquals((await checkOutboxReplayAuthorization(client, 'org-1', row)).ok, true);
  }
  assertEquals(payerAsked, []);
});
