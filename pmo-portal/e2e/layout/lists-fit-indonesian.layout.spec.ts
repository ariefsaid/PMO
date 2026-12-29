// @e2e-isolation: read-only — changes the language and one project manager in responses only.
import { expect, test } from '@playwright/test';
import { signIn, waitForFonts } from '../helpers';
import { localePatch, overrideProfile } from '../support/profile-override.ts';

/** Indonesian headings are longer than English ones. Each list must still show its last column at 1440. */
const LISTS = [
  '/projects?view=table', '/work-orders', '/procurement', '/finance/receivables', '/finance/payables',
  '/companies', '/contacts', '/expenses', '/imprest',
];

/** The projects list again, with every amount in rupiah. */
const RUPIAH_PASS = '/projects?view=table&page=1';

/** Every dollar amount in an answer, as the same amount in rupiah. */
const inRupiah = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(inRupiah);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, part]) => [key, inRupiah(part)]));
  if (value === 'USD') return 'IDR';
  return typeof value === 'number' && Math.abs(value) > 1000 ? value * 16_000 : value;
};

test('main lists show every column at 1440 in Indonesian', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, 'admin@acme.test');
  await overrideProfile(page, localePatch('id'));
  // The seed projects share one manager. An unassigned project makes the manager column show.
  // One project has a long name without spaces and a long client code, as a client can type them.
  // The second pass has normal names and every amount in rupiah, with one contract in trillions.
  let rupiah = false;
  await page.route('**/rest/v1/projects?*', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch({ maxRetries: 2 });
    const rows: unknown = await response.json().catch(() => null);
    if (!Array.isArray(rows)) return route.fulfill({ response });
    await route.fulfill({ response, json: rows.map((row) => {
      if (!('project_manager_id' in row)) return row;
      if (row.code === 'P003') return { ...row, project_manager_id: null, pm: null };
      if (rupiah) return { ...inRupiah(row) as typeof row, ...(row.code === 'P013' ? { contract_value: 9_123_456_789_012 } : {}) };
      return row.code === 'P013' ? { ...row, name: 'Area-7-Pipe-Identifiers-1798007813971', short_name: null, code: 'CLIENT-1798007813971' } : row;
    }) });
  });
  // Money in rupiah is about 40 px wider per column than in dollars, so the Spent column gets it too.
  await page.route(/rpc\/(get_projects_money_collection|project_list_health|project_budget_positions)/, async (route) => {
    if (!rupiah) return route.fallback();
    const response = await route.fetch({ maxRetries: 2 });
    await route.fulfill({ response, json: inRupiah(await response.json()) });
  });
  // One site cash row, so the list shows its table whatever the database holds.
  await page.route('**/rest/v1/imprest_floats?*', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch({ maxRetries: 2 });
    await route.fulfill({ response, headers: { ...response.headers(), 'content-range': '0-0/1' }, json: [{
      id: '00000000-0000-4000-8000-0000000000f1', currency: 'IDR', float_amount: 5000000,
      created_at: '2026-11-01T00:00:00Z', project: { name: 'Cascade Foods 6.0 MW Ground-Mount PV' },
      custodian: { full_name: 'Diego Salvatierra' },
    }] });
  });
  // A freshly seeded database has no work orders, so the list gets one row.
  await page.route('**/rest/v1/work_orders?*', async (route) => {
    if (route.request().method() !== 'GET' || !route.request().url().includes('project%3Aprojects')) return route.fallback();
    const response = await route.fetch({ maxRetries: 2 });
    await route.fulfill({ response, json: [{
      id: '00000000-0000-4000-8000-0000000000f2', wo_number: 'WO-2612200001', title: 'Inverter bay cabling and earthing, Block A',
      status: 'Issued', project_id: '00000000-0000-4000-8000-0000000000f3', start_date: '2026-11-01', end_date: '2026-12-18',
      created_at: '2026-11-01T00:00:00Z', project: { name: 'Cascade Foods 6.0 MW Ground-Mount PV' },
    }] });
  });

  for (const path of [...LISTS, RUPIAH_PASS]) {
    rupiah = path === RUPIAH_PASS;
    await page.goto(path);
    const table = page.getByRole('main').locator('table').first();
    await expect(table.locator('tbody tr').first(), `${path} shows rows`).toBeVisible({ timeout: 20_000 });
    if (path.startsWith('/projects')) await expect(table.getByRole('columnheader', { name: 'PM', exact: true })).toBeVisible();
    await waitForFonts(page);
    await expect.poll(() => table.evaluate((element) => {
      let box = element.parentElement;
      while (box && !/auto|scroll/.test(getComputedStyle(box).overflowX)) box = box.parentElement;
      return box ? box.scrollWidth - box.clientWidth : -1;
    }), { message: `${path}: px of the table outside its card` }).toBeLessThanOrEqual(1);
    expect(await page.locator('html').getAttribute('lang'), `${path} is in Indonesian`).toBe('id');
  }
});
