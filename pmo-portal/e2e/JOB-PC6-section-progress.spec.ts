// @e2e-isolation: self-isolated — own project, sections, report and disposable job-role logins; cleanup removes all fixture rows.
import { test, expect, type Page } from '@playwright/test';
import { serviceClient, ORG_ID } from './support/jobJourney';
import { seedWorkOrder } from './support/crewJourney';
import { createJobRoleUser } from './support/jobRoleUser';
import { cleanupAll } from './support/jobFixtures';
import { pickComboboxOption, signIn, visibleToast } from './helpers';
import { openListedWorkOrder } from './support/workOrderArea';
import { revealDeferredSlots } from './support/contractWork';

function primaryNavigation(page: Page) {
  return page.getByRole('navigation', { name: 'Primary navigation' });
}

async function openFixtureWorkOrder(page: Page, workOrder: { title: string; workOrderId: string }) {
  await primaryNavigation(page).locator('a[href="/work-orders"]').click();
  await openListedWorkOrder(page, workOrder.title, new RegExp(`^Open .*${workOrder.title}$`), workOrder.workOrderId);
  // Reach the deferred scope sections as a person does by scrolling the work order.
  await revealDeferredSlots(page);
}

async function removePaperPhotos(db: ReturnType<typeof serviceClient>, reportId: string) {
  if (!reportId) return;
  const photos = await db.from('dsr_photos').select('file_path').eq('report_id', reportId);
  if (photos.error) throw photos.error;
  const paths = (photos.data ?? []).map(photo => photo.file_path);
  if (paths.length > 0) {
    const removed = await db.storage.from('site-report-photos').remove(paths);
    if (removed.error) throw removed.error;
  }
}

test.setTimeout(180000);
test('JOB-PC6 planner sections receive the progress recorded by a field administrator', async ({ page }) => {
  const db = serviceClient('JOB-PC6');
  const run = `Section-${crypto.randomUUID().slice(0, 8)}`;
  const wo = await seedWorkOrder(db, 'JOB-PC6', run, 'site');
  const planner = await createJobRoleUser(db, ORG_ID, 'planner');
  const recorder = await createJobRoleUser(db, ORG_ID, 'project_administrator');
  let boqId = '';
  let reportId = '';
  try {
    const boq = await db.from('boq_items').insert({ org_id: ORG_ID, project_id: wo.projectId, item_code: run, description: 'Measured work', unit: 'm', quantity: 100, rate: 5 }).select('id').single();
    if (boq.error) throw boq.error;
    boqId = boq.data.id;
    const line = await db.from('work_order_lines').insert({ org_id: ORG_ID, work_order_id: wo.workOrderId, boq_item_id: boqId, quantity: 100 }).select('id').single();
    if (line.error) throw line.error;
    await planner.signIn(page);
    await openFixtureWorkOrder(page, wo);
    for (const code of ['A', 'B']) {
      await page.getByRole('button', { name: /add section/i }).click();
      await page.getByRole('dialog').getByRole('textbox', { name: 'Code', exact: true }).fill(code);
      await page.getByRole('dialog').getByRole('textbox', { name: 'Name', exact: true }).fill(`Front ${code}`);
      await page.getByRole('dialog').getByRole('button', { name: /save section/i }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(page.getByTestId(`wo-section-${code}`)).toContainText(`${code} · Front ${code}`);
    }
    await recorder.signIn(page);
    await primaryNavigation(page).getByRole('link', { name: 'Site reports', exact: true }).click();
    await page.getByRole('button', { name: 'New report' }).first().click();
    const newReport = page.getByRole('dialog', { name: 'New report', exact: true });
    const projectName = `${run} site`;
    await pickComboboxOption(newReport, page, /^Project$/, new RegExp(`^${projectName}`), projectName);
    await pickComboboxOption(newReport, page, /^Work order$/, new RegExp(`${wo.title}$`), wo.title);
    await newReport.getByRole('button', { name: 'Start report', exact: true }).click();
    await expect(page).toHaveURL(/\/site-reports\/[0-9a-f-]{36}$/i);
    reportId = new URL(page.url()).pathname.split('/').pop()!;
    await page.getByRole('button', { name: 'Add progress' }).click();
    const contractItemLabel = `${run} · Measured work`;
    const progress = page.getByTestId('dsr-progress');
    await pickComboboxOption(progress, page, /^Contract item$/, new RegExp(`^${contractItemLabel}$`), run);
    const contractItem = progress.getByRole('combobox', { name: 'Contract item', exact: true });
    await expect(contractItem).toHaveText(contractItemLabel);
    const sectionPicker = page.getByLabel('Section', { exact: true });
    await sectionPicker.selectOption({ label: 'A · Front A' });
    const sectionAId = await sectionPicker.inputValue();
    expect(sectionAId).not.toBe('');
    const quantity = page.getByLabel(/^Quantity/);
    await quantity.fill('12.5');
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
    await page.getByTestId('dsr-photo-input').setInputFiles({ name: 'paper-form.png', mimeType: 'image/png', buffer: png });
    const paperPhoto = page.getByTestId('dsr-photos').getByText('paper-form.png', { exact: true });
    await expect(paperPhoto).toBeVisible();
    await page.getByRole('button', { name: 'Report actions' }).click();
    await page.getByRole('menuitem', { name: 'Save draft' }).click();
    await expect(visibleToast(page, 'Draft saved')).toBeVisible();
    await page.reload();
    // A saved line is a row: Change opens its fields (approved line rows).
    await page.getByRole('button', { name: 'Change' }).first().click();
    await expect(contractItem).toHaveText(contractItemLabel);
    const savedProgress = await db.from('dsr_progress_lines').select('work_order_line_id').eq('report_id', reportId).single();
    if (savedProgress.error) throw savedProgress.error;
    expect(savedProgress.data.work_order_line_id).toBe(line.data.id);
    await expect(sectionPicker).toHaveValue(sectionAId);
    await expect(quantity).toHaveValue('12.5');
    await expect(paperPhoto).toBeVisible();
    await page.getByRole('button', { name: 'Submit', exact: true }).click();
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'submitted');
    await signIn(page, 'pm@acme.test');
    await openFixtureWorkOrder(page, wo);
    await page.getByTestId('wo-site-reports').locator(`a[href="/site-reports/${reportId}"]`).click();
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'submitted');
    await page.getByRole('button', { name: 'Validate', exact: true }).click();
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'validated');
    await planner.signIn(page);
    await openFixtureWorkOrder(page, wo);
    const sectionA = page.getByTestId('wo-section-A');
    const sectionB = page.getByTestId('wo-section-B');
    const remainder = page.getByTestId('wo-section-remainder');
    // First load after a database reset with three browsers competing: the sections data landed
    // ~12.2 s after navigation in the failing full run (6.5 s of that before `load`), so the first
    // assertion gets the sibling journeys' 20-second wait.
    await expect(sectionA).toContainText('A · Front A', { timeout: 20_000 });
    await expect(sectionA.getByText('Validated: 12.500 m', { exact: true })).toBeVisible();
    await expect(sectionB).toContainText('B · Front B');
    await expect(sectionB).not.toContainText('12.500 m');
    await expect(remainder).toBeVisible();
    await expect(remainder).not.toContainText('12.500 m');
  } finally {
    await removePaperPhotos(db, reportId);
    await cleanupAll(db, [
      ['daily_site_reports', 'project_id', [wo.projectId]], ['work_order_sections', 'work_order_id', [wo.workOrderId]],
      ['work_order_lines', 'work_order_id', [wo.workOrderId]], ['boq_items', 'id', boqId ? [boqId] : []],
      ['work_orders', 'id', [wo.workOrderId]], ['projects', 'id', [wo.projectId]],
    ]);
    await recorder.remove();
    await planner.remove();
  }
});
