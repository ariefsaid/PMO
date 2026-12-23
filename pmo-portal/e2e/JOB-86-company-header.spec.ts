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
