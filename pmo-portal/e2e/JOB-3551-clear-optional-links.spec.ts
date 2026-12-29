// @e2e-isolation: self-isolated — disposable role logins and unique person and project records are cleaned up after each journey.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { dropProject, need, ok, ORG_ID, ownProject, runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';
import { signInJourneyActor } from './support/seedSession';

function picker(form: Locator, label: string) {
  return form.getByRole('combobox', { name: label, exact: true });
}

function clearControl(trigger: Locator, name: string) {
  // The clear button is a sibling of the trigger within the field's control wrapper.
  return trigger.locator('..').getByRole('button', { name, exact: true });
}

async function openPerson(page: Page, name: string) {
  await page.getByLabel('Search people', { exact: true }).fill(name);
  // The list redraws when the search applies, which closes a row menu opened before it.
  await expect(page.getByRole('button', { name: 'Row actions', exact: true })).toHaveCount(1, { timeout: 15_000 });
  const row = page.getByRole('row').filter({ has: page.getByRole('link', { name, exact: true }) });
  await row.hover();
  await row.getByRole('button', { name: 'Row actions', exact: true }).click();
  await page.getByRole('menu').getByRole('menuitem', { name: 'Edit', exact: true }).click();
  return page.getByRole('dialog', { name: 'Edit person', exact: true });
}

for (const { role, label, canClearManager } of [
  { role: 'administrator', label: 'Admin', canClearManager: true },
  { role: 'hr_manager', label: 'HR Manager', canClearManager: true },
  { role: 'project_manager', label: 'Project Manager', canClearManager: false },
]) {
  test(`JOB-3551 ${label} ${canClearManager ? 'clears both People links and reopens with empty fields' : 'edits a person without clearing their manager link'}`, async ({ page }) => {
    const svc = serviceClient('JOB-3551 People links');
    const run = runId('people-3551');
    const actorName = `${run}-actor`;
    const otherName = `${run}-other`;
    const linkedName = `${run}-linked`;
    const name = `${run} person`;
    const id = crypto.randomUUID();
    const actor = await roleJobUser(svc, role, actorName);
    let other: Awaited<ReturnType<typeof roleJobUser>> | undefined;
    let linkedUser: Awaited<ReturnType<typeof roleJobUser>> | undefined;
    const jobTitle = 'Planning coordinator';
    try {
      other = await roleJobUser(svc, 'engineer', otherName);
      // The HR Manager can unlink someone else's profile. Self-unlinking is Admin-only.
      if (role === 'hr_manager') linkedUser = await roleJobUser(svc, 'engineer', linkedName);
      const managerId = canClearManager ? other.id : actor.id;
      const profileId = linkedUser?.id ?? (canClearManager ? actor.id : other.id);
      const managerName = canClearManager ? otherName : actorName;
      const profileName = linkedUser ? linkedName : (canClearManager ? actorName : otherName);
      ok('seed linked person', await svc.from('people').insert({
        id, org_id: ORG_ID, code: run, name, job_title: 'Coordinator', profile_id: profileId, manager_id: managerId,
      }));

      await actor.signIn(page);
      await page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('link', { name: 'People', exact: true }).click();
      await expect(page).toHaveURL(/\/people(?:\?|$)/);
      const form = await openPerson(page, name);
      const appUser = picker(form, 'App user (optional)');
      const manager = picker(form, 'Direct manager (optional)');
      await expect(appUser).toHaveText(profileName);
      await expect(manager).toHaveText(managerName);
      // Both fields use the picker's default noun. Scope each Clear to its own control.
      const clearManager = clearControl(manager, 'Clear option');
      await form.getByLabel('Job title', { exact: true }).fill(jobTitle);
      if (canClearManager) {
        await clearControl(appUser, 'Clear option').click();
        await expect(appUser).toHaveText('Not an app user');
        await expect(manager).toHaveText(managerName);
        await clearManager.click();
        await expect(manager).toHaveText('No manager set');
      } else {
        await expect(manager).toBeDisabled();
        await expect(clearManager).toBeDisabled();
        await expect(form.getByText('Only an Admin or the people team (HR) can change the direct manager.', { exact: true })).toBeVisible();
      }

      await form.getByRole('button', { name: 'Save person', exact: true }).click();
      await expect(form).toBeHidden();
      await page.reload();
      const saved = need('person link readback', await svc.from('people').select('job_title, profile_id, manager_id').eq('id', id).single());
      expect(saved).toEqual({
        job_title: jobTitle,
        profile_id: canClearManager ? null : profileId,
        manager_id: canClearManager ? null : managerId,
      });
      const reopened = await openPerson(page, name);
      await expect(reopened.getByLabel('Job title', { exact: true })).toHaveValue(jobTitle);
      await expect(picker(reopened, 'App user (optional)')).toHaveText(canClearManager ? 'Not an app user' : profileName);
      const reopenedManager = picker(reopened, 'Direct manager (optional)');
      await expect(reopenedManager).toHaveText(canClearManager ? 'No manager set' : managerName);
      if (!canClearManager) await expect(clearControl(reopenedManager, 'Clear option')).toBeDisabled();
    } finally {
      try {
        ok('person cleanup', await svc.from('people').delete().eq('id', id));
      } finally {
        try {
          await linkedUser?.cleanup();
        } finally {
          try {
            await other?.cleanup();
          } finally {
            await actor.cleanup();
          }
        }
      }
    }
  });
}

async function openProjectTasks(page: Page, project: string) {
  await page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('link', { name: 'Projects', exact: true }).click();
  await page.getByRole('searchbox', { name: 'Search projects', exact: true }).fill(project);
  await page.getByTestId('projects-table-container').getByRole('link', { name: project, exact: true }).click();
  await page.getByRole('tab', { name: 'Tasks', exact: true }).click();
  await expect(page).toHaveURL(/\/projects\/[^/]+\/tasks(?:\?|$)/);
}

async function openTaskForm(page: Page, name: string, action: 'Edit' | 'Add subtask') {
  const row = page.getByRole('row').filter({ has: page.getByRole('button', { name: `Open task ${name}`, exact: true }) });
  await row.hover();
  await row.getByRole('button', { name: 'Row actions', exact: true }).click();
  await page.getByRole('menu').getByRole('menuitem', { name: action, exact: true }).click();
  return page.getByRole('dialog', { name: 'Edit task', exact: true });
}

test('JOB-3551 Project Manager finds the project by name and opens its tasks', async ({ page }) => {
  const svc = serviceClient('JOB-3551 project tasks');
  const run = runId('open-3551');
  const pm = await roleJobUser(svc, 'project_manager', run);
  const project = `${run} project`;
  const name = `${run} task`;
  let projectId: string | undefined;
  try {
    projectId = await ownProject(svc, project, pm.id);
    ok('task setup', await svc.from('tasks').insert({ org_id: ORG_ID, project_id: projectId, name, status: 'To Do', assignee_id: pm.id }));
    await pm.signIn(page);
    await openProjectTasks(page, project);
    await expect(page.getByRole('button', { name: `Open task ${name}`, exact: true })).toBeVisible();
  } finally {
    try {
      if (projectId) await dropProject(svc, projectId);
    } finally {
      await pm.cleanup();
    }
  }
});

test('JOB-3551 Project Manager clears the four task links and reopens the saved edit', async ({ page }) => {
  const svc = serviceClient('JOB-3551 task links');
  const run = runId('tasks-3551');
  const pm = await roleJobUser(svc, 'project_manager', run);
  const project = `${run} project`;
  const name = `${run} task`;
  const phaseName = `${run} phase`;
  const groupName = `${run} group`;
  const orderName = `${run} order`;
  const orderNumber = `WO-${run}`;
  const taskId = crypto.randomUUID();
  const phaseId = crypto.randomUUID();
  const groupId = crypto.randomUUID();
  const orderId = crypto.randomUUID();
  let projectId: string | undefined;
  try {
    projectId = await ownProject(svc, project, pm.id);
    const scope = { org_id: ORG_ID, project_id: projectId };
    ok('phase setup', await svc.from('project_milestones').insert({ ...scope, id: phaseId, name: phaseName }));
    ok('group setup', await svc.from('task_groups').insert({ ...scope, id: groupId, name: groupName, milestone_id: phaseId }));
    ok('work order setup', await svc.from('work_orders').insert({
      ...scope, id: orderId, title: orderName, status: 'Issued', wo_number: orderNumber,
      issued_at: new Date().toISOString(), order_value: 1000, currency: 'USD', tax_treatment: 'exclusive', tax_amount: 0,
    }));
    ok('linked task setup', await svc.from('tasks').insert({
      ...scope, id: taskId, name, status: 'To Do', description: 'Original survey notes',
      milestone_id: phaseId, task_group_id: groupId, work_order_id: orderId, assignee_id: pm.id,
    }));

    await signInJourneyActor(page, pm.email, pm.password, `/projects/${projectId}/tasks`);
    const form = await openTaskForm(page, name, 'Edit');
    const links = [
      { label: 'Phase', selected: phaseName, empty: 'No phase', clear: 'Clear phase' },
      { label: 'Task group', selected: groupName, empty: 'No group', clear: 'Clear group' },
      { label: 'Work order', selected: `${orderNumber} · ${orderName}`, empty: 'No work order', clear: 'Clear work order' },
      { label: 'Assignee', selected: run, empty: 'Unassigned', clear: 'Clear person' },
    ];
    const title = form.getByRole('textbox', { name: 'Task name', exact: true });
    const description = form.getByLabel('Description', { exact: true });
    const revised = 'Keep the survey notes and record the revised scope.';
    await expect(title).toHaveValue(name);
    await expect(description).toHaveValue('Original survey notes');
    await description.fill(revised);
    for (const link of links) {
      const trigger = picker(form, link.label);
      await expect(trigger.getByText(link.selected, { exact: true })).toBeVisible();
      await clearControl(trigger, link.clear).click();
      await expect(trigger).toHaveText(link.empty);
    }
    await expect(title).toHaveValue(name);
    await expect(description).toHaveValue(revised);
    await form.getByRole('button', { name: 'Save task', exact: true }).click();
    await expect(form).toBeHidden();

    await page.reload();
    const saved = need('task link readback', await svc.from('tasks')
      .select('name, description, status, milestone_id, task_group_id, work_order_id, assignee_id').eq('id', taskId).single());
    expect(saved).toEqual({
      name, description: revised, status: 'To Do', milestone_id: null, task_group_id: null, work_order_id: null, assignee_id: null,
    });
    const reopened = await openTaskForm(page, name, 'Edit');
    for (const link of links) await expect(picker(reopened, link.label)).toHaveText(link.empty);
    await expect(reopened.getByRole('textbox', { name: 'Task name', exact: true })).toHaveValue(name);
    await expect(reopened.getByLabel('Description', { exact: true })).toHaveValue(revised);
  } finally {
    try {
      if (projectId) await dropProject(svc, projectId, ['tasks', 'task_groups', 'project_milestones', 'work_orders']);
    } finally {
      await pm.cleanup();
    }
  }
});

test('JOB-3551 Project Manager retries a subtask assignee read and saves the typed subtask', async ({ page }) => {
  const svc = serviceClient('JOB-3551 subtask retry');
  const run = runId('subtask-3551');
  const pm = await roleJobUser(svc, 'project_manager', run);
  const project = `${run} project`;
  const parent = `${run} parent`;
  const child = `${run} child`;
  const description = 'Retain these draft notes when people are reloaded.';
  const taskId = crypto.randomUUID();
  let projectId: string | undefined;
  try {
    projectId = await ownProject(svc, project, pm.id);
    ok('parent task setup', await svc.from('tasks').insert({
      id: taskId, org_id: ORG_ID, project_id: projectId, name: parent, status: 'To Do', assignee_id: pm.id,
    }));
    let failPeople = true;
    const profilesRead = (url: URL) => url.pathname.endsWith('/rest/v1/profiles') &&
      url.searchParams.get('select') === 'id,full_name,email,role,built_in_role,status,org_id,manager_id' &&
      url.searchParams.get('order')?.startsWith('full_name.asc') === true;
    const failedAttempts: string[] = [];
    page.on('response', (response) => {
      if (response.status() === 503 && response.request().method() === 'GET' && profilesRead(new URL(response.url()))) {
        failedAttempts.push(response.request().headers()['x-retry-count'] ?? '0');
      }
    });
    // Exercise PostgREST's 503 retries without their backoff, then let the form's Retry reach Supabase.
    await page.route(profilesRead, async (route) => {
      if (!failPeople || route.request().method() !== 'GET') return route.fallback();
      await route.fulfill({
        status: 503,
        headers: {
          'access-control-allow-origin': '*',
          'access-control-expose-headers': 'Retry-After',
          'retry-after': '0',
        },
        json: { code: 'TEST_READ_FAILED', message: 'The people lookup is temporarily unavailable' },
      });
    });
    await signInJourneyActor(page, pm.email, pm.password, `/projects/${projectId}/tasks`);
    const form = await openTaskForm(page, parent, 'Add subtask');
    const subtasks = form.getByRole('group', { name: 'Subtasks', exact: true });
    const childName = subtasks.getByRole('textbox', { name: 'Subtask name', exact: true });
    const notes = form.getByLabel('Description', { exact: true });
    await childName.fill(child);
    await notes.fill(description);

    const assignee = picker(subtasks, 'Assignee');
    await assignee.click();
    const popup = page.getByRole('dialog', { name: 'Assignee', exact: true });
    await expect(popup).toBeVisible();
    const error = popup.getByRole('alert');
    await expect(error).toHaveText("Couldn't load persons.");
    expect(failedAttempts, 'the ordered profile lookup failed through the client retries')
      .toEqual(expect.arrayContaining(['0', '1', '2', '3']));
    expect(failedAttempts.filter((attempt) => attempt === '0').length, 'the query retried the failed lookup')
      .toBeGreaterThanOrEqual(2);
    const retry = popup.getByRole('button', { name: 'Retry', exact: true });
    failPeople = false;
    await Promise.all([
      page.waitForResponse((response) => response.request().method() === 'GET' && profilesRead(new URL(response.url())) && response.ok()),
      retry.click(),
    ]);
    await expect(error).toBeHidden();
    await popup.getByPlaceholder('Search people…', { exact: true }).fill(run);
    await popup.getByRole('listbox').getByRole('option').getByText(run, { exact: true }).click();
    await expect(popup).toBeHidden();
    await expect(assignee.getByText(run, { exact: true })).toBeVisible();
    await expect(childName).toHaveValue(child);
    await expect(notes).toHaveValue(description);
    await form.getByRole('button', { name: 'Save task', exact: true }).click();
    await expect(form).toBeHidden();

    await page.reload();
    await expect(page.getByRole('button', { name: `Open task ${child}`, exact: true })).toBeVisible({ timeout: 20_000 });
    const saved = need('subtask readback', await svc.from('tasks').select('name, assignee_id, status')
      .eq('project_id', projectId).eq('parent_task_id', taskId).eq('name', child).single());
    expect(saved).toEqual({ name: child, assignee_id: pm.id, status: 'To Do' });
    expect(need('parent draft readback', await svc.from('tasks').select('description').eq('id', taskId).single()).description).toBe(description);
  } finally {
    try {
      if (projectId) await dropProject(svc, projectId);
    } finally {
      await pm.cleanup();
    }
  }
});
