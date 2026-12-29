// @e2e-isolation: self-isolated — owns a project and its work order, removed in finally.
// JOB-E09-6: a project manager finds a work order on a phone and opens its remaining figures.
import { test, expect } from '@playwright/test';
import { signIn, waitForFonts } from './helpers';
import { cleanupAll, ok, ORG_ID, ownProject, PM_ID, runId, serviceClient } from './support/jobFixtures';

test('JOB-E09-6 a project manager finds a work order and opens its figures on a phone', async ({ page }) => {
  const admin = serviceClient('JOB-E09-6');
  const suffix = runId('E09phone');
  const projectId = await ownProject(admin, suffix, PM_ID);
  try {
    ok('phone order', await admin.from('work_orders').insert({
      org_id: ORG_ID, project_id: projectId, title: `Phone journey ${suffix}`,
      status: 'Issued', wo_number: `WO-${suffix}`, issued_at: new Date().toISOString(),
      order_value: 1000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD',
    }));
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, 'pm@acme.test', { goto: '/work-orders' });
    await waitForFonts(page);
    await page.getByRole('searchbox', { name: 'Search by number, title or project' }).fill(suffix);
    const controls = page.getByTestId('work-orders-phone-controls');
    const filter = controls.getByRole('button', { name: 'Filters' });
    const sort = controls.getByRole('combobox', { name: 'Sort work orders' });
    const options = controls.getByRole('button', { name: /Options/ });
    const boxes = await Promise.all([filter.boundingBox(), sort.boundingBox(), options.boundingBox()]);
    expect(boxes.every(Boolean)).toBeTruthy();
    expect(Math.max(...boxes.map((box) => box!.y)) - Math.min(...boxes.map((box) => box!.y))).toBeLessThan(4);
    await filter.click();
    await expect(page.getByRole('button', { name: 'Add filter' })).toBeVisible();
    await filter.click();
    await sort.selectOption('end:asc');
    const card = page.getByTestId('dt-card-branch').getByRole('listitem').filter({ hasText: suffix });
    await expect(card).toHaveCount(1);
    // #2061: the card is two lines, title and status, then number and order value. This order has no lines,
    // so it has no progress yet and the card leaves that out.
    await expect(card.locator('dt')).toHaveText(['Work order', 'Order value']);
    const [first, second] = await Promise.all(['1', '2'].map((line) => card.locator(`[data-card-line="${line}"]`).boundingBox()));
    expect(second!.y).toBeGreaterThanOrEqual(first!.y + first!.height);
    expect((await card.boundingBox())!.height).toBeLessThan(110);
    const cardBox = await card.boundingBox();
    const stripBox = await page.getByTestId('work-orders-tile-late').boundingBox();
    expect(stripBox!.y).toBeGreaterThan(cardBox!.y + cardBox!.height);
    // The whole card opens the order, not only its title.
    await page.mouse.click(second!.x + second!.width / 2, (await card.locator('[data-card-line="2"]').boundingBox())!.y + second!.height / 2);
    const drawer = page.getByRole('dialog');
    await expect(drawer).toContainText('Budget variance');
    for (const label of ['Progress', 'Billed', 'Still missing', 'End', 'Direct cost']) await expect(drawer).toContainText(label);
    await expect(drawer.getByRole('link', { name: 'Open full page' })).toBeVisible();
  } finally {
    await cleanupAll(admin, [['work_orders', 'project_id', [projectId]], ['projects', 'id', [projectId]]]);
  }
});
