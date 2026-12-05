/* eslint-disable */
// @e2e-isolation: read-only — throwaway #3392 diagnosis probe, never merged.
import { test } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import fs from 'node:fs';
import path from 'node:path';
import { loadEnv } from 'vite';
import { signIn, requireServiceRoleKey } from './helpers';

const viteEnv = loadEnv('development', process.cwd(), 'VITE_');
const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? viteEnv.VITE_SUPABASE_URL;
const out = process.env.OPUS_OUT ?? '/tmp/opus3392';

for (let rep = 0; rep < Number(process.env.OPUS_REPEAT ?? 1); rep++) for (const kind of ['project', 'workorder', 'finance'] as const) test(`zz opus 3392 probe ${kind} #${rep}`, async ({ page }, info) => {
  test.setTimeout(60_000);
  const admin = createClient(url!, requireServiceRoleKey()!, { auth: { persistSession: false } });
  let route = '/finance';
  let re = /\/rest\/v1\/(sales_invoices|rpc\/finance)/;
  if (kind === 'project') {
    const p = await admin.from('projects').select('id').eq('status', 'Ongoing Project').limit(1).single();
    route = `/projects/${p.data!.id}/overview`; re = /\/rest\/v1\/projects\?/;
  } else if (kind === 'workorder') {
    const w = await admin.from('work_orders').select('id').limit(1).single();
    route = `/work-orders/${w.data!.id}`; re = /\/rest\/v1\/work_orders\?/;
  }
  await signIn(page, 'finance@acme.test');
  const cdp = await page.context().newCDPSession(page);
  const chunks: unknown[] = [];
  cdp.on('Tracing.dataCollected', (e) => chunks.push(...e.value));
  await cdp.send('Tracing.start', {
    categories: 'devtools.timeline,disabled-by-default-devtools.timeline,loading,v8.execute,blink.user_timing,disabled-by-default-v8.cpu_profiler,toplevel,netlog,disabled-by-default-devtools.timeline.stack',
    options: 'sampling-frequency=10000',
  } as never);
  const net: unknown[] = [];
  page.on('request', (r) => net.push({ ev: 'req', url: r.url(), t: Date.now() }));
  page.on('response', (r) => net.push({ ev: 'res', url: r.url(), t: Date.now() }));
  const navAt = Date.now();
  const read = page.waitForResponse((r) => re.test(r.url()), { timeout: 30_000 });
  await page.goto(route);
  const first = await read.then((r) => ({ url: r.url(), t: Date.now() }), (e) => ({ error: String(e) }));
  const perf = await page.evaluate(() => ({
    origin: performance.timeOrigin,
    marks: performance.getEntriesByType('mark').map((m) => ({ n: m.name, t: Math.round(m.startTime) })),
    res: performance.getEntriesByType('resource').map((r) => ({ p: new URL(r.name).pathname + new URL(r.name).search.slice(0, 80), s: Math.round(r.startTime), e: Math.round((r as PerformanceResourceTiming).responseEnd), init: (r as PerformanceResourceTiming).initiatorType })),
    nav: performance.getEntriesByType('navigation').map((n) => n.toJSON()),
  }));
  const done = new Promise((r) => cdp.once('Tracing.tracingComplete', r));
  await cdp.send('Tracing.end');
  await done;
  fs.mkdirSync(out, { recursive: true });
  const stem = path.join(out, `${kind}-w${info.workerIndex}-r${info.repeatEachIndex}-${Date.now()}`);
  fs.writeFileSync(`${stem}.json`, JSON.stringify({ kind, route, navAt, first, perf, net }));
  fs.writeFileSync(`${stem}.trace.json`, JSON.stringify({ traceEvents: chunks }));
});
