// @e2e-isolation: self-isolated — owns its engineer, projects, work orders and timesheet.
import { expect, test, type Page } from '@playwright/test';
import { cleanupAll, need, ok, PM_ID, projectWithWorkOrders, runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';

test.setTimeout(120_000);
async function addProject(page: Page, name: string) {
  await page.getByTestId('timesheets-add-project-control').getByRole('button', { name: 'Add row' }).click();
  await page.getByRole('combobox', { name: 'Add a project' }).click();
  const list = page.getByRole('listbox');
  await page.getByRole('combobox', { name: /^(search|cari) /i }).fill(name);
  await list.getByRole('option', { name: new RegExp(name) }).first().click();
  await expect(list).toBeHidden();
  await page.locator('#timesheets-new-row').getByRole('button', { name: 'Add this row' }).click();
}

test('engineer cannot send a missing SPK and can submit project-level time with no orders or only cancelled orders', async ({ page }) => {
  const admin = serviceClient('timesheet SPK requirement');
  const run = runId('spk-required');
  const engineer = await roleJobUser(admin, 'engineer', run);
  const projectIds: string[] = [];
  let orderIds: string[] = [];
  try {
    ok('manager', await admin.from('profiles').update({ manager_id: PM_ID }).eq('id', engineer.id));
    const external = await projectWithWorkOrders(admin, `${run}-site`, ['First', 'Second', 'Retired']);
    projectIds.push(external.projectId);
    orderIds = external.workOrders.map((order) => order.id);
    const internal = await projectWithWorkOrders(admin, `${run}-internal`, []);
    projectIds.push(internal.projectId);
    const cancelled = await projectWithWorkOrders(admin, `${run}-cancelled`, ['Old one', 'Old two']);
    projectIds.push(cancelled.projectId);
    const cancelledIds = cancelled.workOrders.map((order) => order.id);
    orderIds.push(...cancelledIds);
    const updated = need('cancel fixture orders', await admin.from('work_orders')
      .update({ status: 'Cancelled', cancelled_at: new Date().toISOString() }).in('id', [...cancelledIds, external.workOrders[2].id]).select('id'));
    expect(updated).toHaveLength(3);
    await engineer.signIn(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/timesheets?week=2031-01-06');
    await addProject(page, `${run}-site`);
    const row = page.getByTestId('timesheets-row-attribution');
    await expect(row.getByRole('alert')).toHaveText('Choose a work order. This project uses work orders.');
    await page.setViewportSize({ width: 390, height: 844 });
    const phoneRow = page.getByTestId('tsgrid-mobile').locator('[data-testid^="tsgrid-row-"]');
    await expect(phoneRow.getByRole('alert')).toHaveText('Choose a work order. This project uses work orders.');
    await expect(phoneRow.getByRole('textbox', { name: new RegExp(`${run}-site project.*No work order selected.*Mon`) })).toBeVisible();
    await page.setViewportSize({ width: 1440, height: 900 });
    // The edit control sits on the row's action line, beside Note.
    const table = page.getByTestId('tsgrid-table');
    await table.getByRole('button', { name: 'Edit work order and discipline' }).click();
    await expect(page.getByRole('group', { name: 'Edit work order and discipline' }).getByRole('combobox', { name: 'Work order' })).not.toContainText('Project level');
    await table.getByRole('button', { name: 'Done' }).click();
    await page.getByTestId('tsgrid-table').getByRole('textbox', { name: new RegExp(`${run}-site project.*No work order selected.*Mon`) }).fill('2');
    await expect(page.getByTestId('timesheets-footer').getByRole('button', { name: /^submit (.* hours for )?week/i })).toBeDisabled();
    await expect(page.getByTestId('timesheets-footer').getByRole('button', { name: 'Save draft' })).toBeEnabled();
    await page.getByTestId('tsgrid-table').getByRole('button', { name: new RegExp(`Delete ${run}-site project row`) }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete row' }).click();
    await addProject(page, `${run}-internal`);
    await page.getByTestId('tsgrid-table').getByRole('textbox', { name: new RegExp(`${run}-internal project.*Project level.*Mon`) }).fill('3');
    await addProject(page, `${run}-cancelled`);
    await page.getByTestId('tsgrid-table').getByRole('textbox', { name: new RegExp(`${run}-cancelled project.*Project level.*Mon`) }).fill('2');
    const submit = page.getByTestId('timesheets-footer').getByRole('button', { name: /^submit (.* hours for )?week/i });
    await expect(submit).toHaveText('Submit 5 hours for week 2');
    await expect(submit).toBeEnabled();
    await submit.click();
    await page.getByRole('dialog').getByRole('button', { name: 'Submit week' }).click();
    await expect(page.getByText('Submitted', { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('timesheets-footer')).toHaveCount(0);
    const sheet = need('submitted sheet', await admin.from('timesheets').select('id,status').eq('user_id', engineer.id).eq('week_start_date', '2031-01-06').single());
    expect(sheet.status).toBe('Submitted');
    const rows = need('submitted entries', await admin.from('timesheet_entries').select('project_id,work_order_id,hours').eq('timesheet_id', sheet.id));
    expect(rows).toHaveLength(2);
    expect(rows).toEqual(expect.arrayContaining([
      { project_id: internal.projectId, work_order_id: null, hours: 3 },
      { project_id: cancelled.projectId, work_order_id: null, hours: 2 },
    ]));
    ok('return fixture', await admin.from('timesheets').update({ status: 'Rejected', rejection_reason: 'Please correct the hours', rejected_by: PM_ID, rejected_at: '2031-01-07T12:00:00Z' }).eq('id', sheet.id));
    await page.reload();
    await expect(page.getByRole('status').filter({ hasText: 'Please correct the hours' })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('button', { name: 'Revise this week' })).toBeVisible();
    await expect(page.getByTestId('timesheets-footer')).toHaveCount(0);
    await expect(page.getByTestId('tsgrid-table').getByRole('textbox')).toHaveCount(0);
  } finally {
    const sheets = need('own sheets', await admin.from('timesheets').select('id').eq('user_id', engineer.id));
    await cleanupAll(admin, [['timesheets', 'id', sheets.map((sheet) => sheet.id)], ['work_orders', 'id', orderIds], ['projects', 'id', projectIds]]);
    await engineer.cleanup();
  }
});
