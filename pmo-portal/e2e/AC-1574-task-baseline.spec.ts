// @e2e-isolation: self-isolated — each test creates its own project and uniquely named tasks and deletes them at the end; nothing else is touched.
import { test, expect, type Page } from '@playwright/test';
import { login, pinEnglishLocale } from './helpers';
import { seedSession } from './support/seedSession';
import { serviceClient, projectWithWorkOrders, cleanupAll, need } from './support/jobFixtures';

/**
 * AC-1574  A Project Manager saves the plan of a project, a task slips, and the timeline says by how much.
 *
 *   PM: sets the baseline in the Timeline view, moves the task's dates seven days later in the edit form and types a
 *   percent. The Vs baseline column says "+7 d", the bar keeps its planned band and Complete shows the percent.
 *   An Engineer sees the same comparison and is offered no Baseline menu.
 */

test.setTimeout(180_000);

const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10); // e2e-org-day: allow — plain task dates near today, so the bar is on screen; the test compares only the days between them
let projectId = '';
let name = '';
let taskIds: string[] = [];

test.beforeEach(async () => {
  name = `E2E-Baseline-${crypto.randomUUID()}`;
  projectId = (await projectWithWorkOrders(serviceClient('Baseline fixture'), name, [])).projectId;
  const pm = await seedSession('pm@acme.test');
  const rows = [
    { project_id: projectId, name: `${name} dated`, status: 'In Progress' as const, start_date: iso(0), end_date: iso(3) },
    { project_id: projectId, name: `${name} undated`, status: 'To Do' as const, start_date: null, end_date: null },
  ];
  taskIds = [];
  for (const row of rows) taskIds.push(need('task', await pm.from('tasks').insert(row).select('id').single()).id);
});

test.afterEach(async () => {
  await cleanupAll(serviceClient('Baseline cleanup'), [['tasks', 'id', taskIds], ['projects', 'id', [projectId]]]);
});

async function openTimeline(page: Page) {
  await page.goto(`/projects/${projectId}/tasks?view=timeline`);
  await expect(page.getByRole('figure')).toBeVisible({ timeout: 30_000 });
}
const row = (page: Page) => page.locator('[data-slot="gantt-row-group"]').filter({ hasText: `${name} dated` });

test('AC-1574: a Project Manager sets the baseline, a task slips a week, and the timeline shows it', async ({ page }) => {
  await pinEnglishLocale(page);
  await login(page, 'pm@acme.test');
  await openTimeline(page);
  const toggle = page.getByRole('switch', { name: 'Show baseline' });
  await expect(toggle).toBeDisabled();

  await page.getByRole('button', { name: 'Baseline', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Set baseline…' }).click();
  const dialog = page.getByRole('dialog', { name: `Set baseline for ${name} project?` });
  await expect(dialog).toContainText('This saves the start and end of 1 task as the plan.');
  await expect(dialog).toContainText('1 task has no dates and is left out.');
  await dialog.getByRole('button', { name: 'Set baseline' }).click();
  await expect(dialog).toBeHidden();
  await expect(toggle).toBeChecked();
  await expect(row(page).locator('[data-column="variance"]')).toHaveText('On time');
  await expect(page.getByTestId('gantt-plan-band')).toHaveCount(1);

  // The task slips: the current dates and the percent change in the edit form, the plan has no field there.
  await page.goto(`/tasks/${taskIds[0]}`);
  await page.getByRole('button', { name: 'Edit', exact: true }).click({ timeout: 15_000 });
  const form = page.getByRole('dialog');
  await form.getByLabel('Percent complete').fill('40');
  await expect(form.getByLabel(/baseline/i)).toHaveCount(0);
  await form.getByRole('button', { name: 'Save task' }).click();
  await expect(form).toBeHidden();
  const pm = await seedSession('pm@acme.test');
  need('slip', await pm.from('tasks').update({ start_date: iso(7), end_date: iso(10) }).eq('id', taskIds[0]).select('id').single());

  await openTimeline(page);
  await expect(row(page).locator('[data-column="variance"]')).toHaveText('+7 d');
  await expect(row(page).locator('[data-column="complete"]')).toHaveText('40%');
  // GOAL ORACLE: the plan in the database is still the first one.
  expect(need('plan', await pm.from('tasks').select('baseline_start,baseline_end,percent_complete').eq('id', taskIds[0]).single()))
    .toEqual({ baseline_start: iso(0), baseline_end: iso(3), percent_complete: 40 });
});

test('AC-1574: an Engineer sees the baseline and is not offered the menu', async ({ page }) => {
  const pm = await seedSession('pm@acme.test');
  need('baseline', await pm.rpc('set_project_baseline', { p_project: projectId }));
  await pinEnglishLocale(page);
  await login(page, 'engineer@acme.test');
  // An Engineer starts on their own tasks, and none here is theirs.
  await page.goto(`/projects/${projectId}/tasks?view=timeline`);
  await page.getByRole('group', { name: 'Task scope' }).getByRole('button', { name: 'All' }).click();
  await expect(page.getByRole('figure')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('switch', { name: 'Show baseline' })).toBeChecked();
  await expect(row(page).locator('[data-column="variance"]')).toHaveText('On time');
  await expect(page.getByRole('button', { name: 'Baseline', exact: true })).toHaveCount(0);
});
