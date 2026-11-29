// @e2e-isolation: self-isolated — owns its project-control-manager login, project, work order and billing steps; deletes them in finally.
// JOB-PCM (project control, #3137, owner ruling 29 Nov 2026): the Project Control Manager acts on project-control steps on every project.
// On a project another person manages, the control manager marks the current billing step of a released work order done (the next
// step becomes current) and opens the project's plan against actual, where the work order's row offers Plan.
import { test, expect } from '@playwright/test';
import { cleanupAll, ORG_ID, ok, projectWithWorkOrders, runId, serviceClient } from './support/jobFixtures';
import { orgToday } from './support/jobJourney';
import { roleJobUser } from './support/roleJobUser';
import { openRowUpdate, openWorkOrderArea } from './support/workOrderArea';

test.setTimeout(150_000);

test('JOB-PCM the project control manager marks a billing step done and opens plan against actual on a project it does not manage', async ({ page }) => {
  const admin = serviceClient('JOB-PCM');
  const run = runId('JOBPCM');
  const pcm = await roleJobUser(admin, 'project_control_manager', run);

  let projectId = '';
  let woIds: string[] = [];
  try {
    // the project is managed by the seeded project manager, not by the control manager
    const fx = await projectWithWorkOrders(admin, run, ['Pipe rack']);
    projectId = fx.projectId;
    woIds = fx.workOrders.map((w) => w.id);
    const wo = fx.workOrders[0];
    ok('steps', await admin.from('work_order_billing_steps').insert([
      { org_id: ORG_ID, work_order_id: wo.id, project_id: projectId, position: 1, name: `Measure ${run}`, owner_role_key: 'quantity_surveyor', started_on: orgToday() },
      { org_id: ORG_ID, work_order_id: wo.id, project_id: projectId, position: 2, name: `Invoice ${run}`, owner_role_key: 'finance_officer' },
    ]));

    await pcm.signIn(page);
    await page.goto(`/work-orders/${wo.id}`);
    await openWorkOrderArea(page, 'billing');
    await expect(page.getByTestId('wo-billing-steps-summary')).toContainText('2 steps not finished', { timeout: 30_000 });
    await openRowUpdate(page, `Measure ${run}`);
    await page.getByRole('button', { name: `Mark Measure ${run} done` }).click();
    // the goal: the step is finished and the next one is waiting
    await expect(page.getByTestId('wo-billing-steps-summary')).toContainText('1 step not finished', { timeout: 15_000 });
    await expect(page.getByTestId('wo-billing-steps').getByRole('listitem', { name: `Measure ${run}` })).toContainText('Done');

    // the outcome is recorded, not just shown: after a reload the step is still done and the next one is the open one
    await page.reload();
    await openWorkOrderArea(page, 'billing');
    await expect(page.getByTestId('wo-billing-steps-summary')).toContainText('1 step not finished', { timeout: 30_000 });
    await expect(page.getByTestId('wo-billing-steps').getByRole('listitem', { name: `Measure ${run}` })).toContainText('Done');
    await expect(page.getByTestId('wo-billing-steps').getByRole('listitem', { name: `Invoice ${run}` })).not.toContainText('Done');

    // plan against actual on the same project: the work order's row is there and offers Plan
    await page.goto(`/projects/${projectId}/orders`);
    const row = page.getByTestId(`wo-pva-row-${wo.id}`);
    await expect(row).toBeVisible({ timeout: 30_000 });
    await expect(row.getByRole('button', { name: /^plan$/i })).toBeVisible();
  } finally {
    await cleanupAll(admin, [
      ['work_order_billing_steps', 'work_order_id', woIds],
      ['work_orders', 'id', woIds],
      ['projects', 'id', projectId ? [projectId] : []],
    ]);
    for (const id of woIds) await admin.from('notifications').delete().eq('metadata->entity->>id', id);
    await pcm.cleanup();
  }
});
