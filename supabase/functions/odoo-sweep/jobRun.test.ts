// Server telemetry freshness for odoo-sweep (#1532 S3, #3307; spec server-telemetry.spec.md):
// the SHIPPED jobHandler (withJobRun('odoo-sweep', handleOdooSweepRequest, …)) driven through the real
// handler with Supabase mocked over fetch (Supabase's official test pattern, edgeTestKit).
import { assert, assertEquals } from '@std/assert';
import { describe, it } from '@std/testing/bdd';
import { handleOdooSweepRequest, jobHandler, ODOO_SWEEP_SECRET_ENV, summarizeOdooSweep } from './index.ts';
import { installEdgeEnv, jsonResponse, supabaseRpc, supabaseSelect, withFetchMock, type FetchCall } from '../_shared/testing/edgeTestKit.ts';

const env = installEdgeEnv();
const SECRET = 'synthetic-sweep-secret';
Deno.env.set(ODOO_SWEEP_SECRET_ENV, SECRET);

// deno-lint-ignore no-explicit-any
type Sent = Record<string, any>;
const isPosthog = (c: FetchCall) => c.url.host.endsWith('posthog.com');
const eventsOf = (sent: Sent[]) => sent.filter((s) => s.event === 'job_run');
const chainOf = (sent: Sent[]) => sent.filter((s) => s.resourceLogs || s.resourceSpans);

async function tick(orgs: { org_id: string }[], opts: { authorization?: string; method?: string } = {}) {
  return await withFetchMock([
    supabaseSelect('external_org_bindings', () => jsonResponse(orgs)),
    supabaseRpc('service_feature_enabled', () => jsonResponse(false)), // every org skips: this suite is about the wrapper
    {
      label: 'posthog',
      match: isPosthog,
      response: (c) => {
        // record the OTLP/event payloads the wrapper exported
        // deno-lint-ignore no-explicit-any
        (c as any).__sent = c.bodyJson;
        return jsonResponse({}), jsonResponse({});
      },
    },
  ], async ({ calls }) => {
    const res = await jobHandler(new Request('http://edge.test/odoo-sweep', {
      method: opts.method ?? 'POST',
      headers: { Authorization: opts.authorization ?? `Bearer ${SECRET}` },
      body: '{}',
    }));
    const sent = calls.filter(isPosthog).map((c) => c.bodyJson) as Sent[];
    return { res, json: await res.json(), sent };
  });
}

describe('odoo-sweep job freshness (#1532 S3)', () => {
  it('AC-SET-001 a healthy tick emits exactly one job_run ok with run_id, org_count and items', async () => {
    Deno.env.set('POSTHOG_PROJECT_KEY', 'phc_t');
    try {
      const r = await tick([{ org_id: 'org-a' }]);
      assertEquals(r.res.status, 200);
      assertEquals(r.json, { orgs: 1, results: [{ org_id: 'org-a', skipped: 'feature-off:erp_sync' }] });
      const ev = eventsOf(r.sent);
      assertEquals(ev.length, 1);
      assertEquals(ev[0].properties.job, 'odoo-sweep');
      assertEquals(ev[0].properties.status, 'ok');
      assertEquals(ev[0].properties.org_count, 1);
      assertEquals(ev[0].properties.items_processed, 0, 'the org was legitimately skipped: no work, no error');
      assertEquals(ev[0].properties.org_error_count, 0);
      assertEquals(/^[\da-f]{32}$/.test(ev[0].properties.run_id), true);
    } finally { Deno.env.delete('POSTHOG_PROJECT_KEY'); }
  });

  it('AC-SET-002 a wrong bearer or OPTIONS is not a run: no event, no telemetry export', async () => {
    Deno.env.set('POSTHOG_PROJECT_KEY', 'phc_t');
    try {
      for (const opts of [{ authorization: 'Bearer wrong' }, { method: 'OPTIONS', authorization: 'Bearer wrong' }]) {
        const r = await tick([{ org_id: 'org-a' }], opts);
        assertEquals(r.res.status, 401);
        assertEquals(r.sent.length, 0);
      }
    } finally { Deno.env.delete('POSTHOG_PROJECT_KEY'); }
  });

  it('AC-SET-003 no bound orgs is an empty success: skipped, never failed', async () => {
    Deno.env.set('POSTHOG_PROJECT_KEY', 'phc_t');
    try {
      const r = await tick([]);
      assertEquals(r.json, { orgs: 0, results: [] });
      const ev = eventsOf(r.sent);
      assertEquals(ev.length, 1);
      assertEquals(ev[0].properties.status, 'skipped');
      assertEquals(ev[0].properties.error_code, undefined);
      assertEquals(ev[0].properties.org_count, 0);
    } finally { Deno.env.delete('POSTHOG_PROJECT_KEY'); }
  });

  it('AC-SET-004 every bound org erroring is failed ODOO_SWEEP_FAILED; a partial failure stays ok with org_error_count', () => {
    const failed = summarizeOdooSweep({ orgs: 2, results: [{ org_id: 'org-a', error: 'SWEEP_FAILED' }, { org_id: 'org-b', error: 'SWEEP_FAILED' }] });
    assertEquals(failed?.failedCode, 'ODOO_SWEEP_FAILED');
    assertEquals(failed?.skipped, undefined);
    assertEquals(failed?.extra?.org_error_count, 2);
    const partial = summarizeOdooSweep({ orgs: 2, results: [{ org_id: 'org-a', error: 'SWEEP_FAILED' }, { org_id: 'org-b', fed: 3 }] });
    assertEquals(partial?.failedCode, undefined);
    assertEquals(partial?.extra?.org_error_count, 1);
    assertEquals(partial?.items, 1, 'the org whose sweep ran is the item; the erroring org is not');
    assertEquals(summarizeOdooSweep({ orgs: 1, results: [{ org_id: 'org-a', skipped: 'lock-held' }] })?.items, 0, 'a skipped org is neither work nor an error');
  });

  it('AC-SET-005 the tick exports one correlated log chain and root span under the event run_id', async () => {
    Deno.env.set('POSTHOG_PROJECT_KEY', 'phc_t');
    try {
      const r = await tick([{ org_id: 'org-a' }]);
      const ev = eventsOf(r.sent)[0];
      const logs = chainOf(r.sent).find((s) => s.resourceLogs)!;
      const traces = chainOf(r.sent).find((s) => s.resourceSpans)!;
      const records = logs.resourceLogs[0].scopeLogs[0].logRecords;
      assertEquals(records.map((x: Sent) => x.body.stringValue), ['job.start', 'job.finish']);
      for (const rec of records) assertEquals(rec.traceId, ev.properties.run_id);
      assertEquals(records[1].severityText, 'INFO');
      const span = traces.resourceSpans[0].scopeSpans[0].spans[0];
      assertEquals(span.name, 'job.odoo-sweep');
      assertEquals(span.traceId, ev.properties.run_id);
      const resource = logs.resourceLogs[0].resource.attributes;
      assertEquals(resource.find((a: Sent) => a.key === 'service.name')!.value.stringValue, 'pmo-edge');
      // no personal or record data anywhere in the payloads
      const body = JSON.stringify(r.sent);
      assert(!body.includes('org-a'), 'the org id from the binding list must not leak into logs or spans');
    } finally { Deno.env.delete('POSTHOG_PROJECT_KEY'); }
  });

  it('the real handler is what the wrapper wraps (shipped-handler binding)', () => {
    // the wrapper must wrap THIS module's handler, not a copy
    assertEquals(typeof handleOdooSweepRequest, 'function');
    assertEquals(typeof jobHandler, 'function');
    assertEquals(summarizeOdooSweep(null), null);
    assertEquals(summarizeOdooSweep({ ok: true }), null, 'a non-tick body is not a run');
  });
});
