// @e2e-isolation: self-isolated — creates its own client, project, contract line, work order, stage list and claim; deletes them in afterEach.
/**
 * #3512 — Finance makes a claim and opens it by its link without waiting for the page behind it.
 *
 * The form: its code is on the device before the click, so the click never waits for a download.
 * The link: the reads of the claim drawer and of the customer orders start while the project row is still held, and the
 * drawer then shows the claim's own figures and stages. The assertions are the start order and the result, never the mechanism.
 */
import { test, expect, type Page } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { need, runId, serviceClient } from './support/jobFixtures';
import { cleanupBilling, createBillingFixture, setStageTemplate, type BillingFixture } from './support/billingFixture';
import { pickClaimScope } from './support/billingClaimPicker';
import { openContractWork, revealDeferredSlots } from './support/contractWork';
import { signIn } from './helpers';

test.use({ serviceWorkers: 'block' });
test.setTimeout(180_000);

let admin: SupabaseClient;
let fx: BillingFixture | undefined;
test.afterEach(async () => {
  if (admin && fx) await cleanupBilling(admin, fx);
  fx = undefined;
});

/** Opens `path`, holds the project row until the drawer's reads and the orders read have started, then lets it go. */
async function openHoldingTheProjectRow(page: Page, projectId: string, path: string): Promise<void> {
  let release!: () => void;
  const held = new Promise<void>((done) => { release = done; });
  const started = new Set<string>();
  page.on('request', (request) => { started.add(new URL(request.url()).pathname.split('/').pop() ?? ''); });
  await page.route((url) => url.pathname.endsWith('/rest/v1/projects') && url.searchParams.get('id') === `eq.${projectId}` && (url.searchParams.get('select') ?? '').startsWith('*'), async (route) => {
    await held;
    await route.continue();
  });
  try {
    await page.goto(path);
    await expect.poll(() => ['work_orders', 'progress_claims', 'claim_billing_stages', 'project_documents'].filter((read) => !started.has(read)),
      { message: 'the reads of the claim drawer that did not start with the first reads of the page', timeout: 15_000 }).toEqual([]);
  } finally {
    release();
  }
}

test('#3512 Finance opens the new claim form at once, and a claim link starts the drawer reads with the page', async ({ page }) => {
  admin = serviceClient('#3512');
  fx = await createBillingFixture(admin, runId('c3512'));
  await setStageTemplate(admin, fx.projectId, [{ name: 'Measure' }, { name: 'Submit to client' }]);
  const formCode: string[] = [];
  page.on('requestfinished', (request) => { if (request.url().includes('ProgressClaimModalForOrg')) formCode.push(request.url()); });

  await signIn(page, 'finance@acme.test');
  await openContractWork(page, `/projects/${fx.projectId}/contract`);
  const newClaim = page.getByRole('button', { name: /new claim|tagihan baru/i });
  await expect(newClaim).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => formCode.length, { message: 'the claim form code arrives before the click', timeout: 10_000 }).toBeGreaterThan(0);
  await newClaim.click();
  const form = page.getByRole('dialog');
  await pickClaimScope(form, page, fx);
  await form.getByLabel(/SURVEY/).fill('4');
  await form.getByRole('button', { name: /create claim|buat tagihan/i }).click();
  await expect(page.getByRole('dialog').getByRole('combobox', { name: /evidence document|dokumen bukti/i })).toBeVisible({ timeout: 15_000 });
  const claim = need('claim', await admin.from('progress_claims').select('id, gross_amount').eq('project_id', fx.projectId).single());
  expect(Number(claim.gross_amount)).toBe(200_000);

  for (const type of ['billingClaim', 'workOrderClaim']) {
    const linked = await page.context().newPage();
    await openHoldingTheProjectRow(linked, fx.projectId, `/projects/${fx.projectId}/contract?open=${claim.id}&openType=${type}`);
    const drawer = linked.getByRole('dialog');
    await expect(drawer.getByText(/200[.,]000/).first()).toBeVisible({ timeout: 30_000 });
    await expect(drawer.getByRole('listitem', { name: 'Measure' })).toContainText('Current');
    // The claims list and the tables behind the drawer follow it: they are there when the drawer is closed.
    await linked.keyboard.press('Escape');
    await expect(drawer).toBeHidden({ timeout: 15_000 });
    await revealDeferredSlots(linked);
    await expect(linked.getByRole('button', { name: /open progress claim/i })).toBeVisible({ timeout: 30_000 });
    await expect(linked.getByRole('table', { name: /billing reconciliation/i })).toBeVisible({ timeout: 30_000 });
    await linked.close();
  }
});
