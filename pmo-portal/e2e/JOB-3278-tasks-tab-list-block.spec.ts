// @e2e-isolation: self-isolated — owns a project, one phase, three tasks and one disposable project-manager login; deleted in afterEach.
/**
 * JOB-3278 (slice 2) — the project Tasks tab's job, on the one list block.
 *
 * A project manager narrows a project's work to what is blocked, checks the phase it sits in, and
 * reads the project's status mix. Every control named here is a slot the list block carries (#3277
 * rule 2): the Mine/All view pills, the status/chip filter, the Group control and the summary strip.
 * The goal oracle is the work itself — the rows the manager sees — never a control's styling.
 */
import { test, expect, type Page } from '@playwright/test';
import { serviceClient, ownProject, dropProject, uniq, ORG_ID, need, ok, runId } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';

test.setTimeout(120_000);

const admin = serviceClient('JOB-3278-tasks');
let projectId = '';
let worker: Awaited<ReturnType<typeof roleJobUser>>;

test.afterEach(async () => {
  if (projectId) {
    await admin.from('task_groups').delete().eq('project_id', projectId);
    await admin.from('project_milestones').delete().eq('project_id', projectId);
    await dropProject(admin, projectId);
  }
  await worker?.cleanup();
  projectId = '';
});

/** A view pill or a layout switch entry: the block renders one as a tab or a pressed button, and either reads the same. */
const control = (page: Page, name: string) =>
  page.getByRole('tab', { name: new RegExp(`^${name}( \\d+)?$`) }).or(page.getByRole('button', { name: new RegExp(`^${name}( \\d+)?$`) })).first();

/** Add a filter chip and choose one of its values — the map's "+ Add filter chips" (rule 2). */
async function addFilterChip(page: Page, chip: RegExp, value: string) {
  await page.getByRole('button', { name: /add filter/i }).first().click();
  await page.getByRole('menuitem', { name: chip }).or(page.getByRole('option', { name: chip })).first().click();
  await page.getByRole('option', { name: 'is', exact: true }).click();
  await page.getByRole('option', { name: value, exact: true }).last().click();
}

test('JOB-3278 a project manager narrows the project tasks to the blocked ones, by phase', async ({ page }) => {
  const sfx = uniq();
  worker = await roleJobUser(admin, 'project_manager', runId('t3278pm'));
  projectId = await ownProject(admin, `JOB-3278 tasks project ${sfx}`, worker.id);
  const phase = need('phase', await admin.from('project_milestones').insert({
    org_id: ORG_ID, project_id: projectId, name: `Structure ${sfx}`, sort_order: 1,
  }).select('id').single());

  const names = {
    blocked: `Blocked pour ${sfx}`,
    done: `Done slab ${sfx}`,
    mine: `My snag ${sfx}`,
  };
  const seed = [
    { name: names.blocked, status: 'Blocked' as const, assignee_id: null as string | null },
    { name: names.done, status: 'Done' as const, assignee_id: null as string | null },
    { name: names.mine, status: 'In Progress' as const, assignee_id: worker.id },
  ];
  for (const task of seed) {
    ok('task', await admin.from('tasks').insert({
      org_id: ORG_ID, project_id: projectId, name: task.name, status: task.status,
      assignee_id: task.assignee_id, milestone_id: phase.id,
    }));
  }

  await worker.signIn(page);
  await page.goto(`/projects/${projectId}/tasks`);

  // The layout switch keeps the accessible name three e2e specs already wait on.
  await expect(page.getByRole('group', { name: 'Task view', exact: true })).toBeVisible({ timeout: 20_000 });
  // Completed work is folded within its phase until the manager reveals it.
  await page.getByRole('button', { name: '1 done', exact: true }).click();
  for (const name of Object.values(names)) {
    await expect(page.getByRole('button', { name: `Open task ${name}`, exact: true })).toBeVisible();
  }

  // "Mine" keeps the tasks assigned to the person signed in; "All" brings the project's work back.
  await control(page, 'Mine').click();
  await expect(page.getByRole('button', { name: `Open task ${names.mine}`, exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: `Open task ${names.blocked}`, exact: true })).toBeHidden();
  await control(page, 'All').click();
  await expect(page.getByRole('button', { name: `Open task ${names.blocked}`, exact: true })).toBeVisible();

  // Status is an Add-filter chip now, not a select: choosing Blocked leaves the blocked work.
  await addFilterChip(page, /status/i, 'Blocked');
  await expect(page.getByRole('button', { name: `Open task ${names.blocked}`, exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: `Open task ${names.done}`, exact: true })).toBeHidden();
  await expect(page.getByRole('button', { name: `Open task ${names.mine}`, exact: true })).toBeHidden();

  // The summary strip's figures filter: clear the chip, then click the strip's own Blocked figure.
  await page.getByRole('button', { name: 'Filter by status filter options', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Remove filter', exact: true }).click();
  await expect(page.getByRole('button', { name: `Open task ${names.done}`, exact: true })).toBeVisible();
  await page.getByTestId('tasks-tile-blocked').click();
  await expect(page.getByRole('button', { name: `Open task ${names.blocked}`, exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: `Open task ${names.done}`, exact: true })).toBeHidden();

  // By phase is the Group control: the phase the tasks sit in names their section.
  // The nearest preceding rowheader owns this task in the shared table.
  const blockedRow = page.getByRole('row').filter({ has: page.getByRole('button', { name: `Open task ${names.blocked}`, exact: true }) });
  const owningPhase = blockedRow.locator('xpath=preceding-sibling::tr[th][1]').getByRole('rowheader');
  await expect(owningPhase.getByRole('button', { name: `Structure ${sfx}`, exact: true })).toHaveAttribute('aria-expanded', 'true');
});
