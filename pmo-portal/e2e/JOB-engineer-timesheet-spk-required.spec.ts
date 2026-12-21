// @e2e-isolation: self-isolated — owns its engineer, projects, work orders and timesheet.
import { expect, test, type Page } from '@playwright/test';
import { cleanupAll, need, ok, PM_ID, projectWithWorkOrders, runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';

test.setTimeout(120_000);
async function addProject(page: Page, name: string) {
  await page.getByRole('combobox', { name: 'Add a project' }).click();
  const list = page.getByRole('listbox');
  await page.getByRole('combobox', { name: /^(search|cari) /i }).fill(name);
  await list.getByRole('option', { name: new RegExp(name) }).first().click();
  await expect(list).toBeHidden();
}

test('engineer cannot send a missing SPK and can submit time for an internal project', async ({ page }) => {
  const admin = serviceClient('timesheet SPK requirement');
  const run = runId('spk-required');
  const engineer = await roleJobUser(admin, 'engineer', run);
  const projectIds: string[] = [];
  const orderIds: string[] = [];
  try {
    ok('manager', await admin.from('profiles').update({ manager_id: PM_ID }).eq('id', engineer.id));
    const external = await projectWithWorkOrders(admin, `${run}-site`, ['First', 'Second', 'Retired']);
    projectIds.push(external.projectId);
    orderIds.push(...external.workOrders.map((order) => order.id));
    const internal = await projectWithWorkOrders(admin, `${run}-internal`, []);
    projectIds.push(internal.projectId);
    const cancelled = await projectWithWorkOrders(admin, `${run}-cancelled`, ['Old one', 'Old two']);
    projectIds.push(cancelled.projectId);
    orderIds.push(...cancelled.workOrders.map((order) => order.id));
    const cancelledIds = [...cancelled.workOrders.map((order) => order.id), external.workOrders[2].id];
    const updated = need('cancel fixture orders', await admin.from('work_orders').update({ status: 'Cancelled', cancelled_at: new Date().toISOString() }).in('id', cancelledIds).select('id'));
    expect(updated).toHaveLength(3);
    await engineer.signIn(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/timesheets?week=2031-01-06');
    await addProject(page, `${run}-site`);
    const row = page.getByTestId('timesheets-row-attribution').getByRole('listitem').filter({ hasText: `${run}-site` });
    await expect(row.getByRole('alert')).toHaveText('Choose a work order. This project uses work orders.');
    await expect(row.getByRole('combobox', { name: 'Work order' })).not.toContainText('Project level');
    await row.getByRole('combobox', { name: 'Work order' }).click();
    await expect(page.getByRole('option', { name: new RegExp(external.workOrders[2].number) })).toHaveCount(0);
    await expect(page.getByRole('option', { name: new RegExp(external.workOrders[0].number) })).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByTestId('tsgrid-table').getByRole('textbox', { name: new RegExp(`${run}-site project, Mon hours`) }).fill('2');
    await expect(page.getByTestId('timesheets-footer').getByRole('button', { name: 'Submit week' })).toBeDisabled();
    await page.getByTestId('tsgrid-table').getByRole('button', { name: new RegExp(`Delete ${run}-site project row`) }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete row' }).click();
    await addProject(page, `${run}-internal`);
    await page.getByTestId('tsgrid-table').getByRole('textbox', { name: new RegExp(`${run}-internal project, Mon hours`) }).fill('3');
    await addProject(page, `${run}-cancelled`);
    const cancelledRow = page.getByTestId('timesheets-row-attribution').getByRole('listitem').filter({ hasText: `${run}-cancelled` });
    await expect(cancelledRow.getByRole('combobox', { name: 'Work order' })).toContainText('Project level');
    await page.getByTestId('tsgrid-table').getByRole('textbox', { name: new RegExp(`${run}-cancelled project, Mon hours`) }).fill('2');
    await page.getByTestId('timesheets-footer').getByRole('button', { name: 'Save draft' }).click();
    await expect(page.getByTestId('timesheets-save-status')).toHaveText(/all changes saved/i);
    const draft = need('saved draft', await admin.from('timesheets').select('id,status').eq('user_id', engineer.id).eq('week_start_date', '2031-01-06').single());
    expect(draft.status).toBe('Draft');
    const saved = need('saved entries', await admin.from('timesheet_entries').select('project_id,work_order_id,hours').eq('timesheet_id', draft.id));
    expect(saved).toHaveLength(2);
    expect(saved).toEqual(expect.arrayContaining([
      { project_id: internal.projectId, work_order_id: null, hours: 3 },
      { project_id: cancelled.projectId, work_order_id: null, hours: 2 },
    ]));
    const submit = page.getByTestId('timesheets-footer').getByRole('button', { name: 'Submit week' });
    await expect(submit).toBeEnabled();
    await submit.click();
    await page.getByRole('dialog').getByRole('button', { name: 'Submit week' }).click();
    await expect(page.getByText('Submitted', { exact: true })).toBeVisible({ timeout: 30_000 });
    const sheet = need('submitted sheet', await admin.from('timesheets').select('id,status').eq('user_id', engineer.id).eq('week_start_date', '2031-01-06').single());
    expect(sheet.status).toBe('Submitted');
    const rows = need('submitted entries', await admin.from('timesheet_entries').select('project_id,work_order_id,hours').eq('timesheet_id', sheet.id));
    expect(rows).toHaveLength(2);
    expect(rows).toEqual(expect.arrayContaining([
      { project_id: internal.projectId, work_order_id: null, hours: 3 },
      { project_id: cancelled.projectId, work_order_id: null, hours: 2 },
    ]));
  } finally {
    try {
      const sheets = need('own sheets', await admin.from('timesheets').select('id').eq('user_id', engineer.id));
      await cleanupAll(admin, [['timesheets', 'id', sheets.map((sheet) => sheet.id)], ['work_orders', 'id', orderIds], ['projects', 'id', projectIds]]);
    } finally {
      await engineer.cleanup();
    }
  }
});
