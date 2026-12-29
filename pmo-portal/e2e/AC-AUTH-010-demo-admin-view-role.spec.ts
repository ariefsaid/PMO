// @e2e-isolation: self-isolated — presentation role only, then signs out as its own throwaway Admin (global sign-out must not touch shared fixture sessions, #3186).
import { test, expect } from '@playwright/test';
import { throwawayLike } from './support/throwawaySession';

test('AC-AUTH-010: demo Admin can view the Engineer navigation without changing identity', async ({ page }) => {
  const admin = await throwawayLike('admin@acme.test');
  try {
  await admin.signIn(page);
  const nav = page.getByRole('navigation', { name: 'Primary navigation' });
  const administration = page.getByRole('link', { name: 'Administration' });
  await expect(administration).toBeVisible({ timeout: 15_000 });

  // Open the ONE account menu and choose the view-only Engineer role (AC-ACCT-004).
  await page.getByRole('button', { name: /account menu/i }).click();
  await page.getByRole('group', { name: 'View as role' }).getByRole('menuitemradio', { name: 'Engineer' }).click();

  await expect(administration).toHaveCount(0);
  await expect(nav.getByRole('link', { name: 'My Tasks' })).toBeVisible();
  // The account identity stays real; the separate banner identifies the preview.
  await expect(page.getByRole('button', { name: /account menu/i })).toContainText('Admin');
  await expect(page.getByTestId('impersonation-banner')).toContainText('Engineer');

  const returnToAdmin = page.getByRole('menuitem', { name: /return to admin/i });
  await page.getByRole('button', { name: /account menu/i }).click();
  await returnToAdmin.click();
  await expect(administration).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('impersonation-banner')).toHaveCount(0);

  await page.getByRole('button', { name: /account menu/i }).click();
  await page.getByRole('group', { name: 'View as role' }).getByRole('menuitemradio', { name: 'Engineer' }).click();

  // Reload resets the presentation role to the real Admin (view-only never persists).
  await page.reload();
  await expect(administration).toBeVisible({ timeout: 15_000 });

  // Sign out through the account menu (goal oracle: return to login).
  await page.getByRole('button', { name: /account menu/i }).click();
  await page.getByRole('menuitem', { name: /sign out/i }).click();
  await expect(page).toHaveURL(/\/login$/, { timeout: 15_000 });
  } finally { await admin.cleanup(); }
});
