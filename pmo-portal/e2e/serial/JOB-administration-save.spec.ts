// @e2e-isolation: serial - the journey changes two seed organisation switches and restores them after each test.
import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { requireServiceRoleKey, signIn } from '../helpers';
import { expectJobEvents, installJobTap } from '../support/jobAnalytics';

const orgId = '00000000-0000-0000-0000-000000000001';
const key = requireServiceRoleKey();
if (!key) throw new Error('The Administration save journey requires the service role fixture.');
const admin = createClient(process.env.VITE_SUPABASE_URL ?? process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321', key, { auth: { persistSession: false } });
let original: { management_views_enabled: boolean; module_people_crews: boolean } | null = null;

test.beforeEach(async () => {
  const { data, error } = await admin.from('organizations').select('management_views_enabled,module_people_crews').eq('id', orgId).single();
  if (error) throw error;
  original = data;
});

test.afterEach(async () => {
  if (!original) return;
  const { error } = await admin.from('organizations').update(original).eq('id', orgId);
  original = null;
  if (error) throw error;
});

test('an Admin holds two changes, stays and saves them together', async ({ page }) => {
  await signIn(page, 'admin@acme.test');
  await page.goto('/administration/modules');
  const first = page.getByRole('switch', { name: 'Management views' });
  const second = page.getByRole('switch', { name: 'People and crews' });
  await expect(first).toBeVisible();
  await expect(second).toBeVisible();
  await first.click();
  await second.click();
  await expect(page.getByText('2 unsaved changes')).toBeVisible();
  const before = await admin.from('organizations').select('management_views_enabled,module_people_crews').eq('id', orgId).single();
  expect(before.data).toEqual(original);
  await page.getByRole('link', { name: 'Users', exact: true }).click();
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await page.getByRole('button', { name: 'Stay on this page' }).click();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('listitem').getByText('Changes saved', { exact: true })).toBeVisible();
  await expect(page.getByText('2 unsaved changes')).toBeHidden();
  await page.reload();
  await expect(first).toHaveAttribute('aria-checked', String(!original!.management_views_enabled));
  await expect(second).toHaveAttribute('aria-checked', String(!original!.module_people_crews));
});

test('JOB-E13 ADM-6 an Admin switches one module: one start when it is staged, one done after the save', async ({ page }) => {
  await installJobTap(page);
  await signIn(page, 'admin@acme.test');
  await page.goto('/administration/modules');
  await page.getByRole('switch', { name: 'People and crews' }).click();
  await expect(page.getByText('1 unsaved change', { exact: true })).toBeVisible();
  await expectJobEvents(page, 'ADM-6', ['user_job_started']);
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('1 unsaved change', { exact: true })).toBeHidden();
  await expectJobEvents(page, 'ADM-6', ['user_job_started', 'user_job_done']);
  const { data } = await admin.from('organizations').select('management_views_enabled,module_people_crews').eq('id', orgId).single();
  expect(data).toEqual({ ...original!, module_people_crews: !original!.module_people_crews });
});

test('Finance cannot edit Admin-only module switches', async ({ page }) => {
  await signIn(page, 'finance@acme.test');
  await page.goto('/administration/modules');
  await expect(page.getByText("Administration is an Admin, Executive, or platform Operator area. You don't have access.")).toBeVisible();
  await expect(page.getByRole('switch', { name: 'Management views' })).toHaveCount(0);
  const { data, error } = await admin.from('organizations').select('management_views_enabled,module_people_crews').eq('id', orgId).single();
  expect(error).toBeNull();
  expect(data).toEqual(original);
});
