// @e2e-isolation: serial — sets the org-wide material-request approval chain (an engineer step, then construction) and a stand-in, which every material-request journey reads; the prior chain is put back, the request withdrawn and the stand-ins cleared after each run.
/** JOB-W3 — three approvers and a stand-in: a request waits on its engineer step, the person the engineer named as stand-in approves it, the
 *  request moves on to construction, and the history shows the stand-in approved for the engineer. */
import { test, expect } from '@playwright/test';
import { need, ok, ORG_ID, runId, serviceClient, sqlAsOwner } from '../support/jobFixtures';
import { inDays, orgToday } from '../support/jobJourney';
import { clearStandIns, mrqSetup, submittedRequest } from '../support/mrqJobFixture';
import { captureMaterialRequestApproval } from '../support/materialRequestApproval';
import { roleJobUser } from '../support/roleJobUser';
import { userClient } from '../support/stockFixture';

test.setTimeout(180_000);

// The chain is org-wide and its Engineer-level step gives every Engineer the Approvals inbox (#3336): put the prior chain back, an empty one too.
let restoreChain: (() => Promise<void>) | undefined;
test.beforeEach(async () => { restoreChain = await captureMaterialRequestApproval(await userClient('admin@acme.test'), ORG_ID); });
test.afterEach(async () => { await restoreChain?.(); restoreChain = undefined; });

test.afterEach(async () => { await clearStandIns(await userClient('admin@acme.test')); });

test('JOB-W3 a named stand-in approves the engineer step and the history shows who they stood in for', async ({ page }) => {
  const svc = serviceClient('JOB-W3');
  const engineerName = runId('w3-eng');
  const engineer = await roleJobUser(svc, 'engineer', engineerName);
  // The stand-in holds a different job role: someone who fills the engineer step directly is not "standing in" for anyone.
  const standIn = await roleJobUser(svc, 'storekeeper', runId('w3-standin'));
  // Two job-role steps: an engineer decides the material change, then construction takes the request on.
  const steps = [
    { role: 'Engineer', label: 'Engineer check', job_role: 'engineer' },
    { role: 'Project Manager', label: 'Construction check', job_role: 'construction_manager' },
  ] as unknown as Array<{ role: string; label: string }>;
  const { admin, item, wo } = await mrqSetup(steps);
  let requestId = '';
  try {
    // The requester raises it; the engineer named as stand-in decides the engineer step.
    requestId = await submittedRequest('engineer@acme.test', wo.id, item.id);
    // Other requests may wait at an engineer step too (any engineer is eligible): this run's own row is the one that names its number.
    const number = need('request number', await admin.from('material_requests').select('number').eq('id', requestId).single()).number as string;
    const today = orgToday();
    const until = inDays(7);
    const set = await admin.rpc('mrq_set_stand_in', { p_delegator_id: engineer.id, p_stand_in_id: standIn.id, p_starts_on: today, p_ends_on: until });
    if (set.error) throw new Error(set.error.message);

    // 1. The stand-in signs in and finds the request in Material requests → Waiting for me.
    await standIn.signIn(page);
    await page.goto('/material-requests');
    await expect(page.getByText(/Bulk decisions are unavailable|Keputusan massal tidak tersedia/)).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Approve selected|Setujui yang dipilih/i })).toHaveCount(0);
    await page.getByRole('tab', { name: /Waiting for me/ }).click();
    const row = page.getByRole('row').filter({ hasText: number }).filter({ hasText: 'Engineer check' });
    await expect(row).toBeVisible({ timeout: 20_000 });
    await expect(row).toContainText('standing in');
    await row.click();
    await expect(page).toHaveURL(new RegExp(`/material-requests/${requestId}$`), { timeout: 20_000 });

    // 2. It approves the engineer step.
    await page.getByRole('button', { name: 'Approve', exact: true }).click();
    const dialog = page.getByRole('alertdialog').or(page.getByRole('dialog'));
    await dialog.getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });

    // 3. Goal: the request is on the construction step and the history names the engineer it stood in for.
    await expect(page.getByTestId('mrq-chain').getByText('Engineer check')).toBeVisible();
    await expect(page.getByTestId('mrq-chain').getByText('Construction check')).toBeVisible();
    await expect(page.getByText('Waiting for approval').first()).toBeVisible();
    const chain = page.getByTestId('mrq-chain').getByRole('listitem');
    await expect(chain.filter({ hasText: 'Engineer check' })).toContainText('Approved');
    await expect(chain.filter({ hasText: 'Construction check' })).toContainText('Waiting');
    await expect(page.getByTestId('mrq-waiting-for')).toContainText('Construction check');
    await expect(page.getByText(new RegExp(`for ${engineerName}`)).first()).toBeVisible();
  } finally {
    // A revoked stand-in row still points at both profiles; remove this run's rows before their profiles go.
    sqlAsOwner(`delete from approval_stand_ins where delegator_id in ('${engineer.id}', '${standIn.id}') or stand_in_id in ('${engineer.id}', '${standIn.id}');`);
    await engineer.cleanup();
    await standIn.cleanup();
    // A request left open at its engineer step waits on every Engineer (#3336). Its history is append-only, so its requester withdraws it.
    if (requestId) ok('withdraw request', await (await userClient('engineer@acme.test')).rpc('mrq_cancel', { p_request_id: requestId, p_reason: 'e2e cleanup' }));
  }
});
