// @e2e-isolation: self-isolated — owns its project and work orders and deletes them after the journey.
import { test, expect } from '@playwright/test';
import { signIn } from './helpers';
import { cleanupAll, need, ok, ORG_ID, PM_ID, projectWithWorkOrders, runId, serviceClient } from './support/jobFixtures';

test('a project manager previews a filtered paged work order and returns to the list', async ({ page }) => {
  const admin = serviceClient('JOB-list-drawer-return');
  const run = runId('drawer');
  const fixture = await projectWithWorkOrders(admin, run, Array.from({ length: 30 }, (_, i) => `Work ${i + 1}`), { managerId: PM_ID });
  try {
    // Progress needs priced scope. Give every order an allocation so page two is independent of tie ordering.
    const item = need('priced scope', await admin.from('boq_items').insert({
      org_id: ORG_ID, project_id: fixture.projectId, item_code: 'DR', description: 'Ducts',
      unit: 'm', quantity: fixture.workOrders.length, rate: 10,
    }).select('id').single());
    ok('allocate scope', await admin.from('work_order_lines').insert(fixture.workOrders.map(({ id }) => ({
      org_id: ORG_ID, work_order_id: id, boq_item_id: item.id, quantity: 1,
    }))));
    await signIn(page, 'pm@acme.test');
    await page.goto('/work-orders');
    await page.getByRole('searchbox', { name: 'Search by number, title or project' }).fill(run);
    await expect(page).toHaveURL(/[?&]q=/); // the typed word reaches the address after a pause and starts at page 1
    await expect(page.getByRole('button', { name: 'Next page' })).toBeEnabled();
    await page.getByRole('button', { name: 'Next page' }).click();
    await expect(page).toHaveURL(/page=2/);
    const rows = page.getByRole('table', { name: 'Work order', exact: true }).getByRole('row').filter({ hasText: run });
    await expect(rows).toHaveCount(5);
    const matchingRow = rows.first();
    const title = (await matchingRow.getByRole('rowheader').innerText()).split('\n')[0].trim();
    const record = fixture.workOrders.find((order) => order.title === title);
    expect(record).toBeDefined();
    const matchingRowProgress = matchingRow.getByTestId(`wo-progress-${record!.id}`);
    await expect(matchingRowProgress.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');
    await expect(matchingRowProgress.getByText('0%', { exact: true })).toBeVisible();
    await matchingRow.getByRole('button', { name: /open/i }).click();
    const drawer = page.getByRole('dialog', { name: title });
    await expect(drawer).toContainText(record!.number);
    await expect(drawer).toContainText('Progress');
    const drawerProgress = drawer.getByTestId(`wo-progress-${record!.id}`);
    await expect(drawerProgress.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');
    await expect(drawerProgress.getByText('0%', { exact: true })).toBeVisible();
    await expect(drawer).toContainText('Still missing');
    const link = drawer.getByRole('link', { name: 'Open full page' });
    await expect(link).toHaveAttribute('href', `/work-orders/${record!.id}`);
    const listUrl = page.url();
    await link.click();
    await expect(page).toHaveURL(new RegExp(`/work-orders/${record!.id}$`));
    await page.goBack();
    await expect(page).toHaveURL(listUrl);
    await expect(rows).toHaveCount(5);
    const returned = rows.filter({ has: page.getByText(record!.number, { exact: true }) });
    await expect(returned.getByRole('rowheader').getByText(title, { exact: true })).toBeVisible();
  } finally {
    const ids = fixture.workOrders.map(({ id }) => id);
    await cleanupAll(admin, [
      ['work_order_lines', 'work_order_id', ids], ['boq_items', 'project_id', [fixture.projectId]],
      ['work_orders', 'id', ids], ['projects', 'id', [fixture.projectId]],
    ]);
  }
});
