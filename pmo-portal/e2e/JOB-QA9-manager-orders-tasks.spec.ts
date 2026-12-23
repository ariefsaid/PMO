// @e2e-isolation: self-isolated — owns a project and its tasks (unique names), deleted in afterEach; no seed row is touched.
/** QA PMO-009 — a project manager puts the project's tasks in their own order: moves a task up in the list, finds the
 *  same order after a reload and on the board, and cannot move the first task further up. */
import { test, expect } from '@playwright/test';
import { signIn } from './helpers';
import { serviceClient, ownProject, dropProject, ok, uniq, ORG_ID, PM_ID } from './support/jobFixtures';

const admin = serviceClient('JOB-QA9');
let projectId = '';
test.beforeEach(async () => { projectId = await ownProject(admin, `JOB-QA9 project ${uniq()}`, PM_ID); });
test.afterEach(async () => { await dropProject(admin, projectId, ['tasks']); });

test('JOB-QA9 a project manager moves a task up and the order stays, in the list and on the board', async ({ page }) => {
  const run = uniq();
  // Due dates give the starting order: survey, dig, pour.
  const [survey, dig, pour] = ['Survey', 'Dig', 'Pour'].map((name) => `${name} ${run}`);
  ok('tasks', await admin.from('tasks').insert([survey, dig, pour].map((name, i) => ({
    org_id: ORG_ID, project_id: projectId, name, status: 'To Do', end_date: `2027-01-0${i + 1}`,
  }))));
  const names = page.getByRole('button', { name: new RegExp(`^Open task .* ${run}$`) });
  const order = (list: string[]) => expect(names).toHaveText(list.map((name) => new RegExp(name)), { timeout: 20_000 });

  await signIn(page, 'pm@acme.test');
  await page.goto(`/projects/${projectId}/tasks`);
  await order([survey, dig, pour]);

  const menuOf = async (index: number) => { await page.getByRole('button', { name: 'Row actions' }).nth(index).click(); };
  await menuOf(2);
  await page.getByRole('menuitem', { name: 'Move up' }).click();
  await order([survey, pour, dig]);

  await page.reload();
  await order([survey, pour, dig]);
  await menuOf(0);
  await expect(page.getByRole('menuitem', { name: 'Move up' })).toBeDisabled();
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Board' }).click();
  await expect(page.getByTestId('task-col-To Do')).toBeVisible();
  await order([survey, pour, dig]);
});
