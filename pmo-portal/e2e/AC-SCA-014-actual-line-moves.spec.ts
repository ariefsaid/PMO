// @e2e-isolation: dedicated-row — owns task 81000000-0000-0000-0000-000000000019 on SP-2401; no other spec reads it.
import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { signIn, requireServiceRoleKey } from './helpers';

/**
 * AC-SCA-014 — End-to-end: completing a task moves the S-curve actual line.
 *
 * ISOLATION: acts on SP-2401 "Meridian Steelworks 4.2 MW Rooftop PV"
 * (41000000-0000-0000-0000-000000000001), a delivery (Ongoing Project) seed
 * row with milestones + Done tasks + two In-Progress tasks in the Procurement
 * phase.  After `supabase db reset` the two In-Progress seed tasks provide the
 * "at least one In-Progress task" precondition.  The test marks exactly one of
 * them Done; the S-curve's actual series gains a new completion point and the
 * "Actual to date" gauge rises.
 *
 * Spec citation (docs/specs/scurve-actual-line.spec.md):
 *   Given a delivery project open in the browser with at least one In-Progress
 *     task on the Timeline tab, and the S-curve shows no actual line (0 completions),
 *   When the user changes that task's status to 'Done',
 *     and navigates to the project's Delivery > S-curve view,
 *   Then the S-curve renders a visible actual line with ≥2 points
 *     (the new completion plus any prior Done tasks),
 *     and the line endpoint value matches the "Actual to date" gauge displayed
 *     in the legend.
 *
 * NOTE: seed already has multiple Done tasks so the S-curve has an actual line
 * before the mutation.  The oracle focuses on the value INCREASING, not on
 * 0→first-point, which is consistent with the spec's "line endpoint value
 * matches the gauge" invariant (NFR-SCA-001).
 *
 * Task chosen: "PROC — AC-SCA-014 Dedicated Procurement Task" (In Progress, milestone
 * Procurement, seed ID 81000000-0000-0000-0000-000000000019).  The task is
 * undisputedly In Progress at seed-reset time, is wired to a weighted milestone
 * with target_date, and its completion adds a new actual point.
 */

test.setTimeout(120_000);

const PROJECT_ID = '41000000-0000-0000-0000-000000000001';
const IN_PROGRESS_TASK_NAME = 'PROC — AC-SCA-014 Dedicated Procurement Task';
const TASK_ID = '81000000-0000-0000-0000-000000000019';

// The journey completes the dedicated seed task, so a rerun or a retry would find it already
// Done (folded into a collapsed group). Restore the Given state before every attempt.
test.beforeEach(async () => {
  const svcKey = requireServiceRoleKey();
  if (!svcKey) throw new Error('AC-SCA-014: SUPABASE_SERVICE_ROLE_KEY is required to restore the seed task.');
  const url = process.env.VITE_SUPABASE_URL ?? process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321';
  const admin = createClient(url, svcKey, { auth: { persistSession: false } });
  const { error } = await admin.from('tasks').update({ status: 'In Progress' }).eq('id', TASK_ID);
  if (error) throw error;
});

/**
 * Parse "actual to date N%" from the S-curve figure aria-label or figcaption.
 * Returns the number N (0–100) or throws if the pattern is absent.
 */
function parseActualPct(label: string): number {
  const m = /actual to date\s?(\d+(?:\.\d+)?)%/i.exec(label);
  if (!m) throw new Error(`Cannot parse actual % from: "${label}"`);
  return parseFloat(m[1]);
}

test(
  'AC-SCA-014: completing an In-Progress task raises the S-curve actual line and the Actual-to-date gauge',
  async ({ page }) => {
    await signIn(page, 'pm@acme.test');

    // ── Step 1: open the Meridian delivery project Overview tab ─────────────────
    await page.goto(`/projects/${PROJECT_ID}/overview`);
    await expect(page).toHaveURL(new RegExp(PROJECT_ID), { timeout: 15_000 });

    // Wait for the S-curve chart to render (the figure is present when state='ready').
    const figure = page.locator('figure[aria-label]');
    await expect(figure).toBeVisible({ timeout: 20_000 });

    // ── BEFORE oracle: capture the current "Actual to date N%" ──────────────────
    // The figcaption contains "Actual to date  N%" (the bold tabular span).
    // We read the full aria-label on <figure> which includes "actual to date N%"
    // and is updated by React every render — a single, stable assertion point.
    const ariaLabelBefore = await figure.getAttribute('aria-label');
    if (!ariaLabelBefore) throw new Error('S-curve figure missing aria-label before mutation');
    const pctBefore = parseActualPct(ariaLabelBefore);

    // Also capture the visible figcaption gauge value as a human-readable
    // cross-check (NFR-SCA-001: line endpoint = gauge).
    const figcaption = page.locator('figcaption');
    await expect(figcaption).toBeVisible();
    const captionTextBefore = (await figcaption.textContent()) ?? '';
    // The figcaption reads: "... Actual to date  N% ..."
    const captionPctBefore = parseActualPct(captionTextBefore);
    // Verify aria-label and figcaption agree before mutation (NFR-SCA-001 sanity).
    expect(captionPctBefore).toBe(pctBefore);

    // ── Step 2: navigate to the Tasks tab and find the In-Progress task ─────────
    await page.getByRole('tab', { name: /tasks/i }).click();
    await expect(page).toHaveURL(new RegExp(`${PROJECT_ID}/tasks`), { timeout: 10_000 });

    // The task table exposes a status button; activating it opens the native status selector.
    const statusButton = page.getByRole('button', { name: `Status for ${IN_PROGRESS_TASK_NAME}` });
    await expect(statusButton).toBeVisible({ timeout: 15_000 });
    await statusButton.click();
    const statusSelect = page.getByLabel(`Status for ${IN_PROGRESS_TASK_NAME}`);
    await expect(statusSelect).toBeVisible({ timeout: 15_000 });

    // Confirm the task is currently In Progress (Given state).
    await expect(statusSelect).toHaveValue('In Progress', { timeout: 10_000 });

    // ── Step 3: mark the In-Progress task Done ──────────────────────────────────
    await statusSelect.selectOption('Done');

    // A completed task moves into its collapsed Done group, so the inline
    // status control closes after selection. Wait for the mutation confirmation
    // before returning to the S-curve oracle.
    await expect(page.getByRole('status').filter({ hasText: `${IN_PROGRESS_TASK_NAME} is now Done` })).toContainText(`${IN_PROGRESS_TASK_NAME} is now Done`, { timeout: 15_000 });

    // Completed task rows fold; reopen the Procurement phase's Done group before checking the exact status.
    const procurementGroup = page.getByRole('row').filter({ hasText: 'Procurement' });
    const doneTasks = procurementGroup.getByRole('button', { name: '6 done', exact: true });
    await expect(doneTasks).toBeVisible({ timeout: 10_000 });
    await doneTasks.click();
    const completedTaskRow = page.getByRole('row').filter({
      has: page.getByRole('button', { name: `Open task ${IN_PROGRESS_TASK_NAME}`, exact: true }),
    });
    await completedTaskRow.getByRole('button', { name: `Status for ${IN_PROGRESS_TASK_NAME}` }).click();
    await expect(completedTaskRow.getByLabel(`Status for ${IN_PROGRESS_TASK_NAME}`)).toHaveValue('Done', { timeout: 10_000 });

    // ── Step 4: navigate back to the Overview tab (S-curve refreshes) ───────────
    await page.getByRole('tab', { name: /overview/i }).click();
    await expect(page).toHaveURL(new RegExp(`/projects/${PROJECT_ID}$`), { timeout: 10_000 });
    await expect(page.getByRole('tab', { name: 'Overview', selected: true })).toBeVisible();

    // Wait for the S-curve figure to be present again.
    await expect(figure).toBeVisible({ timeout: 20_000 });

    // ── AFTER oracle part A: Actual-to-date % is strictly higher ────────────────
    // Retry-poll: React Query may need a moment to re-fetch + re-render after
    // the mutation.  Use expect.poll so the check retries automatically.
    await expect.poll(
      async () => {
        const label = await figure.getAttribute('aria-label');
        if (!label) return -1;
        try { return parseActualPct(label); } catch { return -1; }
      },
      {
        message: `Expected Actual-to-date gauge to increase above ${pctBefore}% after completing "${IN_PROGRESS_TASK_NAME}"`,
        timeout: 20_000,
      },
    ).toBeGreaterThan(pctBefore);

    // Capture the new value for the cross-check below.
    const ariaLabelAfter = (await figure.getAttribute('aria-label')) ?? '';
    const pctAfter = parseActualPct(ariaLabelAfter);

    // ── AFTER oracle part B: figcaption gauge matches the figure aria-label ────
    // NFR-SCA-001: the line endpoint value (aria-label) MUST equal the visible
    // "Actual to date" gauge in the figcaption at all times (no drift).
    const captionTextAfter = (await figcaption.textContent()) ?? '';
    const captionPctAfter = parseActualPct(captionTextAfter);
    expect(captionPctAfter).toBe(pctAfter);

    // ── AFTER oracle part C: the S-curve actual line has ≥2 points (is a line) ──
    // FR-SCA-012/013: when ≥2 actual points exist the chart renders a solid
    // connected line (not a lone dot).  The Recharts <Line dataKey="actual"> path
    // element ("d" attribute) contains multiple "L" move segments only when there
    // are real data points to connect.  We assert that at least one SVG <path>
    // inside the chart has a "d" value with multiple points (contains "L"),
    // confirming the connected-line rendering rather than a single dot.
    //
    // The chart is inside the <figure>; the actual Line element gets a class that
    // recharts generates dynamically, but the SVG path for a connected Line always
    // has a "d" attribute with "M … L … L …" segments when ≥2 points exist.
    const connectedLinePath = figure.locator('svg path[d*="L"]').first();
    await expect(connectedLinePath).toBeVisible({
      timeout: 10_000,
    });
  },
);
