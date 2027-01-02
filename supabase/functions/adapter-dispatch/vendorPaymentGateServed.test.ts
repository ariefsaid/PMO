// #910 — the SERVED wiring of the vendor-payment money gate (FR-VPAY-005, DD-VPAY-5, AC-VPAY-003).
//
// WHY THIS EXISTS: `enforcePaymentGate`/`isProcurementPaymentCreate` are unit-proven by
// `paymentGate.test.ts`, but the WIRING — index.ts actually calling the gate on the dispatch path,
// before the outbox insert — is proven nowhere: deleting the whole
// `if (isProcurementPaymentCreate(command))` block from index.ts kept every test green. This file
// drives the SHIPPED handler (index.ts via the Deno.serve stub, `globalThis.fetch` mocked — the
// Supabase-documented edge-fn test shape and the repo's edge-fn test-binding rule) so only the real
// served wiring can pass:
//   1. the case's APPROVER (a Finance user — authGuard's role gate alone would PASS them) dispatches
//      a procurement payment create → 403 with 0006's exact SoD-b wording, and NO outbox row is
//      inserted (the refusal precedes the money pipeline; nothing touches ERPNext);
//   2. a non-approver payer → passes the gate: the dispatch completes and the one ERPNext Payment
//      Entry POST carries the server-resolved party/allocation (money actually moves).
//   3. #1319: the step no longer gates a payment (a Draft/Ordered case pays when no gate refuses); the org's
//      approval_before_payment gate refuses before the outbox; SoD-b holds at any step; Cancelled refuses.
// Mutation contract: deleting the wiring block turns test 1 RED (the approver's dispatch sails
// through to the outbox/ERP). Verified 2026-10-08 — see the build report.
//
// Every route below is a FACT about the world the handler reads; the `unexpected` catch-all names
// any read not mocked (add a route answering it as a fact — never loosen an assertion).
import { describe, it } from '@std/testing/bdd';
import { assert, assertEquals } from '@std/assert';
import {
  createJwtAuthority,
  createTestJwksResolver,
  installEdgeEnv,
  jsonResponse,
  supabaseRpc,
  supabaseSelect,
  withFetchMock,
  type FetchCall,
  type MockRoute,
} from '../_shared/testing/edgeTestKit.ts';
import { installErpCredentials, ERP_HOST, ERP_SITE_URL, SECRET_REF, COMPANY } from './bfyServedFixture.ts';

const env = installEdgeEnv();
Deno.env.set('SUPABASE_ANON_KEY', 'test-anon-key');
const restoreCreds = installErpCredentials();
const auth = await createJwtAuthority(env.SUPABASE_URL);

let servedHandler: ((req: Request) => Promise<Response>) | null = null;
(Deno as unknown as { serve: (h: unknown) => unknown }).serve = (h: unknown) => {
  servedHandler = h as (req: Request) => Promise<Response>;
  return { finished: Promise.resolve() };
};
const { setTestJwks } = await import('./index.ts');
setTestJwks(createTestJwksResolver(auth));

addEventListener('unload', () => {
  restoreCreds();
  env.restore();
});

const ORG_ID = '11111111-1111-4111-8111-111111111111';
/** The case's APPROVER (user A) — an active Finance member, so authGuard's role half alone passes them. */
const APPROVER_ID = '22222222-2222-4222-8222-222222222222';
/** The payer (user B) — Finance, NOT the case's approver. */
const PAYER_ID = '66666666-6666-4666-8666-666666666666';
const PROC_ID = '33333333-3333-4333-8333-333333333333';
const INV_ID = '55555555-5555-4555-8555-555555555555';
const VENDOR_ID = '44444444-4444-4444-8444-444444444444';
const PI_NAME = 'ACC-PINV-2026-00910';
const PE_NAME = 'ACC-PAY-2026-00910';
const COMPANY_CURRENCY = 'IDR';

function objectResponse(body: unknown): Response {
  return jsonResponse(body, { headers: { 'content-type': 'application/vnd.pgrst.object+json' } });
}
function nullObjectResponse(): Response {
  return new Response('null', { status: 200, headers: { 'content-type': 'application/json' } });
}
function eqParam(call: FetchCall, key: string): string | null {
  const raw = call.url.searchParams.get(key);
  return raw?.startsWith('eq.') ? decodeURIComponent(raw.slice(3)) : raw;
}

/** The payment create exactly as the repository's external route mints it (AC-VPAY-005's shape). */
function paymentCreateCommand(): Record<string, unknown> {
  return {
    domain: 'procurement',
    operation: 'create',
    idempotencyKey: 'cccccccc-cccc-4ccc-8ccc-000000000910',
    record: {
      id: 'dddddddd-dddd-4ddd-8ddd-000000000910',
      erp_doc_kind: 'payment',
      procurementId: PROC_ID,
      invoiceId: INV_ID,
      supplier: VENDOR_ID,
      paid_amount: 1090000,
      date: '2026-10-08',
      references: [{ reference_doctype: 'Purchase Invoice', reference_name: PI_NAME, allocated_amount: 1090000 }],
    },
  };
}

/** The world the served handler reads for a procurement payment create on a flipped org. The CASE is
 *  at `Vendor Invoiced` approved by A; the bill is mirrored with the org's currency and outstanding;
 *  the caller's role (actor_authorization_state) is Finance — every gate BEFORE the SoD one passes.
 *  `caller` decides whose JWT is minted, i.e. who the VERIFIED dispatch caller is. */
/** `world` varies the facts #1319 made decisive: the case row (step / approval) and the org's purchase gates. */
interface World {
  caseRow?: Record<string, unknown>;
  gateViolation?: string | null;
  /** What the database's payment rule (procurement_payment_allowed, 0368) answers: a reason code, or null = allowed. */
  paymentAllowed?: string | null;
  /** What payment_request_payer_refusal answers: the reason, or null (no payment request refuses this payer). */
  payer?: { status?: number; body: unknown };
  /** What procurement_amount_approver answers about the caller. */
  amountApprover?: boolean;
  /** The payment is in the ERP already. */
  recorded?: boolean;
  /** An HTTP status the payment-rule RPC fails with (the rule cannot be evaluated). */
  paymentAllowedStatus?: number;
  /** The outbox claim's named refusal (0368/0373): the rules in force when the queued payment is claimed refuse it. */
  claimRefusal?: string;
  /** Another payment holds the bill when the claim runs: the per-bill constraint (0682) raises 23505. */
  claimBillInFlight?: boolean;
}

interface SharedPaymentWorld {
  outbox: Map<string, Record<string, unknown>>;
  loseNextPaymentPostResponse: boolean;
  paymentPosts: number;
}

function routes(unexpected: FetchCall[], caller: string, ceilingOk = true, amountApproverId: string | null = null, world: World = {}, shared: SharedPaymentWorld = newSharedWorld()): MockRoute[] {
  const { outbox } = shared;
  return [
    supabaseSelect('profiles', (call) =>
      call.url.searchParams.has('role') ? jsonResponse([{ id: caller }]) : objectResponse({ org_id: ORG_ID })),
    supabaseRpc('domain_owned_by_tier', () => jsonResponse(true)),
    supabaseRpc('org_has_active_erpnext_binding', () => jsonResponse(true)),
    supabaseRpc('actor_authorization_state', () => jsonResponse({ role: 'Finance', active: true })),
    // 2895: the caller holds no billing_officer key (the dispatch asks before a payment, receipt, invoice cancel or journal).
    supabaseRpc('actor_holds_job_role', () => jsonResponse(false)),
    supabaseRpc('billing_officer_key_held', () => jsonResponse(false)),
    supabaseRpc('pre_cutover_procurement', () => jsonResponse(false)), // ECA-4: a purchase ordered after the connection
    // FR-PFE-010 (#1319): the org's purchase gates, read before any ERP work — all OFF here (the owner's default).
    supabaseRpc('record_only_step_refusal', () => jsonResponse(null)),
    supabaseRpc('procurement_gate_violation', () => jsonResponse(world.gateViolation ?? null)),
    // #1319 slice G review (C1): the database's one payment rule — allowed (null) unless the world says otherwise.
    supabaseRpc('procurement_payment_allowed', () => world.paymentAllowedStatus
      ? jsonResponse({ message: 'rule unavailable' }, { status: world.paymentAllowedStatus })
      : jsonResponse(world.paymentAllowed ?? null)),
    supabaseRpc('payment_request_payer_refusal', () => jsonResponse(world.payer?.body ?? null, { status: world.payer?.status ?? 200 })),
    supabaseRpc('read_vault_secret', () => jsonResponse(null)),
    supabaseSelect('external_org_bindings', () => objectResponse({
      site_url: ERP_SITE_URL, secret_ref: SECRET_REF, activated_at: '2026-01-01T00:00:00+00:00', version_major: 15,
      config: { company: COMPANY, default_cash_account: 'Cash - DEMO', default_payable_account: 'Creditors - DEMO' },
    })),
    supabaseSelect('organizations', () => objectResponse({ default_currency: COMPANY_CURRENCY })),
    // The case — the SoD gate's DB re-read (status + approver) AND the supplier resolution's vendor_id.
    supabaseSelect('procurements', () => objectResponse({
      id: PROC_ID, org_id: ORG_ID, status: 'Vendor Invoiced', approved_by_id: APPROVER_ID,
      amount_approved_by_id: amountApproverId, approved_total_value: 1000000, vendor_id: VENDOR_ID,
      ...world.caseRow,
    })),
    // The bill — the refs pass' amount/currency gate oracle (org_id is the link-check's own read).
    supabaseSelect('procurement_invoices', () => objectResponse({
      org_id: ORG_ID, procurement_id: PROC_ID, erp_outstanding_amount: 1090000, vi_number: PI_NAME, currency: COMPANY_CURRENCY,
    })),
    supabaseRpc('procurement_payment_within_ceiling', () => jsonResponse([{
      ok: ceilingOk, reason: ceilingOk ? null : 'vendor bill exceeds approved amount',
      billed_net: ceilingOk ? 1000000 : 1200000, approved_amount: 1000000,
    }])),
    supabaseSelect('external_refs', (call) =>
      eqParam(call, 'pmo_record_id') === VENDOR_ID
        ? objectResponse({ external_record_id: `Supplier:Demo Supplier` })
        : eqParam(call, 'pmo_record_id') === INV_ID
          ? objectResponse({ external_record_id: PI_NAME })
          // A change acts on a payment that the ERP has; a create names one that it does not have.
          : world.recorded ? objectResponse({ external_record_id: PE_NAME }) : nullObjectResponse()),
    {
      label: 'outbox read', method: 'GET', pathname: '/rest/v1/external_command_outbox',
      response: (call) => {
        const row = outbox.get(`${eqParam(call, 'pmo_record_id')}|${eqParam(call, 'idempotency_key')}`);
        return row ? objectResponse(row) : nullObjectResponse();
      },
    },
    {
      label: 'outbox insert', method: 'POST', pathname: '/rest/v1/external_command_outbox',
      response: (call) => {
        const body = call.bodyJson as Record<string, unknown>;
        const payload = body.payload as Record<string, unknown> | null;
        const piNames = Array.isArray(payload?.pi_names) ? payload.pi_names.filter((name): name is string => typeof name === 'string') : [];
        const inFlightForOneOfTheBills = [...outbox.values()].some((candidate) => {
          if (candidate.org_id !== body.org_id || candidate.external_tier !== 'erpnext' || candidate.domain !== 'procurement'
              || candidate.state === 'confirmed' || candidate.state === 'failed') return false;
          const candidatePayload = candidate.payload as Record<string, unknown> | null;
          const candidatePiNames = Array.isArray(candidatePayload?.pi_names) ? candidatePayload.pi_names : [];
          return candidatePiNames.some((name) => piNames.includes(name));
        });
        if (inFlightForOneOfTheBills) {
          return jsonResponse({
            code: '23505',
            message: 'duplicate key value violates unique constraint "external_command_outbox_one_inflight_erpnext_payment_per_bill"',
            details: 'Key (org_id, bill_name) already exists.',
            hint: null,
          }, { status: 409 });
        }
        const row = { id: `outbox-${outbox.size + 1}`, domain: body.domain, pmo_record_id: body.pmo_record_id,
          org_id: body.org_id, external_tier: body.external_tier,
          idempotency_key: body.idempotency_key, state: 'pending', external_record_id: null, canonical: null,
          claim_generation: 0, payload_digest: body.payload_digest ?? null, payload: body.payload ?? null };
        outbox.set(`${String(body.pmo_record_id)}|${String(body.idempotency_key)}`, row);
        return objectResponse(row);
      },
    },
    { label: 'outbox update', method: 'PATCH', pathname: '/rest/v1/external_command_outbox',
      response: () => jsonResponse([{ id: 'outbox-1' }]) },
    supabaseRpc('fail_refused_payment_claim', () => jsonResponse(null)),
    supabaseRpc('claim_outbox_for_commit', () => {
      if (world.claimBillInFlight) {
        return jsonResponse({
          code: '23505',
          message: 'duplicate key value violates unique constraint "external_command_outbox_one_inflight_erpnext_payment_per_bill"',
          details: 'Key (org_id, bill_name) already exists.',
          hint: null,
        }, { status: 409 });
      }
      if (world.claimRefusal) {
        return jsonResponse({ code: 'P0001', message: world.claimRefusal, details: null, hint: null }, { status: 400 });
      }
      const row = [...outbox.values()].find((candidate) => candidate.state === 'pending');
      if (!row) return jsonResponse(null);
      Object.assign(row, { state: 'committing', claim_generation: Number(row.claim_generation ?? 0) + 1 });
      return jsonResponse(row);
    }),
    supabaseRpc('record_outbox_ref', () => jsonResponse(1)),
    supabaseRpc('confirm_outbox', () => jsonResponse(1)),
    supabaseRpc('surface_action_required', () => jsonResponse(null)),
    supabaseRpc('procurement_amount_approver', () => jsonResponse(world.amountApprover ?? false)),
    supabaseSelect('payments', () => objectResponse({ procurement_id: PROC_ID, invoice_id: INV_ID })),
    { label: 'payments mirror', pathname: '/rest/v1/payments', response: () => jsonResponse([]) },
    { label: 'notifications', pathname: '/rest/v1/notifications', response: () => jsonResponse([]) },
    {
      label: 'ERP Payment Entry create', host: ERP_HOST, pathname: '/api/resource/Payment%20Entry',
      response: (call) => {
        if (call.method !== 'POST') return jsonResponse({ data: [] });
        shared.paymentPosts += 1;
        if (shared.loseNextPaymentPostResponse) {
          shared.loseNextPaymentPostResponse = false;
          // The remote accepted the POST, then the connection timed out before its response arrived.
          return Promise.reject(new TypeError('request timed out after Payment Entry POST'));
        }
        return jsonResponse({ data: { ...(call.bodyJson as Record<string, unknown>), name: PE_NAME, docstatus: 0 } });
      },
    },
    {
      label: 'ERP Payment Entry submit / read', host: ERP_HOST, pathname: /^\/api\/resource\/Payment%20Entry\/.+$/,
      response: () => jsonResponse({ data: { name: PE_NAME, paid_amount: 1090000, reference_no: 'pmo:dddddddd-dddd-4ddd-8ddd-000000000910', docstatus: 1, modified: '2026-10-08T00:00:00' } }),
    },
    { label: 'unexpected', response: (call) => { unexpected.push(call); return jsonResponse({ message: 'unmocked' }, { status: 404 }); } },
  ];
}

const newSharedWorld = (): SharedPaymentWorld => ({ outbox: new Map(), loseNextPaymentPostResponse: false, paymentPosts: 0 });

async function dispatchAs(caller: string, world: World = {}, command = paymentCreateCommand(), shared = newSharedWorld()) {
  const unexpected: FetchCall[] = [];
  const result = await withFetchMock(routes(unexpected, caller, true, null, world, shared), async ({ calls }) => {
    const jwt = await auth.mintJwt({ sub: caller });
    const res = await servedHandler!(new Request('http://edge.test/adapter-dispatch', {
      method: 'POST',
      headers: { authorization: `Bearer ${jwt}`, 'content-type': 'application/json' },
      body: JSON.stringify(command),
    }));
    return { status: res.status, body: await res.text(), calls };
  });
  return { ...result, unexpected, shared };
}

describe('#910 — the vendor-payment SoD gate through the SERVED adapter-dispatch handler', () => {
  it('AC-VPAY-003 the case APPROVER dispatching the payment create is refused 403 with 0006\'s wording BEFORE any outbox row', async () => {
    const r = await dispatchAs(APPROVER_ID);
    assertEquals(r.unexpected.map((c) => `${c.method} ${c.url.pathname}${c.url.search}`), [], 'every read is mocked');
    assertEquals(r.status, 403, r.body);
    const body = JSON.parse(r.body) as { error?: string; message?: string };
    assertEquals(body.error, 'commit-rejected');
    assertEquals(body.message, 'separation of duties: approver cannot pay own procurement');
    // The refusal runs BEFORE the outbox insert — no money pipeline entry, no ERP call.
    assertEquals(r.calls.filter((c) => c.url.pathname.includes('external_command_outbox')).length, 0, 'no outbox row inserted');
    assertEquals(r.calls.filter((c) => c.url.host === ERP_HOST).length, 0, 'nothing touched ERPNext');
  });

  it('AC-SEC-206 an over-ceiling payment is refused before the outbox insert', async () => {
    const unexpected: FetchCall[] = [];
    const result = await withFetchMock(routes(unexpected, PAYER_ID, false), async ({ calls }) => {
      const jwt = await auth.mintJwt({ sub: PAYER_ID });
      const res = await servedHandler!(new Request('http://edge.test/adapter-dispatch', { method: 'POST', headers: { authorization: `Bearer ${jwt}`, 'content-type': 'application/json' }, body: JSON.stringify(paymentCreateCommand()) }));
      return { status: res.status, body: await res.text(), calls };
    });
    assertEquals(result.status, 422);
    assert(result.body.includes('vendor bill exceeds approved amount'));
    assertEquals(result.calls.filter((c) => c.method === 'POST' && c.url.pathname === '/rest/v1/external_command_outbox').length, 0);
  });

  it('AC-SEC-211 the approver of a raised amount is refused 403 before the outbox insert', async () => {
    const unexpected: FetchCall[] = [];
    const result = await withFetchMock(routes(unexpected, PAYER_ID, true, PAYER_ID), async ({ calls }) => {
      const jwt = await auth.mintJwt({ sub: PAYER_ID });
      const res = await servedHandler!(new Request('http://edge.test/adapter-dispatch', { method: 'POST', headers: { authorization: `Bearer ${jwt}`, 'content-type': 'application/json' }, body: JSON.stringify(paymentCreateCommand()) }));
      return { status: res.status, body: await res.text(), calls };
    });
    assertEquals(result.status, 403, result.body);
    assert(result.body.includes('separation of duties: approver cannot pay own procurement'));
    assertEquals(result.calls.filter((c) => c.method === 'POST' && c.url.pathname === '/rest/v1/external_command_outbox').length, 0);
    assertEquals(result.calls.filter((c) => c.url.host === ERP_HOST).length, 0, 'nothing touched ERPNext');
  });

  it('AC-VPAY-003 a non-approver payer passes the gate — the dispatch completes and the Payment Entry POST carries the server-resolved allocation', async () => {
    const r = await dispatchAs(PAYER_ID);
    assertEquals(r.unexpected.map((c) => `${c.method} ${c.url.pathname}${c.url.search}`), [], 'every read is mocked');
    assertEquals(r.status, 200, r.body);
    assert(!r.body.includes('separation of duties'), r.body);
    // The money pipeline was entered (the outbox row exists) and the ERP Payment Entry was minted.
    assert(r.calls.some((c) => c.method === 'POST' && c.url.pathname === '/rest/v1/external_command_outbox'), 'outbox row inserted');
    const posts = r.calls.filter((c) => c.url.host === ERP_HOST && c.method === 'POST' && c.url.pathname === '/api/resource/Payment%20Entry');
    assertEquals(posts.length, 1, r.body);
    const body = posts[0].bodyJson as Record<string, unknown>;
    assertEquals(body.payment_type, 'Pay');
    assertEquals(body.party, 'Demo Supplier'); // resolved server-side from the case vendor, never the payload
    assertEquals(body.paid_amount, 1090000);
    assertEquals(body.received_amount, 1090000); // FR-VPAY-007: received_amount IS paid_amount
    assertEquals(body.references, [
      { reference_doctype: 'Purchase Invoice', reference_name: PI_NAME, allocated_amount: 1090000 },
    ]);
    const outboxInsert = r.calls.find((c) => c.method === 'POST' && c.url.pathname === '/rest/v1/external_command_outbox');
    assert(outboxInsert, 'the composite probe payload is persisted at the outbox boundary');
    const paymentPayload = (outboxInsert.bodyJson as { payload: Record<string, unknown> }).payload;
    assertEquals(paymentPayload.party_type, 'Supplier');
    assertEquals(paymentPayload.party, 'Demo Supplier');
    assertEquals(paymentPayload.payment_type, 'Pay');
    assertEquals(paymentPayload.paid_amount, 1090000);
    assertEquals(paymentPayload.pi_names, [PI_NAME]);
    assertEquals(paymentPayload.si_names, []);
  });

  for (const [why, payer, status, text] of [
    ['the person who requested it', { body: 'PR_PAYER_REQUESTER: a sentence' }, 403, 'PR_PAYER_REQUESTER: a sentence'],
    ['the person who approved it', { body: 'PR_PAYER_APPROVER: a sentence' }, 403, 'PR_PAYER_APPROVER: a sentence'],
    ['a bill that is not ready', { body: 'PR_BILL_PENDING: a sentence' }, 422, 'PR_BILL_PENDING: a sentence'],
    ['a payer check that fails', { status: 500, body: { code: '0A000', message: 'PR_NOT_BUILT' } }, 422, 'payment-request-payer-check-failed'],
  ] as const) {
    it(`a payment of a payment request bill is refused for ${why}, before any outbox row`, async () => {
      const r = await dispatchAs(PAYER_ID, { payer });
      assertEquals(r.status, status, r.body);
      assertEquals(JSON.parse(r.body), { error: 'commit-rejected', message: text });
      const asked = r.calls.filter((c) => c.url.pathname === '/rest/v1/rpc/payment_request_payer_refusal').map((c) => c.bodyJson);
      assertEquals(asked, [{ p_procurement_id: PROC_ID, p_invoice_id: INV_ID, p_actor: PAYER_ID }]);
      assertEquals(r.calls.filter((c) => c.method === 'POST' && c.url.pathname === '/rest/v1/external_command_outbox').length, 0);
      assertEquals(r.calls.filter((c) => c.url.host === ERP_HOST).length, 0, 'nothing touched ERPNext');
    });
  }

  // Every command that can release money again asks who pays; a cancel takes money back.
  const change = (operation: string, verb?: string) => {
    const command = paymentCreateCommand();
    return { ...command, operation, idempotencyKey: 'cccccccc-cccc-4ccc-8ccc-000000000912',
      record: { ...(command.record as Record<string, unknown>), references: undefined, externalRecordId: PE_NAME, ...(verb ? { verb } : {}) } };
  };
  for (const [what, operation, verb] of [['an update', 'update', undefined], ['a submit', 'transition', 'submit'], ['an amend', 'transition', 'amend']] as const) {
    for (const [who, world, text] of [
      ['the person who requested it', { payer: { body: 'PR_PAYER_REQUESTER: a sentence' } }, 'PR_PAYER_REQUESTER: a sentence'],
      ['the person who approved it', { payer: { body: 'PR_PAYER_APPROVER: a sentence' } }, 'PR_PAYER_APPROVER: a sentence'],
      ['the approver of the purchase', { amountApprover: true }, 'separation of duties: approver cannot pay own procurement'],
    ] as const) {
      it(`${what} of a payment is refused for ${who}, before any outbox row`, async () => {
        const r = await dispatchAs(PAYER_ID, { ...world, recorded: true }, change(operation, verb));
        assertEquals(r.status, 403, r.body);
        assertEquals(JSON.parse(r.body), { error: 'commit-rejected', message: text });
        assertEquals(r.calls.filter((c) => c.method === 'POST' && c.url.pathname.includes('external_command_outbox')).length, 0);
        assertEquals(r.calls.filter((c) => c.url.host === ERP_HOST).length, 0, 'nothing touched ERPNext');
      });
    }
  }
  it('another person changes a payment, and a cancel asks nothing about the payer', async () => {
    const refused = { payer: { body: 'PR_PAYER_REQUESTER: a sentence' }, amountApprover: true };
    for (const [world, command] of [[{}, change('transition', 'submit')], [refused, change('transition', 'cancel')]] as const) {
      const r = await dispatchAs(PAYER_ID, { ...world, recorded: true }, command);
      assertEquals(r.status, 200, r.body);
      assertEquals(r.calls.filter((c) => c.url.pathname === '/rest/v1/rpc/payment_request_payer_refusal').length, command.record.verb === 'cancel' ? 0 : 1);
    }
  });

  it('a lost ERPNext Payment Entry POST response leaves the outbox in flight and refuses a second intent for the same bill', async () => {
    const shared = newSharedWorld();
    shared.loseNextPaymentPostResponse = true;
    const first = await dispatchAs(PAYER_ID, {}, paymentCreateCommand(), shared);
    assertEquals(first.status, 502, first.body);
    assertEquals(shared.paymentPosts, 1, 'the remote POST was issued before its response was lost');
    assertEquals([...shared.outbox.values()].map((row) => row.state), ['committing'], 'the ambiguous write remains in flight for recovery');

    const secondCommand = paymentCreateCommand();
    secondCommand.idempotencyKey = 'cccccccc-cccc-4ccc-8ccc-000000000911';
    (secondCommand.record as Record<string, unknown>).id = 'dddddddd-dddd-4ddd-8ddd-000000000911';
    const second = await dispatchAs(PAYER_ID, {}, secondCommand, shared);
    assertEquals(second.status, 409, second.body);
    assertEquals(JSON.parse(second.body).message, 'A payment for this bill is already in progress. Wait for it to finish before paying again.');
    assertEquals([...shared.outbox.values()].length, 1, 'the refusing insert leaves no second outbox row');
    assertEquals(shared.paymentPosts, 1, 'the same bill cannot receive a second payment while the first outcome is unknown');
  });
  // #1319 (owner AC-1 / AC-3): the step no longer gates a payment; the org's purchase gates and SoD still do.
  it('AC-PFE-001 a payment on a purchase that never reached Vendor Invoiced, with no approval recorded, dispatches — and the ceiling is not asked', async () => {
    const r = await dispatchAs(PAYER_ID, { caseRow: { status: 'Draft', approved_by_id: null, approved_total_value: null } });
    assertEquals(r.unexpected.map((c) => `${c.method} ${c.url.pathname}${c.url.search}`), [], 'every read is mocked');
    assertEquals(r.status, 200, r.body);
    assert(r.calls.some((c) => c.method === 'POST' && c.url.pathname === '/rest/v1/external_command_outbox'), 'outbox row inserted');
    assertEquals(r.calls.filter((c) => c.url.host === ERP_HOST && c.method === 'POST' && c.url.pathname === '/api/resource/Payment%20Entry').length, 1, r.body);
    assertEquals(r.calls.filter((c) => c.url.pathname === '/rest/v1/rpc/procurement_payment_within_ceiling').length, 0, 'no approval = no ceiling');
  });

  it('AC-PFE-003 with approval_before_payment ON and no approval, the payment is refused with the gate reason BEFORE any outbox row', async () => {
    const r = await dispatchAs(PAYER_ID, {
      caseRow: { status: 'Ordered', approved_by_id: null, approved_total_value: null },
      gateViolation: 'gate_approval_before_payment',
    });
    assertEquals(r.unexpected.map((c) => `${c.method} ${c.url.pathname}${c.url.search}`), [], 'every read is mocked');
    assertEquals(r.status, 422, r.body);
    assertEquals(JSON.parse(r.body), { error: 'commit-rejected', message: 'gate_approval_before_payment' });
    assertEquals(r.calls.filter((c) => c.url.pathname.includes('external_command_outbox')).length, 0, 'no outbox row inserted');
    assertEquals(r.calls.filter((c) => c.url.host === ERP_HOST).length, 0, 'nothing touched ERPNext');
  });

  it('FR-PFE-016 the approver paying a case at Ordered (step skipped) is still refused 403', async () => {
    const r = await dispatchAs(APPROVER_ID, { caseRow: { status: 'Ordered' } });
    assertEquals(r.status, 403, r.body);
    assertEquals(JSON.parse(r.body).message, 'separation of duties: approver cannot pay own procurement');
    assertEquals(r.calls.filter((c) => c.url.pathname.includes('external_command_outbox')).length, 0, 'no outbox row inserted');
  });

  // #1319 slice G review (C1): the database's payment rule decides whether a purchase may be paid without an approval.
  it('C1 a Requested purchase with no approver is refused 422 BEFORE any outbox row (no approval, no ceiling, no payment)', async () => {
    const r = await dispatchAs(PAYER_ID, {
      caseRow: { status: 'Requested', approved_by_id: null, approved_total_value: null },
      gateViolation: 'awaiting_approval',
      paymentAllowed: 'awaiting_approval',
    });
    assertEquals(r.unexpected.map((c) => `${c.method} ${c.url.pathname}${c.url.search}`), [], 'every read is mocked');
    assertEquals(r.status, 422, r.body);
    assertEquals(JSON.parse(r.body), { error: 'commit-rejected', message: 'awaiting_approval' });
    assertEquals(r.calls.filter((c) => c.url.pathname.includes('external_command_outbox')).length, 0, 'no outbox row inserted');
    assertEquals(r.calls.filter((c) => c.url.host === ERP_HOST).length, 0, 'nothing touched ERPNext');
  });

  it('C1 a purchase that entered approval and was never approved (Rejected -> Draft -> Ordered) is refused by the payment rule before any outbox row', async () => {
    // The org's gates are off, so only the payment rule can refuse it.
    const r = await dispatchAs(PAYER_ID, {
      caseRow: { status: 'Ordered', approved_by_id: null, approved_total_value: null },
      paymentAllowed: 'approval_missing',
    });
    assertEquals(r.unexpected.map((c) => `${c.method} ${c.url.pathname}${c.url.search}`), [], 'every read is mocked');
    assertEquals(r.status, 422, r.body);
    assertEquals(JSON.parse(r.body), { error: 'commit-rejected', message: 'approval_missing' });
    assert(r.calls.some((c) => c.url.pathname === '/rest/v1/rpc/procurement_payment_allowed'), 'the payment rule was asked');
    assertEquals(r.calls.filter((c) => c.url.pathname.includes('external_command_outbox')).length, 0, 'no outbox row inserted');
    assertEquals(r.calls.filter((c) => c.url.host === ERP_HOST).length, 0, 'nothing touched ERPNext');
  });

  it('C1 fail closed: the payment rule RPC answers 500 — refused 422 before any outbox row', async () => {
    const r = await dispatchAs(PAYER_ID, {
      caseRow: { status: 'Draft', approved_by_id: null, approved_total_value: null },
      paymentAllowedStatus: 500,
    });
    assertEquals(r.unexpected.map((c) => `${c.method} ${c.url.pathname}${c.url.search}`), [], 'every read is mocked');
    assertEquals(r.status, 422, r.body);
    assertEquals(JSON.parse(r.body).error, 'commit-rejected');
    assertEquals(r.calls.filter((c) => c.url.pathname.includes('external_command_outbox')).length, 0, 'no outbox row inserted');
    assertEquals(r.calls.filter((c) => c.url.host === ERP_HOST).length, 0, 'nothing touched ERPNext');
  });

  it('AC-PFE-001 a Cancelled purchase is refused 422 purchase_closed before any outbox row', async () => {
    const r = await dispatchAs(PAYER_ID, { caseRow: { status: 'Cancelled' } });
    assertEquals(r.status, 422, r.body);
    assertEquals(JSON.parse(r.body).message, 'purchase_closed');
    assertEquals(r.calls.filter((c) => c.url.pathname.includes('external_command_outbox')).length, 0, 'no outbox row inserted');
  });

  // 0373: the rules can change between the foreground check and the claim (or a queued payment is retried later). The
  // claim re-asks them under a lock on the purchase; its named refusal is a 422 and nothing is posted to ERP.
  it('a queued payment the claim now refuses answers 422 with the named reason and posts nothing to ERP', async () => {
    const r = await dispatchAs(PAYER_ID, { claimRefusal: 'procurement-payment-refused: gate_approval_before_order' });
    assertEquals(r.unexpected.map((c) => `${c.method} ${c.url.pathname}${c.url.search}`), [], 'every read is mocked');
    assertEquals(r.status, 422, r.body);
    assertEquals(JSON.parse(r.body).message, 'procurement-payment-refused: gate_approval_before_order');
    assert(r.calls.some((c) => c.url.pathname === '/rest/v1/rpc/claim_outbox_for_commit'), 'the claim was asked');
    assertEquals(r.calls.filter((c) => c.url.host === ERP_HOST && c.method === 'POST').length, 0, 'no ERP document was created');
    // C1: the never-claimed row is failed through the service-role function, which also uses up its automatic
    // attempts (the cap is a database fact, not a TS literal), so the sweep never re-drives a refused payment.
    const refusalWrites = r.calls.filter((c) => c.url.pathname === '/rest/v1/rpc/fail_refused_payment_claim');
    assertEquals(refusalWrites.length, 1, 'the refusal is recorded through fail_refused_payment_claim');
    assertEquals(refusalWrites[0].bodyJson, { p_id: 'outbox-1', p_error: 'procurement-payment-refused: gate_approval_before_order' });
    assertEquals(r.calls.filter((c) => c.method === 'PATCH' && c.url.pathname === '/rest/v1/external_command_outbox').length, 0,
      'no direct table write that could leave the automatic attempts unspent');
  });

  // M6 (per-bill payment review): a person's same-key retry of a payment freed from its bill is refused with the
  // named in-flight reason while another payment holds the bill, and posts nothing.
  it('a same-key retry while another payment holds the bill answers 409 payment-in-flight-for-bill and posts nothing', async () => {
    const shared = newSharedWorld();
    shared.loseNextPaymentPostResponse = true;
    const first = await dispatchAs(PAYER_ID, {}, paymentCreateCommand(), shared);
    assertEquals(first.status, 502, first.body);
    // The first payment was freed from its bill (failed); a newer payment now holds it.
    const [freed] = [...shared.outbox.values()];
    freed.state = 'failed';
    shared.outbox.set('newer-payment|key-newer', {
      ...freed, id: 'outbox-newer', pmo_record_id: 'newer-payment', idempotency_key: 'key-newer', state: 'committing',
    });
    const postsBefore = shared.paymentPosts;

    const retry = await dispatchAs(PAYER_ID, { claimBillInFlight: true }, paymentCreateCommand(), shared);
    assertEquals(retry.unexpected.map((c) => `${c.method} ${c.url.pathname}${c.url.search}`), [], 'every read is mocked');
    assertEquals(retry.status, 409, retry.body);
    assertEquals(JSON.parse(retry.body).error, 'payment-in-flight-for-bill');
    assert(retry.calls.some((c) => c.url.pathname === '/rest/v1/rpc/claim_outbox_for_commit'), 'the claim was asked');
    assertEquals(retry.calls.filter((c) => c.url.host === ERP_HOST && c.method === 'POST').length, 0, 'no ERP document was created');
    assertEquals(shared.paymentPosts, postsBefore, 'the bill received no second payment');
  });
});
