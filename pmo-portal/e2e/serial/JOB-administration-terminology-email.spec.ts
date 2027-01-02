// @e2e-isolation: serial — edits two organisation-wide settings and restores their original rows.
import { test, expect } from '@playwright/test';
import { login } from '../helpers';
import { localePatch, overrideProfile } from '../support/profile-override';
import { expectJobEvents, installJobTap } from '../support/jobAnalytics';
import { ok, serviceClient } from '../support/jobFixtures';

test('an Admin saves and reads back terminology and email event settings', async ({ page }) => {
  const db = serviceClient('JOB-administration-terminology-email');
  const profile = await db.from('profiles').select('org_id').eq('email', 'admin@acme.test').single();
  if (profile.error) throw profile.error;
  const org = profile.data.org_id;
  const term = await db.from('org_terminology').select('*').eq('org_id', org).eq('term_key', 'project').eq('locale', 'en').maybeSingle();
  const event = await db.from('email_event_settings').select('*').eq('org_id', org).eq('event_key', 'approval_request').maybeSingle();
  if (term.error) throw term.error;
  if (event.error) throw event.error;
  const singular = `Engagement ${Date.now()}`;
  const plural = `${singular}s`;
  await overrideProfile(page, localePatch('en'));
  try {
    await installJobTap(page);
    await login(page, 'admin@acme.test');
    await page.goto('/administration/terminology');
    const row = page.getByTestId('term-row-project-en');
    await row.getByLabel('Singular').fill(singular);
    await row.getByLabel('Plural').fill(plural);
    await expectJobEvents(page, 'CF-HR-5', ['user_job_started']);
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('button', { name: /^(Save changes|Saving…)$/ })).not.toBeVisible();
    await expect(page.getByText('Changes saved').first()).toBeVisible();
    await expectJobEvents(page, 'CF-HR-5', ['user_job_started', 'user_job_done']);
    await page.goto('/administration/email-notifications');
    const approval = page.getByRole('switch', { name: 'Approval requests' });
    await expect(approval).toBeVisible();
    const original = await approval.getAttribute('aria-checked');
    await approval.click();
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('button', { name: /^(Save changes|Saving…)$/ })).not.toBeVisible();
    await expect(page.getByText('Changes saved').first()).toBeVisible();
    await page.reload();
    await expect(approval).toHaveAttribute('aria-checked', original === 'true' ? 'false' : 'true');
    await page.goto('/administration/terminology');
    await expect(page.getByTestId('term-row-project-en').getByLabel('Singular')).toHaveValue(singular);
    await expect(page.getByTestId('term-row-project-en').getByLabel('Plural')).toHaveValue(plural);
  } finally {
    ok('remove test terminology', await db.from('org_terminology').delete().eq('org_id', org).eq('term_key', 'project').eq('locale', 'en'));
    if (term.data) ok('restore terminology', await db.from('org_terminology').insert(term.data));
    ok('remove test email event', await db.from('email_event_settings').delete().eq('org_id', org).eq('event_key', 'approval_request'));
    if (event.data) ok('restore email event', await db.from('email_event_settings').insert(event.data));
  }
});
