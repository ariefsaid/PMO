// @e2e-isolation: serial — enables the organisation-wide safety switch and restores it after the journey.
import { test, expect } from '@playwright/test';
import { ORG_ID, need, ok, runId, serviceClient } from '../support/jobFixtures';
import { roleJobUser } from '../support/roleJobUser';

test('a safety officer changes the summary month and opens the client view', async ({ page }) => {
  const svc = serviceClient('JOB-safety-hub-order');
  const officer = await roleJobUser(svc, 'safety_officer', runId('safety-hub'), 'Engineer');
  let before: boolean | undefined;
  try {
    const org = need('read safety switch', await svc.from('organizations').select('safety_records_enabled').eq('id', ORG_ID).single());
    before = org.safety_records_enabled;
    ok('enable safety', await svc.from('organizations').update({ safety_records_enabled: true }).eq('id', ORG_ID));
    await officer.signIn(page);
    await page.goto('/safety');
    await expect(page.getByTestId('safety-figures')).toBeVisible();
    const month = page.getByLabel('Month');
    await month.fill('2025-03-01');
    await month.blur();
    await expect(page.getByTestId('safety-figures')).toBeVisible();
    await page.getByTestId('safety-client-view').click();
    await expect(page).toHaveURL(/view=client/);
    await expect(page.getByTestId('safety-figures')).toBeVisible();
    await expect(page.getByLabel('Month')).toHaveValue(/Mar|2025-03-01/i);
    await expect(page.getByRole('combobox', { name: 'Project' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Print' })).toBeVisible();
  } finally {
    try {
      if (before !== undefined) ok('restore safety switch', await svc.from('organizations').update({ safety_records_enabled: before }).eq('id', ORG_ID));
    } finally {
      await officer.cleanup();
    }
  }
});
