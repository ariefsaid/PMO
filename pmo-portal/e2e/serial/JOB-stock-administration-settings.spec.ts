// @e2e-isolation: serial — changes the organisation-wide transfer mode and restores it after the journey.
import { expect, test } from '@playwright/test';
import { pinEnglishLocale, signIn } from '../helpers';
import { serviceClient } from '../support/jobFixtures';
import { ENGINEER_ID, makeWarehouse, runSuffix, userClient } from '../support/stockFixture';

test('an Admin saves the transfer mode and a warehouse keeper, then reads both back', async ({ page }) => {
  const admin = await userClient('admin@acme.test');
  const service = serviceClient('JOB-stock-administration-settings');
  const org = await admin.from('organizations').select('stock_transfer_mode').single();
  if (org.error || !org.data) throw org.error ?? new Error('No organization');
  const originalMode = org.data.stock_transfer_mode === 'two_step' ? 'two_step' : 'one_step';
  const nextMode = originalMode === 'one_step' ? 'two_step' : 'one_step';
  const person = await service.from('profiles').select('full_name').eq('id', ENGINEER_ID).single();
  if (person.error || !person.data?.full_name) throw person.error ?? new Error('No seeded keeper');
  const warehouse = await makeWarehouse(admin, runSuffix(), 'SET', 'central');
  try {
    await pinEnglishLocale(page);
    await signIn(page, 'admin@acme.test', { goto: '/administration/stock-transfers' });
    const mode = page.getByRole('combobox', { name: /How stock transfers are made/ });
    await expect(mode).toHaveValue(originalMode);
    const row = page.getByRole('heading', { name: `${warehouse.code} · ${warehouse.name}` }).locator('..');
    const keeper = row.getByRole('checkbox', { name: person.data.full_name });
    await expect(keeper).not.toBeChecked();
    await mode.selectOption(nextMode);
    await keeper.check();
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('button', { name: 'Save changes' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Saving…' })).toHaveCount(0);
    await page.reload();
    await expect(mode).toHaveValue(nextMode);
    await expect(keeper).toBeChecked();
  } finally {
    const keeperReset = await admin.rpc('set_stock_warehouse_keeper', { p_warehouse_id: warehouse.id, p_user_id: ENGINEER_ID, p_assigned: false });
    const modeReset = await admin.rpc('set_stock_transfer_mode', { p_mode: originalMode });
    const deleted = await service.from('stock_warehouses').delete().eq('id', warehouse.id);
    expect.soft(keeperReset.error, 'restore warehouse keeper').toBeNull();
    expect.soft(modeReset.error, 'restore transfer mode').toBeNull();
    expect.soft(deleted.error, 'remove test warehouse').toBeNull();
  }
});
