// @e2e-isolation: self-isolated — owns its Admin, planner, engineer and project manager logins, one on-demand task template, a project, a work order and the tasks created from it; all deleted in finally.
/** JOB-TT2 (#3194, AC-TTPL-004) — a planner (Engineer access level, not a manager) sets up a work order's usual group of
 *  tasks in one step: Tasks ▸ Create ▸ Create from template, picks the template and the work order, and sees the group with
 *  its subtask, the order between tasks, owners by name and computed dates. The Admin's template is set up as an Admin
 *  would, through the save the Administration screen uses. */
import { test, expect } from '@playwright/test';
import { need, ok, ORG_ID, runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';
import { seedSession } from './support/seedSession';

test.setTimeout(180_000);

test('AC-TTPL-004 a planner creates a work order\'s tasks from a template', async ({ page }) => {
  const db = serviceClient('JOB-TT2');
  const run = runId('tt2');
  const templateName = `${run} mobilisation`;
  const admin = await roleJobUser(db, 'administrator', `${run}-admin`, 'Admin');
  const planner = await roleJobUser(db, 'planner', `${run}-planner`);
  const responsible = await roleJobUser(db, 'engineer', `${run}-responsible`);
  // Owners come from record fields, not a job role: a role owner resolves only when one person holds it, and parallel
  // journeys create planners of their own.
  const manager = await roleJobUser(db, 'project_manager', `${run}-pm`);
  let project = ''; let order = ''; let templateId = '';
  try {
    project = need('project', await db.from('projects').insert({ org_id: ORG_ID, name: `${run} project`, status: 'Ongoing Project', currency: 'USD', project_manager_id: manager.id }).select('id').single()).id;
    const woNumber = `WO-${run}`;
    order = need('order', await db.from('work_orders').insert({
      org_id: ORG_ID, project_id: project, title: `${run} pipe rack`, wo_number: woNumber, status: 'Draft', order_value: 0, tax_treatment: 'exclusive', tax_amount: 0,
      responsible_person_id: responsible.id, start_date: '2026-12-01',
    }).select('id').single()).id;
    // The Admin's template, saved through set_task_template as the Administration screen does.
    const asAdmin = await seedSession(admin.email, admin.password);
    const saved = await asAdmin.rpc('set_task_template', { p_id: null, p_payload: {
      name: templateName, record_type: 'work_order', auto_event: null, items: [
        { key: 'a', parent_key: null, name: `${run} mobilise crew`, description: null, owner: { kind: 'field', field: 'responsible_person' }, timing: { anchor: 'start', start_offset_days: 0, duration_days: 2 }, depends_on: [] },
        { key: 'b', parent_key: 'a', name: `${run} site permit`, description: null, owner: { kind: 'none' }, timing: null, depends_on: [] },
        { key: 'c', parent_key: null, name: `${run} first coat`, description: null, owner: { kind: 'field', field: 'project_manager' }, timing: { anchor: 'start', start_offset_days: 3, duration_days: 1 }, depends_on: ['a'] },
      ] } });
    templateId = need('template', saved) as string;

    await planner.signIn(page);
    await page.goto(`/projects/${project}/tasks`);
    await page.getByRole('button', { name: 'Create options' }).click();
    await page.getByRole('menuitem', { name: 'Create from template' }).click();
    const dialog = page.getByRole('dialog', { name: 'Create from template' });
    await dialog.getByLabel(/^Template/).selectOption({ label: `${templateName} · Work order` });
    await dialog.getByLabel(/^Work order/).selectOption({ label: `${woNumber} · ${run} pipe rack` });
    // The preview shows who and when before anything is created.
    const preview = dialog.getByRole('region', { name: 'Will create' });
    await expect(preview.getByRole('listitem').nth(0)).toContainText(`${run}-responsible`, { timeout: 15_000 });
    await expect(preview.getByRole('listitem').nth(1)).toContainText('Needs an owner');
    await dialog.getByRole('button', { name: 'Create tasks' }).click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });

    // The group, its tasks, owners by name and computed dates are on the Tasks tab.
    await page.getByTestId('tasks-toolbar-row').getByRole('button', { name: 'All', exact: true }).click();
    await expect(page.getByText(`${woNumber}: ${templateName}`).first()).toBeVisible({ timeout: 20_000 });
    for (const task of ['mobilise crew', 'site permit', 'first coat']) {
      await expect(page.getByRole('button', { name: `Open task ${run} ${task}` })).toBeVisible();
    }
    const first = page.locator('table tbody tr').filter({ has: page.getByRole('button', { name: `Open task ${run} mobilise crew` }) });
    await expect(first).toContainText(`${run}-responsible`);
    // A parent's date column rolls up its subtasks (the permit subtask has no timing), so the date is read on the leaf: start 1 Dec + 3, takes 1 day.
    const coat = page.locator('table tbody tr').filter({ has: page.getByRole('button', { name: `Open task ${run} first coat` }) });
    await expect(coat).toContainText(`${run}-pm`);
    await expect(coat).toContainText('5 Dec');
    // The order between the copies: the coat starts after the crew is mobilised.
    await page.getByRole('button', { name: `Open task ${run} first coat` }).click();
    await expect(page.getByText('Depends on').locator('..')).toContainText(`${run} mobilise crew`);

    // The subtask sits under its parent's copy, inside the group.
    const tasks = need('tasks', await db.from('tasks').select('id, name, parent_task_id, task_group_id, work_order_id').eq('project_id', project));
    const byName = (n: string) => tasks.find((x) => x.name === `${run} ${n}`)!;
    expect(byName('site permit').parent_task_id).toBe(byName('mobilise crew').id);
    expect(new Set(tasks.map((x) => x.task_group_id)).size).toBe(1);
    expect(tasks.every((x) => x.work_order_id === order)).toBe(true);
  } finally {
    if (project) ok('tasks cleanup', await db.from('tasks').delete().eq('project_id', project));
    if (project) ok('groups cleanup', await db.from('task_groups').delete().eq('project_id', project));
    if (order) ok('order cleanup', await db.from('work_orders').delete().eq('id', order));
    if (project) ok('project cleanup', await db.from('projects').delete().eq('id', project));
    if (templateId) ok('template cleanup', await db.from('task_templates').delete().eq('id', templateId));
    for (const person of [planner, responsible, manager, admin]) await person.cleanup();
  }
});
