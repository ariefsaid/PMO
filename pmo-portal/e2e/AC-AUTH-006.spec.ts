// @e2e-isolation: self-isolated — signs out as its own throwaway user (global sign-out must not touch shared fixture sessions, #3186).
import { test, expect } from '@playwright/test';
import { throwawayLike } from './support/throwawaySession';

// AC-AUTH-006 — Sign-out returns to /login (FR-AUTH-023)
test('sign-out returns to /login and blocks re-entry', async ({ page }) => {
  // Own login: sign-out is global, so a shared seed user would lose its fixture session (#3186).
  const user = await throwawayLike('pm@acme.test');
  try {
  await user.signIn(page);
  await page.getByRole('button', { name: /account menu/i }).click();
  await page.getByRole('menuitem', { name: /sign out/i }).click();
  await expect(page).toHaveURL(/\/login$/);

  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);
  } finally { await user.cleanup(); }
});
