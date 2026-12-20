// @e2e-isolation: self-isolated — owns its project and work orders and deletes them after the journey.
import { test, expect } from '@playwright/test';
import { signIn } from './helpers';
import { cleanupAll, PM_ID, projectWithWorkOrders, runId, serviceClient } from './support/jobFixtures';

test('a project manager previews a filtered paged work order and returns to the list', async ({ page }) => {
  const admin = serviceClient('JOB-list-drawer-return');
  const run = runId('drawer');
  const fixture = await projectWithWorkOrders(admin, run, Array.from({ length: 30 }, (_, i) => `Work ${i + 1}`), { managerId: PM_ID });
  try {
    await signIn(page, 'pm@acme.test');
    await page.goto('/work-orders');
    await page.getByRole('searchbox', { name: 'Search by number, title or project' }).fill(run);
    await expect(page.getByRole('button', { name: 'Next page' })).toBeEnabled();
    await page.getByRole('button', { name: 'Next page' }).click();
    await expect(page).toHaveURL(/page=2/);
    const matchingRow = page.getByRole('row').filter({ hasText: run }).first();
    const title = (await matchingRow.getByRole('rowheader').innerText()).split('\n')[0].trim();
    const record = fixture.workOrders.find((order) => order.title === title);
    expect(record).toBeDefined();
    const progress = (await matchingRow.getByTestId(`wo-progress-${record!.id}`).innerText()).trim();
    await matchingRow.getByRole('button', { name: /open/i }).click();
    const drawer = page.getByRole('dialog', { name: title });
    await expect(drawer).toContainText(record!.number);
    await expect(drawer).toContainText('Progress');
    await expect(drawer).toContainText(progress);
    await expect(drawer).toContainText('Still missing');
    const link = drawer.getByRole('link', { name: 'Open full page' });
    await expect(link).toHaveAttribute('href', `/work-orders/${record!.id}`);
    const listUrl = page.url();
    await link.click();
    await expect(page).toHaveURL(new RegExp(`/work-orders/${record!.id}$`));
    await page.goBack();
    await expect(page).toHaveURL(listUrl);
    await expect(page.getByRole('row').filter({ hasText: title })).toBeVisible();
  } finally {
    await cleanupAll(admin, [['work_orders', 'id', fixture.workOrders.map((order) => order.id)], ['projects', 'id', [fixture.projectId]]]);
  }
});
