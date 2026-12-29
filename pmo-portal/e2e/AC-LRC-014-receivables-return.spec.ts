// @e2e-isolation: read-only — only navigates/asserts filter+scroll+focus+return state; no DB write.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { login, waitForFonts } from './helpers';
import { returnTo } from './support/returnTo';

/**
 * AC-LRC-014 (#3900): a finance user scrolls the sales invoice list, opens an invoice as a full page and goes back.
 * The page's own back control and the browser's Back both return to the same place, with the focus on the same row.
 * Browser Back returns to the list address the person left, so the side panel they opened the page from is open again;
 * closing it puts the focus on the row.
 *
 * Seed: the DEMO-SI-2401 invoices make the list several times taller than a 520 px window.
 */
test.setTimeout(120_000);

const NUMBER = 'DEMO-SI-2401-009';
/** "Nearby position" (FR-LRC-005): the restored offset lands within one row of the captured one. */
const SCROLL_TOLERANCE_PX = 48;

const row = (page: Page) => page.getByRole('button', { name: `Open ${NUMBER}` });

async function scrollToRow(page: Page, main: Locator): Promise<number> {
  await expect(row(page)).toBeVisible({ timeout: 30_000 });
  await waitForFonts(page);
  // The shell starts a page at the top once it has settled, so scroll again until the list stays there.
  await expect(async () => {
    await row(page).evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(300);
    expect(await main.evaluate((el) => el.scrollTop)).toBeGreaterThan(300);
  }).toPass({ timeout: 15_000 });
  return main.evaluate((el) => el.scrollTop);
}

async function openFullPage(page: Page) {
  await row(page).click();
  const panel = page.getByRole('dialog');
  await expect(panel).toContainText(NUMBER);
  await panel.getByRole('button', { name: 'Open full page' }).click();
  await expect(page).toHaveURL(/\/sales-invoices\/[0-9a-f-]+/);
  await expect(page.getByTestId('record-header')).toContainText(NUMBER);
}

async function expectScroll(main: Locator, captured: number) {
  await expect.poll(async () => Math.abs((await main.evaluate((el) => el.scrollTop)) - captured), { timeout: 10_000 })
    .toBeLessThanOrEqual(SCROLL_TOLERANCE_PX);
}

for (const [device, viewport] of [
  ['desktop', { width: 1280, height: 520 }],
  ['phone', { width: 390, height: 520 }],
] as const) {
  test(`AC-LRC-014: going back from an invoice keeps the place in the sales invoice list (${device})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await login(page, 'finance@acme.test');
    await page.goto('/finance/receivables?q=DEMO-SI-2401');
    const main = page.locator('.main-scroll');

    // The page's own back control: the breadcrumb on a wide page, the "Back to …" button on a phone.
    const ownBackTop = await scrollToRow(page, main);
    await openFullPage(page);
    await returnTo(page, 'Receivables');
    await expect(page).toHaveURL(/\/finance\/receivables\?q=DEMO-SI-2401$/);
    await expect(row(page)).toBeVisible({ timeout: 15_000 });
    await expectScroll(main, ownBackTop);
    await expect(row(page)).toBeFocused();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // The browser's Back, from a new position.
    const browserBackTop = await scrollToRow(page, main);
    await openFullPage(page);
    await page.goBack();
    await expect(page).toHaveURL(/\/finance\/receivables\?q=DEMO-SI-2401&open=[0-9a-f-]+$/);
    const panel = page.getByRole('dialog');
    await expect(panel).toContainText(NUMBER);
    await expectScroll(main, browserBackTop);
    expect(await panel.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(row(page)).toBeFocused();
    await expectScroll(main, browserBackTop);
  });
}

test('AC-LRC-014: an invoice opened from the row menu returns to its row with the browser Back', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 520 });
  await login(page, 'finance@acme.test');
  await page.goto('/finance/receivables');
  const main = page.locator('.main-scroll');
  await scrollToRow(page, main);
  await page.getByRole('row').filter({ hasText: NUMBER }).getByRole('button', { name: /actions/i }).click();
  await page.getByRole('menuitem', { name: 'View invoice' }).click();
  await expect(page.getByTestId('record-header')).toContainText(NUMBER);
  await page.goBack();
  await expect(row(page)).toBeFocused({ timeout: 15_000 });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(row(page)).toBeInViewport();
});
