// @e2e-isolation: self-isolated — signs out as its own throwaway user (global sign-out must not touch shared fixture sessions, #3186).
import { test, expect } from '@playwright/test';
import { SEED_PASSWORD, pinEnglishLocale } from './helpers';
import { throwawayLike } from './support/throwawaySession';
// AC-AUTH-030 — The sign-in read the entry code starts (F4a) never shows one person's answer to the next person in the same tab.
test('sign out, then sign in as another person in the same tab: only the new person shows', async ({ page }) => {
  const first = await throwawayLike('pm@acme.test');
  try {
    await pinEnglishLocale(page);
    await first.signIn(page);
    // A reload takes the stored-session path, where the entry code starts the read.
    await page.reload();
    await expect(page.getByText('Sign-out Diego Salvatierra').locator('visible=true')).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: /account menu/i }).click();
    await page.getByRole('menuitem', { name: /sign out/i }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.getByLabel(/email/i).fill('engineer@acme.test');
    await page.getByLabel(/password/i).fill(SEED_PASSWORD);
    await page.getByRole('button', { name: /sign in/i }).click();
    await expect(page.getByText('Tomas Beck').locator('visible=true')).toBeVisible();
    await page.reload();
    await expect(page.getByText('Tomas Beck').locator('visible=true')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/Sign-out Diego Salvatierra/)).toHaveCount(0);
  } finally { await first.cleanup(); }
});
