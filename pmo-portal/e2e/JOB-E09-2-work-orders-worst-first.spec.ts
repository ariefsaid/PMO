// @e2e-isolation: self-isolated — owns its project, work orders and billing steps; removes them in finally.
// JOB-E09-2: a project manager finds the worst work order in each status group.
import { test, expect } from '@playwright/test';
import { signIn } from './helpers';
import { ORG_ID, cleanupAll, cleanupEquipment, equipmentCost, projectWithWorkOrders, runId, serviceClient, type EquipmentCostFixture } from './support/jobFixtures';
import { inDays } from './support/jobJourney';

test.setTimeout(120_000);

test('JOB-E09-2 the work order list opens worst first and marks one exception per group', async ({ page }) => {
  const db = serviceClient('JOB-E09-2');
  const run = runId('e09-worst');
  const fixture = await projectWithWorkOrders(db, run, ['Two late', 'One late over', 'One late', 'Over', 'Ordinary']);
  const ids = fixture.workOrders.map((row) => row.id);
  let equipment: EquipmentCostFixture | undefined;
  try {
    equipment = await equipmentCost(db, run, fixture.projectId, 300, [{ woId: ids[1], day: inDays(-2), hours: 1 }, { woId: ids[3], day: inDays(-2), hours: 1 }]);
    const plan = await db.from('work_order_plan_lines').insert(ids.map((work_order_id) => ({ org_id: ORG_ID, project_id: fixture.projectId, work_order_id, kind: 'direct_budget', value: 200 })));
    if (plan.error) throw plan.error;
    const steps = [0, 0, 1, 2].map((index, position) => ({
      org_id: ORG_ID, project_id: fixture.projectId, work_order_id: ids[index], position: index === 0 ? position + 1 : 1,
      name: `Late ${position}`, target_days: 3, started_on: inDays(-20),
    }));
    const inserted = await db.from('work_order_billing_steps').insert(steps);
    if (inserted.error) throw inserted.error;
    await signIn(page, 'pm@acme.test');
    await page.goto('/work-orders');
    await page.getByRole('searchbox').fill(run);
    await expect(page.getByTestId(`wo-missing-${ids[0]}`)).toContainText('2 late', { timeout: 30000 });
    const rows = page.getByRole('row').filter({ hasText: run });
    await expect(rows).toHaveCount(5);
    await expect(page.getByTestId('work-orders-tile-over')).toContainText('2', { timeout: 30000 });
    const texts = await rows.allTextContents();
    for (let index = 0; index < ids.length; index++) expect(texts[index]).toContain(fixture.workOrders[index].number);
    await expect(page.getByRole('columnheader', { name: 'Still missing' })).toHaveAttribute('aria-sort', 'descending');
    await expect(rows.locator('.text-destructive-text')).toHaveCount(1);
    await page.getByRole('combobox', { name: 'Group by' }).selectOption('status');
    await expect(rows.filter({ has: page.locator('.text-destructive-text') })).toHaveCount(1);
  } finally {
    await cleanupEquipment(db, equipment);
    await cleanupAll(db, [
      ['work_order_plan_lines', 'work_order_id', ids],
      ['work_order_billing_steps', 'work_order_id', ids],
      ['work_orders', 'id', ids],
      ['projects', 'id', [fixture.projectId]],
    ]);
  }
});
