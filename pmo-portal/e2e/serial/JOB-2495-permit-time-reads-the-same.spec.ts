// @e2e-isolation: serial — the safety records only render while the organisation-wide safety-records switch is on; the shared fixture sets it for the run and restores the prior value. The run owns its project, crew, people and safety rows, deleted by the shared fixture.
/**
 * JOB-2495 — the safety officer records a permit that starts at 07:00 (#2495).
 * Goal oracle: the time reads the same in the form and on the saved permit, in English (07:00) and in Indonesian (07.00).
 */
import { test, expect } from '@playwright/test';
import { ok } from '../support/jobFixtures';
import { withSafetyCrew } from '../support/safetyCrewFixture';

test.setTimeout(180_000);

test('JOB-2495 a permit made at 07:00 shows the same time in the form and after saving, in English and Indonesian', async ({ page }) => {
  await withSafetyCrew('JOB-2495', 's2495', async ({ svc, run, today, workOrderId, safetyOfficer }) => {
    await safetyOfficer.signIn(page);
    for (const { locale, time, typed, number } of [
      { locale: 'en', time: '07:00', typed: '07:00', number: `PTW-EN-${run}` },
      { locale: 'id', time: '07.00', typed: '7.00', number: `PTW-ID-${run}` },
    ]) {
      ok(`language ${locale}`, await svc.from('profiles').update({ locale, number_locale: locale === 'id' ? 'id-ID' : 'en-US' }).eq('id', safetyOfficer.id));
      await page.goto(`/safety-days/new?workOrder=${workOrderId}&date=${today}`);
      await expect(page.locator('html')).toHaveAttribute('lang', locale, { timeout: 20_000 });
      const permits = page.getByTestId('safety-permits');
      const from = permits.getByLabel(locale === 'id' ? 'Jam mulai' : 'From time');

      // 1. The form offers seven o'clock, written as this language writes a time, and takes it typed that way.
      await expect(from).toHaveValue(time, { timeout: 20_000 });
      await from.fill(typed);
      await from.press('Tab');
      await expect(from).toHaveValue(time);

      // 2. Save. The permit on the day says the time the form said.
      await permits.getByLabel(locale === 'id' ? 'Nomor izin' : 'Permit number').fill(number);
      await page.getByTestId('safety-permit-add').click();
      await expect(page.getByTestId('safety-permit-row').filter({ hasText: number })).toContainText(` ${time} – `, { timeout: 15_000 });
    }
  });
});
