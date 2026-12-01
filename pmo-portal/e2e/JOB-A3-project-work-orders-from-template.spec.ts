// @e2e-isolation: self-isolated — a disposable organisation, its Project Manager login, one project and the imported work orders; the organisation and users are removed in finally.
/**
 * JOB-A3 — a new project's work orders arrive from the import template (FR-WOI-001..005).
 * The Project Manager opens Issues, groups them by SPK, imports a filled work-order template, and sees the imported SPK.
 * Goal oracle: the imported work order's title appears on the project's SPK area.
 */
import { test, expect } from '@playwright/test';
import ExcelJS from 'exceljs';
import { randomUUID } from 'node:crypto';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { need, ok, runId, serviceClient } from './support/jobFixtures';
import { orgDay } from './support/orgDay';

test.setTimeout(240_000);

const HEAD = ['Title', 'Client reference', 'Start date', 'End date', 'Order value', 'Tax treatment', 'Tax amount', 'Currency'];

async function workbookWith(title: string, reference: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Template');
  ws.addRow(HEAD);
  ws.addRow([title, reference, '', '', '1000', 'exclusive', '', 'USD']);
  return Buffer.from((await wb.xlsx.writeBuffer()) as ArrayBuffer);
}

test('JOB-A3 a project manager groups Issues by SPK and imports the project\'s SPKs from the template', async ({ page }) => {
  const svc = serviceClient('JOB-A3');
  const run = runId('a3');
  const org = need('organisation', await svc.from('organizations').insert({
    name: `${run} org`, default_currency: 'USD', built_in_roles_enabled: true,
  }).select('id').single());
  const projectManager = await createJobRoleUser(svc, org.id, 'project_manager');
  let projectId = '';
  let incidentId = '';
  try {
    // Enable the organisation's import workflow for this isolated role journey.
    ok('setup workflows', await svc.from('org_setup_workflow_settings').upsert({ org_id: org.id, enabled: true }));
    projectId = need('project', await svc.from('projects').insert({
      org_id: org.id, name: `${run} project`, status: 'Ongoing Project', currency: 'USD', project_manager_id: projectManager.id,
    }).select('id').single()).id;

    const existingOrderId = randomUUID();
    const existingOrderNumber = `WO-${run}-existing`;
    ok('existing SPK', await svc.from('work_orders').insert({
      id: existingOrderId, org_id: org.id, project_id: projectId, title: `${run} existing yard work`, wo_number: existingOrderNumber,
      status: 'Issued', issued_at: new Date().toISOString(), order_value: 1000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD',
    }));
    incidentId = need('project incident', await svc.from('incident_reports').insert({
      org_id: org.id, project_id: projectId, work_order_id: existingOrderId, incident_date: await orgDay(),
      type: 'Safety', severity: 'Low', status: 'Open', description: `${run} guardrail follow-up`,
    }).select('id').single()).id;

    const title = `${run} Yard pipe rack`;
    const file = await workbookWith(title, `PO-${run}`);

    // 1. The Project Manager opens project Issues and groups the list by SPK.
    await projectManager.signIn(page);
    await page.goto(`/projects/${projectId}/issues`);
    await page.getByLabel('Group by').selectOption('workOrder');
    await expect(page).toHaveURL(/\/issues\?groupBy=workOrder$/);
    const issueGroup = page.getByRole('button', { name: new RegExp(existingOrderNumber) });
    await expect(issueGroup).toBeVisible();
    await expect(issueGroup.locator('xpath=ancestor::tr').locator('xpath=following-sibling::tr[1]')).toContainText('Safety');

    // 2. The Project Manager opens the SPK area and chooses the import, including on an empty project.
    await page.goto(`/projects/${projectId}/orders`);
    await page.getByRole('button', { name: 'Export & import' }).click();
    await page.getByRole('button', { name: 'Import work orders' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel(/choose an \.xlsx file/i).setInputFiles({
      name: 'work-orders.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: file,
    });
    // 3. The sheet matches the template's own columns, so it goes straight to the preview: one valid row, one all-or-nothing confirm.
    const confirm = dialog.getByRole('button', { name: 'Import 1 work order' });
    await expect(confirm).toBeEnabled({ timeout: 20_000 });
    await confirm.click();
    await expect(dialog.getByTestId('import-result-summary')).toContainText('1 created', { timeout: 20_000 });
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(dialog).toBeHidden();

    // 4. Goal: the project SPK area shows the imported work order.
    await expect(page.getByRole('row').filter({ hasText: title })).toBeVisible({ timeout: 20_000 });
  } finally {
    if (projectId) {
      if (incidentId) ok('incident cleanup', await svc.from('incident_reports').delete().eq('id', incidentId));
      ok('work order cleanup', await svc.from('work_orders').delete().eq('project_id', projectId));
      ok('project cleanup', await svc.from('projects').delete().eq('id', projectId));
    }
    await projectManager.remove();
    removeJobOrganization(org.id);
  }
});
