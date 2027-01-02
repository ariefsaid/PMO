// @e2e-isolation: read-only — signs in, rewrites READ responses with page.route to 12-digit rupiah amounts, and measures rendered cards at 1280 x 720; nothing is written.
import { test, expect, type Locator, type Page, type Route } from '@playwright/test';
import { signIn, waitForFonts } from './helpers';
import { installIdrDashboardFixture } from './dashboard-idr.fixtures';
import { overrideShellOrg } from './support/profile-override';
import { orgDay } from './support/orgDay';

/**
 * #3849: a large rupiah figure on a card shows its short form, never leaves its card, and keeps the exact amount one hover, press or
 * screen-reader name away.
 *
 * The seed's amounts are small, so they would fit a card even in full. Every read below is rewritten to rupiah in the billions
 * (12 digits, "IDR 272,000,000,000") so the cards face the real bleed. Reads only: no write, no database change.
 *
 * Why each assertion fails on the code before #3849:
 *  - short form visible: the old cards drew the exact text ("IDR 272,000,000,000"), which never matches /IDR 272B/.
 *  - nothing cut off: at 1280 px the old exact text was wider than its cell, so the cell's scrollWidth was above its clientWidth
 *    and the text's right edge lay past the cell's right edge ("Rp 272.000.000." in the approved picture).
 *  - the library tooltip: the old cards had no tooltip role on hover (the age cards had a native title at most).
 *  - no native title: the old age cards and figure parts set a `title` on the figure.
 *  - exact amount as the control's name: the old age cell was plain text, not a control with a name.
 *  - one exact amount at a time: the old code could show a title and a popover together.
 */
test.setTimeout(120_000);
test.use({ viewport: { width: 1280, height: 720 } });

const EXACT = (n: number) => new RegExp(`^IDR\\s${n.toLocaleString('en-US')}$`);
const BIG = 272_000_000_000;
const AMOUNTS = { notDue: 1_420_898_165, d1_30: 2_685_007_944, d31_60: 75_235_583, over90: BIG } as const;

const rows = (route: Route, body: unknown) => route.fulfill({ json: body });

/** Open invoices for the client age cards: one per age bucket, due dates relative to today. */
async function invoices() {
  const base = { project_id: null, customer_id: null, currency: 'IDR', status: 'Unpaid', received_date: null, created_at: '2020-01-01T00:00:00Z', author_user_id: null, sales_invoice_authors: [], companies: null };
  const cases = [['notDue', 10, AMOUNTS.notDue], ['d1_30', -15, AMOUNTS.d1_30], ['d31_60', -45, AMOUNTS.d31_60], ['over90', -120, AMOUNTS.over90]] as const;
  return Promise.all(cases.map(async ([key, due, amount], i) => ({
    ...base, id: `00000000-0000-4000-8000-00000000a0${i}`, amount, erp_outstanding_amount: amount, invoice_date: await orgDay(due - 30), erp_due_date: await orgDay(due), si_number: `SYN-${key}`,
  })));
}
/**
 * Supplier invoices ready to pay for the supplier age cards. The Payables page ages a purchase by the earliest `invoice_date` of its
 * non-voided `procurement_invoices` rows (`supplierInvoiceDate`), and owes the sum of their `amount`. A purchase with no invoice date has
 * no age, so the page draws no bucket for it: the first version of this fixture set only `vendor_invoiced_at`, which the page never reads.
 */
async function procurements() {
  const base = { project_id: null, vendor_id: null, currency: 'IDR', status: 'Vendor Invoiced', title: 'Synthetic supplier invoice', payments: [], project: null, vendor: null, requested_by: null };
  const cases = [[-10, AMOUNTS.notDue], [-45, AMOUNTS.d1_30], [-75, AMOUNTS.d31_60], [-120, AMOUNTS.over90]] as const;
  return Promise.all(cases.map(async ([age, amount], i) => {
    const at = `${await orgDay(age)}T00:00:00Z`;
    return { ...base, id: `00000000-0000-4000-8000-00000000b0${i}`, total_value: amount, vendor_invoiced_at: at, updated_at: at, procurement_invoices: [{ amount, invoice_date: await orgDay(age), voided_at: null }] };
  }));
}

async function installFinanceReads(page: Page) {
  await installIdrDashboardFixture(page); // organisation currency IDR; the rest is overridden below (the last route wins)
  await page.route('**/rest/v1/sales_invoices?*', async (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() !== 'GET' || url.searchParams.has('project_id') || url.searchParams.has('pmo_native')) return route.fallback();
    return rows(route, await invoices());
  });
  for (const table of ['procurements', 'procurements_masked']) {
    await page.route(`**/rest/v1/${table}?*`, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() !== 'GET' || url.searchParams.has('project_id') || url.searchParams.has('vendor_id')) return route.fallback();
      return rows(route, await procurements());
    });
  }
  // Payables reads the purchases that wait for payment from the database function (migration 3253).
  await page.route('**/rest/v1/rpc/supplier_payables?*', async (route) => rows(route, await procurements()));
}

const MONEY_KEYS = new Set(['rate', 'amount', 'contract_value', 'contract_net', 'net', 'gross', 'invoiced', 'settled', 'outstanding', 'order_value', 'tax_amount',
  'erp_outstanding_amount', 'contract_invoiced', 'remaining_to_invoice', 'total_value', 'subtotal', 'unit_price']);
/** Every currency becomes IDR and every money key grows a million-fold, so seed rupiah in the hundred-thousands reads in the hundreds of billions. */
function bigRupiah(node: unknown, key?: string): unknown {
  if (Array.isArray(node)) return node.map((x) => bigRupiah(x, key));
  if (node && typeof node === 'object') return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, bigRupiah(v, k)]));
  if (key && /currency$/.test(key) && typeof node === 'string') return 'IDR';
  if (key && MONEY_KEYS.has(key)) {
    if (typeof node === 'number') return node * 1_000_000;
    if (typeof node === 'string' && /^-?\d+(\.\d+)?$/.test(node)) return String(Math.round(Number(node) * 1_000_000));
  }
  return node;
}
async function installBigProjectReads(page: Page) {
  await overrideShellOrg(page, { default_currency: 'IDR' });
  await page.route('**/rest/v1/**', async (route) => {
    if (route.request().method() !== 'GET' && !/\/rpc\//.test(route.request().url())) return route.fallback();
    const response = await route.fetch();
    if (!response.ok()) return route.fulfill({ response });
    let body: unknown;
    try { body = await response.json(); } catch { return route.fulfill({ response }); }
    return route.fulfill({ response, json: bigRupiah(body) });
  });
}

/** The figure control of a card: its name is the exact amount, its visible text is the short form. */
async function expectBigCard(page: Page, card: Locator, exact: RegExp, short: RegExp) {
  await waitForFonts(page);
  await expect(card).toBeVisible({ timeout: 20_000 });
  const control = card.getByRole('button', { name: exact });
  // 1. The short form is what is drawn.
  await expect(card.getByText(short)).toBeVisible();
  // 2. No visible part of the card is cut off: no box scrolls wider than it is, and no text passes the card's right edge.
  const cut = await card.evaluate((el) => {
    const box = el.getBoundingClientRect();
    return [el, ...el.querySelectorAll('*:not(.sr-only, .sr-only *)')].flatMap((part) => {
      const right = part.getBoundingClientRect().right;
      return part.scrollWidth > part.clientWidth || right > box.right + 0.5 ? [`${(part.textContent ?? '').trim().slice(0, 40)} ${part.scrollWidth}>${part.clientWidth} right ${right} > ${box.right}`] : [];
    });
  });
  expect(cut).toEqual([]);
  // 3. The exact amount is the control's name (screen reader), and there is no native title that would draw it a second time.
  await expect(control).toBeVisible();
  await expect(card.locator('[title]')).toHaveCount(0);
  // 4. Hover shows it in the library tooltip.
  await control.hover();
  await expect(page.getByRole('tooltip')).toHaveCount(1);
  await expect(page.getByRole('tooltip')).toHaveText(exact);
  // 5. A press (touch) opens the popover with it, and the tooltip steps aside: one exact amount at a time.
  await control.click();
  await expect(page.getByRole('dialog').locator('[data-testid="exact-amount"], [data-testid="money-step-exact"]')).toHaveText(exact);
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await page.keyboard.press('Escape');
}

const AGE_CASES: Array<[string, string, string, (name: string) => string]> = [
  ['/finance', 'finance@acme.test', 'Hub', (key) => `ageing-bucket-IDR-${key}`],
  ['/finance/receivables', 'finance@acme.test', 'Receivables', (key) => `ageing-bucket-IDR-${key}`],
  ['/finance/payables', 'finance@acme.test', 'Payables', (key) => `ageing-bucket-IDR-${key}`],
];

for (const [path, user, name, testId] of AGE_CASES) {
  test(`#3849 12-digit rupiah on the age cards fits and keeps the exact amount reachable: ${name}`, async ({ page }) => {
    await installFinanceReads(page);
    await signIn(page, user, { goto: path });
    // Receivables buckets: notDue, d1_30, d31_60, over90. Payables buckets: d0_30, d31_60, d61_90, over90. The 12-digit bucket is over90 on both.
    await expectBigCard(page, page.getByTestId(testId('over90')).first(), EXACT(BIG), /^IDR\s?272B$/);
    // A second, smaller bucket on the same row: 1,420,898,165 reads "1.42B" and never as a bare "IDR 1".
    const first = path === '/finance/payables' ? 'd0_30' : 'notDue';
    await expectBigCard(page, page.getByTestId(testId(first)).first(), EXACT(AMOUNTS.notDue), /^IDR\s?1\.42B$/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });
}

test('#3849 12-digit rupiah on the contract row fits and keeps the exact amount reachable', async ({ page }) => {
  await installBigProjectReads(page);
  await signIn(page, 'pm@acme.test', { goto: '/projects' });
  await page.getByRole('link', { name: /Innovate Corp HQ Fit-Out/ }).first().click();
  await page.getByRole('tab', { name: 'Contract' }).click();
  const lead = page.locator('ol[data-figure-band-frame] > li').first();
  // The lead card reads in the hundreds of billions: a 10-digit-or-longer grouped amount behind a short "B" or "T" figure.
  await expectBigCard(page, lead, /^IDR\s[\d,]{13,}$/, /^IDR\s?\d+(\.\d+)?[BT]$/);
  // Every other card of the row follows the same rule, and none is cut off.
  const cards = page.locator('ol[data-figure-band-frame] > li');
  for (let i = 1; i < await cards.count(); i += 1) {
    const card = cards.nth(i);
    const exactButtons = card.getByRole('button', { name: /^IDR\s[\d,]{7,}$/ });
    if (await exactButtons.count() === 0) continue;
    await expect(card.locator('[title]')).toHaveCount(0);
    const cut = await card.evaluate((el) => [el, ...el.querySelectorAll('*:not(.sr-only, .sr-only *)')].filter((p) => p.scrollWidth > p.clientWidth).length);
    expect(cut).toBe(0);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});
