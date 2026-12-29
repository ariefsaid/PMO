// @e2e-isolation: self-isolated — its own organisation (two-step transfers, built-in roles on), role logins, locations, item, work order and request; deletes the organisation and its users in finally.
/**
 * JOB-3866 a transfer names its work order and its material request. The material coordinator keeps the main store and sends material
 * for an approved request: they choose the work order and the request from lists. The storekeeper of the site opens the delivery,
 * sees both as links without typing them again, and receives it. The work order then lists the movement with its request.
 */
import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { visibleToast, pickComboboxOption, exactly } from './helpers';
import { need, serviceClient } from './support/jobJourney';
import { jobRoleUser } from './support/jobRole';
import { removeJobOrganization } from './support/jobRoleUser';
import { sqlAsOwner } from './support/jobFixtures';
import { chooseItem } from './support/jobStock';
import { openWorkOrderArea } from './support/workOrderArea';

test.setTimeout(240_000);

test('JOB-3866 the material coordinator sends a transfer for an approved request and the storekeeper receives it and sees both links', async ({ page }) => {
  const db = serviceClient('JOB-3866');
  const must = need('JOB-3866');
  const org = must('organisation', await db.from('organizations').insert({
    name: `Transfer request ${randomUUID()}`, default_currency: 'USD', built_in_roles_enabled: true, stock_transfer_mode: 'two_step',
  }).select('id').single());
  const make = (jobRole: string) => jobRoleUser({ service: db, org: org.id, jobRole, displayName: `Journey ${jobRole}` });
  const admin = await make('administrator');
  const coordinator = await make('material_coordinator');
  const keeper = await make('storekeeper');
  const sfx = randomUUID().slice(0, 6).toUpperCase();
  const ids = { unit: randomUUID(), item: randomUUID(), central: randomUUID(), site: randomUUID(), request: randomUUID() };
  const central = { code: `CEN${sfx}`, name: 'Central store' };
  const site = { code: `SITE${sfx}`, name: 'Harbour site' };
  const orderNumber = `WO-${sfx}`;
  const requestNumber = `MR-${sfx}`;
  try {
    const project = must('project', await db.from('projects').insert({
      org_id: org.id, name: 'Harbour job', status: 'Ongoing Project', currency: 'USD',
    }).select('id').single());
    const wo = must('work order', await db.from('work_orders').insert({
      org_id: org.id, project_id: project.id, wo_number: orderNumber, title: 'Quay wall', status: 'Issued', order_value: 0, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD',
    }).select('id').single());
    // The stock and the approved request, as earlier steps of the job left them (stock RPCs need a signed-in person).
    sqlAsOwner(`set local session_replication_role = origin;
      insert into stock_units (id, org_id, code, name, whole_only) values ('${ids.unit}', '${org.id}', 'pc', 'Piece', true);
      insert into stock_items (id, org_id, code, name, unit_id) values ('${ids.item}', '${org.id}', 'PIPE${sfx}', 'Pipe', '${ids.unit}');
      insert into stock_warehouses (id, org_id, code, name, kind, project_id) values
        ('${ids.central}', '${org.id}', '${central.code}', '${central.name}', 'central', null),
        ('${ids.site}', '${org.id}', '${site.code}', '${site.name}', 'site', '${project.id}');
      insert into stock_warehouse_keepers (org_id, warehouse_id, user_id) values
        ('${org.id}', '${ids.central}', '${coordinator.id}'), ('${org.id}', '${ids.site}', '${keeper.id}');
      set local session_replication_role = replica;
      insert into material_requests (id, org_id, number, work_order_id, project_id, to_warehouse_id, needed_by, status, created_by) values
        ('${ids.request}', '${org.id}', '${requestNumber}', '${wo.id}', '${project.id}', '${ids.site}', current_date + 7, 'approved', '${coordinator.id}');
      insert into material_request_lines (org_id, request_id, line_no, item_id, quantity) values ('${org.id}', '${ids.request}', 1, '${ids.item}', 10);
      set local session_replication_role = origin;
      select set_config('request.jwt.claims', json_build_object('sub', '${admin.id}', 'role', 'authenticated')::text, true);
      select public.create_stock_document(jsonb_build_object('kind', 'receive', 'warehouse_id', '${ids.central}'),
        jsonb_build_array(jsonb_build_object('item_id', '${ids.item}', 'quantity', 20, 'unit_cost', 25)), true);`);

    // 1. The coordinator sends 10 for the request. The request is off until its work order is chosen.
    await coordinator.signIn(page);
    await page.goto('/stock/transfers/new');
    await pickComboboxOption(page, page, /From warehouse/, exactly(central.name), central.code);
    const requestField = page.getByRole('combobox', { name: /Material request \(optional\)/ });
    await expect(requestField).toBeDisabled();
    await pickComboboxOption(page, page, /To warehouse/, exactly(site.name), site.code);
    await chooseItem(page, `PIPE${sfx}`);
    await page.getByRole('textbox', { name: /^Quantity/ }).fill('10');
    await pickComboboxOption(page, page, /Work order \(optional\)/, new RegExp(orderNumber), orderNumber);
    await expect(requestField).toBeEnabled();
    await pickComboboxOption(page, page, /Material request \(optional\)/, new RegExp(requestNumber), requestNumber);
    await page.getByRole('button', { name: 'Send stock transfer' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Send transfer' }).click();
    await expect(page).toHaveURL(/\/stock\/transfers\/[0-9a-f-]{36}$/, { timeout: 20_000 });
    const transferUrl = new URL(page.url()).pathname;

    // 2. Goal: the site's storekeeper sees the work order and the request as links, and receives the delivery.
    await keeper.signIn(page);
    await page.goto('/stock/transfers');
    await page.locator(`a[href="${transferUrl}"]`).click();
    const main = page.getByRole('main');
    await expect(main.getByRole('link', { name: new RegExp(orderNumber) })).toHaveAttribute('href', `/work-orders/${wo.id}`, { timeout: 20_000 });
    await expect(main.getByRole('link', { name: requestNumber })).toHaveAttribute('href', `/material-requests/${ids.request}`);
    await expect(page.getByRole('textbox', { name: /^Counted/ })).toHaveValue(/^10/);
    await page.getByRole('button', { name: 'Confirm receipt' }).click();
    await expect(visibleToast(page, 'Receipt recorded')).toBeVisible({ timeout: 20_000 });

    // 3. Goal: the material coordinator finds the delivery on the work order, with the request it was sent for.
    await coordinator.signIn(page);
    await page.goto(`/work-orders/${wo.id}`);
    await openWorkOrderArea(page, 'material');
    const activity = page.getByTestId('wo-stock-breakdown');
    await activity.getByRole('button', { name: 'Stock movement activity' }).click();
    await activity.getByRole('button', { name: /^Pipe/ }).click();
    await expect(activity.getByText(new RegExp(`request ${requestNumber}`))).toBeVisible({ timeout: 20_000 });
  } finally {
    removeJobOrganization(org.id);
    for (const actor of [admin, coordinator, keeper]) await actor.removeLogin();
  }
});
