// @e2e-isolation: self-isolated — owns its organisation, equipment manager and 51 assets.
import { expect, test } from '@playwright/test';
import { need, serviceClient } from './support/jobFixtures';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';

test.setTimeout(120_000);

test('an equipment manager filters, pages and opens an asset', async ({ page }) => {
  const db = serviceClient('equipment-list-pagination');
  const org = need('organisation', await db.from('organizations').insert({ name: `Equipment pagination ${crypto.randomUUID()}`, built_in_roles_enabled: true }).select('id').single());
  let manager: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  try {
    manager = await createJobRoleUser(db, org.id, 'equipment_manager');
    const assets = need('assets', await db.from('equipment_assets').insert(Array.from({ length: 51 }, (_, i) => ({
      org_id: org.id, code: `EQU-${String(i).padStart(2, '0')}`, name: `Journey asset ${String(i).padStart(2, '0')}`, default_unit: 'hours',
    }))).select('id,code'));
    const first = assets.find((asset) => asset.code === 'EQU-00');
    if (!first) throw new Error('The first fixture asset was not returned');
    await manager.signIn(page);
    await page.goto('/equipment/assets');
    await page.getByRole('searchbox', { name: 'Search assets' }).fill('Journey asset');
    await expect(page.getByRole('link', { name: 'Open Journey asset 00' })).toBeVisible();
    await page.getByRole('button', { name: 'Next page' }).click();
    await expect(page.getByRole('link', { name: 'Open Journey asset 50' })).toBeVisible();
    await page.getByRole('button', { name: 'Previous page' }).click();
    await page.getByRole('link', { name: 'Open Journey asset 00' }).click();
    await expect(page).toHaveURL(new RegExp(`/equipment/assets/${first.id}$`));
  } finally {
    try { removeJobOrganization(org.id); } finally { if (manager) await manager.remove(); }
  }
});
