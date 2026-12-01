// @e2e-isolation: self-isolated — creates its own project, work order, tasks, and disposable engineer login, deleting all created rows in finally.
/**
 * JOB-3281 — Task page (`/tasks/:id`):
 * An engineer opens a task from a filtered My Tasks queue into the drawer, clicks
 * "Open full page", verifies the full data-driven breadcrumb trail and body, and
 * goes Back to the list with filters kept.
 */
import { test, expect } from '@playwright/test';
import { serviceClient, dropProject, ok, uniq, ORG_ID, need, runId } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';
import { seedWorkOrder } from './support/crewJourney';

test.setTimeout(150_000);

const db = serviceClient('JOB-3281');
let projectId = '';
let engineer: Awaited<ReturnType<typeof roleJobUser>> | undefined;

test.afterEach(async () => {
  if (projectId) await dropProject(db, projectId, ['task_dependencies', 'tasks', 'work_orders']);
  await engineer?.cleanup();
  projectId = '';
  engineer = undefined;
});

test('JOB-3281 engineer opens task from filtered My Tasks, opens full page with trail, and goes Back with filters kept', async ({ page }) => {
  const sfx = uniq();
  const must: typeof need = need;
  engineer = await roleJobUser(db, 'site_supervisor', runId('3281'));
  const wo = await seedWorkOrder(db, 'JOB-3281', `E2E-3281-${sfx}`, 'Harbour');
  projectId = wo.projectId;

  const woRow = must(
    'work order row',
    await db.from('work_orders').select('id, wo_number, title').eq('id', wo.workOrderId).single(),
  );
  const projectRow = must(
    'project row',
    await db.from('projects').select('id, name').eq('id', wo.projectId).single(),
  );

  const mainTaskName = `Inspect manifold ${sfx}`;
  const depTaskName = `Pour concrete ${sfx}`;
  const subTaskName = `Tighten bolts ${sfx}`;
  const otherTaskName = `Unfiltered side task ${sfx}`;

  const mainTask = must(
    'main task',
    await db
      .from('tasks')
      .insert({
        org_id: ORG_ID,
        project_id: wo.projectId,
        work_order_id: wo.workOrderId,
        name: mainTaskName,
        description: 'Inspect bolts and torque.',
        status: 'In Progress',
        assignee_id: engineer.id,
      })
      .select('id')
      .single(),
  );
  const depTask = must(
    'dep task',
    await db
      .from('tasks')
      .insert({
        org_id: ORG_ID,
        project_id: wo.projectId,
        name: depTaskName,
        status: 'To Do',
        assignee_id: engineer.id,
      })
      .select('id')
      .single(),
  );
  const subTask = must(
    'sub task',
    await db
      .from('tasks')
      .insert({
        org_id: ORG_ID,
        project_id: wo.projectId,
        parent_task_id: mainTask.id,
        name: subTaskName,
        status: 'To Do',
        assignee_id: engineer.id,
      })
      .select('id')
      .single(),
  );
  must(
    'other task',
    await db
      .from('tasks')
      .insert({
        org_id: ORG_ID,
        project_id: wo.projectId,
        name: otherTaskName,
        status: 'To Do',
        assignee_id: engineer.id,
      })
      .select('id')
      .single(),
  );
  ok(
    'dependency',
    await db.from('task_dependencies').insert({
      org_id: ORG_ID,
      task_id: mainTask.id,
      depends_on_id: depTask.id,
    }),
  );

  await engineer.signIn(page);
  await page.goto(`/my-tasks?q=${encodeURIComponent(`manifold ${sfx}`)}&wo=${encodeURIComponent(wo.workOrderId)}`);

  await expect(page.getByRole('link', { name: mainTaskName })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(otherTaskName)).toHaveCount(0);

  await page.getByRole('link', { name: mainTaskName }).click();
  await expect(page).toHaveURL(new RegExp(`open=${mainTask.id}`));

  const drawer = page.getByRole('dialog', { name: mainTaskName });
  await expect(drawer).toBeVisible({ timeout: 15_000 });
  await drawer.getByRole('link', { name: 'Open full page' }).click();

  await expect(page).toHaveURL(new RegExp(`/tasks/${mainTask.id}$`));
  await expect(page.getByRole('heading', { level: 1, name: mainTaskName })).toBeVisible({ timeout: 15_000 });

  const breadcrumb = page.getByRole('navigation', { name: 'Breadcrumb' });
  const spkLabel = woRow.wo_number ?? woRow.title;
  await expect(breadcrumb.getByRole('link', { name: 'Projects', exact: true })).toHaveAttribute('href', '/projects');
  await expect(breadcrumb.getByRole('link', { name: projectRow.name, exact: true })).toHaveAttribute('href', `/projects/${projectRow.id}`);
  await expect(breadcrumb.getByRole('link', { name: spkLabel, exact: true })).toHaveAttribute('href', `/work-orders/${woRow.id}`);
  await expect(breadcrumb.getByRole('link', { name: 'Tasks', exact: true })).toHaveAttribute('href', `/work-orders/${woRow.id}/tasks`);

  await expect(page.getByRole('link', { name: depTaskName })).toHaveAttribute('href', `/tasks/${depTask.id}`);
  await expect(page.getByRole('link', { name: subTaskName })).toHaveAttribute('href', `/tasks/${subTask.id}`);

  // Browser Back returns to My Tasks with query and work-order filters kept
  await page.goBack();
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/my-tasks.*q=manifold`));
  await expect(page).toHaveURL(new RegExp(`wo=${wo.workOrderId}`));
  await expect(page.getByRole('link', { name: mainTaskName })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(otherTaskName)).toHaveCount(0);
});
