// @e2e-isolation: self-isolated — owns its project-control-manager login, its project and its 300-line contract; deletes them in finally.
/**
 * #3851 picture 8: the Project Control Manager opens "Edit contract lines" on a project with 300 lines, finds one line from a
 * late page by words of its description, edits its quantity from the row menu, searches again and sees the new value.
 * The database holds the new quantity. The Contract tab draws the same words in its own "Contract lines" table, so every
 * query below stays inside the "Bill of quantities" window and inside the one row.
 */
import { test, expect } from '@playwright/test';
import { cleanupAll, dropProject, need, ok, ORG_ID, ownProject, runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';

test.setTimeout(180_000);

const LINES = 300;
const TARGET = 237;
const code = (n: number) => `LS-${String(n).padStart(4, '0')}`;

test('JOB-3851B the project control manager finds one contract line by words among 300, edits its quantity and sees it again', async ({ page }) => {
  const db = serviceClient('JOB-3851B');
  const run = runId('job3851b');
  const pcm = await roleJobUser(db, 'project_control_manager', run);
  let projectId = '';
  try {
    projectId = await ownProject(db, `${run} project`);
    ok('contract lines', await db.from('boq_items').insert(Array.from({ length: LINES }, (_, i) => ({
      org_id: ORG_ID, project_id: projectId, item_code: code(i + 1),
      description: i + 1 === TARGET ? 'Rare zebra crossing paint' : `Contract work ${i + 1}`, unit: 'm3', quantity: 100, rate: 10,
      // The list is in order of creation, so each line has its own time and the target stays off the first page.
      created_at: new Date(Date.now() - (LINES - i) * 1000).toISOString(),
    }))));
    const quantityOf = async () => Number(
      (need('target line', await db.from('boq_items').select('quantity').eq('project_id', projectId).eq('item_code', code(TARGET)).single()) as unknown as { quantity: number }).quantity,
    );

    await pcm.signIn(page);
    await page.goto(`/projects/${projectId}/contract`);
    await page.getByRole('button', { name: 'Edit lines' }).click();
    const lineWindow = page.getByRole('dialog', { name: 'Bill of quantities' });
    await expect(lineWindow).toBeVisible({ timeout: 60_000 });

    // 300 lines are 6 pages, so the search is there and the target is on none of the first pages.
    const search = lineWindow.getByRole('searchbox', { name: 'Search by item code or description' });
    await expect(search).toBeVisible({ timeout: 60_000 });
    const rowOf = () => lineWindow.getByRole('row').filter({ hasText: code(TARGET) });
    await expect(rowOf()).toHaveCount(0);

    // Find it by words of its description: one match of 300.
    await search.fill('zebra crossing');
    await expect(lineWindow.getByText('1 line matches of 300')).toBeVisible({ timeout: 30_000 });
    await expect(rowOf()).toHaveCount(1);
    await expect(rowOf()).toContainText('Rare zebra crossing paint');
    await expect(rowOf()).toContainText('100 m3');

    // Edit its quantity from the row menu.
    await rowOf().getByRole('button', { name: /actions/i }).click();
    await page.getByRole('menuitem', { name: 'Edit' }).click();
    const form = page.getByRole('dialog', { name: 'Edit bill of quantities line' });
    await expect(form).toBeVisible();
    await form.getByRole('textbox', { name: /^Quantity/ }).fill('175');
    await form.getByRole('button', { name: 'Save line' }).click();
    await expect(form).toBeHidden({ timeout: 30_000 });

    // The database holds the new quantity.
    await expect.poll(quantityOf, { timeout: 30_000 }).toBe(175);

    // Search again from an empty field: the same line, now 175.
    await search.fill('');
    await expect(lineWindow.getByText('1 line matches of 300')).toBeHidden();
    await search.fill(code(TARGET));
    await expect(lineWindow.getByText('1 line matches of 300')).toBeVisible({ timeout: 30_000 });
    await expect(rowOf()).toHaveCount(1);
    await expect(rowOf()).toContainText('175 m3');

    // #3887: the details return the focus to the row, opened by a click on another cell and by the keyboard.
    const details = page.getByRole('dialog', { name: 'Rare zebra crossing paint' });
    for (const open of [() => rowOf().getByText('175 m3').first().click(), () => page.keyboard.press('Enter')]) {
      await open();
      await expect(details).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(details).toBeHidden();
      await expect(page).not.toHaveURL(/open=/); // the address follows the close a moment later
      await expect(rowOf().locator('[data-row-open]')).toBeFocused();
    }
  } finally {
    await cleanupAll(db, [
      ['boq_items', 'project_id', projectId ? [projectId] : []],
    ]);
    if (projectId) await dropProject(db, projectId, []);
    await pcm.cleanup();
  }
});
