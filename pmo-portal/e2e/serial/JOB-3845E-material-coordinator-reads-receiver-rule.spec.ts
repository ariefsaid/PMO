// @e2e-isolation: serial — the send form exists only in the organisation's two-step transfer mode (one setting for the whole org); the spec reads it, turns it on, and puts it back in finally.
/**
 * JOB-3845E — a Material Coordinator sends stock and types the name of a Site Supervisor who may not receive it.
 * Goal oracle: the receiver picker says why that person cannot be chosen, and the keeper of the destination is still offered.
 */
import { test, expect } from '@playwright/test';
import { exactly, pickComboboxOption } from '../helpers';
import { ok, runId, serviceClient, sqlAsOwner } from '../support/jobFixtures';
import { roleJobUser } from '../support/roleJobUser';
import { keeperOf, makeWarehouse, runSuffix, userClient } from '../support/stockFixture';
import { setTransferMode, transferMode } from '../support/transferJourney';

test.setTimeout(180_000);

test('JOB-3845E a Material Coordinator reads why a Site Supervisor cannot be the receiver', async ({ page }) => {
  const svc = serviceClient('JOB-3845E');
  const previous = await transferMode(svc);
  const admin = await userClient('admin@acme.test');
  const sfx = runSuffix();
  const supervisorName = runId('job-3845e-supervisor');
  const keeperName = runId('job-3845e-keeper');
  const coordinator = await roleJobUser(svc, 'material_coordinator', runId('job-3845e-coordinator'));
  const supervisor = await roleJobUser(svc, 'site_supervisor', supervisorName);
  const keeper = await roleJobUser(svc, 'storekeeper', keeperName);
  const stores: string[] = [];
  try {
    await setTransferMode('two_step');
    const source = await makeWarehouse(admin, sfx, 'SRC', 'central');
    stores.push(source.id);
    const destination = await makeWarehouse(admin, sfx, 'DST', 'site');
    stores.push(destination.id);
    await keeperOf(admin, source.id, coordinator.id);
    await keeperOf(admin, destination.id, keeper.id);

    await coordinator.signIn(page);
    await page.goto('/stock/transfers/new');
    await pickComboboxOption(page, page, /^From warehouse/, exactly(source.name), source.code);
    await pickComboboxOption(page, page, /^To warehouse/, exactly(destination.name), destination.code);
    await page.getByRole('combobox', { name: /^Receiver/ }).click();
    const search = page.getByRole('combobox', { name: /^search /i });
    await search.fill(supervisorName);
    await expect(page.getByText(`${supervisorName} is not a keeper of the destination and has no field account, so cannot be chosen.`, { exact: true })).toBeVisible({ timeout: 30_000 });
    await search.fill(keeperName);
    await expect(page.getByRole('listbox').getByRole('option', { name: exactly(keeperName) })).toBeVisible();
  } finally {
    if (stores.length) {
      sqlAsOwner(`delete from stock_warehouse_keepers where warehouse_id in (${stores.map((id) => `'${id}'`).join(',')});`);
      ok('stores cleanup', await svc.from('stock_warehouses').delete().in('id', stores));
    }
    if (previous !== 'two_step') await setTransferMode(previous);
    await coordinator.cleanup();
    await supervisor.cleanup();
    await keeper.cleanup();
  }
});
