// @e2e-isolation: self-isolated — owns its users, project, work order and equipment usage; removes them after the journey.
import { test, expect } from '@playwright/test';
import { cleanupAll, cleanupEquipment, equipmentCost, projectWithWorkOrders, runId, serviceClient, type EquipmentCostFixture } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';
import { openWorkOrderArea } from './support/workOrderArea';

test.setTimeout(120_000);

test('a project manager reads the category on desktop and phone, while hidden prices have an explanation', async ({ page }) => {
  const admin = serviceClient('JOB-cost-category-breakdown');
  const run = runId('COSTCAT');
  const pm = await roleJobUser(admin, 'project_manager', `${run}-pm`);
  const engineer = await roleJobUser(admin, 'engineer', `${run}-eng`);
  let projectId = '';
  let woId = '';
  let equipment: EquipmentCostFixture | undefined;
  try {
    const fx = await projectWithWorkOrders(admin, run, ['Equipment'], { managerId: pm.id });
    projectId = fx.projectId;
    woId = fx.workOrders[0].id;
    equipment = await equipmentCost(admin, run, projectId, 100, [{ woId, day: '2026-11-10', hours: 3 }]);
    await pm.signIn(page);
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/work-orders/${woId}`);
      await openWorkOrderArea(page, 'cost');
      const table = page.getByTestId('wo-page-pva-categories');
      await expect(table).toBeVisible({ timeout: 20_000 });
      await expect(table.getByTestId('wo-category-equipment')).toContainText('No plan');
      await expect(table.getByTestId('wo-category-equipment')).toContainText('300');
    }
    await engineer.signIn(page);
    await page.goto(`/work-orders/${woId}`);
    await openWorkOrderArea(page, 'cost');
    await expect(page.getByTestId('wo-page-pva-categories')).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: /cost and plan are hidden/i })).toHaveCount(1);
  } finally {
    await cleanupEquipment(admin, equipment);
    await cleanupAll(admin, [['work_orders', 'id', woId ? [woId] : []], ['projects', 'id', projectId ? [projectId] : []]]);
    await pm.cleanup();
    await engineer.cleanup();
  }
});
