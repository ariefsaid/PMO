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

for (const { id, from, path } of [
  { id: 'AC-3586-001', from: 'Sales Pipeline', path: '/sales' },
  { id: 'AC-3586-002', from: 'an empty Projects list', path: '/projects' },
]) {
  test(`${id}: Cancel returns focus to the New project button of ${from}`, async ({ page }) => {
    const pm = await roleJobUser(serviceClient('AC-3586'), 'project_manager', runId('cancel-focus'));
    try {
      await pm.signIn(page);
      // The seed organisation has projects, so the empty list is an empty answer to the page's own read.
      if (path === '/projects') await page.route('**/rest/v1/projects?*', (route) => route.fulfill({ json: [] }));
      await page.goto(path);
      if (path === '/projects') await expect(page.getByText('No projects yet')).toBeVisible();
      const opener = page.getByRole('button', { name: /new project/i });
      await expect(opener).toHaveCount(1);
      await opener.focus();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(/\/projects\/new$/);
      await page.getByRole('button', { name: /^cancel$/i }).first().focus();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(new RegExp(`${path}(\\?.*)?$`));
      await expect(opener).toBeFocused();
    } finally { await pm.cleanup(); }
  });
}
