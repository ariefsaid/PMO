// @e2e-isolation: serial — the work-order safety section only renders while the organisation-wide safety-records switch is on; the shared fixture sets it for the run and restores the prior value. The run owns its project, crew, people and safety rows, deleted by the shared fixture.
/**
 * JOB-F23 — daily check-up (#2596). The safety officer records today's fitness check for the crew rostered on a work order.
 * Goal oracle: the checks show on that day's safety record, reached from the work order.
 */
import { test, expect } from '@playwright/test';
import { withSafetyCrew } from '../support/safetyCrewFixture';
import { openWorkOrderArea } from '../support/workOrderArea';

test.setTimeout(180_000);

test('JOB-F23 the safety officer records the crew\'s daily check-up and it shows on the day\'s safety record', async ({ page }) => {
  await withSafetyCrew('JOB-F23', 'f23', async ({ today, workOrderId, workers, safetyOfficer }) => {
    // 1. The safety officer starts today's record from the work order.
    await safetyOfficer.signIn(page);
    await page.goto(`/work-orders/${workOrderId}`);
    await openWorkOrderArea(page, 'documents');
    await page.getByTestId('safety-section').getByTestId('safety-new-day').click();
    await expect(page).toHaveURL(/\/safety-days\/new\?/, { timeout: 15_000 });

    // 2. The daily check-up: every rostered worker checked and fit.
    await page.getByRole('button', { name: 'Mark all crew members fit' }).click();
    await expect(page.getByTestId('safety-fitness-row')).toHaveCount(2, { timeout: 20_000 });
    await expect(page).toHaveURL(/\/safety-days\/[0-9a-f-]{36}$/, { timeout: 15_000 });
    await expect(page.getByTestId('safety-fitness')).toContainText(workers[0]);
    await expect(page.getByTestId('safety-fitness')).toContainText(workers[1]);
    await expect(page.getByTestId('safety-fitness-row').first()).toContainText('Fit');

    // 3. Goal: the check-up shows on that day's safety record as reached from the work order.
    await page.goto(`/work-orders/${workOrderId}`);
    await openWorkOrderArea(page, 'documents');
    const todayRow = page.locator(`[data-testid="safety-day-row"][data-date="${today}"]`);
    await expect(todayRow).toBeVisible({ timeout: 20_000 });
    await todayRow.getByRole('button', { name: 'Open' }).click();
    await expect(page.getByTestId('safety-fitness-row')).toHaveCount(2, { timeout: 20_000 });
    await expect(page.getByTestId('safety-fitness-row').first()).toContainText('Fit');
  });
});
