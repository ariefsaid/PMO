// AC-PHO-020/021 (#1532 S3): the SHIPPED erpnext-sweep handler emits one job_run per tick; a tick that
// cannot do its work is failed (never ok); no bound org is skipped (owner ruling, ADR-0094).
import { assertEquals } from 'jsr:@std/assert@1';
let served: ((req: Request) => Promise<Response>) | undefined;
(Deno as unknown as { serve: (h: (req: Request) => Promise<Response>) => unknown }).serve = (h) => {
  served = h;
  return { finished: Promise.resolve() };
};
const { summarizeErpSweep } = await import('./index.ts');
const { withJobRun } = await import('../_shared/jobRun.ts');
const { statementPublishAgeHoursLive } = await import('./index.ts');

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
  reconcile: null, statement, errors, ...(statementPublishAgeHours === undefined ? {} : { statementPublishAgeHours }),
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

Deno.test('AC-SET-016 NO-RUN: a money-only tick ran no statement pass, so no statement fields exist to misread', () => {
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

interface FakeRow { data: unknown; error?: unknown }
/** Chainable fake covering just the snapshot read and surfaceActionRequired's notifications/profiles path. */
function fakeClient(snapshot: FakeRow, writes: string[] = []): unknown {
  const chain = () => {
    // deno-lint-ignore no-explicit-any
    const c: any = {
      eq: () => c,
      order: () => c,
      limit: () => c,
      select: () => c,
      contains: () => c,
      is: () => c,
      in: () => Promise.resolve({ data: [{ id: 'profile-1' }], error: null }),
      maybeSingle: () => Promise.resolve({ data: snapshot.data, error: snapshot.error ?? null }),
      insert: (rows: unknown) => { writes.push(`insert:${JSON.stringify(rows)}`); return Promise.resolve({ data: null, error: null }); },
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
  assertEquals(writes.filter((w) => w.startsWith('insert:notifications')).length, 0);
});
