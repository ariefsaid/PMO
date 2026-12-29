// @e2e-isolation: serial — flips the organisation-wide needed-by, claim and hide-prices settings on the shared seed org and restores the row it found in finally.
import { test, expect, type Page } from '@playwright/test';
import { signIn, pinEnglishLocale } from '../helpers';
import { ORG_ID, need, serviceClient } from '../support/jobFixtures';

/**
 * #2990 — an Admin turns three settings on where each is changed, and All settings then says On for them. The page reads its states in
 * one request, and a state whose read fails shows nothing instead of Off.
 */
test.setTimeout(150_000);

const COLUMNS = 'po_needed_by_required_from, claim_quantity_over_cap, hide_prices_from_requesters, dsr_stock_issue';
/** The reads the overview's states are made of; the shell's own organisation reads ask for none of these. */
const STATUS_READ = /dsr_stock_issue|qs_report_revenue_enabled|po_needed_by_required_from|claim_quantity_over_cap|work_order_checklist_enabled|org_three_way_match_settings|labour_cost_settings|org_equipment_plan_settings/;

const row = (page: Page, name: string) => page.getByRole('listitem').filter({ has: page.getByRole('link', { name, exact: true }) });

test('an Admin sees on All settings what they turned on, from one read, and a failed read is never shown as Off', async ({ page }) => {
  const db = serviceClient('all settings status');
  const previous = need('read the settings', await db.from('organizations').select(COLUMNS).eq('id', ORG_ID).single());
  try {
    need('start from off', await db.from('organizations').update({ po_needed_by_required_from: null, claim_quantity_over_cap: 'warn', hide_prices_from_requesters: false, dsr_stock_issue: false }).eq('id', ORG_ID).select('id').single());
    const reads: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'GET' && STATUS_READ.test(request.url())) reads.push(decodeURIComponent(request.url()));
    });
    await pinEnglishLocale(page);
    await signIn(page, 'admin@acme.test');

    await page.goto('/administration/all-settings');
    for (const name of ['Order needed-by date', 'Claims over the claimable quantity', 'Hide prices from requesters', 'Site reports post stock', 'Three-way match', 'Labour cost', 'Monthly equipment plan']) {
      await expect(row(page, name).getByText(/^(On|Off)$/)).toBeVisible();
    }
    await expect(row(page, 'Order needed-by date').getByText('Off', { exact: true })).toBeVisible();
    await expect(row(page, 'Claims over the claimable quantity').getByText('Off', { exact: true })).toBeVisible();
    test.info().annotations.push({ type: 'status reads', description: reads.join('\n') });
    expect(reads).toHaveLength(1);

    // Turn each on from the page its row opens.
    await row(page, 'Claims over the claimable quantity').getByRole('link').click();
    await page.getByRole('switch', { name: 'Refuse claims over the claimable quantity' }).click();
    await page.getByRole('button', { name: 'Save changes', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Save changes', exact: true })).toHaveCount(0);
    await page.goto('/administration/accounting#order-needed-by-heading');
    await page.getByRole('switch', { name: 'Require a needed-by date before an order is sent' }).click();
    await page.getByRole('button', { name: 'Hide prices from requesters' }).click();
    await page.getByRole('button', { name: 'Save changes', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Save changes', exact: true })).toHaveCount(0);
    const saved = need('read what was saved', await db.from('organizations').select(COLUMNS).eq('id', ORG_ID).single());
    expect(saved).toMatchObject({ claim_quantity_over_cap: 'block', hide_prices_from_requesters: true });
    expect(saved.po_needed_by_required_from).not.toBeNull();

    // The overview, opened without a reload, already knows.
    await page.getByRole('link', { name: 'All settings', exact: true }).click();
    for (const name of ['Order needed-by date', 'Claims over the claimable quantity', 'Hide prices from requesters']) {
      await expect(row(page, name).getByText('On', { exact: true })).toBeVisible();
    }

    // One setting's read is refused: that row says nothing, its neighbours keep their state.
    await page.route((url) => /dsr_stock_issue/.test(url.search), (route) => route.fulfill({ status: 403, json: { code: '42501', message: 'refused' } }));
    await page.reload();
    await expect(row(page, 'Labour cost').getByText(/^(On|Off)$/)).toBeVisible();
    await expect(row(page, 'Claims over the claimable quantity').getByText('On', { exact: true })).toBeVisible();
    await expect(row(page, 'Site reports post stock').getByRole('link')).toBeVisible();
    await expect(row(page, 'Site reports post stock').getByText(/^(On|Off)$/)).toHaveCount(0);
  } finally {
    need('restore the settings', await db.from('organizations').update(previous).eq('id', ORG_ID).select('id').single());
  }
});
