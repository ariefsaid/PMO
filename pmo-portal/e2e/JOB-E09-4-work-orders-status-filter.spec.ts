// @e2e-isolation: self-isolated — creates one project, its work orders and figures, then removes them.
import { test, expect } from '@playwright/test';
import { signIn } from './helpers';
import { ORG_ID, cleanupAll, cleanupEquipment, equipmentCost, projectWithWorkOrders, runId, serviceClient, type EquipmentCostFixture } from './support/jobFixtures';
import { inDays } from './support/jobJourney';
import { addBuilderFilter } from './support/filter-builder';

test.setTimeout(120_000);

test('JOB-E09-4 managers filter exceptions and engineers retain their existing figure gates', async ({ page }) => {
  const db = serviceClient('JOB-E09-4');
  const run = runId('e09-status');
  const fixture = await projectWithWorkOrders(db, run, ['Late', 'Over', 'Ordinary']);
  const ids = fixture.workOrders.map((order) => order.id);
  let equipment: EquipmentCostFixture | undefined;
  try {
    equipment = await equipmentCost(db, run, fixture.projectId, 300, [{ woId: ids[1], day: inDays(-2), hours: 1 }]);
    const plans = await db.from('work_order_plan_lines').insert(ids.map((work_order_id) => ({ org_id: ORG_ID, project_id: fixture.projectId, work_order_id, kind: 'direct_budget', value: 200 })));
    if (plans.error) throw plans.error;
    const step = await db.from('work_order_billing_steps').insert({ org_id: ORG_ID, project_id: fixture.projectId, work_order_id: ids[0], position: 1, name: 'Late', target_days: 3, started_on: inDays(-20) });
    if (step.error) throw step.error;
    const route = `/work-orders?project=${fixture.projectId}`;
    await signIn(page, 'pm@acme.test', { goto: '/work-orders' });
    await page.goto(route);
    const rows = page.getByRole('table', { name: 'Work order', exact: true }).getByRole('row').filter({ hasText: run });
    await expect(rows).toHaveCount(3);
    const summary = page.getByTestId('list-page-summary');
    await expect(summary.getByText('Order value', { exact: true })).toBeVisible();
    await expect(summary.getByText('Billed', { exact: true })).toBeVisible();
    await expect(summary.getByText('Left to bill', { exact: true })).toBeVisible();
    const chips = page.getByTestId('work-orders-filter-chips');
    for (const [key, label, id] of [['late', 'Late', ids[0]], ['over', 'Over budget', ids[1]]] as const) {
      // A tile is a button once its figure has loaded.
      await page.locator(`button[data-testid="work-orders-tile-${key}"]`).click();
      await expect(chips).toContainText('Status');
      await expect(chips).toContainText(label);
      await expect(rows).toHaveCount(1);
      await expect(rows).toContainText(fixture.workOrders.find((order) => order.id === id)!.number);
      await expect(page.getByTestId('work-orders-toolbar-row')).toContainText(/1 of \d+/);
    }
    await signIn(page, 'engineer@acme.test', { goto: '/work-orders' });
    await page.goto(route);
    await expect(rows).toHaveCount(3);
    await expect(summary.getByText('Order value', { exact: true })).toHaveCount(0);
    await expect(summary.getByText('Billed', { exact: true })).toHaveCount(0);
    await expect(summary.getByText('Left to bill', { exact: true })).toHaveCount(0);
    await expect(page.getByTestId('work-orders-tile-over')).toHaveCount(0);
    // The denominator is all work orders visible to this engineer, across projects.
    const count = page.getByTestId('list-page-count');
    await expect(count).toHaveText(/^3 of \d+ work orders$/);
    const total = Number((await count.innerText()).split(' ')[2]);
    expect(total).toBeGreaterThanOrEqual(3);
    // Someone who reads only some billing steps gets no late count, and chooses Late as a status filter.
    await expect(page.getByTestId('work-orders-tile-late')).toHaveCount(0);
    await addBuilderFilter(page, 'Status', { option: 'Late' });
    await expect(chips).toContainText('Late');
    // The engineer can see the work order, but the unassigned billing step is outside their role.
    await expect(count).toHaveText(`0 of ${total} work orders`);
    await expect(rows).toHaveCount(0);
    await expect(page.getByText('No work order matches these filters.', { exact: true })).toBeVisible();
    const assigned = await db.from('work_order_billing_steps')
      .update({ assignee_id: '00000000-0000-0000-0000-0000000000a4' })
      .eq('work_order_id', ids[0]).select('id').single();
    if (assigned.error) throw assigned.error;
    await page.reload();
    await expect(chips).toContainText('Late');
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText(fixture.workOrders[0].number);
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
