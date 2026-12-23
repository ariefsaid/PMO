// @e2e-isolation: self-isolated — owns a project, two issued work orders, one draft and one disposable project-manager login; deleted in afterEach.
/**
 * JOB-3278 (slice 2) — the SPK list's job, on the one list block.
 *
 * A project manager opens one project's SPK list, narrows it to the drafts, and opens the draft to
 * work on it. The same component serves the module list and this tab (#3277 rule 2, one list block
 * everywhere), so the tab's scope is proved here: the project is the list, and there is no Project
 * filter to narrow it again. The goal oracle is the rows and the record the manager lands on.
 */
import { test, expect, type Page } from '@playwright/test';
import { serviceClient, projectWithWorkOrders, dropProject, uniq, ORG_ID, ok, runId } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';

test.setTimeout(120_000);

const admin = serviceClient('JOB-3278-spk');
let projectId = '';
let worker: Awaited<ReturnType<typeof roleJobUser>>;

test.afterEach(async () => {
  if (projectId) await dropProject(admin, projectId, ['tasks', 'work_orders']);
  await worker?.cleanup();
  projectId = '';
});

/** A view pill: the block renders one as a tab or a pressed button, and All also carries its count. */
const control = (page: Page, name: string) =>
  page.getByRole('tab', { name: new RegExp(`^${name}( \\d+)?$`) }).or(page.getByRole('button', { name: new RegExp(`^${name}( \\d+)?$`) })).first();

test('JOB-3278 a project manager narrows one project’s SPK list to the drafts and opens the draft', async ({ page }) => {
  const sfx = uniq();
  worker = await roleJobUser(admin, 'project_manager', runId('t3278spk'));
  const seeded = await projectWithWorkOrders(admin, `JOB-3278 ${sfx}`, ['Slab pour', 'Fit out'], { managerId: worker.id });
  projectId = seeded.projectId;

  const draftTitle = `JOB-3278 draft order ${sfx}`;
  ok('draft work order', await admin.from('work_orders').insert({
    id: crypto.randomUUID(), org_id: ORG_ID, project_id: projectId, title: draftTitle, status: 'Draft',
    order_value: 5_000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD',
  }));

  await worker.signIn(page);
  await page.goto(`/projects/${projectId}/orders`);

  // The tab is one project's list: three rows, and no Project filter to narrow a list that is already one project.
  const table = page.getByRole('table', { name: 'Work order', exact: true });
  await expect(table).toBeVisible({ timeout: 20_000 });
  for (const order of seeded.workOrders) {
    await expect(table.getByRole('row', { name: new RegExp(order.number) })).toBeVisible();
  }
  const draftRow = table.getByRole('row', { name: new RegExp(draftTitle) });
  await expect(draftRow).toBeVisible();
  await expect(
    page.getByRole('combobox', { name: /filter by project|project/i })
      .or(page.getByRole('button', { name: /filter by project/i })),
  ).toHaveCount(0);

  // The status bar is the view pills now: Draft leaves the draft, All brings the project back.
  await control(page, 'Draft').click();
  await expect(draftRow).toBeVisible();
  for (const order of seeded.workOrders) {
    await expect(table.getByRole('row', { name: new RegExp(order.number) })).toBeHidden();
  }
  await control(page, 'All').click();
  await expect(table.getByRole('row', { name: new RegExp(seeded.workOrders[0].number) })).toBeVisible();

  // A row opens its own record.
  await draftRow.getByRole('link', { name: new RegExp(`Open .*${sfx}`) }).click();
  await expect(page).toHaveURL((url) => /^\/work-orders\/[0-9a-f-]{36}$/.test(url.pathname));
  await expect(page.getByTestId('record-header').getByText(draftTitle)).toBeVisible();
});
