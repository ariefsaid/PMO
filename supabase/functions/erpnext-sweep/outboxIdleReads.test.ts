// Finding: an idle accounting sync read the outbox waiting list up to 5 times per organisation per run (once per
// recovery pass) and the not-yet-due retry list 4 times. One read of each now decides that nothing waits, and the
// passes that follow reuse the answer. Any pass that does work, fails, or finds a waiting row puts every later pass
// back on its own fresh read, so no pass ever acts on a stale list.
// Verify: cd supabase/functions/erpnext-sweep && deno test outboxIdleReads.test.ts --config deno.json --allow-env --allow-net --allow-read

import "../_shared/testing/publicErpDns.ts";
(Deno as unknown as { serve: (...a: unknown[]) => unknown }).serve = () => ({ finished: Promise.resolve() });
const { buildErpSweepCycleDeps, runErpSweepCycle } = await import('./index.ts');
const { listCandidatesLive } = await import('./sweepShared.ts');
import type { SupabaseClient } from '@supabase/supabase-js';

function assertEquals(actual: unknown, expected: unknown, msg = ''): void {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${msg}\nexpected ${e}\n     got ${a}`);
}

const ORG = {
  orgId: '00000000-0000-4000-8000-000000003733', bindingId: '00000000-0000-4000-8000-000000003734',
  siteUrl: 'https://erp.example.test', secretRef: 'ref', company: 'Example Co', config: {},
  versionMajor: 15, activatedAt: '2026-07-01T00:00:00Z', ownedDomains: ['timesheets', 'expenses'],
};

/** A service client that answers every table read with no rows and counts the outbox list reads. */
function fakeClient(candidates: unknown[] = []) {
  const rpcs: string[] = [];
  const chain = (): unknown => new Proxy({}, {
    get: (_t, prop) => prop === 'then'
      ? (resolve: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(resolve)
      : prop === 'maybeSingle' ? () => Promise.resolve({ data: null, error: null }) : () => chain(),
  });
  const client = {
    from: () => chain(),
    rpc: (name: string) => {
      rpcs.push(name);
      return Promise.resolve({ data: name === 'outbox_reconcile_candidates' ? candidates : [], error: null });
    },
  } as unknown as SupabaseClient;
  return { client, count: (name: string) => rpcs.filter((r) => r === name).length };
}

async function run(client: SupabaseClient, over: Record<string, unknown> = {}) {
  const built = buildErpSweepCycleDeps({
    serviceClient: client, erpAuth: new Map() as never, forceFull: false, handlerEntryMs: Date.now(),
    tickBudget: { tickStartMs: Date.now(), tickMaxDocs: 10, tickTimeBudgetMs: 60_000 },
    listCandidates: listCandidatesLive(client),
  } as never);
  const deps = {
    listEmployingOrgs: async () => [{ ...ORG }],
    reconcileOrgOutbox: built.reconcileOrgOutbox,
    reconcileOrgBudgetPushes: built.reconcileOrgBudgetPushes,
    reconcileOrgTimesheetPushes: built.reconcileOrgTimesheetPushes,
    reconcileOrgExpensePostings: built.reconcileOrgExpensePostings,
    reconcileOrgImprestPostings: built.reconcileOrgImprestPostings,
    sweepOrgDoctypes: async () => ({ applied: 0 }),
    refreshOrgAccounting: async () => ({}),
    ...over,
  };
  return await runErpSweepCycle(deps as never, undefined, 'money-only');
}

Deno.test('an idle run reads the waiting list once and the retry list once, however many passes follow', async () => {
  const { client, count } = fakeClient();
  const result = await run(client);
  assertEquals(result.perOrg[0].errors, []);
  assertEquals(count('outbox_reconcile_candidates'), 1, 'waiting list reads');
  assertEquals(count('outbox_retry_pending'), 1, 'retry list reads');
});

Deno.test('a pass that did work puts the passes after it back on a fresh read', async () => {
  const { client, count } = fakeClient();
  await run(client, { reconcileOrgBudgetPushes: async () => ({ driven: 1 }) });
  // The first read (1), then one fresh read for the timesheet pass: its answer is reused by the expense and imprest passes.
  assertEquals(count('outbox_reconcile_candidates'), 2, 'waiting list reads after work');
  assertEquals(count('outbox_retry_pending'), 1, 'retry list reads after work');
});

Deno.test('a pass that failed puts the passes after it back on a fresh read', async () => {
  const { client, count } = fakeClient();
  await run(client, { reconcileOrgTimesheetPushes: async () => { throw new Error('boom'); } });
  // The first read (1), then one fresh read for the expense pass: its answer is reused by the imprest pass.
  assertEquals(count('outbox_reconcile_candidates'), 2, 'waiting list reads after a throw');
});

Deno.test('a waiting row means every pass reads for itself, as before', async () => {
  const waiting = [{ id: 'o-1', domain: 'expenses', pmo_record_id: 'x', idempotency_key: 'k', state: 'failed', attempt_count: 1 }];
  const { client, count } = fakeClient(waiting);
  await run(client);
  assertEquals(count('outbox_reconcile_candidates'), 5, 'waiting list reads with work waiting');
});
