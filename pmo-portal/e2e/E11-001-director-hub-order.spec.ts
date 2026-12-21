// @e2e-isolation: read-only — the director reads what waits first, then follows a waiting row to its fix; nav/assert only over seeded data, no DB writes.
import { test, expect, type Page } from '@playwright/test';
import { openAppPath, signIn, waitForFonts } from './helpers';
import { overrideProfile } from './support/profile-override';

/**
 * Story 11.1 (epic-ux-hub-order) — the director dashboard shows what waits, then what is off
 * track, then the figures (E11-REQ-01, E11-REQ-02).
 *
 * Role job as the organisation's director (the seeded Executive persona `exec@acme.test` — the
 * seed has no `director@mp-pmo.test` account): open the home dashboard, read the waiting block
 * first, follow a waiting row to the place its decision is made. Read-only navigation; the
 * follow-up group opens on its own tab when the queue splits (AC-1117's pattern).
 */

/** Pin the signed-in persona's resolved locale to en for this journey, whatever the shared DB says. */
async function pinEnglishLocale(page: Page) {
  await overrideProfile(page, { locale: 'en' });
}

/** True when the first element's opening tag comes before the second's in the page's DOM. */
async function precedesInDom(page: Page, first: string, second: string) {
  return page.evaluate(([a, b]) => {
    const firstEl = document.querySelector(a);
    const secondEl = document.querySelector(b);
    if (!firstEl || !secondEl) throw new Error(`missing element: ${!firstEl ? a : b}`);
    return (firstEl.compareDocumentPosition(secondEl) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
  }, [first, second]);
}

test.describe('story 11.1 — the director dashboard order', () => {
  test('the director reads the figures, then health beside what waits, and a waiting row opens its fix', async ({ page }) => {
    await pinEnglishLocale(page);
    await signIn(page, 'exec@acme.test');
    await openAppPath(page, '/');
    await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible();
    await waitForFonts(page);

    // The waiting block is on the page and settles (a pending read is not the read-first answer).
    const waits = page.getByTestId('waits-on-you');
    await expect(waits).toBeVisible({ timeout: 20_000 });
    await expect(waits.getByRole('listitem').first()).toBeVisible({ timeout: 20_000 });

    // Order (E11-REQ-01, amended 21 Dec 2026): the figures first, then project health beside what waits, on one row.
    expect(await precedesInDom(page, '[aria-label="Company figures"]', '[data-testid="project-health"]')).toBe(true);
    expect(await precedesInDom(page, '[data-testid="project-health"]', '[data-testid="waits-on-you"]')).toBe(true);
    expect(await precedesInDom(page, '[data-testid="waits-on-you"]', '[data-testid="billing"]')).toBe(true);

    // E11-REQ-02: follow a waiting row to its fix. Decisions come first: the first approval item
    // links to the record it decides; with no decision waiting, the first follow-up row does.
    const decision = waits.getByTestId('approval-item').first().getByRole('link');
    if (await decision.count()) {
      const href = await decision.getAttribute('href');
      if (!href) throw new Error('The waiting item needs a destination');
      const destination = new URL(href, page.url()).href;
      await decision.click();
      await expect(page).toHaveURL(destination);
      return;
    }
    const followTab = waits.getByRole('tab', { name: /^Follow-up work/ });
    if (await followTab.count()) await followTab.click();
    const row = waits.getByRole('listitem').filter({ has: page.getByRole('link') }).first().getByRole('link');
    await expect(row).toBeVisible();
    const href = await row.getAttribute('href');
    if (!href) throw new Error('The waiting item needs a destination');
    const destination = new URL(href, page.url()).href;
    await row.click();
    await expect(page).toHaveURL(destination);
  });

  test('phone: the waiting block is the first group, above the figures', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await pinEnglishLocale(page);
    await signIn(page, 'exec@acme.test');
    await openAppPath(page, '/');
    await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible();

    const waits = page.getByTestId('waits-on-you');
    await expect(waits).toBeVisible({ timeout: 20_000 });
    // The phone keeps waits first, then health, then the figures (they move above the figures by order, not source).
    const top = (selector: string) => page.locator(selector).first().evaluate((element) => element.getBoundingClientRect().top);
    const waitsTop = await top('[data-testid="waits-on-you"]');
    const healthTop = await top('[data-testid="project-health"]');
    const figuresTop = await top('[aria-label="Company figures"]');
    expect(waitsTop).toBeLessThan(healthTop);
    expect(healthTop).toBeLessThan(figuresTop);
  });
});
