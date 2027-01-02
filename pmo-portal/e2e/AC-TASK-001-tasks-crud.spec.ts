// @e2e-isolation: self-isolated — unique task name (Date.now()), PM creates/edits/restatuses/deletes own task; Engineer gate reads seeded 'Fit-out' task (read-only).
import { test, expect, type Page } from '@playwright/test';
import { login, waitForFonts } from './helpers';
import { expectJobEvents, installJobTap } from './support/jobAnalytics';

/**
 * AC-TASK-001  Project Tasks CRUD — real user journey (binding BDD authoring principle).
 *
 * Covers in one sequential journey on the project Tasks tab (PM = full structure write):
 *   AC-TASK-001  the Tasks tab loads → "New task" CTA is visible for a write-role
 *   AC-TASK-003  create a task   → the new row appears in the list
 *   AC-TASK-004  edit a task     → the rename persists in the list
 *   AC-TASK-005  status update   → managers change a task's status via the inline control
 *   AC-TASK-006  delete a task   → it leaves the list
 *
 * Plus gate assertions at the right layer (FE clarity projection of rbac-visibility.md §F):
 *   AC-TASK-001b Engineer assignee can change ONLY their own task's status (own = editable),
 *                and sees no "New task" structure-write affordance.
 *
 * Isolation: the unique task name is generated inside the journey so all steps share it and
 * there is zero seed-coupling. The Engineer gate reads the seeded "Fit-out" task (assigned to
 * engineer@acme.test on the "Innovate Corp HQ Fit-Out" project).
 *
 * Roles: pm@acme.test (full structure write), engineer@acme.test (own-status-only gate).
 * Project: 40000000-0000-0000-0000-000000000001 ("Innovate Corp HQ Fit-Out").
 */

test.setTimeout(120_000);

const PROJECT_ID = '40000000-0000-0000-0000-000000000001';

/** Open the project detail and switch to the Tasks tab; wait for the list to settle. */
async function gotoTasks(page: Page) {
  await page.goto(`/projects/${PROJECT_ID}`);
  await page.getByRole('tab', { name: /tasks/i }).click();
  // Wait on the task surface's own positive readiness oracle. Other independent
  // project widgets may legitimately render ListState loaders at the same time,
  // so a page-global `liststate-loading` locator is ambiguous under CI timing.
  const tasksPanel = page.getByRole('tabpanel', { name: /tasks/i });
  await expect(
    tasksPanel.getByRole('group', { name: 'Task view', exact: true }),
  ).toBeVisible({ timeout: 20_000 });
  // The status-control hit test below measures geometry, so settle the web fonts first (#713).
  await waitForFonts(page);
}

/**
 * Locate the DataTable row via its current record-opening button.
 */
function taskRow(page: Page, name: string) {
  return page.locator('table tbody tr').filter({
    has: page.getByRole('button', { name: `Open task ${name}`, exact: true }),
  });
}

async function openRowMenu(page: Page, row: ReturnType<typeof page.locator>) {
  await row.hover();
  await row.getByRole('button', { name: 'Row actions' }).click();
}

// ── AC-TASK-001/003/004/005/006 — full PM CRUD journey ───────────────────────

test(
  'AC-TASK-001 + AC-TASK-003 + AC-TASK-004 + AC-TASK-005 + AC-TASK-006: PM creates, edits, restatuses, then deletes a task — goal oracle: row present after create, renamed after edit, status changed, gone after delete',
  async ({ page }) => {
    const runId = Date.now();
    const taskName = `E2E-Task-${runId}`;
    const taskEdited = `${taskName}-EDITED`;

    await installJobTap(page);
    await login(page, 'pm@acme.test');
    await gotoTasks(page);

    // ── Step 1: AC-TASK-001 — "New task" CTA is visible for PM ──────────────
    const newBtn = page.getByRole('button', { name: /new task/i }).first();
    await expect(newBtn).toBeVisible({ timeout: 10_000 });

    // ── Step 2: AC-TASK-003 — create the task ───────────────────────────────
    await newBtn.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible({ timeout: 8_000 });
    await dialog.getByLabel(/task name/i).fill(taskName);
    await expectJobEvents(page, 'PM-9', ['user_job_started']);
    await dialog.getByRole('button', { name: /create task/i }).click();

    // GOAL ORACLE: modal closes; the new row IS in the list
    await expect(dialog).not.toBeVisible({ timeout: 15_000 });
    const createdRow = taskRow(page, taskName);
    await expect(createdRow).toBeVisible({ timeout: 15_000 });
    await expectJobEvents(page, 'PM-9', ['user_job_started', 'user_job_done']);

    // ── Step 3: AC-TASK-005 — change the task's status via the inline control ──
    const statusCtl = createdRow.getByLabel(`Status for ${taskName}`);
    const statusButton = createdRow.getByRole('button', { name: `Status for ${taskName}` });
    await statusButton.click();
    await statusCtl.selectOption('In Progress');
    // GOAL ORACLE: the control reflects the new status (the row persisted the change).
    // The stored value stays 'In Progress'; ux/1110 prints it through status.json as "In progress".
    await expect(statusButton).toHaveText('In progress', { timeout: 15_000 });
    // #2502: the "Status updated" notice may be painted over this row's status control on a short
    // window, but it never TAKES the control — clicking it again is the person's next natural move,
    // with no dismiss step first.
    await expect(page.getByRole('listitem').filter({ hasText: 'Status updated' })).toBeVisible({ timeout: 15_000 });
    const controlIsTop = await statusButton.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      const top = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      return top === el || el.contains(top);
    });
    expect(controlIsTop, 'the row control receives the pointer through the notice').toBe(true);
    await statusButton.click();
    await expect(statusCtl).toHaveValue('In Progress', { timeout: 15_000 });

    // ── Step 4: AC-TASK-004 — edit (rename) the task ────────────────────────
    await openRowMenu(page, createdRow);
    await page.getByRole('menuitem', { name: /^edit$/i }).click();
    const editDialog = page.getByRole('dialog');
    await expect(editDialog).toBeVisible({ timeout: 8_000 });
    const nameInput = editDialog.getByLabel(/task name/i);
    await nameInput.clear();
    await nameInput.fill(taskEdited);
    await editDialog.getByRole('button', { name: /save task/i }).click();

    // GOAL ORACLE: modal closes; the renamed row IS present; the old exact name is gone
    await expect(editDialog).not.toBeVisible({ timeout: 15_000 });
    const editedRow = taskRow(page, taskEdited);
    await expect(editedRow).toBeVisible({ timeout: 15_000 });
    await expect(taskRow(page, taskName)).not.toBeVisible({ timeout: 5_000 });

    // ── Step 5: AC-TASK-006 — delete the task ───────────────────────────────
    await openRowMenu(page, editedRow);
    await page.getByRole('menuitem', { name: /delete/i }).click();
    const confirm = page.getByRole('alertdialog');
    await expect(confirm).toBeVisible({ timeout: 8_000 });
    await confirm.getByRole('button', { name: /delete task/i }).click();

    // GOAL ORACLE: the row is gone from the list
    await expect(editedRow).not.toBeVisible({ timeout: 15_000 });
  },
);

// ── AC-TASK-001b — Engineer own-status-only gate ─────────────────────────────

test(
  'AC-TASK-001b gating: an Engineer sees the New task affordance (DD-TASK-8) and can change their own task status',
  async ({ page }) => {
    await login(page, 'engineer@acme.test');
    await gotoTasks(page);

    // GOAL ORACLE 1: the Engineer SEES the New task affordance. DD-TASK-8 (#551, migration 0204)
    // widened task creation to Engineers — the old exclusion traced to the 0002 bootstrap role list
    // with no ruling behind it. This oracle previously asserted `not.toBeVisible()` and encoded that
    // unruled default; flipped deliberately to the ruling, not to the app's accidental state.
    await expect(page.getByRole('button', { name: /new task/i })).toBeVisible({ timeout: 10_000 });

    // GOAL ORACLE 2: the Engineer's OWN seeded task ("Fit-out", assigned to them) exposes an
    // editable status control, and changing it persists (the own-status RLS path).
    const doneGroups = page.getByRole('button', { name: /^\d+ done$/ });
    for (let index = 0; index < await doneGroups.count(); index++) {
      await doneGroups.nth(index).click();
    }
    const ownStatus = page.getByLabel(/status for fit-out/i);
    const ownStatusButton = page.getByRole('button', { name: /status for fit-out/i });
    await expect(ownStatusButton).toBeVisible({ timeout: 10_000 });
    await expect(ownStatusButton).toBeEnabled();
    await ownStatusButton.click();
    await ownStatus.selectOption('Done');
    const doneGroup = page.getByRole('button', { name: /^\d+ done$/ });
    await expect(doneGroup).toHaveText('2 done', { timeout: 15_000 });
    if (await doneGroup.getAttribute('aria-expanded') !== 'true') await doneGroup.click();
    await page.getByRole('button', { name: /status for fit-out/i }).click();
    await expect(ownStatus).toHaveValue('Done', { timeout: 15_000 });
  },
);
