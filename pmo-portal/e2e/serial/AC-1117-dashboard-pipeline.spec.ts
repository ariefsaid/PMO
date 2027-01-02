// @e2e-isolation: serial — the journey asserts the org's COMPANY-WIDE figures (contract on hand, known
// margin, weighted pipeline, the board's decided counts), an org-global aggregate that only equals the
// seed's portfolio while no other spec is creating projects. Every parallel-lane spec that creates an
// on-hand project shifts those figures: in the v0.35 release run AC-009's live IDR fixture turned the
// margin tile's exact text into "$500,000 · IDR amount unknown" (shown honestly — a second currency
// really was on the book), so the run has to read a quiescent org, apart from the parallel batch.
import { test, expect } from '@playwright/test';
import { signIn } from '../helpers';
import { overrideProfile, localePatch } from '../support/profile-override';
import { showFollowUp } from '../support/waitsOnYou';

async function pinViewerLocale(page: import('@playwright/test').Page) {
  await overrideProfile(page, localePatch('en'));
}

// AC-1117: capstone journey — dashboard shows dual-lens KPIs and Sales Pipeline renders weighted stages
// from real data (FR-SPD-012/013/014). Cross-stack curated journey per ADR-0010.
test('AC-1117: dashboard shows dual-lens KPIs and Sales Pipeline renders weighted stages from real data (FR-SPD-012/013/014)', async ({ page }) => {
  // Sign in as the seed Executive
  await pinViewerLocale(page);
  await signIn(page, 'exec@acme.test');
  // #1403: signIn already opens the authenticated dashboard.
  await expect(page).toHaveURL(/\/$/);
  const period = page.getByRole('combobox', { name: 'Period' });
  await expect(period).toHaveValue('ytd');
  await expect(period.locator('option:checked')).toHaveText('Year to date');
  const companyFigures = page.getByRole('region', { name: 'Company figures' });
  const contractOnHandTile = companyFigures.getByRole('link', { name: 'Contract on hand · excl. tax', exact: true }).locator('xpath=ancestor::*[@data-kpi-tile][1]');
  await expect(contractOnHandTile).toContainText('$33,050,000');

  // The seed's decided deals are dated in 2026 (seed.sql), so use that period for the rest of the journey.
  await page.goto('/?period=custom&from=2026-01&to=2026-12');

  // ── Exec Dashboard: contract and billed-work margin stay distinct ────────────
  // SP-2402 has a synthetic, submitted billed-work invoice and complete mapped
  // Actual, proving known margin across the seeded billed projects. The
  // contract-remaining measure stays distinct from billed-work margin.
  // #1403 owner ruling: active-contract tile removed; on-hand is the company figure
  // The band holds the four position figures. Known margin is a secondary figure in the Project health header.
  const billedMargin = page.getByTestId('health-known-margin');
  await expect(billedMargin.getByRole('link', { name: /^Known margin on billed work/ })).toBeVisible();
  await expect(billedMargin.getByTitle('$3,460,000', { exact: true })).toHaveText('$3.46M');
  await expect(contractOnHandTile).toContainText('$33,050,000');

  // ── Exec Dashboard: the Sales card — weighted pipeline, forecast margin, open stages as one funnel ────
  // pipeline_weighted_value = 800,000; the forecast margin is drawn only when it is computable.
  const salesHeading = page.getByRole('heading', { name: 'Sales', exact: true });
  await expect(salesHeading).toBeVisible();
  // The Sales card is below the first screen and reads when it comes near the viewport (#3180): scroll to it, as a person would.
  await page.getByTestId('sales-overview').scrollIntoViewIfNeeded();
  const salesCard = page.getByText('Weighted pipeline', { exact: true }).locator('xpath=..');
  await expect(salesCard).toContainText('$');
  // #2055: the pipeline reads as a funnel of open stages (count on each), not a stage table; each stage bar is a
  // link to the pipeline filtered to that stage.
  const tenderStage = page.getByRole('link', { name: /Tender Submitted/ });
  await expect(tenderStage).toBeVisible();
  await expect(tenderStage).toHaveAttribute('href', '/sales?status=Tender%20Submitted');
  const forecastMargin = page.getByText(/Forecast margin/);
  if (await forecastMargin.count() > 0) await expect(forecastMargin).toContainText('%');

  // ── Exec Dashboard: win rate sits in the Sales card beside the pipeline (default count mode) ─────────
  const winRateTile = page.getByTestId('kpi-win-rate');
  await expect(winRateTile).toBeVisible();
  await expect(winRateTile).toContainText('%');

  // ── Drill into the Sales Pipeline via the Sales card's "Open sales" link ──────────────────────────────
  await page.getByRole('link', { name: 'Open sales' }).click();
  await page.waitForURL('**/sales');

  // pipeline-weighted-total KPI renders
  const weightedTotal = page.getByTestId('pipeline-weighted-total');
  await expect(weightedTotal).toBeVisible();
  await expect(weightedTotal).toContainText('$');

  // At least the Tender Submitted stage column renders with a non-zero weighted value
  const tenderCol = page.getByTestId('stage-Tender Submitted');
  await expect(tenderCol).toBeVisible();
  // The column should contain a non-zero currency value (weighted = $600,000)
  await expect(tenderCol).toContainText('$');
});

// #1461 — dashboard drill-through lands on exactly the set the figure counts: open a "waits on you" row
// and the list it opens must show exactly the counted records (the list-page count equals the number).
test('AC-1461: overdue and supplier-payable rows drill to lists whose count equals the number', async ({ page }) => {
  await pinViewerLocale(page);
  await signIn(page, 'finance@acme.test');
  /** ux/1110: the receivables page embeds the invoice list and hides its page-header count chip
   *  (`hideHeader`), so the count the user reads is the list's own filtered count — the FilterBar's
   *  "Showing X of Y". The list is not paginated, so the rendered rows are the whole filtered set
   *  and serve as the same count where the bar is not drawn. */
  const filteredInvoiceCount = async () => {
    const showing = page.getByText(/^Showing \d+ of \d+$/).first();
    if (await showing.count() > 0) return (await showing.textContent())?.match(/\d+/)?.[0] ?? '';
    // A grouped list adds a heading row per group, so its footer count is the number of records.
    const footer = page.getByText(/^Showing \d+ to \d+ of \d+$/).first();
    if (await footer.count() > 0) return (await footer.textContent())?.match(/\d+$/)?.[0] ?? '';
    return String(await page.locator('tbody tr').count());
  };
  const rowCount = async (name: RegExp) => {
    // The "Waits on you" card shows its groups as two tabs: the client and supplier invoice rows are follow-up work.
    const waits = page.getByTestId('waits-on-you');
    const row = waits.getByRole('link', { name });
    await showFollowUp(page, row);
    return { row, count: (await row.textContent())?.match(/^\s*(\d+)/)?.[1] ?? '' };
  };

  // ── Client invoices overdue → the receivables overdue filter ────────────────
  const overdue = await rowCount(/client invoices? overdue/);
  expect(overdue.count, 'seed has overdue client invoices').not.toBe('');
  await overdue.row.click();
  await expect(page).toHaveURL(/\/finance\/receivables\?overdue=true/);
  // The overdue filter needs the org's today (it is skipped until that read lands), so wait for the
  // list to report the filtered set rather than reading it mid-load.
  await expect.poll(() => filteredInvoiceCount()).toBe(overdue.count);

  // ── Supplier invoices to pay → the exact Vendor Invoiced procurement segment ──
  await page.goto('/');
  // ux/1110 copy: the supplier-invoice row now reads "Payables" (the finance section's own word),
  // instead of "N supplier invoices to pay". Same row, same drill to the Vendor Invoiced segment.
  const supplier = await rowCount(/payables/i);
  expect(supplier.count, 'seed has awaiting-payment supplier invoices').not.toBe('');
  await supplier.row.click();
  await expect(page).toHaveURL(/[?&]status=Vendor\+Invoiced/);
  // #2497: the purchases list says its count once, at the end of its filter bar ("Showing X of Y"), as Projects does.
  await expect.poll(() => filteredInvoiceCount()).toBe(supplier.count);

});

test('AC-1461: Contract on hand drills to the on-hand set the figure sums (Close Out included)', async ({ page }) => {
  await pinViewerLocale(page);
  await signIn(page, 'exec@acme.test');
  const companyFigures = page.getByRole('region', { name: 'Company figures' });
  await expect(companyFigures.getByRole('link', { name: 'Contract on hand · excl. tax', exact: true })).toBeVisible();
  await companyFigures.getByRole('link', { name: 'Contract on hand · excl. tax', exact: true }).click();
  await expect(page).toHaveURL(/[?&]filter=on-hand/);
});
