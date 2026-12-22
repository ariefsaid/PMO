// @e2e-isolation: self-isolated — dedicated engineer tse-021-eng@acme.test + own week; self-cleans.
import { test, expect, type Page } from '@playwright/test';
import { login, visibleToast, waitForFonts } from './helpers';
import { overrideProfile } from './support/profile-override';

// AC-TSE-021 — Engineer logs, edits, deletes, and submits a timesheet week via the real stack.
//
// Journey (Given/When/Then per spec §5 AC-TSE-021, FR-TSE-001/003/006/008/011/012): Mobile 390×844 completion is the rendered oracle.
//   Given a signed-in Engineer on a week with NO existing timesheet,
//   When they add "Acme Internal Platform" (P003, Ongoing Project), enter 8h Mon + 6h Tue, Save
//     → Draft is created on first Save; totals reflect the persisted state.
//   When they change Mon to 4 and Save again
//     → edit round-trips through the DB; weekly total is 10h.
//   When they delete the row via the destructive ConfirmDialog
//     → row is gone; total 0.0h.
//   When they re-add + enter 8h Mon, Save, then Submit
//     → grid is read-only (no spinbutton inputs, no Add project, no Save).
//
// Seed-collision guard (binding): AC-911 operates on the seeded 2026-06-01 Draft sheet.
// This journey steps FORWARD from today until it finds an empty editable grid, then
// builds fresh on "Acme Internal Platform" (not present in the seeded 2026-06-01 week).
//
// ISOLATION FIX (Task 3c): uses dedicated engineer tse-021-eng@acme.test (seed profile c1)
// with its own per-week timesheet space, so it never collides with the shared
// engineer@acme.test or AC-IXD-TS-001's ts-colocated-eng@acme.test.

// Increase the per-test timeout: the journey has 9 steps with real DB round-trips.
test.setTimeout(120_000);

const ENGINEER = 'tse-021-eng@acme.test';
const PROJECT_NAME = 'Acme Internal Platform';

/** Pin the signed-in persona's resolved locale to en for this journey, whatever the shared DB says.
 *  Read-only route rewrite (no DB write) — same pattern as UXS-013/AC-BUPOT-021 — because the
 *  journey's English assertions describe the en surface; id parity is covered at the component layer. */
/** The "Add a project" picker is a searchable combobox that keeps showing its prompt, so choose the row and see the list close. */
async function addProjectFromPicker(page: Page, name: string): Promise<void> {
  await page.getByTestId('timesheets-add-project-control').getByRole('button', { name: 'Add row' }).click();
  await page.getByRole('combobox', { name: 'Add a project' }).click();
  await expect(page.getByTestId('combo-loading')).toHaveCount(0, { timeout: 30_000 });
  const listbox = page.getByRole('listbox');
  await expect(listbox).toBeVisible({ timeout: 30_000 });
  await page.getByRole('combobox', { name: /^(search|cari) /i }).fill(name);
  await listbox.getByRole('option', { name: new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }).first().click();
  await expect(listbox).toBeHidden({ timeout: 10_000 });
  await page.locator('#timesheets-new-row').getByRole('button', { name: 'Add this row' }).click();
}

async function pinEnglishLocale(page: Page) {
  await overrideProfile(page, { locale: 'en' });
}

/** Navigate forward week-by-week until the grid is empty (no rows) and editable. */
async function stepToEmptyWeek(page: Page, maxWeeks = 26): Promise<void> {
  for (let attempt = 0; attempt < maxWeeks; attempt++) {
    // Wait for loading to finish.
    await expect(page.getByTestId('timesheets-loading')).not.toBeVisible({ timeout: 15_000 });

    const addProject = page.getByTestId('timesheets-add-project-control').getByRole('button', { name: 'Add row' });
    const gridRow = page.locator('[data-testid^="tsgrid-row-total-"]').first();

    const addVisible = await addProject.isVisible().catch(() => false);
    const hasRows = await gridRow.isVisible().catch(() => false);

    if (addVisible && !hasRows) {
      // Found an empty editable week.
      return;
    }
    // Either read-only, or editable with rows — step forward.
    await page.getByRole('button', { name: /next week/i }).click();
    await page.waitForTimeout(400); // let the week-nav re-render settle
  }
  throw new Error('Could not find an empty editable week within the search window');
}

/** Wait for a success toast. Use .first() to handle multiple stacked toasts. */
async function expectSaveToast(page: Page): Promise<void> {
  await expect(visibleToast(page, /timesheet saved/i)).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(300);
}

/**
 * Fill an hour cell in the editable grid. Re-locates the input on every call to
 * avoid stale-reference issues across React re-renders triggered by query refetches.
 */
async function fillHourCell(page: Page, projectName: string, dayLabel: string, value: string): Promise<void> {
  const dayIndex = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(dayLabel);
  await page.getByTestId(`tsgrid-day-${dayIndex}`).click();
  const input = page.getByRole('textbox', { name: new RegExp(`${projectName}.*Project level.*No discipline.*${dayLabel} hours`, 'i') });
  await expect(input).toBeVisible({ timeout: 10_000 });
  await expect(input).toBeEnabled();
  await input.fill(value);
}

test('AC-TSE-021 engineer logs, edits, deletes, submits a week through the real stack', async ({ page }) => {

  // ── Step 1: Sign in as Engineer and navigate to Timesheets ──────────────────
  await pinEnglishLocale(page);
  await login(page, ENGINEER);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/timesheets');
  await waitForFonts(page);

  // Wait for the loading skeleton to resolve.
  await expect(page.getByTestId('timesheets-loading')).not.toBeVisible({ timeout: 15_000 });

  // ── Step 2: Navigate forward to an empty, editable week ─────────────────────
  // Click Next week once to leave the seeded 2026-06-01 week (owned by AC-911),
  // then keep stepping until we find an empty editable grid.
  await page.getByRole('button', { name: /next week/i }).click();
  await page.waitForTimeout(400);

  await stepToEmptyWeek(page);

  // Verify the "Add a project" picker is present (editable empty state).
  await expect(page.getByTestId('timesheets-add-project-control').getByRole('button', { name: 'Add row' })).toBeVisible({ timeout: 10_000 });

  // ── Step 3: Add project "Acme Internal Platform" ────────────────────────────
  await addProjectFromPicker(page, 'Acme Internal Platform');

  // A new editable row should appear for Acme Internal Platform.
  await expect(page.getByTestId('tsgrid-mobile').getByText(PROJECT_NAME, { exact: true })).toBeVisible({ timeout: 5_000 });

  // ── Step 4: Enter hours across two projects ──────────────────────────────────
  await fillHourCell(page, PROJECT_NAME, 'Mon', '8');
  await fillHourCell(page, PROJECT_NAME, 'Tue', '6');
  await expect(page.getByTestId('tsgrid-daily-total-0')).toHaveText('8');
  await expect(page.getByTestId('tsgrid-daily-total-1')).toHaveText('6');
  await page.getByTestId('tsgrid-day-0').click();
  await expect(page.getByRole('textbox', { name: /Acme Internal Platform.*Project level.*No discipline.*Mon hours/i })).toHaveValue('8');
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const input = page.getByRole('textbox', { name: /Acme Internal Platform.*Project level.*No discipline.*Mon hours/i });
    expect((await input.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
  await addProjectFromPicker(page, 'Innovate Corp HQ Fit-Out');
  await expect(page.getByTestId('tsgrid-mobile').getByText('Innovate Corp HQ Fit-Out', { exact: true })).toBeVisible({ timeout: 5_000 });
  await fillHourCell(page, 'Innovate Corp HQ Fit-Out', 'Wed', '4');

  // Live total should reflect 18h before saving across both projects. While the week is editable on a
  // phone, the one weekly total sits beside Save/Submit in the thumb bar (#design-1115).
  const liveWeekTotal = page.getByTestId('timesheets-mobile-action-strip');
  await expect(liveWeekTotal).toContainText('18 hours this week');

  // ── Step 5: Save — Draft is created on first Save (FR-TSE-011) ──────────────
  const saveBtn = page.getByRole('button', { name: /^save draft$/i });
  await expect(saveBtn).toBeEnabled({ timeout: 5_000 });
  await saveBtn.click();

  // Success toast confirms the write went through.
  await expectSaveToast(page);

  // Weekly total reflects persisted state: 18 hours across both projects.
  await expect(liveWeekTotal).toContainText('18 hours this week');

  // "All changes saved" confirms a sheet now exists (FR-TSE-003 — created on Save).
  await expect(page.getByTestId('timesheets-save-status')).toHaveText('All changes saved', { timeout: 10_000 });

  // ── Step 6: Edit — change Mon from 8 to 4, re-Save (FR-TSE-006/012) ─────────
  // After save + query refetch, re-locate the Monday input to avoid stale reference.
  await fillHourCell(page, PROJECT_NAME, 'Mon', '4');

  // Weekly total live-updates to 14 before saving.
  await expect(liveWeekTotal).toContainText('14 hours this week');

  await saveBtn.click();
  await expectSaveToast(page);

  // Persisted weekly total = 14h across both projects.
  await expect(liveWeekTotal).toContainText('14 hours this week');

  // ── Step 7: Delete the project row via the destructive ConfirmDialog ─────────
  // (FR-TSE-008 — mandatory ConfirmDialog before removing row)
  await page.getByRole('button', { name: new RegExp(`delete ${PROJECT_NAME} row`, 'i') }).click();

  // A destructive ConfirmDialog (alertdialog) must open before any row is removed.
  const alertDialog = page.getByRole('alertdialog');
  await expect(alertDialog).toBeVisible({ timeout: 5_000 });

  // The row is still present while the dialog is open — no write yet (FR-TSE-008).
  await expect(page.getByTestId('tsgrid-mobile').getByText(PROJECT_NAME, { exact: true })).toBeVisible();

  // Confirm the deletion.
  await alertDialog.getByRole('button', { name: /delete row/i }).click();

  // Dialog closes and row is gone (FR-TSE-008 — deletion round-trips to DB).
  await expect(alertDialog).not.toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('tsgrid-mobile').getByText(PROJECT_NAME, { exact: true })).not.toBeVisible({ timeout: 15_000 });

  // The other project's saved 4 hours remain after deleting this project row.
  await expect(liveWeekTotal).toContainText('4 hours this week');

  // ── Step 8: Re-add, complete a two-project week, then Submit ────────────────
  // Wait for the query invalidation + refetch to settle before re-adding.
  // The picker becomes available again once editRows reflects the empty server state.
  await expect(page.getByTestId('timesheets-add-project-control').getByRole('button', { name: 'Add row' })).toBeVisible({ timeout: 15_000 });

  // Re-add the project.
  await addProjectFromPicker(page, 'Acme Internal Platform');

  // Wait for the new row to be stable before filling cells.
  await expect(page.getByTestId('tsgrid-mobile').getByText(PROJECT_NAME, { exact: true })).toBeVisible({ timeout: 5_000 });

  // Fill Monday, retain the other project's Tuesday hours, and submit without a Save-first step.
  await fillHourCell(page, PROJECT_NAME, 'Mon', '8');
  await expect(liveWeekTotal).toContainText('12 hours this week');

  // An invalid draft carries its field error and stays gated from submission.
  await page.getByTestId('tsgrid-day-6').click();
  const lastInput = page.getByRole('textbox', { name: /Innovate Corp HQ Fit-Out.*Project level.*No discipline.*Sun hours/i });
  await lastInput.fill('25');
  await expect(lastInput).toHaveAttribute('aria-invalid', 'true');
  const lastError = page.locator('[role="alert"]').filter({ hasText: '0–24 only' });
  await expect(lastError).toBeVisible();
  const submitBtn = page.getByTestId('timesheets-mobile-action-strip').getByRole('button', { name: /^submit (.* hours for )?week/i });
  await expect(submitBtn).toBeVisible();
  await expect(submitBtn).toBeDisabled(); // Invalid hours remain gated; the error is still visible.

  // Restore the full phone viewport and correct the invalid draft before submission.
  await page.setViewportSize({ width: 390, height: 844 });
  await lastInput.fill('0');
  await expect(lastInput).not.toHaveAttribute('aria-invalid', 'true');
  await expect(submitBtn).toBeEnabled();

  // Submit: mobile action opens the existing confirmation; dirty hours auto-save first.
  await expect(submitBtn).toBeVisible({ timeout: 10_000 });
  await submitBtn.click();

  // Submit ConfirmDialog opens (role="dialog" because tone="default").
  const submitDialog = page.getByRole('dialog');
  await expect(submitDialog).toBeVisible({ timeout: 5_000 });
  await submitDialog.getByRole('button', { name: /submit week/i }).click();

  // Dialog closes.
  await expect(submitDialog).not.toBeVisible({ timeout: 15_000 });

  // ── Step 9: Assert post-submit: grid is read-only (FR-TSE-002) ──────────────
  // "Submitted" pill appears.
  await expect(page.getByText('Submitted', { exact: true })).toBeVisible({ timeout: 15_000 });

  // No editable hour inputs: the TimesheetGrid is now in read-only mode
  // (cells render as <div> elements, not <input> elements).
  await expect(page.getByRole('textbox')).toHaveCount(0, { timeout: 10_000 });

  // No "Add project" picker (read-only = no write affordances).
  await expect(page.getByTestId('timesheets-add-project-control')).toHaveCount(0);

  // Completion controls are removed after submission; the saved week remains visible.
  await expect(page.getByRole('button', { name: 'Save draft' })).not.toBeVisible({ timeout: 5_000 });
  await expect(page.getByTestId('timesheets-mobile-action-strip')).toHaveCount(0);
  await expect(page.getByTestId('tsgrid-grand-total')).toContainText('12');
  const mobileGrid = page.getByTestId('tsgrid-mobile');
  await page.getByTestId('tsgrid-day-0').click();
  await expect(mobileGrid.locator('[aria-label^="Acme Internal Platform,"][aria-label$="Mon hours"]')).toHaveText('8 hours');
  await page.getByTestId('tsgrid-day-2').click();
  await expect(mobileGrid.locator('[aria-label^="Innovate Corp HQ Fit-Out,"][aria-label$="Wed hours"]')).toHaveText('4 hours');
});
