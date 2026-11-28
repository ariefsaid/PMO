// @e2e-isolation: self-isolated — owns its engineer login, project, issued work order and catalogue rows; deletes them in finally.
// AC-RR-002/003/004: the engineer prepares a work order from the screens: reads the project's rate catalogue, sets the
// check-in point, and saves the cost plan. Goal oracles: the catalogue rate is visible, the saved point reads back after a
// reload, and the plan figure shows on the order's row.
import { test, expect } from '@playwright/test';
import { cleanupAll, need, ok, ORG_ID, projectWithWorkOrders, runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';

test.setTimeout(150_000);

test('AC-RR-002/003/004 engineer reads the catalogue, sets the check-in point and saves the plan on a work order', async ({ page }) => {
  const admin = serviceClient('JOB-RR-ENG-WO');
  const run = runId('rr-engwo');
  const engineer = await roleJobUser(admin, 'engineer', run);
  let projectId = ''; let woIds: string[] = []; let itemId = ''; let variantId = '';
  try {
    const fx = await projectWithWorkOrders(admin, run, ['Pipe laying']);
    projectId = fx.projectId; woIds = fx.workOrders.map((w) => w.id);
    const wo = fx.workOrders[0];
    // the engineer reads cost only for the work orders they work on: this one names them its responsible person
    ok('responsible person', await admin.from('work_orders').update({ responsible_person_id: engineer.id }).eq('id', wo.id));
    itemId = need('item', await admin.from('rate_catalogue_items').insert({ org_id: ORG_ID, project_id: projectId, item_code: `${run}-RATE`, description: 'Pipe laying rate', unit: 'm' }).select('id').single()).id;
    variantId = need('variant', await admin.from('rate_catalogue_variants').insert({ org_id: ORG_ID, project_id: projectId, name: 'Remote location' }).select('id').single()).id;
    ok('rate', await admin.from('rate_catalogue_rates').insert({ org_id: ORG_ID, item_id: itemId, variant_id: variantId, rate: 120, effective_from: '2026-01-01' }));

    await engineer.signIn(page);

    // read the rate catalogue
    await page.goto(`/projects/${projectId}/contract`);
    await page.getByRole('button', { name: 'Rate catalogue', exact: true }).click();
    const catalogue = page.getByRole('region', { name: 'Rate catalogue' });
    await expect(catalogue.getByRole('rowheader', { name: `${run}-RATE Pipe laying rate` })).toBeVisible({ timeout: 30_000 });
    await expect(catalogue.getByRole('cell', { name: /120/ })).toBeVisible();
    await expect(catalogue.getByRole('button', { name: 'Import', exact: true })).toHaveCount(0);

    // set the check-in point
    await page.goto('/crews?view=roster');
    const area = page.locator('[aria-label="Check-in area"]');
    await area.getByRole('combobox', { name: 'Work order' }).click();
    await page.getByRole('option', { name: new RegExp(wo.number) }).click();
    await area.getByLabel('Latitude').fill('-6.2');
    await area.getByLabel('Longitude').fill('106.8');
    await area.getByLabel('Radius (metres)').fill('150');
    await area.getByRole('button', { name: 'Save area' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Area saved' })).toBeVisible({ timeout: 20_000 });
    const saved = need('area', await admin.from('work_orders').select('area_lat, area_lng, area_radius_m').eq('id', wo.id).single());
    expect([saved.area_lat, saved.area_lng, saved.area_radius_m]).toEqual([-6.2, 106.8, 150]);

    // save the plan
    await page.goto(`/projects/${projectId}/orders`);
    const row = page.getByTestId(`wo-pva-row-${wo.id}`);
    await expect(row).toBeVisible({ timeout: 30_000 });
    await row.getByRole('button', { name: /^plan$/i }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel(/^direct budget/i).fill('750');
    await dialog.getByRole('button', { name: /save plan/i }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 20_000 });
    await expect(row.getByTestId('wo-pva-plan-direct')).toHaveText('$750');
  } finally {
    await cleanupAll(admin, [
      ['work_order_plan_lines', 'work_order_id', woIds],
      ['rate_catalogue_rates', 'item_id', itemId ? [itemId] : []],
      ['rate_catalogue_items', 'id', itemId ? [itemId] : []],
      ['rate_catalogue_variants', 'id', variantId ? [variantId] : []],
      ['work_orders', 'id', woIds],
      ['projects', 'id', projectId ? [projectId] : []],
    ]);
    await engineer.cleanup();
  }
});
