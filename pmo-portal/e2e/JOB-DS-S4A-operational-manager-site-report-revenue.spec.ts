// @e2e-isolation: self-isolated — owns a project, work order, validated report, contract line and one Operational Manager login; never changes shared settings or roles.
// JOB-DS-S4A (REQ-25): the Operational Manager opens a daily site report of a project another person manages and reads its rates and
// revenue, and "Validated to date" of its work order. A Construction Manager signed in the same way reads neither.
import { test, expect } from '@playwright/test';
import { cleanupAll, need, ok, ORG_ID, PM_ID, projectWithWorkOrders, runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';

test.setTimeout(150_000);

test('REQ-25 the Operational Manager reads the revenue and Validated to date of a site report; a Construction Manager does not', async ({ page }) => {
  const admin = serviceClient('JOB-DS-S4A');
  const run = runId('dsrom');
  const om = await roleJobUser(admin, 'operational_manager', `${run}-om`);
  const other = await roleJobUser(admin, 'construction_manager', `${run}-cm`);
  let projectId = '';
  let woId = '';
  let reportId: string;
  try {
    // the project is managed by the seeded project manager, not by the Operational Manager
    const fx = await projectWithWorkOrders(admin, run, ['priced progress'], { orderValue: 1000 });
    projectId = fx.projectId;
    woId = fx.workOrders[0].id;
    const boq = need('contract item', await admin.from('boq_items').insert({ org_id: ORG_ID, project_id: projectId, item_code: run, description: 'Measured pipe', unit: 'm', quantity: 100, rate: 5 }).select('id').single());
    const line = need('work order line', await admin.from('work_order_lines').insert({ org_id: ORG_ID, work_order_id: woId, boq_item_id: boq.id, quantity: 100 }).select('id').single());
    const report = need('validated report', await admin.from('daily_site_reports').insert({ org_id: ORG_ID, project_id: projectId, work_order_id: woId, work_date: '2026-11-20', status: 'validated', author_id: om.id, validated_by: PM_ID, validated_at: new Date().toISOString() }).select('id').single());
    reportId = report.id;
    ok('priced progress', await admin.from('dsr_progress_lines').insert({ org_id: ORG_ID, report_id: reportId, position: 1, work_order_line_id: line.id, quantity: 10, unit: 'm', frozen_rate: 5, frozen_rate_source: 'contract', frozen_amount: 50, frozen_at: new Date().toISOString() }));

    await om.signIn(page);
    await page.goto(`/site-reports/${reportId}`);
    // the goal: the report's revenue and the work order's validated figure are there, from the validated line
    await expect(page.getByTestId('dsr-total')).toContainText('50.00', { timeout: 30_000 });
    await expect(page.getByText('Validated to date', { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/50\.00 \/ .*1,000\.00/).first()).toBeVisible();

    // the same report, as a person without the revenue right: neither figure
    await other.signIn(page);
    await page.goto(`/site-reports/${reportId}`);
    await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('dsr-total')).toHaveCount(0);
    await expect(page.getByText('Validated to date', { exact: true })).toHaveCount(0);
  } finally {
    await cleanupAll(admin, [
      ['daily_site_reports', 'project_id', projectId ? [projectId] : []],
      ['work_order_lines', 'work_order_id', woId ? [woId] : []],
      ['boq_items', 'project_id', projectId ? [projectId] : []],
      ['work_orders', 'id', woId ? [woId] : []],
      ['projects', 'id', projectId ? [projectId] : []],
    ]);
    await om.cleanup();
    await other.cleanup();
  }
});
