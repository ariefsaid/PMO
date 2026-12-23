// @e2e-isolation: self-isolated — creates its own disposable organisation, Admin login and work-order area/group rows, then removes them in finally.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { need, ok, serviceClient } from './support/jobFixtures';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';

/**
 * Isolated Admin journey for work-order areas and groups under Administration › Project setup › Work orders.
 *
 * Uses a disposable organisation and disposable Administrator (`administrator`) so no shared seed setting or
 * row is touched. Verifies that staging one area and one group sends no write before Save, Reset discards both
 * drafts cleanly, one section-level Save changes action writes each row once (no replay or partial failure),
 * both persist across reload, and standalone Add/Edit/Archive controls remain available.
 *
 * Note: this spec lives alongside the existing `JOB-administration-save.spec.ts` (modules switches) and
 * `JOB-administration-groups.spec.ts` (navigation only); no prior live journey exercised the work-order area
 * and group list editors through the shared Administration save bar.
 */

test.setTimeout(90_000);

const addEntry = async (
  page: Page,
  region: Locator,
  entry: { code: string; name: string; description?: string },
  expectDescriptionField: boolean,
) => {
  await region.getByRole('button', { name: 'Add', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Add an entry' })).toBeVisible();
  await dialog.getByLabel(/^Code/).fill(entry.code);
  await dialog.getByLabel(/^Name/).fill(entry.name);
  const descriptionField = dialog.getByLabel(/^Description/);
  if (expectDescriptionField) {
    await expect(descriptionField).toBeVisible();
    if (entry.description) await descriptionField.fill(entry.description);
  } else {
    await expect(descriptionField).toHaveCount(0);
  }
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(dialog).toBeHidden();
};

test('Admin stages work-order area and group changes, resets them, then saves both together once', async ({ page }) => {
  const db = serviceClient('job-admin-work-order-lists');
  const org = need(
    'organisation',
    await db.from('organizations').insert({ name: `WO lists ${crypto.randomUUID()}`, built_in_roles_enabled: true }).select('id').single(),
  );
  let admin: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  const writes = { areas: 0, groups: 0 };

  page.on('request', (request) => {
    if (!['POST', 'PATCH', 'PUT', 'DELETE'].includes(request.method())) return;
    let pathname: string;
    try { pathname = new URL(request.url()).pathname; } catch { return; }
    if (pathname.endsWith('/rest/v1/work_order_areas')) writes.areas += 1;
    if (pathname.endsWith('/rest/v1/work_order_groups')) writes.groups += 1;
  });

  try {
    admin = await createJobRoleUser(db, org.id, 'administrator');
    ok('pin English profile', await db.from('profiles').update({ locale: 'en', number_locale: 'en-US' }).eq('id', admin.id));

    await admin.signIn(page);
    await page.goto('/administration');

    // Navigate through the real Administration sections menu to Work orders.
    const adminNav = page.getByRole('navigation', { name: 'Administration sections' });
    await adminNav.getByRole('link', { name: 'Work orders', exact: true }).click();
    await expect(page).toHaveURL(/\/administration\/projects#projects-work-orders$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Work orders' })).toBeVisible();

    const areas = page.getByRole('region', { name: 'Work order areas' });
    const groups = page.getByRole('region', { name: 'Work order groups' });
    const saveBar = page.getByTestId('form-footer');

    await expect(areas).toBeVisible();
    await expect(groups).toBeVisible();
    await expect(areas.getByText('None yet')).toBeVisible();
    await expect(groups.getByText('None yet')).toBeVisible();
    await expect(saveBar).toBeHidden();

    // 1. Stage two changes (one area with description, one group without description).
    await addEntry(page, areas, { code: 'A1', name: 'North block', description: 'Northern yard' }, true);
    await addEntry(page, groups, { code: 'G1', name: 'Operations' }, false);

    await expect(areas.getByText('North block')).toBeVisible();
    await expect(areas.getByText('Northern yard')).toBeVisible();
    await expect(areas.getByText('Changed', { exact: true })).toBeVisible();
    await expect(areas.getByRole('button', { name: 'Edit North block' })).toBeVisible();
    await expect(groups.getByText('Operations')).toBeVisible();
    await expect(groups.getByText('Changed', { exact: true })).toBeVisible();
    await expect(groups.getByRole('button', { name: 'Edit Operations' })).toBeVisible();

    await expect(saveBar).toBeVisible();
    await expect(saveBar.getByText('2 unsaved changes', { exact: true })).toBeVisible();
    await expect(saveBar.getByRole('button', { name: 'Reset', exact: true })).toBeEnabled();
    await expect(saveBar.getByRole('button', { name: 'Save changes', exact: true })).toBeEnabled();

    // Verify no write occurred before Save.
    expect(writes).toEqual({ areas: 0, groups: 0 });
    expect(need('areas before save', await db.from('work_order_areas').select('id').eq('org_id', org.id))).toHaveLength(0);
    expect(need('groups before save', await db.from('work_order_groups').select('id').eq('org_id', org.id))).toHaveLength(0);

    // 2. Section Reset discards both staged changes with no writes.
    await saveBar.getByRole('button', { name: 'Reset', exact: true }).click();
    await expect(saveBar).toBeHidden();
    await expect(areas.getByText('None yet')).toBeVisible();
    await expect(groups.getByText('None yet')).toBeVisible();
    await expect(areas.getByText('North block')).toHaveCount(0);
    await expect(groups.getByText('Operations')).toHaveCount(0);
    expect(writes).toEqual({ areas: 0, groups: 0 });
    expect(need('areas after reset', await db.from('work_order_areas').select('id').eq('org_id', org.id))).toHaveLength(0);
    expect(need('groups after reset', await db.from('work_order_groups').select('id').eq('org_id', org.id))).toHaveLength(0);

    // 3. Stage two changes again and save both through one section action.
    await addEntry(page, areas, { code: 'A2', name: 'South block', description: 'Southern yard' }, true);
    await addEntry(page, groups, { code: 'G2', name: 'Field ops' }, false);
    await expect(saveBar.getByText('2 unsaved changes', { exact: true })).toBeVisible();
    expect(writes).toEqual({ areas: 0, groups: 0 });

    await saveBar.getByRole('button', { name: 'Save changes', exact: true }).click();
    await expect(page.getByRole('listitem').getByText('Changes saved', { exact: true })).toBeVisible();
    await expect(saveBar).toBeHidden();
    await expect(areas.getByRole('alert')).toHaveCount(0);
    await expect(groups.getByRole('alert')).toHaveCount(0);

    // Verify each table received exactly one write (no replay) and both persisted (no partial failure).
    expect(writes).toEqual({ areas: 1, groups: 1 });
    const persistedAreas = need(
      'persisted areas',
      await db.from('work_order_areas').select('code, name, description, archived_at').eq('org_id', org.id),
    );
    const persistedGroups = need(
      'persisted groups',
      await db.from('work_order_groups').select('code, name, archived_at').eq('org_id', org.id),
    );
    expect(persistedAreas).toEqual([{ code: 'A2', name: 'South block', description: 'Southern yard', archived_at: null }]);
    expect(persistedGroups).toEqual([{ code: 'G2', name: 'Field ops', archived_at: null }]);

    // 4. Reload and confirm both entries and standalone controls remain intact.
    await page.reload();
    await expect(page).toHaveURL(/\/administration\/projects#projects-work-orders$/);
    await expect(areas.getByText('A2', { exact: true })).toBeVisible();
    await expect(areas.getByText('South block')).toBeVisible();
    await expect(areas.getByText('Southern yard')).toBeVisible();
    await expect(groups.getByText('G2', { exact: true })).toBeVisible();
    await expect(groups.getByText('Field ops')).toBeVisible();
    await expect(areas.getByText('Changed', { exact: true })).toHaveCount(0);
    await expect(groups.getByText('Changed', { exact: true })).toHaveCount(0);
    await expect(saveBar).toBeHidden();

    // Standalone list controls remain present and enabled.
    await expect(areas.getByRole('button', { name: 'Add', exact: true })).toBeEnabled();
    await expect(areas.getByRole('button', { name: 'Edit South block' })).toBeEnabled();
    await expect(areas.getByRole('button', { name: 'Archive South block' })).toBeEnabled();
    await expect(groups.getByRole('button', { name: 'Add', exact: true })).toBeEnabled();
    await expect(groups.getByRole('button', { name: 'Edit Field ops' })).toBeEnabled();
    await expect(groups.getByRole('button', { name: 'Archive Field ops' })).toBeEnabled();
  } finally {
    try { removeJobOrganization(org.id); } finally { if (admin) await admin.remove(); }
  }
});
