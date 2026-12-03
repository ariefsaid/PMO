// @e2e-isolation: read-only — scratch phone screenshots (removed before the final commit)
import { test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { login, waitForFonts } from '../helpers';
import { overrideProfile } from '../support/profile-override';

const MERIDIAN = '41000000-0000-0000-0000-000000000001';
const OUT = process.env.SHOT_OUT ?? '/tmp/shots';
const TAG = process.env.E2E_SHOT_TAG ?? 'x';
mkdirSync(OUT, { recursive: true });
for (const [name, path] of [['tasks', 'tasks'], ['budget', 'budget'], ['procurement', 'procurement']] as const) {
  for (const lang of ['en', 'id'] as const) {
    test(`shot ${name} ${lang}`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      if (lang === 'id') await overrideProfile(page, { locale: 'id', number_locale: 'id-ID' });
      await login(page, 'pm@acme.test');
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
      const targets: Record<string, string> = {
        tasks: '[data-testid="tab-panel-project-detail-tasks"] button[aria-label^="Open task PROC"], [role="tabpanel"] button[aria-label^="Open task PROC"]',
        procurement: '[role="region"][aria-label="Procurement stages"]',
        budget: '[data-testid="budget-forecast-view"]',
      };
      const t = await page.evaluate((sel) => { const e = document.querySelector(sel); const r = e?.getBoundingClientRect(); return r ? { top: r.top, bottom: r.bottom } : null; }, targets[name]);
      console.log(`GEO ${name} ${lang}: ${JSON.stringify(geo)} target=${JSON.stringify(t)}`);
      await page.screenshot({ path: `${OUT}/${TAG}-${name}-${lang}.png` });
    });
  }
}
