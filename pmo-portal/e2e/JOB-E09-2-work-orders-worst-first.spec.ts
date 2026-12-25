// @e2e-isolation: self-isolated — owns its projects, work orders and billing steps; removes them in finally.
// JOB-E09-2: a project manager finds the worst work order in each project group.
import { test, expect } from '@playwright/test';
import { signIn, waitForFonts } from './helpers';
import { ORG_ID, cleanupAll, cleanupEquipment, equipmentCost, projectWithWorkOrders, runId, serviceClient, type EquipmentCostFixture } from './support/jobFixtures';
import { inDays } from './support/jobJourney';

test.setTimeout(120_000);

test('JOB-E09-2 the work order list opens worst first and marks one exception per group', async ({ page }) => {
  const db = serviceClient('JOB-E09-2');
  const run = runId('e09-worst');
  const fixture = await projectWithWorkOrders(db, run + '-a', ['Two late', 'One late over', 'One late', 'Over', 'Ordinary']);
  const ids = fixture.workOrders.map((row) => row.id);
  const projects = [fixture.projectId];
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
    const other = await projectWithWorkOrders(db, run + '-b', ['Late', 'On time']);
    projects.push(other.projectId);
    ids.push(...other.workOrders.map((row) => row.id));
    const secondLate = other.workOrders[0];
    const secondStep = await db.from('work_order_billing_steps').insert({
      ...steps[0], project_id: other.projectId, work_order_id: secondLate.id,
    });
    if (secondStep.error) throw secondStep.error;

    await signIn(page, 'pm@acme.test', { goto: '/work-orders' });
    const search = page.getByRole('searchbox', { name: 'Search by number, title or project' });
    await search.fill(run + '-a');
    const rows = page.getByRole('row').filter({ hasText: run });
    await expect(rows).toHaveCount(5);
    await expect(page.getByTestId(`wo-missing-${ids[0]}`)).toContainText('2 late', { timeout: 30000 });
    // The summary tile includes unrelated projects. Check the two actual overruns here.
    await expect(rows.filter({ hasText: 'Over budget by' })).toHaveCount(2, { timeout: 30000 });
    await expect(rows).toContainText(fixture.workOrders.map((row) => row.number));
    await expect(page.getByRole('columnheader', { name: 'Still missing' })).toHaveAttribute('aria-sort', 'descending');
    const highlighted = rows.filter({ has: page.locator('.text-destructive-text') });
    await expect(highlighted).toHaveCount(1);
    await expect(highlighted).toContainText(fixture.workOrders[0].number);

    await search.fill(run);
    await expect(rows).toHaveCount(7);
    await expect(page.getByTestId(`wo-missing-${secondLate.id}`)).toContainText('1 late');
    const group = page.getByRole('combobox', { name: 'Group by' });
    await group.selectOption('project');
    await expect(highlighted).toHaveCount(2);
    for (const winner of [fixture.workOrders[0], secondLate]) {
      await expect(highlighted.filter({ hasText: winner.number })).toHaveCount(1);
    }
    // Both projects have issued orders only. Regrouping must clear the second highlight.
    await group.selectOption('status');
    await expect(highlighted).toHaveCount(1);
    await expect(highlighted).toContainText(fixture.workOrders[0].number);
  } finally {
    await cleanupEquipment(db, equipment);
    await cleanupAll(db, [
      ['work_order_plan_lines', 'work_order_id', ids],
      ['work_order_billing_steps', 'work_order_id', ids],
      ['work_orders', 'id', ids],
      ['projects', 'id', projects],
    ]);
  }
});

test('JOB-E09-3 a project manager chooses the work order figures', async ({ page }) => {
  const db = serviceClient('JOB-E09-3');
  const { projectId } = await projectWithWorkOrders(db, runId('e09-columns'), ['Columns']);
  try {
    await checkColumns(page);
  } finally {
    await cleanupAll(db, [
      ['work_orders', 'project_id', [projectId]],
      ['projects', 'id', [projectId]],
    ]);
  }
});

async function checkColumns(page: import('@playwright/test').Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, 'pm@acme.test', { goto: '/work-orders' });
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith('pmo.table.work-orders.columns.v1:') || key.startsWith('pmo.table.work-orders.columns.v2:')) localStorage.removeItem(key);
    }
  });
  await page.reload();
  await waitForFonts(page);
  const headers = ['Work order', 'Project', 'Status', 'Progress', 'Direct cost', 'Budget variance', 'Billed', 'Still missing'];
  for (const name of headers) {
    const header = page.getByRole('columnheader', { name, exact: true });
    await expect(header).toBeVisible();
    const box = await header.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(1440);
  }
  const scroller = page.getByTestId('dt-table-branch');
  expect(await scroller.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
  await expect(page.getByRole('columnheader', { name: 'Budget', exact: true })).toHaveCount(0);
  await expect(page.getByRole('columnheader', { name: 'Order value', exact: true })).toHaveCount(0);
  await page.getByTestId('work-orders-toolbar-row').getByRole('button', { name: /columns/i }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Budget', exact: true }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Order value', exact: true }).click();
  await page.keyboard.press('Escape');
  for (const name of ['Budget', 'Order value']) {
    await expect(page.getByRole('columnheader', { name, exact: true })).toBeVisible();
  }
  await page.reload();
  await expect(page.getByRole('columnheader', { name: 'Budget', exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('columnheader', { name: 'Order value', exact: true })).toBeVisible();
}
