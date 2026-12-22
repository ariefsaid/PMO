// @e2e-isolation: self-isolated — owns the engineer, project, work orders and draft week.
import { expect, test } from '@playwright/test';
import { cleanupAll, need, projectWithWorkOrders, runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';
import { seedSession } from './support/seedSession';

test.setTimeout(120_000);
test('engineer reloads a stale attribution before correcting the draft', async ({ page }) => {
  const admin = serviceClient('timesheet attribution conflict');
  const run = runId('attribution-conflict');
  const engineer = await roleJobUser(admin, 'engineer', run);
  let projectId = '';
  let orderIds: string[] = [];
  try {
    const fx = await projectWithWorkOrders(admin, run, ['First work', 'Second work']);
    projectId = fx.projectId;
    orderIds = fx.workOrders.map((order) => order.id);
    await engineer.signIn(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/timesheets?week=2031-01-06');
    await page.getByTestId('timesheets-add-project-control').getByRole('button', { name: 'Add row' }).click();
    await page.getByRole('combobox', { name: 'Add a project' }).click();
    await page.getByRole('combobox', { name: /^(search|cari) /i }).fill(run);
    await page.getByRole('listbox').getByRole('option', { name: new RegExp(run) }).first().click();
    const add = page.locator('#timesheets-new-row');
    await add.getByRole('combobox', { name: 'Work order' }).click();
    await page.getByRole('option', { name: new RegExp(fx.workOrders[0].number) }).click();
    await add.getByRole('button', { name: 'Add this row' }).click();
    const summary = page.getByTestId('timesheets-row-attribution');
    const grid = page.getByTestId('tsgrid-table');
    const edit = grid.getByRole('button', { name: 'Edit work order and discipline' });
    const picker = grid.getByRole('combobox', { name: 'Work order' });
    const hours = grid.getByRole('textbox', { name: new RegExp(`${run} project.*${fx.workOrders[0].number}.*Mon hours`) });
    await hours.fill('2');
    const save = page.getByTestId('timesheets-footer').getByRole('button', { name: 'Save draft' });
    await save.click();
    await expect(page.getByTestId('timesheets-save-status')).toContainText('saved', { timeout: 30_000 });
    await page.reload();
    const sheet = need('saved sheet', await admin.from('timesheets').select('id').eq('user_id', engineer.id).eq('week_start_date', '2031-01-06').single());
    const observed = need('observed row', await admin.from('timesheet_entries').select('id,timesheet_id,project_id,entry_date,hours,notes,work_order_id,discipline_id').eq('timesheet_id', sheet.id).single());
    await edit.click();
    await picker.click();
    await page.getByRole('option', { name: new RegExp(fx.workOrders[1].number) }).click();
    const actor = await seedSession(engineer.email, engineer.password);
    const changed = await actor.rpc('set_timesheet_attribution_guarded', { p_entries: [observed], p_work_order_id: orderIds[1], p_discipline_id: null });
    expect(changed.error).toBeNull();
    expect(changed.data).toBe(1);
    const stale = await actor.rpc('set_timesheet_attribution_guarded', { p_entries: [observed], p_work_order_id: orderIds[0], p_discipline_id: null });
    expect(stale.error?.code).toBe('40001');
    await save.click();
    await expect(page.getByTestId('timesheets-save-status')).toContainText('Reload the page', { timeout: 30_000 });
    await expect(picker).toContainText(fx.workOrders[1].number);
    page.once('dialog', (dialog) => dialog.accept());
    await page.reload();
    await expect(summary).toContainText(fx.workOrders[1].number);
    await edit.click();
    await picker.click();
    await page.getByRole('option', { name: new RegExp(fx.workOrders[0].number) }).click();
    await save.click();
    await expect(page.getByTestId('timesheets-save-status')).toContainText('saved', { timeout: 30_000 });
    const saved = need('corrected entry', await admin.from('timesheet_entries').select('work_order_id,hours').eq('id', observed.id).single());
    expect(saved).toEqual({ work_order_id: orderIds[0], hours: 2 });
  } finally {
    const sheets = need('own sheets', await admin.from('timesheets').select('id').eq('user_id', engineer.id));
    await cleanupAll(admin, [['timesheets', 'id', sheets.map((sheet) => sheet.id)], ['work_orders', 'id', orderIds], ['projects', 'id', projectId ? [projectId] : []]]);
    await engineer.cleanup();
  }
});
