#!/usr/bin/env node
// Warm-open probe (#3021): the same browser profile reopens a route, device copy off vs on, on the same build.
// Inputs: PERF_URL (default http://localhost:4173), PERF_EMAIL, PERF_PASSWORD, PERF_ROUTE, PERF_READY (text that
// shows the screen's own data), PERF_RUNS (default 5). Throttle: 4x CPU + Chrome DevTools Fast 4G.
// Prints one JSON line per mode with the median ms from navigation start to PERF_READY visible.
// Local stack only, like the other probes in this folder.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const { chromium } = createRequire(path.join(ROOT, 'pmo-portal/package.json'))('@playwright/test');
const { PERF_EMAIL: email, PERF_PASSWORD: password, PERF_ROUTE: route, PERF_READY: ready } = process.env;
if (!email || !password || !route || !ready) throw Error('Supply PERF_EMAIL, PERF_PASSWORD, PERF_ROUTE and PERF_READY');
const base = process.env.PERF_URL ?? 'http://localhost:4173';
if (!['localhost', '127.0.0.1'].includes(new URL(base).hostname)) throw Error('Probe requires the local stack');
const runs = Number(process.env.PERF_RUNS ?? 5);
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

const browser = await chromium.launch();
try {
  for (const keep of ['off', 'on']) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block' });
    const page = await context.newPage();
    await page.goto(base + '/login');
    await page.evaluate((v) => localStorage.setItem('keep-screens', v), keep);
    await page.getByLabel(/email/i).fill(email);
    await page.getByLabel(/password/i).fill(password);
    await page.getByRole('button', { name: /sign in/i }).click();
    await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 60_000 });
    // First open fills the browser cache (and, when on, the device copy); then wait out the 2 s write throttle.
    await page.goto(base + route);
    await page.getByText(ready).first().waitFor({ timeout: 60_000 });
    await page.waitForTimeout(3000);
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 165, downloadThroughput: 1_012_500, uploadThroughput: 168_750 });
    const times = [];
    for (let run = 0; run < runs; run++) {
      const started = Date.now();
      await page.goto(base + route, { waitUntil: 'commit' });
      await page.getByText(ready).first().waitFor({ timeout: 60_000 });
      times.push(Date.now() - started);
      await page.waitForTimeout(3000);
    }
    console.log(JSON.stringify({ route, deviceCopy: keep, runs: times, medianMs: median(times) }));
    await context.close();
  }
} finally {
  await browser.close();
}
