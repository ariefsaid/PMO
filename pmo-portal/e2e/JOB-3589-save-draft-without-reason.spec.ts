// @e2e-isolation: self-isolated — its own project, work order, allowance, stock item and delivery location per run; it only saves a draft, so it never touches the organisation's approval chain.
// JOB-3589 (Engineer). Goal: keep an over-plan request for later before knowing the reason; sending it still asks for that reason.
import { test, expect } from '@playwright/test';
import { exactly, pickComboboxOption, signIn } from './helpers';
import { cleanupAll, need, ok, ORG_ID, projectWithWorkOrders, serviceClient, sqlAsOwner } from './support/jobFixtures';
import { makeItem, runSuffix, userClient } from './support/stockFixture';

test.setTimeout(180_000);

test('JOB-3589 an engineer saves an over-plan draft without a reason, and sending it still asks for one', async ({ page }) => {
  const db = serviceClient('JOB-3589');
  const sfx = runSuffix();
  let projectIds: string[] = [];
  let woIds: string[] = [];
  let boqIds: string[] = [];

  try {
    const fx = await projectWithWorkOrders(db, `JOB3589-${sfx}`, ['Slab']);
    projectIds = [fx.projectId]; woIds = fx.workOrders.map((w) => w.id);
    const wo = fx.workOrders[0];
    ok('site location', await db.from('stock_warehouses').insert({ org_id: ORG_ID, code: `E2E-D${sfx}`, name: `E2E draft site ${sfx}`, kind: 'site', project_id: fx.projectId }));
    const item = await makeItem(await userClient('admin@acme.test'), sfx, 'D');
    const boq = need('contract line', await db.from('boq_items').insert({ org_id: ORG_ID, project_id: fx.projectId, item_code: 'CONC', description: 'Concrete', unit: 'm3', quantity: 100, rate: 10 }).select('id').single());
    boqIds = [boq.id as string];
    ok('work order line', await db.from('work_order_lines').insert({ org_id: ORG_ID, work_order_id: wo.id, boq_item_id: boq.id, quantity: 100 }));
    ok('allowance', await db.from('boq_material_allowances').insert({ org_id: ORG_ID, boq_item_id: boq.id, item_id: item.id, planned_quantity: 100 }));

    // 1. 120 against a plan of 100, reason not known yet: the draft is saved.
    await signIn(page, 'engineer@acme.test');
    await page.goto('/material-requests/new');
    await pickComboboxOption(page, page, /^project/i, exactly(`JOB3589-${sfx} project`), `JOB3589-${sfx} project`);
    await page.getByRole('combobox', { name: /^work order/i }).click();
    await page.getByRole('option', { name: `${wo.number} · ${wo.title}` }).click();
    await pickComboboxOption(page, page, /^item/i, exactly(item.name), item.code);
    await page.getByLabel(/^quantity/i).fill('120');
    await expect(page.getByTestId('mrq-plan')).toContainText('Over plan');
    const reason = page.getByLabel(/why do you need more than the plan/i);
    await expect(reason).toHaveValue('');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page).toHaveURL(/\/material-requests\/[0-9a-f-]{36}$/, { timeout: 20_000 });
    await expect(page.getByTestId('mrq-detail-line')).toContainText(item.name);

    // 2. Back in the draft, the quantity is kept and sending is refused at the empty reason.
    await page.getByRole('button', { name: 'Edit and send' }).click();
    await expect(page).toHaveURL(/\/edit$/);
    await expect(page.getByLabel(/^quantity/i)).toHaveValue('120');
    await expect(reason).toHaveValue('');
    const send = page.getByRole('button', { name: 'Send for approval' });
    await expect(send).toBeEnabled({ timeout: 20_000 });
    await send.click();
    await expect(page.getByText(/give a reason/i)).toBeVisible();
    await expect(page).toHaveURL(/\/edit$/);
    const stored = need('stored request', await db.from('material_requests').select('status, material_request_lines(quantity, over_plan_reason)').eq('work_order_id', wo.id));
    expect(stored).toEqual([{ status: 'draft', material_request_lines: [{ quantity: 120, over_plan_reason: null }] }]);
  } finally {
    // Request history is append-only for the app, so the owner removes this run's draft first.
    if (woIds.length) {
      const mine = `(select id from public.material_requests where work_order_id = '${woIds[0]}'::uuid)`;
      sqlAsOwner(`delete from public.material_request_events where request_id in ${mine}; delete from public.material_request_lines where request_id in ${mine}; delete from public.material_requests where work_order_id = '${woIds[0]}'::uuid;`);
    }
    await cleanupAll(db, [
      ['stock_warehouses', 'project_id', projectIds],
      ['boq_material_allowances', 'boq_item_id', boqIds],
      ['work_order_lines', 'work_order_id', woIds],
      ['boq_items', 'id', boqIds],
      ['work_orders', 'id', woIds],
      ['projects', 'id', projectIds],
    ]);
  }
});
