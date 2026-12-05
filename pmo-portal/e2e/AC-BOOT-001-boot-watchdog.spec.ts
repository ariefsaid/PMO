// @e2e-isolation: read-only — signed-out navigation only; aborts one entry chunk via page.route, no DB writes.
/**
 * AC-BOOT-001 (#3388) — when the entry's static modules never load, the page recovers by itself (one guarded
 * reload) or, if the reload fails too, shows a recovery panel whose Reload button works.
 * Needs a production build (E2E_SERVER=build): the aborted file is a hashed entry chunk under /assets/.
 */
import { test, expect, type Page } from '@playwright/test';

test.use({ serviceWorkers: 'block' });
test.setTimeout(90_000);

const ENTRY_CHUNK = '**/assets/i18next-*.js';

async function abortEntryChunk(page: Page, while_: (documentLoads: number) => boolean) {
  let documentLoads = 0;
  let aborted = 0;
  page.on('request', (r) => { if (r.isNavigationRequest() && r.resourceType() === 'document') documentLoads += 1; });
  await page.route(ENTRY_CHUNK, (route) => {
    if (while_(documentLoads)) { aborted += 1; return route.abort(); }
    return route.continue();
  });
  return { aborted: () => aborted, loads: () => documentLoads };
}

test('AC-BOOT-001 an entry chunk cancelled on the first load: the app reloads once by itself and reaches sign-in', async ({ page }) => {
  const probe = await abortEntryChunk(page, (loads) => loads === 1);
  await page.goto('/login');
  await expect(page.getByLabel(/^(email|surel)/i).first()).toBeVisible({ timeout: 40_000 });
  expect(probe.aborted(), 'the chunk really was cancelled').toBeGreaterThan(0);
  expect(probe.loads(), 'exactly one recovery reload').toBe(2);
  await expect(page.locator('#boot-recovery')).toHaveCount(0);
  expect(await page.evaluate(() => sessionStorage.getItem('pmo_boot_reload')), 'guard cleared after a good boot').toBeNull();
});

test('AC-BOOT-001 an entry chunk cancelled on every load: a recovery panel shows and its Reload recovers the app', async ({ page }) => {
  let probeOn = true;
  const probe = await abortEntryChunk(page, () => probeOn);
  await page.goto('/login');
  const panel = page.locator('#boot-recovery');
  await expect(panel.getByRole('alert')).toBeVisible({ timeout: 40_000 });
  expect(probe.aborted()).toBeGreaterThan(0);
  expect(probe.loads(), 'one automatic reload, then the panel').toBe(2);
  await expect(panel.getByRole('link', { name: /sign-in|masuk/i })).toHaveAttribute('href', '/login');

  probeOn = false; // the network heals
  await panel.getByRole('button', { name: /^(reload|muat ulang)$/i }).click();
  await expect(page.getByLabel(/^(email|surel)/i).first()).toBeVisible({ timeout: 40_000 });
  await expect(panel).toHaveCount(0);
});
