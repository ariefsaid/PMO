// @e2e-isolation: self-isolated — owns its project, tasks and disposable engineer.
import { test, expect } from '@playwright/test';
import { serviceClient, dropProject, need, ORG_ID, runId, uniq } from './support/jobFixtures';
import { inDays } from './support/jobJourney';
import { roleJobUser } from './support/roleJobUser';
import { seedWorkOrder } from './support/crewJourney';

test.setTimeout(150_000);

const db = serviceClient('JOB-2970');
let projectId = '';
let engineer: Awaited<ReturnType<typeof roleJobUser>> | undefined;

test.afterEach(async () => {
  if (projectId) await dropProject(db, projectId, ['tasks', 'work_orders']);
  await engineer?.cleanup();
  projectId = '';
  engineer = undefined;
});

test('engineer sees the same late count at home and in My Tasks, and opens the first late task from home', async ({ page }) => {
  const suffix = uniq();
  engineer = await roleJobUser(db, 'engineer', runId('2970h'));
  projectId = (await seedWorkOrder(db, 'JOB-2970', `E2E-2970H-${suffix}`, 'Home')).projectId;
  const task = (name: string, end_date: string | null, status: 'To Do' | 'Done' = 'To Do') =>
    ({ org_id: ORG_ID, project_id: projectId, name: `${name} ${suffix}`, status, assignee_id: engineer!.id, end_date });
  need('tasks', await db.from('tasks').insert([
    task('Oldest late', inDays(-60)),
    // Seven late tasks: more than the home draws, so its count cannot come from its rows.
    ...Array.from({ length: 6 }, (_, i) => task(`Late ${i + 1}`, inDays(-10 - i))),
    task('Due today', inDays(0)),
    task('No date', null),
    task('Finished long ago', inDays(-90), 'Done'),
  ]).select('id'));
  const oldest = `Oldest late ${suffix}`;

  const taskReads: string[] = [];
  page.on('request', (request) => { if (/\/rpc\/my_(home_tasks|tasks_page)/.test(request.url())) taskReads.push(request.url()); });
  await engineer.signIn(page);

  const card = page.getByTestId('engineer-tasks');
  await expect(card.getByTestId('engineer-tasks-overdue')).toHaveText('7 overdue');
  await expect(card.getByTestId('engineer-tasks-due-today')).toHaveText('1 due today');
  await expect(card.getByText(`Finished long ago ${suffix}`)).toHaveCount(0);
  expect(taskReads.filter((url) => url.includes('my_home_tasks'))).toHaveLength(1);
  expect(taskReads.filter((url) => url.includes('my_tasks_page'))).toHaveLength(0);

  await card.getByTestId('engineer-tasks-overdue').click();
  await expect(page).toHaveURL(/\/my-tasks/);
  await expect(page.getByTestId('my-tasks-overdue-count')).toHaveText('7 Overdue');

  await page.goto('/');
  const firstLate = card.getByRole('listitem').first().getByRole('link');
  await expect(firstLate).toContainText(oldest);
  await firstLate.click();
  await expect(page).toHaveURL(new RegExp(`/projects/${projectId}/tasks\\?open=`));
  await expect(page.getByRole('dialog').getByText(oldest).first()).toBeVisible({ timeout: 20_000 }); // the drawer is its own chunk, compiled on first use
});
