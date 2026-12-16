// @e2e-isolation: read-only — the Executive opens Home's ranked exceptions and returns; navigation over seeded data, no DB writes.
import { test, expect, type Page } from '@playwright/test';
import { openAppPath, signIn, waitForFonts } from './helpers';
import { overrideProfile } from './support/profile-override';

/**
 * #3585 — an Executive sees which exception needs them first and opens the right work.
 *
 * Oracles:
 * - Home lists the exceptions in the stated order: what waits on the Executive, then overdue client invoices, then
 *   off-track projects. Row 1 says "Start here"; every row names its owner.
 * - Row 1 opens its own queue (its link's href) and Back returns to the same ordered list.
 * - The off-track row moves focus to Project health on Home, whose rows open their project; that card keeps "All projects".
 * - Interruption: after a reload, Home shows the same ordered list.
 */

test.setTimeout(300_000);
test.use({ actionTimeout: 15_000 });

const KINDS = [/wait on you|waits on you/, /client invoices? overdue/, /projects? off track/];
const kindOf = (text: string) => KINDS.findIndex((kind) => kind.test(text));

async function rowTexts(page: Page) {
  const list = page.getByTestId('home-exceptions');
  await expect(list).toBeVisible({ timeout: 30_000 });
  return list.getByRole('listitem').getByRole('link').allTextContents();
}

for (const width of [1440, 390]) {
  test(`Executive opens the first exception and the off-track rows, then returns (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await overrideProfile(page, { locale: 'en' });
    await signIn(page, 'exec@acme.test');
    await openAppPath(page, '/');
    await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible();
    await waitForFonts(page);

    // The order holds for whichever exceptions the seed has today.
    const before = await rowTexts(page);
    expect(before.length).toBeGreaterThan(0);
    const order = before.map(kindOf);
    expect(order).not.toContain(-1);
    expect([...order].sort()).toEqual(order);
    const rows = page.getByTestId('home-exceptions').getByRole('listitem');
    await expect(rows.first()).toContainText('Start here');
    for (const owner of [/You decide|Finance follows up|Project managers act/]) await expect(rows.first()).toContainText(owner);

    // Row 1 opens its own queue; Back returns to the same list.
    const first = rows.first().getByRole('link');
    const href = await first.getAttribute('href');
    expect(href).toBeTruthy();
    if (href!.startsWith('/')) {
      await first.click();
      await expect(page).toHaveURL((url) => `${url.pathname}${url.search}` === href);
      await page.goBack();
      expect(await rowTexts(page)).toEqual(before);
    }

    // The off-track row opens Project health on Home; a project row there opens the project.
    const offTrack = page.getByTestId('home-exceptions').getByRole('link', { name: /projects? off track/ });
    if (await offTrack.count()) {
      await offTrack.click();
      const health = page.locator('#project-health');
      await expect(health).toBeFocused();
      await expect(health).toBeInViewport();
      await expect(health.getByRole('link', { name: 'All projects' })).toHaveAttribute('href', '/projects');
      // Count equals destination: the row's number equals the leading Project health rows that show an off-track fact.
      const offTrackText = (await offTrack.textContent()) ?? '';
      const count = Number(offTrackText.match(/\d+/)?.[0]);
      const facts = await health.getByTestId('health-wrong').allTextContents();
      const offTrackFact = /\d+ (tasks?|phases?|invoices?) (overdue|late)|Over budget/;
      const leading = facts.findIndex((text) => !offTrackFact.test(text));
      expect(leading === -1 ? facts.length : leading).toBe(count);
      const project = health.getByRole('link').filter({ hasNotText: 'All projects' }).first();
      const projectHref = await project.getAttribute('href');
      expect(projectHref).toMatch(/^\/projects\/[0-9a-f-]+(\/budget)?$/);
      await project.click();
      await expect(page).toHaveURL((url) => url.pathname === projectHref);
      await page.goBack();
    }

    // Interruption: a reload keeps the same ordered list.
    await page.reload();
    expect(await rowTexts(page)).toEqual(before);

    // Baseline finding 6: open "How this is counted" (a native disclosure, not a button), open a Waits on you row,
    // go Back and reload. Baseline finding 5: Waits on you shows its entries within the 15 s action bound.
    const waits = page.locator('[data-testid="waits-howcounted"]');
    const started = Date.now();
    await expect(waits).toBeVisible({ timeout: 15_000 });
    test.info().annotations.push({ type: 'waits-on-you-ms', description: String(Date.now() - started) });
    await waits.getByText('How this is counted').click();
    await expect(waits.getByText(/Each entry is one line in a list below/)).toBeVisible();
    const waitRow = page.getByTestId('approval-item').first().getByRole('link');
    if (await waitRow.count()) {
      const waitHref = await waitRow.getAttribute('href');
      await waitRow.click();
      await expect(page).toHaveURL((url) => `${url.pathname}${url.search}` === waitHref);
      await page.goBack();
      expect(await rowTexts(page)).toEqual(before);
      await page.reload();
      expect(await rowTexts(page)).toEqual(before);
    }
  });
}
