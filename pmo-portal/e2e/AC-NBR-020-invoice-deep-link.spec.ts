// @e2e-isolation: read-only — opens a seeded invoice by deep link and holds the list request; no DB writes.
/**
 * AC-NBR-020 (#2197) — Given a Finance user and a slow invoice-list request, when they open an invoice deep
 * link, the invoice record shows before the list request finishes.
 * Goal oracle: the invoice number heading is visible while the list read is still held.
 */
import { test, expect } from '@playwright/test';
import { signIn } from './helpers';

const SEEDED_INVOICE_ID = 'b5000000-0000-0000-0000-000000000001';
const SEEDED_INVOICE_NUMBER = 'DEMO-SI-2402-001';

test('AC-NBR-020 invoice deep link shows the record before the list request finishes', async ({ page }) => {
  await signIn(page, 'finance@acme.test');
  // Warm the dev bundle first so the timing below measures the data reads, not a cold compile.
  // The page is booted when its own list read has answered, not after a fixed wait on a cold, loaded runner.
  const listRead = page.waitForResponse((res) => /\/rest\/v1\/sales_invoices\?/.test(res.url()));
  await page.goto('/sales-invoices');
  await listRead;
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  // The list page's own reads start just after its heading shows: let them finish, or one of them is caught by the hold below
  // and its release is mistaken for the deep link's list read being released.
  await page.waitForLoadState('networkidle');
  // The list read stays held until the record's visibility has been observed, however long the runner takes
  // to boot the page: no timer decides when the list may finish.
  let releaseList!: () => void;
  const listHeld = new Promise<void>((resolve) => { releaseList = resolve; });
  let listReleasedAt = 0;
  await page.route(/\/rest\/v1\/sales_invoices\?/, async (route) => {
    const url = route.request().url();
    // Hold the list read only; the by-id read carries an id filter and goes straight through.
    if (/[?&]id=eq\./.test(url)) return route.continue();
    await listHeld;
    listReleasedAt = Date.now();
    return route.continue();
  });
  try {
    await page.goto(`/sales-invoices/${SEEDED_INVOICE_ID}`);
    await expect(page.getByText(SEEDED_INVOICE_NUMBER).first()).toBeVisible({ timeout: 20_000 });
    expect(listReleasedAt, 'the record showed while the list request was still held').toBe(0);
  } finally {
    releaseList();
  }
});
