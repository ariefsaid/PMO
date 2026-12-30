// @e2e-isolation: read-only — opens the page of component samples and measures it; it reads no data.
/** #2494 — at 390 px every sample on the component gallery stays inside its card, or its card lets it scroll sideways. */
import { test, expect } from '@playwright/test';
import { signIn, waitForFonts } from '../helpers';
import { localePatch, overrideProfile } from '../support/profile-override.ts';

// A production bundle leaves the gallery out on purpose (src/lib/build/componentGallery.ts).
test.skip(process.env.E2E_SERVER === 'build' && process.env.COMPONENT_GALLERY !== '1', 'this bundle has no component gallery');

for (const locale of ['en', 'id'] as const) {
  test(`@layout #2494: the component gallery cuts nothing at 390 px in ${locale}`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, 'admin@acme.test');
    await overrideProfile(page, localePatch(locale));
    await page.goto('/component-gallery');
    await expect(page.locator('[data-gallery-part]').first()).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('html')).toHaveAttribute('lang', locale);
    await waitForFonts(page);

    // Content past the right edge of a sample area that cannot scroll is out of reach.
    const cut = await page.locator('[data-gallery-sample]').evaluateAll((areas) => areas
      .filter((area) => area.scrollWidth > area.clientWidth + 1 && !/auto|scroll/.test(getComputedStyle(area).overflowX))
      .map((area) => `${area.closest('[data-gallery-part]')!.getAttribute('data-gallery-part')} ${area.scrollWidth - area.clientWidth}px`));
    expect(await page.locator('[data-gallery-sample]').count()).toBeGreaterThan(100);
    expect(cut).toEqual([]);

    const amounts = page.locator('[data-figure-band-frame] .text-xl').filter({ hasText: /9[.,]876/ });
    expect(await amounts.count()).toBeGreaterThan(0);
    const clipped = await amounts.evaluateAll((figures) => figures.map((figure) => {
      const text = document.createRange();
      text.selectNodeContents(figure);
      const cell = figure.closest('[data-figure-band-frame] > *')!.getBoundingClientRect();
      const box = text.getBoundingClientRect();
      return { text: figure.textContent, over: Math.round(Math.max(box.right - cell.right, cell.left - box.left)) };
    }).filter((figure) => figure.over > 0));
    expect(clipped, 'the whole amount is inside its cell').toEqual([]);

    // The page numbers fit their list, so their sample never needs to scroll.
    const pagers = page.locator('[data-gallery-part="templates/table/PaginationFooter"] [data-gallery-sample]');
    expect(await pagers.count()).toBeGreaterThan(0);
    expect(await pagers.evaluateAll((areas) => areas.map((area) => area.scrollWidth - area.clientWidth))).toEqual(Array.from({ length: await pagers.count() }, () => 0));
  });
}
