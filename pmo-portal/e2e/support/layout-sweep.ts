import { test, expect, type Locator, type Page } from '@playwright/test';
import { grantM365EntitlementFixture, openAppPath, signIn, stubM365StatusUnavailable, waitForFonts } from '../helpers';
import { assertCellsHoldContent, assertIconSizes, assertNoBleed, assertProjectsDisclosures, assertPageWithinWidth } from './layout-oracles';
import { measureFigureBands, measureUntidy } from './layout-untidy';
interface LayoutRoute {
  path: string;
  label: string;
  icons: boolean;
  integrations?: boolean;
  /** Must be visible before measuring — guards against sweeping an empty shell (e.g. a pre-win
   *  pipeline-lens project whose journey region renders late). */
  ready?: (page: Page) => Locator;
  /** Extra AC ids carried in the generated test titles (traceability, e.g. "AC-RAM-003"). */
  acs?: string;
  /** Put the screen in the state the untidy rules measure (for example open an add-row form). */
  prepare?: (page: Page) => Promise<void>;
}

async function settle(page: Page) {
  // Best-effort and bounded: networkidle can never fire after a goto that cancels the previous page's
  // in-flight fetches (Playwright keeps them as in flight), and unbounded it ate the whole test timeout.
  await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
  await expect(page.getByRole('status', { name: 'Loading page' })).toHaveCount(0, { timeout: 30_000 });
  await page.waitForTimeout(1500);
  await waitForFonts(page);
}

export function registerLayoutSweep(route: LayoutRoute) {
  for (const width of [360, 390]) {
    test(`@layout AC-MOBILE-OVERFLOW-001 ${route.label} @${width}${route.acs ? ` ${route.acs}` : ''}${route.path === '/projects' ? ' AC-PRJUX-003' : ''}${route.path === '/' && width === 390 ? ' UIP-002' : ''}${route.icons && width === 390 ? ' AC-VISUAL-ICON-001' : ''}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await signIn(page, 'admin@acme.test');
      if (route.integrations) {
        await grantM365EntitlementFixture(page);
        await stubM365StatusUnavailable(page);
      }
      await openAppPath(page, route.path);
      if (route.ready) await expect(route.ready(page)).toBeVisible({ timeout: 20_000 });
      if (route.integrations) await expect(page.getByTestId('m365-connection-card')).toBeVisible({ timeout: 20_000 });
      await settle(page);
      await assertNoBleed(page, width);
      if (route.path === '/projects') await assertProjectsDisclosures(page, width);
      if (route.path === '/' && width === 390) await assertPageWithinWidth(page, width);
      if (route.icons && width === 390) {
        await page.setViewportSize({ width, height: 800 });
        await settle(page);
        await assertIconSizes(page);
      }
    });
  }
  // Desktop widths: every table cell holds its own content (no text runs over the next column).
  for (const width of [1440, 1280]) {
    test(`@layout AC-CELL-FIT-001 ${route.label} @${width}`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'chromium', 'one browser is enough for a geometry check');
      await page.setViewportSize({ width, height: 900 });
      await signIn(page, 'admin@acme.test');
      if (route.integrations) {
        await grantM365EntitlementFixture(page);
        await stubM365StatusUnavailable(page);
      }
      await openAppPath(page, route.path);
      if (route.ready) await expect(route.ready(page)).toBeVisible({ timeout: 20_000 });
      await settle(page);
      await assertCellsHoldContent(page);
    });
  }
  if (route.icons) {
    test(`@layout AC-VISUAL-ICON-001 ${route.label} @desktop`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 860 });
      await signIn(page, 'admin@acme.test');
      await openAppPath(page, route.path);
      if (route.ready) await expect(route.ready(page)).toBeVisible({ timeout: 20_000 });
      await settle(page);
      await assertIconSizes(page);
    });
  }
  test(`@layout AC-UNTIDY-001 ${route.label} @1440`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, 'admin@acme.test');
    await openAppPath(page, route.path);
    if (route.ready) await expect(route.ready(page)).toBeVisible({ timeout: 20_000 });
    await settle(page);
    if (route.prepare) await route.prepare(page);
    const report = await measureUntidy(page);
    expect(report.violations, JSON.stringify(report.violations, null, 1)).toEqual([]);
    // A wide window gives a figures band more room than it has cells for: no cell may be left alone.
    await page.setViewportSize({ width: 1728, height: 1000 });
    await settle(page);
    const wide = await measureFigureBands(page);
    expect(wide.violations, JSON.stringify(wide.violations, null, 1)).toEqual([]);
  });
}
