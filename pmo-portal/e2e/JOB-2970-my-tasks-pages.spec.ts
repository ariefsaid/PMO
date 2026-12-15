// @e2e-isolation: self-isolated — owns its project, tasks and disposable site supervisor.
import { test, expect } from '@playwright/test';
import { serviceClient, dropProject, need, ORG_ID, runId, uniq } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';
import { seedWorkOrder } from './support/crewJourney';

test.setTimeout(150_000);

const db = serviceClient('JOB-2970');
let projectId = '';
let supervisor: Awaited<ReturnType<typeof roleJobUser>> | undefined;

test.afterEach(async () => {
  if (projectId) await dropProject(db, projectId, ['tasks', 'work_orders']);
  await supervisor?.cleanup();
  projectId = '';
  supervisor = undefined;
});

test('site supervisor can open and reload the second page of assigned tasks', async ({ page }) => {
  const suffix = uniq();
  supervisor = await roleJobUser(db, 'site_supervisor', runId('2970'));
  const wo = await seedWorkOrder(db, 'JOB-2970', `E2E-2970-${suffix}`, 'Paging');
  projectId = wo.projectId;
  const taskRows = Array.from({ length: 51 }, (_, i) => ({
    org_id: ORG_ID,
    project_id: projectId,
    name: `Paging task ${String(i + 1).padStart(2, '0')} ${suffix}`,
    status: 'To Do' as const,
    assignee_id: supervisor!.id,
    end_date: `2030-01-${String(Math.floor(i / 2) + 1).padStart(2, '0')}`,
  }));
  need('tasks', await db.from('tasks').insert(taskRows).select('id'));

  await supervisor.signIn(page);
  await page.goto('/my-tasks');
  await expect(page.getByRole('link', { name: taskRows[0].name })).toBeVisible();
  await expect(page.getByText('Showing 1 to 50 of 51')).toBeVisible();
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page).toHaveURL(/page=2/);
  await expect(page.getByRole('link', { name: taskRows[50].name })).toBeVisible();
  await expect(page.getByText('Showing 51 to 51 of 51')).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(/page=2/);
  await expect(page.getByRole('link', { name: taskRows[50].name })).toBeVisible();
});
