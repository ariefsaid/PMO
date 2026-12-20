// @e2e-isolation: self-isolated — creates and deletes its own expense advance and only reads the shared engineer profile.
import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { loadEnv } from 'vite';
import { requireServiceRoleKey, signIn } from './helpers';
import { requireMatchingLocalSupabaseUrls } from '../src/lib/testing/localSupabaseUrl';
import { localePatch, overrideProfile } from './support/profile-override';

const orgId = process.env.E2E_ORG_ID ?? '00000000-0000-0000-0000-000000000001';
const engineerId = '00000000-0000-0000-0000-0000000000a4';
const viteEnv = loadEnv('development', process.cwd(), 'VITE_');
const url = requireMatchingLocalSupabaseUrls(process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_URL ?? viteEnv.VITE_SUPABASE_URL);

test('an engineer opens an employee cash advance and reads its Indonesian name', async ({ page }) => {
  const key = requireServiceRoleKey();
  if (!key) throw new Error('This journey needs SUPABASE_SERVICE_ROLE_KEY');
  const admin = createClient(url, key, { auth: { persistSession: false } });
  const { data, error } = await admin.from('expense_claims').insert({
    org_id: orgId, claimant_id: engineerId, project_id: null, kind: 'advance', currency: 'IDR',
    amount: 250000, title: `Employee advance ${crypto.randomUUID()}`,
  }).select('id').single();
  if (error) throw error;
  try {
    await overrideProfile(page, localePatch('id'));
    await signIn(page, 'engineer@acme.test');
    await page.goto(`/expenses/${data.id}`);
    await expect(page.getByText('Uang muka karyawan', { exact: true })).toBeVisible();
  } finally {
    const removed = await admin.from('expense_claims').delete().eq('id', data.id);
    if (removed.error) throw removed.error;
  }
});
