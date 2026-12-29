// @e2e-isolation: self-isolated — owns its project-control-manager login and its project; deletes them in finally.
/** #3849: at 1280 and 1440 px the Project Control Manager reads each contract card whole: short on the card, full amount on focus. */
import { test, expect } from '@playwright/test';
import { dropProject, need, ORG_ID, runId, serviceClient } from './support/jobFixtures';
import { expectShortCardMoney } from './support/cardFigure';
import { roleJobUser } from './support/roleJobUser';

test.setTimeout(120_000);

test('JOB-3849 the project control manager reads a 97 billion rupiah contract without a cut figure', async ({ page }) => {
  const db = serviceClient('JOB-3849');
  const run = runId('job3849');
  const pcm = await roleJobUser(db, 'project_control_manager', run);
  let projectId = '';
  try {
    projectId = need('project', await db.from('projects').insert({
      org_id: ORG_ID, name: `${run} project`, status: 'Ongoing Project', currency: 'IDR', contract_value: 97_271_964_000,
      tax_treatment: 'exclusive', tax_amount: 0, tax_rate: 0,
    }).select('id').single()).id;
    await pcm.signIn(page);
    for (const viewport of [{ width: 1280, height: 720 }, { width: 1440, height: 900 }]) {
      await page.setViewportSize(viewport);
      await page.goto(`/projects/${projectId}/contract`);
      const contractValue = page.getByRole('list', { name: 'Contract', exact: true }).getByRole('listitem').first();
      await expectShortCardMoney(contractValue, /97[.,]3/, /97[.,]271[.,]964[.,]000/);
      await expect(contractValue).toHaveAccessibleName(/97[.,]271[.,]964[.,]000/);
    }
  } finally {
    if (projectId) await dropProject(db, projectId, []);
    await pcm.cleanup();
  }
});
