/**
 * 2895 (OD-SCOPE-3 amendment): through the accounting-system dispatch a Billing Officer key holder sends no finance
 * command except raising a customer invoice; non-finance kinds (own hours, master data, purchasing paperwork, equipment,
 * stock, tasks) pass to their ordinary gates; an unknown kind is refused (fail closed). Drives the SHIPPED served handler (index.ts via the Deno.serve stub) with
 * `globalThis.fetch` mocked: the held-key question goes to the database with the CALLER's token, a holder is refused 403
 * before any outbox or ERP call, a read error refuses too, and a person with no key goes on to the ordinary gates. The replay
 * re-check (sweep) asks the same question for the stored actor.
 */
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
} from '../_shared/testing/edgeTestKit.ts';
import { installErpCredentials } from './bfyServedFixture.ts';
import { checkOutboxReplayAuthorization } from './authGuard.ts';
import { BILLING_OFFICER_REFUSAL } from './billingOfficerGuard.ts';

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
const USER_ID = '22222222-2222-4222-8222-222222222222';
const RECORD = '66666666-6666-4666-8666-666666666601';
const KEY = '88888888-8888-4888-8888-888888888801';

type Held = 'yes' | 'no' | 'error';

async function dispatch(held: Held, command: Record<string, unknown>) {
  const jwt = await auth.mintJwt({ sub: USER_ID });
  return await withFetchMock([
    supabaseSelect('profiles', () => jsonResponse({ org_id: ORG_ID }, { headers: { 'content-type': 'application/vnd.pgrst.object+json' } })),
    supabaseRpc('actor_holds_job_role', () => held === 'error'
      ? jsonResponse({ message: 'boom' }, { status: 500 })
      : jsonResponse(held === 'yes')),
    // Anything after the 2895 gate is out of scope here: answer "unmocked" so a key-less caller stops at the next gate.
    { label: 'later gates', response: () => jsonResponse({ message: 'unmocked' }, { status: 404 }) },
  ], async ({ calls }) => {
    const res = await servedHandler!(new Request('http://edge.test/adapter-dispatch', {
      method: 'POST',
      headers: { authorization: `Bearer ${jwt}`, 'content-type': 'application/json' },
      body: JSON.stringify({ idempotencyKey: KEY, ...command }),
    }));
    return { status: res.status, body: await res.text(), calls, jwt };
  });
}

const asked = (calls: FetchCall[]) => calls.filter((c) => c.url.pathname === '/rest/v1/rpc/actor_holds_job_role');
const wrote = (calls: FetchCall[]) => calls.filter((c) =>
  (c.url.pathname === '/rest/v1/external_command_outbox' && c.method !== 'GET') || !c.url.pathname.startsWith('/rest/v1/'));

const REFUSED: Array<[string, Record<string, unknown>]> = [
  ['a supplier payment', { domain: 'procurement', operation: 'create', record: { id: RECORD, procurementId: RECORD, invoiceId: RECORD, paid_amount: 1, date: '2026-11-30', erp_doc_kind: 'payment' } }],
  ['a customer receipt', { domain: 'revenue', operation: 'create', record: { id: RECORD, salesInvoiceId: RECORD, erp_doc_kind: 'incoming-payment' } }],
  ['a customer receipt cancel', { domain: 'revenue', operation: 'transition', record: { id: RECORD, erp_doc_kind: 'incoming-payment', verb: 'cancel', externalRecordId: 'ACC-PAY-1' } }],
  ['an invoice cancel', { domain: 'revenue', operation: 'transition', record: { id: RECORD, erp_doc_kind: 'sales-invoice', verb: 'cancel', externalRecordId: 'ACC-SINV-1' } }],
  ['an invoice amend', { domain: 'revenue', operation: 'transition', record: { id: RECORD, erp_doc_kind: 'sales-invoice', verb: 'amend', externalRecordId: 'ACC-SINV-1' } }],
  ['an update of a sent invoice', { domain: 'revenue', operation: 'update', record: { id: RECORD, erp_doc_kind: 'sales-invoice', externalRecordId: 'ACC-SINV-1' } }],
  ['an invoice submit', { domain: 'revenue', operation: 'transition', record: { id: RECORD, erp_doc_kind: 'sales-invoice', verb: 'submit', externalRecordId: 'ACC-SINV-1' } }],
  ['a supplier bill cancel', { domain: 'procurement', operation: 'transition', record: { id: RECORD, procurementId: RECORD, erp_doc_kind: 'purchase-invoice', verb: 'cancel', externalRecordId: 'ACC-PINV-1' } }],
  ['a supplier bill amend', { domain: 'procurement', operation: 'transition', record: { id: RECORD, procurementId: RECORD, erp_doc_kind: 'purchase-invoice', verb: 'amend', externalRecordId: 'ACC-PINV-1' } }],
  ['an update of a sent supplier bill', { domain: 'procurement', operation: 'update', record: { id: RECORD, procurementId: RECORD, erp_doc_kind: 'purchase-invoice', externalRecordId: 'ACC-PINV-1' } }],
  ['a journal post', { domain: 'accounting', operation: 'create', record: { id: RECORD, erp_doc_kind: 'manual-journal' } }],
  ['a supplier bill create', { domain: 'procurement', operation: 'create', record: { id: RECORD, procurementId: RECORD, erp_doc_kind: 'purchase-invoice' } }],
  ['an expense posting', { domain: 'expenses', operation: 'create', record: { id: RECORD, erp_doc_kind: 'expense-payment' } }],
  ['a site cash transfer', { domain: 'expenses', operation: 'create', record: { id: RECORD, erp_doc_kind: 'imprest-transfer' } }],
  ['a budget push', { domain: 'budget', operation: 'create', record: { id: RECORD, erp_doc_kind: 'budget' } }],
  ['a kind the allowlist has never heard of', { domain: 'revenue', operation: 'create', record: { id: RECORD, erp_doc_kind: 'credit-note' } }],
  ['a non-finance kind sent under another domain', { domain: 'revenue', operation: 'create', record: { id: RECORD, erp_doc_kind: 'customer' } }],
];

const OTHER_USER = '33333333-3333-4333-8333-333333333333';
/** Non-finance classes pass this gate to their ordinary gates (the next gate here answers the catch-all mock). */
const PASSES: Array<[string, Record<string, unknown>]> = [
  ['raising a customer invoice', { domain: 'revenue', operation: 'create', record: { id: RECORD, erp_doc_kind: 'sales-invoice' } }],
  ['their own timesheet', { domain: 'timesheets', operation: 'create', record: { id: RECORD, erp_doc_kind: 'timesheet', employeeUserId: USER_ID } }],
  ["another person's timesheet (its approval gate decides)", { domain: 'timesheets', operation: 'create', record: { id: RECORD, erp_doc_kind: 'timesheet', employeeUserId: OTHER_USER } }],
  ['a customer', { domain: 'companies', operation: 'create', record: { id: RECORD, erp_doc_kind: 'customer', name: 'C' } }],
  ['a contact', { domain: 'companies', operation: 'create', record: { id: RECORD, erp_doc_kind: 'contact' } }],
  ['a supplier', { domain: 'companies', operation: 'update', record: { id: RECORD, erp_doc_kind: 'supplier' } }],
  ['a purchase order', { domain: 'procurement', operation: 'create', record: { id: RECORD, procurementId: RECORD, erp_doc_kind: 'purchase-order' } }],
  ['a goods receipt', { domain: 'procurement', operation: 'create', record: { id: RECORD, procurementId: RECORD, erp_doc_kind: 'goods-receipt' } }],
  ['an equipment register', { domain: 'equipment', operation: 'create', record: { id: RECORD, erp_doc_kind: 'register-equipment' } }],
  ['a task', { domain: 'tasks', operation: 'create', record: { id: RECORD } }],
];

describe('2895 through the accounting-system dispatch a Billing Officer sends no finance command except raising a customer invoice', () => {
  for (const [what, command] of REFUSED) {
    it(`AC-BO-027 ${what}: a key holder is refused 403 before any outbox or ERP call, asked with the caller's own token`, async () => {
      const r = await dispatch('yes', command);
      assertEquals(r.status, 403, r.body);
      assert(r.body.includes(BILLING_OFFICER_REFUSAL), r.body);
      assertEquals(asked(r.calls).length, 1);
      assertEquals(asked(r.calls)[0].headers.get('authorization'), `Bearer ${r.jwt}`, 'asked under the caller JWT, not the service role');
      assertEquals(wrote(r.calls).length, 0, 'nothing written');
    });

    it(`AC-BO-027 ${what}: a read error refuses (fail closed)`, async () => {
      const r = await dispatch('error', command);
      assertEquals(r.status, 403, r.body);
      assert(r.body.includes(BILLING_OFFICER_REFUSAL), r.body);
      assertEquals(wrote(r.calls).length, 0, 'nothing written');
    });

    it(`AC-BO-027 ${what}: a person with no key is not refused by this gate`, async () => {
      const r = await dispatch('no', command);
      assertEquals(asked(r.calls).length, 1);
      assert(!r.body.includes(BILLING_OFFICER_REFUSAL), r.body);
    });
  }

  for (const [what, command] of PASSES) {
    it(`AC-BO-027 ${what}: a key holder is not asked and not refused by this gate (its ordinary gates decide)`, async () => {
      const r = await dispatch('yes', command);
      assertEquals(asked(r.calls).length, 0, r.body);
      assert(!r.body.includes(BILLING_OFFICER_REFUSAL), r.body);
    });
  }

  it('AC-BO-027 replay: a stored command off the allowlist by a key holder is not replayed; a read error refuses; no key goes on; a raise is not asked', async () => {
    const candidate = { id: 'o1', state: 'pending', domain: 'procurement', operation: 'create', pmoRecordId: RECORD, actorUserId: USER_ID,
      payload: { erp_doc_kind: 'payment' } };
    const client = (answer: Held) => ({
      rpc: (fn: string, args: Record<string, unknown>) => {
        if (fn === 'billing_officer_key_held') {
          assertEquals(args.p_user, USER_ID);
          return Promise.resolve(answer === 'error' ? { data: null, error: { message: 'boom' } } : { data: answer === 'yes', error: null });
        }
        if (fn === 'actor_authorization_state') return Promise.resolve({ data: { role: 'Finance', active: true }, error: null });
        return Promise.resolve({ data: true, error: null });
      },
    });
    const held = await checkOutboxReplayAuthorization(client('yes') as never, ORG_ID, candidate);
    assertEquals(held.ok, false);
    assert(held.message.includes(BILLING_OFFICER_REFUSAL), held.message);
    assertEquals((await checkOutboxReplayAuthorization(client('error') as never, ORG_ID, candidate)).ok, false);
    const none = await checkOutboxReplayAuthorization(client('no') as never, ORG_ID, candidate);
    assert(!none.message.includes(BILLING_OFFICER_REFUSAL), none.message);
    const amend = await checkOutboxReplayAuthorization(client('yes') as never, ORG_ID, { ...candidate, domain: 'revenue', operation: 'transition', payload: { erp_doc_kind: 'sales-invoice', verb: 'amend' } });
    assertEquals(amend.ok, false);
    const raise = await checkOutboxReplayAuthorization(client('yes') as never, ORG_ID, { ...candidate, domain: 'revenue', operation: 'create', payload: { erp_doc_kind: 'sales-invoice' } });
    assert(!raise.message.includes(BILLING_OFFICER_REFUSAL), raise.message);
    const hours = await checkOutboxReplayAuthorization(client('yes') as never, ORG_ID, { ...candidate, domain: 'timesheets', operation: 'create', payload: { erp_doc_kind: 'timesheet' } });
    assert(!hours.message.includes(BILLING_OFFICER_REFUSAL), hours.message);
    const posting = await checkOutboxReplayAuthorization(client('yes') as never, ORG_ID, { ...candidate, domain: 'expenses', operation: 'create', payload: { erp_doc_kind: 'expense-payment' } });
    assertEquals(posting.ok, false);
  });
});
