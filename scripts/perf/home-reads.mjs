#!/usr/bin/env node
/* global document, window, getComputedStyle -- page.evaluate bodies run in the browser */
// Home-page read probe (#3180): per role, how many data reads the home starts on open, how many run at once, and how long
// until they settle. Local stack only. Run under scripts/with-db-lock.sh against a Vite preview/dev server:
//   PERF_URL=http://127.0.0.1:4173 [PERF_ROLES=admin,exec,finance] [PERF_RUNS=5] [PERF_PHONE=1] [PERF_SCROLL=1] \
//     scripts/with-db-lock.sh node scripts/perf/home-reads.mjs
// Each run is a fresh browser context with a stored session (home after sign-in), HTTP cache off. PERF_SCROLL=1 then
// scrolls to the bottom and reports the reads that start only once sections come into view.
// Settled = the last data read finished, with nothing else starting for 1.5 s. Reads = PostgREST/RPC/function calls.
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const { chromium } = createRequire(path.join(ROOT, 'pmo-portal/package.json'))('@playwright/test');
const base = process.env.PERF_URL ?? 'http://127.0.0.1:4173';
if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(base).hostname)) throw new Error('local server only: this types the seeded password');
const EMAILS = { admin: 'admin@acme.test', exec: 'exec@acme.test', finance: 'finance@acme.test', pm: 'pm@acme.test', engineer: 'engineer@acme.test' };
const roles = (process.env.PERF_ROLES ?? 'admin,exec,finance').split(',');
const runs = Number(process.env.PERF_RUNS ?? 5);
const phone = process.env.PERF_PHONE === '1';
const scroll = process.env.PERF_SCROLL === '1';
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor((xs.length - 1) / 2)];
const isRead = (url) => /^\/(rest|functions)\/v1\//.test(new URL(url).pathname);
const name = (url, body) => { const u = new URL(url); return u.pathname.replace(/^\/(rest|functions)\/v1\//, '') + (process.env.PERF_LIST === 'full' ? `${u.search.slice(0, 200)} ${(body ?? '').slice(0, 160)}` : ''); };

const browser = await chromium.launch();
const viewport = phone ? { width: 390, height: 844 } : { width: 1440, height: 900 };
const rows = [];
for (const role of roles) {
  const email = EMAILS[role];
  if (!email) throw new Error(`unknown role ${role}`);
  const login = await browser.newContext({ viewport });
  const lp = await login.newPage();
  await lp.goto(`${base}/login`);
  await lp.getByLabel(/email/i).fill(email);
  await lp.getByLabel(/password/i).fill('Passw0rd!dev');
  await lp.getByRole('button', { name: /sign in/i }).click();
  await lp.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30000 });
  await lp.waitForTimeout(2000);
  const state = await login.storageState();
  await login.close();
  const result = { bytes: [], reads: [], peak: [], settled: [], after: [], names: null };
  for (let run = 0; run < runs; run++) {
    const ctx = await browser.newContext({ storageState: state, viewport, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    if (process.env.PERF_THROTTLE === '1') {
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
      await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 165, downloadThroughput: 1012500, uploadThroughput: 168750 });
    }
    let bytes = 0;
    const readIds = new Set();
    cdp.on('Network.responseReceived', (event) => { if (isRead(event.response.url)) readIds.add(event.requestId); });
    cdp.on('Network.loadingFinished', (event) => { if (readIds.has(event.requestId)) bytes += event.encodedDataLength; });
    const events = []; // { url, start, end }
    const open = new Map();
    const t0 = performance.now();
    page.on('request', (q) => { if (isRead(q.url())) { const e = { url: q.url(), body: q.postData(), start: performance.now() - t0, end: null }; open.set(q, e); events.push(e); } });
    const done = (q) => { const e = open.get(q); if (e) e.end = performance.now() - t0; };
    page.on('requestfinished', done);
    page.on('requestfailed', done);
    await page.goto(`${base}${process.env.PERF_PATH ?? '/'}`, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
    // The home schedules its lower sections after the first screen settles; observe that idle wave too.
    await page.waitForTimeout(5000);
    await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(1500);
    const first = events.filter((e) => e.end !== null);
    const usable = events.filter((e) => !/\/auth\//.test(e.url));
    const reads = usable.length;
    const marks = usable.flatMap((e) => [[e.start, 1], [e.end ?? e.start, -1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let cur = 0, peak = 0;
    for (const [, d] of marks) { cur += d; peak = Math.max(peak, cur); }
    const firstStart = Math.min(...usable.map((e) => e.start));
    const settled = Math.max(...first.map((e) => e.end)) - firstStart;
    result.bytes.push(bytes);
    result.reads.push(reads); result.peak.push(peak); result.settled.push(settled);
    if (run === 0) result.names = usable.map((e) => [name(e.url, e.body), Math.round(e.start), Math.round((e.end ?? e.start) - e.start)]);
    if (scroll) {
      await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight + 4000; y += 400) { window.scrollTo(0, y); document.querySelectorAll('*').forEach((el) => { if (el.scrollHeight > el.clientHeight + 50 && getComputedStyle(el).overflowY !== 'visible') el.scrollTop = el.scrollHeight; }); await new Promise((r) => setTimeout(r, 150)); } });
      await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
      await page.waitForTimeout(1500);
      result.after.push(events.filter((e) => !/\/auth\//.test(e.url)).length);
    }
    await ctx.close();
  }
  rows.push({ role, ...result });
}
await browser.close();
console.log(`\nhome reads on open, ${runs} runs each, ${phone ? 'phone 390x844' : 'desktop 1440x900'}\n`);
console.log('| Role | Reads on open | Bytes | Peak in flight | Settled ms (median) | Settled ms (max) |' + (scroll ? ' Reads after scroll |' : '') + '\n|---|---|---|---|---|---|' + (scroll ? '---|' : ''));
for (const r of rows) console.log(`| ${r.role} | ${median(r.reads)} | ${median(r.bytes)} | ${median(r.peak)} | ${Math.round(median(r.settled))} | ${Math.round(Math.max(...r.settled))} |` + (scroll ? ` ${median(r.after)} |` : ''));
if (process.env.PERF_LIST) for (const r of rows) { console.log(`\n${r.role}:`); for (const [n, at, ms] of [...r.names].sort((a, b) => a[1] - b[1])) console.log(`  +${at} ${ms}ms ${n}`); }
