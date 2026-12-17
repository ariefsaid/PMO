// @e2e-isolation: serial — same reason as AC-1117: it asserts the org's company-wide on-hand figures,
// which any parallel-lane spec that creates a project shifts (confirmed on the v0.35 release run).
import { test, expect } from '@playwright/test';
import { login } from '../helpers';
import { overrideProfile, localePatch } from '../support/profile-override';
import { userClient } from '../support/stockFixture';
// The on-hand statuses of src/lib/db/projectTransitions.ts (not imported: that module builds the browser Supabase client, which a Node spec cannot).
const ON_HAND_STATUSES = ['Won, Pending KoM', 'Ongoing Project', 'On Hold', 'Close Out'];

async function pinViewerLocale(page: import('@playwright/test').Page) {
  await overrideProfile(page, localePatch('en'));
}

// AC-701 (+ AC-709 org-scope) — real RPC over the real seed yields org-scoped KPIs in the real UI.
test('AC-701 Executive sees real org-scoped KPI values from the RPC', async ({ page }) => {
  await pinViewerLocale(page);
  await login(page, 'exec@acme.test');
  await expect(page).toHaveURL(/\/$/);
  // #1403 owner ruling: active-contract tile removed; on-hand is the company figure
  const companyFigures = page.getByRole('region', { name: 'Company figures' });
  const contractTile = companyFigures.getByRole('link', { name: 'Contract on hand · excl. tax', exact: true }).locator('xpath=ancestor::*[@data-kpi-tile][1]');
  // The chromium lane creates and moves projects in the same slot before this spec runs, so the seed counts (7 and $33.1M) drift.
  // The oracle is the database: the executive's own dashboard read, taken just before the page is read.
  const exec = await userClient('exec@acme.test');
  const { data: dash, error } = await exec.rpc('get_executive_dashboard');
  expect(error, 'the executive dashboard read').toBeNull();
  const onHandCount = (dash.projects_by_status as Array<{ status: string; count: number }>)
    .filter((row) => ON_HAND_STATUSES.includes(row.status)).reduce((sum, row) => sum + row.count, 0);
  const usd = (dash.on_hand_value_by_currency as Array<{ currency: string; contract_value: number }>).find((row) => row.currency === 'USD');
  expect(onHandCount, 'the org has projects on hand').toBeGreaterThan(0);
  expect(usd, 'the on-hand value has a USD row').toBeDefined();
  const compact = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 }).format(usd!.contract_value);
  // The tile names the signed-contract count explicitly; its count and RPC value remain the oracle.
  await expect(contractTile).toContainText(`${onHandCount} with a signed contract`, { timeout: 20_000 });
  await expect(contractTile).toContainText(compact);
  await expect(contractTile.locator(`[title="$${usd!.contract_value.toLocaleString('en-US')}"]`)).toBeVisible();
});
