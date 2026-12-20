// @e2e-isolation: serial — changes the seed organisation's crew report deadline and restores it in finally.
import { expect, test } from '@playwright/test';
import { pinEnglishLocale, signIn, visibleToast } from '../helpers';
import { need, ok, ORG_ID, runId, serviceClient } from '../support/jobFixtures';

// AC-MBP-018 exercises Finance saving the target. This journey checks the Admin entry points.
test('Admin opens the billing target, steps and crew tool reports from Administration', async ({ page }) => {
  await pinEnglishLocale(page);
  await signIn(page, 'admin@acme.test', { goto: '/administration/users' });
  const nav = page.getByRole('navigation', { name: 'Administration sections' });
  await nav.getByRole('link', { name: 'Billing target and currency' }).click();
  await expect(page).toHaveURL(/\/finance\/billing-plan(?:\?|$)/);
  await page.getByTestId('billing-plan-settings-button').click();
  await expect(page.getByRole('dialog').getByLabel('Default monthly target')).toBeVisible();
  await page.goto('/administration/users');
  await nav.getByRole('link', { name: 'Billing steps' }).click();
  await expect(page).toHaveURL(/\/finance\/billing-board(?:\?|$)/);
  await expect(page.getByRole('heading', { name: 'Billing board', exact: true })).toBeVisible();
  await page.goto('/administration/users');
  await nav.getByRole('link', { name: 'Crew tool reports' }).click();
  await expect(page).toHaveURL(/\/crews\?view=tools/);
  await expect(page.getByLabel('Due in days').or(page.getByText('No crews yet. Add a crew first.'))).toBeVisible();
});

test('Project Manager changes the crew tool deadline on the work page and reads it back', async ({ page }) => {
  const db = serviceClient('JOB-administration-work-links');
  const prior = await db.from('org_crew_tool_settings').select('coordinator_id,task_due_days').eq('org_id', ORG_ID).maybeSingle();
  ok('read original deadline', prior);
  const days = prior.data?.task_due_days === 4 ? '5' : '4';
  const code = runId('E10');
  const crew = need('create crew', await db.from('crews').insert({ org_id: ORG_ID, code, name: code }).select('id').single());
  try {
    await pinEnglishLocale(page);
    await signIn(page, 'pm@acme.test', { goto: '/crews' });
    await page.goto('/crews?view=tools');
    const field = page.getByRole('textbox', { name: 'Due in days' });
    const save = page.getByRole('button', { name: 'Save', exact: true });
    await expect(save).toBeEnabled();
    await field.fill(days);
    await save.click();
    await expect(visibleToast(page, 'Coordinator saved')).toBeVisible();
    await page.reload();
    await expect(field).toHaveValue(days);
  } finally {
    const restored = prior.data
      ? await db.from('org_crew_tool_settings').update(prior.data).eq('org_id', ORG_ID)
      : await db.from('org_crew_tool_settings').delete().eq('org_id', ORG_ID);
    ok('remove crew', await db.from('crews').delete().eq('id', crew.id));
    ok('restore deadline', restored);
  }
});
