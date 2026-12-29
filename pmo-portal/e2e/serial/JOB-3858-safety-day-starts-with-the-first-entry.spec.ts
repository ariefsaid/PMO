// @e2e-isolation: serial — the safety records only render while the organisation-wide safety-records switch is on; the shared fixture sets it for the run and restores the prior value. The run owns its project, crew, people and safety rows, deleted by the shared fixture.
/**
 * JOB-3858 — the site supervisor opens today's safety day, leaves without an entry, then adds a permit (#3858).
 * Goal oracle: leaving creates no record; one press reaches the permit; the permit starts exactly one day, and the work
 * order's link then reads Draft.
 */
import { test, expect } from '@playwright/test';
import { need, ok, runId } from '../support/jobFixtures';
import { roleJobUser } from '../support/roleJobUser';
import { withSafetyCrew } from '../support/safetyCrewFixture';

test.setTimeout(180_000);

test('JOB-3858 the site supervisor opens a safety day without leaving a draft, then adds a permit', async ({ page }) => {
  await withSafetyCrew('JOB-3858', 's3858', async ({ svc, run, today, workOrderId }) => {
    const supervisor = await roleJobUser(svc, 'site_supervisor', runId('s3858-sup'), 'Engineer');
    const permitNumber = `PTW-${run}`;
    const daysOnRecord = async () =>
      need('safety days', await svc.from('safety_days').select('id').eq('work_order_id', workOrderId).eq('work_date', today)) as { id: string }[];
    const link = page.getByTestId('safety-today-open');
    const permit = page.getByTestId('safety-permit-row').filter({ hasText: permitNumber });
    try {
      // 1. The work order shows that today is not started. Opening the day and leaving records nothing.
      await supervisor.signIn(page);
      await page.goto(`/work-orders/${workOrderId}`);
      await expect(link).toContainText('Not started', { timeout: 20_000 });
      await link.click();
      await expect(page).toHaveURL(/\/safety-days\/new\?/, { timeout: 15_000 });
      await expect(page.getByTestId('safety-day-status')).toHaveAttribute('data-status', 'not_started', { timeout: 20_000 });
      await expect(page.getByText('Nothing is saved yet.')).toBeVisible();
      await expect(page.getByTestId('safety-submit')).toBeDisabled();
      await page.goBack();
      await expect(link).toContainText('Not started', { timeout: 20_000 });
      expect(await daysOnRecord()).toHaveLength(0);

      // 2. One press reaches the permit part.
      await link.click();
      await page.getByRole('navigation', { name: 'Go to' }).getByRole('button', { name: /^Permit to work/ }).click();
      await expect(page.getByTestId('safety-permits').getByRole('heading', { name: 'Permit to work' })).toBeInViewport();

      // 3. The permit is the first entry: it starts the day and is saved on it.
      await page.getByLabel('Permit number').fill(permitNumber);
      await page.getByTestId('safety-permit-add').click();
      await expect(permit).toBeVisible({ timeout: 15_000 });
      await expect(page).toHaveURL(/\/safety-days\/[0-9a-f-]{36}$/, { timeout: 15_000 });
      await expect(page.getByTestId('safety-day-status')).toHaveAttribute('data-status', 'draft');
      expect(await daysOnRecord()).toHaveLength(1);

      // 4. Goal: the work order says Draft, and its link opens the day with the permit.
      await page.goto(`/work-orders/${workOrderId}`);
      await expect(link).toContainText('Draft', { timeout: 20_000 });
      await link.click();
      await expect(permit).toBeVisible({ timeout: 20_000 });
    } finally {
      ok('safety days cleanup', await svc.from('safety_days').delete().eq('work_order_id', workOrderId));
      await supervisor.cleanup();
    }
  });
});
