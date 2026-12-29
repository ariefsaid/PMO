// @e2e-isolation: self-isolated — creates its own people, project, purchases and claims, and removes them afterwards.
import { test, expect, type Page } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { waitForFonts } from './helpers';
import { cleanupAll, need, ok, ORG_ID, runId, serviceClient } from './support/jobFixtures';
import { managedProject } from './support/managedProject';
import { roleJobUser } from './support/roleJobUser';

/**
 * #3566 — a project manager on a phone works through the approvals queue: scrolls past the purchases, previews a claim,
 * opens it, and Back returns to that same claim. A claim that is gone, or that the person may not read, ends on a page
 * with a way back.
 */
const REQUESTER = '00000000-0000-0000-0000-0000000000a4';
const PURCHASES = 12;
const CLAIMS = 4;
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
test.setTimeout(180_000);

async function claimQueue(db: SupabaseClient, run: string) {
  const manager = await roleJobUser(db, 'project_manager', `${run}-pm`);
  const project = need('project', await db.from('projects').insert(managedProject(manager.id, {
    org_id: ORG_ID, name: `${run} project`, status: 'Ongoing Project', currency: 'USD',
  })).select('id').single()).id as string;
  const cleanup = async () => {
    const purchases = (await db.from('procurements').select('id').eq('project_id', project)).data?.map((row) => row.id as string) ?? [];
    const claims = (await db.from('expense_claims').select('id').eq('project_id', project)).data?.map((row) => row.id as string) ?? [];
    await cleanupAll(db, [
      ['procurement_status_events', 'procurement_id', purchases], ['procurements', 'id', purchases],
      ['expense_claims', 'id', claims], ['spend_approvers', 'project_id', [project]], ['projects', 'id', [project]],
    ]);
    await manager.cleanup();
  };
  try {
    ok('approver', await db.from('spend_approvers').insert({ org_id: ORG_ID, project_id: project, profile_id: manager.id }));
    // The purchases have waited longer, so the oldest-first queue puts every claim below them.
    ok('purchases', await db.from('procurements').insert(Array.from({ length: PURCHASES }, (_, i) => ({
      org_id: ORG_ID, project_id: project, title: `${run} purchase ${i + 1}`, requested_by_id: REQUESTER, status: 'Requested',
      currency: 'USD', total_value: 100 + i, created_at: daysAgo(40 - i),
    }))));
    const claims = need('claims', await db.from('expense_claims').insert(Array.from({ length: CLAIMS }, (_, i) => ({
      org_id: ORG_ID, project_id: project, claimant_id: REQUESTER, kind: 'claim', currency: 'USD', amount: 50 + i,
      title: `${run} claim ${i + 1}`, status: 'Submitted', submitted_at: daysAgo(10 - i), created_at: daysAgo(10 - i),
    }))).select('id,title')) as { id: string; title: string }[];
    return { manager, project, claims, cleanup };
  } catch (error) { await cleanup(); throw error; }
}

const queueRow = (page: Page, title: string) => page.getByTestId('approvals-queue-list').locator('button[data-queue-key]').filter({ hasText: title });
const scrollTop = (page: Page) => page.locator('.main-scroll').evaluate((el) => el.scrollTop);

/** From the menu to one claim's evidence, past every purchase, with the queue narrowed to this run. */
async function previewClaim(page: Page, run: string, title: string) {
  await page.goto('/approvals');
  await page.getByRole('searchbox', { name: 'Search approvals' }).fill(run);
  await expect(page).toHaveURL(new RegExp(`[?&]q=${run}`));
  await expect(page.getByTestId('approvals-queue-list').locator('button[data-queue-key]')).toHaveCount(PURCHASES + CLAIMS);
  await waitForFonts(page);
  await queueRow(page, title).scrollIntoViewIfNeeded();
  await queueRow(page, title).tap();
  const preview = page.getByTestId('approvals-preview-region');
  await expect(preview.getByRole('heading', { name: title })).toBeVisible();
  await expect(preview.getByText('No receipts attached.')).toBeVisible();
  return preview;
}

test('#3566 on a phone, Back from a claim returns to the same claim in the approvals queue', async ({ page }) => {
  const db = serviceClient('#3566 claim queue');
  const run = runId('q3566');
  const queue = await claimQueue(db, run);
  try {
    await queue.manager.signIn(page);
    const claim = queue.claims[2];
    for (const back of ['the Back button on the page', 'the Back button of the phone'] as const) {
      await test.step(`with ${back}`, async () => {
        const preview = await previewClaim(page, run, claim.title);
        const open = preview.getByRole('link', { name: /^Open claim/ });
        await open.scrollIntoViewIfNeeded();
        const queueUrl = page.url();
        expect(await scrollTop(page), 'the claim is below the purchases').toBeGreaterThan(400);

        await open.tap();
        await expect(page).toHaveURL(new RegExp(`/expenses/${claim.id}$`));
        await expect(page.getByRole('heading', { name: claim.title })).toBeVisible();
        if (back === 'the Back button on the page') await page.getByRole('button', { name: /^Back to / }).tap();
        else await page.goBack();

        await expect(page).toHaveURL(queueUrl);
        await expect(page.getByRole('searchbox', { name: 'Search approvals' })).toHaveValue(run);
        await expect(queueRow(page, claim.title)).toHaveAttribute('aria-pressed', 'true');
        await expect(preview.getByRole('heading', { name: claim.title })).toBeVisible();
        await expect(open, 'the link that opened the claim is on the screen').toBeInViewport();
        await expect(open, 'the link that opened the claim has the focus').toBeFocused();
      });
    }
  } finally { await queue.cleanup(); }
});

test('#3566 a claim that is gone, and one the person may not read, end on a page with a way back', async ({ page }) => {
  const db = serviceClient('#3566 claim queue');
  const run = runId('m3566');
  const queue = await claimQueue(db, run);
  const outsider = await roleJobUser(db, 'engineer', `${run}-other`);
  try {
    await queue.manager.signIn(page);
    const [gone, , kept] = queue.claims;
    const preview = await previewClaim(page, run, gone.title);
    const queueUrl = page.url();
    // The claim disappears while the reviewer reads its preview.
    ok('remove claim', await db.from('expense_claims').delete().eq('id', gone.id));
    await preview.getByRole('link', { name: /^Open claim/ }).tap();
    await expect(page).toHaveURL(new RegExp(`/expenses/${gone.id}$`));
    await expect(page.getByRole('heading', { name: 'Not found' })).toBeVisible();
    await page.getByRole('button', { name: /^Back to / }).first().tap();
    await expect(page).toHaveURL(queueUrl);
    await expect(queueRow(page, kept.title)).toBeVisible();

    // An engineer who did not file the claim follows a shared link to it.
    await outsider.signIn(page);
    await page.goto(`/expenses/${kept.id}`);
    await expect(page.getByRole('heading', { name: 'Not found' })).toBeVisible();
    await expect(page.getByText(kept.title)).toHaveCount(0);
    await page.getByRole('button', { name: /^Back to / }).first().tap();
    await expect(page).toHaveURL(/\/expenses$/);
    await expect(page.getByRole('heading', { name: 'Expenses', exact: true })).toBeVisible();
  } finally {
    await outsider.cleanup();
    await queue.cleanup();
  }
});
