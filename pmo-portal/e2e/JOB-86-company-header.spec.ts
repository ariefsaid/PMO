// @e2e-isolation: self-isolated — creates a disposable Project Manager and company, then removes them.
import { test, expect } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { need, ok, ORG_ID, runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';

let db: SupabaseClient;
let pm: Awaited<ReturnType<typeof roleJobUser>> | undefined;
let companyId = '';

test.afterEach(async () => {
  if (companyId) {
    await db.from('record_changes').delete().eq('entity_id', companyId);
    ok('company cleanup', await db.from('companies').delete().eq('id', companyId));
  }
  await pm?.cleanup();
  companyId = '';
  pm = undefined;
});

test('a project manager edits a company from its record header', async ({ page }) => {
  db = serviceClient('JOB-86');
  const run = runId('JOB86');
  pm = await roleJobUser(db, 'project_manager', run);
  companyId = need('company', await db.from('companies').insert({ org_id: ORG_ID, name: `${run} client`, type: 'Client' }).select('id').single()).id as string;
  await pm.signIn(page);
  await page.goto(`/companies/${companyId}`);
  const header = page.getByTestId('record-header');
  await expect(header.getByRole('heading', { name: `${run} client` })).toBeVisible();
  await header.getByTestId('company-edit').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(/company name/i).fill(`${run} updated`);
  await dialog.getByRole('button', { name: /save company/i }).click();
  await expect(dialog).not.toBeVisible();
  await expect(header.getByRole('heading', { name: `${run} updated` })).toBeVisible();
  await expect(header.getByRole('button', { name: /more actions/i })).toHaveCount(0);
});

test('a project manager reads the activity of a company\'s live contacts and adds one', async ({ page }) => {
  db = serviceClient('JOB-86');
  const run = runId('JOB86A');
  pm = await roleJobUser(db, 'project_manager', run);
  companyId = need('company', await db.from('companies').insert({ org_id: ORG_ID, name: `${run} client`, type: 'Client' }).select('id').single()).id as string;
  // The contacts and their activities are removed below, before the company.
  const contact = async (name: string, archived: boolean) => need(name, await db.from('contacts')
    .insert({ org_id: ORG_ID, company_id: companyId, full_name: `${run} ${name}`, ...(archived ? { archived_at: new Date().toISOString() } : {}) }).select('id').single()).id as string;
  const live = await contact('live', false);
  const left = await contact('left', true);
  ok('activities', await db.from('crm_activities').insert([
    { org_id: ORG_ID, contact_id: live, kind: 'Call', subject: `${run} call with live` },
    { org_id: ORG_ID, contact_id: left, kind: 'Call', subject: `${run} call with left` },
  ]));
  try {
    await pm.signIn(page);
    await page.goto(`/companies/${companyId}`);
    await expect(page.getByText(`${run} call with live`)).toBeVisible();
    await expect(page.getByText(`${run} call with left`)).toHaveCount(0);
    await page.getByTestId('company-log-activity').click();
    await page.getByLabel('Subject').fill(`${run} new note`);
    await page.getByRole('button', { name: 'Save activity' }).click();
    await expect(page.getByText(`${run} new note`).first()).toBeVisible();
    await expect.poll(async () => (await db.from('crm_activities').select('id').eq('contact_id', live).eq('subject', `${run} new note`)).data?.length).toBe(1);
  } finally {
    ok('activity cleanup', await db.from('crm_activities').delete().in('contact_id', [live, left]));
    ok('contact cleanup', await db.from('contacts').delete().in('id', [live, left]));
  }
});
