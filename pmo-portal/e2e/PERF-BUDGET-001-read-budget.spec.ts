// @e2e-isolation: read-only
// Full sweep requires the rich performance seed; the PR subset uses normal seed routes.
import { test, expect, type Browser, type BrowserContext } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { compareBudget, budgetWarnings, measureReads, isUnsettled } from '../../scripts/perf/read-budget-core.mjs';

interface Ceiling { route: string; role: string; first: number | null; total: number | null; status: string; issue?: string; expectedOutcome: 'content' | 'denied' }
const budget = JSON.parse(readFileSync(new URL('../../docs/perf/read-budget.json', import.meta.url), 'utf8'));
const full = process.env.PERF_BUDGET_FULL === '1';
const ranked: Ceiling[] = [...budget.routes].sort((a, b) => (b.total ?? 0) - (a.total ?? 0) || (b.first ?? 0) - (a.first ?? 0));
const worst = [...new Map([...ranked].reverse().map((row) => [row.route, row])).values()];
const rows = full ? ranked : process.env.PERF_BUDGET_RELEASE === '1' ? worst : ranked.filter((row) => !row.route.includes(':') && row.role !== 'field').slice(0, 20);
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
  test(`PERF-BUDGET-001 ${ceiling.role} ${ceiling.route}`, async ({ browser, baseURL }, testInfo) => {
    if (isUnsettled(ceiling)) {
      const notice = `UNSETTLED ${ceiling.role} ${ceiling.route}: ${ceiling.issue}; no ceiling enforced`;
      testInfo.annotations.push({ type: 'unsettled', description: notice });
      console.warn(notice);
      return;
    }
    // ponytail: 180s covers the slowest walk (admin People renders all 3,220 rows: about 215 scroll steps, 53-60s on CI, over 120s on a Mac, 1 Dec); paging it (#3257) is the real fix.
    test.setTimeout(180000);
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
    const actual = await measureReads(page, new URL(route, baseURL).href, 'http://127.0.0.1:54321', ceiling.expectedOutcome);
    for (const warning of budgetWarnings(actual, ceiling)) {
      const message = `${ceiling.role} ${ceiling.route}: ${warning}`;
      console.warn(`READ BUDGET WARNING ${message}`);
      testInfo.annotations.push({ type: 'first-read-warning', description: message });
    }
    expect(compareBudget(actual, ceiling), `${ceiling.role} ${ceiling.route}`).toEqual([]);
    } finally { await context.close(); }
  });
}
