// @e2e-isolation: read-only — signs in and measures rendered figure cards at 1280 x 720; no write.
import { test, expect, type Page } from '@playwright/test';
import { signIn, waitForFonts } from './helpers';

/**
 * #3849: a large rupiah figure on a card shows its short form and never leaves the card.
 * Oracle: no age card and no contract card has scrollWidth above clientWidth, and the page does not pan sideways.
 * Cards: the age cells on the Finance hub, the age band on the Receivables and Payables lists, and the contract row on a project.
 */
test.setTimeout(90_000);
test.use({ viewport: { width: 1280, height: 720 } });

async function expectCardsFit(page: Page, selector: string) {
  await waitForFonts(page);
  const cards = page.locator(selector);
  await expect(cards.first()).toBeVisible({ timeout: 20_000 });
  const clipped = await cards.evaluateAll((els) => els.flatMap((el) => {
    // Screen-reader text is a deliberate 1 px box, so it is not a visible figure that can be cut off.
    const parts = [el, ...el.querySelectorAll('*:not(.sr-only, .sr-only *)')];
    return parts.filter((part) => part.scrollWidth > part.clientWidth).map((part) => `${(part.textContent ?? '').trim().slice(0, 40)} ${part.scrollWidth}>${part.clientWidth}`);
  }));
  expect(clipped).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
}

for (const path of ['/finance', '/finance/receivables', '/finance/payables']) {
  test(`#3849 age cards fit at 1280 x 720: ${path}`, async ({ page }) => {
    await signIn(page, 'finance@acme.test', { goto: path });
    await expectCardsFit(page, '[data-testid^="ageing-bucket-"]');
  });
}

test('#3849 the contract row on a project fits at 1280 x 720', async ({ page }) => {
  await signIn(page, 'pm@acme.test', { goto: '/projects' });
  await page.getByRole('link', { name: /Innovate Corp HQ Fit-Out/ }).first().click();
  await page.getByRole('tab', { name: 'Contract' }).click();
  await expectCardsFit(page, 'ol[data-figure-band-frame] > li');
});
