// @e2e-isolation: read-only — layout measurements on a seeded route; no writes.
import { test, expect } from '@playwright/test';
import { login, signIn, waitForFonts } from '../helpers';
import { formatExactMoney, formatShortMoney } from '../../src/lib/format';
import { getActiveLocale, setActiveLocale } from '../../src/lib/locale/activeLocale';
import { assertDashboardPaintAndDesktopAccount, assertRailNavWithinViewport, assertResponsiveRailAndDrawer, assertShortAccountMenu, expectMoneyFits } from '../support/layout-oracles';
import { registerFigureLayout } from '../support/figure-layout';
import { registerLayoutSweep } from '../support/layout-sweep';
import { overrideProfile, localePatch } from '../support/profile-override';

registerLayoutSweep({ path: '/', label: 'dashboard', icons: true, integrations: false });

test('@layout AC-ACCT-005 AC-1202 token utilities paint: active nav has a blue tint + blue text, ⌘K selection is highlighted', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await login(page, 'pm@acme.test');

  await assertDashboardPaintAndDesktopAccount(page);
});

registerFigureLayout('executive');
registerFigureLayout('pm');

async function pinBahasaLocale(page: import('@playwright/test').Page) {
  await overrideProfile(page, localePatch('id'));
}

function expectedShortIdUsd(value: number): string {
  const previous = getActiveLocale();
  setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'UTC' });
  try {
    return formatShortMoney(value, 'USD');
  } finally {
    setActiveLocale(previous);
  }
}

test('@layout AC-FAA-010: long Indonesian money values stay fully visible in Executive KPI tiles at desktop and phone widths', async ({ page }) => {
  await pinBahasaLocale(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, 'exec@acme.test');
  await waitForFonts(page);

  // #1403 owner ruling: active-contract tile removed; on-hand is the company figure
  const expectedShortAmount = expectedShortIdUsd(33_050_000);
  const expectedExactAmount = formatExactMoney('33050000', 'USD', 'id-ID', { wholeUnits: true })!;
  const companyFigures = page.getByRole('region', { name: 'Angka perusahaan' });
  await expect(companyFigures).toBeVisible();
  await expect(companyFigures.getByTestId('kpi-skeleton')).toHaveCount(0);
  const contractLink = companyFigures.getByRole('link', { name: 'Kontrak berjalan · di luar pajak', exact: true });
  const desktopTile = contractLink.locator('xpath=..');
  const visibleAmount = desktopTile.locator('div.tabular span[aria-hidden="true"][title]');
  await expect(desktopTile).toBeVisible();
  await expect(desktopTile.getByText('Kontrak berjalan', { exact: true })).toBeVisible();
  await expect(desktopTile.getByText('di luar pajak', { exact: true })).toBeVisible();
  await expectMoneyFits(desktopTile, visibleAmount, expectedShortAmount, expectedExactAmount);

  await page.setViewportSize({ width: 390, height: 844 });
  // #1403: KPITile keeps its full-surface link beside the content wrapper, so scope to the tile root.
  const phoneSpendLink = desktopTile.getByRole('link', { name: 'Kontrak berjalan · di luar pajak', exact: true });
  await expect(phoneSpendLink).toBeVisible();
  await waitForFonts(page);
  await expectMoneyFits(desktopTile, visibleAmount, expectedShortAmount, expectedExactAmount);
});


test('@layout AC-ACCT-005 short phone menu and larger text remain reachable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 360 });
  await signIn(page, 'admin@acme.test');
  await page.goto('/');
  await assertShortAccountMenu(page);
});

// AC-1201 — Responsive rail collapse (single source of truth at the 920px breakpoint). Durable
// regression guard for the C1 bugs that slipped jsdom twice: jsdom never applies CSS media queries,
// so the persistent-rail hide, the --rail-w collapse and phone navigation can only be proven in a browser.
test('@layout AC-1201 desktop shows the persistent rail; mobile hides it and the phone bar carries nav', async ({
  page,
}) => {
  await assertResponsiveRailAndDrawer(page, 'exec@acme.test');
});

// UX-001: every persistent-rail nav link — Approvals included — stays inside the rail box and the
// 800px desktop viewport while Sales remains in navigation.
test('@layout UX-001 Approvals stays within the 800px rail viewport while Sales remains in navigation', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await login(page, 'admin@acme.test');
  await page.goto('/projects');
  await assertRailNavWithinViewport(page, 800);
});
