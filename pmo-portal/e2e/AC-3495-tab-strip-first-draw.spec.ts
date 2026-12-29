// @e2e-isolation: read-only — opens a seeded purchase and reads the tab strip on every frame; no DB writes.
/**
 * AC-3495 — on a phone, a link to a tab that is off the screen draws the tab strip in its final place at once.
 * Goal oracle: from the first frame that has the tabs, the strip never moves, and the open tab is inside it.
 */
import { test, expect } from '@playwright/test';
import { signIn } from './helpers';
import { localePatch, overrideProfile } from './support/profile-override';

const PURCHASE = '60000000-0000-0000-0000-000000000002';

declare global { interface Window { stripLefts?: number[] } }

for (const locale of ['en', 'id'] as const) {
  test(`AC-3495 a link to the last purchase tab does not move the strip after its first draw (${locale})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await overrideProfile(page, localePatch(locale));
    await page.addInitScript(() => {
      window.stripLefts = [];
      const sample = () => {
        const strip = document.querySelector<HTMLElement>('main [role="tablist"][data-tab-kind="record"], main [role="tablist"]');
        if (strip?.querySelector('[role="tab"]')) window.stripLefts!.push(Math.round(strip.scrollLeft));
        requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    });
    await signIn(page, 'admin@acme.test', { goto: `/procurement/${PURCHASE}/files` });

    const open = page.locator('main [role="tab"][aria-selected="true"]').first();
    await expect(open).toBeVisible({ timeout: 20_000 });
    // Long enough for a smooth scroll to end and for the late reads of the record to land.
    await page.waitForLoadState('networkidle');
    const from = await page.evaluate(() => window.stripLefts!.length);
    await page.waitForFunction((n) => window.stripLefts!.length > n + 60, from);

    const lefts = await page.evaluate(() => window.stripLefts!);
    const strip = await page.locator('main [role="tablist"]').first().boundingBox();
    const tab = await open.boundingBox();
    console.log(`AC-3495 ${locale}: first ${lefts[0]} px, last ${lefts.at(-1)} px, distinct ${[...new Set(lefts)].length}`);
    expect(lefts.at(-1), 'the last tab is off a 390 px screen, so the strip must stand scrolled').toBeGreaterThan(0);
    expect([...new Set(lefts)], 'the strip moved after its first draw').toHaveLength(1);
    expect(tab!.x).toBeGreaterThanOrEqual(strip!.x - 1);
    expect(tab!.x + tab!.width).toBeLessThanOrEqual(strip!.x + strip!.width + 1);
  });
}
