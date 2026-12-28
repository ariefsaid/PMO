// @e2e-isolation: read-only — keyboard navigation only, seeded reader, no data writes.
import { test, expect } from '@playwright/test';
import { signIn, waitForFonts } from './helpers';

// Multi-step journey: 42 rail stops (37 links and the 5 group heading buttons) x 5 browser calls each; the earlier
// built-box measurement (one worker) was 1,157 ms/stop. 42 x 1,157 x 1.5 = 72.9s; round up to 75s.
test.setTimeout(75_000);

test('AC-NAV-KB-001: Tab through a short rail reaches every group heading and link in document order and scrolls each focused item fully into view, clear of the More below button', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 700 });
  await page.addInitScript(() => localStorage.removeItem('shell.navigation.collapsedGroups'));
  await signIn(page, 'exec@acme.test');
  await page.goto('/projects');
  const nav = page.getByRole('navigation', { name: 'Primary navigation' });
  const region = nav.locator('[data-rail-scroll-region]');
  await expect(region.locator('a[aria-current="page"]')).toBeVisible();
  await waitForFonts(page);
  // The group headings are tab stops now, so they sit in the same walk as the links.
  // Exclude only controls in genuinely collapsed/absent layout.
  const stops = await region.locator('a, button').evaluateAll(elements => elements.flatMap((element, index) => {
    const node = element as HTMLElement;
    return node.getClientRects().length && node.tabIndex >= 0 ? [{ index, href: node.getAttribute('href') }] : [];
  }));
  expect(stops.filter(stop => stop.href).length).toBeGreaterThan(10);
  await expect(nav.getByRole('button', { name: 'More below' })).toBeVisible();
  await nav.locator('a[href="/approvals"]').focus();
  for (const stop of stops) {
    await page.keyboard.press('Tab');
    const destination = region.locator('a, button').nth(stop.index);
    await expect(destination).toBeFocused();
    await expect.poll(() => destination.evaluate(element => {
      const box = element.getBoundingClientRect();
      const viewport = element.closest('[data-rail-scroll-region]')!.getBoundingClientRect();
      // While the More below button covers the foot of the list, a focused item must stay above it.
      const cover = [...document.querySelectorAll('nav[aria-label="Primary navigation"] button')]
        .find(button => button.textContent?.trim() === 'More below')?.getBoundingClientRect();
      const bottom = cover ? Math.min(viewport.bottom, cover.top) : viewport.bottom;
      return box.top >= viewport.top - 0.5 && box.bottom <= bottom + 0.5;
    })).toBe(true);
  }
});
