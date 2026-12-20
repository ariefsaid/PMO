#!/usr/bin/env node
// Open-time probe for the installed app's file cache (#3027). Slow-device profile: CPU 4x, Fast 4G
// (CDP: 165 ms latency, 1,012,500 B/s down, 168,750 B/s up) on the page. Serve a PRODUCTION build with
// scripts/perf/serve-dist.mjs (it applies public/_headers). Five runs per case, medians printed.
//
//   node scripts/perf/app-file-cache.mjs <label> <base url> <runs> <out.json> <route> [<route> ...]
//
// Cases per route:
//   first     fresh browser profile, nothing kept (signed-in session restored)
//   second    same profile reopened after the first open finished (HTTP cache + app files kept)
//   evicted   as second, but the browser's HTTP cache is cleared first (the device reclaimed it); app files remain
//   offline   as second, with no network at all
// Milestones (ms from navigation start): frame = the signed-in shell's navigation is visible, or (no signal) the app's own
// existing "check your connection" state is; settled = frame visible and
// no request in flight for 500 ms. A case that never reaches the frame within 20 s records null.
/* global document */
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const { chromium } = createRequire(path.join(ROOT, 'pmo-portal/package.json'))('@playwright/test');
const [label, base, runsArg, outFile, ...routes] = process.argv.slice(2);
const runs = Number(runsArg);
const email = process.env.PERF_USER || 'exec@acme.test';
const password = process.env.PERF_PASSWORD || 'Passw0rd!dev';
const FRAME_TIMEOUT = 20_000;

const browser = await chromium.launch({ headless: true });

async function signedInState() {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, ignoreHTTPSErrors: true });
  const page = await ctx.newPage();
  await page.goto(`${base}/login`);
  await page.getByLabel(/email/i).fill(email);
  await page.getByLabel(/password/i).fill(password);
  await page.getByRole('button', { name: /sign in/i }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30_000 });
  const state = await ctx.storageState();
  await ctx.close();
  return state;
}

async function throttle(page, offline = false) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await cdp.send('Network.emulateNetworkConditions', { offline, latency: 165, downloadThroughput: 1_012_500, uploadThroughput: 168_750 });
  return cdp;
}

/** One open of `route`; returns { frame, settled, shown } in ms (null when the frame never appears). */
async function open(page, route) {
  let inflight = 0;
  let lastQuiet;
  page.on('request', () => { inflight += 1; });
  const done = () => { inflight = Math.max(0, inflight - 1); lastQuiet = Date.now(); };
  page.on('requestfinished', done);
  page.on('requestfailed', done);
  const t0 = Date.now();
  let frame = null;
  let settled = null;
  try {
    await page.goto(`${base}${route}`, { waitUntil: 'commit', timeout: FRAME_TIMEOUT });
    await page.locator('nav:visible, [role=navigation]:visible, :text("Check your connection")').first().waitFor({ state: 'visible', timeout: FRAME_TIMEOUT });
    frame = Date.now() - t0;
    lastQuiet = Date.now();
    while (Date.now() - t0 < FRAME_TIMEOUT) {
      if (inflight === 0 && Date.now() - lastQuiet >= 500) { settled = lastQuiet - t0; break; }
      await page.waitForTimeout(50);
    }
  } catch { /* the frame never appeared */ }
  const shown = await page.evaluate(() => (document.body.innerText || '').replace(/\s+/g, ' ').slice(0, 160)).catch(() => '');
  return { frame, settled, shown };
}

const median = (xs) => { const v = xs.filter((x) => x !== null).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : null; };
const state = await signedInState();
const results = {};

for (const route of routes) {
  const rows = { first: [], second: [], evicted: [], offline: [] };
  for (let i = 0; i < runs; i += 1) {
    const ctx = await browser.newContext({ storageState: state, viewport: { width: 390, height: 844 }, ignoreHTTPSErrors: true });
    let page = await ctx.newPage();
    await throttle(page);
    rows.first.push(await open(page, route));
    // let the installed app finish keeping its files (a no-op for a build that keeps none)
    await page.waitForTimeout(6000);
    await page.close();

    page = await ctx.newPage();
    await throttle(page);
    rows.second.push(await open(page, route));
    await page.close();

    page = await ctx.newPage();
    const evictingCdp = await throttle(page);
    await evictingCdp.send('Network.clearBrowserCache');
    rows.evicted.push(await open(page, route));
    await page.close();

    page = await ctx.newPage();
    await throttle(page, true);
    rows.offline.push(await open(page, route));
    await ctx.close();
  }
  results[route] = rows;
  for (const [name, list] of Object.entries(rows)) {
    console.log(`${label} ${route} ${name}: frame median ${median(list.map((r) => r.frame))} ms, settled median ${median(list.map((r) => r.settled))} ms, frames ${list.filter((r) => r.frame !== null).length}/${list.length}`);
  }
  console.log(`${label} ${route} offline shows: ${rows.offline[0].shown}`);
}
fs.writeFileSync(outFile, JSON.stringify({ label, base, runs, results }, null, 1));
await browser.close();
