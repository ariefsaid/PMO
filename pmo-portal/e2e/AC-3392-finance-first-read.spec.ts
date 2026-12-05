// @e2e-isolation: self-isolated — owns its organisation, Finance login, project and open invoice; removes them in finally.
import { test, expect, type Request } from '@playwright/test';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { need, ok, runId, serviceClient } from './support/jobFixtures';
import { orgDay } from './support/orgDay';
import { addMonths } from '../src/lib/reports/months';
import { waitForFonts } from './helpers';

/**
 * #3392 — the Finance page's first read must not wait for the chart library.
 *
 * The revenue trend statically pulled recharts into the Finance page's module graph, so the page
 * could not mount — and its primary `sales_invoices` read could not start — until that chunk had
 * downloaded. This journey signs in as Finance, holds ONLY the chart library's response, and
 * requires the invoice read to start and the receivable figure to appear while it is still held.
 * Releasing the library then shows the chart. The assertion is the customer's goal (the figures
 * Finance came for), never the mechanism: if the read waits for the chart, the bounded wait fails.
 */
test.use({ serviceWorkers: 'block' });
test.setTimeout(180_000);

const INVOICE_AMOUNT = 250_000;

/**
 * The Finance page's PRIMARY invoice list read (useFinancePosition), issued by the /finance
 * document — not the shell's lean overdue badge read, which is a different query on the same
 * table and would pass the oracle before the page had mounted at all.
 */
function isPrimaryInvoiceList(request: Request): boolean {
  if (request.method() !== 'GET') return false;
  const url = request.url();
  if (!url.includes('/rest/v1/sales_invoices?')) return false;
  if (!url.includes('sales_invoice_authors')) return false;
  try {
    return new URL(request.frame().url()).pathname === '/finance';
  } catch {
    return false;
  }
}

test('AC-3392 a Finance login sees the receivable figure while the chart library is held, then the chart', async ({ page }) => {
  const db = serviceClient('#3392 chart gate');
  const orgId = crypto.randomUUID();
  const tag = runId('c3392');
  let finance: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;

  try {
    ok('organisation', await db.from('organizations').insert({
      id: orgId, name: tag, built_in_roles_enabled: true, default_currency: 'USD',
    }));
    finance = await createJobRoleUser(db, orgId, 'finance_manager');
    const project = need('project', await db.from('projects').insert({
      org_id: orgId, name: `${tag} project`, status: 'Ongoing Project', currency: 'USD', contract_value: 500_000,
      tax_treatment: 'exclusive', tax_amount: 0,
    }).select('id').single());
    // One open client invoice inside the trend's six-month window: the page's real receivable figure.
    const invoiceDate = addMonths(`${(await orgDay()).slice(0, 7)}-01`, -1);
    ok('invoice', await db.from('sales_invoices').insert({
      org_id: orgId, project_id: project.id, si_number: `SI-${tag}`, invoice_date: invoiceDate,
      amount: INVOICE_AMOUNT, tax_amount: 0, tax_treatment: 'exclusive', currency: 'USD', status: 'Unpaid',
      // A known outstanding balance, as the ledger would carry it: the figure the tile must show.
      erp_outstanding_amount: INVOICE_AMOUNT,
    }));

    await finance.signIn(page);

    // The signed-in home document loads its own charts; measure a FRESH document so the only
    // chart-library request on it belongs to the Finance page.
    const financePage = await page.context().newPage();
    const cdp = await financePage.context().newCDPSession(financePage);
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    let released = false;
    let releaseChart!: () => void;
    const chartGate = new Promise<void>((resolve) => { releaseChart = resolve; });
    let heldCharts = 0;
    await financePage.route(/recharts/, async (route) => {
      heldCharts += 1;
      await chartGate;
      await route.continue();
    });

    // Both waiters exist before navigation, so neither can miss its event.
    const chartRequested = financePage.waitForRequest(/recharts/, { timeout: 60_000 });
    const invoiceRead = financePage.waitForRequest(isPrimaryInvoiceList, { timeout: 60_000 });
    const invoiceReads: string[] = [];
    financePage.on('request', (request) => {
      if (isPrimaryInvoiceList(request)) invoiceReads.push(request.url());
    });

    await financePage.goto('/finance');
    await chartRequested;

    // The primary invoice read starts while the chart library is still unanswered (fails in the
    // bounded wait above if the chart still gates it).
    await invoiceRead;
    expect(released, 'the invoice read started only after the chart chunk was released').toBe(false);
    // The chart script really is being held (the handler is dispatched asynchronously, so poll).
    await expect.poll(() => heldCharts, { timeout: 10_000 }).toBeGreaterThan(0);

    // The figures Finance came for are on screen from that read, with the chart still held.
    const receivables = financePage.getByRole('link', { name: 'Open Receivables' }).locator('..');
    await expect(receivables).toContainText(/250,000/, { timeout: 30_000 });
    await expect(financePage.getByTestId('finance-revenue-trend')).toHaveCount(0);

    // The chart's card space is reserved while its chunk is held, so nothing jumps when it lands.
    const placeholder = financePage.getByTestId('finance-revenue-trend-loading');
    await expect(placeholder).toBeVisible({ timeout: 10_000 });
    await waitForFonts(financePage);
    const box = await placeholder.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThan(150);

    // Release the library: the chart arrives, the placeholder goes, and the read was never repeated.
    released = true;
    releaseChart();
    await expect(financePage.getByTestId('finance-revenue-trend')).toBeVisible({ timeout: 60_000 });
    await expect(placeholder).toHaveCount(0);
    expect(invoiceReads.length, 'the primary invoice read is deduplicated').toBe(1);
  } finally {
    await finance?.remove();
    if (orgId) removeJobOrganization(orgId);
  }
});
