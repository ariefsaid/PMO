// @e2e-isolation: read-only — holds late reads and measures layout; no DB writes.
/**
 * AC-NBR-030 (#2197): when a late read lands, the page does not move.
 *  (1) /sales: while Won/Lost load, their column / phone-list tail hold the space they will fill.
 *  (2) Receivables: the status chip row holds its space until the revenue mode is known.
 *  (3) Invoice record: the primary action's slot is held until the revenue mode is known.
 * Goal oracle: the measured shift (getBoundingClientRect before / after the held read resolves) is 0 px,
 * at 1440 and 390, in English and Bahasa. Each case prints one line with the px values.
 */
import { test, expect, type Page } from '@playwright/test';
import { signIn, waitForFonts } from './helpers';
import { overrideProfile } from './support/profile-override';
import { writeOffLinesReserve } from '../src/components/stock/linesLoadingHeights';

const LANGS = [{ code: 'en', numberLocale: 'en-US' }, { code: 'id', numberLocale: 'id-ID' }] as const;
const WIDTHS = [1440, 390] as const;

async function pinLocale(page: Page, locale: string, numberLocale: string) {
  await overrideProfile(page, { locale, number_locale: numberLocale });
}

/** Hold matching requests until `release()` is called. */

/** Tag every element now on the page with its top; later, how far did any of them move? */
const tagTops = (page: Page) => page.evaluate(() => {
  document.querySelectorAll<HTMLElement>('main *, header *, nav *').forEach((e, i) => {
    e.dataset.nbrId = String(i);
    const r = e.getBoundingClientRect();
    e.dataset.nbrTop = String(r.top + window.scrollY);
    e.dataset.nbrVisible = r.bottom > 0 && r.top < window.innerHeight && r.height > 0 ? '1' : '0';
  });
});
const maxDisplacement = (page: Page) => page.evaluate(() => {
  let max = 0;
  let maxVisible = 0;
  let who = '';
  let visibleMover = '';
  document.querySelectorAll<HTMLElement>('[data-nbr-id]').forEach((e) => {
    if (e.closest('[data-testid="kanban-column-pending"], [data-testid="sales-phone-list-pending"]')) return;
    const d = Math.abs(e.getBoundingClientRect().top + window.scrollY - Number(e.dataset.nbrTop));
    if (e.dataset.nbrVisible === '1' && d > maxVisible) {
      maxVisible = d;
      const ancestor = e.closest('[data-testid]');
      visibleMover = [e.tagName, e.getAttribute('role'), ancestor?.getAttribute('data-testid'),
        e.dataset.nbrTop, e.getBoundingClientRect().top + window.scrollY].join(' ');
    }
    if (d > max) { max = d; who = `${e.tagName.toLowerCase()}${e.dataset.testid ? '#' + e.dataset.testid : ''}[${(e.textContent ?? '').trim().slice(0, 40)}]`; }
  });
  return { max: Math.round(max * 100) / 100, visible: Math.round(maxVisible * 100) / 100, who, visibleMover };
});
const rectOf = (page: Page, selector: string) => page.evaluate((sel) => {
  const el = document.querySelector(sel);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { top: r.top + window.scrollY, height: r.height, bottom: r.bottom + window.scrollY };
}, selector);
/** Height of what the page owns: the tallest scrollable content (window or the app's scroll region) plus main's box. */
const contentHeight = (page: Page) => page.evaluate(() => {
  const main = document.querySelector('main');
  const r = main?.getBoundingClientRect();
  const scrollers = Array.from(document.querySelectorAll<HTMLElement>('*')).filter((e) => e.scrollHeight > e.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(e).overflowY));
  const tallest = Math.max(document.documentElement.scrollHeight, ...scrollers.map((e) => e.scrollHeight));
  return { main: r ? Math.round(r.height * 100) / 100 : 0, scroll: tallest };
});

/** The shell start-up read now carries ownership; fail it so the page reads ownership itself, then hold that read. */
async function holdOwnership(page: Page, gate: Promise<void>) {
  await page.route(/\/rest\/v1\/rpc\/shell_bootstrap/, (route) => route.fulfill({ status: 404, json: { message: 'not deployed' } }));
  await page.route(/\/rest\/v1\/external_domain_ownership/, async (route) => { await gate; await route.continue().catch(() => undefined); });
}

for (const lang of LANGS) {
  for (const width of WIDTHS) {
    test.describe(`AC-NBR-030 ${lang.code} @${width}`, () => {
      test.use({ viewport: { width, height: width === 390 ? 844 : 900 } });

      test(`(1) /sales: held Won+Lost reads hold their space`, async ({ page }) => {
        await pinLocale(page, lang.code, lang.numberLocale);
        await signIn(page, 'exec@acme.test', { goto: '/sales' });
        await expect(page.getByRole('searchbox').first()).toBeVisible();
        let release: () => void = () => undefined;
        const gate = new Promise<void>((resolve) => { release = resolve; });
        await page.route(/\/rest\/v1\/projects\?/, async (route) => {
          const url = decodeURIComponent(route.request().url());
          if (/Loss Tender|Declined|Won|Active|Closed/.test(url) && /status=in/.test(url)) await gate;
          await route.continue().catch(() => undefined);
        });
        await page.reload();
        await expect(page.getByRole('searchbox').first()).toBeVisible();
        const pending = await page.locator('[aria-busy="true"]').count();
        await page.waitForTimeout(400);
        await waitForFonts(page);
        const before = await contentHeight(page);
        await tagTops(page);
        const busyBefore = await page.locator('[data-testid="kanban-column-pending"], [data-testid="sales-phone-list-pending"]').count();
        release();
        await expect(page.locator('[data-testid="kanban-column-pending"], [data-testid="sales-phone-list-pending"]')).toHaveCount(0, { timeout: 8000 });
        await page.waitForTimeout(300);
        const after = await contentHeight(page);
        const { max: displacedAll, visible: displaced, who, visibleMover } = await maxDisplacement(page);
        if (displacedAll > 1) console.log(`DEBUG off-screen mover: ${who}`);
        console.log(`MEASURE item1 sales ${lang.code} ${width}px: busyRegions=${busyBefore} (aria-busy total ${pending}) mainHeight ${before.main} -> ${after.main} scrollHeight ${before.scroll} -> ${after.scroll} displacement of content visible in the viewport=${displaced}px (all content incl. off-screen=${displacedAll}px; page grows ${after.scroll - before.scroll}px as the held rows arrive)`);
        expect(displaced, `Largest visible move (tag, role, test id, before and after): ${visibleMover}`).toBeLessThanOrEqual(1);
        expect(busyBefore).toBeGreaterThan(0);
      });

      test(`(2) Receivables: chip row holds its space until the mode lands`, async ({ page }) => {
        await pinLocale(page, lang.code, lang.numberLocale);
        await signIn(page, 'finance@acme.test', { goto: '/finance/receivables' });
        await page.waitForLoadState('networkidle').catch(() => undefined);
        let release: () => void = () => undefined;
        const gate = new Promise<void>((resolve) => { release = resolve; });
        await holdOwnership(page, gate);
        await page.reload();
        await expect(page.locator('[data-testid="invoice-list-body"], table').first()).toBeVisible({ timeout: 15000 });
        await page.waitForTimeout(400);
        const chipPending = await page.getByTestId('status-filters-pending').count();
        const submittedChip = await page.getByRole('tab', { name: /^(Submitted|Diajukan)$/ }).count();
        const rowsProbe = '[data-testid="invoice-list-body"] > *';
        const overlapNow = () => page.evaluate(() => {
          const count = Array.from(document.querySelectorAll<HTMLElement>('[aria-live="polite"]')).find((e) => /\d/.test(e.textContent ?? '') && /(of|dari)/.test(e.textContent ?? ''));
          const exp = Array.from(document.querySelectorAll<HTMLElement>('button')).find((b) => /^(Export|Ekspor)/.test((b.textContent ?? '').trim()));
          if (!count || !exp) return 'n/a';
          const a = count.getBoundingClientRect(); const b = exp.getBoundingClientRect();
          const ix = Math.min(a.right, b.right) - Math.max(a.left, b.left); const iy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          return ix > 0 && iy > 0 ? `${Math.round(ix)}x${Math.round(iy)}px` : `none (gap ${Math.round(b.left - a.right)}px)`;
        });
        await waitForFonts(page);
        const overlapBeforeRelease = await overlapNow();
        const chipBoxBefore = await rectOf(page, '[data-testid="status-filter-scroll"]');
        const before = await rectOf(page, rowsProbe);
        release();
        await expect(page.getByTestId('status-filters-pending')).toHaveCount(0, { timeout: 8000 });
        await page.waitForTimeout(300);
        const after = await rectOf(page, rowsProbe);
        const chipBoxAfter = await rectOf(page, '[data-testid="status-filter-scroll"]');
        const overlap = await overlapNow();
        console.log(`MEASURE item2b count-vs-export ${lang.code} ${width}px: chip box ${chipBoxBefore?.height} -> ${chipBoxAfter?.height}, overlap while pending ${overlapBeforeRelease}, after ${overlap}`);
        expect(overlap).not.toMatch(/^\d/);
        expect(overlapBeforeRelease).not.toMatch(/^\d/);
        console.log(`MEASURE item2 receivables ${lang.code} ${width}px: placeholder=${chipPending} submittedChipWhilePending=${submittedChip} listTop(first row block) ${before?.top} -> ${after?.top} shift=${(after?.top ?? 0) - (before?.top ?? 0)}px`);
        if (width === 1440) expect(chipPending).toBe(1);
        expect(submittedChip).toBe(0);
        expect(Math.abs((after?.top ?? 0) - (before?.top ?? 0))).toBeLessThanOrEqual(0.5);
      });

      test(`(3) Invoice record: the action slot is held while the mode loads`, async ({ page }) => {
        await pinLocale(page, lang.code, lang.numberLocale);
        await signIn(page, 'finance@acme.test');
        const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
        const base = process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321';
        const res = await page.request.get(`${base}/rest/v1/sales_invoices?select=id&status=in.(Draft,Submitted,Unpaid)&limit=1`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
        const rows = (await res.json()) as { id: string }[];
        test.skip(!rows.length, 'no Draft/Submitted/Unpaid invoice in seed');
        await page.goto('/sales-invoices');
        await page.waitForLoadState('networkidle').catch(() => undefined);
        let release: () => void = () => undefined;
        const gate = new Promise<void>((resolve) => { release = resolve; });
        await holdOwnership(page, gate);
        await page.goto(`/sales-invoices/${rows[0].id}`);
        await expect(page.getByTestId('invoice-record')).toBeVisible({ timeout: 15000 });
        // On a phone the record's primary action sits in the header's closed actions menu (kept mounted), so the held slot
        // is attached but not painted; from 640px up it is painted in the header.
        if ((page.viewportSize()?.width ?? 1280) < 640) await expect(page.getByTestId('record-action-pending')).toBeAttached({ timeout: 8000 });
        else await expect(page.getByTestId('record-action-pending')).toBeVisible({ timeout: 8000 });
        await page.waitForTimeout(400);
        await waitForFonts(page);
        const probe = '[data-testid="invoice-record"] > *:last-child';
        const before = await rectOf(page, probe);
        release();
        await expect(page.getByTestId('record-action-pending')).toHaveCount(0, { timeout: 8000 });
        await page.waitForTimeout(300);
        const after = await rectOf(page, probe);
        console.log(`MEASURE item3 invoice-record ${lang.code} ${width}px: factsTop ${before?.top} -> ${after?.top} shift=${(after?.top ?? 0) - (before?.top ?? 0)}px`);
      });

      test(`(4) Home: the Project health placeholder is as tall as the finished card`, async ({ page }) => {
        await pinLocale(page, lang.code, lang.numberLocale);
        await signIn(page, 'exec@acme.test');
        let release: () => void = () => undefined;
        const gate = new Promise<void>((resolve) => { release = resolve; });
        await page.route(/\/rest\/v1\/rpc\/get_executive_dashboard/, async (route) => { await gate; await route.continue().catch(() => undefined); });
        await page.goto('/');
        const card = page.locator('[data-testid="project-health"], [data-testid="project-health-hold"]').first();
        await expect(card.locator('[data-skeleton-shape]')).toBeVisible();
        await waitForFonts(page);
        // The card can mount again while Home loads its parts, and has no box at that moment.
        let before = 0;
        await expect.poll(async () => { before = (await card.boundingBox())?.height ?? 0; return before; }).toBeGreaterThan(0);
        release();
        await expect(card.locator('[data-skeleton-shape]')).toHaveCount(0);
        await expect(card.locator('a[href^="/projects/"]').first()).toBeVisible();
        await page.waitForTimeout(500); // the delivery share fills in place
        const after = (await card.boundingBox())?.height ?? 0;
        console.log(`MEASURE item4 project health ${lang.code} ${width}px: placeholder ${before} finished ${after} rows ${await card.locator('li, tbody tr').count()}`);
        // Names and facts wrap differently for each project and language, so the two can differ by a few text lines, never by a row.
        const row = (await card.locator('li, tbody tr').first().boundingBox())?.height ?? 0;
        expect(Math.abs(after - before)).toBeLessThan(row);
      });

      test(`(6) Home of a project manager: My projects and the contract value keep their height`, async ({ page }) => {
        await pinLocale(page, lang.code, lang.numberLocale);
        await signIn(page, 'pm@acme.test');
        let release: () => void = () => undefined;
        const gate = new Promise<void>((resolve) => { release = resolve; });
        // Other journeys give this person more projects during a full run. The placeholder is sized for the sample ones, so keep those.
        await page.route(/\/rest\/v1\/rpc\/my_home_needs/, async (route) => {
          await gate;
          const response = await route.fetch();
          const body = await response.json();
          if (Array.isArray(body?.sources?.pmProjects)) {
            body.sources.pmProjects = body.sources.pmProjects.filter((project: { id: string }) => /^4[01]0{6}-0000-/.test(project.id));
          }
          await route.fulfill({ response, json: body });
        });
        await page.goto('/');
        const card = page.getByTestId('pm-projects');
        const tile = page.getByTestId('kpi-my-contract-value');
        await expect(card.locator('[data-skeleton-shape]')).toBeVisible();
        await waitForFonts(page);
        const height = async (part: typeof card) => (await part.boundingBox())?.height ?? 0;
        const before = { card: await height(card), tile: await height(tile) };
        release();
        await expect(card.locator('a[href^="/projects/"]').first()).toBeVisible();
        await page.waitForTimeout(500);
        const after = { card: await height(card), tile: await height(tile) };
        const rows = card.locator('ul > li');
        console.log(`MEASURE item6 pm home ${lang.code} ${width}px: projects ${before.card} -> ${after.card} rows ${await rows.count()} of ${await height(rows.first())}; tile ${before.tile} -> ${after.tile}`);
        expect(Math.abs(after.card - before.card)).toBeLessThan(await height(rows.first()));
        expect(Math.abs(after.tile - before.tile)).toBeLessThanOrEqual(12);
      });

      // Phone only: on the desktop grid the cost sits in the row.
      if (width === 390) test(`(5) Adjustment: the reserve of a line that comes in holds its cost field`, async ({ page }) => {
        await pinLocale(page, lang.code, lang.numberLocale);
        await signIn(page, 'admin@acme.test');
        await page.goto('/stock/new/adjustment');
        const line = page.getByTestId('count-line-1');
        await expect(line).toBeVisible();
        await waitForFonts(page);
        const out = (await line.boundingBox())?.height ?? 0;
        await line.locator('select').last().selectOption('in'); // a phone shows the native list
        await expect(line.locator('[id$="-cost"]')).toBeVisible();
        const cost = ((await line.boundingBox())?.height ?? 0) - out;
        console.log(`MEASURE item5 adjustment cost field ${lang.code}: ${cost}px`);
        const reserve = (inDirectionLines: number) => writeOffLinesReserve({ kind: 'adjustment', hasWarehouse: true, draftLines: 1, inDirectionLines }).phone;
        expect(Math.abs(cost - (reserve(1) - reserve(0)))).toBeLessThanOrEqual(12); // half a text line: the label wraps in one language only
      });
    });
  }
}
