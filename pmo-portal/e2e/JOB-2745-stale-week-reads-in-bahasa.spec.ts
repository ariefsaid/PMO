// @e2e-isolation: self-isolated — owns the project, the work order and one far-future draft week of the seeded Engineer; the language is a rewrite of the profile read, not a write.
/**
 * JOB-2745 — an Engineer who uses the app in Indonesian saves a week that changed since they opened it.
 * Goal oracle: the refusal reads in Indonesian, without the English sentence of the database, and after a reload the hours save.
 */
import { expect, test } from '@playwright/test';
import { signIn, visibleToast } from './helpers';
import { cleanupAll, need, projectWithWorkOrders, runId, serviceClient } from './support/jobFixtures';
import { localePatch, overrideProfile } from './support/profile-override';
import { userClient } from './support/stockFixture';

const ENGINEER = 'engineer@acme.test';
const WEEK = '2033-01-03';
test.setTimeout(120_000);

test('JOB-2745 an Engineer reads in Indonesian why a changed week was not saved, reloads and saves it', async ({ page }) => {
  const admin = serviceClient('JOB-2745');
  const run = runId('stale-week');
  let projectId = '';
  let orderIds: string[] = [];
  let sheetId = '';
  try {
    const fx = await projectWithWorkOrders(admin, run, ['Survey']);
    projectId = fx.projectId;
    orderIds = fx.workOrders.map((order) => order.id);
    const engineer = await userClient(ENGINEER);
    const entry = { project_id: projectId, entry_date: WEEK, notes: null, work_order_id: orderIds[0], discipline_id: null };
    sheetId = need('draft week', await engineer.rpc('save_timesheet_week', {
      p_timesheet_id: null, p_week_start_date: WEEK, p_upserts: [{ ...entry, hours: 2 }],
    })) as unknown as string;
    const saved = need('saved entry', await admin.from('timesheet_entries').select('id').eq('timesheet_id', sheetId).single());

    await overrideProfile(page, localePatch('id'));
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, ENGINEER);
    await page.goto(`/timesheets?week=${WEEK}`);
    const hours = page.getByTestId('tsgrid-table').getByRole('textbox', { name: new RegExp(`${run} project`) }).first();
    await expect(hours).toHaveValue(/^2/, { timeout: 30_000 });
    await hours.fill('5');

    // The same person saved this day from another device after this page was opened.
    const other = await admin.from('timesheet_entries').update({ hours: 3 }).eq('id', saved.id);
    expect(other.error).toBeNull();

    const save = page.getByTestId('timesheets-footer').getByRole('button', { name: /^simpan/i });
    await save.click();
    const notice = visibleToast(page, 'Gagal menyimpan');
    await expect(notice).toBeVisible({ timeout: 30_000 });
    await expect(notice).toContainText('Data ini berubah sejak Anda membukanya, jadi tidak ada yang tersimpan');
    await expect(page.getByText(/timesheet entry changed/i)).toHaveCount(0);

    page.once('dialog', (dialog) => dialog.accept());
    await page.reload();
    await expect(hours).toHaveValue(/^3/, { timeout: 30_000 });
    await hours.fill('5');
    await save.click();
    await expect.poll(async () => need('entry', await admin.from('timesheet_entries').select('hours').eq('id', saved.id).single()).hours, { timeout: 30_000 }).toBe(5);
  } finally {
    await cleanupAll(admin, [['timesheets', 'id', sheetId ? [sheetId] : []], ['work_orders', 'id', orderIds], ['projects', 'id', projectId ? [projectId] : []]]);
  }
});
