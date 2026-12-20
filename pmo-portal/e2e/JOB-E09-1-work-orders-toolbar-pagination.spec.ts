// @e2e-isolation: self-isolated — creates a unique local client, project and 55 issued work orders; deletes only rows linked to this run in finally.
// JOB-E09-1 (story 9.1) — a Project Manager filters the work-order list, sees the matching-of-total count in the one
// toolbar row, changes the page size (25 default, 25/50/100 offered), opens page two and reloads: the page number,
// page size and filter stay in the address and the same filtered page returns.
import { test, expect } from '@playwright/test';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { requireServiceRoleKey, signIn } from './helpers';
import { requireMatchingLocalSupabaseUrls } from '../src/lib/testing/localSupabaseUrl';

test.setTimeout(120_000);

test('JOB-E09-1 the list toolbar keeps chips, count and numbered pages with the page in the address', async ({ page }) => {
  const serviceKey = requireServiceRoleKey();
  if (!serviceKey) throw new Error('JOB-E09-1 requires the local fixture service client');
  const admin: SupabaseClient = createClient(requireMatchingLocalSupabaseUrls(undefined, undefined), serviceKey, { auth: { persistSession: false } });
  const suffix = 'E09-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
  const total = 55;
  let companyId = '';
  let projectId = '';
  let failure: unknown;
  const cleanupFailures: string[] = [];
  const cleanup = async (label: string, op: () => PromiseLike<{ error: { message: string } | null }>) => {
    try { const r = await op(); if (r.error) cleanupFailures.push(label + ': ' + r.error.message); }
    catch (e) { cleanupFailures.push(label + ': ' + (e instanceof Error ? e.message : String(e))); }
  };

  try {
    const profile = await admin.from('profiles').select('org_id').eq('email', 'pm@acme.test').single();
    if (profile.error) throw new Error('JOB-E09-1 fixture profile: ' + profile.error.message);
    const orgId = profile.data.org_id;
    const company = await admin.from('companies').insert({ org_id: orgId, name: 'Client ' + suffix, type: 'Client' }).select('id').single();
    if (company.error) throw new Error('JOB-E09-1 fixture client: ' + company.error.message);
    companyId = company.data.id;
    const project = await admin.from('projects').insert({
      org_id: orgId, name: 'Toolbar project ' + suffix, status: 'Ongoing Project', currency: 'EUR', client_id: companyId,
      contract_value: 1_000_000, tax_treatment: 'exclusive', tax_amount: 0, subject_to_vat: false, tax_rate: null,
      tax_base_numerator: 1, tax_base_denominator: 1,
    }).select('id').single();
    if (project.error) throw new Error('JOB-E09-1 fixture project: ' + project.error.message);
    projectId = project.data.id;
    const orders = Array.from({ length: total }, (_, i) => ({
      org_id: orgId, project_id: projectId, title: 'Toolbar journey ' + suffix + ' ' + (i + 1),
      client_po_number: 'PO-' + suffix + '-' + (i + 1), status: 'Issued', wo_number: 'WO-' + suffix + '-' + (i + 1),
      issued_at: new Date().toISOString(), order_value: 1_000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'EUR',
    }));
    const seeded = await admin.from('work_orders').insert(orders);
    if (seeded.error) throw new Error('JOB-E09-1 fixture work orders: ' + seeded.error.message);

    await signIn(page, 'pm@acme.test');
    await page.goto('/work-orders');
    // Filter to this run's rows: the search box is in the one toolbar row, beside the chips and the count.
    await page.getByRole('searchbox', { name: 'Search by number, title or project' }).fill(suffix);
    const count = page.getByTestId('list-page-count');
    await expect(count).toHaveText(new RegExp(`^${total} of \\d+ work orders?$`));
    // The pager offers 25 by default, with 25, 50 and 100 only.
    const pageSize = page.getByRole('combobox', { name: 'Rows per page' });
    await expect(pageSize).toHaveValue('25');
    await expect(pageSize.locator('option')).toHaveCount(3);
    // Change the page size: it lands in the address and the rows follow it.
    await pageSize.selectOption('50');
    await expect(page).toHaveURL(/pageSize=50/);
    // Open page two: the number stays in the address beside the filter.
    await page.getByRole('button', { name: 'Page 2' }).click();
    await expect(page).toHaveURL((url) => url.searchParams.get('q') === suffix && url.searchParams.get('page') === '2' && url.searchParams.get('pageSize') === '50');
    await expect(page.getByRole('row', { name: new RegExp('WO-' + suffix + '-51') })).toBeVisible();
    // Reload: the same filtered page returns, count unchanged, page size still 50.
    await page.reload();
    await expect(page).toHaveURL((url) => url.searchParams.get('q') === suffix && url.searchParams.get('page') === '2' && url.searchParams.get('pageSize') === '50');
    await expect(page.getByRole('row', { name: new RegExp('WO-' + suffix + '-51') })).toBeVisible();
    await expect(page.getByRole('row', { name: new RegExp('WO-' + suffix + '-1\\b') })).toBeHidden();
    await expect(count).toHaveText(new RegExp(`^${total} of \\d+ work orders?$`));
    await expect(pageSize).toHaveValue('50');
  } catch (e) {
    failure = e;
  } finally {
    if (projectId) await cleanup('delete work orders', () => admin.from('work_orders').delete().eq('project_id', projectId));
    if (projectId) await cleanup('delete project', () => admin.from('projects').delete().eq('id', projectId));
    if (companyId) await cleanup('delete client', () => admin.from('companies').delete().eq('id', companyId));
  }
  if (cleanupFailures.length > 0) {
    const ce = new Error('JOB-E09-1 cleanup failed: ' + cleanupFailures.join('; '));
    if (failure) throw new AggregateError([failure, ce], 'JOB-E09-1 failed and cleanup reported errors');
    throw ce;
  }
  if (failure) throw failure;
});
