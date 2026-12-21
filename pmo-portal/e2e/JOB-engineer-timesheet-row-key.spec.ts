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
    const addProject = async () => {
      await page.getByRole('combobox', { name: 'Add a project' }).click();
      const list = page.getByRole('listbox');
      await page.getByRole('combobox', { name: /^(search|cari) /i }).fill(run);
      await list.getByRole('option', { name: new RegExp(run) }).first().click();
      await expect(list).toBeHidden();
    };
    for (const [index, order] of fx.workOrders.entries()) {
      await addProject();
      const picker = page.getByTestId('timesheets-row-attribution').getByRole('combobox', { name: 'Work order' }).nth(index);
      await expect(picker).toBeEnabled();
      await picker.click();
      await page.getByRole('option', { name: new RegExp(order.number) }).click();
      await page.getByTestId('tsgrid-table').getByRole('textbox', { name: new RegExp(`${run} project, Mon hours`) }).nth(index).fill(index === 0 ? '2' : '3');
    }
    await page.getByTestId('timesheets-footer').getByRole('button', { name: 'Save draft' }).click();
    await expect(page.getByTestId('timesheets-save-status')).toContainText('saved', { timeout: 30_000 });
    await page.reload();
    const hours = page.getByTestId('tsgrid-table').getByRole('textbox', { name: new RegExp(`${run} project, Mon hours`) });
    await expect(hours).toHaveCount(2);
    await expect(hours.nth(0)).toHaveValue('2');
    await expect(hours.nth(1)).toHaveValue('3');
    for (const order of fx.workOrders) await expect(page.getByTestId('timesheets-row-attribution').getByText(order.number)).toBeVisible();
    const sheet = need('saved sheet', await admin.from('timesheets').select('id').eq('user_id', engineer.id).eq('week_start_date', '2031-01-06').single());
    const saved = need('saved entries', await admin.from('timesheet_entries').select('work_order_id,hours').eq('timesheet_id', sheet.id).order('hours'));
    expect(saved).toEqual([{ work_order_id: orderIds[0], hours: 2 }, { work_order_id: orderIds[1], hours: 3 }]);
  } finally {
    const sheets = need('own sheets', await admin.from('timesheets').select('id').eq('user_id', engineer.id));
    await cleanupAll(admin, [['timesheets', 'id', sheets.map((sheet) => sheet.id)], ['work_orders', 'id', orderIds], ['projects', 'id', projectId ? [projectId] : []]]);
    await engineer.cleanup();
  }
});
