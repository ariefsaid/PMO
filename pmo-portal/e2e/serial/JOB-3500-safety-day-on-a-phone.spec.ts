// @e2e-isolation: serial — the work-order safety section only renders while the organisation-wide safety-records switch is on; the shared fixture sets it for the run and restores the prior value. The run owns its project, crew, people, checklist questions and safety rows, deleted by the shared fixture.
/**
 * JOB-3500 — the safety officer records a day on a 390px phone (#3500): every part of the daily safety record, then the save.
 * Goal oracle: the saved day opens again from the work order, locked, with all five parts. On the way, no part of the form
 * runs past the side of the screen and the save action is wholly on the screen when the record opens.
 */
import { test, expect } from '@playwright/test';
import { waitForFonts } from '../helpers';
import { assertNoBleed } from '../support/layout-oracles';
import { withSafetyCrew } from '../support/safetyCrewFixture';
import { openWorkOrderArea } from '../support/workOrderArea';

const PHONE = { width: 390, height: 844 };

test.setTimeout(180_000);
test.use({ viewport: PHONE, hasTouch: true });

test('JOB-3500 the safety officer records and saves a safety day on a phone with no sideways scroll', async ({ page }) => {
  await withSafetyCrew('JOB-3500', 's3500', async ({ run, today, workOrderId, workers, questions, safetyOfficer }) => {
    const topic = `${run} working at height`;
    const permitNumber = `PTW-${run}`;
    const report = `${run} guard rail fixed before work started`;
    const status = page.getByTestId('safety-day-status');
    // The page area hides what runs past its side, so the document width alone cannot show it. This checks every element.
    const expectNoSidewaysScroll = async () => {
      await waitForFonts(page);
      await assertNoBleed(page, PHONE.width);
    };

    // 1. The safety officer starts today's record from the work order.
    await safetyOfficer.signIn(page);
    await page.goto(`/work-orders/${workOrderId}`);
    await openWorkOrderArea(page, 'documents');
    await page.getByTestId('safety-section').getByTestId('safety-new-day').click();
    await expect(page).toHaveURL(/\/safety-days\/new\?/, { timeout: 15_000 });

    // 2. The day that is not started fits the phone. The save action is on the screen, dimmed until the first entry.
    const save = page.getByTestId('safety-submit');
    await expect(save).toBeDisabled({ timeout: 20_000 });
    await expect(save).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId('safety-fitness-add')).toBeVisible();
    await expectNoSidewaysScroll();

    // 3. Fitness check: the whole crew is fit.
    await page.getByRole('button', { name: 'Mark all crew members fit' }).click();
    await expect(page.getByTestId('safety-fitness-row')).toHaveCount(workers.length, { timeout: 20_000 });
    await expect(save).toBeEnabled({ timeout: 15_000 });

    // 4. Toolbox talk with both workers present.
    const toolbox = page.getByTestId('safety-toolbox');
    await toolbox.getByLabel('Topic').fill(topic);
    await toolbox.getByLabel('Presenter').fill('Site supervisor');
    for (const worker of workers) await toolbox.getByRole('checkbox', { name: worker }).click();
    await page.getByTestId('safety-talk-save').click();
    await expect(page.getByTestId('safety-talk')).toContainText(topic, { timeout: 15_000 });

    // 5. Pre-work checklist.
    for (const question of questions) {
      const row = page.getByTestId('safety-checklist-row').filter({ hasText: question });
      await row.getByRole('combobox').selectOption({ label: 'Yes' });
      await expect(row).toHaveAttribute('data-answer', 'yes', { timeout: 15_000 });
    }

    // 6. Permit to work.
    const permits = page.getByTestId('safety-permits');
    await permits.getByLabel('Permit number').fill(permitNumber);
    await permits.getByLabel('Issued by').fill('Site supervisor');
    await page.getByTestId('safety-permit-add').click();
    await expect(page.getByTestId('safety-permit-row').filter({ hasText: permitNumber })).toBeVisible({ timeout: 15_000 });

    // 7. The officer's own report.
    await page.getByTestId('safety-officer').getByRole('textbox', { name: /^Report/ }).fill(report);
    await page.getByTestId('safety-officer-add').click();
    await expect(page.getByTestId('safety-officer-entry')).toContainText(report, { timeout: 15_000 });

    // 8. The filled record still fits, then the officer saves it. The confirmation's save is on the screen too.
    await expectNoSidewaysScroll();
    await save.click();
    const confirm = page.getByRole('dialog', { name: 'Lock this safety day?' }).getByRole('button', { name: 'Submit and lock' });
    await expect(confirm).toBeInViewport({ ratio: 1 });
    await confirm.click();
    await expect(status).toHaveAttribute('data-status', 'locked', { timeout: 15_000 });

    // 9. Goal: opened again from the work order, the day is locked and holds everything the officer recorded.
    await page.goto(`/work-orders/${workOrderId}`);
    await openWorkOrderArea(page, 'documents');
    const todayRow = page.locator(`[data-testid="safety-day-row"][data-date="${today}"]`);
    await expect(todayRow).toBeVisible({ timeout: 20_000 });
    await todayRow.getByRole('button', { name: 'Open' }).click();
    await expect(status).toHaveAttribute('data-status', 'locked', { timeout: 20_000 });
    await expect(page.getByTestId('safety-fitness-row')).toHaveCount(workers.length);
    await expect(page.getByTestId('safety-talk')).toContainText(topic);
    for (const question of questions) {
      await expect(page.getByTestId('safety-checklist-row').filter({ hasText: question })).toHaveAttribute('data-answer', 'yes');
    }
    await expect(page.getByTestId('safety-permit-row').filter({ hasText: permitNumber })).toBeVisible();
    await expect(page.getByTestId('safety-officer-entry')).toContainText(report);
  }, { questions: ['Area barricaded', 'Tools inspected'] });
});
