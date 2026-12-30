// @e2e-isolation: self-isolated — creates its own project, Active budget, named approver and purchase requests per run, and deletes them afterwards.
/** #2054: the approver opens a request from the Board and from the Grouped view, approves it in the drawer, and is still on the list. */
import { test, expect, type Page } from '@playwright/test';
import { signIn, waitForFonts } from './helpers';
import { ORG_ID, PM_ID, cleanupAll, need, ok, runId, serviceClient } from './support/jobFixtures';

const ENGINEER_ID = '00000000-0000-0000-0000-0000000000a4'; // the requester
const FINANCE_ID = '00000000-0000-0000-0000-0000000000a3'; // the named project approver
const SCROLL_TOLERANCE_PX = 48;

test.setTimeout(120_000);

const db = serviceClient('JOB-2054 approver');
let tag = '';
let projectId = '';
let procurementIds: string[] = [];

test.beforeEach(async () => {
  tag = runId('drawer-approve');
  projectId = need('project', await db.from('projects').insert({ org_id: ORG_ID, name: tag, status: 'Ongoing Project', project_manager_id: PM_ID }).select('id').single()).id;
  // Lines only land on a Draft version: Draft, then lines, then Active.
  const version = need('budget version', await db.from('budget_versions').insert({ org_id: ORG_ID, project_id: projectId, name: tag, version: 1, status: 'Draft' }).select('id').single());
  ok('budget line', await db.from('budget_line_items').insert({ org_id: ORG_ID, budget_version_id: version.id, category: 'Materials', budgeted_amount: 1_000_000 }));
  ok('activate budget', await db.from('budget_versions').update({ status: 'Active' }).eq('id', version.id));
  ok('named approver', await db.from('spend_approvers').insert({ org_id: ORG_ID, project_id: projectId, profile_id: FINANCE_ID }));
  // Fourteen requests make the list longer than the screen; the two to approve sit in the middle of it.
  const now = Date.now();
  procurementIds = need('requests', await db.from('procurements').insert(Array.from({ length: 14 }, (_, i) => ({
    org_id: ORG_ID, project_id: projectId, requested_by_id: ENGINEER_ID, status: 'Requested', total_value: 1_000, currency: 'USD', budget_category: 'Materials',
    title: i === 6 ? `${tag} pipe` : i === 7 ? `${tag} cement` : `${tag} filler ${i}`,
    created_at: new Date(now - i * 60_000).toISOString(),
  }))).select('id')).map((row) => row.id as string);
});

test.afterEach(async () => {
  await cleanupAll(db, [
    ['procurement_status_events', 'procurement_id', procurementIds],
    ['procurements', 'id', procurementIds],
    ['spend_approvers', 'project_id', projectId ? [projectId] : []],
    ['budget_versions', 'project_id', projectId ? [projectId] : []],
    ['projects', 'id', projectId ? [projectId] : []],
  ]);
  procurementIds = [];
  projectId = '';
});

/** Open one request from the list, approve it in the drawer, close, and land on the same list at the same place. */
async function approveFromList(page: Page, view: 'board' | 'grouped', title: string, phone: boolean) {
  await page.goto(`/procurement?view=${view}&q=${tag}`);
  const opener = view === 'board'
    ? page.getByRole('button', { name: `Open ${title}`, exact: true })
    : page.getByRole('link', { name: title, exact: true });
  await expect(opener).toBeVisible({ timeout: 30_000 });
  await waitForFonts(page);
  const main = page.locator('.main-scroll');
  await opener.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const scrolledTop = await main.evaluate((el) => el.scrollTop);
  expect(scrolledTop, 'the list is long enough to scroll').toBeGreaterThan(0);

  await (phone ? opener.tap() : opener.click());
  const drawer = page.getByRole('dialog', { name: title });
  await expect(drawer).toBeVisible();
  await expect(page).toHaveURL(/\/procurement\?.*open=/);
  await expect(drawer.getByRole('link', { name: 'Open full page' })).toBeVisible();
  if (phone) await expect.poll(async () => Math.round((await drawer.boundingBox())?.width ?? 0)).toBe(390);

  await drawer.getByRole('button', { name: 'Approve', exact: true }).click();
  await page.getByRole('dialog', { name: 'Approve this procurement?' }).getByRole('button', { name: 'Approve', exact: true }).click();
  await expect.poll(async () => need('decision', await db.from('procurements').select('status, approved_by_id').eq('project_id', projectId).eq('title', title).single()), { timeout: 20_000 })
    .toEqual({ status: 'Approved', approved_by_id: FINANCE_ID });

  await drawer.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(drawer).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/procurement\\?view=${view}&q=${tag}$`));
  await expect(page.getByRole('searchbox', { name: 'Search procurements' })).toHaveValue(tag);
  await expect.poll(async () => Math.abs((await main.evaluate((el) => el.scrollTop)) - scrolledTop)).toBeLessThanOrEqual(SCROLL_TOLERANCE_PX);
}

for (const { name, viewport, phone } of [
  { name: 'desktop 1440', viewport: { width: 1440, height: 900 }, phone: false },
  { name: 'phone 390', viewport: { width: 390, height: 844 }, phone: true },
]) {
  test.describe(name, () => {
    test.use({ viewport, hasTouch: phone });
    test(`JOB-2054 the approver decides from the Board and the Grouped drawer and stays on the list (${name})`, async ({ page }) => {
      await signIn(page, 'finance@acme.test');
      await approveFromList(page, 'board', `${tag} pipe`, phone);
      await expect(page.getByTestId('prstage-approved').getByRole('button', { name: `Open ${tag} pipe`, exact: true })).toHaveCount(1);
      await approveFromList(page, 'grouped', `${tag} cement`, phone);
    });
  });
}
