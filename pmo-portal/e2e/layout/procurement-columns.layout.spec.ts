// @e2e-isolation: read-only — measures the procurement list at desktop width; the browser rewrites only the
// READ response of procurements (page.route) to give one row a category, so no seed row is ever written.
/**
 * #1791/#2497/#2134 — the procurement list's All view at 1440 and 1280 holds every column (amount, status, next step,
 * requester initials; project and category under the purchase name): nothing under the actions column, no sideways scroll.
 * Only a status pill over 150px may end in an ellipsis; it then names its whole word in the title and never touches the
 * next step.
 */
import { test, expect } from '@playwright/test';
import { signIn, waitForFonts } from '../helpers';
import { overrideProfile } from '../support/profile-override';

for (const width of [1440, 1280]) for (const locale of ['en', 'id'] as const) test(`@layout #1791/#2497/#2134: at ${width}px the columns fit with no sideways scroll and no pill on the next step (${locale})`, async ({ page }) => {
  // Read-only: the profile READ is rewritten to carry the language under test.
  await overrideProfile(page, { locale });
  await page.route('**/rest/v1/procurements?*', async (route) => {
    const request = route.request();
    if (request.method() !== 'GET' || /id=eq\./.test(request.url())) return route.fallback();
    const response = await route.fetch({ maxRetries: 2 });
    let rows: unknown;
    try {
      rows = await response.json();
    } catch {
      return route.fulfill({ response });
    }
    if (!Array.isArray(rows) || rows.length === 0) return route.fulfill({ response });
    // The newest purchase can be another test's draft without a project; the category then stands alone, so pick a row with one.
    const target = (rows as { project_id?: string | null }[]).findIndex((row) => row.project_id);
    const withCategory = rows.map((row, index) => (index === target ? { ...(row as object), budget_category: 'Materials' } : row));
    return route.fulfill({ response, json: withCategory });
  });
  await page.setViewportSize({ width, height: 900 });
  await signIn(page, 'admin@acme.test');
  await page.goto('/procurement?tab=all');
  // #2134: the category rides after the project on the purchase's second line, not in its own column.
  await expect(page.locator('tbody').getByText(locale === 'id' ? /· Material$/ : /· Materials$/).first()).toBeVisible({ timeout: 20_000 });
  await waitForFonts(page);
  const m = await page.evaluate(() => {
    const table = document.querySelector('table')!;
    const scroller = table.closest('.overflow-x-auto, [class*="overflow-x"]') as HTMLElement;
    const heads = Array.from(table.querySelectorAll<HTMLElement>('thead th'));
    const widths: Record<string, number> = {};
    for (const th of heads) widths[th.dataset.colKey ?? 'actions'] = Math.round(th.getBoundingClientRect().width);
    const owner = table.querySelector<HTMLElement>('thead th[data-col-key="owner"]')!;
    const actions = heads[heads.length - 1];
    // The list groups its rows by next step: a group heading row spans the table, so only rows with a cell per column count.
    const rowEls = Array.from(table.querySelectorAll<HTMLElement>('tbody tr')).filter((tr) => tr.children.length === heads.length);
    const col = (key: string) => heads.findIndex((h) => h.dataset.colKey === key);
    const missing = ['owner', 'value', 'stage', 'next-step'].filter((key) => col(key) < 0);
    if (missing.length) throw new Error(`these columns are not in the table header: ${missing.join(', ')}; the header has: ${heads.map((h) => h.dataset.colKey ?? 'actions').join(', ')}`);
    // Every cell in these columns holds its text whole: nothing clipped sideways, no ellipsis.
    const clipped = (key: string) => rowEls.filter((tr) => {
      const cell = tr.children[col(key)] as HTMLElement;
      return cell.scrollWidth > cell.clientWidth || Array.from(cell.querySelectorAll<HTMLElement>('*')).some((el) => el.scrollWidth > el.clientWidth + 1);
    }).length;
    return {
      clipped: { owner: clipped('owner'), value: clipped('value') },
      // A pill stays left of the next step's text, and a cut pill gives its whole word in the title.
      pillFaults: rowEls.filter((tr) => {
        const pill = tr.children[col('stage')].querySelector<HTMLElement>('[data-slot="status-badge"]')!;
        // Measure what the cell draws: its first element is a wrapper without a box of its own.
        const next = document.createRange();
        next.selectNodeContents(tr.children[col('next-step')]);
        const touches = pill.getBoundingClientRect().right >= next.getBoundingClientRect().left;
        return touches || pill.closest('[title]')?.getAttribute('title') !== pill.textContent;
      }).length,
      // A status pill is one line: it never wraps inside itself.
      pillWrapped: rowEls.filter((tr) => {
        const pill = (tr.children[col('stage')] as HTMLElement).querySelector<HTMLElement>('[data-slot="status-badge"]');
        return pill ? pill.getBoundingClientRect().height > 30 : false;
      }).length,
      statusPad: (() => { const cs = getComputedStyle(table.querySelector<HTMLElement>('thead th[data-col-key="stage"]')!); return [cs.paddingLeft, cs.paddingRight]; })(),
      titleMax: Math.max(...rowEls.map((tr) => { const b = tr.querySelector<HTMLElement>('button[aria-label]'); return b ? Math.round(b.getBoundingClientRect().height / parseFloat(getComputedStyle(b).lineHeight)) : 0; })),
      widths,
      tableWidth: Math.round(table.getBoundingClientRect().width),
      scrollerClient: scroller.clientWidth,
      scrollerScroll: scroller.scrollWidth,
      ownerRight: owner.getBoundingClientRect().right,
      actionsLeft: actions.getBoundingClientRect().left,
    };
  });
  console.log('WIDTHS', JSON.stringify(m));
  expect(m.ownerRight).toBeLessThanOrEqual(m.actionsLeft);
  expect(m.scrollerScroll).toBeLessThanOrEqual(m.scrollerClient);
  // #1791 ruling: the table's own width never exceeds the scroller's.
  expect(m.tableWidth).toBeLessThanOrEqual(m.scrollerClient);
  expect(m.clipped).toEqual({ owner: 0, value: 0 });
  expect(m.pillFaults).toBe(0);
  expect(m.pillWrapped).toBe(0);
  expect(m.statusPad.every((v) => parseFloat(v) >= 12)).toBe(true);
  expect(m.titleMax).toBeLessThanOrEqual(2);
});

for (const locale of ['en', 'id'] as const) test(`@layout #1791: at 390px the procurement list menu sits whole inside the screen and shows the chosen list (${locale})`, async ({ page }) => {
  await overrideProfile(page, { locale });
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, 'admin@acme.test');
  await page.goto('/procurement?tab=all');
  const menu = page.getByRole('combobox', { name: locale === 'id' ? /Daftar pengadaan/i : 'Procurement lists' });
  await expect(menu).toBeVisible({ timeout: 20_000 });
  await waitForFonts(page);
  // The views are one compact menu (not a strip of tabs): it is fully on screen and the page does not scroll sideways.
  const box = await menu.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  // The chosen list is the selected option.
  await expect(menu).toHaveValue('all');
});
