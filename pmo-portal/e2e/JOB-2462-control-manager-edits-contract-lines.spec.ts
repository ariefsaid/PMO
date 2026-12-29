// @e2e-isolation: self-isolated — owns its project-control-manager login, its project and its contract lines; deletes them in finally.
/**
 * #2462: the Project Control Manager reads every column of the contract lines without scrolling sideways on a computer,
 * then adds a line on a phone from the foot of the drawer, which stays in reach after the last card.
 */
import { test, expect } from '@playwright/test';
import { waitForFonts } from './helpers';
import { cleanupAll, dropProject, need, ok, ORG_ID, ownProject, runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';

test.setTimeout(180_000);

const LINES = 12;
const code = (n: number) => `FT-${String(n).padStart(4, '0')}`;
const HEADERS = ['Item', 'Contract', 'Rate (USD)', 'Ordered', 'Not yet ordered', 'Accepted (BAST)', 'Assessed', 'Earned', 'Claimed', 'Left to claim'];

test('JOB-2462 the project control manager sees every contract column on a computer and adds a line on a phone', async ({ page }) => {
  const db = serviceClient('JOB-2462');
  const run = runId('job2462');
  const pcm = await roleJobUser(db, 'project_control_manager', run);
  let projectId = '';
  try {
    projectId = await ownProject(db, `${run} project`);
    ok('contract lines', await db.from('boq_items').insert(Array.from({ length: LINES }, (_, i) => ({
      org_id: ORG_ID, project_id: projectId, item_code: code(i + 1),
      description: `Reinforced concrete works for section ${i + 1}`, unit: 'm3', quantity: 12_500.5, rate: 1_250_000,
    }))));

    await pcm.signIn(page);
    const openLines = async () => {
      await page.goto(`/projects/${projectId}/contract`);
      await page.getByRole('button', { name: 'Edit lines' }).click();
      const drawer = page.getByRole('dialog', { name: 'Bill of quantities' });
      await expect(drawer).toBeVisible({ timeout: 60_000 });
      await waitForFonts(page);
      return drawer;
    };

    // On a computer the whole table is in view: nothing to scroll sideways, and every header is inside the scroll region.
    for (const size of [{ width: 1440, height: 900 }, { width: 1280, height: 800 }]) {
      await page.setViewportSize(size);
      const drawer = await openLines();
      const region = drawer.getByTestId('dt-table-branch');
      await expect(region.getByRole('row').filter({ hasText: code(1) })).toBeVisible({ timeout: 60_000 });
      for (const name of HEADERS) {
        await expect(region.getByRole('columnheader', { name, exact: true }), `${name} at ${size.width}`).toBeInViewport({ ratio: 1 });
      }
      await expect.poll(() => region.evaluate((el) => el.scrollWidth - el.clientWidth), { message: `sideways scroll at ${size.width}` }).toBeLessThanOrEqual(0);
    }

    // On a phone the lines are cards and the page does not move sideways.
    await page.setViewportSize({ width: 390, height: 844 });
    const drawer = await openLines();
    const cards = drawer.getByTestId('dt-card-branch').getByRole('listitem');
    await expect(cards.filter({ hasText: code(1) })).toBeVisible({ timeout: 60_000 });
    await expect(drawer.getByTestId('dt-table-branch')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

    // After the last card, Add line is still in reach.
    await cards.filter({ hasText: code(LINES) }).scrollIntoViewIfNeeded();
    const add = drawer.getByRole('button', { name: 'Add line', exact: true });
    await expect(add).toBeInViewport({ ratio: 1 });
    expect((await add.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    await add.click();

    // The line form opens, and the new line is saved on the contract.
    const form = page.getByRole('dialog', { name: 'Add a bill of quantities line' });
    await expect(form).toBeVisible({ timeout: 30_000 });
    await form.getByLabel(/^Item code/).fill('FT-NEW');
    await form.getByLabel(/^Description/).fill('Site drainage');
    await form.getByLabel(/^Unit/).fill('m');
    await form.getByLabel(/^Quantity/).fill('40');
    await form.getByLabel(/^Rate/).fill('25');
    await form.getByRole('button', { name: 'Save line' }).click();
    await expect(form).toBeHidden({ timeout: 30_000 });
    const saved = need('new line', await db.from('boq_items').select('description, unit, quantity, rate')
      .eq('project_id', projectId).eq('item_code', 'FT-NEW').single()) as unknown as { description: string; unit: string; quantity: number; rate: number };
    expect({ ...saved, quantity: Number(saved.quantity), rate: Number(saved.rate) }).toEqual({ description: 'Site drainage', unit: 'm', quantity: 40, rate: 25 });
    await expect(cards.filter({ hasText: 'FT-NEW' })).toHaveCount(1, { timeout: 30_000 });
  } finally {
    await cleanupAll(db, [
      ['boq_items', 'project_id', projectId ? [projectId] : []],
    ]);
    if (projectId) await dropProject(db, projectId, []);
    await pcm.cleanup();
  }
});
