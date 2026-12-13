// @e2e-isolation: dedicated-row — owns P013; beforeEach resets to empty (retry-safe).
import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { login, requireServiceRoleKey } from './helpers';

// AC-DEL-022 — PM creates a milestone, adds a task under it, marks it Done.
//
// ISOLATION: acts exclusively on P013 "Seabridge Terminal Delivery"
// (40000000-0000-0000-0000-000000000013) — a dedicated, expendable Ongoing Project seed row
// with ZERO milestones so this journey exercises the create-from-empty path. No other spec
// reads P013. Run after `supabase db reset` so P013 is pristine.
//
// Journey (FR-DEL-001 through FR-DEL-017, end-to-end):
//  1. PM navigates directly to P013 detail page.
//  2. Phase strip is empty (one line) → PM clicks "Plan delivery phases", fills the phase name + weight, saves.
//  3. PM navigates to Tasks tab → within "Engineering design" group clicks "Add task",
//     creates "Detail drawings" (milestone pre-populated), saves.
//  4. PM marks "Detail drawings" Done via the status select.
// GOAL ORACLE:
//  - Milestone strip shows the "Engineering design" phase card reading 100% effective.
//  - Navigate to /projects — Seabridge row shows delivery progress reading "100%".

test.setTimeout(120_000);

const PROJECT_ID = '40000000-0000-0000-0000-000000000013';
const PROJECT_NAME = 'Seabridge Terminal Delivery';
const SUPABASE_URL = process.env.VITE_SUPABASE_URL ?? process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321';

// Rerun-idempotency (root cause of this spec's promote-integration failures): runs share ONE DB with
// no db-reset between them (CI retried on it; local runs skip the reset by default). This journey
// asserts P013's milestone strip is EMPTY (the create-from-empty path) but each run CREATES a
// milestone — so any earlier run poisons the next one's empty-state assertion (line ~51). Delete
// P013's milestones (service-role, RLS-bypassing; tasks.milestone_id ON DELETE SET NULL un-groups
// them) before EACH run so it starts pristine.
// No-op without the service key (then reset first: `scripts/e2e-local.sh --reset`), so the spec
// stays runnable without it.
test.beforeEach(async () => {
  const key = requireServiceRoleKey();
  if (!key) return;
  const admin = createClient(SUPABASE_URL, key, { auth: { persistSession: false } });
  await admin.from('project_milestones').delete().eq('project_id', PROJECT_ID);
});

test('AC-DEL-022: a PM creates a milestone, adds a task under it, marks it Done — the phase card reads 100% effective and the Projects list chip shows 100%', async ({ page }) => {
  // Retry-isolation: the milestone + task names are unique per attempt (runId is
  // recomputed when Playwright re-runs the body on a retry — CI retries=2 on the
  // shared DB). A milestone/task left behind by a flaked attempt-1 therefore can
  // never strict-mode-collide with this attempt's region/cell/phase-card assertions
  // — each scopes to a name no prior attempt used. (The milestone-strip EMPTY-state
  // step still requires a pristine P013, which a `supabase db reset` provides; that
  // precondition is a seed-reset dependency unique naming cannot remove — but a
  // leftover milestone no longer poisons the create/assert path below.)
  const runId = Date.now();
  const MILESTONE_NAME = `Engineering design ${runId}`;
  const TASK_NAME = `Detail drawings ${runId}`;

  await login(page, 'pm@acme.test');

  // ── Step 1: navigate directly to P013 detail page ────────────────────────────
  await page.goto(`/projects/${PROJECT_ID}`);
  await expect(page).toHaveURL(new RegExp(PROJECT_ID), { timeout: 15_000 });

  // Wait for the page to finish loading (loading skeleton clears).
  await expect(page.getByTestId('liststate-loading')).toHaveCount(0, { timeout: 20_000 });

  // ── Step 2: empty phase timeline — open its current planning action ───────────
  const phaseTimeline = page.getByRole('region', { name: 'Phase timeline' });
  await expect(phaseTimeline).toBeVisible({ timeout: 15_000 });
  await expect(phaseTimeline).toContainText(/No phases yet/i);
  await phaseTimeline.getByRole('button', { name: 'Update phases', exact: true }).click();
  await page.getByRole('button', { name: 'Plan delivery phases', exact: true }).click();

  // The phase form opens (EntityFormModal renders a dialog).
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible({ timeout: 15_000 });

  await dialog.getByLabel(/phase name/i).fill(MILESTONE_NAME);
  // Weight defaults to 1 — leave it; no target date needed for this journey.

  // Submit — button label is "Create phase".
  await dialog.getByRole('button', { name: /Create phase/i }).click();

  // Modal closes and the strip now shows the new milestone.
  await expect(dialog).not.toBeVisible({ timeout: 15_000 });
  // Wait for the milestone name to appear in the redesigned stepper labels.
  await expect(page.getByText(MILESTONE_NAME).first()).toBeVisible({ timeout: 15_000 });

  // ── Step 3: navigate to Tasks tab, add a task under the milestone group ───────
  await page.getByRole('tab', { name: /tasks/i }).click();

  // Wait for the milestone group to appear (AC-DEL-010).
  const group = page.getByRole('row').filter({ hasText: MILESTONE_NAME });
  await expect(group).toBeVisible({ timeout: 15_000 });

  // Click "Add task" inside the Engineering design group.
  await group.getByRole('button', { name: /Add task/i }).click();

  // TaskFormModal opens.
  const taskDialog = page.getByRole('dialog');
  await expect(taskDialog).toBeVisible({ timeout: 10_000 });

  await taskDialog.getByLabel(/task name/i).fill(TASK_NAME);
  // Milestone is pre-populated — assert it and leave it (AC-DEL-011).
  await expect(taskDialog.getByRole('combobox', { name: /phase/i })).toContainText(
    MILESTONE_NAME,
    { timeout: 10_000 },
  );

  // Submit — button label is "Create task".
  await taskDialog.getByRole('button', { name: /Create task/i }).click();
  await expect(taskDialog).not.toBeVisible({ timeout: 15_000 });

  // The task is represented by its current accessible row-opening action.
  const taskRow = page.getByRole('row').filter({
    has: page.getByRole('button', { name: `Open task ${TASK_NAME}`, exact: true }),
  });
  await expect(taskRow).toBeVisible({ timeout: 15_000 });

  // ── Step 4: mark "Detail drawings" Done ─────────────────────────────────────
  // The inline status button opens its select on the current row.
  const statusButton = taskRow.getByRole('button', { name: `Status for ${TASK_NAME}` });
  await statusButton.click();
  const statusSelect = taskRow.getByLabel(`Status for ${TASK_NAME}`);
  await expect(statusSelect).toBeVisible({ timeout: 10_000 });
  await statusSelect.selectOption('Done');

  // Completed task rows fold; reopen the phase's Done group before checking the exact status value.
  const doneTasks = group.getByRole('button', { name: '1 done', exact: true });
  await expect(doneTasks).toBeVisible({ timeout: 10_000 });
  await doneTasks.click();
  const completedTaskRow = page.getByRole('row').filter({
    has: page.getByRole('button', { name: `Open task ${TASK_NAME}`, exact: true }),
  });
  await completedTaskRow.getByRole('button', { name: `Status for ${TASK_NAME}` }).click();

  // Wait for the mutation to commit (query re-fetch propagates back to the milestone strip).
  await expect(statusSelect).toHaveValue('Done', { timeout: 10_000 });

  // UIP-005 (#975) deliberately moved the full actionable planner into Overview; other tabs
  // retain only its compact summary. Return to Overview after completing the task so the phase
  // card's effective progress remains the goal oracle rather than asserting against the summary.
  await page.getByRole('tab', { name: /overview/i }).click();

  // ── GOAL ORACLE part 1: milestone strip effective % = 100% ──────────────────
  // The phase timeline is a table (#design-1115): each phase row carries its effective % in the
  // Progress column, a bar named "<phase> N% complete". A Weight column also reads "100%" when this
  // is the only phase (its share of the project), so the oracle names the phase's progress, not any
  // "100%". With input_pct=null the effective % equals the task-derived value: full-strength oracle.
  const phaseCard = page.getByRole('region', { name: 'Phase timeline' });
  await expect(phaseCard.getByRole('progressbar', { name: `${MILESTONE_NAME} 100% complete` })).toBeVisible({ timeout: 20_000 });

  // ── GOAL ORACLE part 2: Projects list shows delivery chip 100% ───────────────
  await page.goto('/projects');
  await expect(page.getByTestId('projects-loading')).not.toBeVisible({ timeout: 15_000 });

  // The Seabridge project row exposes its current delivery progress (the list is a table from a 900px container up).
  const seabridgeCard = page.getByTestId('projects-table-container').getByRole('row')
    .filter({ has: page.getByRole('link', { name: PROJECT_NAME, exact: true }) });
  await expect(seabridgeCard).toBeVisible({ timeout: 15_000 });
  await expect(seabridgeCard).toContainText('100%', { timeout: 20_000 });
});
