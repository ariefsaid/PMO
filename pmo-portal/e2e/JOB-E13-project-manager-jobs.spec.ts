// @e2e-isolation: self-isolated — every journey owns its project, work orders, purchase and billing steps, and deletes them in finally.
/**
 * JOB-E13 — a Project Manager's project jobs send `user_job_started`, then `user_job_done` (story 13.3):
 * PM-6 (record progress), CF-PM-2 (say which work order a cost belongs to) and CF-PM-5 (finish a billing step).
 * PM-10 and CF-PM-4 are in JOB-E13-manager-jobs; PM-4, PM-8, PM-9 and PM-11 are checked in JOB-PU21, JOB-2426, AC-TASK-001 and AC-1011.
 * Needs a production build (E2E_SERVER=build, what CI serves): the dev server mounts twice, so a form that opens sends two starts.
 */
import { test, expect } from '@playwright/test';
import { exactly, pickComboboxOption, signIn } from './helpers';
import { createProcurementFixture, type ProcurementFixture } from './procurement-fixture';
import { openContractWork } from './support/contractWork';
import { expectJobEvents, installJobTap } from './support/jobAnalytics';
import { cleanupAll, need, ok, ORG_ID, ownProject, PM_ID, projectWithWorkOrders, runId, serviceClient } from './support/jobFixtures';
import { orgToday } from './support/jobJourney';
import { openRowUpdate, openWorkOrderArea } from './support/workOrderArea';

test.setTimeout(150_000);

test('JOB-E13 PM-6 a Project Manager records progress on their project: start, then done', async ({ page }) => {
  const admin = serviceClient('JOB-E13');
  const projectId = await ownProject(admin, `${runId('e13-progress')} project`, PM_ID);
  try {
    await installJobTap(page);
    await signIn(page, 'pm@acme.test');
    await openContractWork(page, `/projects/${projectId}/contract`);
    await page.getByRole('button', { name: 'Record progress', exact: true }).click();
    const form = page.getByRole('dialog');
    await form.getByLabel(/Percent complete to date/).fill('40');
    await expectJobEvents(page, 'PM-6', ['user_job_started']);
    await form.getByRole('button', { name: 'Save progress' }).click();
    await expect(form).toBeHidden({ timeout: 20_000 });
    await expectJobEvents(page, 'PM-6', ['user_job_started', 'user_job_done']);
    const entry = need('progress', await admin.from('project_progress_entries').select('pct_complete').eq('project_id', projectId).single());
    expect(Number(entry.pct_complete)).toBe(40);
  } finally {
    await cleanupAll(admin, [
      ['project_progress_entries', 'project_id', [projectId]],
      ['record_changes', 'entity_id', [projectId]],
      ['projects', 'id', [projectId]],
    ]);
  }
});

test('JOB-E13 CF-PM-2 a Project Manager names the work order of a received cost: start, then done', async ({ page }) => {
  const admin = serviceClient('JOB-E13');
  // Two open work orders: with only one the form would choose it, and the manager would name nothing.
  const fx = await projectWithWorkOrders(admin, runId('e13-cost'), ['Pump house', 'Pipe rack'], { managerId: PM_ID });
  const chosen = fx.workOrders[1];
  let purchase: ProcurementFixture | undefined;
  try {
    purchase = await createProcurementFixture({ status: 'Ordered', title: 'E13-CFPM2', projectId: fx.projectId, withSupplier: true });
    await installJobTap(page);
    await signIn(page, 'pm@acme.test');
    await page.goto(purchase.url);
    await page.getByRole('button', { name: 'Record receipt' }).first().click();
    const form = page.getByTestId('form-create-gr');
    await expect(form).toBeVisible({ timeout: 10_000 });
    await expectJobEvents(page, 'CF-PM-2', []);
    await pickComboboxOption(form, page, /^Work order$/, exactly(chosen.title));
    await form.getByTestId('btn-save-gr').click();
    const confirm = page.getByRole('dialog').filter({ hasText: /Record this goods receipt\?/i });
    await expect(confirm).toBeVisible({ timeout: 10_000 });
    await expectJobEvents(page, 'CF-PM-2', ['user_job_started']);
    await confirm.getByRole('button', { name: 'Save GR' }).click();
    await expect(page.getByTestId('procurement-status-badge')).toHaveAttribute('data-status', 'Received', { timeout: 20_000 });
    await expectJobEvents(page, 'CF-PM-2', ['user_job_started', 'user_job_done']);
    const receipt = need('receipt', await admin.from('procurement_receipts').select('work_order_id').eq('procurement_id', purchase.id).single());
    expect(receipt.work_order_id).toBe(chosen.id);
  } finally {
    await purchase?.cleanup();
    await cleanupAll(admin, [['work_orders', 'id', fx.workOrders.map((w) => w.id)], ['projects', 'id', [fx.projectId]]]);
  }
});

test('JOB-E13 CF-PM-5 a Project Manager finishes the current billing step of a work order: start, then done', async ({ page }) => {
  const admin = serviceClient('JOB-E13');
  const run = runId('e13-step');
  const fx = await projectWithWorkOrders(admin, run, ['Pipe rack'], { managerId: PM_ID });
  const workOrderId = fx.workOrders[0].id;
  const step = `Measure ${run}`;
  try {
    ok('billing steps', await admin.from('work_order_billing_steps').insert([
      { org_id: ORG_ID, work_order_id: workOrderId, project_id: fx.projectId, position: 1, name: step, owner_role_key: 'project_manager', started_on: orgToday() },
      { org_id: ORG_ID, work_order_id: workOrderId, project_id: fx.projectId, position: 2, name: `Invoice ${run}`, owner_role_key: 'finance_officer' },
    ]));
    await installJobTap(page);
    await signIn(page, 'pm@acme.test');
    await page.goto(`/work-orders/${workOrderId}`);
    await openWorkOrderArea(page, 'billing');
    await openRowUpdate(page, step);
    await expectJobEvents(page, 'CF-PM-5', ['user_job_started']);
    await page.getByRole('button', { name: `Mark ${step} done` }).click();
    await expect(page.getByTestId('wo-billing-steps-summary')).toContainText('1 step not finished', { timeout: 20_000 });
    await expectJobEvents(page, 'CF-PM-5', ['user_job_started', 'user_job_done']);
  } finally {
    await cleanupAll(admin, [
      ['work_order_billing_steps', 'work_order_id', [workOrderId]],
      ['work_orders', 'id', [workOrderId]],
      ['projects', 'id', [fx.projectId]],
    ]);
  }
});
