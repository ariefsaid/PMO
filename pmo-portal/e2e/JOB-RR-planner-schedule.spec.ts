// @e2e-isolation: self-isolated — owns its role user, project, work order, tasks and dependencies.
import { test, expect } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { need, ok, ORG_ID, runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';

type Planner = Awaited<ReturnType<typeof roleJobUser>>;
interface PlannerWork { db: SupabaseClient; run: string; planner: Planner; project: string; order: string }

/** Give `job` a planner and a project with one Draft work order, then remove all of it. */
async function withPlannerWork(job: (work: PlannerWork) => Promise<void>) {
  const db = serviceClient('JOB-RR-planner');
  const run = runId('rr-planner');
  const planner = await roleJobUser(db, 'planner', run);
  let project = ''; let order = '';
  try {
    project = need('project', await db.from('projects').insert({ org_id: ORG_ID, name: `${run} project`, status: 'Ongoing Project', currency: 'USD' }).select('id').single()).id;
    order = need('order', await db.from('work_orders').insert({ org_id: ORG_ID, project_id: project, title: `${run} order`, status: 'Draft', order_value: 0, tax_treatment: 'exclusive', tax_amount: 0 }).select('id').single()).id;
    await job({ db, run, planner, project, order });
  } finally {
    if (project) ok('tasks cleanup', await db.from('tasks').delete().eq('project_id', project));
    if (order) ok('order cleanup', await db.from('work_orders').delete().eq('id', order));
    if (project) ok('project cleanup', await db.from('projects').delete().eq('id', project));
    await planner.cleanup();
  }
}

/** Tasks the planner already linked to the order; the first journey proves that link through the form. */
async function linkedTasks({ db, run, planner, project, order }: PlannerWork, suffixes: string[]) {
  ok('linked tasks', await db.from('tasks').insert(suffixes.map((suffix) => ({
    org_id: ORG_ID, project_id: project, work_order_id: order, name: `${run} ${suffix}`, status: 'To Do', created_by: planner.id,
  }))));
}

test('AC-RR-006 planner links new tasks to a Draft order and its checks list stays empty', async ({ page }) => {
  await withPlannerWork(async ({ db, run, planner, project, order }) => {
    await planner.signIn(page);
    await page.goto(`/projects/${project}/tasks`);
    for (const suffix of ['first', 'second']) {
      await page.getByRole('button', { name: /new task/i }).first().click();
      const dialog = page.getByRole('dialog', { name: /new task/i });
      await dialog.getByLabel(/task name/i).fill(`${run} ${suffix}`);
      await dialog.getByRole('combobox', { name: /work order/i }).click();
      await page.getByRole('option', { name: `${run} order` }).click();
      await dialog.getByRole('button', { name: /create task/i }).click();
      await expect(dialog).toBeHidden();
    }
    await page.getByTestId('tasks-toolbar-row').getByRole('button', { name: /^All\s*\d*$/ }).click();
    for (const suffix of ['first', 'second']) await expect(page.getByRole('button', { name: `Open task ${run} ${suffix}` })).toBeVisible();
    expect(need('linked readback', await db.from('tasks').select('name, work_order_id').eq('project_id', project).order('name'))).toEqual([
      { name: `${run} first`, work_order_id: order },
      { name: `${run} second`, work_order_id: order },
    ]);

    // #3847: the planner's two work tasks are not checks, so the Draft's checks list stays empty.
    await page.goto(`/work-orders/${order}`);
    const checks = page.getByTestId('wo-checks');
    await expect(checks.getByText('No checks yet.')).toBeVisible({ timeout: 20_000 });
    await expect(checks).not.toContainText(`${run} first`);
    await expect(checks).not.toContainText(`${run} second`);
  });
});

test('AC-RR-006 planner adds a dependency to a task of the order', async ({ page }) => {
  await withPlannerWork(async (work) => {
    const { run, planner, project } = work;
    await linkedTasks(work, ['first', 'second']);
    await planner.signIn(page);
    await page.goto(`/projects/${project}/tasks`);
    await page.getByTestId('tasks-toolbar-row').getByRole('button', { name: /^All\s*\d*$/ }).click();
    const row = page.locator('table tbody tr').filter({ has: page.getByRole('button', { name: `Open task ${run} second` }) });
    await row.hover();
    await row.getByRole('button', { name: 'Row actions' }).click();
    await page.getByRole('menuitem', { name: /^edit$/i }).click();
    const edit = page.getByRole('dialog', { name: /edit task/i });
    await edit.getByRole('combobox', { name: /add a dependency/i }).click();
    await page.getByRole('option', { name: `${run} first` }).click();
    await edit.getByRole('button', { name: /save task/i }).click();
    await expect(edit).toBeHidden();
    await page.getByRole('button', { name: `Open task ${run} second` }).click();
    await expect(page.getByText('Depends on').locator('..')).toContainText(`${run} first`);
  });
});

test('AC-RR-006 planner sets a dependency while creating a task', async ({ page }) => {
  await withPlannerWork(async (work) => {
    const { run, planner, project } = work;
    await linkedTasks(work, ['first']);
    await planner.signIn(page);
    // #3847: a dependency is set while the task is created, and the picker names each task's work order.
    await page.goto(`/projects/${project}/tasks?scope=all`);
    await page.getByRole('button', { name: /new task/i }).first().click();
    const third = page.getByRole('dialog', { name: /new task/i });
    await third.getByLabel(/task name/i).fill(`${run} third`);
    await third.getByRole('combobox', { name: /add a dependency/i }).click();
    await page.getByRole('option', { name: `${run} first` }).filter({ hasText: `${run} order` }).click();
    await third.getByRole('button', { name: /create task/i }).click();
    await expect(third).toBeHidden();
    await page.getByRole('button', { name: `Open task ${run} third` }).click();
    await expect(page.getByText('Depends on').locator('..')).toContainText(`${run} first`);
  });
});
