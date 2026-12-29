// @e2e-isolation: serial — replaces the organisation's material-request approval chain for the run (an org-global singleton) and puts it back in afterEach.
// JOB-WAIT-2 (Finance): the home, the Finance page and the approvals inbox answer "what waits for me" with the same list and the same number.
import { test, expect } from '@playwright/test';
import { signIn } from '../helpers';
import { userClient } from '../support/stockFixture';
import { ORG_ID } from '../support/jobFixtures';
import { captureMaterialRequestApproval } from '../support/materialRequestApproval';
import { submittedOverPlanRequest, type WaitingFixture } from '../support/waitingFixture';

test.setTimeout(180_000);

// The chain is org-wide and decides who has the Approvals inbox (#3336): put the prior chain back, an empty one too.
let restoreChain: (() => Promise<void>) | undefined;
test.beforeEach(async () => { restoreChain = await captureMaterialRequestApproval(await userClient('admin@acme.test'), ORG_ID); });
test.afterEach(async () => { await restoreChain?.(); restoreChain = undefined; });

test('JOB-WAIT-2 Finance sees the same waiting request on the home, the Finance page and the inbox, with one count', async ({ page }) => {
  let fx: WaitingFixture | null = null;
  try {
    fx = await submittedOverPlanRequest('JOBWAIT2', 'Finance', 'engineer@acme.test');
    await signIn(page, 'finance@acme.test');

    // Finance page: the waiting card lists the request and carries the count.
    await page.goto('/finance');
    const card = page.getByTestId('finance-hub-waiting');
    await expect(card.getByText(/Waiting for your decision \(\d+\)/)).toBeVisible({ timeout: 20_000 });
    await expect(card.getByRole('link', { name: /(All \d+ approvals?|more in Approvals)/ })).toHaveAttribute('href', '/approvals');
    const count = Number((await card.getByText(/Waiting for your decision \(\d+\)/).textContent())?.match(/\((\d+)\)/)?.[1]);

    // Home: the approvals line says the same number.
    await page.goto('/');
    await expect(page.getByRole('link', { name: new RegExp(`${count} approvals? wait on you|All ${count} approvals`, 'i') }).first()).toBeVisible({ timeout: 20_000 });

    // Inbox: "All pending" is that number and the request is listed.
    await page.goto('/approvals');
    await expect(page.getByRole('button', { name: /All pending/i })).toContainText(String(count));
    await expect(page.getByText(fx.requestNumber)).toBeVisible();
  } finally {
    if (fx) await fx.restore();
  }
});
