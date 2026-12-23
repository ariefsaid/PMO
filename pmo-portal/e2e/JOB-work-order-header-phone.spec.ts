// @e2e-isolation: self-isolated — creates a project manager, project and work order and cleans up its records.
import { expect, test } from '@playwright/test';
import { waitForFonts } from './helpers';
import { cleanupAll, projectWithWorkOrders, runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';

test('a project manager reads the work order facts on a phone', async ({ page }) => {
  const admin = serviceClient('work order header');
  const run = runId('WOHEADER');
  const manager = await roleJobUser(admin, 'project_manager', run);
  let projectId = '';
  let orderId = '';
  try {
    const fixture = await projectWithWorkOrders(admin, run, ['Pump'], { managerId: manager.id, orderValue: 100 });
    projectId = fixture.projectId;
    const order = fixture.workOrders[0];
    orderId = order.id;
    await page.setViewportSize({ width: 390, height: 844 });
    await manager.signIn(page);
    await page.goto(`/work-orders/${order.id}`);
    const header = page.getByTestId('record-header');
    await expect(header.getByRole('heading', { level: 1 })).toHaveText(order.title);
    await expect(header).toContainText(order.number);
    await expect(header.getByText('Issued', { exact: true })).toBeVisible();
    for (const label of ['Project', 'Client', 'Order value', 'Progress']) await expect(header.getByText(label, { exact: true })).toBeVisible();
    await expect(header.getByTestId('wo-order-value')).toBeVisible();
    await expect(header.getByTestId('record-header-details-toggle')).toHaveCount(0);
    await waitForFonts(page);
    const positions = await Promise.all(['Project', 'Client', 'Order value', 'Progress'].map((label) => header.getByText(label, { exact: true }).boundingBox()));
    expect(positions.every(Boolean)).toBe(true);
    // Approved phone header: the project has its own row, the client and the order value share the next, progress is last.
    const [project, client, orderValue, progress] = positions.map((box) => box!.y);
    expect(client).toBeGreaterThan(project);
    expect(orderValue).toBe(client);
    expect(progress).toBeGreaterThan(client);
  } finally {
    await cleanupAll(admin, [['work_orders', 'id', orderId ? [orderId] : []], ['projects', 'id', projectId ? [projectId] : []]]);
    await manager.cleanup();
  }
});
