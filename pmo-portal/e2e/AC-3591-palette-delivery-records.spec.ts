// @e2e-isolation: self-isolated — creates its own login, project, work orders and request per run and removes them.
/**
 * AC-3591 — goal: a Project Manager who knows a work order's or a material request's number or title types it in the
 * command palette and lands on that record.
 */
import { test, expect, type Page } from '@playwright/test';
import { ORG_ID, cleanupAll, need, projectWithWorkOrders, runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';

test.setTimeout(120_000);

async function searchPalette(page: Page, text: string) {
  const dialog = page.getByRole('dialog', { name: /command palette/i });
  // The shortcut toggles the palette, so press it only while the palette is closed.
  await expect(async () => {
    if (!(await dialog.isVisible())) await page.keyboard.press('ControlOrMeta+k');
    await expect(dialog).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  await dialog.getByRole('combobox').fill(text);
  return dialog;
}

test('AC-3591-002: the palette finds a work order and a material request by number and by title', async ({ page }) => {
  const svc = serviceClient('AC-3591');
  const run = runId('palette');
  const pm = await roleJobUser(svc, 'project_manager', run);
  let projectId = '';
  let workOrderIds: string[] = [];
  let requestId = '';
  try {
    // Ten orders: "-1" is also part of "-10", so the exact number has to win.
    const project = await projectWithWorkOrders(svc, run, Array.from({ length: 10 }, (_, i) => (i === 3 ? 'retaining wall' : `slab ${i + 1}`)), { managerId: pm.id });
    projectId = project.projectId;
    workOrderIds = project.workOrders.map((order) => order.id);
    const [first, wall] = [project.workOrders[0], project.workOrders[3]];
    requestId = need('request', await svc.from('material_requests').insert({
      org_id: ORG_ID, project_id: projectId, work_order_id: wall.id, created_by: pm.id,
      number: `MR-${run}`, needed_by: '2031-01-20', status: 'draft',
    }).select('id').single()).id;

    await pm.signIn(page);

    // A work order by its number, in small letters: the exact number is the first row, and Enter opens it.
    let dialog = await searchPalette(page, first.number.toLowerCase());
    await expect(dialog.getByRole('option').first()).toContainText(first.title);
    await expect(dialog.getByRole('option').first()).toContainText('Work order');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/work-orders/${first.id}$`));
    await expect(page.getByRole('heading', { name: new RegExp(first.title) }).first()).toBeVisible();

    // The title finds the work order and the request made for it.
    dialog = await searchPalette(page, wall.title);
    await expect(dialog.getByRole('option', { name: new RegExp(`Work order.*${wall.number}`) })).toBeVisible();
    await dialog.getByRole('option', { name: new RegExp(`Material request.*MR-${run}`) }).click();
    await expect(page).toHaveURL(new RegExp(`/material-requests/${requestId}$`));
    await expect(page.getByText(`MR-${run}`).first()).toBeVisible();

    // The request by its own number.
    await page.goto('/projects');
    dialog = await searchPalette(page, `MR-${run}`);
    await expect(dialog.getByRole('option').first()).toContainText(`MR-${run}`);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/material-requests/${requestId}$`));
  } finally {
    await cleanupAll(svc, [
      ['material_requests', 'id', requestId ? [requestId] : []],
      ['work_orders', 'id', workOrderIds],
      ['projects', 'id', projectId ? [projectId] : []],
    ]);
    await pm.cleanup();
  }
});
