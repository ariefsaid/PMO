/**
 * ops-metrics handler tests — the REAL shipped handler from ./index.ts with `globalThis.fetch`
 * mocked (house rule, scripts/check-edge-fn-test-binding.mjs: import the shipped handler, mock
 * fetch, no DI). Every AC of docs/specs/ops-metrics-relay.spec.md §5 that is owned at this layer.
 */
import { assertEquals } from 'jsr:@std/assert@1';
import { handleOpsMetricsRequest, summarizeOpsMetrics, jobHandler } from './index.ts';
import { runRelay, SOURCE_PATH } from './logic.ts';
import { ALLOWLIST_NAMES } from './allowlist.ts';

// deno-lint-ignore no-explicit-any
type Call = { url: string; method: string; headers: Record<string, string>; body?: any };

const SOURCE_URL = 'https://pmo-test-ref.supabase.co';
const SAMPLE_TEXT = [
  'pg_up 1',
  'node_load1 0.42 1733070000000',
  'node_load5 0.31',
  'node_memory_MemAvailable_bytes 1.234e+09',
  'pg_stat_database_num_backends{datid="16384",datname="postgres"} 7',
  'pgbouncer_pools_client_waiting_connections{pool="a"} 2',
  'node_filesystem_avail_bytes{mountpoint="/"} 5.5e10',
  'node_disk_io_time_seconds_total{device="sda"} 123.5',
  'pg_stat_database_xact_commit_total{datname="postgres"} 1000',
  'pg_stat_database_xact_rollback_total{datname="postgres"} 10',
  'pg_stat_statements_total_time_seconds 456.7',
  'pg_database_size_mb{datname="postgres"} 512',
  'totally_unlisted_metric{secret="value"} 3', // AC-OMR-004: an unlisted series must never export
].join('\n');

interface Capture {
  calls: Call[];
  sourceRes?: () => Response;
  exportRes?: () => Response;
  exportReject?: boolean;
}
function capture(c: Capture) {
  const orig = globalThis.fetch;
  globalThis.fetch = ((input: unknown, init: RequestInit = {}) => {
    const headers: Record<string, string> = {};
    new Headers(init.headers).forEach((v, k) => { headers[k] = v; });
    const url = String(input);
    // deno-lint-ignore no-explicit-any
    const call: Call = { url, method: init.method ?? 'GET', headers, body: init.body ? JSON.parse(String(init.body)) : undefined };
    c.calls.push(call);
    if (url.endsWith(SOURCE_PATH)) return Promise.resolve(c.sourceRes ? c.sourceRes() : new Response(SAMPLE_TEXT, { status: 200 }));
    if (c.exportReject) return Promise.reject(new Error('posthog down'));
    return Promise.resolve(c.exportRes ? c.exportRes() : new Response('{}', { status: 200 }));
  }) as typeof fetch;
  return { restore: () => { globalThis.fetch = orig; } };
}

const ENV_KEYS = ['POSTHOG_PROJECT_KEY', 'POSTHOG_HOST', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_METRICS_API_KEY', 'OPS_METRICS_SECRET', 'OPS_METRICS_SERVICE_NAME'] as const;

function withEnv(kv: Partial<Record<typeof ENV_KEYS[number], string>>, fn: () => Promise<void>) {
  const prior = new Map(ENV_KEYS.map((k) => [k, Deno.env.get(k)]));
  for (const [k, v] of Object.entries(kv)) if (v !== undefined) Deno.env.set(k, v);
  return fn().finally(() => {
    for (const [k, v] of prior) { if (v === undefined) Deno.env.delete(k); else Deno.env.set(k, v); }
  });
}

const FULL_ENV = {
  POSTHOG_PROJECT_KEY: 'phc_test_token',
  POSTHOG_HOST: 'https://us.i.posthog.com',
  SUPABASE_URL: SOURCE_URL,
  SUPABASE_SERVICE_ROLE_KEY: 'legacy-jwt-not-a-real-secret',
  OPS_METRICS_SECRET: 'cron-secret',
  OPS_METRICS_SERVICE_NAME: 'supabase-test',
};
const req = (secret = 'cron-secret') => new Request('http://x/functions/ops-metrics', {
  method: 'POST',
  headers: { Authorization: `Bearer ${secret}` },
});
const events = (c: Capture) => c.calls.filter((x) => x.url.endsWith('/i/v0/e/'));
const exportsSent = (c: Capture) => c.calls.filter((x) => x.url.endsWith('/i/v1/metrics'));

Deno.test('AC-OMR-001 happy path: exactly one source scrape + one OTLP export, allowlist only, 200 ok', () =>
  withEnv(FULL_ENV, async () => {
    const c: Capture = { calls: [] };
    const cap = capture(c);
    try {
      const res = await handleOpsMetricsRequest(req());
      assertEquals(res.status, 200);
      const body = await res.json();
      assertEquals(c.calls.length, 2); // source + export, nothing else

      const source = c.calls[0];
      assertEquals(source.url, `${SOURCE_URL}${SOURCE_PATH}`);
      assertEquals(source.headers['authorization'], `Basic ${btoa('service_role:legacy-jwt-not-a-real-secret')}`);

      const ex = exportsSent(c)[0];
      assertEquals(ex.url, 'https://us.i.posthog.com/i/v1/metrics');
      assertEquals(ex.headers['authorization'], 'Bearer phc_test_token');
      const names: string[] = ex.body.resourceMetrics[0].scopeMetrics[0].metrics.map((m: { name: string }) => m.name);
      assertEquals(names.length, ALLOWLIST_NAMES.length); // the unlisted series collapsed nothing in
      for (const n of names) assertEquals(ALLOWLIST_NAMES.includes(n), true, `unlisted series exported: ${n}`);
      assertEquals(JSON.stringify(ex.body).includes('totally_unlisted_metric'), false);

      assertEquals(body, { status: 'ok', series: ALLOWLIST_NAMES.length, points: ALLOWLIST_NAMES.length });
    } finally { cap.restore(); }
  }));

Deno.test('AC-OMR-002 wrong bearer is a 401, zero fetches, not a run (no job_run)', () =>
  withEnv({ ...FULL_ENV }, async () => {
    const c: Capture = { calls: [] };
    const cap = capture(c);
    try {
      const res = await handleOpsMetricsRequest(req('wrong-secret'));
      assertEquals(res.status, 401);
      assertEquals(c.calls.length, 0); // no scrape, no export, AND no job_run emit
    } finally { cap.restore(); }
  }));

Deno.test('AC-OMR-003 no project key => 200 skipped, zero fetches; nothing can emit (no telemetry channel)', () =>
  withEnv({ SUPABASE_URL: SOURCE_URL, SUPABASE_SERVICE_ROLE_KEY: 'k', OPS_METRICS_SECRET: 'cron-secret', POSTHOG_PROJECT_KEY: 'phc_t' }, async () => {
    Deno.env.delete('POSTHOG_PROJECT_KEY');
    const c: Capture = { calls: [] };
    const cap = capture(c);
    try {
      const res = await handleOpsMetricsRequest(req());
      assertEquals(res.status, 200);
      assertEquals(await res.json(), { status: 'skipped', reason: 'relay-unconfigured' });
      assertEquals(c.calls.length, 0);
      assertEquals(events(c).length, 0); // with no PostHog key even job_run cannot emit
    } finally { cap.restore(); }
  }));

Deno.test('AC-OMR-003 key present but no source credential => job_run skipped is the visible freshness signal', () =>
  withEnv({ SUPABASE_URL: SOURCE_URL, OPS_METRICS_SECRET: 'cron-secret', POSTHOG_PROJECT_KEY: 'phc_t' }, async () => {
    Deno.env.delete('SUPABASE_SERVICE_ROLE_KEY');
    Deno.env.delete('SUPABASE_METRICS_API_KEY');
    const c: Capture = { calls: [] };
    const cap = capture(c);
    try {
      const res = await jobHandler(req()); // through the wrapper: the job_run emit is the point
      assertEquals(res.status, 200);
      assertEquals(await res.json(), { status: 'skipped', reason: 'relay-unconfigured' });
      assertEquals(events(c).length, 1); // exactly one job_run; the shared wrapper also exports its trace
      assertEquals(c.calls.filter((x) => !x.url.endsWith("/i/v0/e/")).map((x) => x.url).sort(), [
        "https://us.i.posthog.com/i/v1/logs",
        "https://us.i.posthog.com/i/v1/traces",
      ]); // the two OTLP channels use FR-SET-007 default host; no scrape or metrics export
      const sent = events(c);
      assertEquals(sent.length, 1);
      assertEquals(sent[0].body.properties.status, 'skipped');
      assertEquals(sent[0].body.properties.job, 'ops-metrics');
    } finally { cap.restore(); }
  }));

Deno.test('AC-OMR-004 a payload of only unlisted series fails MISSING_SERIES and exports NOTHING', () =>
  withEnv(FULL_ENV, async () => {
    const c: Capture = { calls: [], sourceRes: () => new Response('totally_unlisted_metric 3', { status: 200 }) };
    const cap = capture(c);
    try {
      const res = await jobHandler(req()); // through the wrapper: job_run assertions below
      assertEquals(res.status, 200);
      const body = await res.json();
      assertEquals(body.code, 'MISSING_SERIES');
      assertEquals(exportsSent(c).length, 0);
      assertEquals(events(c)[0].body.properties.status, 'failed');
      assertEquals(events(c)[0].body.properties.error_code, 'MISSING_SERIES');
    } finally { cap.restore(); }
  }));

Deno.test('AC-OMR-005 one missing allowlisted series: named in the body, failed run, rest still exported', () =>
  withEnv(FULL_ENV, async () => {
    const text = SAMPLE_TEXT.split('\n').filter((l) => !l.startsWith('node_load5')).join('\n');
    const c: Capture = { calls: [], sourceRes: () => new Response(text, { status: 200 }) };
    const cap = capture(c);
    try {
      const res = await jobHandler(req());
      assertEquals(res.status, 200);
      const body = await res.json();
      assertEquals(body.code, 'MISSING_SERIES');
      assertEquals(body.missing, ['node_load5']); // series name in the RESPONSE BODY only
      assertEquals(exportsSent(c).length, 1);
      const names: string[] = exportsSent(c)[0].body.resourceMetrics[0].scopeMetrics[0].metrics.map((m: { name: string }) => m.name);
      assertEquals(names.length, ALLOWLIST_NAMES.length - 1);
      const sent = events(c);
      assertEquals(sent[0].body.properties.status, 'failed');
      assertEquals(sent[0].body.properties.error_code, 'MISSING_SERIES');
    } finally { cap.restore(); }
  }));

Deno.test('AC-OMR-006 source 500 and 401 and oversized and unparsable all fail loudly without exporting', () =>
  withEnv(FULL_ENV, async () => {
    for (const t of [
      { res: () => new Response('boom', { status: 500 }), code: 'SCRAPE_FAILED' },
      { res: () => new Response('nope', { status: 401 }), code: 'SOURCE_AUTH_FAILED' },
      { res: () => new Response('x{a="unterminated', { status: 200 }), code: 'SCRAPE_FAILED' },
    ]) {
      const c: Capture = { calls: [], sourceRes: t.res };
      const cap = capture(c);
      try {
        const r = await jobHandler(req()); // through the wrapper: job_run assertions below
        assertEquals(r.status, 200); // the handler never throws; a 200 body carries the failure
        assertEquals((await r.json()).code, t.code);
        assertEquals(exportsSent(c).length, 0);
        assertEquals(events(c)[0].body.properties.error_code, t.code);
      } finally { cap.restore(); }
    }
  }));

Deno.test('AC-OMR-006 an oversized source body is refused, never buffered', () =>
  withEnv(FULL_ENV, async () => {
    const big = `m 1\n${'# pad\n'.repeat(1)}`; // real cap exercised via a stream larger than MAX_SOURCE_BYTES
    const stream = new ReadableStream({
      start(ctrl) {
        ctrl.enqueue(new TextEncoder().encode(big));
        const chunk = 'a'.repeat(500_000);
        for (let i = 0; i < 8; i++) ctrl.enqueue(new TextEncoder().encode(chunk)); // > 2 MiB total
        ctrl.close();
      },
    });
    const c: Capture = { calls: [], sourceRes: () => new Response(stream, { status: 200 }) };
    const cap = capture(c);
    try {
      const r = await handleOpsMetricsRequest(req());
      assertEquals((await r.json()).code, 'SCRAPE_FAILED');
      assertEquals(exportsSent(c).length, 0);
    } finally { cap.restore(); }
  }));

Deno.test('AC-OMR-007 export failure (reject or non-2xx) never throws and fails the run EXPORT_FAILED', () =>
  withEnv(FULL_ENV, async () => {
    for (const t of [{ exportReject: true }, { exportRes: () => new Response('no', { status: 500 }) }] as Omit<Capture, 'calls'>[]) {
      const c: Capture = { calls: [], ...t };
      const cap = capture(c);
      try {
        const r = await jobHandler(req()); // through the wrapper: job_run assertions below
        assertEquals(r.status, 200);
        assertEquals((await r.json()).code, 'EXPORT_FAILED');
        assertEquals(events(c)[0].body.properties.error_code, 'EXPORT_FAILED');
      } finally { cap.restore(); }
    }
  }));

Deno.test('AC-OMR-008 OPTIONS emits nothing; a real run emits exactly one job_run with points + duration', () =>
  withEnv(FULL_ENV, async () => {
    {
      const c: Capture = { calls: [] };
      const cap = capture(c);
      try {
        const res = await handleOpsMetricsRequest(new Request('http://x', { method: 'OPTIONS' }));
        assertEquals(res.status, 204);
        assertEquals(c.calls.length, 0);
      } finally { cap.restore(); }
    }
    {
      const c: Capture = { calls: [] };
      const cap = capture(c);
      try {
        await jobHandler(req());
        const sent = events(c);
        assertEquals(sent.length, 1);
        assertEquals(sent[0].body.event, 'job_run');
        assertEquals(sent[0].body.properties.job, 'ops-metrics');
        assertEquals(sent[0].body.properties.status, 'ok');
        assertEquals(sent[0].body.properties.items_processed, ALLOWLIST_NAMES.length);
        assertEquals(typeof sent[0].body.properties.duration_ms, 'number');
        assertEquals(sent[0].body.distinct_id, 'edge:ops-metrics');
      } finally { cap.restore(); }
    }
  }));

Deno.test('AC-OMR-009 the export body carries service.name ONLY — no labels, datnames, secrets or bearer', () =>
  withEnv({ ...FULL_ENV, SUPABASE_SERVICE_ROLE_KEY: 'legacy-jwt-not-a-real-secret' }, async () => {
    const c: Capture = { calls: [] };
    const cap = capture(c);
    try {
      await handleOpsMetricsRequest(req());
      const raw = JSON.stringify(exportsSent(c)[0].body);
      const attrs = exportsSent(c)[0].body.resourceMetrics[0].resource.attributes;
      assertEquals(attrs.length, 1);
      assertEquals(attrs[0].key, 'service.name');
      assertEquals(attrs[0].value.stringValue, 'supabase-test');
      for (const forbidden of ['datname', 'postgres', 'legacy-jwt-not-a-real-secret', 'phc_test_token', 'cron-secret']) {
        assertEquals(raw.includes(forbidden), false, `forbidden value leaked into export body: ${forbidden}`);
      }
    } finally { cap.restore(); }
  }));

Deno.test('summarizeOpsMetrics maps the response body onto the job_run contract', () => {
  assertEquals(summarizeOpsMetrics({ status: 'ok', points: 12 }), { items: 12 });
  assertEquals(summarizeOpsMetrics({ status: 'skipped' }), { items: 0, skipped: true });
  assertEquals(summarizeOpsMetrics({ status: 'error', code: 'MISSING_SERIES', missing: ['x'] }), { items: 0, failedCode: 'MISSING_SERIES' });
  assertEquals(summarizeOpsMetrics({ status: 'error', code: 'SCRAPE_FAILED' }), { items: 0, failedCode: 'SCRAPE_FAILED' });
  assertEquals(summarizeOpsMetrics(null), null);
  assertEquals(summarizeOpsMetrics({}), null);
});

Deno.test('runRelay with an injected env honours the service-name default (spec R4)', async () => {
  const c: Capture = { calls: [] };
  const cap = capture(c);
  try {
    const r = await runRelay({
      env: { get: (k) => ({ POSTHOG_PROJECT_KEY: 'phc_x', SUPABASE_URL: SOURCE_URL, SUPABASE_SERVICE_ROLE_KEY: 'k' }[k]) },
    });
    assertEquals(r.outcome, 'ok');
    assertEquals(exportsSent(c)[0].body.resourceMetrics[0].resource.attributes[0].value.stringValue, 'supabase');
  } finally { cap.restore(); }
});
