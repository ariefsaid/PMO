// @e2e-isolation: read-only
import { expect, test } from '@playwright/test';
import { signIn, waitForFonts } from '../helpers';
import { localePatch, overrideProfile } from '../support/profile-override.ts';
type R = Record<string, unknown>;
const toIdr = (v: unknown): unknown => Array.isArray(v) ? v.map(toIdr) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toIdr(x)]))
  : v === 'USD' ? 'IDR' : typeof v === 'number' && Math.abs(v) > 1000 ? v * 16000 : typeof v === 'string' && /^-?\d{4,}(\.\d+)?$/.test(v) ? String(Number(v) * 16000) : v;
const V: Record<string, (r: R, i: number) => R> = {
  base: (r) => r,
  inclusiveOne: (r, i) => i === 0 ? { ...r, tax_treatment: 'inclusive' } : r,
  idrBig: (r, i) => i === 0 ? { ...r, currency: 'IDR', contract_value: 123456789012 } : r,
  idrBigInclusive: (r, i) => i === 0 ? { ...r, currency: 'IDR', contract_value: 123456789012, tax_treatment: 'inclusive' } : r,
  idrHuge: (r, i) => i === 0 ? { ...r, currency: 'IDR', contract_value: 9123456789012 } : r,
  awaiting: (r, i) => i === 0 ? { ...r, contract_value_awaiting: 1000 } : r,
  longClient: (r, i) => i === 0 ? { ...r, client: { ...(r.client as R ?? {}), name: 'ClientCompany-1798007813971-ABCDEFG' } } : r,
  longPm: (r, i) => i === 0 ? { ...r, pm: { full_name: 'Alexandria-Montgomery-Featherstone' } } : r,
realIdr: (r) => toIdr(r) as R,
  realIdrLongPm: (r, i) => ({ ...(toIdr(r) as R), ...(i === 0 ? { pm: { full_name: 'Alexandria-Montgomery-Featherstone' } } : {}) }),
  realIdrHugeLongPm: (r, i) => ({ ...(toIdr(r) as R), ...(i === 0 ? { contract_value: 9123456789012, pm: { full_name: 'Alexandria-Montgomery-Featherstone' } } : {}) }),
  allIdr: (r) => ({ ...r, currency: 'IDR', contract_value: Number(r.contract_value ?? 0) * 16000 }),
};
for (const lang of ['id', 'en'] as const) for (const [name, change] of Object.entries(V).filter(([n]) => /base|realIdr/.test(n))) test('measure ' + lang + ' ' + name, async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, 'admin@acme.test');
  await overrideProfile(page, localePatch(lang));
  await page.route('**/rest/v1/projects?*', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch({ maxRetries: 2 });
    const rows: unknown = await response.json().catch(() => null);
    if (!Array.isArray(rows)) return route.fulfill({ response });
    await route.fulfill({ response, json: rows.map((r, i) => change(r.code === 'P003' ? { ...r, project_manager_id: null, pm: null } : r.code === 'P013' ? { ...r, name: 'Area-7-Pipe-Identifiers-1798007813971', short_name: null, code: 'CLIENT-1798007813971' } : r, i)) });
  });
  if (name.startsWith('realIdr')) await page.route(/rpc\/(get_projects_money_collection|project_list_health|project_budget_positions)/, async (route) => {
    const response = await route.fetch({ maxRetries: 2 }); await route.fulfill({ response, json: toIdr(await response.json()) }); });
  await page.goto('/projects?view=table');
  const table = page.getByRole('main').locator('table').first();
  await expect(table.locator('tbody tr').first()).toBeVisible({ timeout: 20_000 });
  await waitForFonts(page); await page.waitForTimeout(2500);
  const m = await table.evaluate((el) => { let b = el.parentElement; while (b && !/auto|scroll/.test(getComputedStyle(b).overflowX)) b = b.parentElement;
    return { over: b ? b.scrollWidth - b.clientWidth : -1, box: b?.clientWidth, headH: Math.round(el.querySelector('thead tr')!.getBoundingClientRect().height), cols: [...el.querySelectorAll('thead th')].map((h) => (h.textContent ?? '').slice(0, 14) + ':' + Math.round(h.getBoundingClientRect().width)).join(' '), wide: [...el.querySelectorAll('tbody td')].filter((d) => d.scrollWidth > d.clientWidth + 1).map((d) => (d.textContent ?? '').slice(0, 40) + ' +' + (d.scrollWidth - d.clientWidth)).slice(0, 4) }; });
  if (name.startsWith('realIdr')) await page.screenshot({ path: `/home/runner/owed-renders-1229/v-${lang}-${name}.png` });
  console.log('MEASURE ' + lang + ' ' + name + ' ' + JSON.stringify(m));
});
