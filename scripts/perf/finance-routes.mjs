#!/usr/bin/env node
// Finance routes (speed build 6): cold and warm opens of /finance, /finance/reports and /finance/receivables, a copy of pb1-routes.mjs
// (branch tmp/pb1-baseline) with the account and routes of the Finance role. pb1: cold and warm opens of selected routes on a throttled phone profile (4x CPU, Chrome DevTools Fast 4G),
// one signed-in job role per route, on the LOCAL stack seeded by large-org-seed.sql + large-org-field-seed.sql.
// usage (repo root, SUPABASE_ANON_KEY set, local stack seeded with large-org-seed.sql [+ field seed], production bundle behind pb1-headers-proxy):
//   PB1_URL=http://127.0.0.1:3219 PB1_OUT=<private dir outside the repo> [PB1_RUNS=5] [PB1_LABEL=before|after] [PB1_NOTHROTTLE=1 for the 1x run] [FIN_EMAIL=finance@acme.test] node scripts/perf/finance-routes.mjs
// Cold = first open in a fresh browser context with an empty HTTP cache (a release just shipped). Warm = a second page load of
// the same route in that context (HTTP cache filled). main content = first moment with every API read finished and a visible
// heading (the app's own route_first_data rule seen from outside); whole screen = last network or DOM activity before 1.5 s of
// silence. Output files hold request paths and timings only (no tokens); keep them out of git anyway.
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


const FINA = [process.env.FIN_EMAIL ?? 'finance@acme.test', 0];
const ROUTES = [
  { id: 'fin-hub', acct: FINA, path: '/finance' },
  { id: 'fin-reports', acct: FINA, path: '/finance/reports' },
  { id: 'fin-receivables', acct: FINA, path: '/finance/receivables' },
].filter((r) => !ONLY || ONLY.includes(r.id));

const browser = await chromium.launch();
const states = {};
async function login([role, n]) {
  const k = `${role}-${n}`; const email = role.includes('@') ? role : `lf-${role}-${n}@perf.test`; if (states[k]) return states[k];
  const ctx = await browser.newContext(); const p = await ctx.newPage();
  await p.goto(base + '/login'); await p.getByLabel(/email/i).fill(email); await p.getByLabel(/password/i).fill('Passw0rd!dev');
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
const PROJECT = null;

const INIT = () => {
  const p = (window.__p = { lcp: 0, fcp: 0, h1: null, lastMut: 0, long: [] });
  try { new PerformanceObserver((l) => l.getEntries().forEach((e) => (p.lcp = e.startTime))).observe({ type: 'largest-contentful-paint', buffered: true }); } catch {}
  try { new PerformanceObserver((l) => l.getEntries().forEach((e) => p.long.push([e.startTime, e.duration]))).observe({ type: 'longtask', buffered: true }); } catch {}
  try { new PerformanceObserver((l) => l.getEntries().forEach((e) => e.name === 'first-contentful-paint' && (p.fcp = e.startTime))).observe({ type: 'paint', buffered: true }); } catch {}
  const chk = () => { p.lastMut = performance.now(); if (p.h1 == null) { const h = document.querySelector('main h1:not(.sr-only), h1:not(.sr-only)'); if (h && h.getBoundingClientRect().height > 0 && h.textContent.trim()) p.h1 = performance.now(); } };
  new MutationObserver(chk).observe(document, { subtree: true, childList: true, characterData: true });
};

async function open(ctx, url, temp) {
  const page = await ctx.newPage(); await page.addInitScript(INIT);
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable'); await cdp.send('Network.setCacheDisabled', { cacheDisabled: false });
  if (!process.env.PB1_NOTHROTTLE) await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  if (!process.env.PB1_NOTHROTTLE) await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 165, downloadThroughput: 1012500, uploadThroughput: 168750, connectionType: 'cellular4g' });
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
    let sinceMut = 1e9; try { sinceMut = await page.evaluate(() => (window.__p?.lastMut ? performance.now() - window.__p.lastMut : 1e9)); } catch { continue; }
    if (inflight <= 0 && performance.now() - lastNet > 1500 && sinceMut > 1500 && performance.now() - began > 2500) { ok = true; break; }
  }
  const d = await page.evaluate(() => ({ ...window.__p, path: location.pathname, title: document.title, h1t: document.querySelector('h1')?.textContent?.trim().slice(0, 60), body: document.body.innerText.length, err: /something went wrong|error/i.test(document.body.innerText.slice(0, 3000)) }));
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
    timeline: api.filter((r) => r.m !== 'OPTIONS').sort((a, b) => a.start - b.start).map((r) => `${r.m} ${r.path.replace('/rest/v1/', '')}${/rpc/.test(r.path) ? '' : r.q.slice(0, 40)} ${Math.round(r.start)}-${Math.round(r.end)} w${Math.round(r.wait ?? 0)} ${r.bytes}B`),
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
// medians per route and temperature (ms), from this label's own file
import { readFileSync } from 'node:fs';
const rows = readFileSync(resolve(out, `${LABEL}.jsonl`), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const med = (xs) => { const a = [...xs].sort((x, y) => x - y); return a[Math.floor(a.length / 2)]; };
for (const route of [...new Set(rows.map((r) => r.route))]) for (const temp of ['cold', 'warm']) {
  const g = rows.filter((r) => r.route === route && r.temp === temp);
  if (g.length) console.log(`MEDIAN ${LABEL} ${route} ${temp} runs ${g.length} main ${med(g.map((r) => r.main))} full ${med(g.map((r) => r.full))} reads ${med(g.map((r) => r.apiCount))} chain ${med(g.map((r) => r.chainLen))}`);
}
