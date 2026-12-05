// @e2e-isolation: self-isolated — creates and removes its own project, budget and requests.
// DIAG ONLY (#3415 late data chunk): copy of procurement-currency-position.spec.ts with instrumentation.
import { test, expect, type Page } from '@playwright/test';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { loadEnv } from 'vite';
import * as fs from 'fs';
import { signIn, requireServiceRoleKey } from './helpers';
import { requireMatchingLocalSupabaseUrls } from '../src/lib/testing/localSupabaseUrl';

const orgId = process.env.E2E_ORG_ID ?? '00000000-0000-0000-0000-000000000001';
const requester = '00000000-0000-0000-0000-0000000000a4';
const viteEnv = loadEnv('development', process.cwd(), 'VITE_');
const url = requireMatchingLocalSupabaseUrls(process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_URL ?? viteEnv.VITE_SUPABASE_URL);
const outDir = process.env.PROBE_OUT ?? '/tmp/probe3415';
let admin: SupabaseClient;
let projectId = '';
let ids: string[] = [];

test.beforeEach(async () => {
  const key = requireServiceRoleKey();
  if (!key) throw new Error('needs service role key');
  admin = createClient(url, key, { auth: { persistSession: false } });
  const tag = `currency position ${crypto.randomUUID()}`;
  const project = await admin.from('projects').insert({ org_id: orgId, name: tag, status: 'Ongoing Project', currency: 'USD' }).select('id').single();
  if (project.error) throw project.error;
  projectId = project.data.id;
  const version = await admin.from('budget_versions').insert({ org_id: orgId, project_id: projectId, name: tag, version: 1, status: 'Draft', currency: 'USD' }).select('id').single();
  if (version.error) throw version.error;
  const item = await admin.from('budget_line_items').insert({ org_id: orgId, budget_version_id: version.data.id, category: 'Materials', budgeted_amount: 1000 });
  if (item.error) throw item.error;
  const active = await admin.from('budget_versions').update({ status: 'Active' }).eq('id', version.data.id);
  if (active.error) throw active.error;
  for (const [currency, status, amount] of [['USD', 'Approved', 200], ['EUR', 'Approved', 300], ['USD', 'Requested', 50], ['EUR', 'Requested', 50]] as const) {
    const row = await admin.from('procurements').insert({ org_id: orgId, project_id: projectId, title: tag, requested_by_id: requester, status, currency, total_value: amount }).select('id').single();
    if (row.error) throw row.error;
    ids.push(row.data.id);
  }
});

test.afterEach(async () => {
  if (!admin) return;
  for (const id of ids) {
    await admin.from('procurement_status_events').delete().eq('procurement_id', id);
    await admin.from('procurements').delete().eq('id', id);
  }
  if (projectId) { await admin.from('budget_versions').delete().eq('project_id', projectId); await admin.from('projects').delete().eq('id', projectId); }
  ids = []; projectId = '';
});

async function instrument(page: Page, name: string) {
  const log: unknown[] = [];
  const t0 = Date.now();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  cdp.on('Network.requestWillBeSent', (e: any) => {
    const fr = e.initiator?.stack?.callFrames?.[0] ?? e.initiator?.stack?.parent?.callFrames?.[0];
    log.push({ k: 'req', w: Date.now() - t0, ts: e.timestamp, id: e.requestId, u: e.request.url.replace(/^https?:\/\/[^/]+/, ''), it: e.initiator?.type, iu: (e.initiator?.url ?? fr?.url ?? '').replace(/^https?:\/\/[^/]+/, ''), fn: fr?.functionName, pri: e.request.initialPriority });
  });
  cdp.on('Network.responseReceived', (e: any) => { const t = e.response.timing; log.push({ k: 'res', ts: e.timestamp, id: e.requestId, sw: e.response.fromServiceWorker, disk: e.response.fromDiskCache, rt: t?.requestTime, ss: t?.sendStart, rh: t?.receiveHeadersEnd, st: e.response.status }); });
  cdp.on('Network.loadingFinished', (e: any) => log.push({ k: 'fin', ts: e.timestamp, id: e.requestId }));
  cdp.on('Network.loadingFailed', (e: any) => log.push({ k: 'fail', ts: e.timestamp, id: e.requestId, err: e.errorText }));
  page.context().on('request', (r) => { if (r.serviceWorker()) log.push({ k: 'swreq', w: Date.now() - t0, u: r.url().replace(/^https?:\/\/[^/]+/, '') }); });
  page.context().on('requestfinished', (r) => { if (r.serviceWorker()) log.push({ k: 'swfin', w: Date.now() - t0, u: r.url().replace(/^https?:\/\/[^/]+/, ''), tm: r.timing() }); });
  await page.addInitScript(() => {
    (window as any).__lt = [];
    try { new PerformanceObserver((l) => { for (const e of l.getEntries()) (window as any).__lt.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: 'longtask', buffered: true }); } catch { /* */ }
  });
  let release = () => {};
  if (process.env.PROBE_HOLD_SW) {
    const held = new Promise<void>((r) => { release = r; });
    await page.context().route('**/sw.js', async (route) => { log.push({ k: 'swhold', w: Date.now() - t0 }); await held; await route.continue(); });
  }
  const browser = page.context().browser();
  if (process.env.PROBE_TRACE && browser) await browser.startTracing(page, { categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'v8.execute', 'blink.user_timing', 'loading', 'disabled-by-default-v8.cpu_profiler', 'v8', 'ServiceWorker'] });
  return async (extra: Record<string, unknown>) => {
    release();
    if (process.env.PROBE_TRACE && browser) { const buf = await browser.stopTracing(); fs.mkdirSync(outDir, { recursive: true }); fs.writeFileSync(`${outDir}/${name}-trace-${Date.now()}.json`, buf); }
    const perf = await page.evaluate(() => ({
      timeOrigin: performance.timeOrigin,
      nav: performance.getEntriesByType('navigation').map((e) => e.toJSON()),
      res: performance.getEntriesByType('resource').map((e: any) => [e.name.replace(/^https?:\/\/[^/]+/, ''), Math.round(e.startTime), Math.round(e.requestStart), Math.round(e.responseStart), Math.round(e.responseEnd), e.initiatorType, e.transferSize]),
      marks: performance.getEntriesByType('mark').map((e) => [e.name, Math.round(e.startTime)]),
      lt: (window as any).__lt,
      sw: navigator.serviceWorker?.controller ? 'controlled' : 'none',
    })).catch((e) => ({ err: String(e) }));
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(`${outDir}/${name}-${Date.now()}.json`, JSON.stringify({ t0, extra, perf, log }));
  };
}

test('PROBE compatible currency', async ({ page }) => {
  await signIn(page, 'finance@acme.test');
  const dump = await instrument(page, 'compat');
  const positionResponse = page.waitForResponse((response) => response.url().includes('/rpc/project_reserved_position') && response.request().method() === 'POST');
  const g = Date.now();
  await page.goto(`/procurement/${ids[2]}`);
  const gotoMs = Date.now() - g;
  await positionResponse;
  let ok = true;
  try { await expect(page.getByText(/Other currencies:.*300/)).toBeVisible(); } catch { ok = false; }
  await dump({ gotoStart: g, gotoMs, ok, visibleAt: Date.now() - g });
  expect(ok).toBe(true);
});

test('PROBE incompatible currency', async ({ page }) => {
  await signIn(page, 'finance@acme.test');
  const dump = await instrument(page, 'incompat');
  const g = Date.now();
  await page.goto(`/procurement/${ids[3]}`);
  const gotoMs = Date.now() - g;
  let ok = true; let visibleAt = -1;
  try { await expect(page.getByText(/In a different currency: not compared with the budget/i).first()).toBeVisible(); visibleAt = Date.now() - g; } catch { ok = false; }
  if (!ok) { await page.getByText(/In a different currency: not compared with the budget/i).first().waitFor({ timeout: 30_000 }).catch(() => undefined); visibleAt = Date.now() - g; }
  await dump({ gotoStart: g, gotoMs, ok, visibleAt });
  expect(ok).toBe(true);
});
