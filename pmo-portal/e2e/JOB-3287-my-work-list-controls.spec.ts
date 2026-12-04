// @e2e-isolation: self-isolated — each journey owns disposable job-role users and uniquely tagged rows, then deletes rows before profiles.
/** JOB-3287 — every My work collection keeps its role's real job while the shared list controls find, filter and export its records. */
import { test, expect, type Page, type Locator } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import ExcelJS from 'exceljs';
import { cleanupAll, need, ok, ORG_ID, ownProject, projectWithWorkOrders, runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';

test.setTimeout(120_000);

async function findRow(page: Page | Locator, label: RegExp, query: string, excluded?: string, visibleText = query) {
  await page.getByRole('searchbox', { name: label }).fill(query);
  await expect(page.getByText(visibleText, { exact: false }).first()).toBeVisible({ timeout: 20_000 });
  if (excluded) await expect(page.getByText(excluded, { exact: false })).toHaveCount(0);
}

async function exportList(page: Page) {
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('region', { name: 'Export', exact: true }).getByRole('button', { name: 'Export', exact: true }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.xlsx$/i);
  return download;
}

test('JOB-3287 a site supervisor finds, filters and exports their task queue', async ({ page }) => {
  const svc = serviceClient('JOB-3287-my-tasks');
  const run = runId('3287-tasks');
  const worker = await roleJobUser(svc, 'site_supervisor', run);
  const projects: string[] = [];
  try {
    for (const [i, status] of ['Done', 'In Progress'].entries()) {
      const project = await ownProject(svc, `${run} project ${i + 1}`);
      projects.push(project);
      ok('task', await svc.from('tasks').insert({ org_id: ORG_ID, project_id: project, name: `${run} task ${i + 1}`, status, assignee_id: worker.id }));
    }
    await worker.signIn(page);
    await page.goto('/my-tasks?queue=completed');
    await findRow(page, /search your tasks/i, `${run} task 1`, `${run} task 2`);
    await exportList(page);
  } finally {
    for (const id of projects) await cleanupAll(svc, [['tasks', 'project_id', [id]], ['projects', 'id', [id]]]);
    await worker.cleanup();
  }
});

test('JOB-3287 an Engineer finds, filters and exports their expenses', async ({ page }) => {
  const svc = serviceClient('JOB-3287-expenses');
  const run = runId('3287-expenses');
  const engineer = await roleJobUser(svc, 'engineer', run);
  const claimIds: string[] = [];
  try {
    for (const n of [1, 2]) {
      const claim = need('claim', await svc.from('expense_claims').insert({
        org_id: ORG_ID, claimant_id: engineer.id, project_id: null, currency: 'IDR', amount: 250_000,
        status: 'Draft', title: `${run} claim ${n}`,
      }).select('id').single());
      claimIds.push(claim.id);
    }
    await engineer.signIn(page);
    await page.goto('/expenses?status=Draft&kind=claim');
    await findRow(page, /search expenses/i, `${run} claim 1`, `${run} claim 2`);
    const download = await exportList(page);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await readFile(await download.path()));
    const sheet = workbook.worksheets[0];
    const header = (sheet.getRow(1).values as (string | null)[]).map((value) => (value ?? '').toString());
    const amountColumn = header.findIndex((label) => /amount/i.test(label));
    const currencyColumn = header.findIndex((label) => /currency/i.test(label));
    expect(amountColumn, 'the export labels the exact claim amount').toBeGreaterThan(0);
    expect(currencyColumn, 'the export carries each row currency').toBeGreaterThan(amountColumn);
    const exported = sheet.getRow(2);
    expect(Number(exported.getCell(amountColumn).value)).toBe(250_000);
    expect(exported.getCell(currencyColumn).text).toBe('IDR');
  } finally {
    await cleanupAll(svc, [['expense_claims', 'id', claimIds]]);
    await engineer.cleanup();
  }
});

test('JOB-3287 Finance finds, filters and exports site cash', async ({ page }) => {
  const svc = serviceClient('JOB-3287-imprest');
  const run = runId('3287-cash');
  const finance = await roleJobUser(svc, 'finance_officer', run);
  let projectId = '';
  let floatId = '';
  try {
    projectId = await ownProject(svc, `${run} project`);
    const float = need('float', await svc.from('imprest_floats').insert({
      org_id: ORG_ID, project_id: projectId, custodian_id: finance.id, created_by: finance.id,
      currency: 'USD', float_amount: 500,
    }).select('id').single());
    floatId = float.id;
    await finance.signIn(page);
    await page.goto(`/imprest?project=${projectId}`);
    await findRow(page, /search site cash/i, `${run} project`);
    await exportList(page);
  } finally {
    await cleanupAll(svc, [['imprest_floats', 'id', floatId ? [floatId] : []], ['projects', 'id', projectId ? [projectId] : []]]);
    await finance.cleanup();
  }
});

test('JOB-3287 a site supervisor finds, filters and exports material requests', async ({ page }) => {
  const svc = serviceClient('JOB-3287-material-requests');
  const run = runId('3287-mr');
  const requester = await roleJobUser(svc, 'site_supervisor', run);
  let projectId = '';
  let workOrderIds: string[] = [];
  const requestIds: string[] = [];
  try {
    const project = await projectWithWorkOrders(svc, `${run}-work-order`, ['East slab']);
    projectId = project.projectId;
    workOrderIds = project.workOrders.map((wo) => wo.id);
    for (const n of [1, 2]) {
      const row = need('request', await svc.from('material_requests').insert({
        org_id: ORG_ID, project_id: projectId, work_order_id: workOrderIds[0], created_by: requester.id,
        number: `${run}-${n}`, needed_by: '2031-01-20', status: 'draft',
      }).select('id').single());
      requestIds.push(row.id);
    }
    await requester.signIn(page);
    await page.goto('/material-requests?view=all&status=draft');
    await findRow(page, /search material requests/i, `${run}-1`, `${run}-2`);
    await exportList(page);
  } finally {
    await cleanupAll(svc, [
      ['material_requests', 'id', requestIds],
      ['work_orders', 'id', workOrderIds],
      ['projects', 'id', projectId ? [projectId] : []],
    ]);
    await requester.cleanup();
  }
});

test('JOB-3287 an HR Officer finds, filters and exports timesheet reviews', async ({ page }) => {
  const svc = serviceClient('JOB-3287-timesheets');
  const run = runId('3287-ts');
  const hr = await roleJobUser(svc, 'hr_officer', run);
  let projectId = '';
  let workOrderIds: string[] = [];
  const sheetIds: string[] = [];
  try {
    const project = await projectWithWorkOrders(svc, run, ['Concrete']);
    projectId = project.projectId;
    workOrderIds = project.workOrders.map((wo) => wo.id);
    for (const [i, week] of ['2031-01-06', '2031-01-13'].entries()) {
      const sheet = need('timesheet', await svc.from('timesheets').insert({ org_id: ORG_ID, user_id: hr.id, week_start_date: week, status: 'Approved' }).select('id').single());
      sheetIds.push(sheet.id);
      ok('entry', await svc.from('timesheet_entries').insert({ org_id: ORG_ID, timesheet_id: sheet.id, project_id: projectId, work_order_id: workOrderIds[0], entry_date: week, hours: i + 3 }));
    }
    await hr.signIn(page);
    await page.goto(`/timesheets/review?person=${hr.id}`);
    await findRow(page, /search timesheets/i, 'Concrete', undefined, `${run} project`);
    await exportList(page);
  } finally {
    await cleanupAll(svc, [
      ['timesheet_entries', 'timesheet_id', sheetIds],
      ['timesheets', 'id', sheetIds],
      ['work_orders', 'id', workOrderIds],
      ['projects', 'id', projectId ? [projectId] : []],
    ]);
    await hr.cleanup();
  }
});

test('JOB-3287 a site supervisor finds, filters and exports permitted saved views', async ({ page }) => {
  const svc = serviceClient('JOB-3287-views');
  const run = runId('3287-views');
  const owner = await roleJobUser(svc, 'site_supervisor', run);
  const viewIds: string[] = [];
  try {
    for (const n of [1, 2]) {
      const view = need('view', await svc.from('user_views').insert({
        org_id: ORG_ID, user_id: owner.id, name: `${run} view ${n}`, description: `description ${n}`,
        spec: {}, scope: 'private',
      }).select('id').single());
      viewIds.push(view.id);
    }
    await owner.signIn(page);
    await page.goto('/views');
    await findRow(page.getByRole('main'), /search views/i, `${run} view 1`, `${run} view 2`);
    await exportList(page);
  } finally {
    await cleanupAll(svc, [['user_views', 'id', viewIds]]);
    await owner.cleanup();
  }
});

test('JOB-3287 Finance searches the approval inbox within its selected scope', async ({ page }) => {
  const svc = serviceClient('JOB-3287-approvals');
  const run = runId('3287-approvals');
  const finance = await roleJobUser(svc, 'finance_officer', run);
  const claimIds: string[] = [];
  try {
    for (const n of [1, 2]) {
      const claim = need('submitted claim', await svc.from('expense_claims').insert({
        org_id: ORG_ID, claimant_id: '00000000-0000-0000-0000-0000000000a4', project_id: null,
        currency: 'IDR', amount: 250_000, status: 'Submitted', title: `${run} claim ${n}`,
      }).select('id').single());
      claimIds.push(claim.id);
    }
    await finance.signIn(page);
    await page.goto('/approvals?scope=expense');
    await findRow(page, /search approvals/i, `${run} claim 1`, `${run} claim 2`);
  } finally {
    await cleanupAll(svc, [['expense_claims', 'id', claimIds]]);
    await finance.cleanup();
  }
});
