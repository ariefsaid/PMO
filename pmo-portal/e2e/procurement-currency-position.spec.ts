// @e2e-isolation: self-isolated — creates and removes its own project, budget and requests.
import { test, expect } from '@playwright/test';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { loadEnv } from 'vite';
import { signIn, requireServiceRoleKey } from './helpers';
import { requireMatchingLocalSupabaseUrls } from '../src/lib/testing/localSupabaseUrl';

const orgId = process.env.E2E_ORG_ID ?? '00000000-0000-0000-0000-000000000001';
const requester = '00000000-0000-0000-0000-0000000000a4';
const viteEnv = loadEnv('development', process.cwd(), 'VITE_');
const url = requireMatchingLocalSupabaseUrls(process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_URL ?? viteEnv.VITE_SUPABASE_URL);
let admin: SupabaseClient;
let projectId = '';
let ids: string[] = [];

test.beforeEach(async () => {
  const key = requireServiceRoleKey();
  if (!key) throw new Error('Currency position test needs the service role key');
  admin = createClient(url, key, { auth: { persistSession: false } });
  const tag = `currency position ${crypto.randomUUID()}`;
  const project = await admin.from('projects').insert({ org_id: orgId, name: tag, status: 'Ongoing Project', currency: 'USD' }).select('id').single();
  if (project.error) throw project.error;
  projectId = project.data.id;
  const version = await admin.from('budget_versions').insert({ org_id: orgId, project_id: projectId, name: tag, version: 1, status: 'Draft', currency: 'USD' }).select('id').single();
  if (version.error) throw version.error;
  const item = await admin.from('budget_line_items').insert({ org_id: orgId, budget_version_id: version.data.id, category: 'Materials', budgeted_amount: 1000 });
  if (item.error) throw item.error;
  const active = await admin.from('budget_versions').update({ status: 'Active' }).eq('id', version.data.id);
  if (active.error) throw active.error;
  for (const [currency, status, amount] of [['USD', 'Approved', 200], ['EUR', 'Approved', 300], ['USD', 'Requested', 50], ['EUR', 'Requested', 50]] as const) {
    const row = await admin.from('procurements').insert({ org_id: orgId, project_id: projectId, title: tag, requested_by_id: requester, status, currency, total_value: amount }).select('id').single();
    if (row.error) throw row.error;
    ids.push(row.data.id);
  }
});

test.afterEach(async () => {
  if (!admin) return;
  for (const id of ids) {
    const events = await admin.from('procurement_status_events').delete().eq('procurement_id', id);
    if (events.error) throw events.error;
    const procurement = await admin.from('procurements').delete().eq('id', id);
    if (procurement.error) throw procurement.error;
  }
  if (projectId) {
    const versions = await admin.from('budget_versions').delete().eq('project_id', projectId);
    if (versions.error) throw versions.error;
    const project = await admin.from('projects').delete().eq('id', projectId);
    if (project.error) throw project.error;
  }
  ids = [];
  projectId = '';
});

// Split (#1960): the two journeys together ran at 88% of the 30 s timeout with no request over 0.3 s.
test('the budget position compares compatible currency and identifies foreign demand', async ({ page }) => {
  await signIn(page, 'finance@acme.test');
  const positionResponse = page.waitForResponse((response) => response.url().includes('/rpc/project_reserved_position') && response.request().method() === 'POST');
  await page.goto(`/procurement/${ids[2]}`);
  const response = await positionResponse;
  expect(response.ok()).toBe(true);
  const result = await response.json();
  expect(result[0].positions).toEqual(expect.arrayContaining([
    expect.objectContaining({ currency: 'USD', amount: '200.00' }),
    expect.objectContaining({ currency: 'EUR', amount: '300.00' }),
  ]));
  await expect(page.getByRole('heading', { name: 'Budget impact' })).toBeVisible();
  await expect(page.getByText(/Other currencies:.*300/)).toBeVisible();
  // Left after this purchase counts spending too. This project has no ledger reading yet, so spending is not
  // known: the Left figure is not drawn (the page's one hidden-figures line says so) and the amount without
  // spending (1000 budget − 200 reserved − 50 this request) sits under its own label, never as the Left figure.
  await expect(page.getByTestId('stat-tile').filter({ hasText: 'Left after this purchase' })).toHaveCount(0);
  await expect(page.getByTestId('figures-hidden')).toContainText('1 figure hidden');
  // The fallback is visible without a click (ruling 3); only the reason sits behind "Why".
  await expect(page.getByText(/Without spending:.*750 left after orders, reserved and this purchase\./)).toBeVisible();
  await page.getByTestId('figures-hidden').locator('summary').click();
  await expect(page.getByTestId('figures-hidden').getByText(/Left after this purchase\. Spending not known yet/)).toBeVisible();
});

test('a procurement in an incompatible currency shows no headroom comparison', async ({ page }) => {
  await signIn(page, 'finance@acme.test');
  await page.goto(`/procurement/${ids[3]}`);
  // COPY (ux/1110): the panel states the same fact in the redesigned wording — the purchase is in
  // another currency and is therefore not compared with the budget. Oracle unchanged: the user is
  // told there is no comparison, and no headroom figure is claimed.
  await expect(page.getByText(/In a different currency: not compared with the budget/i).first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/headroom remaining/)).not.toBeVisible();
  await expect(page.getByText('Left after this purchase')).toHaveCount(0);
});
