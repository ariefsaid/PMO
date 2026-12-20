// @e2e-isolation: self-isolated — owns its users, project, work order equipment usage and expense claim; removes them after the journey.
import { test, expect } from '@playwright/test';
import { waitForFonts } from './helpers';
import { ORG_ID, need, cleanupAll, cleanupEquipment, equipmentCost, projectWithWorkOrders, runId, serviceClient, type EquipmentCostFixture } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';
import { openWorkOrderArea } from './support/workOrderArea';

test.setTimeout(120_000);

test('a project manager reads two actual cost categories on desktop and phone, while hidden prices have an explanation', async ({ page }) => {
  const admin = serviceClient('JOB-cost-category-breakdown');
  const run = runId('COSTCAT');
  const pm = await roleJobUser(admin, 'project_manager', `${run}-pm`);
  const engineer = await roleJobUser(admin, 'engineer', `${run}-eng`);
  let projectId = '';
  let woId = '';
  let claimId = '';
  let equipment: EquipmentCostFixture | undefined;
  try {
    const fx = await projectWithWorkOrders(admin, run, ['Equipment'], { managerId: pm.id });
    projectId = fx.projectId;
    woId = fx.workOrders[0].id;
    equipment = await equipmentCost(admin, run, projectId, 100, [{ woId, day: '2026-11-10', hours: 3 }]);
    // Two distinct direct sources. Neither has a category plan, so neither contributes a variance.
    claimId = need('approved claim', await admin.from('expense_claims').insert({
      org_id: ORG_ID, claimant_id: engineer.id, project_id: projectId, work_order_id: woId,
      kind: 'claim', currency: 'USD', amount: 125, status: 'Approved', title: run,
      approved_by_id: pm.id, approved_at: new Date().toISOString(),
    }).select('id').single()).id;
    await pm.signIn(page);
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/work-orders/${woId}`);
      await openWorkOrderArea(page, 'cost');
      const table = page.getByTestId('wo-page-pva-categories');
      await expect(table).toBeVisible({ timeout: 20_000 });
      await expect(table).toContainText('425');
      for (const [category, actual] of [['equipment', '300'], ['claims', '125']]) {
        const row = table.getByTestId('wo-category-' + category);
        await expect(row).toContainText('No plan');
        await expect(row).toContainText('Unknown');
        await expect(row).toContainText(actual);
      }
      if (width === 390) {
        await waitForFonts(page);
        expect(await table.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
      }
    }
    await engineer.signIn(page);
    await page.goto(`/work-orders/${woId}`);
    await openWorkOrderArea(page, 'cost');
    await expect(page.getByTestId('wo-page-pva-categories')).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: /cost and plan are hidden/i })).toHaveCount(1);
  } finally {
    await cleanupEquipment(admin, equipment);
    await cleanupAll(admin, [['expense_claims', 'id', claimId ? [claimId] : []], ['work_orders', 'id', woId ? [woId] : []], ['projects', 'id', projectId ? [projectId] : []]]);
    await pm.cleanup();
    await engineer.cleanup();
  }
});
