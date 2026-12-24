// @e2e-isolation: self-isolated — creates its own work order, 1,050 contract items with their allocations, a stock item and a coordinator login per run, and deletes every owned row in finally.
/** JOB-W3 — a material coordinator raises a client-material requisition on a work order that carries more than 1,000
 *  contract lines (#3551). The work order opens without any cap error, the line picker pages 25 at a time and finds a line
 *  far past the 1,000th by its code, and the saved requisition keeps that line, the item and its quantities. */
import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { need, ok, runId, serviceClient, sqlAsOwner } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';
import { runSuffix, SEED_PROJECT_ID, userClient } from './support/stockFixture';
import { openListedWorkOrder, openWorkOrderArea } from './support/workOrderArea';

test.setTimeout(300_000);
const LINES = 1050;

test('JOB-W3 the coordinator picks a contract line past the 1,000th from the real requisition form and it is saved with units', async ({ page }) => {
  const svc = serviceClient('JOB-W3');
  const admin = await userClient('admin@acme.test');
  const sfx = runSuffix();
  const coordinator = await roleJobUser(svc, 'material_coordinator', runId('w3-mc'));
  const number = `WO-W3-${sfx}`;
  const workOrderId = randomUUID();
  const code = (n: number) => `W3-${sfx}-${String(n).padStart(4, '0')}`;
  const wanted = code(1040);
  const unitCode = `E2E-U${sfx}`;
  let itemId = '';
  let unitId = '';
  let tagId = '';
  try {
    const project = need('project', await svc.from('projects').select('org_id,currency').eq('id', SEED_PROJECT_ID).single());
    ok('work order', await svc.from('work_orders').insert({ id: workOrderId, org_id: project.org_id, project_id: SEED_PROJECT_ID,
      title: `Many contract lines ${sfx}`, wo_number: number, status: 'Issued', issued_at: new Date().toISOString(),
      order_value: 10000, tax_treatment: 'exclusive', tax_amount: 0, currency: project.currency }));
    // 1,050 contract items and their allocations to this work order, in one statement each (the app reads them 25 at a time).
    // The app sorts by creation time, so each line gets its own: with one shared time the order was random and line 1,040 could be on the first page.
    sqlAsOwner(`
      insert into boq_items (org_id, project_id, item_code, description, unit, quantity, rate)
        select '${project.org_id}', '${SEED_PROJECT_ID}', 'W3-${sfx}-' || lpad(n::text, 4, '0'), 'Contract line ' || n || ' ${sfx}', 'm3', 10, 5
        from generate_series(1, ${LINES}) n;
      insert into work_order_lines (org_id, work_order_id, boq_item_id, quantity, created_at)
        select org_id, '${workOrderId}', id, 10, now() + right(item_code, 4)::int * interval '1 millisecond' from boq_items where project_id = '${SEED_PROJECT_ID}' and item_code like 'W3-${sfx}-%';`);
    const count = await svc.from('work_order_lines').select('id', { count: 'exact', head: true }).eq('work_order_id', workOrderId);
    expect(count.count).toBe(LINES);
    const unit = need('stock unit', await admin.from('stock_units')
      .insert({ code: unitCode, name: `E2E unit ${sfx}`, whole_only: true }).select('id').single());
    unitId = unit.id;
    const tag = need('client material tag', await admin.from('stock_tags')
      .insert({ name: `Client supplied ${sfx}`, zero_cost: true }).select('id').single());
    tagId = tag.id;
    const item = need('eligible stock item', await admin.from('stock_items')
      .insert({ code: `E2E-W3${sfx}`, name: `E2E item ${sfx}`, unit_id: unitId, tag_id: tagId })
      .select('id, code, name').single());
    itemId = item.id;

    await coordinator.signIn(page);
    // The coordinator's normal entry: Work order menu, search by the familiar number, open the record.
    await page.getByRole('link', { name: 'Work order', exact: true }).click();
    await openListedWorkOrder(page, number, new RegExp(`^Open ${number}`), workOrderId);
    await openWorkOrderArea(page, 'material');
    // No calculation over all the lines blocks the section: it opens, and nothing alerts about a limit.
    await expect(page.getByTestId('client-material-section')).toBeVisible({ timeout: 30_000 });
    // The page keeps an empty toast live region (accessibility; it has no text). Only an alert that says something counts as an error.
    await expect(page.getByRole('alert').filter({ hasText: /\S/ })).toHaveCount(0);
    await expect(page.getByTestId('client-material-section').getByText(/1[ ,.]?000|too many lines|line cap|limit of/i)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'New requisition' })).toBeEnabled();
    await page.getByRole('button', { name: 'New requisition' }).click();
    const form = page.getByRole('dialog', { name: 'New client requisition', exact: true });
    await form.getByLabel('Client reference').fill(`CL-${sfx.slice(-6)}`);
    const itemPicker = form.getByRole('combobox', { name: 'Item', exact: true });
    await itemPicker.click();
    const itemPopup = page.getByRole('dialog', { name: 'Item', exact: true });
    await itemPopup.getByRole('combobox', { name: 'Search items', exact: true }).fill(item.code);
    const itemOption = itemPopup.getByRole('listbox', { name: 'items', exact: true })
      .getByRole('option').filter({ hasText: item.code });
    await expect(itemOption).toContainText(item.name);
    await expect(itemOption).toContainText(unitCode);
    await itemOption.click();
    await expect(itemPicker).toContainText(item.name);
    await form.getByLabel(/Take-off quantity/).fill('8');
    await form.getByLabel(/Requested quantity/).fill('8');

    const picker = form.getByRole('combobox', { name: 'Contract line (optional)', exact: true });
    await picker.click();
    const contractPopup = page.getByRole('dialog', { name: 'Contract line (optional)', exact: true });
    const contractOptions = contractPopup.getByRole('listbox', { name: 'contract lines', exact: true }).getByRole('option');
    await expect(contractOptions).toHaveCount(26, { timeout: 20_000 }); // None + the first page of 25
    await expect(contractPopup.getByRole('button', { name: 'Show more contract lines' })).toBeVisible();
    const line = contractOptions.filter({ hasText: wanted });
    await expect(line).toHaveCount(0);
    const [searchResponse] = await Promise.all([
      page.waitForResponse((response) => {
        const url = new URL(response.url());
        return response.request().method() === 'GET' && url.pathname === '/rest/v1/work_order_lines'
          && url.searchParams.get('work_order_id') === `eq.${workOrderId}`
          && Boolean(url.searchParams.get('boq_items.or')?.includes(wanted));
      }),
      contractPopup.getByRole('combobox', { name: 'Search contract lines', exact: true }).fill(wanted),
    ]);
    expect(searchResponse.status(), 'Typed contract-line search response').toBe(200);
    await expect(line).toHaveCount(1, { timeout: 20_000 });
    await expect(line).toContainText('m3');
    await line.click();
    await expect(picker).toContainText(wanted);
    await form.getByRole('button', { name: 'Create requisition' }).click();
    await expect(form).toBeHidden({ timeout: 15_000 });

    // Readback: the saved line points at that allocation and keeps the item and quantities.
    const requisition = need('requisition', await svc.from('client_requisitions').select('id, number').eq('work_order_id', workOrderId).single());
    const saved = need('saved line', await svc.from('client_requisition_lines')
      .select('id, stock_item_id, unit_code, takeoff_quantity, requested_quantity, work_order_line_id').eq('requisition_id', requisition.id).single());
    expect(saved.stock_item_id).toBe(itemId);
    expect(saved.unit_code).toBe(unitCode);
    expect(Number(saved.takeoff_quantity)).toBe(8);
    expect(Number(saved.requested_quantity)).toBe(8);
    const allocation = need('allocation', await svc.from('work_order_lines').select('boq_items(item_code, unit)')
      .eq('work_order_id', workOrderId).eq('id', saved.work_order_line_id as string).single());
    expect((allocation as unknown as { boq_items: { item_code: string; unit: string } }).boq_items).toEqual({ item_code: wanted, unit: 'm3' });
    // After a reload the saved line is still named, not shown as an anonymous id.
    await page.reload();
    await openWorkOrderArea(page, 'material');
    const savedRequisition = page.getByTestId('client-material-section').getByTestId(`csr-${requisition.number}`);
    const savedItem = savedRequisition.getByTestId(`csr-line-${saved.id}`);
    await expect(savedItem).toContainText(`${item.name} · ${item.code} (${unitCode})`, { timeout: 20_000 });
    await expect(savedItem.getByTestId('csr-line-figures')).toContainText('Requested 8');
    await savedRequisition.getByRole('button', { name: 'Edit', exact: true }).click();
    const reopened = page.getByRole('dialog', { name: 'Edit client requisition', exact: true });
    await expect(reopened.getByRole('combobox', { name: 'Contract line (optional)', exact: true }))
      .toContainText(wanted, { timeout: 20_000 });
  } finally {
    sqlAsOwner(`
      delete from client_requisition_events where requisition_id in (select id from client_requisitions where work_order_id = '${workOrderId}');
      delete from client_requisition_lines where requisition_id in (select id from client_requisitions where work_order_id = '${workOrderId}');
      delete from client_requisitions where work_order_id = '${workOrderId}';
      delete from work_order_lines where work_order_id = '${workOrderId}';
      delete from boq_items where project_id = '${SEED_PROJECT_ID}' and item_code like 'W3-${sfx}-%';`);
    ok('work order cleanup', await svc.from('work_orders').delete().eq('id', workOrderId));
    if (itemId) ok('item cleanup', await svc.from('stock_items').delete().eq('id', itemId));
    if (tagId) ok('tag cleanup', await svc.from('stock_tags').delete().eq('id', tagId));
    if (unitId) ok('unit cleanup', await svc.from('stock_units').delete().eq('id', unitId));
    await coordinator.cleanup();
  }
});
