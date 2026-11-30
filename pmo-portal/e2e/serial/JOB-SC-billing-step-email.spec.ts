// @e2e-isolation: serial — turns the organisation-wide billing-step email event on and restores its prior value in afterEach; the claim and its steps belong to a project this run owns.
/**
 * Scope 3.4.7 as the job roles. The Administrator switches billing-step emails on (Administration → Organization integrations → Email notifications).
 * The Billing Officer completes a claim's first step; the next step's owner (the project manager, by role) is told in the app and the app
 * queues the email addressed to that person. The mailbox itself is outside the browser (no mail sender on the local stack), so the last leg
 * asserts the queued email's recipient and reason, as JOB-A7 does for approvals.
 */
import { test, expect } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ORG_ID, need, runId, serviceClient } from '../support/jobFixtures';
import { roleJobUser } from '../support/roleJobUser';
import { cleanupBilling, createBillingFixture, raiseClaimAndOpen, setStageTemplate, type BillingFixture } from '../support/billingFixture';

test.setTimeout(180_000);

let admin: SupabaseClient;
let fx: BillingFixture | undefined;
let prior: { enabled: boolean; extra_roles: string[] } | null = null;
let people: Awaited<ReturnType<typeof roleJobUser>>[] = [];

test.afterEach(async () => {
  if (admin) {
    for (const p of people) await admin.from('email_outbox').delete().eq('recipient_id', p.id);
    await cleanupBilling(admin, fx); fx = undefined;
    if (prior === null) await admin.from('email_event_settings').delete().eq('org_id', ORG_ID).eq('event_key', 'billing_step');
    else await admin.from('email_event_settings').upsert({ org_id: ORG_ID, event_key: 'billing_step', enabled: prior.enabled, extra_roles: prior.extra_roles });
  }
  for (const p of people.splice(0)) { await admin.from('notifications').delete().eq('owner_id', p.id); await p.cleanup(); }
  prior = null;
});

test('JOB-SC-3.4.7 the next billing step owner is told in the app and an email is queued for them once the billing officer completes the step', async ({ page }) => {
  admin = serviceClient('JOB-SC-3.4.7');
  const run = runId('sc347');
  prior = (await admin.from('email_event_settings').select('enabled, extra_roles').eq('org_id', ORG_ID).eq('event_key', 'billing_step').maybeSingle()).data ?? null;
  const administrator = await roleJobUser(admin, 'administrator', `${run}-admin`);
  const billing = await roleJobUser(admin, 'billing_officer', `${run}-bill`);
  const pm = await roleJobUser(admin, 'project_manager', `${run}-pm`);
  people = [administrator, billing, pm];

  // 1. The Administrator switches the billing-step email on.
  await administrator.signIn(page);
  await page.goto('/administration/integrations');
  await page.getByRole('button', { name: 'Organization settings', exact: true }).click();
  const toggle = page.getByRole('switch', { name: 'Billing steps' });
  await expect(toggle).toBeVisible({ timeout: 20_000 });
  if (!(await toggle.isChecked())) {
    await toggle.click();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
  }
  await expect.poll(async () => (await admin.from('email_event_settings').select('enabled').eq('org_id', ORG_ID).eq('event_key', 'billing_step').single()).data?.enabled).toBe(true);

  // 2. A claim with two steps; the second belongs to the project manager's role.
  fx = await createBillingFixture(admin, run);
  await setStageTemplate(admin, fx.projectId, [{ name: 'Joint survey report', documents: [{ name: 'Survey report', required: false }] }, { name: 'Client approval', clientSide: true }]);
  await admin.from('projects').update({ project_manager_id: pm.id }).eq('id', fx.projectId).throwOnError();
  await billing.signIn(page);
  await raiseClaimAndOpen(page, fx, '4');
  const claimId = need('claim', await admin.from('progress_claims').select('id').eq('project_id', fx.projectId).single()).id as string;
  await admin.from('claim_billing_stages').update({ owner_role: 'Project Manager' }).eq('claim_id', claimId).eq('project_id', fx.projectId).eq('position', 2).throwOnError();
  await page.goto(`/projects/${fx.projectId}/contract?open=${claimId}&openType=billingClaim`);
  const drawer = page.getByRole('dialog');
  await drawer.getByRole('button', { name: 'Complete Joint survey report' }).click();
  await expect(drawer.getByRole('listitem', { name: 'Client approval' })).toContainText('Current', { timeout: 20_000 });

  // 3. The app queued the email for that owner, for this reason...
  await expect.poll(async () => (await admin.from('email_outbox').select('event_key').eq('recipient_id', pm.id)).data ?? [], { timeout: 20_000 }).toContainEqual({ event_key: 'billing_step' });
  // ...and the same owner finds the step waiting in the app.
  await pm.signIn(page);
  await page.goto('/');
  await expect(page.getByRole('link', { name: /billing step waiting on your role/i })).toBeVisible({ timeout: 20_000 });
});
