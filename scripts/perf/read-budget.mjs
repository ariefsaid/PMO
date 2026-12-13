#!/usr/bin/env node
// LOCAL ONLY. Run under with-db-lock.sh against a production preview.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync, appendFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { applyBaseline, compareBudget, lowerBudget, measureReads, measurePairs, expectedOutcome, capturedBaseline } from './read-budget-core.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const budgetPath = `${root}docs/perf/read-budget.json`;
const baselinePath = `${root}scripts/perf/read-budget-baseline.json`;
const catalogue = JSON.parse(readFileSync(budgetPath, 'utf8'));
const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
const budget = { ...catalogue, routes: applyBaseline(catalogue.routes, baseline.routes) };
const base = process.env.PERF_URL ?? 'https://127.0.0.1:4173';
const apiOrigin = process.env.PERF_API_URL ?? 'http://127.0.0.1:54321';
// https because the read budget measures the app as production serves it (HTTP/2, #3415); the
// self-signed certificate is accepted below via --ignore-certificate-errors.
if (!/^https?:\/\/(127\.0\.0\.1|localhost):\d+$/u.test(base)) throw new Error('local preview only');
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/u.test(apiOrigin)) throw new Error('local Supabase API only');
if (!process.env.PMO_DB_LOCK_HELD) throw new Error('Run under scripts/with-db-lock.sh');
process.env.PERF_OUTPUT ??= '/tmp/pmo-read-budget';
mkdirSync(process.env.PERF_OUTPUT, { recursive: true });
const { buildRoutes, resolveIds } = await import('./read-budget-routes.mjs');
const routes = buildRoutes(resolveIds());
writeFileSync(`${process.env.PERF_OUTPUT}/routes.json`, JSON.stringify(routes));
if (process.argv.includes('--prepare')) process.exit(0);
const { chromium } = createRequire(`${root}pmo-portal/package.json`)('@playwright/test');
const browser = await chromium.launch({ args: ['--ignore-certificate-errors'] });
export const accounts = { admin: 'admin@acme.test', executive: 'exec@acme.test', finance: 'finance@acme.test', pm: 'pm@acme.test', engineer: 'engineer@acme.test', field: 'lf-field_user-1@perf.test' };
try {
  const sessions = {};
  const sessionErrors = {};
  for (const [role, email] of Object.entries(accounts)) {
    const ctx = await browser.newContext();
    try {
      const page = await ctx.newPage();
      await page.goto(`${base}/login`);
      await page.getByLabel(/email/i).fill(email);
      await page.getByLabel(/password/i).fill(process.env.PERF_PASSWORD ?? 'Passw0rd!dev');
      await page.getByRole('button', { name: /sign in/i }).click();
      await page.waitForURL((url) => !url.pathname.startsWith('/login'));
      await page.waitForLoadState('networkidle');
      sessions[role] = await ctx.storageState();
    } catch (error) { sessionErrors[role] = error.message; } finally { await ctx.close(); }
  }
  const initialize = process.argv.includes('--initialize');
  const capture = process.argv.includes('--capture');
  if (initialize && (baseline.routes.length || process.env.PERF_ROUTE || process.env.PERF_ROLE)) throw new Error('initialization requires a complete, previously unmeasured baseline');
  if (capture && (process.env.PERF_ROUTE || process.env.PERF_ROLE)) throw new Error('capture requires the complete catalogue');
  if (capture) rmSync(`${process.env.PERF_OUTPUT}/full-baseline.json`, { force: true });
  const selected = budget.routes.filter((row) =>
    (!process.env.PERF_ROUTE || row.route.includes(process.env.PERF_ROUTE))
    && (!process.env.PERF_ROLE || row.role === process.env.PERF_ROLE));
  const { results, failures: loadFailures } = await measurePairs(selected, async (ceiling) => {
    const route = routes.find((row) => row.label === ceiling.route);
    const url = `${base}${route?.path ?? ceiling.route}`;
    try {
      if (!route || route.missing) throw new Error('missing seed fixture');
      if (sessionErrors[ceiling.role]) throw new Error(`sign-in failed: ${sessionErrors[ceiling.role]}`);
      if (ceiling.expectedOutcome !== expectedOutcome(ceiling.route, ceiling.role)) throw new Error('catalogue outcome disagrees with access contract');
      const ctx = await browser.newContext({ storageState: sessions[ceiling.role], viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', timezoneId: 'UTC', locale: 'en-US' });
      try {
        const page = await ctx.newPage();
        const cdp = await ctx.newCDPSession(page);
        await cdp.send('Network.enable');
        await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
        const actual = await measureReads(page, url, apiOrigin, ceiling.expectedOutcome);
        appendFileSync(`${process.env.PERF_OUTPUT}/measurements.jsonl`, `${JSON.stringify({ route: ceiling.route, role: ceiling.role, expectedOutcome: ceiling.expectedOutcome, ...actual })}\n`);
        console.log(`${ceiling.role} ${ceiling.route} first=${actual.first} total=${actual.total} outcome=${ceiling.expectedOutcome}`);
        return { expectedOutcome: ceiling.expectedOutcome, ...actual };
      } finally { await ctx.close(); }
    } catch (error) {
      throw new Error(`${url}: walkSteps=${error.walkSteps ?? 0}: ${error.message}`, { cause: error });
    }
  });
  writeFileSync(`${process.env.PERF_OUTPUT}/measurements.json`, JSON.stringify(results, null, 2));
  writeFileSync(`${process.env.PERF_OUTPUT}/failures.json`, JSON.stringify(loadFailures, null, 2));
  if (capture) {
    const complete = capturedBaseline(selected, results, loadFailures);
    writeFileSync(`${process.env.PERF_OUTPUT}/full-baseline.json`, `${JSON.stringify(complete, null, 2)}\n`);
    console.log(`Captured ${complete.routes.length} scrolled pairs in ${process.env.PERF_OUTPUT}/full-baseline.json`);
  }
  const table = ['| Route | Role | Outcome | First | Total | Gap to 8 | Gap to 15 |', '|---|---|---|---:|---:|---:|---:|', ...results.map((r) => `| ${r.route} | ${r.role} | ${r.expectedOutcome} | ${r.first} | ${r.total} | ${Math.max(0, r.first - 8)} | ${Math.max(0, r.total - 15)} |`)];
  writeFileSync(`${process.env.PERF_OUTPUT}/table.md`, `${table.join('\n')}\n`);
  if (!capture) {
  if (loadFailures.length && initialize) throw new Error(`${loadFailures.length} pairs failed after measuring all ${selected.length}:\n${loadFailures.join('\n')}`);
  const failures = [...loadFailures];
  for (const ceiling of budget.routes) {
    const actual = results.find((r) => r.route === ceiling.route && r.role === ceiling.role);
    if (!actual) continue;
    if (initialize) {
      baseline.routes.push({ route: ceiling.route, role: ceiling.role, first: actual.first, total: actual.total });
      continue;
    }
    failures.push(...compareBudget(actual, ceiling).map((f) => `${ceiling.route} ${ceiling.role}: ${f}`));
    if (process.argv.includes('--write')) {
      const index = baseline.routes.findIndex((row) => row.route === ceiling.route && row.role === ceiling.role);
      const lowered = lowerBudget(ceiling, actual);
      const matched = lowered.first === actual.first && lowered.total === actual.total;
      const previous = index >= 0 ? baseline.routes[index] : undefined;
      const wasScrolled = previous?.scrolled === true && previous.first === lowered.first && previous.total === lowered.total;
      const row = { route: ceiling.route, role: ceiling.role, first: lowered.first, total: lowered.total, ...((matched || wasScrolled) ? { scrolled: true } : {}) };
      if (index < 0) baseline.routes.push(row); else baseline.routes[index] = row;
    }
  }
  if (initialize || process.argv.includes('--write')) writeFileSync(baselinePath, `${JSON.stringify(baseline, null, 2)}\n`);
  if (failures.length) throw new Error(failures.join('\n'));
  }
} finally { await browser.close(); }
