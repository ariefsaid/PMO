// @e2e-isolation: self-isolated — creates one uniquely named project with three tasks, all deleted in afterEach; no seed row is touched.
/** QA PMO-013 — a project manager opens a project row in the Projects list, sees the second-level subtask and opens it. */
import { test, expect } from '@playwright/test';
import { signIn, waitForFonts } from './helpers';
import { serviceClient, need, ok, uniq } from './support/jobFixtures';

const admin = serviceClient('JOB-QA13');
const run = uniq();
const name = `Tree project ${run}`;
let projectId = '';

test.beforeEach(async () => {
  const pm = need('manager', await admin.from('profiles').select('id, org_id').eq('email', 'pm@acme.test').single());
  projectId = need('project', await admin.from('projects').insert({ org_id: pm.org_id, name, code: `T13${run}`.slice(0, 12), status: 'Ongoing Project', project_manager_id: pm.id }).select('id').single()).id;
  let parent: string | null = null;
  for (const level of ['Civil works', 'Piling', 'Pile A']) {
    parent = need(level, await admin.from('tasks').insert({ org_id: pm.org_id, project_id: projectId, name: `${level} ${run}`, status: 'To Do', parent_task_id: parent }).select('id').single()).id;
  }
});

test.afterEach(async () => {
  ok('task cleanup', await admin.from('tasks').delete().eq('project_id', projectId));
  ok('project cleanup', await admin.from('projects').delete().eq('id', projectId));
});

test('JOB-QA13 a project manager reads the task tree in the project list and opens a subtask', async ({ page }) => {
  await signIn(page, 'pm@acme.test');
  await page.goto(`/projects?q=${encodeURIComponent(run)}`);
  const show = page.getByRole('button', { name: `Show tasks of ${name}` });
  await expect(show).toBeVisible({ timeout: 20_000 });
  // Opening a row leaves the list's own columns as they were.
  const widths = () => page.locator('thead th[data-col-key]').evaluateAll((cells) => cells.map((cell) => Math.round(cell.getBoundingClientRect().width)));
  await waitForFonts(page);
  // The list drops the spent and progress columns when their figures arrive empty, so measure after that.
  await expect(page.getByTestId('projects-table-container').getByLabel('Loading…')).toHaveCount(0, { timeout: 20_000 });
  const before = await widths();
  await show.click();
  const panel = page.getByRole('region', { name: `Tasks of ${name}` });
  await expect(panel.getByText('3 tasks', { exact: true })).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(300);
  expect(await widths()).toEqual(before);
  await panel.getByRole('link', { name: `Pile A ${run}` }).click();
  await expect(page).toHaveURL(new RegExp(`/projects/${projectId}/tasks\\?open=`));
  await expect(page.getByRole('dialog').getByText(`Pile A ${run}`).first()).toBeVisible({ timeout: 20_000 });
});
