// @e2e-isolation: read-only
// Full sweep requires the rich performance seed; the PR subset uses normal seed routes.
import { test, expect, type Browser, type BrowserContext } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { reportBudget, measureReads, selectBudgetRows, applyBaseline } from '../../scripts/perf/read-budget-core.mjs';

interface Ceiling { route: string; role: string; first: number | null; total: number | null; status: string; issue?: string; expectedOutcome: 'content' | 'denied' }
const budget = JSON.parse(readFileSync(new URL('../../docs/perf/read-budget.json', import.meta.url), 'utf8'));
const baseline = JSON.parse(readFileSync(new URL('../../scripts/perf/read-budget-baseline.json', import.meta.url), 'utf8'));
const baselinePairs = new Set(baseline.routes.filter((row: { first: number | null; total: number | null; scrolled?: boolean }) => row.scrolled === true && Number.isInteger(row.first) && Number.isInteger(row.total)).map((row: { route: string; role: string }) => JSON.stringify([row.route, row.role])));
const blocking = process.env.PERF_BUDGET_BLOCKING === '1';
const full = process.env.PERF_BUDGET_FULL === '1';
const rows: Ceiling[] = selectBudgetRows(applyBaseline(budget.routes, baseline.routes), { full, release: process.env.PERF_BUDGET_RELEASE === '1' });
const emails: Record<string, string> = { admin: 'admin@acme.test', executive: 'exec@acme.test', finance: 'finance@acme.test', pm: 'pm@acme.test', engineer: 'engineer@acme.test', field: 'lf-field_user-1@perf.test' };

const sessions = new Map<string, Awaited<ReturnType<BrowserContext['storageState']>>>();
async function session(browser: Browser, baseURL: string, role: string) {
  if (sessions.has(role)) return sessions.get(role)!;
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.goto(`${baseURL}/login`);
    await page.getByLabel(/email/i).fill(emails[role]);
    await page.getByLabel(/password/i).fill('Passw0rd!dev');
    await page.getByRole('button', { name: /sign in/i }).click();
    await page.waitForURL((url) => !url.pathname.startsWith('/login'));
    await page.waitForLoadState('networkidle');
    const state = await context.storageState();
    sessions.set(role, state);
    return state;
  } finally { await context.close(); }
}

for (const ceiling of rows) {
  test(`PERF-BUDGET-001 ${ceiling.role} ${ceiling.route}`, async ({ browser, baseURL }) => {
    test.setTimeout(60000);
    const hasBaseline = baselinePairs.has(JSON.stringify([ceiling.route, ceiling.role]));
    if (!hasBaseline) console.warn(`READ BUDGET ${ceiling.role} ${ceiling.route}: no baseline`);
    const context = await browser.newContext({ storageState: await session(browser, baseURL!, ceiling.role), viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', locale: 'en-US', timezoneId: 'UTC' });
    try {
    const page = await context.newPage();
    let route = ceiling.route;
    if (route.includes(':')) {
      // The locked measurement runner resolves seed ids once and writes this private catalogue.
      const catalogue = JSON.parse(readFileSync(`${process.env.PERF_OUTPUT}/routes.json`, 'utf8'));
      route = catalogue.find((row: { label: string }) => row.label === route)?.path;
      expect(route, 'required rich-seed route fixture').toBeTruthy();
    }
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    const actual = await measureReads(page, new URL(route, baseURL).href, process.env.PERF_API_URL ?? 'http://127.0.0.1:54321', ceiling.expectedOutcome);
    const report = reportBudget(actual, ceiling, hasBaseline, blocking);
    for (const message of report.messages.filter((message: string) => !message.endsWith(': no baseline'))) console.warn(`READ BUDGET ${message}`);
    expect(report.failed, report.messages.join('\n')).toBe(false);
    } finally { await context.close(); }
  });
}
