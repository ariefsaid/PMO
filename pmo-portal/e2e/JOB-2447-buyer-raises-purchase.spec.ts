// @e2e-isolation: self-isolated — owns its organisation, buyer and purchases, and removes them afterwards.
/** #2447 — goal: a Buyer raises a new purchase as a draft, on a desktop and on a phone. Leaving first is the breadcrumb
 *  on a desktop and the one back link on a phone, and both ask before typed input is lost. */
import { test, expect } from '@playwright/test';
import { need, ok, runId, serviceClient } from './support/jobFixtures';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';

const db = serviceClient('JOB-2447-BUY');
let orgId = '';
let buyer: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;

test.beforeEach(async () => {
  const id = crypto.randomUUID();
  ok('organisation', await db.from('organizations').insert({ id, name: runId('create-shell'), built_in_roles_enabled: true }));
  orgId = id;
  buyer = await createJobRoleUser(db, orgId, 'buyer');
});

test.afterEach(async () => {
  if (orgId) removeJobOrganization(orgId);
  await buyer?.remove();
  orgId = '';
  buyer = undefined;
});

for (const { name, width, height, phone } of [
  { name: 'desktop', width: 1440, height: 900, phone: false },
  { name: 'phone', width: 390, height: 844, phone: true },
]) {
  test(`JOB-2447-BUY a buyer leaves and then raises a purchase on a ${name}`, async ({ page }) => {
    test.setTimeout(90_000);
    const title = `Steel pipe ${runId(name)}`;
    await page.setViewportSize({ width, height });
    await buyer!.signIn(page);

    // Leave with typed input: one way back at this width, and it asks first.
    await page.goto('/procurement/new?have=need');
    await page.getByRole('textbox', { name: 'Title' }).fill('Half typed');
    const back = page.getByRole('button', { name: 'Back to Procurement' });
    const parentLink = page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Procurement' });
    if (phone) {
      await expect(parentLink).toHaveCount(0);
      await back.click();
    } else {
      await expect(back).toHaveCount(0);
      await parentLink.click();
    }
    await page.getByRole('alertdialog', { name: 'Discard your changes?' }).getByRole('button', { name: 'Discard' }).click();
    await expect(page).toHaveURL(/\/procurement(\?.*)?$/);

    // Raise it.
    await page.goto('/procurement/new?have=need');
    await page.getByRole('textbox', { name: 'Title' }).fill(title);
    await page.getByTestId('form-bar').getByRole('button', { name: 'Save draft' }).click();

    await expect(page).toHaveURL(/\/procurement\/[0-9a-f-]{36}/, { timeout: 20_000 });
    await expect(page.getByRole('heading', { name: title })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('procurement-status-badge')).toHaveAttribute('data-status', 'Draft', { timeout: 15_000 });
    const saved = need('purchase', await db.from('procurements').select('id, requested_by_id').eq('org_id', orgId).eq('title', title).single());
    expect(page.url()).toContain(saved.id);
    expect(saved.requested_by_id).toBe(buyer!.id);
  });
}
