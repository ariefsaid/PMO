// @e2e-isolation: self-isolated — owns its project-control-manager login, its project, its 2,400-line contract and its Draft work order; deletes them in finally.
/**
 * #3851 part one: the Project Control Manager puts two agreed items on a Draft work order of a project with a large contract.
 * They search by code, add two lines (one above the balance), check them on the second tab, press one Save, and reload to find
 * both on the order. Then they change both quantities while the server refuses one: one line is saved, the other is listed first
 * with a retry, and "save again" sends only that line.
 */
import { test, expect } from '@playwright/test';
import { cleanupAll, dropProject, need, ok, ORG_ID, ownProject, runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';

test.setTimeout(180_000);

const LINES = 2400;
const code = (n: number) => `LC-${String(n).padStart(4, '0')}`;

test('JOB-3851 the project control manager finds two lines in a 2,400-line contract, saves them once and retries the one that failed', async ({ page }) => {
  const db = serviceClient('JOB-3851');
  const run = runId('job3851');
  const pcm = await roleJobUser(db, 'project_control_manager', run);
  const workOrderId = crypto.randomUUID();
  const title = `${run} survey order`;
  let projectId = '';
  try {
    projectId = await ownProject(db, `${run} project`);
    for (let from = 1; from <= LINES; from += 400) {
      ok('contract lines', await db.from('boq_items').insert(Array.from({ length: 400 }, (_, i) => ({
        org_id: ORG_ID, project_id: projectId, item_code: code(from + i), description: `Contract work ${from + i}`, unit: 'm3', quantity: 100, rate: 10,
      }))));
    }
    ok('draft work order', await db.from('work_orders').insert({
      id: workOrderId, org_id: ORG_ID, project_id: projectId, title, status: 'Draft', order_value: 100_000, tax_treatment: 'exclusive',
      tax_amount: 0, currency: 'USD',
    }));
    const saved = async () => Object.fromEntries(
      (need('allocations', await db.from('work_order_lines').select('id, quantity, boq_items(item_code)').eq('work_order_id', workOrderId)) as unknown as
        Array<{ id: string; quantity: number; boq_items: { item_code: string } }>).map((row) => [row.boq_items.item_code, { id: row.id, quantity: Number(row.quantity) }]),
    );

    await pcm.signIn(page);
    const openWindow = async () => {
      // The menu action moves to the Contract tab, so each opening starts from the order list.
      await page.goto(`/projects/${projectId}/orders`);
      // The plan-versus-actual table further down names the same order. The list's row is the one with the row menu (the same menu AC-CQ-020 opens).
      const row = page.getByRole('row').filter({ hasText: title }).filter({ has: page.getByRole('button', { name: /^(Row actions|Actions for )/ }) });
      await expect(row).toBeVisible({ timeout: 60_000 });
      await row.getByRole('button', { name: /^(Row actions|Actions for )/ }).click();
      await page.getByRole('menuitem', { name: 'Allocate contract lines' }).click();
      const dialog = page.getByRole('dialog', { name: new RegExp(`Contract lines: ${title}`) });
      await expect(dialog).toBeVisible({ timeout: 60_000 });
      return dialog;
    };

    // Only one page of the contract is drawn: 8 result fields out of 2,400 lines.
    let dialog = await openWindow();
    await expect(dialog.getByText('2,400 lines · showing 1–8')).toBeVisible({ timeout: 30_000 });
    await expect(dialog.getByRole('textbox')).toHaveCount(8);

    // Search a code and add it, then a second one with a quantity above the balance (100).
    const searchBox = dialog.getByRole('searchbox', { name: 'Search by item code or description' });
    await searchBox.fill(code(42));
    await expect(dialog.getByText('1 line matches of 2,400 · showing 1–1')).toBeVisible();
    await dialog.getByLabel(new RegExp(`${code(42)} —`)).fill('30');
    await dialog.getByRole('button', { name: `Add ${code(42)}` }).click();
    await searchBox.fill(code(43));
    await expect(dialog.getByText('1 line matches of 2,400 · showing 1–1')).toBeVisible();
    await dialog.getByLabel(new RegExp(`${code(43)} —`)).fill('150');
    await expect(dialog.getByText('Over-ordered by 50 m3')).toBeVisible();
    await dialog.getByRole('button', { name: `Add ${code(43)}` }).click();

    // Check both on the second tab, then one Save.
    await dialog.getByRole('tab', { name: /On this work order/ }).click();
    await expect(dialog.getByLabel(new RegExp(`${code(42)} —`))).toHaveValue('30');
    await expect(dialog.getByLabel(new RegExp(`${code(43)} —`))).toHaveValue('150');
    await expect(dialog.getByText('Over-ordered by 50 m3')).toBeVisible();
    await expect(dialog.getByText('2 unsaved changes')).toBeVisible();
    await dialog.getByRole('button', { name: 'Save 2 changes' }).click();
    await expect(dialog.getByText('No unsaved changes')).toBeVisible({ timeout: 30_000 });
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(dialog).toBeHidden();

    // After a fresh page load both allocations are on the order.
    await expect.poll(async () => Object.entries(await saved()).map(([key, row]) => `${key}=${row.quantity}`).sort(), { timeout: 30_000 })
      .toEqual([`${code(42)}=30`, `${code(43)}=150`]);
    dialog = await openWindow();
    await dialog.getByRole('tab', { name: /On this work order/ }).click();
    await expect(dialog.getByLabel(new RegExp(`${code(42)} —`))).toHaveValue('30');
    await expect(dialog.getByLabel(new RegExp(`${code(43)} —`))).toHaveValue('150');

    // Change both. The server refuses the first once.
    const before = await saved();
    let refuse = true;
    await page.route((url) => url.pathname === '/rest/v1/work_order_lines' && url.searchParams.get('id') === `eq.${before[code(42)].id}`, async (route) => {
      if (refuse && route.request().method() === 'PATCH') {
        await route.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, json: { message: 'stubbed refusal' } });
        return;
      }
      await route.fallback();
    });
    await dialog.getByLabel(new RegExp(`${code(42)} —`)).fill('40');
    await dialog.getByLabel(new RegExp(`${code(43)} —`)).fill('160');
    await dialog.getByRole('button', { name: 'Save 2 changes' }).click();
    await expect(dialog.getByRole('alert').filter({ hasText: '1 of 2 lines saved. 1 not saved.' })).toBeVisible({ timeout: 30_000 });
    const first = dialog.getByTestId(/^lines-order-/).first();
    await expect(first).toContainText(code(42));
    await expect(first).toContainText('Failed to save');
    await expect(first.getByRole('button', { name: `Try again: ${code(42)}` })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Save 1 line again' })).toBeVisible();
    expect((await saved())[code(43)].quantity).toBe(160);
    expect((await saved())[code(42)].quantity).toBe(30);

    // Save again sends only the failed line.
    refuse = false;
    await dialog.getByRole('button', { name: 'Save 1 line again' }).click();
    await expect(dialog.getByText('No unsaved changes')).toBeVisible({ timeout: 30_000 });
    expect((await saved())[code(42)].quantity).toBe(40);
    expect((await saved())[code(43)].quantity).toBe(160);
  } finally {
    await cleanupAll(db, [
      ['work_order_lines', 'work_order_id', [workOrderId]],
      ['work_orders', 'id', [workOrderId]],
      ['boq_items', 'project_id', projectId ? [projectId] : []],
    ]);
    if (projectId) await dropProject(db, projectId, []);
    await pcm.cleanup();
  }
});
