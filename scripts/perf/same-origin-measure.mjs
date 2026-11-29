#!/usr/bin/env node
// LOCAL ONLY (#3199). Direct vs same-origin data API on a production build: OPTIONS (preflight) count, first content and settled time
// for home and the projects list, first open and second open, N runs, medians. Network and CPU are throttled through the browser
// (Fast 4G: 150 ms latency, 1.6 Mbit/s down, 0.75 Mbit/s up; CPU 4x). Each run uses a fresh browser, so no preflight or HTTP cache carries over.
//   node scripts/perf/same-origin-measure.mjs <label> <baseUrl> [runs=5]     (seeded local stack, scripts/perf/large-org-seed.sql applied)
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const { chromium } = createRequire(path.join(ROOT, 'pmo-portal/package.json'))('@playwright/test');
const [label, base, runsArg] = process.argv.slice(2);
const RUNS = Number(runsArg ?? 5);
const QUIET = 2500; // ms with no request in flight and none started: under a 4x CPU throttle a render can hold the next read back for over a second
if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/u.test(base)) { console.error('local base only'); process.exit(2); }
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const ROUTES = [['home', '/'], ['projects', '/projects']];

async function login(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, ignoreHTTPSErrors: true });
  const page = await ctx.newPage();
  await page.goto(`${base}/login`);
  await page.getByLabel(/email/i).fill('exec@acme.test');
  await page.getByLabel(/password/i).fill('Passw0rd!dev');
  await page.getByRole('button', { name: /sign in/i }).click();
  await page.waitForURL(/\/$/, { timeout: 30000 });
  await page.waitForLoadState('networkidle');
  const state = await ctx.storageState();
  await ctx.close();
  return state;
}

async function open(page, cdp, route) {
  const live = new Set();
  let options = 0, apiReqs = 0, lastActivity = 0;
  const t0 = Date.now();
  const onSent = (e) => {
    lastActivity = Date.now();
    live.add(e.requestId);
    if (e.request.method === 'OPTIONS' || e.type === 'Preflight') options++;
    else if (/\/(rest|auth)\/v1\//u.test(e.request.url)) apiReqs++;
  };
  const onDone = (e) => { live.delete(e.requestId); lastActivity = Date.now(); };
  cdp.on('Network.requestWillBeSent', onSent);
  cdp.on('Network.loadingFinished', onDone);
  cdp.on('Network.loadingFailed', onDone);
  await page.goto(`${base}${route}`, { waitUntil: 'commit' });
  // first content: first paint of text inside the app shell (first-contentful-paint)
  const fcp = await page.evaluate(() => new Promise((res) => {
    const get = () => performance.getEntriesByName('first-contentful-paint')[0]?.startTime;
    const poll = () => (get() !== undefined ? res(get()) : setTimeout(poll, 20));
    poll();
  }));
  // settled: nothing in flight and nothing new for QUIET ms
  for (;;) {
    await page.waitForTimeout(100);
    if (live.size === 0 && Date.now() - lastActivity > QUIET) break;
    if (Date.now() - t0 > 120000) break;
  }
  const settled = lastActivity - t0; // the last request's end, not the quiet window
  cdp.off('Network.requestWillBeSent', onSent);
  cdp.off('Network.loadingFinished', onDone);
  cdp.off('Network.loadingFailed', onDone);
  return { options, apiReqs, fcp: Math.round(fcp), settled };
}

const rows = {};
const seed = await chromium.launch({ headless: true });
const state = await login(seed);
await seed.close();
for (let i = 0; i < RUNS; i++) {
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, storageState: state, ignoreHTTPSErrors: true });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: false });
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  for (const [name, route] of ROUTES) {
    for (const visit of ['first', 'second']) {
      const r = await open(page, cdp, route);
      (rows[`${name} ${visit}`] ??= []).push(r);
    }
  }
  await browser.close();
  console.error(`run ${i + 1}/${RUNS} done`);
}
const out = {};
for (const [k, v] of Object.entries(rows)) {
  out[k] = { options: median(v.map((r) => r.options)), api: median(v.map((r) => r.apiReqs)), fcp_ms: median(v.map((r) => r.fcp)), settled_ms: median(v.map((r) => r.settled)), all: v };
}
console.log(JSON.stringify({ label, base, runs: RUNS, out }, null, 1));
