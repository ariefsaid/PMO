// @e2e-isolation: self-isolated — owns a project, a Draft purchase and one disposable quality-inspector login; all deleted in afterEach.
/** JOB-3135 — a quality inspector who raised a Draft purchase submits it for approval from the purchases list row menu,
 *  without opening the full page. The goal: the purchase leaves Draft and waits for an approver. */
import { test, expect } from '@playwright/test';
import { serviceClient, ownProject, dropProject, runId } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';
import { createProcurementFixture } from './procurement-fixture';

test.setTimeout(180_000);

const admin = serviceClient('JOB-3135');
let projectId = '';
let inspector: Awaited<ReturnType<typeof roleJobUser>> | undefined;
let purchase: Awaited<ReturnType<typeof createProcurementFixture>> | undefined;

test.afterEach(async () => {
  await purchase?.cleanup();
  if (projectId) await dropProject(admin, projectId);
  await inspector?.cleanup();
  projectId = ''; inspector = undefined; purchase = undefined;
});

test('JOB-3135 the inspector submits their Draft purchase for approval from the list row menu', async ({ page }) => {
  const run = runId('sub3135');
  inspector = await roleJobUser(admin, 'quality_inspector', runId('qi3135'));
  projectId = await ownProject(admin, `${run} project`, inspector.id);
  purchase = await createProcurementFixture({ status: 'Draft', title: run, projectId, requestedBy: inspector.id });

  await inspector.signIn(page);
  await page.goto('/procurement');
  await page.getByRole('combobox', { name: 'Procurement lists' }).selectOption('all');
  const row = page.getByRole('row', { name: new RegExp(run) });
  await row.getByRole('button', { name: 'Row actions' }).click();
  await page.getByRole('menuitem', { name: 'Submit for approval' }).click();
  await expect(page.getByText('Submitted for approval', { exact: true })).toBeVisible();
  await page.goto(purchase.url);
  await expect(page.getByTestId('procurement-status-badge')).toHaveAttribute('data-status', 'Requested');
});
