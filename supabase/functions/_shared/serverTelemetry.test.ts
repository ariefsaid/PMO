import { assert, assertMatch, assertRejects } from 'jsr:@std/assert@1';
import { assertEquals } from '@std/assert';
import { beginServerRun, OTLP_LOGS_PATH, OTLP_TRACES_PATH, sampledIn, SERVER_TELEMETRY_ALLOWLIST } from './serverTelemetry.ts';

// deno-lint-ignore no-explicit-any
type Sent = Record<string, any>;

function capture(opts: { reject?: boolean; throwSync?: boolean; hang?: boolean } = {}) {
  const sent: Sent[] = [];
  const orig = globalThis.fetch;
  globalThis.fetch = ((_u: unknown, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    if (opts.throwSync) throw new Error('sync boom');
    if (opts.reject) return Promise.reject(new Error('down'));
    if (opts.hang) {
      // A hung host that still honours the caller's abort (as a real fetch does): the deadline fires.
      return new Promise((_resolve, reject) => {
        init.signal!.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')));
      });
    }
    return Promise.resolve(new Response('{}'));
  }) as typeof fetch;
  return { sent, restore: () => { globalThis.fetch = orig; } };
}

async function withKey(fn: (c: ReturnType<typeof capture>) => Promise<void>, opts: Parameters<typeof capture>[0] = {}) {
  Deno.env.set('POSTHOG_PROJECT_KEY', 'phc_t');
  const c = capture(opts);
  try { await fn(c); } finally { c.restore(); Deno.env.delete('POSTHOG_PROJECT_KEY'); }
}

const HEX32 = /^[0-9a-f]{32}$/;
const HEX16 = /^[0-9a-f]{16}$/;
const attr = (o: Sent, key: string): Sent | undefined => o.attributes?.find((a: Sent) => a.key === key);

Deno.test('AC-SET-005 a successful run buffers a correlated chain: job.start + job.finish share the trace id, root span present', () => withKey(async (c) => {
  const t = beginServerRun({ fn: 'odoo-sweep', job: 'odoo-sweep', strict: true });
  t.finish({ status: 'ok' }, { job: 'odoo-sweep', items_processed: 3, duration_ms: 12 });
  await t.flush();
  assertEquals(c.sent.length, 2);
  const logsReq = c.sent.find((s) => s.resourceLogs)!;
  const tracesReq = c.sent.find((s) => s.resourceSpans)!;
  const records = logsReq.resourceLogs[0].scopeLogs[0].logRecords;
  assertEquals(records.map((r: Sent) => r.body.stringValue), ['job.start', 'job.finish']);
  assertEquals(new Set(records.map((r: Sent) => r.traceId)).size, 1);
  assertMatch(records[0].traceId, HEX32);
  assertEquals(t.runId, records[0].traceId, 'the run id IS the trace id (one id everywhere)');
  assertEquals(records[0].severityText, 'INFO');
  assertEquals(records[1].severityText, 'INFO');
  const spans = tracesReq.resourceSpans[0].scopeSpans[0].spans;
  assertEquals(spans.length, 1);
  assertEquals(spans[0].traceId, t.runId);
  assertEquals(spans[0].name, 'job.odoo-sweep');
  assertMatch(spans[0].spanId, HEX16);
  assertEquals(spans[0].parentSpanId, undefined, 'the run root has no parent');
  assertEquals(spans[0].status, undefined, 'an ok span is UNSET, not ERROR');
  assertEquals(attr(spans[0], 'items_processed')!.value.intValue, '3');
  // int64 fields are decimal strings (proto3 JSON mapping), never floats
  assert(typeof records[0].timeUnixNano === 'string' && records[0].timeUnixNano.endsWith('000000'));
}));

Deno.test('AC-SET-006 a failed run logs job.finish at ERROR with the error code and marks the root span ERROR', () => withKey(async (c) => {
  const t = beginServerRun({ fn: 'odoo-sweep', job: 'odoo-sweep', strict: true });
  t.finish({ status: 'failed', errorCode: 'UNHANDLED_EXCEPTION' }, { job: 'odoo-sweep', duration_ms: 4 });
  await t.flush();
  const records = c.sent.find((s) => s.resourceLogs)!.resourceLogs[0].scopeLogs[0].logRecords;
  assertEquals(records[1].severityText, 'ERROR');
  assertEquals(attr(records[1], 'error_code')!.value.stringValue, 'UNHANDLED_EXCEPTION');
  const span = c.sent.find((s) => s.resourceSpans)!.resourceSpans[0].scopeSpans[0].spans[0];
  assertEquals(span.status, { code: 2 });
}));

Deno.test('AC-SET-009 a non-allowlisted attribute key throws under strict', async () => {
  const t = beginServerRun({ fn: 'odoo-sweep', job: 'odoo-sweep', strict: true });
  await assertRejects(async () => t.log('INFO', 'job.finish', { prompt_text: 'leak' }));
  await assertRejects(async () => t.finish({ status: 'ok' }, { party_name: 'leak' }));
  await assertRejects(async () => t.moneyOutcome({
    // a value that survives the type but not the allowlist: a 65-char "code" (text can never hide as a code)
    tier: 'x'.repeat(65), domain: 'revenue', operation: 'create', outcome: 'failed',
    orgId: 'o', outboxId: 'ob',
  }));
  t.abort(); // nothing was exported
});

Deno.test('AC-SET-009 on the edge (strict off) a non-allowlisted key is dropped without throwing', () => withKey(async (c) => {
  const t = beginServerRun({ fn: 'odoo-sweep', job: 'odoo-sweep' }); // no strict: Deno present => drop
  t.finish({ status: 'ok' }, { job: 'odoo-sweep', party_name: 'leak', items_processed: 1 });
  await t.flush();
  const span = c.sent.find((s) => s.resourceSpans)!.resourceSpans[0].scopeSpans[0].spans[0];
  assertEquals(attr(span, 'party_name'), undefined);
  assertEquals(attr(span, 'items_processed')!.value.intValue, '1');
}));

Deno.test('AC-SET-009 a string longer than 64 chars is rejected under strict (a field carries a code, not text)', async () => {
  const t = beginServerRun({ fn: 'odoo-sweep', job: 'odoo-sweep', strict: true });
  await assertRejects(async () => t.finish({ status: 'ok' }, { job: 'x'.repeat(65) }));
  t.abort();
});

Deno.test('AC-SET-010 moneyOutcome records a money.push child span, parented to the run root, plus an ERROR log for non-confirmed', () => withKey(async (c) => {
  const t = beginServerRun({ fn: 'erpnext-sweep', job: 'erpnext-sweep', strict: true });
  t.moneyOutcome({
    tier: 'erpnext', domain: 'revenue', operation: 'create', outcome: 'quarantined',
    errorCode: 'committing-lease-expired', attemptCount: 2, durationMs: 30000, orgId: 'org-1', outboxId: 'ob-1', needsHuman: false,
  });
  t.moneyOutcome({
    tier: 'erpnext', domain: 'revenue', operation: 'create', outcome: 'confirmed',
    durationMs: 900, orgId: 'org-1', outboxId: 'ob-2',
  });
  t.finish({ status: 'ok' }, { job: 'erpnext-sweep', duration_ms: 1000 });
  await t.flush();
  const spans = c.sent.find((s) => s.resourceSpans)!.resourceSpans[0].scopeSpans[0].spans;
  const money = spans.filter((s: Sent) => s.name === 'money.push');
  assertEquals(money.length, 2);
  const root = spans.find((s: Sent) => s.name === 'job.erpnext-sweep')!;
  for (const m of money) {
    assertEquals(m.traceId, root.traceId);
    assertEquals(m.parentSpanId, root.spanId, 'the transition span is a child of the run root');
  }
  assertEquals(attr(money[0], 'outbox_id')!.value.stringValue, 'ob-1');
  assertEquals(attr(money[0], 'attempt_count')!.value.intValue, '2');
  assertEquals(money[0].status, { code: 2 });
  assertEquals(money[1].status, undefined, 'a confirmed transition is not a failed span');
  const errorLogs = c.sent.find((s) => s.resourceLogs)!.resourceLogs[0].scopeLogs[0].logRecords
    .filter((r: Sent) => r.body.stringValue === 'money.push');
  assertEquals(errorLogs.length, 1, 'only the non-confirmed outcome gets a failure log');
  assertEquals(errorLogs[0].severityText, 'ERROR');
  assertEquals(attr(errorLogs[0], 'error_code')!.value.stringValue, 'committing-lease-expired');
  const body = JSON.stringify(c.sent);
  assert(!body.includes('erp.example') && !body.includes('ECONNREFUSED'), 'no ERP error text ever leaves');
}));

Deno.test('AC-SET-002 abort drops the chain: a non-run exports nothing', () => withKey(async (c) => {
  const t = beginServerRun({ fn: 'odoo-sweep', job: 'odoo-sweep', strict: true });
  t.finish({ status: 'ok' }, { job: 'odoo-sweep' });
  t.abort();
  await t.flush();
  assertEquals(c.sent.length, 0);
}));

Deno.test('AC-SET-008 no key => no fetch of any kind', async () => {
  Deno.env.delete('POSTHOG_PROJECT_KEY');
  const c = capture();
  try {
    const t = beginServerRun({ fn: 'odoo-sweep', job: 'odoo-sweep' });
    t.moneyOutcome({ tier: 'erpnext', domain: 'revenue', operation: 'create', outcome: 'failed', orgId: 'o', outboxId: 'b' });
    t.finish({ status: 'failed', errorCode: 'X' }, { job: 'odoo-sweep' });
    await t.flush();
    assertEquals(c.sent.length, 0);
  } finally { c.restore(); }
});

Deno.test({
  name: 'AC-SET-007 exporter reject/throw/hang never rejects flush and never leaves the caller waiting past the deadline',
  // A hanging PostHog send keeps its bounded-deadline timer alive past the test; that is the point.
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    for (const mode of ['reject', 'throwSync', 'hang'] as const) {
      const t = beginServerRun({ fn: 'odoo-sweep', job: 'odoo-sweep', strict: true });
      t.finish({ status: 'failed', errorCode: 'X' }, { job: 'odoo-sweep' });
      Deno.env.set('POSTHOG_PROJECT_KEY', 'phc_t');
      const c = capture({ [mode]: true } as Parameters<typeof capture>[0]);
      try {
        const started = Date.now();
        await t.flush(); // must resolve, never throw
        assert(Date.now() - started < 8_000, `flush bounded under ${mode}`);
      } finally { c.restore(); Deno.env.delete('POSTHOG_PROJECT_KEY'); }
    }
  },
});

Deno.test('flush is idempotent: a second flush sends nothing', () => withKey(async (c) => {
  const t = beginServerRun({ fn: 'odoo-sweep', job: 'odoo-sweep', strict: true });
  t.finish({ status: 'ok' }, { job: 'odoo-sweep' });
  await t.flush();
  await t.flush();
  assertEquals(c.sent.length, 2);
}));

Deno.test('the export payloads are one logs request + one traces request at the verified endpoints', () => withKey(async (c) => {
  const t = beginServerRun({ fn: 'odoo-sweep', job: 'odoo-sweep', strict: true });
  t.finish({ status: 'ok' }, { job: 'odoo-sweep' });
  await t.flush();
  const payloadKeys = c.sent.map((s) => Object.keys(s)[0]);
  assertEquals(payloadKeys, ['resourceLogs', 'resourceSpans']);
  assertEquals(OTLP_LOGS_PATH, '/i/v1/logs');
  assertEquals(OTLP_TRACES_PATH, '/i/v1/traces');
}));

Deno.test('FR-SET-011 sampling: OK runs below the threshold do not export; failed runs always do', () => withKey(async (c) => {
  Deno.env.set('SERVER_TELEMETRY_SAMPLE', '0');
  try {
    const ok = beginServerRun({ fn: 'odoo-sweep', job: 'odoo-sweep' });
    ok.finish({ status: 'ok' }, { job: 'odoo-sweep' });
    await ok.flush();
    const bad = beginServerRun({ fn: 'odoo-sweep', job: 'odoo-sweep' });
    bad.finish({ status: 'failed', errorCode: 'X' }, { job: 'odoo-sweep' });
    await bad.flush();
    assertEquals(c.sent.length, 2, 'the failed run exports even at sample 0; the ok run does not');
  } finally { Deno.env.delete('SERVER_TELEMETRY_SAMPLE'); }
}));

Deno.test('sampledIn is deterministic per run id and honours the percentage', () => {
  assertEquals(samplededInHelper('00000000-00000000', 100), true);
  assertEquals(samplededInHelper('00000000-00000000', 0), false);
  assertEquals(samplededInHelper('00000000-00000000', 99), true, 'bucket 0 < 99');
  assertEquals(samplededInHelper('ff000000-00000000', 1), false, 'bucket 255 >= 1');
  assertEquals(samplededInHelper('00000000-00000000', 50), sampledIn('00000000-00000000', 50), 'deterministic');
});
function samplededInHelper(id: string, pct: number): boolean { return sampledIn(id, pct); }

Deno.test('the allowlists carry no free-text keys', () => {
  for (const [name, keys] of Object.entries(SERVER_TELEMETRY_ALLOWLIST)) {
    for (const k of keys) assert(/^[a-z0-9_.]+$/.test(k), `${name} key ${k} is not a field name`);
    assert(![...keys].some((k) => /text|prompt|message|body|url|email/.test(k)), `${name} has a text-shaped key`);
  }
});
