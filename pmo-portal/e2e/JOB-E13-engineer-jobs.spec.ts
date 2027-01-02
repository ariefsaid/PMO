// @e2e-isolation: self-isolated — the purchase and timesheet tests own their login, project and records and delete them; the document test only reads, with synthetic linked rows and a mocked Microsoft.
/** JOB-E13 field lane: an Engineer looks up their purchase request (ENG-5), fixes a returned week (ENG-2) and opens a project document (ENG-12). Each job sends one start and one done. */
import { test, expect } from '@playwright/test';
import { signIn } from './helpers';
import { documentRow, openDocumentsTab, openRowMenu } from './document-file-upload.helpers';
import { createProcurementFixture } from './procurement-fixture';
import { expectJobEvents, installJobTap } from './support/jobAnalytics';
import { cleanupAll, dropProject, need, ok, ORG_ID, ownProject, PM_ID, runId, serviceClient } from './support/jobFixtures';
import { mockCustody, NORMAL_TITLE, seedLinkedRows } from './support/m365-documents-mocks';
import { roleJobUser } from './support/roleJobUser';

test.setTimeout(150_000);

test('JOB-E13 ENG-5 an Engineer opens their approved purchase request to see where it stands', async ({ page }) => {
  const db = serviceClient('JOB-E13 ENG-5');
  const run = runId('e13eng5');
  const engineer = await roleJobUser(db, 'engineer', `${run}-eng`);
  let projectId = '';
  let request: Awaited<ReturnType<typeof createProcurementFixture>> | undefined;
  try {
    projectId = await ownProject(db, `${run} project`, PM_ID);
    request = await createProcurementFixture({ status: 'Approved', title: run, projectId, requestedBy: engineer.id });
    await installJobTap(page);
    await engineer.signIn(page);
    await page.goto(request.url);
    await expect(page.getByTestId('procurement-status-badge')).toHaveAttribute('data-status', 'Approved', { timeout: 15_000 });
    // The view is the whole job: it sends the start and the done together.
    await expectJobEvents(page, 'ENG-5', ['user_job_started', 'user_job_done']);
  } finally {
    await request?.cleanup();
    if (projectId) await dropProject(db, projectId);
    await engineer.cleanup();
  }
});

test('JOB-E13 ENG-2 an Engineer fixes a returned week and sends it again', async ({ page }) => {
  const db = serviceClient('JOB-E13 ENG-2');
  const run = runId('e13eng2');
  const week = '2031-01-06';
  const engineer = await roleJobUser(db, 'engineer', `${run}-eng`);
  let projectId = ''; let sheetId = '';
  try {
    ok('manager', await db.from('profiles').update({ manager_id: PM_ID }).eq('id', engineer.id));
    projectId = await ownProject(db, `${run} project`, PM_ID);
    sheetId = need('week', await db.from('timesheets').insert({ org_id: ORG_ID, user_id: engineer.id, week_start_date: week, status: 'Draft' }).select('id').single()).id;
    ok('hours', await db.from('timesheet_entries').insert({ timesheet_id: sheetId, project_id: projectId, entry_date: week, hours: 3 }));
    ok('return', await db.from('timesheets').update({ status: 'Rejected', rejection_reason: 'Please correct the hours', rejected_by: PM_ID, rejected_at: '2031-01-07T12:00:00Z' }).eq('id', sheetId));

    await installJobTap(page);
    await engineer.signIn(page);
    await page.goto(`/timesheets?week=${week}`);
    await page.getByRole('button', { name: 'Revise this week' }).click();
    const monday = page.getByTestId('tsgrid-table').getByRole('textbox', { name: new RegExp(`${run} project.*Mon`) });
    await monday.fill('5');
    await expectJobEvents(page, 'ENG-2', ['user_job_started']);
    await page.getByTestId('timesheets-footer').getByRole('button', { name: /^submit (.* hours for )?week/i }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Submit week' }).click();
    await expect(page.getByText('Submitted', { exact: true })).toBeVisible({ timeout: 30_000 });
    await expectJobEvents(page, 'ENG-2', ['user_job_started', 'user_job_done']);
    expect(need('week', await db.from('timesheets').select('status, timesheet_entries(hours)').eq('id', sheetId).single()))
      .toEqual({ status: 'Submitted', timesheet_entries: [{ hours: 5 }] });
  } finally {
    await cleanupAll(db, [['timesheets', 'id', sheetId ? [sheetId] : []], ['projects', 'id', projectId ? [projectId] : []]]);
    await engineer.cleanup();
  }
});

test('JOB-E13 ENG-12 an Engineer opens a project document', async ({ page }) => {
  await installJobTap(page);
  await mockCustody(page, { connected: true });
  await seedLinkedRows(page);
  await signIn(page, 'engineer@acme.test');
  await openDocumentsTab(page);
  await expectJobEvents(page, 'ENG-12', ['user_job_started']);
  await openRowMenu(page, documentRow(page, NORMAL_TITLE));
  await page.getByRole('menuitem', { name: 'Preview' }).click();
  await expect(page.getByRole('dialog', { name: NORMAL_TITLE })).toBeVisible();
  await expectJobEvents(page, 'ENG-12', ['user_job_started', 'user_job_done']);
});
