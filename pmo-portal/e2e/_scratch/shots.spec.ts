// @e2e-isolation: read-only — scratch phone screenshots (removed before the final commit)
import { test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { login, waitForFonts } from '../helpers';

const MERIDIAN = '41000000-0000-0000-0000-000000000001';
const OUT = process.env.SHOT_OUT ?? '/tmp/shots';
mkdirSync(OUT, { recursive: true });
for (const [name, path] of [['tasks', 'tasks'], ['budget', 'budget'], ['procurement', 'procurement']] as const) {
  test(`shot ${name}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page, 'pm@acme.test');
    await page.goto(`/projects/${MERIDIAN}/${path}`);
    await page.waitForTimeout(2500);
    if (name === 'budget') await page.getByRole('tab', { name: 'Forecast', exact: true }).click().catch(() => {});
    await waitForFonts(page);
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/${process.env.SHOT_TAG ?? 'x'}-${name}.png` });
  });
}
