// @e2e-isolation: self-isolated — owns the engineer, project, work orders and draft week.
import { expect, test } from '@playwright/test';
import { cleanupAll, need, projectWithWorkOrders, runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';

test.setTimeout(120_000);
test('engineer saves and reloads separate work orders for one project and day', async ({ page }) => {
  const admin = serviceClient('timesheet row key');
  const run = runId('row-key');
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
    const addProject = async (orderNumber: string) => {
      await page.getByTestId('timesheets-add-project-control').getByRole('button', { name: 'Add row' }).click();
      await page.getByRole('combobox', { name: 'Add a project' }).click();
      const list = page.getByRole('listbox');
      await page.getByRole('combobox', { name: /^(search|cari) /i }).fill(run);
      await list.getByRole('option', { name: new RegExp(run) }).first().click();
      await expect(list).toBeHidden();
      const dialog = page.locator('#timesheets-new-row');
      const picker = dialog.getByRole('combobox', { name: 'Work order' });
      await expect(picker).toBeEnabled();
      await picker.click();
      await page.getByRole('option', { name: new RegExp(orderNumber) }).click();
      await dialog.getByRole('button', { name: 'Add this row' }).click();
    };
    for (const [index, order] of fx.workOrders.entries()) {
      await addProject(order.number);
      await page.getByTestId('tsgrid-table').getByRole('textbox', { name: new RegExp(`${run} project.*${order.number}.*Mon`) }).fill(index === 0 ? '2' : '3');
    }
    await page.getByTestId('timesheets-footer').getByRole('button', { name: 'Save draft' }).click();
    await expect(page.getByTestId('timesheets-save-status')).toContainText('saved', { timeout: 30_000 });
    await page.reload();
    for (const [index, order] of fx.workOrders.entries()) {
      await expect(page.getByTestId('tsgrid-table').getByRole('textbox', { name: new RegExp(`${run} project.*${order.number}.*Mon`) })).toHaveValue(index === 0 ? '2' : '3');
    }
    // At 1440 the next week starts empty, and the copy brings last week's hours, the total of each day and of the week.
    await page.goto('/timesheets?week=2031-01-13');
    const table = page.getByTestId('tsgrid-table');
    await expect(page.getByTestId('timesheets-empty')).toBeVisible();
    await page.getByRole('button', { name: /^Copy last week/ }).click();
    for (const [index, order] of fx.workOrders.entries()) {
      await expect(table.getByRole('textbox', { name: new RegExp(`${run} project.*${order.number}.*Mon`) })).toHaveValue(index === 0 ? '2' : '3');
    }
    await expect(table.getByTestId('tsgrid-daily-total-0')).toHaveText('5');
    await expect(table.getByTestId('tsgrid-daily-total-1')).toHaveText('0');
    await expect(table.getByTestId('tsgrid-grand-total')).toHaveText('5');
    await table.getByRole('textbox', { name: new RegExp(`${run} project.*${fx.workOrders[1].number}.*Tue`) }).fill('2');
    await expect(table.getByTestId('tsgrid-daily-total-0')).toHaveText('5');
    await expect(table.getByTestId('tsgrid-daily-total-1')).toHaveText('2');
    await expect(table.getByTestId('tsgrid-grand-total')).toHaveText('7');
    await expect(page.getByTestId('timesheets-footer').getByRole('button', { name: 'Submit 7 hours for week 3' })).toBeEnabled();
    // The copy is not saved here, so the phone below starts from the same saved week.
    await page.goto('/timesheets?week=2031-01-06');
    await page.setViewportSize({ width: 390, height: 844 });
    for (const [index, order] of fx.workOrders.entries()) {
      const input = page.getByRole('textbox', { name: new RegExp(`${run} project.*${order.number}.*Mon`) });
      const card = input.locator('xpath=ancestor::*[starts-with(@data-testid, "tsgrid-row-")]');
      await expect(input).toHaveValue(index === 0 ? '2' : '3');
      await expect(card.getByTestId('timesheets-row-attribution')).toContainText(order.number);
      await expect(card.getByRole('button', { name: 'Edit work order and discipline' })).toBeVisible();
    }
    for (const order of fx.workOrders) await expect(page.getByTestId('timesheets-row-attribution').getByText(order.number)).toBeVisible();
    await page.goto('/timesheets?week=2031-01-13');
    await expect(page.getByTestId('tsgrid-daily-total-0')).toHaveText('·');
    // On a phone the copy sits beside Add row, above the days.
    await page.getByRole('button', { name: /^Copy last week/ }).click();
    await expect(page.getByTestId('tsgrid-daily-total-0')).toHaveText('5');
    // Editable phone weeks put the week total in the sticky action bar.
    const actions = page.getByTestId('timesheets-mobile-action-strip');
    await expect(actions).toContainText('5 hours this week');
    await page.getByTestId('tsgrid-day-1').click();
    const tuesday = page.getByRole('textbox', { name: new RegExp(`${run} project.*${fx.workOrders[1].number}.*Tue hours`) });
    const secondRow = tuesday.locator('xpath=ancestor::*[starts-with(@data-testid, "tsgrid-row-")]');
    await expect(secondRow.locator('[data-testid^="tsgrid-row-total-"]')).toContainText('3 hours');
    await tuesday.fill('2');
    await expect(secondRow.locator('[data-testid^="tsgrid-row-total-"]')).toContainText('5 hours');
    await expect(page.getByTestId('tsgrid-daily-total-1')).toHaveText('2');
    await expect(page.getByTestId('tsgrid-daily-total-0')).toHaveText('5');
    await expect(actions).toContainText('7 hours this week');
    await expect(actions.getByRole('button', { name: 'Submit 7 hours for week 3' })).toBeEnabled();
    await page.getByTestId('tsgrid-day-0').click();
    for (const order of fx.workOrders) {
      const input = page.getByRole('textbox', { name: new RegExp(`${run} project.*${order.number}.*Mon`) });
      await expect(input).toBeVisible();
      await expect(input.locator('xpath=ancestor::*[starts-with(@data-testid, "tsgrid-row-")]').getByTestId('timesheets-row-attribution')).toContainText(order.number);
    }
    const firstCopied = page.getByRole('textbox', { name: new RegExp(`${run} project.*${fx.workOrders[0].number}.*Mon`) }).locator('xpath=ancestor::*[starts-with(@data-testid, "tsgrid-row-")]');
    await firstCopied.getByRole('button', { name: new RegExp(`Delete ${run} project row`) }).click();
    await expect(page.getByRole('alertdialog')).toContainText(fx.workOrders[0].number);
    await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click();
    const sheet = need('saved sheet', await admin.from('timesheets').select('id').eq('user_id', engineer.id).eq('week_start_date', '2031-01-06').single());
    const saved = need('saved entries', await admin.from('timesheet_entries').select('work_order_id,hours').eq('timesheet_id', sheet.id).order('hours'));
    expect(saved).toEqual([{ work_order_id: orderIds[0], hours: 2 }, { work_order_id: orderIds[1], hours: 3 }]);
  } finally {
    const sheets = need('own sheets', await admin.from('timesheets').select('id').eq('user_id', engineer.id));
    await cleanupAll(admin, [['timesheets', 'id', sheets.map((sheet) => sheet.id)], ['work_orders', 'id', orderIds], ['projects', 'id', projectId ? [projectId] : []]]);
    await engineer.cleanup();
  }
});

test('engineer starts a project-prefilled week with its sole work order', async ({ page }) => {
  const admin = serviceClient('timesheet prefill work order');
  const run = runId('prefill-order');
  const engineer = await roleJobUser(admin, 'engineer', run);
  let projectId = '';
  let orderIds: string[] = [];
  try {
    const fx = await projectWithWorkOrders(admin, run, ['Only work']);
    projectId = fx.projectId;
    orderIds = fx.workOrders.map((order) => order.id);
    await engineer.signIn(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/timesheets?week=2031-01-06&project=${projectId}`);
    await expect(page.getByTestId('timesheets-row-attribution')).toContainText(fx.workOrders[0].number);
    await page.getByTestId('tsgrid-table').getByRole('textbox', { name: new RegExp(`${run} project.*${fx.workOrders[0].number}.*Mon`) }).fill('2');
    await page.getByTestId('timesheets-footer').getByRole('button', { name: 'Save draft' }).click();
    await expect(page.getByTestId('timesheets-save-status')).toContainText('saved', { timeout: 30_000 });
    const sheet = need('saved sheet', await admin.from('timesheets').select('id').eq('user_id', engineer.id).eq('week_start_date', '2031-01-06').single());
    const rows = need('saved entries', await admin.from('timesheet_entries').select('work_order_id,hours').eq('timesheet_id', sheet.id));
    expect(rows).toEqual([{ work_order_id: orderIds[0], hours: 2 }]);
  } finally {
    const sheets = need('own sheets', await admin.from('timesheets').select('id').eq('user_id', engineer.id));
    await cleanupAll(admin, [['timesheets', 'id', sheets.map((sheet) => sheet.id)], ['work_orders', 'id', orderIds], ['projects', 'id', projectId ? [projectId] : []]]);
    await engineer.cleanup();
  }
});
