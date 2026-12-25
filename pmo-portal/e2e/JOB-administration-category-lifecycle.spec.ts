// @e2e-isolation: self-isolated — owns a disposable organisation and Administrator, removed in finally.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { need, ok, serviceClient } from './support/jobFixtures';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';

test.setTimeout(90_000);

async function action(page: Page, card: Locator, name: string, item: string) {
  await card.getByRole('button', { name: `More actions for ${name}` }).click();
  await page.getByRole('menuitem', { name: item, exact: true }).click();
  // The menu fades out. The next card's menu has items with the same names, so wait until this one is gone.
  await expect(page.getByRole('menuitem')).toHaveCount(0);
}

test('Administrator stages, resets and saves the category lifecycle', async ({ page }) => {
  const db = serviceClient('job-admin-category-lifecycle');
  const org = need('organisation', await db.from('organizations').insert({
    name: `Category lifecycle ${crypto.randomUUID()}`, built_in_roles_enabled: true,
  }).select('id').single());
  let admin: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  const writes: string[] = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (request.method() === 'POST' && /\/rpc\/(reorder|archive|restore|rename)_document_categor(y|ies)$/.test(path)) writes.push(path);
  });
  try {
    admin = await createJobRoleUser(db, org.id, 'administrator');
    ok('pin English profile', await db.from('profiles').update({ locale: 'en', number_locale: 'en-US' }).eq('id', admin.id));
    await admin.signIn(page);
    await page.goto('/administration/document-categories');
    const panel = page.getByTestId('administration-panel-document-categories');
    const live = panel.getByRole('list', { name: 'Document categories', exact: true });
    const archived = panel.getByRole('list', { name: 'Archived categories', exact: true });
    const bar = page.getByTestId('form-footer');
    await expect(live).toBeVisible();
    for (const name of ['Lifecycle alpha', 'Lifecycle beta']) {
      await page.getByRole('button', { name: 'New category', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'New category' });
      await dialog.getByLabel('Category name').fill(name);
      await dialog.getByRole('button', { name: 'Create category' }).click();
    }
    await bar.getByRole('button', { name: 'Save changes' }).click();
    await expect(bar).toBeHidden();
    const read = async () => need('category rows', await db.from('document_categories')
      .select('id, name, sort_order, archived_at').eq('org_id', org.id)
      .order('sort_order').order('name').order('id'));
    const initial = await read();
    const alpha = initial.find(row => row.name === 'Lifecycle alpha');
    const beta = initial.find(row => row.name === 'Lifecycle beta');
    expect(alpha).toBeDefined();
    expect(beta).toBeDefined();
    const alphaCard = panel.getByTestId(`document-category-${alpha!.id}`);
    const betaCard = panel.getByTestId(`document-category-${beta!.id}`);
    const ids = () => live.locator(':scope > [data-testid^="document-category-"]').evaluateAll(elements => elements.map(el => el.getAttribute('data-testid')?.replace('document-category-', '')));
    const originalOrder = initial.filter(row => row.archived_at === null).map(row => row.id);
    await expect(betaCard).toBeVisible();
    expect(await ids()).toEqual(originalOrder);
    const stage = async () => {
      await action(page, betaCard, 'Lifecycle beta', 'Move up');
      await action(page, betaCard, 'Lifecycle beta', 'Move up');
      await action(page, alphaCard, 'Lifecycle alpha', 'Archive');
      await page.getByRole('dialog', { name: 'Archive this category?' }).getByRole('button', { name: 'Archive', exact: true }).click();
      await expect(alphaCard.getByText('Pending archive')).toBeVisible();
    };
    const stagedOrder = [...originalOrder];
    const betaIndex = stagedOrder.indexOf(beta!.id);
    expect(stagedOrder[betaIndex - 1]).toBe(alpha!.id);
    stagedOrder.splice(betaIndex, 1);
    stagedOrder.splice(betaIndex - 2, 0, beta!.id);
    await stage();
    expect(await ids()).toEqual(stagedOrder);
    expect(writes).toEqual([]);
    expect(await read()).toEqual(initial);
    await bar.getByRole('button', { name: 'Reset' }).click();
    await expect(bar).toBeHidden();
    expect(await ids()).toEqual(originalOrder);
    await expect(alphaCard.getByText('Pending archive')).toHaveCount(0);
    expect(writes).toEqual([]);
    expect(await read()).toEqual(initial);
    await stage();
    expect(await read()).toEqual(initial);
    expect(writes).toEqual([]);
    await bar.getByRole('button', { name: 'Save changes' }).click();
    await expect(bar).toBeHidden();
    await expect(archived.getByTestId(`document-category-${alpha!.id}`)).toBeVisible();
    const afterArchive = await read();
    expect(afterArchive.find(row => row.id === alpha!.id)?.archived_at).not.toBeNull();
    expect(afterArchive.filter(row => row.archived_at === null).map(row => row.id)).toEqual(stagedOrder.filter(id => id !== alpha!.id));
    await page.reload();
    await expect(archived.getByTestId(`document-category-${alpha!.id}`)).toBeVisible({ timeout: 20_000 });
    expect(await ids()).toEqual(stagedOrder.filter(id => id !== alpha!.id));
    await action(page, alphaCard, 'Lifecycle alpha', 'Rename');
    await alphaCard.getByLabel('Category name').fill('Lifecycle renamed');
    expect(await read()).toEqual(afterArchive);
    await bar.getByRole('button', { name: 'Save changes' }).click();
    await expect(bar).toBeHidden();
    const renamed = await read();
    expect(renamed.find(row => row.id === alpha!.id)).toMatchObject({ name: 'Lifecycle renamed', archived_at: afterArchive.find(row => row.id === alpha!.id)!.archived_at });
    await page.reload();
    await expect(archived.getByTestId(`document-category-${alpha!.id}`).getByRole('heading', { name: 'Lifecycle renamed' })).toBeVisible({ timeout: 20_000 });
    const beforeRestoreWrites = writes.length;
    await action(page, alphaCard, 'Lifecycle renamed', 'Restore');
    await expect(alphaCard.getByText('Pending restore')).toBeVisible();
    expect(writes).toHaveLength(beforeRestoreWrites);
    expect(await read()).toEqual(renamed);
    await bar.getByRole('button', { name: 'Reset' }).click();
    await expect(bar).toBeHidden();
    await expect(alphaCard.getByText('Pending restore')).toHaveCount(0);
    expect(await read()).toEqual(renamed);
    await action(page, alphaCard, 'Lifecycle renamed', 'Restore');
    expect(writes).toHaveLength(beforeRestoreWrites);
    expect(await read()).toEqual(renamed);
    await bar.getByRole('button', { name: 'Save changes' }).click();
    await expect(bar).toBeHidden();
    expect((await read()).find(row => row.id === alpha!.id)).toMatchObject({ name: 'Lifecycle renamed', archived_at: null });
    await page.reload();
    await expect(live.getByTestId(`document-category-${alpha!.id}`).getByRole('heading', { name: 'Lifecycle renamed' })).toBeVisible({ timeout: 20_000 });
  } finally {
    try { removeJobOrganization(org.id); } finally { if (admin) await admin.remove(); }
  }
});
