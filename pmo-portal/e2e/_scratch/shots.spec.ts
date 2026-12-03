// @e2e-isolation: read-only — scratch phone screenshots (removed before the final commit)
import { test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { login, waitForFonts } from '../helpers';
import { overrideProfile } from '../support/profile-override';

const MERIDIAN = '41000000-0000-0000-0000-000000000001';
const OUT = process.env.SHOT_OUT ?? '/tmp/shots';
const TAG = process.env.E2E_SHOT_TAG ?? 'x';
mkdirSync(OUT, { recursive: true });
for (const [name, path] of [['tasks', 'tasks'], ['budget', 'budget'], ['procurement', 'procurement'], ['orders', 'orders']] as const) {
  for (const lang of ['en', 'id'] as const) {
    test(`shot ${name} ${lang}`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      if (lang === 'id') await overrideProfile(page, { locale: 'id', number_locale: 'id-ID' });
      await login(page, 'pm@acme.test');
      if (name === 'orders') await page.route('**/rest/v1/rpc/project_orders_table', (r) => r.fulfill({ json: { rows: [1, 2, 3, 4, 5].map((n) => ({
        id: `aaaaaaaa-0000-0000-0000-00000000000${n}`, wo_number: `WO-26100700${n}`, title: `Order ${n} title`, status: 'Issued', project_id: MERIDIAN, project_name: 'Layout project',
        end_date: null, disciplineIds: [], progress: null, billing: null, cost: null, openSteps: 0, late: 0, openTaskCount: 0 })), disciplines: [], areas: [], groups: [], costError: false } }));
      await page.goto(`/projects/${MERIDIAN}/${path}`);
      await page.waitForTimeout(2500);
      if (name === 'budget') await page.getByRole('tab', { name: 'Forecast', exact: true }).click().catch(() => {});
      await waitForFonts(page);
      await page.locator('main').evaluate((el) => { el.scrollTop = 0; });
      await page.waitForTimeout(500);
      const geo = await page.evaluate(() => {
        const q = (sel: string) => document.querySelector(sel)?.getBoundingClientRect();
        const main = document.querySelector('main')!.getBoundingClientRect();
        const bar = q('[data-testid="mobile-sticky-action"]');
        return { mainTop: main.top, mainBottom: main.bottom, inner: window.innerHeight, bar: bar ? bar.top : null,
          panelTop: q('[role="tabpanel"]')?.top, select: q('[data-testid="mobile-project-area-select"]')?.bottom };
      });
      const t = await page.evaluate((nm) => {
        const rectOf = (e: Element | null | undefined) => { const r = e?.getBoundingClientRect(); return r ? { top: Math.round(r.top), bottom: Math.round(r.bottom) } : null; };
        const panel = document.querySelector('[role="tabpanel"]')!;
        const all = Array.from(panel.querySelectorAll('*'));
        let target: Element | null | undefined;
        if (nm === 'tasks') target = panel.querySelector('button[aria-label^="Open task PROC"]');
        else if (nm === 'procurement') target = panel.querySelector('[role="region"][aria-label="Procurement stages"]');
        else if (nm === 'budget') target = all.find((e) => e.children.length === 0 && (e.textContent ?? '').trim() === '$4,500,000' && e.closest('[data-testid="budget-forecast-view"]'));
        else target = panel.querySelector('[data-record-row]');
        // layout skeleton: every block-level child chain of the panel to depth 3
        const lines: string[] = [];
        const walk = (el: Element, d: number) => {
          if (d > 3) return;
          const r = el.getBoundingClientRect();
          if (r.height > 0) lines.push(`${'  '.repeat(d)}${el.tagName.toLowerCase()}${el.getAttribute('data-testid') ? '#' + el.getAttribute('data-testid') : ''} ${Math.round(r.top)}-${Math.round(r.bottom)} ${(el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 30)}`);
          Array.from(el.children).forEach((c) => walk(c, d + 1));
        };
        walk(panel, 0);
        return { target: rectOf(target), lines: lines.join('\n') };
      }, name);
      console.log(`GEO ${name} ${lang}: ${JSON.stringify(geo)} target=${JSON.stringify(t.target)}\n${t.lines}`);
      await page.screenshot({ path: `${OUT}/${TAG}-${name}-${lang}.png` });
      if (lang === 'en') {
        await page.setViewportSize({ width: 390, height: 1500 });
        await page.waitForTimeout(600);
        await page.screenshot({ path: `${OUT}/${TAG}-${name}-tall.png` });
      }
    });
  }
}
