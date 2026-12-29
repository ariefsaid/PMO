// @e2e-isolation: self-isolated — owns its billing-officer login, its project, its issued work order with no billing steps and its uniquely named template, which is never the organisation's default; deletes them in finally.
/**
 * #3514: a work order issued before the organisation had a billing step template has no steps. Goal oracle: from the order's Billing
 * tab the Billing Officer applies an existing template, reads its steps on that order, and finds them there after a reload.
 */
import { test, expect } from '@playwright/test';
import { cleanupAll, dropProject, need, ok, ORG_ID, projectWithWorkOrders, runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';
import { openWorkOrderArea } from './support/workOrderArea';

test.setTimeout(120_000);

test('JOB-3514 the billing officer applies a billing step template to a work order that has no steps', async ({ page }) => {
  const db = serviceClient('JOB-3514');
  const run = runId('job3514');
  const officer = await roleJobUser(db, 'billing_officer', run);
  let projectId = '';
  let workOrderId = '';
  let templateId = '';
  try {
    const fixture = await projectWithWorkOrders(db, run, ['drainage order']);
    projectId = fixture.projectId;
    workOrderId = fixture.workOrders[0].id;
    templateId = need('template', await db.from('billing_step_templates').insert({ org_id: ORG_ID, name: `${run} template` }).select('id').single()).id as string;
    ok('template steps', await db.from('billing_step_template_steps').insert([
      { org_id: ORG_ID, template_id: templateId, position: 1, name: `${run} Prepare evidence`, owner_role_key: 'billing_officer' },
      { org_id: ORG_ID, template_id: templateId, position: 2, name: `${run} Send invoice`, owner_role_key: 'billing_officer' },
    ]));

    await officer.signIn(page);
    await page.goto(`/work-orders/${workOrderId}`);
    await openWorkOrderArea(page, 'billing');
    const empty = page.getByTestId('wo-billing-steps-empty');
    await expect(empty).toContainText('No billing steps to show.', { timeout: 30_000 });
    await empty.getByRole('button', { name: 'Apply a template' }).click();
    const dialog = page.getByRole('dialog', { name: 'Apply a billing template' });
    await dialog.getByLabel('Template').selectOption({ label: `${run} template` });
    await dialog.getByRole('button', { name: 'Apply template' }).click();
    await expect(dialog).toBeHidden({ timeout: 30_000 });

    const steps = page.getByTestId('wo-billing-steps').getByTestId('wo-billing-step');
    const readSteps = async () => {
      await expect(steps).toHaveCount(2, { timeout: 30_000 });
      await expect(steps.nth(0)).toContainText(`${run} Prepare evidence`);
      await expect(steps.nth(0)).toContainText('Current');
      await expect(steps.nth(1)).toContainText(`${run} Send invoice`);
      await expect(steps.nth(1)).toContainText('Not yet open');
    };
    await readSteps();
    // The order has steps now, so the action is gone.
    await expect(page.getByRole('button', { name: 'Apply a template' })).toHaveCount(0);
    await page.reload();
    await readSteps();
  } finally {
    await cleanupAll(db, [
      ['work_order_billing_steps', 'work_order_id', workOrderId ? [workOrderId] : []],
      ['work_orders', 'id', workOrderId ? [workOrderId] : []],
      ['billing_step_templates', 'id', templateId ? [templateId] : []],
    ]);
    if (projectId) await dropProject(db, projectId, []);
    await officer.cleanup();
  }
});
