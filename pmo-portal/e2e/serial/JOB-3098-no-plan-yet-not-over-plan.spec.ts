// @e2e-isolation: serial — sets the organisation's material-request approval chain (an org-wide singleton) to one Engineer step and restores the prior chain in finally; its own project, work order, allowance, stock item and delivery location keep the rest isolated.
// JOB-3098 (material person): a work order nobody has planned yet says "No plan yet", never "Over plan"; the reason is still asked.
import { test, expect, type Page } from '@playwright/test';
import { makeItem, runSuffix, userClient } from '../support/stockFixture';
import { cleanupAll, need, ok, ORG_ID, projectWithWorkOrders, serviceClient } from '../support/jobFixtures';
import { roleJobUser } from '../support/roleJobUser';
import { pickComboboxOption, exactly } from '../helpers';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
test.setTimeout(180_000);

async function pick(page: Page, label: RegExp, option: string) {
  await page.getByRole('combobox', { name: label }).click();
  await page.getByRole('option', { name: option }).click();
}

test('JOB-3098 a request on a work order with no plan says "No plan yet", never "Over plan"', async ({ page }) => {
  const admin = serviceClient('JOB-3098');
  const sfx = runSuffix();
  let ownProjectId = '';
  let woIds: string[] = [];
  let requestId = '';
  let priorChain: unknown[] | null = null;
  const requester = await roleJobUser(admin, 'material_coordinator', `JOB3098-${sfx}-req`);

  try {
    const fx = await projectWithWorkOrders(admin, `JOB3098-${sfx}`, ['Concrete']);
    ownProjectId = fx.projectId; woIds = fx.workOrders.map((w) => w.id);
    const wo = fx.workOrders[0];
    const adminUser = await userClient('admin@acme.test');
    ok('site location', await admin.from('stock_warehouses').insert({ code: `E2E-S${sfx}`, name: `E2E site ${sfx}`, kind: 'site', project_id: ownProjectId, org_id: ORG_ID }));
    const item = await makeItem(adminUser, sfx, 'P');
    priorChain = need('prior chain', await admin.from('approval_chain_steps').select('position, role, job_role, label, only_over_plan').eq('org_id', ORG_ID).order('position'));
    ok('chain', await adminUser.rpc('mrq_set_chain', { p_steps: [{ job_role: 'engineer', label: 'Engineer check', only_over_plan: false }] }));

    await requester.signIn(page);
    await page.goto('/material-requests/new');
    await pickComboboxOption(page, page, /^project/i, exactly(`JOB3098-${sfx} project`), `JOB3098-${sfx} project`);
    await pick(page, /^work order/i, `${wo.number} · ${wo.title}`);
    await pickComboboxOption(page, page, /^item/i, exactly(item.name), item.code);
    await page.getByLabel(/^quantity/i).fill('5');
    await expect(page.getByTestId('mrq-no-plan')).toContainText('No plan yet');
    await expect(page.getByTestId('mrq-plan')).not.toContainText('Over plan');
    // This job role may not plan, so the way to plan is a name to ask, not a link.
    await expect(page.getByTestId('mrq-no-plan-hint')).toContainText('Ask an Engineer');

    await page.getByRole('button', { name: 'Send for approval' }).click();
    await expect(page.getByText(/give a reason/i)).toBeVisible();
    await page.getByLabel(/why do you need this without a plan/i).fill('Urgent repair');
    await page.getByRole('button', { name: 'Send for approval' }).click();
    await expect(page).toHaveURL(/\/material-requests\/[0-9a-f-]{36}$/, { timeout: 20_000 });
    requestId = page.url().split('/').pop() ?? '';
    await expect(page.getByText(/No plan yet: Urgent repair/)).toBeVisible();
    await expect(page.getByText(/Over plan/)).toHaveCount(0);
  } finally {
    if (priorChain) {
      ok('restore chain', await admin.from('approval_chain_steps').delete().eq('org_id', ORG_ID));
      if (priorChain.length > 0) {
        ok('restore chain rows', await admin.from('approval_chain_steps').insert(
          priorChain.map((s) => ({ ...(s as Record<string, unknown>), org_id: ORG_ID })) as never));
      }
    }
    if (requestId) await admin.from('material_requests').delete().eq('id', requestId);
    await admin.from('stock_warehouses').delete().eq('code', `E2E-S${sfx}`);
    await cleanupAll(admin, [
      ['work_orders', 'id', woIds],
      ['projects', 'id', ownProjectId ? [ownProjectId] : []],
    ]).catch(() => undefined);
    await requester.cleanup();
  }
});
