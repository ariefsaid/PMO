// @e2e-isolation: self-isolated — owns its engineer login, project, work order, contract line (a unique work unit no other standard matches), stock item and usage standard; archives the standard and deletes its own rows in finally.
// JOB-RR1130-C3 (role rights, 2877): the Engineer adds a usage standard on the Usage standards screen, then generates the work order's consumable plan from it.
import { test, expect } from '@playwright/test';
import { pickComboboxOption, exactly } from './helpers';
import { cleanupAll, need, ok, ORG_ID, projectWithWorkOrders, runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';
import { runSuffix } from './support/stockFixture';
import { openWorkOrderArea } from './support/workOrderArea';

test.setTimeout(150_000);

test('JOB-RR1130-C3 an Engineer adds a usage standard and generates the consumable plan from it', async ({ page }) => {
  const svc = serviceClient('JOB-RR1130-C3');
  const run = runId('rr-c3');
  const suffix = runSuffix();
  const engineer = await roleJobUser(svc, 'engineer', run);
  const unit = `rod${suffix.toLowerCase()}`;
  let projectId = ''; let woIds: string[] = []; let boqId = ''; let itemId: string | undefined;
  try {
    const fx = await projectWithWorkOrders(svc, run, ['Welding run']);
    projectId = fx.projectId; woIds = fx.workOrders.map((w) => w.id);
    boqId = need('boq item', await svc.from('boq_items').insert({ org_id: ORG_ID, project_id: projectId, item_code: `WLD-${suffix}`, description: `${run} welding`, unit, quantity: 150, rate: 100 }).select('id').single()).id as string;
    ok('order line', await svc.from('work_order_lines').insert({ org_id: ORG_ID, work_order_id: woIds[0], boq_item_id: boqId, quantity: 150 }));
    const unitId = need('stock unit', await svc.from('stock_units').insert({ org_id: ORG_ID, code: `K${suffix}`.slice(0, 10), name: `${run} kilo` }).select('id').single()).id as string;
    itemId = need('stock item', await svc.from('stock_items').insert({ org_id: ORG_ID, code: `ROD-${suffix}`, name: `${run} welding rod`, unit_id: unitId }).select('id').single()).id as string;

    await engineer.signIn(page);
    await page.goto('/stock/usage-standards');
    await page.getByRole('button', { name: 'New standard' }).click();
    const form = page.getByRole('dialog');
    await pickComboboxOption(form, page, /Consumable/, exactly(`${run} welding rod`), `ROD-${suffix}`);
    await form.getByLabel(/Unit of work/).fill(unit);
    await form.getByLabel(/Quantity per unit of work/).fill('2');
    await form.getByRole('button', { name: 'Add standard' }).click();
    await expect(page.getByText('Standard added').first()).toBeVisible({ timeout: 20_000 });

    await page.goto(`/work-orders/${woIds[0]}`);
    await openWorkOrderArea(page, 'material');
    const plan = page.getByTestId('consumable-plan');
    await expect(plan).toBeVisible({ timeout: 30_000 });
    await plan.getByRole('button', { name: 'Generate plan' }).click();
    await expect(plan.getByTestId(`consumable-row-${itemId!}`)).toContainText('Plan 300', { timeout: 20_000 });
  } finally {
    // Usage standards are archived, never deleted (ADR-0018); the unique work unit keeps this one isolated. Its item stays (the standard references it), archived.
    await svc.from('consumable_usage_standards').update({ archived_at: new Date().toISOString() }).eq('work_unit', unit);
    if (itemId) await svc.from('stock_items').update({ archived_at: new Date().toISOString() }).eq('id', itemId);
    await cleanupAll(svc, [
      ['work_order_consumable_plan_lines', 'work_order_id', woIds],
      ['work_order_lines', 'work_order_id', woIds],
      ['boq_items', 'id', boqId ? [boqId] : []],
      ['work_orders', 'id', woIds],
      ['projects', 'id', projectId ? [projectId] : []],
    ]);
    await engineer.cleanup();
  }
});
