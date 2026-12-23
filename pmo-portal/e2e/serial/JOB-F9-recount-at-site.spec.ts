// @e2e-isolation: serial — the receiver's recount needs the organisation's two-step transfer mode (one setting for the whole org); the spec reads it, turns it on, and puts it back in finally.
/**
 * JOB-F9 — receive with a recount (#2690). Material is sent from the warehouse to the site; the storekeeper at the site
 * recounts and confirms 9 of the 10 sent.
 * Goal oracle: the shortfall of 1 is recorded against the transfer — the transfer reads "Received, shortfall open" and its
 * Shortfalls section holds that 1, while the site holds the 9 that actually arrived.
 */
import { test, expect } from '@playwright/test';
import { visibleToast } from '../helpers';
import { serviceClient } from '../support/jobFixtures';
import { roleJobUser } from '../support/roleJobUser';
import { expectOnHand } from '../support/stockUi';
import { closeShortfalls, sendTransfer, setTransferMode, transferMode, type SentTransfer } from '../support/transferJourney';

test.setTimeout(240_000);

test('JOB-F9 the storekeeper recounts a delivery of 10 as 9 and the shortfall of 1 is recorded', async ({ page }) => {
  const svc = serviceClient('JOB-F9');
  const previous = await transferMode(svc);
  const keeper = await roleJobUser(svc, 'storekeeper', `f9-keeper-${Date.now()}`);
  let fx: SentTransfer | undefined;
  try {
    await setTransferMode('two_step');
    fx = await sendTransfer(svc, keeper.id, '10');

    // 1. Storekeeper: Stock → Transfers, opens the transfer addressed to them.
    await keeper.signIn(page);
    await page.goto('/stock/transfers');
    await page.locator(`a[href="/stock/transfers/${fx.transferId}"]`).click();
    await expect(page.getByTestId('record-header')).toContainText(fx.number, { timeout: 20_000 });

    // 2. Count what arrived: 9 of the 10 sent. The screen says where the 1 goes.
    const counted = page.getByRole('textbox', { name: /^Counted/ });
    await expect(counted).toHaveValue(/10/);
    await counted.fill('9');
    await expect(page.getByRole('textbox', { name: /^Accepted/ })).toHaveValue('9');
    await expect(page.getByText(/1 (\S+ )?short: it stays in transit/)).toBeVisible();
    await page.getByRole('button', { name: 'Confirm receipt' }).click();
    await expect(visibleToast(page, 'Receipt recorded')).toBeVisible({ timeout: 20_000 });

    // Goal: the shortfall of 1 is held against the transfer, and the site holds the 9 that arrived.
    await expect(page.getByText('Received, shortfall open')).toBeVisible({ timeout: 20_000 });
    const shortfalls = page.getByRole('region', { name: 'Shortfalls' });
    await expect(shortfalls).toBeVisible({ timeout: 20_000 });
    await expect(shortfalls.getByText(/^1 (\S+ )?short$/)).toBeVisible();
    await page.reload();
    await expect(page.getByRole('region', { name: 'Shortfalls' }).getByText(/^1 (\S+ )?short$/)).toBeVisible({ timeout: 20_000 });
    await expectOnHand(page, fx.site, fx.itemCode, '9');
  } finally {
    // An open shortfall blocks every later switch back to one-step; the Admin closes it (the short unit goes back to the source) first.
    if (fx) await closeShortfalls(svc, fx.transferId);
    if (previous !== 'two_step') await setTransferMode(previous);
    await keeper.cleanup();
  }
});

// The field-user half of the case: the delivery waits on the person's own home (/my), where they open it, count 9 and confirm.
test('JOB-F9 the field user opens the delivery from their home, recounts 10 as 9 and the shortfall of 1 is recorded', async ({ page }) => {
  const svc = serviceClient('JOB-F9');
  const previous = await transferMode(svc);
  const fieldUser = await roleJobUser(svc, 'field_user', `f9-field-${Date.now()}`);
  let fx: SentTransfer | undefined;
  try {
    await setTransferMode('two_step');
    fx = await sendTransfer(svc, fieldUser.id, '10');

    // The field user works on a phone: the home screen is the phone one.
    await page.setViewportSize({ width: 390, height: 844 });
    await fieldUser.signIn(page);
    await expect(page).toHaveURL(/\/my$/, { timeout: 20_000 });
    const delivery = page.getByRole('region', { name: 'A delivery for you' }).locator(`a[href="/stock/transfers/${fx.transferId}"]`);
    await expect(delivery).toBeVisible({ timeout: 30_000 });
    await expect(delivery).toContainText('Count and confirm');
    await delivery.click();
    await expect(page.getByTestId('record-header')).toContainText(fx.number, { timeout: 20_000 });

    const counted = page.getByRole('textbox', { name: /^Counted/ });
    await expect(counted).toHaveValue(/10/);
    await counted.fill('9');
    await expect(page.getByRole('textbox', { name: /^Accepted/ })).toHaveValue('9');
    await expect(page.getByText(/1 (\S+ )?short: it stays in transit/)).toBeVisible();
    await page.getByRole('button', { name: 'Confirm receipt' }).click();
    await expect(visibleToast(page, 'Receipt recorded')).toBeVisible({ timeout: 20_000 });

    await expect(page.getByText('Received, shortfall open')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('region', { name: 'Shortfalls' }).getByText(/^1 (\S+ )?short$/)).toBeVisible({ timeout: 20_000 });
    await page.reload();
    await expect(page.getByRole('region', { name: 'Shortfalls' }).getByText(/^1 (\S+ )?short$/)).toBeVisible({ timeout: 20_000 });
  } finally {
    if (fx) await closeShortfalls(svc, fx.transferId);
    if (previous !== 'two_step') await setTransferMode(previous);
    await fieldUser.cleanup();
  }
});
