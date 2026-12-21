// @e2e-isolation: self-isolated — owns its Admin login and one on-demand task template (no automatic trigger, so no other journey's work order or project gets its tasks); both deleted in finally.
/** JOB-TT1 (#3194, AC-TTPL-001) — an Admin defines a reusable group of tasks for a work order: three tasks, a subtask, an
 *  order between two of them, one owned by the work order's responsible person and one by the planner role, timed from the
 *  work order's start. It is listed in Task templates and reopens the same. */
import { test, expect, type Locator, type Page } from '@playwright/test';
import { ok, runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';

test.setTimeout(180_000);

async function startsAfter(page: Page, dialog: Locator, line: number, other: string) {
  await dialog.getByRole('button', { name: /starts after/i }).nth(line - 1).click();
  await page.getByRole('menuitemcheckbox', { name: new RegExp(other) }).click();
  await page.keyboard.press('Escape');
}

test('AC-TTPL-001 an Admin saves a work-order task template and it reopens the same', async ({ page }) => {
  const db = serviceClient('JOB-TT1');
  const run = runId('tt1');
  const name = `${run} mobilisation`;
  const admin = await roleJobUser(db, 'administrator', run, 'Admin');
  try {
    await admin.signIn(page);
    await page.goto('/administration/task-templates');
    await page.getByRole('button', { name: 'New template' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'New task template' });
    await dialog.getByLabel(/^Name/).fill(name);
    await dialog.getByLabel('About').selectOption('work_order');
    await dialog.getByLabel('Task 1', { exact: true }).fill('Mobilise crew');
    await dialog.getByRole('button', { name: 'Add a task' }).click();
    await dialog.getByLabel('Task 2', { exact: true }).fill('Site permit');
    await dialog.getByRole('button', { name: 'Add a task' }).click();
    await dialog.getByLabel('Task 3', { exact: true }).fill('First coat');
    // Task 2 is a subtask of task 1; task 3 starts after task 1.
    await dialog.getByLabel('Subtask of').nth(1).selectOption({ label: '1. Mobilise crew' });
    await startsAfter(page, dialog, 3, 'Mobilise crew');
    // Owners: the work order's responsible person, and the planner role.
    await dialog.getByLabel('Owner').nth(0).selectOption({ label: 'Responsible person' });
    await dialog.getByLabel('Owner').nth(1).selectOption({ label: 'Planner' });
    // Task 1 is timed from the work order's start: starts that day, takes 2 days.
    await dialog.getByLabel('Dates from').nth(0).selectOption({ label: 'Start date' });
    await dialog.getByLabel('Takes (days)').fill('2');
    await dialog.getByRole('button', { name: 'Apply change' }).click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });

    const row = page.getByRole('row').filter({ hasText: name });
    await expect(row).toHaveCount(0);
    await page.getByRole('button', { name: 'Save changes', exact: true }).click();
    await expect(row).toContainText('Work order', { timeout: 15_000 });
    await expect(row).toContainText('3');

    await row.getByRole('button', { name }).click();
    const edit = page.getByRole('dialog', { name: 'Edit task template' });
    await expect(edit.getByLabel(/^Name/)).toHaveValue(name, { timeout: 15_000 });
    await expect(edit.getByLabel('Task 1', { exact: true })).toHaveValue('Mobilise crew');
    await expect(edit.getByLabel('Task 2', { exact: true })).toHaveValue('Site permit');
    await expect(edit.getByLabel('Task 3', { exact: true })).toHaveValue('First coat');
    await expect(edit.getByLabel('Owner').nth(0)).toHaveValue('field:responsible_person');
    await expect(edit.getByLabel('Owner').nth(1)).toHaveValue('role:planner');
    await expect(edit.getByLabel('Dates from').nth(0)).toHaveValue('start');
    await expect(edit.getByLabel('Takes (days)')).toHaveValue('2');
    await expect(edit.getByRole('button', { name: 'Starts after task 1' })).toBeVisible();
    // The subtask's parent survives: task 1 has a subtask, so only tasks 2 and 3 show a parent choice.
    await expect(edit.getByLabel('Subtask of')).toHaveCount(2);
  } finally {
    ok('template cleanup', await db.from('task_templates').delete().eq('name', name));
    await admin.cleanup();
  }
});
