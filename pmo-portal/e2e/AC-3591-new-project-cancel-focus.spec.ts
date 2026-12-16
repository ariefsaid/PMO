// @e2e-isolation: self-isolated — creates its own job-role login per run and removes it.
/**
 * AC-3591 — goal: a Project Manager who opens "New project" from the keyboard and presses Cancel
 * lands back on Projects with focus on the "New project" button.
 */
import { test, expect } from '@playwright/test';
import { runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';

test.setTimeout(120_000);

test('AC-3591-001: Cancel on the New project page returns focus to the New project button', async ({ page }) => {
  const pm = await roleJobUser(serviceClient('AC-3591'), 'project_manager', runId('cancel-focus'));
  try {
    await pm.signIn(page);
    await page.goto('/projects');
    const opener = page.getByRole('button', { name: /new project/i }).first();
    await opener.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/projects\/new$/);
    await page.getByRole('button', { name: /^cancel$/i }).first().focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/projects$/);
    await expect(page.getByRole('button', { name: /new project/i }).first()).toBeFocused();
  } finally { await pm.cleanup(); }
});
