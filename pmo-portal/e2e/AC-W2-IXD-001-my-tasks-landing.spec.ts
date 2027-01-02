// @e2e-isolation: self-isolated — service-role seeds one uniquely named parent project and one In-Progress task under it assigned to engineer@acme.test per attempt, and deletes both in afterEach; the shared 'Demolition' completed seed row is only read, never written.
import { test, expect } from '@playwright/test';
import { login, requireServiceRoleKey } from './helpers';
import { expectJobEvents, installJobTap } from './support/jobAnalytics';
import { serviceClient, ownProject, dropProject, uniq, ORG_ID } from './support/jobFixtures';

/** The parent project this attempt owns; set by seedOwnTask, deleted by the afterEach cleanup. */
let ownProjectId = '';
/** The task row this attempt owns; set by seedOwnTask, deleted by the afterEach cleanup. */
let ownTaskId = '';

/** House pattern (AC-TREE-001 / JOB-T5): service-role setup + cleanup of the attempt's OWN rows.
 *  #994: the journey no longer writes the shared seeded 'Fit-out' row.
 *  #3428: it also owns its parent PROJECT. It used to attach the task to ANY unarchived org project
 *  (`limit(1)`), so the task could land in another journey's temporary project — AC-TREE-001's
 *  cleanup deletes every task in its project, and this journey's status update then returned no row.
 *  A project this attempt creates cannot be dropped by another journey. */
async function seedOwnTask(name: string): Promise<{ projectId: string; taskId: string }> {
  if (!requireServiceRoleKey()) {
    throw new Error(
      'AC-W2-IXD-001 seeds its own project and task via service role: run it via scripts/e2e-local.sh, which exports the key',
    );
  }
  const admin = serviceClient('AC-W2-IXD-001');
  const { data: eng, error: engError } = await admin
    .from('profiles')
    .select('id, org_id')
    .eq('email', 'engineer@acme.test')
    .single();
  if (engError) throw engError;
  if (eng!.org_id !== ORG_ID) throw new Error(`AC-W2-IXD-001: engineer@acme.test is not in the seed org ${ORG_ID}`);
  const projectId = await ownProject(admin, `AC-W2-IXD-001 project ${uniq()}`);
  const { data: task, error } = await admin
    .from('tasks')
    .insert({ org_id: ORG_ID, project_id: projectId, name, status: 'In Progress', assignee_id: eng!.id })
    .select('id, project_id')
    .single();
  if (error) throw error;
  if (task!.project_id !== projectId) {
    throw new Error(`AC-W2-IXD-001: seeded task landed in ${task!.project_id}, not the project this attempt created (${projectId})`);
  }
  return { projectId, taskId: task!.id };
}

test.afterEach(async () => {
  if (!ownTaskId && !ownProjectId) return;
  const key = requireServiceRoleKey();
  if (!key) return; // local best-effort: the rows are uniquely named and the next db reset clears them
  const admin = serviceClient('AC-W2-IXD-001');
  if (ownTaskId) {
    const { error } = await admin.from('tasks').delete().eq('id', ownTaskId);
    if (error) throw error;
    ownTaskId = '';
  }
  if (ownProjectId) {
    await dropProject(admin, ownProjectId, ['tasks']);
    ownProjectId = '';
  }
});

/**
 * AC-W2-IXD-001 (B-1, Wave 2 IxD naturalness): An Engineer reaches their assigned
 * tasks WITHOUT having to open the all-projects financial table.
 *
 * Natural journey: an IC's real goal is "see and update my own work" — this spec
 * asserts that goal directly. The My Tasks nav item takes the Engineer straight
 * to their task list, and changing a task status there persists (round-trip).
 *
 * Isolation (#994): the journey used to mark the shared seeded "Fit-out" row Done and
 * restore it — a shared-row write that collides with other engineer-adjacent journeys
 * under workers:4. It now seeds its OWN uniquely-named In-Progress task under its OWN
 * uniquely-named project (service role, per attempt) and keeps the seeded "Demolition"
 * row (Done) as a READ-ONLY completed seed check. The journey's goal oracle is unchanged.
 *
 * Owning layer: e2e (Playwright) — AC-W2-IXD-001.
 */

test.setTimeout(60_000);

test(
  'AC-W2-IXD-001: Engineer reaches their own tasks via the My Tasks nav item, not the financial table',
  async ({ page }) => {
    // Unique per ATTEMPT (AC-MTG-060 pattern): a retry never collides with attempt 1's rows.
    const taskName = `AC-W2-IXD-001 my task ${Date.now()}`;
    const seeded = await seedOwnTask(taskName);
    ownProjectId = seeded.projectId;
    ownTaskId = seeded.taskId;

    await installJobTap(page);
    await login(page, 'engineer@acme.test');

    // Goal 1: The My Tasks nav item exists in the sidebar — the IC can reach their work
    // without hunting through the all-projects financial table.
    const myTasksLink = page.getByRole('navigation', { name: /primary navigation/i })
      .getByRole('link', { name: /my tasks/i });
    await expect(myTasksLink).toBeVisible({ timeout: 10_000 });

    // Follow the nav item.
    await myTasksLink.click();
    await expect(page).toHaveURL(/\/my-tasks/);

    // Goal 2: The My Tasks page shows the Engineer's own assigned tasks (not all org tasks).
    // The attempt's own task is visible; the completed seed "Demolition" stays hidden by the
    // documented working-queue default (completed access is verified below). NB: exact text
    // targets the TASK row, not a project group heading.
    await expect(page.getByText(taskName, { exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Demolition', { exact: true })).not.toBeVisible();

    // Goal 3: A status update round-trips — the Engineer can mark their own work done.
    const statusSelect = page.getByRole('combobox', { name: new RegExp(`change status of ${taskName}`, 'i') });
    await expect(statusSelect).toBeVisible({ timeout: 10_000 });
    await expectJobEvents(page, 'ENG-11', ['user_job_started']);
    await statusSelect.selectOption('Done');

    // Done leaves the default Open queue. Switch to the explicitly provided Completed queue
    // and assert both the seeded completed work (read-only check) and the changed task are there.
    await expect(page.getByRole('button', { name: 'Completed' })).toBeVisible();
    await page.getByRole('button', { name: 'Completed' }).click();
    await expect(page.getByText('Demolition', { exact: true })).toBeVisible();
    await expect(page.getByRole('combobox', { name: new RegExp(`change status of ${taskName}`, 'i') })).toHaveValue('Done', { timeout: 15_000 });
    await expectJobEvents(page, 'ENG-11', ['user_job_started', 'user_job_done']);
  },
);
