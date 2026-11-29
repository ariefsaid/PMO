#!/usr/bin/env node
// pb1: cold and warm opens of selected routes on a throttled phone profile (4x CPU, Chrome DevTools Fast 4G),
// one signed-in job role per route, on the LOCAL stack seeded by large-org-seed.sql + large-org-field-seed.sql.
// usage: PB1_URL=http://127.0.0.1:3219 PB1_OUT=<private dir outside the repo> [PB1_RUNS=3] [PB1_LABEL=noload] node scripts/perf/pb1-routes.mjs
// Cold = first open in a fresh browser context with an empty HTTP cache (a release just shipped). Warm = a second page load of
// the same route in that context (HTTP cache filled). main content = first moment with every API read finished and a visible
// heading (the app's own route_first_data rule seen from outside); whole screen = last network or DOM activity before 1.5 s of
// silence. Output files hold request paths and timings only (no tokens); keep them out of git anyway.
/* global window, document, location, MutationObserver */ // INIT and the evaluate callbacks run in the page
import { createRequire } from 'node:module';
import { mkdirSync, appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
const require = createRequire(resolve('pmo-portal/package.json'));
const { chromium } = require('playwright');
const base = process.env.PB1_URL ?? 'http://127.0.0.1:3219';
const out = process.env.PB1_OUT; if (!out) throw Error('set PB1_OUT');
const RUNS = Number(process.env.PB1_RUNS ?? 3), LABEL = process.env.PB1_LABEL ?? 'run';
const ONLY = process.env.PB1_ONLY?.split(',');
const API = process.env.PB1_API ?? 'http://127.0.0.1:54321', ANON = process.env.SUPABASE_ANON_KEY;
if (!['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw Error('local only');
mkdirSync(out, { recursive: true });
const sid = (n) => { const h = createHash('md5').update(n).digest('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`; };
const PM = ['project_manager', 25], FIN = ['finance_officer', 15];
const wo = (n) => sid(`lf-wo-${n}`);
const ROUTES = [
  { id: 'field-home', acct: ['field_user', 200], path: '/my' },
  { id: 'foreman-home', acct: ['foreman', 140], path: '/my' },
  { id: 'site-home', acct: ['site_supervisor', 40], path: '/' },
  { id: 'eng-home', acct: ['engineer', 1], path: '/' }, // local probe only (small seed)
  { id: 'store-stock', acct: ['storekeeper', 15], path: '/stock' },
  { id: 'pm-home', acct: PM, path: '/' },
  { id: 'fin-home', acct: FIN, path: '/' },
  { id: 'exec-home', acct: ['executive', 8], path: '/' },
  { id: 'admin-home', acct: ['administrator', 4], path: '/' },
  { id: 'project-page', acct: PM, path: '/projects/{project}' },
  { id: 'work-order-page', acct: PM, path: `/work-orders/${wo(241)}` },
  { id: 'projects-list', acct: PM, path: '/projects' },
  { id: 'approvals', acct: PM, path: '/approvals' },
  { id: 'procurement-list', acct: FIN, path: '/procurement' },
].filter((r) => !ONLY || ONLY.includes(r.id));

const browser = await chromium.launch();
const states = {};
async function login([role, n]) {
  const k = `${role}-${n}`; if (states[k]) return states[k];
  const ctx = await browser.newContext(); const p = await ctx.newPage();
  await p.goto(base + '/login'); await p.getByLabel(/email/i).fill(process.env.PB1_EMAIL ?? `lf-${role}-${n}@perf.test`); await p.getByLabel(/password/i).fill('Passw0rd!dev');
  await p.getByRole('button', { name: /sign in/i }).click(); await p.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 60000 });
  await p.waitForTimeout(2500);
  const st = await ctx.storageState(); await ctx.close();
  const tok = Object.values(st.origins.flatMap((o) => o.localStorage)).find((e) => /auth-token/.test(e.name));
  const sess = JSON.parse(tok.value); // in memory only
  // the shipped profile language for the field is Indonesian (README of scripts/perf): persist it for this account
  await fetch(`${API}/rest/v1/profiles?id=eq.${sess.user.id}`, { method: 'PATCH', headers: { apikey: ANON, authorization: `Bearer ${sess.access_token}`, 'content-type': 'application/json' }, body: JSON.stringify({ locale: 'id' }) });
  return (states[k] = { st, uid: sess.user.id, token: sess.access_token });
}
async function projectId() {
  const a = await login(PM);
  const r = await (await fetch(`${API}/rest/v1/work_orders?select=project_id&id=eq.${wo(241)}`, { headers: { apikey: ANON, authorization: `Bearer ${a.token}` } })).json();
  return r[0]?.project_id;
}
console.error('pre-project'); const PROJECT = await projectId(); console.error('project', PROJECT);

const INIT = () => {
  const p = (window.__p = { lcp: 0, fcp: 0, h1: null, lastMut: 0, long: [] });
  try { new PerformanceObserver((l) => l.getEntries().forEach((e) => (p.lcp = e.startTime))).observe({ type: 'largest-contentful-paint', buffered: true }); } catch { /* entry type not supported */ }
  try { new PerformanceObserver((l) => l.getEntries().forEach((e) => p.long.push([e.startTime, e.duration]))).observe({ type: 'longtask', buffered: true }); } catch { /* entry type not supported */ }
  try { new PerformanceObserver((l) => l.getEntries().forEach((e) => e.name === 'first-contentful-paint' && (p.fcp = e.startTime))).observe({ type: 'paint', buffered: true }); } catch { /* entry type not supported */ }
  const chk = () => { p.lastMut = performance.now(); if (p.h1 == null) { const h = document.querySelector('main h1:not(.sr-only), h1:not(.sr-only)'); if (h && h.getBoundingClientRect().height > 0 && h.textContent.trim()) p.h1 = performance.now(); } };
  new MutationObserver(chk).observe(document, { subtree: true, childList: true, characterData: true });
};

async function open(ctx, url, temp) {
  const page = await ctx.newPage(); await page.addInitScript(INIT);
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable'); await cdp.send('Network.setCacheDisabled', { cacheDisabled: false });
  const THROTTLED = process.env.PB1_THROTTLE !== '0'; // PB1_THROTTLE=0: no CPU or network throttle (the unthrottled comparison)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLED ? 4 : 1 });
  if (THROTTLED) await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 165, downloadThroughput: 1012500, uploadThroughput: 168750, connectionType: 'cellular4g' });
  const R = new Map(); let t0 = null, lastNet = 0, inflight = 0;
  const ms = (t) => (t - t0) * 1000;
  cdp.on('Network.requestWillBeSent', (e) => { if (t0 == null) t0 = e.timestamp; if (e.request.url.startsWith('data:')) return; if (!R.has(e.requestId)) inflight++; R.set(e.requestId, { path: new URL(e.request.url).pathname, q: new URL(e.request.url).search.slice(0, 60), type: e.type, start: ms(e.timestamp), m: e.request.method }); lastNet = performance.now(); });
  cdp.on('Network.responseReceived', (e) => { const r = R.get(e.requestId); if (!r) return; r.status = e.response.status; r.cache = !!e.response.fromDiskCache; const t = e.response.timing; if (t) { r.queue = t.sendStart; r.wait = t.receiveHeadersEnd - t.sendEnd; r.ttfb = t.receiveHeadersEnd; } });
  const fin = (e, bad) => { const r = R.get(e.requestId); if (!r || r.end != null) return; r.end = ms(e.timestamp); r.bytes = e.encodedDataLength ?? 0; if (bad) r.failed = true; inflight--; lastNet = performance.now(); };
  cdp.on('Network.loadingFinished', (e) => fin(e)); cdp.on('Network.loadingFailed', (e) => fin(e, true));
  console.error('open', temp); const began = performance.now();
  await page.goto(url, { waitUntil: 'commit', timeout: 120000 });
  let ok = false;
  while (performance.now() - began < 45000) {
    await new Promise((r) => setTimeout(r, 250));
    let sinceMut; try { sinceMut = await page.evaluate(() => (window.__p?.lastMut ? performance.now() - window.__p.lastMut : 1e9)); } catch { continue; }
    if (inflight <= 0 && performance.now() - lastNet > 1500 && sinceMut > 1500 && performance.now() - began > 2500) { ok = true; break; }
  }
  const d = await page.evaluate(() => ({ marks: performance.getEntriesByType('mark').filter((m) => /^perf:(query:added|Shell|RequireAuth)/.test(m.name)).map((m) => `${Math.round(m.startTime)} ${m.name.replace('perf:', '')}`), ...window.__p, path: location.pathname, title: document.title, h1t: document.querySelector('h1')?.textContent?.trim().slice(0, 60), body: document.body.innerText.length, err: /something went wrong|error/i.test(document.body.innerText.slice(0, 3000)) }));
  const reqs = [...R.values()].filter((r) => r.end != null);
  const api = reqs.filter((r) => /^\/(rest|auth|functions)\//.test(r.path));
  const lastApiEnd = Math.max(0, ...api.map((r) => r.end));
  // main content: all API reads done (reads started so far), and a visible heading
  const main = Math.max(d.h1 ?? 0, lastApiEnd, d.fcp);
  const full = Math.max(main, d.lastMut, ...reqs.map((r) => r.end));
  const scripts = reqs.filter((r) => r.type === 'Script');
  const before = (r) => r.start <= main;
  // critical chain of reads ending last before main: walk back through the latest read that finished before this one started
  const chain = []; let cur = api.filter((r) => r.end <= main).sort((a, b) => b.end - a.end)[0];
  while (cur) { chain.push(cur); const c = cur; cur = api.filter((r) => r.end <= c.start + 5 && r.start < c.start).sort((a, b) => b.end - a.end)[0]; }
  const res = {
    label: LABEL, temp, completed: ok, main: Math.round(main), full: Math.round(full), h1: d.h1 && Math.round(d.h1), lcp: Math.round(d.lcp), fcp: Math.round(d.fcp),
    requests: reqs.filter(before).length, requestsTotal: reqs.length,
    jsKB: +(scripts.filter((r) => r.end <= main).reduce((s, r) => s + r.bytes, 0) / 1024).toFixed(0), jsKBTotal: +(scripts.reduce((s, r) => s + r.bytes, 0) / 1024).toFixed(0),
    jsFromCache: scripts.filter((r) => r.cache || r.bytes === 0).length, jsCount: scripts.length,
    scriptsDone: Math.round(Math.max(0, ...scripts.filter(before).map((r) => r.end))), firstApi: Math.round(Math.min(...api.map((r) => r.start), 1e9)),
    longTaskMs: Math.round(d.long.filter(([s]) => s <= main).reduce((a, [, x]) => a + x, 0)), longTasks: d.long.length,
    chainLen: chain.length, chainWait: Math.round(chain.reduce((s, r) => s + (r.wait ?? 0), 0)), chainTime: Math.round(chain.reduce((s, r) => s + (r.end - r.start), 0)),
    apiCount: api.length, failed: reqs.filter((r) => (r.failed && r.status == null) || r.status >= 400).map((r) => `${r.status ?? 'x'} ${r.path}`).slice(0, 5),
    path: d.path, h1t: d.h1t, bodyLen: d.body, errText: d.err,
    chain: chain.reverse().map((r) => `${r.m} ${r.path.replace('/rest/v1/', '')}${r.q ? '?' : ''} ${Math.round(r.start)}-${Math.round(r.end)} wait ${Math.round(r.wait ?? 0)}`),
    reads: api.filter((r) => r.m !== 'OPTIONS').sort((a, b) => a.start - b.start).map((r) => `${r.m} ${r.path.replace('/rest/v1/', '')}${r.q ? '?' + r.q : ''} ${Math.round(r.start)}-${Math.round(r.end)} wait ${Math.round(r.wait ?? 0)}`),
    marks: d.marks,
    slowestApi: api.map((r) => ({ p: r.path.replace('/rest/v1/', ''), s: Math.round(r.start), e: Math.round(r.end), w: Math.round(r.wait ?? 0) })).sort((a, b) => b.e - b.s - (a.e - a.s)).slice(0, 4),
  };
  await page.close();
  return res;
}

for (const r of ROUTES) {
  const a = await login(r.acct);
  const url = base + r.path.replace('{project}', PROJECT);
  for (let run = 1; run <= RUNS; run++) {
    const ctx = await browser.newContext({ storageState: a.st, viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'en-US', timezoneId: 'UTC', serviceWorkers: 'block' });
    for (const temp of ['cold', 'warm']) {
      const res = { route: r.id, role: r.acct[0], run, ...(await open(ctx, url, temp)) };
      appendFileSync(resolve(out, `${LABEL}.jsonl`), JSON.stringify(res) + '\n');
      console.log(r.id, run, temp, `main ${res.main} full ${res.full} req ${res.requests} js ${res.jsKB}KB`, res.completed ? '' : 'NOT-SETTLED', res.failed.length ? res.failed.join(';') : '');
    }
    await ctx.close();
  }
}
await browser.close();
