// @e2e-isolation: self-isolated — owns its quantity-surveyor login, its project, its issued work order with billing steps and its claim with billing stages; deletes them in finally.
/**
 * #3865: a claim and its work order each carry a list of billing steps with different progress. Goal oracle: from the claim the
 * Quantity Surveyor reads that the work order's list does not hold the invoice, sees where that list stands, and follows the link
 * to that work order's billing steps.
 */
import { test, expect } from '@playwright/test';
import { cleanupAll, dropProject, need, ok, ORG_ID, PM_ID, projectWithWorkOrders, runId, serviceClient } from './support/jobFixtures';
import { inDays } from './support/jobJourney';
import { roleJobUser } from './support/roleJobUser';

test.setTimeout(120_000);

test('JOB-3865 the quantity surveyor reads on the claim that the work order\'s list does not hold the invoice', async ({ page }) => {
  const db = serviceClient('JOB-3865');
  const run = runId('job3865');
  const surveyor = await roleJobUser(db, 'quantity_surveyor', run);
  let projectId = '';
  let workOrderId = '';
  let claimId = '';
  try {
    const fixture = await projectWithWorkOrders(db, run, ['culvert order'], { startDate: inDays(-20), endDate: inDays(20) });
    projectId = fixture.projectId;
    const [order] = fixture.workOrders;
    workOrderId = order.id;
    // The work order's list still stands at its second step; the claim has already passed the step of the same name.
    ok('work order steps', await db.from('work_order_billing_steps').insert([
      { org_id: ORG_ID, work_order_id: order.id, project_id: projectId, position: 1, name: `${run} Submit`, started_on: inDays(-6), done_on: inDays(-4), done_by: PM_ID },
      { org_id: ORG_ID, work_order_id: order.id, project_id: projectId, position: 2, name: `${run} QS check`, started_on: inDays(-4), done_on: null, done_by: null },
      { org_id: ORG_ID, work_order_id: order.id, project_id: projectId, position: 3, name: `${run} Tax papers`, started_on: null, done_on: null, done_by: null },
    ]));
    claimId = need('claim', await db.from('progress_claims').insert({
      org_id: ORG_ID, project_id: projectId, work_order_id: order.id, kind: 'progress', currency: 'USD', gross_amount: 1000, created_by: PM_ID,
    }).select('id').single()).id;
    ok('claim stages', await db.from('claim_billing_stages').insert([
      { org_id: ORG_ID, claim_id: claimId, project_id: projectId, position: 1, name: `${run} QS check`, client_side: false, started_on: inDays(-4), completed_on: inDays(-2), completed_by: PM_ID },
      { org_id: ORG_ID, claim_id: claimId, project_id: projectId, position: 2, name: `${run} Client approval`, client_side: false, started_on: inDays(-2), completed_on: null, completed_by: null },
    ]));

    await surveyor.signIn(page);
    await page.goto(`/projects/${projectId}/contract?open=${claimId}&openType=billingClaim`);
    const claim = page.locator(`[aria-labelledby="billing-stages-${claimId}"]`);
    await expect(claim).toBeVisible({ timeout: 60_000 });
    await expect(claim).toContainText('1 of 2 complete');

    // The block names the work order, says which list holds the invoice, and shows its own, different progress.
    const block = claim.getByTestId('claim-wo-steps');
    await expect(block.getByRole('heading', { name: `Work order billing steps ${order.number}` })).toBeVisible({ timeout: 30_000 });
    await expect(block).toContainText('This list belongs to the work order and does not hold the invoice.');
    await expect(block).toContainText(`1 of 3 steps finished · now: ${run} QS check`);
    await expect(block.getByRole('listitem').filter({ hasText: `${run} QS check` })).toContainText('Current');
    await expect(block.getByRole('button')).toHaveCount(0);

    await block.getByRole('link', { name: "Open the work order's billing steps" }).click();
    await expect(page).toHaveURL((url) => url.pathname === `/work-orders/${order.id}/billing`);
    await expect(page.locator('#billing-steps').getByTestId('wo-billing-step')).toHaveCount(3, { timeout: 30_000 });
  } finally {
    await cleanupAll(db, [
      ['progress_claims', 'id', claimId ? [claimId] : []],
      ['work_order_billing_steps', 'work_order_id', workOrderId ? [workOrderId] : []],
      ['work_orders', 'id', workOrderId ? [workOrderId] : []],
    ]);
    if (projectId) await dropProject(db, projectId, []);
    await surveyor.cleanup();
  }
});
