// @e2e-isolation: serial — turns the organisation-wide clearance checklist on for the run and restores it in afterAll; owns its HR login, person and checklist items.
// JOB-H2 (acceptance 07-people-and-admin, TC-PA-02): clearing a person for site. The HR Officer opens Administration →
// Clearance → the person, records papers and medical with a date each; two items read Done, the rest Not done, and the
// person still reads Not cleared.
// JOB-H2b (#3159, #3120, #3119): the same job done the way the client's checklist runs — several items in one dialog, an item
// waiting on the client's schedule with the client's reference, and the certificate attached to the item.
import { test, expect } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { need, ORG_ID, runId, serviceClient } from '../support/jobFixtures';
import { inDays, orgToday } from '../support/jobJourney';
import { roleJobUser } from '../support/roleJobUser';

test.setTimeout(120_000);

let svc: SupabaseClient;
let originalEnabled = false;
test.beforeAll(async () => {
  svc = serviceClient('JOB-H2');
  originalEnabled = need('setting baseline', await svc.from('organizations').select('clearance_checklist_enabled').eq('id', ORG_ID).single()).clearance_checklist_enabled as boolean;
  need('setting on', await svc.from('organizations').update({ clearance_checklist_enabled: true }).eq('id', ORG_ID).select('id').single());
});
test.afterAll(async () => {
  need('setting restored', await svc.from('organizations').update({ clearance_checklist_enabled: originalEnabled }).eq('id', ORG_ID).select('id').single());
});

test('JOB-H2 the HR Officer records papers and medical for a person: two items Done, the rest Not done, the person Not cleared', async ({ page }) => {
  const run = runId('JOBH2');
  const hr = await roleJobUser(svc, 'hr_officer', run);
  const names = { papers: `${run} papers`, medical: `${run} medical`, induction: `${run} induction` };
  let personId = '';
  try {
    personId = need('person', await svc.from('people').insert({ org_id: ORG_ID, name: `${run} person` }).select('id').single()).id as string;
    need('items', await svc.from('clearance_items').insert(Object.values(names).map((name, i) => ({ org_id: ORG_ID, name, sort_order: i }))).select('id'));

    await hr.signIn(page);
    await page.goto('/clearance');
    await expect(page.getByTestId('list-page-header').getByRole('heading', { name: 'Clearance' })).toBeVisible();
    await page.getByRole('link', { name: new RegExp(`${run} person`) }).click();
    await expect(page.getByRole('heading', { name: 'Cleared-for-site checklist' })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('Not cleared').first()).toBeVisible();

    for (const name of [names.papers, names.medical]) {
      await page.getByRole('button', { name: `Record ${name}` }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('textbox', { name: /Date done/ }).fill(orgToday());
      await page.keyboard.press('Tab');
      await dialog.getByRole('button', { name: 'Save' }).click();
      await expect(dialog).toHaveCount(0);
    }

    const row = (name: string) => page.getByRole('listitem').filter({ hasText: name });
    await expect(row(names.papers).getByText('Done', { exact: true })).toBeVisible();
    await expect(row(names.medical).getByText('Done', { exact: true })).toBeVisible();
    await expect(row(names.induction).getByText('Not done', { exact: true })).toBeVisible();
    await expect(page.getByText('Done', { exact: true })).toHaveCount(2);
    await expect(page.getByText('Not done', { exact: true })).toHaveCount(1);
    await expect(page.getByText('Not cleared').first()).toBeVisible();
  } finally {
    if (personId) {
      await svc.from('person_clearances').delete().eq('person_id', personId);
      await svc.from('people').delete().eq('id', personId);
    }
    await svc.from('clearance_items').delete().eq('org_id', ORG_ID).like('name', `${run}%`);
    await hr.cleanup();
  }
});

test('JOB-H2b the HR Officer clears three items in one dialog, parks one as waiting with the client reference, and attaches the certificate', async ({ page }) => {
  const run = runId('JOBH2B');
  const hr = await roleJobUser(svc, 'hr_officer', run);
  const names = { induction: `${run} induction`, medical: `${run} medical`, papers: `${run} papers`, badge: `${run} badge` };
  let personId = '';
  let filePath: string | null = null;
  try {
    personId = need('person', await svc.from('people').insert({ org_id: ORG_ID, name: `${run} person` }).select('id').single()).id as string;
    need('items', await svc.from('clearance_items').insert(Object.values(names).map((name, i) => ({ org_id: ORG_ID, name, sort_order: i }))).select('id'));

    await hr.signIn(page);
    await page.goto('/administration/clearance');
    await page.getByRole('link', { name: new RegExp(`${run} person`) }).click();
    await expect(page.getByRole('heading', { name: 'Cleared-for-site checklist' })).toBeVisible({ timeout: 30_000 });

    // Three items, ONE dialog.
    for (const name of [names.induction, names.medical, names.papers]) await page.getByRole('checkbox', { name: `Select ${name}` }).click();
    await page.getByRole('button', { name: 'Record 3 selected' }).click();
    const bulk = page.getByRole('dialog');
    await expect(bulk.getByText('Record 3 items')).toBeVisible();
    await bulk.getByRole('textbox', { name: /Date done/ }).fill(orgToday());
    await page.keyboard.press('Tab');
    await bulk.getByRole('button', { name: 'Save' }).click();
    await expect(bulk).toHaveCount(0);
    const row = (name: string) => page.getByRole('listitem').filter({ hasText: name });
    for (const name of [names.induction, names.medical, names.papers]) await expect(row(name).getByText('Done', { exact: true })).toBeVisible();

    // The badge waits on the client's schedule: expected date, the client's reference, the certificate attached.
    await page.getByRole('button', { name: `Record ${names.badge}` }).click();
    const one = page.getByRole('dialog');
    await one.getByLabel('Status').selectOption('waiting');
    await one.getByRole('textbox', { name: /Expected on/ }).fill(inDays(14));
    await page.keyboard.press('Tab');
    await one.getByLabel(/Client reference/).fill('CLIENT-REF-7');
    await one.getByLabel('Proof file').setInputFiles({ name: 'attendance.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 attendance list') });
    await one.getByRole('button', { name: 'Save' }).click();
    await expect(one).toHaveCount(0);

    await expect(row(names.badge).getByText('Waiting', { exact: true })).toBeVisible();
    await expect(row(names.badge).getByText('Reference CLIENT-REF-7')).toBeVisible();
    await expect(page.getByText('Not cleared').first()).toBeVisible();
    const saved = need('waiting row', await svc.from('person_clearances').select('done_on, reference, file_path').eq('person_id', personId).not('file_path', 'is', null).single());
    filePath = saved.file_path as string;
    expect(saved.done_on).toBeNull();
    expect(saved.reference).toBe('CLIENT-REF-7');
    expect(filePath.startsWith(`${ORG_ID}/clearance/${personId}/`)).toBe(true);

    // The file is readable from the item.
    const [signed] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/storage/v1/object/sign/expiry-documents/')),
      page.waitForEvent('popup'),
      row(names.badge).getByRole('button', { name: `Open file ${names.badge}` }).click(),
    ]);
    expect(signed.status()).toBe(200);
    const link = (await signed.json()) as { signedURL: string };
    const served = await fetch(new URL(`/storage/v1${link.signedURL}`, process.env.SUPABASE_URL));
    expect(served.status).toBe(200);
    expect(await served.text()).toContain('attendance list');
  } finally {
    if (filePath) await svc.storage.from('expiry-documents').remove([filePath]);
    if (personId) {
      await svc.from('person_clearances').delete().eq('person_id', personId);
      await svc.from('people').delete().eq('id', personId);
    }
    await svc.from('clearance_items').delete().eq('org_id', ORG_ID).like('name', `${run}%`);
    await hr.cleanup();
  }
});
