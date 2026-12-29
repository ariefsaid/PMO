// @e2e-isolation: read-only — public auth screens; the reset request is mocked and the mismatched password is never sent.
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { signIn } from './helpers';

/**
 * #2090 — the reset-link notice and the password confirm error stay readable in both themes.
 * axe measures the painted colours in a real browser; jsdom has no stylesheet, so a unit test cannot.
 */
const setTheme = (page: Page, theme: 'light' | 'dark') =>
  // Set before first paint: index.html's no-flash bootstrap reads this key.
  page.addInitScript((value) => window.localStorage.setItem('theme', value), theme);

const expectReadable = async (page: Page, message: string, theme: 'light' | 'dark') => {
  // Prove the theme is applied, or the scan would measure the wrong one.
  if (theme === 'dark') await expect(page.locator('html')).toHaveClass(/(^|\s)dark(\s|$)/);
  else await expect(page.locator('html')).not.toHaveClass(/(^|\s)dark(\s|$)/);
  const { violations, passes } = await new AxeBuilder({ page }).include(message).withRules(['color-contrast']).analyze();
  expect(violations.flatMap((v) => v.nodes.map((n) => `${n.target.join(', ')}: ${n.failureSummary}`))).toEqual([]);
  // A colour axe could not work out is no violation either, so prove the message was measured.
  expect(passes.map((p) => p.id)).toEqual(['color-contrast']);
};

for (const theme of ['light', 'dark'] as const) {
  test(`#2090 the reset-link notice passes axe color-contrast in the ${theme} theme`, async ({ page }) => {
    await setTheme(page, theme);
    await page.route('**/auth/v1/recover**', (route) => route.fulfill({ status: 200, json: {} }));
    await page.goto('/reset-password');
    await page.getByLabel(/email/i).fill('pm@acme.test');
    await page.getByRole('button', { name: /send reset link/i }).click();
    await expect(page.getByRole('status').filter({ hasText: /check your email/i })).toBeVisible();
    await expectReadable(page, '[role=status]:has(svg)', theme);
  });

  test(`#2090 the password confirm error passes axe color-contrast in the ${theme} theme`, async ({ page }) => {
    await setTheme(page, theme);
    await signIn(page, 'pm@acme.test');
    await page.goto('/update-password?type=recovery');
    await page.getByLabel(/new password/i).fill('FirstEntry1!');
    await page.getByLabel(/confirm password/i).fill('OtherEntry1!');
    await page.getByRole('button', { name: /set new password/i }).click();
    await expect(page.getByRole('alert').filter({ hasText: /do not match/i })).toBeVisible();
    await expectReadable(page, '#confirm-err', theme);
  });
}
