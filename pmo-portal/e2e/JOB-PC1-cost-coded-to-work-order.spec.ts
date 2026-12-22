// @e2e-isolation: self-isolated — owns its project-administrator login, project, work order, equipment asset, stock item, warehouse
// (where an Admin names the same person keeper) and timesheet week; the stock chain is removed through the owner connection because
// the ledger is append-only by design, and every row this run created carries its unique suffix.
// JOB-PC1 (project control): everything coded to its work order. The project administrator logs a timesheet line, an equipment use
// and a stock issue, each naming the work order, and the work order's actual cost shows all three.
import { test, expect } from '@playwright/test';
import { exactly, pickComboboxOption } from './helpers';
import { need, ok, ORG_ID, projectWithWorkOrders, runId, serviceClient, sqlAsOwner } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';
import { keeperOf, makeItem, makeWarehouse, postReceive, runSuffix, userClient } from './support/stockFixture';
import { openWorkOrderArea } from './support/workOrderArea';
import { openCostLedgerIfOffered } from './costLedger';

test.setTimeout(180_000);

test('JOB-PC1 a project administrator logs a timesheet line, an equipment use and a stock issue against one work order, and all three reach its actual cost', async ({ page }) => {
  const svc = serviceClient('JOB-PC1');
  const run = runId('JOBPC1');
  const sfx = runSuffix().toLowerCase();
  const admin = await userClient('admin@acme.test');
  const pa = await roleJobUser(svc, 'project_administrator', `${run}-pa`);

  let projectId = '';
  let woId = '';
  let assetId = '';
  const wh: { id: string } = { id: '' };
  let itemId = '';

  try {
    const fx = await projectWithWorkOrders(svc, run, ['Piling']);
    projectId = fx.projectId;
    woId = fx.workOrders[0].id;
    const wo = fx.workOrders[0];
    // The contract work item the issue is taken to (a stock issue names one of the project's work items).
    const work = need('work item', await svc.from('boq_items').insert({
      org_id: ORG_ID, project_id: projectId, item_code: `PC1-${sfx}`, description: `${run} piling works`, unit: 'm', quantity: 100, rate: 10,
    }).select('id, item_code, description').single());

    // Admin registers the crane and names the same person keeper of the site store (the case's one person; the store is theirs).
    assetId = need('asset', await svc.from('equipment_assets').insert({ org_id: ORG_ID, code: `CR-${sfx.toUpperCase()}`, name: `${run} crane`, default_unit: 'hours' }).select('id').single()).id as string;
    const item = await makeItem(admin, sfx, 'PC1');
    itemId = item.id;
    const warehouse = await makeWarehouse(admin, sfx, 'PC1W', 'site', projectId);
    wh.id = warehouse.id;
    await keeperOf(admin, wh.id, pa.id);
    await postReceive(admin, wh.id, itemId, '10', '25');

    await pa.signIn(page);

    // 1. A timesheet line naming the work order.
    await page.goto('/timesheets');
    await expect(page.getByTestId('timesheets-loading')).not.toBeVisible({ timeout: 30_000 });
    // Open the row form and choose the project before confirming the row.
    await page.getByTestId('timesheets-add-project-control').getByRole('button', { name: 'Add row' }).click();
    const projectPicker = page.getByRole('combobox', { name: 'Add a project' });
    await expect(projectPicker).toBeVisible({ timeout: 30_000 });
    await projectPicker.click();
    await page.getByRole('combobox', { name: /^(search|cari) /i }).fill(`${run} project`);
    await page.getByRole('option', { name: exactly(`${run} project`) }).first().click();
    const addRow = page.locator('#timesheets-new-row');
    await expect(addRow.getByRole('combobox', { name: 'Work order' })).toContainText(wo.number, { timeout: 20_000 });
    await addRow.getByRole('button', { name: 'Add this row' }).click();
    const monday = page.getByRole('textbox', { name: new RegExp(`${run} project.*${wo.number}.*Mon hours`, 'i') });
    await expect(monday).toBeVisible({ timeout: 15_000 });
    await monday.fill('4');
    // The project's only issued work order is already chosen on the row: the chip names it, nothing to pick.
    await expect(page.getByTestId('timesheets-row-attribution')).toContainText(new RegExp(wo.number), { timeout: 20_000 });
    await page.getByRole('button', { name: /save draft/i }).first().click();
    await expect(page.getByTestId('timesheets-save-status')).toHaveText('All changes saved', { timeout: 20_000 });

    // 2. An equipment use naming the work order.
    // e2e-org-day: allow — the grid (week window and editability) runs on the BROWSER clock, which
    // playwright.config.ts pins to UTC; the journey must speak the same UTC day or the typed cell
    // reads as future and stays disabled. save_equipment_usage still refuses only org-future days,
    // and a browser-UTC day is never after the organisation's today.
    const day = new Date().toISOString().slice(0, 10);
    await page.goto(`/equipment?week=${day}&asset=${assetId}`);
    await page.getByRole('button', { name: 'Add row', exact: true }).click();
    await pickComboboxOption(page, page, /^equipment/i, new RegExp(`CR-${sfx.toUpperCase()}`));
    await pickComboboxOption(page, page, /^project/i, new RegExp(`${run} project`));
    await pickComboboxOption(page, page, /^work order/i, new RegExp(wo.number));
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    const usageRow = page.getByRole('row').filter({ hasText: wo.number });
    await expect(usageRow).toHaveCount(1, { timeout: 20_000 });
    const dayIndex = (new Date().getUTCDay() + 6) % 7; // e2e-org-day: allow — the browser's UTC weekday, which is how the grid orders its cells
    const hoursCell = usageRow.getByRole('textbox').nth(dayIndex);
    await hoursCell.fill('3');
    await hoursCell.press('Enter');
    await expect(usageRow.getByText('3 hours', { exact: true })).toBeVisible({ timeout: 20_000 });

    // 3. A stock issue naming the work order.
    await page.goto('/stock/new/issue');
    await pickComboboxOption(page, page, /^Warehouse/, exactly(warehouse.name));
    await pickComboboxOption(page, page, /^Project/, exactly(`${run} project`));
    await pickComboboxOption(page, page, /^Work item/, exactly(`${work.item_code} - ${work.description}`));
    await page.getByRole('combobox', { name: /^Item/ }).click();
    await page.getByRole('combobox', { name: /^(search|cari) /i }).fill(item.code);
    await page.getByRole('option', { name: new RegExp(item.code) }).click();
    await page.getByLabel(/^Quantity/).fill('2');
    await pickComboboxOption(page, page, /^work order$/i, new RegExp(wo.number));
    await page.getByRole('button', { name: 'Post issue of 1 item', exact: true }).click();
    await page.getByRole('dialog', { name: /post this issue/i }).getByRole('button', { name: /^post$/i }).click();
    await expect(page).toHaveURL(/\/stock\/documents\/[0-9a-f-]{36}$/, { timeout: 20_000 });
    // The stock issue's cost line carries the document it posted as its record id.
    const stockDocumentId = new URL(page.url()).pathname.split('/').pop() ?? '';

    // 4. All three appear in that work order's actual cost.
    await page.goto(`/work-orders/${woId}`);
    await openWorkOrderArea(page, 'cost');
    // This role may not see prices, so it opens the records with "Open cost records".
    await openCostLedgerIfOffered(page);
    await expect(page.getByTestId('cost-group-timesheet_entry')).toBeVisible({ timeout: 30_000 });
    // Each cost record is one row, so each source's line is the row that names its record.
    const timesheetLine = page.locator('tr', { hasText: `${run}-pa` });
    await expect(timesheetLine).toContainText(`${run}-pa`, { timeout: 20_000 });
    await expect(page.getByTestId('cost-group-equipment_usage')).toBeVisible();
    const equipmentLine = page.locator('tr', { hasText: `CR-${sfx.toUpperCase()}` }).filter({ hasNotText: /: total/ });
    await expect(equipmentLine).toContainText(`CR-${sfx.toUpperCase()}`);
    await expect(equipmentLine).toContainText('3 hours');
    await expect(page.getByTestId('cost-group-stock_document')).toBeVisible();
    await expect(page.getByTestId(`cost-line-${stockDocumentId}`)).toHaveCount(1, { timeout: 20_000 });
  } finally {
    sqlAsOwner(`delete from public.stock_ledger where org_id = '${ORG_ID}' and document_id in (select id from public.stock_documents where org_id = '${ORG_ID}' and (project_id = '${projectId || '00000000-0000-0000-0000-000000000000'}' or warehouse_id = '${wh.id || '00000000-0000-0000-0000-000000000000'}'));
      delete from public.stock_document_lines where org_id = '${ORG_ID}' and document_id in (select id from public.stock_documents where org_id = '${ORG_ID}' and (project_id = '${projectId || '00000000-0000-0000-0000-000000000000'}' or warehouse_id = '${wh.id || '00000000-0000-0000-0000-000000000000'}'));
      delete from public.stock_documents where org_id = '${ORG_ID}' and (project_id = '${projectId || '00000000-0000-0000-0000-000000000000'}' or warehouse_id = '${wh.id || '00000000-0000-0000-0000-000000000000'}');
      delete from public.stock_warehouse_keepers where warehouse_id = '${wh.id || '00000000-0000-0000-0000-000000000000'}';
      delete from public.stock_warehouses where id = '${wh.id || '00000000-0000-0000-0000-000000000000'}';
      delete from public.stock_items where id = '${itemId || '00000000-0000-0000-0000-000000000000'}';
      delete from public.stock_units where code = 'E2E-U${sfx}';
      delete from public.equipment_usage_entries where asset_id = '${assetId || '00000000-0000-0000-0000-000000000000'}';
      delete from public.equipment_assets where id = '${assetId || '00000000-0000-0000-0000-000000000000'}';
      delete from public.timesheets where user_id = '${pa.id}';
      delete from public.boq_items where project_id = '${projectId || '00000000-0000-0000-0000-000000000000'}';
      delete from public.work_orders where id = '${woId || '00000000-0000-0000-0000-000000000000'}';
      delete from public.projects where id = '${projectId || '00000000-0000-0000-0000-000000000000'}';`);
    ok('login cleanup', await svc.from('profiles').delete().eq('id', pa.id));
    await pa.cleanup();
  }
});
