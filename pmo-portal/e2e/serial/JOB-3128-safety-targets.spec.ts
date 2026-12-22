// @e2e-isolation: serial — changes the organisation's safety targets and switch, restoring both in finally.
import { test, expect } from '@playwright/test';
import { ORG_ID, need, ok, runId, serviceClient } from '../support/jobFixtures';
import { roleJobUser } from '../support/roleJobUser';
import { chooseOption } from '../helpers';

test.setTimeout(120_000);

test('a safety officer compares monthly figures with the organisation targets', async ({ page }) => {
  const svc = serviceClient('JOB-3128');
  const officer = await roleJobUser(svc, 'safety_officer', runId('s3128'), 'Engineer');
  let before: { safety_records_enabled: boolean; safety_targets: unknown } | null = null;
  let projectId = '';
  try {
    before = need('read settings', await svc.from('organizations').select('safety_records_enabled, safety_targets').eq('id', ORG_ID).single());
    ok('set targets', await svc.from('organizations').update({ safety_records_enabled: true, safety_targets: { nearMisses: 3, lostTimeIncidents: 0 } }).eq('id', ORG_ID));
    const name = runId('safety-target-project');
    projectId = need('project', await svc.from('projects').insert({ org_id: ORG_ID, name, status: 'Ongoing Project', currency: 'USD' }).select('id').single()).id;
    await officer.signIn(page);
    await page.goto('/safety');
    await chooseOption(page, page, /^Project/, name, name, name);
    // A month with no incidents says so in one line; the client view lists every figure beside its target, zeros included.
    await expect(page.getByTestId('safety-off-track')).toContainText('No incidents recorded this month.');
    await page.getByRole('button', { name: 'Client view' }).click();
    await expect(page.getByTestId('safety-figure-nearMisses')).toHaveText('0');
    await expect(page.getByTestId('safety-target-nearMisses')).toHaveText('Organisation target: 3');
    await expect(page.getByTestId('safety-target-lostTimeIncidents')).toHaveText('Organisation target: 0');
  } finally {
    try {
      if (projectId) ok('project cleanup', await svc.from('projects').delete().eq('id', projectId));
    } finally {
      try {
        if (before) ok('restore settings', await svc.from('organizations').update({ safety_records_enabled: before.safety_records_enabled, safety_targets: before.safety_targets }).eq('id', ORG_ID));
      } finally {
        await officer.cleanup();
      }
    }
  }
});
