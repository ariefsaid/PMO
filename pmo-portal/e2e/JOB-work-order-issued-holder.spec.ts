// @e2e-isolation: self-isolated — creates and cleans up its project, orders and role logins.
import { expect, test } from '@playwright/test';
import { cleanupAll, ok, projectWithWorkOrders, runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';

test('a project manager reads the issued work order holder and next step', async ({ page }) => {
  const admin = serviceClient('issued work order holder');
  const run = runId('WOISSUED');
  const manager = await roleJobUser(admin, 'project_manager', `${run}-manager`);
  const engineer = await roleJobUser(admin, 'engineer', `${run}-engineer`);
  let projectId = '';
  let orderIds: string[] = [];
  try {
    const fixture = await projectWithWorkOrders(admin, run, ['With engineer', 'Without engineer'], { managerId: manager.id });
    projectId = fixture.projectId;
    orderIds = fixture.workOrders.map((order) => order.id);
    ok('assign engineer', await admin.from('work_orders').update({ responsible_person_id: engineer.id }).eq('id', orderIds[0]));
    await manager.signIn(page);
    await page.goto(`/work-orders/${orderIds[0]}`);
    const line = page.getByTestId('record-header').getByTestId('wo-issued-holder');
    await expect(line).toContainText(`${run}-engineer`);
    await expect(line).toContainText('Next: complete close-out checks.');
    await page.getByTestId('record-header').getByRole('button', { name: 'History' }).click();
    const history = page.getByRole('dialog', { name: 'History' });
    await expect(history.getByTestId('history-event').first()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(history).toBeHidden();
    await page.goto(`/work-orders/${orderIds[1]}`);
    await expect(line).toContainText(`${run}-manager`);
    await expect(line).toContainText('Next: complete close-out checks.');
  } finally {
    await cleanupAll(admin, [['work_orders', 'id', orderIds], ['projects', 'id', projectId ? [projectId] : []]]);
    await engineer.cleanup();
    await manager.cleanup();
  }
});
