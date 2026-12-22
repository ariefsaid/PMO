// @e2e-isolation: self-isolated — dedicated engineer ts-colocated-eng@acme.test (seed profile b3, no other spec touches), steps to empty week + fills hours + saves + submits; own timesheet space.
import { test, expect, type Page } from '@playwright/test';
import { login, visibleToast } from './helpers';

// AC-IXD-TS-001 (OWNER-VERBATIM journey · OD-UX-1 · plan tasks 13/14/15/16):
//
//   Given the timesheet entry screen,
//   Then the engineer sees Save AND Submit together from first paint
//     (Submit visible, disabled with "Enter hours to submit" until the week has
//      valid hours — OD-W3-1: Submit auto-saves, so it no longer requires a prior Save);
//   When she enters hours and clicks Save, the hours persist with a quiet
//     confirmation and NO forced summary view (she stays on the editable grid);
//   When she clicks Submit, the week becomes read-only Submitted.
//
// Convention-invariant: co-located primaries (Save draft + Submit week in one footer zone),
// explicit post-states (Save → still editable; Submit → read-only Submitted).
//
// Seed-collision guard (binding): this journey signs in as a DEDICATED engineer
// (ts-colocated-eng@acme.test, profile b3 in seed.sql) that NO other spec touches.
// Previously it shared the engineer@ account with AC-TSE-021 — and both specs
// "step forward to the first empty week", so under the single-DB parallel suite
// they raced on the SAME (engineer@, first-empty-week) timesheet (one's save/submit
// clobbered the other → a nondeterministic-ordering flake). A dedicated engineer
// gives this journey its own per-week timesheet space, so it is ordering-independent.
// b3 has no seeded timesheet, so its current week is empty; the journey still steps
// FORWARD to a fresh week for fidelity (a brand-new, no-draft week).

test.setTimeout(120_000);

// DEDICATED engineer (no seeded timesheet) — see the seed-collision guard above.
const ENGINEER = 'ts-colocated-eng@acme.test';
const PROJECT_NAME = 'Acme Internal Platform';

/** Navigate forward week-by-week until the grid is empty (no rows) and editable. */
async function stepToEmptyWeek(page: Page, maxWeeks = 30): Promise<void> {
  for (let attempt = 0; attempt < maxWeeks; attempt++) {
    await expect(page.getByTestId('timesheets-loading')).not.toBeVisible({ timeout: 15_000 });
    const addProject = page.getByTestId('timesheets-add-project-control').getByRole('button', { name: 'Add row' });
    // The grid body also holds the empty line and the "Add row" line, so count only real rows:
    // each carries a row total. An empty editable week shows the empty line inside the grid.
    const gridRow = page.locator('[data-testid^="tsgrid-row-total-"]').first();
    const emptyLine = page.getByTestId('timesheets-empty');
    const addVisible = await addProject.isVisible().catch(() => false);
    const hasRows = await gridRow.isVisible().catch(() => false);
    const emptyVisible = await emptyLine.isVisible().catch(() => false);
    if (addVisible && emptyVisible && !hasRows) return;
    await page.getByRole('button', { name: /next week/i }).click();
    await page.waitForTimeout(400);
  }
  throw new Error('Could not find an empty editable week within the search window');
}

async function fillHourCell(page: Page, projectName: string, dayLabel: string, value: string): Promise<void> {
  const input = page.locator('tbody tr')
    .filter({ hasText: projectName })
    .getByRole('textbox', { name: new RegExp(`${projectName}.*Project level.*No discipline.*${dayLabel} hours`, 'i') });
  await expect(input).toBeVisible({ timeout: 10_000 });
  await expect(input).toBeEnabled();
  await input.fill(value);
}

test('AC-IXD-TS-001 engineer saves (stays editable) then submits a week — Save draft + Submit week co-located', async ({ page }) => {
  // ── Step 1: Sign in and navigate to a fresh empty editable week ─────────────
  await login(page, ENGINEER);
  await page.goto('/timesheets');
  await expect(page.getByTestId('timesheets-loading')).not.toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: /next week/i }).click();
  await page.waitForTimeout(400);
  await stepToEmptyWeek(page);

  // ── Step 2: Save AND Submit are BOTH present from first paint, co-located ────
  // The footer is one action zone (Save secondary + Submit primary). On a brand-new
  // (no-hours) week Submit is rendered but DISABLED with "Enter hours to submit"
  // (OD-W3-1: Submit auto-saves valid hours, so the disabled state is about hours, not a prior Save).
  const footer = page.getByTestId('timesheets-footer');
  await expect(footer).toBeVisible({ timeout: 10_000 });
  const saveBtn = footer.getByRole('button', { name: /^save draft$/i });
  const submitBtn = footer.getByRole('button', { name: /^submit (.* hours for )?week/i });
  await expect(saveBtn).toBeVisible();
  await expect(submitBtn).toBeVisible();
  await expect(submitBtn).toBeDisabled();
  await expect(footer.getByText(/add a row and enter hours to submit/i)).toBeVisible();

  // ── Step 3: Enter hours on a project ────────────────────────────────────────
  // Open the row form, choose the project and confirm the new row.
  await page.getByTestId('timesheets-add-project-control').getByRole('button', { name: 'Add row' }).click();
  await page.getByRole('combobox', { name: /^Add a project$/ }).click();
  await page.getByRole('combobox', { name: /^(search|cari) /i }).fill(PROJECT_NAME);
  await page.getByRole('listbox').getByRole('option', { name: /Acme Internal Platform/ }).first().click();
  await expect(page.getByRole('listbox')).toBeHidden();
  await page.locator('#timesheets-new-row').getByRole('button', { name: 'Add this row' }).click();
  await expect(page.locator('tbody tr').filter({ hasText: PROJECT_NAME })).toBeVisible({ timeout: 5_000 });
  await fillHourCell(page, PROJECT_NAME, 'Mon', '8');
  await expect(page.getByTestId('tsgrid-grand-total')).toContainText('8');

  // ── Step 4: Save → hours persist, QUIET toast, NO forced summary/view change ─
  await expect(saveBtn).toBeEnabled({ timeout: 5_000 });
  await saveBtn.click();
  await expect(visibleToast(page, /timesheet saved/i)).toBeVisible({ timeout: 15_000 });

  // Post-state: she STAYS on the editable grid (no view switch). The editable cell
  // is still an input; the weekly total reflects the persisted 8h; Draft pill shows.
  await expect(page.getByTestId('timesheets-save-status')).toHaveText('All changes saved', { timeout: 10_000 });
  await expect(page.locator('tbody tr').filter({ hasText: PROJECT_NAME })
    .getByRole('textbox', { name: new RegExp(`${PROJECT_NAME}.*Project level.*No discipline.*Mon hours`, 'i') })).toBeVisible();
  await expect(page.getByTestId('tsgrid-grand-total')).toContainText('8');

  // CW-6 (was AC-W3-N2): the approvals queue has ONE home at /approvals; Timesheets no longer
  // hosts an in-page queue. An Engineer (non-approver) sees neither the old queue toggle NOR the
  // approvers' cross-link — only the editable grid (the "stayed editable" goal is already proven
  // by the persisted cell + total above).
  await expect(page.getByRole('tab', { name: /approvals queue/i })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /approvals/i })).toHaveCount(0);

  // ── Step 5: Submit is now ENABLED (a Draft with persisted hours exists) ──────
  await expect(submitBtn).toBeEnabled({ timeout: 10_000 });
  await submitBtn.click();

  // Submit is a consequential state-lock and requires confirmation.
  const confirmDialog = page.getByRole('dialog');
  await expect(confirmDialog).toBeVisible();
  await confirmDialog.getByRole('button', { name: /submit week/i }).click();
  await expect(confirmDialog).not.toBeVisible({ timeout: 15_000 });

  // ── Step 6: Post-state — the week is read-only Submitted ─────────────────────
  await expect(page.getByText('Submitted', { exact: true })).toBeVisible({ timeout: 15_000 });
  // No editable hour inputs, no Add project, no Save, no Submit (read-only).
  await expect(page.locator('tbody input[type="text"]')).toHaveCount(0, { timeout: 10_000 });
  await expect(page.getByTestId('timesheets-add-project-control')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^save draft$/i })).not.toBeVisible({ timeout: 5_000 });
  await expect(page.getByRole('button', { name: /^submit (.* hours for )?week/i })).not.toBeVisible({ timeout: 5_000 });
});
