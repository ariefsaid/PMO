// @e2e-isolation: self-isolated — owns its quantity-surveyor login, its project, its issued work order and that order's billing steps; deletes them in finally.
/**
 * #3846: the Quantity Surveyor sees on the work order list that billing steps are open and goes to them. Goal oracle: two clicks (the
 * row, then the link in its drawer) end on the billing steps of that work order, on screen.
 */
import { test, expect } from '@playwright/test';
import { cleanupAll, dropProject, ok, ORG_ID, projectWithWorkOrders, runId, serviceClient } from './support/jobFixtures';
import { inDays } from './support/jobJourney';
import { roleJobUser } from './support/roleJobUser';

test.setTimeout(120_000);

test('JOB-3846 the quantity surveyor goes from the list to the open billing steps in two clicks', async ({ page }) => {
  const db = serviceClient('JOB-3846 steps');
  const run = runId('job3846s');
  const surveyor = await roleJobUser(db, 'quantity_surveyor', run);
  let projectId = '';
  let workOrderId = '';
  try {
    const fixture = await projectWithWorkOrders(db, run, ['culvert order'], { startDate: inDays(-20), endDate: inDays(20) });
    projectId = fixture.projectId;
    const [order] = fixture.workOrders;
    workOrderId = order.id;
    ok('billing steps', await db.from('work_order_billing_steps').insert(['Measure', 'Client signature', 'Tax papers'].map((name, i) => ({
      org_id: ORG_ID, work_order_id: order.id, project_id: projectId, position: i + 1, name: `${run} ${name}`, started_on: i === 0 ? inDays(-1) : null,
    }))));

    await surveyor.signIn(page);
    await page.goto('/work-orders');
    await page.getByLabel('Search by number, title or project', { exact: true }).fill(run);
    const row = page.getByRole('button', { name: new RegExp(`^Open ${order.number}`) });
    await expect(row).toBeVisible({ timeout: 60_000 });

    // Click one: the row. Click two: the link.
    await row.click();
    const link = page.getByRole('dialog').getByRole('link', { name: '3 billing steps open' });
    await expect(link).toBeVisible({ timeout: 30_000 });
    await link.click();

    await expect(page).toHaveURL((url) => url.pathname === `/work-orders/${order.id}/billing` && url.hash === '#billing-steps');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const steps = page.locator('#billing-steps');
    await expect(steps.getByTestId('wo-billing-step')).toHaveCount(3, { timeout: 30_000 });
    await expect(steps.getByRole('heading', { name: 'Billing steps' })).toBeInViewport();
  } finally {
    await cleanupAll(db, [
      ['work_order_billing_steps', 'work_order_id', workOrderId ? [workOrderId] : []],
      ['work_orders', 'id', workOrderId ? [workOrderId] : []],
    ]);
    if (projectId) await dropProject(db, projectId, []);
    await surveyor.cleanup();
  }
});
