// @e2e-isolation: serial — adds a run-scoped column to the organisation-wide site report columns and deletes it in finally.
// AC-3952 (daily sales, organisation columns): an Admin adds the number column "Weld diameter", sees it listed, archives it and still sees it, marked archived.
// A person who is not an Admin has no column settings. Entering a value on a report belongs to the next part of the story.
import { test, expect } from '@playwright/test';
import { ORG_ID, runId, serviceClient } from '../support/jobFixtures';
import { roleJobUser } from '../support/roleJobUser';

test.setTimeout(120_000);

test('AC-3952 an Admin adds a number column and archives it; a project manager has no column settings', async ({ page }) => {
  const svc = serviceClient('AC-3952-columns');
  const run = runId('AC3952C');
  const adminUser = await roleJobUser(svc, 'administrator', `${run}-adm`);
  const pm = await roleJobUser(svc, 'project_manager', `${run}-pm`);
  const label = `Weld diameter ${run} (inch)`;
  const stored = async () => {
    const { data, error } = await svc.from('dsr_line_columns').select('kind, archived_at').eq('org_id', ORG_ID).eq('label', label);
    if (error) throw error;
    return data ?? [];
  };

  try {
    await adminUser.signIn(page);
    await page.goto('/administration/projects#projects-site');
    const section = page.locator('#line-columns');
    await expect(section).toBeVisible({ timeout: 30_000 });
    await section.getByRole('button', { name: 'Add column' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel(/^Name/).fill(label);
    await dialog.getByLabel('Type').selectOption('number');
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(dialog).toBeHidden({ timeout: 20_000 });
    await expect.poll(async () => (await stored()).map((r) => r.kind), { timeout: 20_000 }).toEqual(['number']);
    await expect(section.getByText(label, { exact: true })).toBeVisible();

    await section.getByRole('button', { name: `Archive ${label}` }).click();
    await expect.poll(async () => Boolean((await stored())[0]?.archived_at), { timeout: 20_000 }).toBe(true);
    await expect(section.getByRole('button', { name: `Restore ${label}` })).toBeVisible();

    await pm.signIn(page);
    await page.goto('/administration/projects#projects-site');
    // A project manager has no access to this settings page. Wait for the page's own refusal notice, which only the loaded page shows
    // that person, and only then check that the column settings are absent.
    await expect(page.getByRole('alert').filter({ hasText: 'Project setup' })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('heading', { name: 'Report columns' })).toHaveCount(0);
    await expect(page.locator('#line-columns')).toHaveCount(0);
  } finally {
    await svc.from('dsr_line_columns').delete().eq('org_id', ORG_ID).eq('label', label);
    await pm.cleanup();
    await adminUser.cleanup();
  }
});
