// AC-PHO-020/021 (#1532 S3): the SHIPPED erpnext-sweep handler emits one job_run per tick; a tick that
// cannot do its work is failed (never ok); no bound org is skipped (owner ruling, ADR-0094).
import "../_shared/testing/publicErpDns.ts"; // the wire test's ERP fetches must resolve without real DNS
import { assertEquals } from 'jsr:@std/assert@1';
let served: ((req: Request) => Promise<Response>) | undefined;
(Deno as unknown as { serve: (h: (req: Request) => Promise<Response>) => unknown }).serve = (h) => {
  served = h;
  return { finished: Promise.resolve() };
};
const { summarizeErpSweep, runErpSweepCycle, statementPublishAgeHoursLive } = await import('./index.ts');
const { withJobRun } = await import('../_shared/jobRun.ts');
const { beginServerRun } = await import('../_shared/serverTelemetry.ts');
const { SWEEP_TICK_MAX_DOCS, SWEEP_TICK_TIME_BUDGET_MS } = await import('./doctypePoll.ts');
type ErpSweepCycleDeps = Parameters<typeof runErpSweepCycle>[0];

const SECRET = 'synthetic-sweep-secret';
const tick = () => new Request('http://x', { method: 'POST', headers: { Authorization: `Bearer ${SECRET}` }, body: '{}' });

async function run(env: Record<string, string>, req: Request): Promise<{ res: Response; events: Record<string, any>[]; sent: Record<string, any>[] }> {
  const sent: Record<string, any>[] = []; // every outbound body: job_run + the OTLP log/trace exports
  const origFetch = globalThis.fetch;
  globalThis.fetch = ((_u: unknown, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    return Promise.resolve(new Response('{}'));
  }) as typeof fetch;
  const keys = ['ERPNEXT_SWEEP_SECRET', 'POSTHOG_PROJECT_KEY', ...Object.keys(env)];
  const prior = keys.map((k) => [k, Deno.env.get(k)] as const);
  Deno.env.set('POSTHOG_PROJECT_KEY', 'phc_t');
  for (const [k, v] of Object.entries(env)) Deno.env.set(k, v);
  try {
    const res = await served!(req);
    // `events` is computed AFTER the run so old assertions keep reading the job_run events only
    // (a run now also exports the OTLP log chain + span batch on the same mocked fetch).
    return { res, events: sent.filter((s) => s.event === 'job_run'), sent };
  } finally {
    globalThis.fetch = origFetch;
    for (const [k, v] of prior) v === undefined ? Deno.env.delete(k) : Deno.env.set(k, v);
  }
}

Deno.test('AC-PHO-021 real handler: missing configuration emits one failed job_run MISCONFIGURED, not ok', async () => {
  const { res, events } = await run({ ERPNEXT_SWEEP_SECRET: SECRET }, tick());
  assertEquals(res.status, 500);
  assertEquals(events.length, 1);
  assertEquals(events[0].event, 'job_run');
  assertEquals(events[0].properties.job, 'erpnext-sweep');
  assertEquals(events[0].properties.status, 'failed');
  assertEquals(events[0].properties.error_code, 'MISCONFIGURED');
});

Deno.test('AC-PHO-020 real handler: a 401 (wrong secret) is not a run and emits nothing', async () => {
  const bad = new Request('http://x', { method: 'POST', headers: { Authorization: 'Bearer wrong' }, body: '{}' });
  const { res, events } = await run({ ERPNEXT_SWEEP_SECRET: SECRET }, bad);
  assertEquals(res.status, 401);
  assertEquals(events.length, 0);
});

Deno.test('summarizeErpSweep: sums reconciled/applied, counts errors and orgs with errors', () => {
  const body = {
    ok: true, orgs: 3,
    perOrg: [
      { reconcile: { reconciled: 2, errors: [{ id: 'a', error: 'x' }] }, sweep: { applied: 4 }, errors: [] },
      { reconcile: null, errors: ['sweep:boom'] },
      { reconcile: { reconciled: 1, errors: [] }, sweep: { applied: 0 }, errors: [] },
    ],
  };
  assertEquals(summarizeErpSweep(body), {
    items: 7, orgCount: 3,
    extra: { recovered: 3, reconcile_errors: 1, org_error_count: 1, org_error_codes: 'sweep' },
  });
  // A tick with no errors carries no org_error_codes at all (existing summaries stay byte-for-byte).
  assertEquals(summarizeErpSweep({ ok: true, orgs: 1, perOrg: [{ reconcile: { reconciled: 0, errors: [] }, errors: [] }] })?.extra, {
    recovered: 0, reconcile_errors: 0, org_error_count: 0,
  });
});

const failing = (errors: string[]) => ({ reconcile: null, errors });

Deno.test('AC-PHO-022 summarizeErpSweep: every bound org erroring is failed ORG_SWEEP_FAILED, never ok', () => {
  const s = summarizeErpSweep({ ok: true, orgs: 2, perOrg: [failing(['sweep:ERP down']), failing(['statement-lock:x', 'ledger:y'])] });
  assertEquals(s?.failedCode, 'ORG_SWEEP_FAILED');
  assertEquals(s?.extra?.org_error_count, 2);
});

Deno.test('AC-PHO-022 summarizeErpSweep: a partial failure stays ok but org_error_count carries the count', () => {
  const s = summarizeErpSweep({ ok: true, orgs: 2, perOrg: [failing(['sweep:ERP down']), failing([])] });
  assertEquals(s?.failedCode, undefined);
  assertEquals(s?.extra?.org_error_count, 1);
});

Deno.test('AC-PHO-022 summarizeErpSweep: the routine statement-lock-held marker is not an error', () => {
  const s = summarizeErpSweep({ ok: true, orgs: 2, perOrg: [failing(['statement-lock-held']), failing(['statement-lock-held'])] });
  assertEquals(s?.failedCode, undefined);
  assertEquals(s?.extra?.org_error_count, 0);
  // ...but a real error alongside the marker still counts.
  const t = summarizeErpSweep({ ok: true, orgs: 1, perOrg: [failing(['statement-lock-held', 'sweep:boom'])] });
  assertEquals(t?.failedCode, 'ORG_SWEEP_FAILED');
});

Deno.test('AC-PHO-022 summarizeErpSweep: no per-org results is not "every org failed"', () => {
  assertEquals(summarizeErpSweep({ ok: true, orgs: 3, perOrg: [] })?.failedCode, undefined);
});

Deno.test('AC-PHO-022 through withJobRun: a cycle where every org errors emits job_run status=failed', async () => {
  const sent: Record<string, any>[] = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = ((_u: unknown, init: RequestInit) => { sent.push(JSON.parse(String(init.body))); return Promise.resolve(new Response('{}')); }) as typeof fetch;
  Deno.env.set('POSTHOG_PROJECT_KEY', 'phc_t');
  try {
    const h = withJobRun('erpnext-sweep', () => Response.json({ ok: true, orgs: 1, perOrg: [failing(['sweep:ERP down'])] }), { summarize: summarizeErpSweep });
    await h(tick());
  } finally {
    globalThis.fetch = origFetch;
    Deno.env.delete('POSTHOG_PROJECT_KEY');
  }
  assertEquals(sent.filter((s) => s.event === 'job_run').length, 1);
  const ev = sent.find((s) => s.event === 'job_run')!;
  assertEquals([ev.properties.status, ev.properties.error_code], ['failed', 'ORG_SWEEP_FAILED']);
});

Deno.test('summarizeErpSweep: zero bound orgs is skipped (standalone is legitimate), never failed', () => {
  assertEquals(summarizeErpSweep({ ok: true, orgs: 0, perOrg: [] }), {
    items: 0, orgCount: 0, skipped: true, extra: { recovered: 0, reconcile_errors: 0, org_error_count: 0 },
  });
});

Deno.test('summarizeErpSweep: a non-tick body (maintenance request) is not a run', () => {
  assertEquals(summarizeErpSweep({ ok: true, repaired: 3 }), null);
  assertEquals(summarizeErpSweep(null), null);
});

// ── Statement freshness on the job signal (#3307, spec server-telemetry.spec.md) ─────────────────

const withStatement = (statement: string, errors: string[] = [], statementPublishAgeHours?: number | null) => ({
  reconcile: null, statement, ran: true, errors, ...(statementPublishAgeHours === undefined ? {} : { statementPublishAgeHours }),
});

Deno.test('AC-SET-015 FAIL: a statement-failed full tick reports failed with the statement outcome, stable code and error tokens', () => {
  // The live diagnosis shape: one org, every pass clean except the native statement pass, which fails
  // with a stable code before opening a batch.
  const s = summarizeErpSweep({
    ok: true, orgs: 1,
    perOrg: [withStatement('failed', ['native-statement:native-stage-deadline'])],
  });
  assertEquals(s?.failedCode, 'ORG_SWEEP_FAILED');
  assertEquals(s?.extra?.statement_status, 'failed');
  assertEquals(s?.extra?.statement_error_code, 'native-stage-deadline');
  assertEquals(s?.extra?.org_error_codes, 'native-statement');
  // the free text can never ride along, whatever the error string holds
  const noisy = summarizeErpSweep({
    ok: true, orgs: 1,
    perOrg: [withStatement('failed', ['native-statement:native-context-unavailable', 'ledger:connect ECONNREFUSED erp.internal'])],
  });
  assertEquals(noisy?.extra?.org_error_codes, 'native-statement,ledger');
  assertEquals(JSON.stringify(noisy?.extra).includes('erp.internal'), false);
  assertEquals(JSON.stringify(noisy?.extra).includes('ECONNREFUSED'), false);
});

Deno.test('AC-SET-016 NO-RUN (owning test): the REAL money-only cycle body claims no statement outcome on the event', async () => {
  // The live wiring on a money-only tick: the statement deps ARE supplied (the cycle always gets
  // them) but the pass is not due (its own 0642 marker ran <55 min ago), so nothing statement-side
  // runs. The event must carry NO statement field: absence (the pass never ran) must stay
  // distinguishable from failure. This binds the SHIPPED cycle + summarizer + wrapper — the body is
  // the cycle's own output, never hand-built.
  let passRuns = 0;
  let freshnessReads = 0;
  const deps = cycleDeps({
    refreshNativeStatements: () => { passRuns += 1; return Promise.resolve({}); },
    isStatementPassDue: () => false,
    checkStatementFreshness: () => { freshnessReads += 1; return Promise.resolve(2); },
  });
  const cycle = await runErpSweepCycle(deps, undefined, 'money-only');
  assertEquals(passRuns, 0, 'a money-only tick must not run the statement pass');
  assertEquals(freshnessReads, 0, 'no statement pass, no freshness read');
  assertEquals(cycle.perOrg[0]?.errors.length, 0, 'the org is healthy');
  const ev = await eventFromBody({ ok: true, orgs: cycle.orgs, perOrg: cycle.perOrg });
  assertEquals(ev.statement_status, undefined);
  assertEquals(ev.statement_error_code, undefined);
  assertEquals(ev.statement_hours_since_publish, undefined);
});

Deno.test('AC-SET-016 the summarizer still tolerates a legacy body with no ran flag (claims nothing, byte-for-byte)', () => {
  const s = summarizeErpSweep({
    ok: true, orgs: 2,
    perOrg: [
      { reconcile: { reconciled: 1, errors: [] }, errors: [] },
      { reconcile: { reconciled: 0, errors: [] }, errors: [] },
    ],
  });
  assertEquals(s?.failedCode, undefined);
  assertEquals(s?.extra?.statement_status, undefined);
  assertEquals(s?.extra?.statement_error_code, undefined);
  assertEquals(s?.extra?.statement_hours_since_publish, undefined);
});

Deno.test('AC-SET-017 RECOVERY: a publishing tick clears the statement failure fields and carries a fresh age', () => {
  const s = summarizeErpSweep({
    ok: true, orgs: 1,
    perOrg: [withStatement('published', [], 2)],
  });
  assertEquals(s?.failedCode, undefined);
  assertEquals(s?.extra?.statement_status, 'published');
  assertEquals(s?.extra?.statement_error_code, undefined);
  assertEquals(s?.extra?.statement_hours_since_publish, 2);
  assertEquals(s?.extra?.org_error_codes, undefined);
});

Deno.test('AC-SET-017 the freshness age is the MAX across orgs; never-published orgs cannot fake a number', () => {
  const s = summarizeErpSweep({
    ok: true, orgs: 3,
    perOrg: [withStatement('published', [], 30), withStatement('published', [], 5), withStatement('skipped', [], null)],
  });
  assertEquals(s?.extra?.statement_hours_since_publish, 30);
  // an age of exactly 0 is still a number and must survive
  const fresh = summarizeErpSweep({ ok: true, orgs: 1, perOrg: [withStatement('published', [], 0)] });
  assertEquals(fresh?.extra?.statement_hours_since_publish, 0);
});

Deno.test('the aggregate statement status takes the WORST outcome across orgs', () => {
  const mixed = summarizeErpSweep({
    ok: true, orgs: 2,
    perOrg: [withStatement('published'), withStatement('failed', ['native-statement:native-batch-invalid-response'])],
  });
  assertEquals(mixed?.extra?.statement_status, 'failed');
  assertEquals(mixed?.extra?.statement_error_code, 'native-batch-invalid-response');
  const partial = summarizeErpSweep({ ok: true, orgs: 2, perOrg: [withStatement('published'), { reconcile: null, errors: [], statement: 'not-due' }] });
  assertEquals(partial?.extra?.statement_status, 'published');
});

// ── The live freshness read: durable operator action + the age the event carries ────────────────

/** Minimal per-org cycle fixture: the required passes answer clean, the rest arrives per test. */
function cycleDeps(over: Partial<ErpSweepCycleDeps> = {}): ErpSweepCycleDeps {
  return {
    listEmployingOrgs: () => Promise.resolve([{
      orgId: 'org-a', siteUrl: 'https://erp.example.test', secretRef: 'ref-a', company: 'Co',
      config: {}, ownedDomains: ['revenue'], versionMajor: 16,
    }]),
    claimStatementLock: () => Promise.resolve(true),
    reconcileOrgOutbox: () => Promise.resolve({ reconciled: 0, errors: [] }),
    sweepOrgDoctypes: () => Promise.resolve({ applied: 0 }),
    feedOrgLedgers: () => Promise.resolve({ gl: 0, ple: 0, glCaughtUp: true, pleCaughtUp: true }),
    refreshOrgAccounting: () => Promise.resolve({}),
    ...over,
  } as unknown as ErpSweepCycleDeps;
}

/** The shipped event path for a REAL cycle body: withJobRun + summarizeErpSweep on mocked fetch. */
async function eventFromBody(body: unknown): Promise<Record<string, unknown>> {
  const sent: Record<string, any>[] = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = ((_u: unknown, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    return Promise.resolve(new Response('{}'));
  }) as typeof fetch;
  Deno.env.set('POSTHOG_PROJECT_KEY', 'phc_t');
  try {
    const h = withJobRun('erpnext-sweep', () => Response.json(body), { summarize: summarizeErpSweep });
    await h(tick());
  } finally {
    globalThis.fetch = origFetch;
    Deno.env.delete('POSTHOG_PROJECT_KEY');
  }
  return sent.find((s) => s.event === 'job_run')!.properties as Record<string, unknown>;
}

/** Chainable fake covering the snapshot read and surfaceActionRequired's notifications/profiles path.
 *  Accepts one snapshot row (the old `{data}` shape) or a ROW LIST. Emulates the Postgres semantics
 *  the read relies on: `published_at` is nullable and DESC ordering puts NULLS FIRST, so a legacy
 *  NULL row wins unless the query itself carries the `not(published_at, is, null)` filter (S-2). */
interface FakeRow { data: unknown; error?: unknown }
function fakeClient(snapshot: FakeRow | Array<{ published_at: string | null }>, writes: string[] = []): unknown {
  const rows: Array<{ published_at: string | null }> = Array.isArray(snapshot)
    ? snapshot
    : [snapshot.data === null || snapshot.data === undefined ? { published_at: null } : (snapshot.data as { published_at: string | null })];
  let notNullFilter = false;
  const chain = () => {
    // deno-lint-ignore no-explicit-any
    const c: any = {
      eq: () => c,
      order: () => c,
      limit: () => c,
      select: () => c,
      contains: () => c,
      is: () => c,
      not: (col: string, op: string, v: unknown) => {
        if (col === 'published_at' && op === 'is' && v === null) notNullFilter = true;
        return c;
      },
      in: () => Promise.resolve({ data: [{ id: 'profile-1' }], error: null }),
      maybeSingle: () => {
        const pool = notNullFilter ? rows.filter((r) => r.published_at !== null) : rows;
        const newest = [...pool].sort((a, b) => {
          if (a.published_at === null) return -1; // NULLS FIRST on DESC
          if (b.published_at === null) return 1;
          return b.published_at.localeCompare(a.published_at);
        });
        return Promise.resolve({ data: newest[0] ?? null, error: null });
      },
      insert: (inserted: unknown) => { writes.push(`insert:${JSON.stringify(inserted)}`); return Promise.resolve({ data: null, error: null }); },
      update: () => Promise.resolve({ data: null, error: null }),
    };
    return c;
  };
  return {
    from: (table: string) => { writes.push(`from:${table}`); return chain(); },
    rpc: () => Promise.resolve({ data: null, error: null }),
  };
}

Deno.test('AC-SET-018 a stale publication (> 26 h) raises the deduped operator action and reports the age', async () => {
  const writes: string[] = [];
  const stale = new Date(Date.now() - 30 * 3_600_000).toISOString();
  const age = await statementPublishAgeHoursLive(fakeClient({ data: { published_at: stale } }, writes) as never, 'org-1');
  assertEquals(age, 30);
  const inserts = writes.filter((w) => w.startsWith('insert:'));
  assertEquals(inserts.length, 1, 'exactly one notifications insert (deduped by surfaceActionRequired)');
  assertEquals(inserts[0].includes('erp-statements-not-publishing'), true);
});

Deno.test('AC-SET-018 an org that NEVER published raises the action and reports no number', async () => {
  const writes: string[] = [];
  const age = await statementPublishAgeHoursLive(fakeClient({ data: null }, writes) as never, 'org-1');
  assertEquals(age, null);
  assertEquals(writes.filter((w) => w.startsWith('insert:')).length, 1);
});

Deno.test('AC-SET-017 a fresh publication (recovery) raises nothing and reports the small age', async () => {
  const writes: string[] = [];
  const fresh = new Date(Date.now() - 2 * 3_600_000).toISOString();
  const age = await statementPublishAgeHoursLive(fakeClient({ data: { published_at: fresh } }, writes) as never, 'org-1');
  assertEquals(age, 2);
  assertEquals(writes.filter((w) => w.startsWith('insert:')).length, 0);
});

Deno.test('AC-SET-017 recovery: after a stale tick raised the action, a publishing tick raises no new one and reports the fresh age', async () => {
  const writes: string[] = [];
  const stale = new Date(Date.now() - 30 * 3_600_000).toISOString();
  const age1 = await statementPublishAgeHoursLive(fakeClient([{ published_at: stale }], writes) as never, 'org-1');
  assertEquals(age1, 30);
  assertEquals(writes.filter((w) => w.startsWith('insert:')).length, 1, 'the stale tick raises the action once');
  // the statement publishes; the next tick's read sees the fresh publication
  const fresh = new Date(Date.now() - 2 * 3_600_000).toISOString();
  const age2 = await statementPublishAgeHoursLive(fakeClient([{ published_at: fresh }], writes) as never, 'org-1');
  assertEquals(age2, 2);
  assertEquals(writes.filter((w) => w.startsWith('insert:')).length, 1, 'a publishing tick raises no new action (the raised one stays for its reader)');
});

Deno.test('S-2 a legacy NULL published_at row beside a healthy publication reads the NEWEST publication, not never-published', async () => {
  // An org that changed its bound ERP company keeps its pre-0685 NULL rows forever; Postgres orders
  // NULLS FIRST on DESC, so an org-wide newest-read without the not-null filter reports "never
  // published" and raises a false sticky operator action.
  const writes: string[] = [];
  const legacyNull = { published_at: null };
  const healthy = { published_at: new Date(Date.now() - 2 * 3_600_000).toISOString() };
  const age = await statementPublishAgeHoursLive(fakeClient([legacyNull, healthy], writes) as never, 'org-1');
  assertEquals(age, 2, 'the healthy publication wins the read, not the NULL row');
  assertEquals(writes.filter((w) => w.startsWith('insert:')).length, 0, 'no false stale action');
});

Deno.test('S-3 an org with financial statements switched off runs no freshness read and raises no stale action', async () => {
  // Exactly the live wiring's feature-off shape: refreshNativeStatements supplied, returns {} for a
  // switched-off module (0534); the marker may be due (a never-run pass) — the freshness check is
  // still none of its business.
  let freshnessReads = 0;
  const deps = cycleDeps({
    refreshNativeStatements: () => Promise.resolve({}),
    isStatementPassDue: () => true,
    checkStatementFreshness: () => { freshnessReads += 1; return Promise.resolve(30); },
  });
  const cycle = await runErpSweepCycle(deps, undefined, 'full');
  assertEquals(freshnessReads, 0, 'a switched-off module never reads publish freshness');
  assertEquals(cycle.perOrg[0]?.statementPublishAgeHours, undefined, 'no age, no action path');
  const ev = await eventFromBody({ ok: true, orgs: cycle.orgs, perOrg: cycle.perOrg });
  assertEquals(ev.statement_status, undefined, 'the tick ran no pass, so no statement outcome is claimed');
  assertEquals(ev.org_error_count, 0, 'the disabled module is not an org error');
});

Deno.test('Q-4 a failing freshness READ is a warning token, never an org error or a failed tick', async () => {
  // Summarizer level: the token rides org_error_codes but flips no count.
  const s = summarizeErpSweep({
    ok: true, orgs: 1,
    perOrg: [{ reconcile: { reconciled: 0, errors: [] }, errors: ['statement-freshness:publish-age-read-failed'] }],
  });
  assertEquals(s?.failedCode, undefined, 'a read failure is not ORG_SWEEP_FAILED');
  assertEquals(s?.extra?.org_error_count, 0);
  assertEquals(s?.extra?.org_error_codes, 'statement-freshness', 'the warning token stays visible');
  // Cycle level through the shipped wrapper: a pass that ran + a read that throws keeps the tick ok.
  const deps = cycleDeps({
    refreshNativeStatements: () => Promise.resolve({ status: 'published' }),
    markStatementPassDone: () => Promise.resolve(),
    checkStatementFreshness: () => Promise.reject(new Error('publish-age-read-failed')),
  });
  const cycle = await runErpSweepCycle(deps, undefined, 'full');
  assertEquals(cycle.perOrg[0]?.errors.some((e) => e.startsWith('statement-freshness:')), true, 'the failure is recorded');
  const ev = await eventFromBody({ ok: true, orgs: cycle.orgs, perOrg: cycle.perOrg });
  assertEquals(ev.status, 'ok', 'a telemetry read failure never fails the tick');
  assertEquals(ev.org_error_count, 0);
});

Deno.test('AC-SET-011 wire: a recovery transition through the REAL sweep wiring lands a money.push span on the run trace', async () => {
  // Review S-5: AC-SET-011's witness anchors moneyOutboxDeps only; the sweep→deps links above it
  // (the served wiring handing `runTrace` to buildReconcileDepsLive, and the forwarding into
  // createDbMoneyOutboxDeps) were untested. Drive the REAL wiring through ONE deterministic
  // transition: a failed row's recovery probe refuses → the row is HELD → one money.push span + one
  // ERROR log on THIS run's trace. Dropping the trace argument anywhere on that wire ⇒ red.
  const trace = beginServerRun({ fn: 'erpnext-sweep', job: 'erpnext-sweep' });
  const ORG = '00000000-0000-4000-8000-0000000000aa';
  const ACTOR = '00000000-0000-4000-8000-0000000000a1';
  const RECORD = '00000000-0000-4000-8000-0000000000c1';
  const binding = {
    orgId: ORG, siteUrl: 'https://erp.example.test', secretRef: 'org-erpnext', company: 'Wire Co',
    config: {}, ownedDomains: ['revenue'], versionMajor: 16,
  };
  const rawRow = {
    id: 'ob-1', org_id: ORG, domain: 'revenue', pmo_record_id: RECORD, idempotency_key: 'wire-key-1',
    state: 'failed', external_record_id: null, canonical: null, claim_generation: 7,
    payload_digest: null, attempt_count: 1, actor_user_id: ACTOR,
    payload: { erp_doc_kind: 'sales-invoice', id: RECORD, project_id: RECORD }, operation: 'create',
  };
  const empty = { data: [], error: null };
  // deno-lint-ignore no-explicit-any
  const chain = (): any => {
    // deno-lint-ignore no-explicit-any
    const c: any = {
      select: () => c, eq: () => c, in: () => c, is: () => c, not: () => c, contains: () => c,
      insert: () => c, update: () => c, upsert: () => c, limit: () => Promise.resolve(empty),
      maybeSingle: () => Promise.resolve({ data: null, error: null }),
      single: () => Promise.resolve({ data: null, error: null }),
      then: (resolve: (v: unknown) => void) => resolve(empty),
    };
    return c;
  };
  const rpcAnswers: Record<string, unknown[]> = {
    read_vault_secret: ['vault-key:vault-secret'],
    domain_owned_by_tier: [true],
    actor_authorization_state: [{ role: 'Finance', active: true }],
    billing_officer_key_held: [false],
    claim_outbox_for_commit: [{ ...rawRow, state: 'committing', claim_generation: 8, attempt_count: 2 }],
    mark_outbox_held: [1],
  };
  const db = {
    from: (table: string) => {
      // deno-lint-ignore no-explicit-any
      const b: any = chain();
      if (table === 'external_command_outbox') {
        // (a) buildReconcileDepsLive's re-read of the row; (b) dispatch's readOutbox by 4-tuple.
        b.maybeSingle = () => Promise.resolve({ data: rawRow, error: null });
      }
      if (table === 'external_org_bindings') {
        b.maybeSingle = () => Promise.resolve({
          data: { secret_ref: binding.secretRef, site_url: binding.siteUrl, version_major: 16, activated_at: '2026-01-01T00:00:00.000Z', config: { company: binding.company } }, error: null,
        });
      }
      return b;
    },
    rpc: (fn: string) => Promise.resolve({ data: rpcAnswers[fn]?.shift() ?? null, error: null }),
  } as unknown as Parameters<typeof buildErpSweepCycleDeps>[0]['serviceClient'];
  const { createErpAuthPairCache } = await import('../_shared/erpAuthPair.ts');
  const { buildErpSweepCycleDeps } = await import('./index.ts');
  // The candidate as `reconcileOrgOutbox` receives it (dispatch's OutboxRow projection).
  const candidate = {
    id: 'ob-1', domain: 'revenue', pmoRecordId: RECORD, idempotencyKey: 'wire-key-1',
    state: 'failed' as const, externalRecordId: null, canonical: null, claimGeneration: 7, payloadDigest: null,
  };
  const sent: string[] = [];
  const origFetch = globalThis.fetch;
  const origEnv = Deno.env.get('POSTHOG_PROJECT_KEY');
  Deno.env.set('POSTHOG_PROJECT_KEY', 'phc_t');
  globalThis.fetch = ((input: unknown, init?: RequestInit) => {
    const url = String(input);
    const body = String((init as RequestInit | undefined)?.body ?? '');
    sent.push(body || url);
    if (url.includes('filters=') && url.includes('wire-key-1')) {
      // the recovery probe (the anchor filter carries the idempotency key): a deterministic,
      // NON-retryable ERP answer (HTTP 422 → the client classifies `commit-rejected`) → the row is HELD
      return Promise.resolve(new Response(JSON.stringify({ exc_type: 'ValidationError', exc: 'synthetic probe refusal' }), { status: 422, headers: { 'content-type': 'application/json' } }));
    }
    return Promise.resolve(new Response(JSON.stringify({ data: [] }), { status: 200, headers: { 'content-type': 'application/json' } }));
  }) as typeof fetch;
  try {
    const deps = buildErpSweepCycleDeps({
      serviceClient: db,
      erpAuth: createErpAuthPairCache(),
      tickBudget: { tickStartMs: Date.now(), tickMaxDocs: SWEEP_TICK_MAX_DOCS, tickTimeBudgetMs: SWEEP_TICK_TIME_BUDGET_MS },
      forceFull: true,
      handlerEntryMs: Date.now(),
      runTrace: trace,
      listCandidates: () => Promise.resolve([candidate]),
    });
    const reconcile = await deps.reconcileOrgOutbox(binding as never);
    assertEquals(reconcile.reconciled, 0, 'the probe refusal holds the row (no reconcile)');
    assertEquals(reconcile.errors.length, 1, 'exactly one per-candidate error');
    assertEquals(reconcile.errors[0].error.includes('recovery probe failed deterministically'), true, `the hold is recorded: ${JSON.stringify(reconcile.errors)}`);
    await trace.flush();
    const spanBodies = sent.map((b) => { try { return JSON.parse(b); } catch { return null; } }).filter((b) => b?.resourceSpans);
    const spans = spanBodies.flatMap((b) => b.resourceSpans.flatMap((rs: any) => rs.scopeSpans).flatMap((ss: any) => ss.spans));
    const moneySpans = spans.filter((s: any) => s.name === 'money.push' && s.traceId === trace.runId);
    assertEquals(moneySpans.length, 1, `exactly one money.push span on the run trace, got ${JSON.stringify(spans.map((s: any) => [s.name, s.traceId]))}`);
    const attrs = Object.fromEntries(moneySpans[0].attributes.map((a: any) => [a.key, a.value.stringValue]));
    assertEquals(attrs.outcome, 'held');
    assertEquals(attrs.org_id, ORG);
    assertEquals(attrs.outbox_id, 'ob-1');
    const logBodies = sent.map((b) => { try { return JSON.parse(b); } catch { return null; } }).filter((b) => b?.resourceLogs);
    const records = logBodies.flatMap((b) => b.resourceLogs.flatMap((rl: any) => rl.scopeLogs).flatMap((sl: any) => sl.logRecords));
    const errorPush = records.filter((r: any) => r.body?.stringValue === 'money.push' && r.traceId === trace.runId && r.severityText === 'ERROR');
    assertEquals(errorPush.length, 1, 'the non-confirmed transition carries its ERROR money.push log');
  } finally {
    globalThis.fetch = origFetch;
    origEnv === undefined ? Deno.env.delete('POSTHOG_PROJECT_KEY') : Deno.env.set('POSTHOG_PROJECT_KEY', origEnv);
  }
});
