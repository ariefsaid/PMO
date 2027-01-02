// @e2e-isolation: self-isolated — each test creates its own project, work order, run-named types and login, and removes them in finally.
// #3952 follow-up: a person with the right changes the short name and the type of a work order after issue, also when it is closed or
// cancelled, and reads the change in the header and in History. A person without the right reads the values and the reason.
import { expect, test, type Page } from '@playwright/test';
import { waitForFonts } from './helpers';
import { cleanupAll, need, ok, ORG_ID, projectWithWorkOrders, runId, serviceClient } from './support/jobFixtures';
import { jobRoleUser } from './support/jobRole';

test.setTimeout(120_000);

type Status = 'Issued' | 'Closed' | 'Cancelled';
interface Scene {
  page: Page;
  order: { id: string; number: string };
  oldName: string; newName: string; oldType: string; newType: string;
  stored: () => Promise<{ status: string; short_name: string | null; type: string | null }>;
}

/** One work order with a short name and a type, a second type to choose, and one signed-in person. All of it goes again, also after a failure. */
async function withWorkOrder(page: Page, jobRole: string, status: Status, job: (scene: Scene) => Promise<void>) {
  const service = serviceClient('JOB-3952');
  const run = runId('J3952');
  const oldType = `Old type ${run}`;
  const newType = `New type ${run}`;
  const person = await jobRoleUser({ jobRole, service, run: `${run}-person` });
  let projectId = '';
  const orderIds: string[] = [];
  try {
    const types = need('types', await service.from('work_order_types')
      .insert([{ org_id: ORG_ID, label: oldType }, { org_id: ORG_ID, label: newType }]).select('id, label'));
    const fixture = await projectWithWorkOrders(service, run, ['site works']);
    projectId = fixture.projectId;
    const order = fixture.workOrders[0];
    orderIds.push(order.id);
    const now = new Date().toISOString();
    ok('first values', await service.from('work_orders').update({
      short_name: 'Jetty old', work_order_type_id: types.find((type) => type.label === oldType)!.id, status,
      ...(status === 'Closed' ? { closed_at: now } : {}), ...(status === 'Cancelled' ? { cancelled_at: now } : {}),
    }).eq('id', order.id));
    await person.signIn(page);
    await page.goto(`/work-orders/${order.id}`);
    await job({
      page, order, oldName: 'Jetty old', newName: 'Jetty new', oldType, newType,
      stored: async () => {
        const row = need('stored work order', await service.from('work_orders').select('status, short_name, work_order_type_id').eq('id', order.id).single());
        return { status: row.status, short_name: row.short_name, type: types.find((type) => type.id === row.work_order_type_id)?.label ?? null };
      },
    });
  } finally {
    try {
      // A project that was made and then failed on its work order is found by its name.
      if (!projectId) projectId = (await service.from('projects').select('id').eq('name', `${run} project`).maybeSingle()).data?.id ?? '';
      const typeIds = (await service.from('work_order_types').select('id').in('label', [oldType, newType])).data ?? [];
      await cleanupAll(service, [
        ['work_orders', 'id', orderIds],
        ['projects', 'id', projectId ? [projectId] : []],
        ['work_order_types', 'id', typeIds.map((type) => type.id as string)],
      ]);
    } finally {
      await person.cleanup();
    }
  }
}

/** The panel loads when it comes near the screen, so a person on a small screen scrolls to it. */
async function namePanel(page: Page) {
  const panel = page.getByRole('region', { name: 'Short name and type' });
  const scope = page.getByTestId('wo-area-scope');
  await expect(scope.locator('[data-near-viewport]').first()).toBeAttached({ timeout: 30_000 });
  await scope.locator('[data-near-viewport]').first().scrollIntoViewIfNeeded();
  await expect(panel).toBeVisible({ timeout: 20_000 });
  return panel;
}

async function changeBoth({ page, order, oldName, newName, oldType, newType, stored }: Scene, status: Status) {
  const header = page.getByTestId('record-header');
  await expect(header.getByTestId('wo-short-name')).toHaveText(`Short name ${oldName}`, { timeout: 30_000 });
  await expect(header.getByTestId('wo-type')).toHaveText(`Type ${oldType}`);
  const panel = await namePanel(page);
  await panel.getByRole('button', { name: 'Change: Short name' }).click();

  const dialog = page.getByRole('dialog', { name: 'Change short name and type' });
  await expect(dialog).toContainText(`Work order ${order.number}`);
  const name = dialog.getByRole('textbox', { name: /^Short name/ });
  const save = dialog.getByRole('button', { name: 'Save', exact: true });
  await expect(name).toBeFocused();
  await expect(save).toBeDisabled();
  await name.fill(newName);
  await dialog.getByRole('combobox', { name: /^Type/ }).click();
  await page.getByRole('listbox').getByRole('option', { name: newType }).click();
  await save.click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });

  await expect(header.getByTestId('wo-short-name')).toHaveText(`Short name ${newName}`, { timeout: 20_000 });
  await expect(header.getByTestId('wo-type')).toHaveText(`Type ${newType}`);
  await expect(panel).toContainText(newName);
  await expect(panel).toContainText(newType);
  expect(await stored()).toEqual({ status, short_name: newName, type: newType });

  await header.getByRole('button', { name: 'History' }).click();
  const history = page.getByRole('dialog', { name: 'History' });
  // The newest entry is this save: one entry with both changes.
  const entry = history.getByTestId('history-event').first();
  await expect(entry).toBeVisible({ timeout: 20_000 });
  await entry.getByRole('button', { name: 'View details' }).click();
  await expect(entry.getByText(`Short name: ${oldName} → ${newName}`)).toBeVisible({ timeout: 20_000 });
  await expect(entry.getByText(`Type: ${oldType} → ${newType}`)).toBeVisible({ timeout: 20_000 });
}

for (const [person, jobRole] of [
  ['an Admin', 'administrator'],
  ['an Executive', 'executive'],
  ['a Project Manager', 'project_manager'],
  ['a Finance member', 'finance_manager'],
  ['a site engineer', 'engineer'],
] as const) {
  test(`#3952 ${person} changes the short name and the type of an issued work order`, async ({ page }) => {
    await withWorkOrder(page, jobRole, 'Issued', (scene) => changeBoth(scene, 'Issued'));
  });
}

for (const status of ['Closed', 'Cancelled'] as const) {
  test(`#3952 a Project Manager changes the short name and the type of a work order that is ${status.toLowerCase()}`, async ({ page }) => {
    await withWorkOrder(page, 'project_manager', status, (scene) => changeBoth(scene, status));
  });
}

test('#3952 a planner reads the short name, the type and the reason, and has no link', async ({ page }) => {
  await withWorkOrder(page, 'planner', 'Issued', async ({ oldName, oldType }) => {
    const panel = await namePanel(page);
    await expect(panel).toContainText(oldName);
    await expect(panel).toContainText(oldType);
    await expect(panel).toContainText('Only an Admin, Executive, Project Manager, Finance member or site engineer changes the short name and type.');
    await expect(panel.getByRole('button')).toHaveCount(0);
    await expect(panel.getByRole('link')).toHaveCount(0);
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('#3952 a Project Manager changes both in the bottom sheet', async ({ page }) => {
    await withWorkOrder(page, 'project_manager', 'Issued', async (scene) => {
      const panel = await namePanel(page);
      await panel.getByRole('button', { name: 'Change: Type' }).click();
      const sheet = page.getByRole('dialog', { name: 'Change short name and type' });
      await expect(sheet.getByRole('combobox', { name: /^Type/ })).toBeFocused();
      await waitForFonts(page);
      // A sheet stands on the lower edge over the full width. Poll, because it slides in.
      await expect.poll(async () => {
        const box = await sheet.boundingBox();
        return box ? { left: Math.round(box.x), width: Math.round(box.width), bottom: Math.round(box.y + box.height) } : null;
      }).toEqual({ left: 0, width: 390, bottom: 844 });
      await sheet.getByRole('button', { name: 'Cancel' }).click();
      await expect(sheet).toBeHidden();
      await changeBoth(scene, 'Issued');
    });
  });
});
