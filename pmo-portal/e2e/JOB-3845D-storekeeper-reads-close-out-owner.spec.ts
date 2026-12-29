// @e2e-isolation: self-isolated — owns its storekeeper login, project, issued work order and one close-out item; deletes only those rows in finally.
/**
 * JOB-3845D — a Storekeeper opens a work order's close-out list, where the current item belongs to another job role.
 * Goal oracle: the item has no Update button for them, and one line names the role that completes it.
 */
import { test, expect } from '@playwright/test';
import { cleanupAll, ok, ORG_ID, projectWithWorkOrders, runId, serviceClient } from './support/jobFixtures';
import { orgToday } from './support/jobJourney';
import { roleJobUser } from './support/roleJobUser';
import { openWorkOrderArea } from './support/workOrderArea';

test.setTimeout(120_000);

test('JOB-3845D a Storekeeper reads who completes a close-out item they cannot update', async ({ page }) => {
  const svc = serviceClient('JOB-3845D');
  const run = runId('JOB3845D');
  const keeper = await roleJobUser(svc, 'storekeeper', run);
  const itemId = crypto.randomUUID();
  const itemName = `${run} final account`;
  let projectId = '';
  let workOrderId = '';
  try {
    const fx = await projectWithWorkOrders(svc, run, ['Piling']);
    projectId = fx.projectId;
    workOrderId = fx.workOrders[0].id;
    ok('close-out item', await svc.from('work_order_closeout_items').insert({
      id: itemId, org_id: ORG_ID, work_order_id: workOrderId, project_id: projectId, position: 1, name: itemName, required: true,
      started_on: orgToday(), owner_job_role: 'project_control_manager',
    }));

    await keeper.signIn(page);
    await page.goto(`/work-orders/${workOrderId}`);
    await openWorkOrderArea(page, 'checks');
    await expect(page.getByTestId(`closeout-who-${itemId}`)).toHaveText('Only Project Control Manager, Finance, an Admin or the project manager completes this item.', { timeout: 30_000 });
    await expect(page.getByRole('button', { name: `Update ${itemName}` })).toHaveCount(0);
  } finally {
    await cleanupAll(svc, [['work_order_closeout_items', 'id', [itemId]], ['work_orders', 'id', [workOrderId].filter(Boolean)], ['projects', 'id', [projectId].filter(Boolean)]]);
    await keeper.cleanup();
  }
});
