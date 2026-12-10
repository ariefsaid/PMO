// @e2e-isolation: self-isolated — signs in and out as its own throwaway Project Manager (global sign-out must not touch shared fixture sessions, #3186).
/**
 * AC-PWA-020 (#3027) — the installed app keeps its own build files on the device and nothing else.
 * Registers the worker, reloads, and asserts the second open serves the app's scripts from the device and the
 * data API from the network; asserts nothing but build files is stored, and that sign-out leaves only build files.
 * Needs a production build (E2E_SERVER=build — what CI serves): the dev server's worker is unstamped and keeps nothing.
 */
import { test, expect, type Page } from '@playwright/test';
import { throwawayLike } from './support/throwawaySession';

const BUILD_FILE = /^\/(assets\/[^/]+-[A-Za-z0-9_-]{8}\.[a-z0-9]+|catalogues\/[0-9a-f]{12}\/[^/]+\/[^/]+\.json|index\.html)$/;

async function keptUrls(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const out: string[] = [];
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) out.push(`${name} ${request.url}`);
    }
    return out;
  });
}

test('AC-PWA-020 second open serves scripts from the device and data from the network; only build files are kept; sign-out leaves only build files', async ({ page }) => {
  const pm = await throwawayLike('pm@acme.test');
  try {
  await pm.signIn(page);

  // First open: the worker installs in the background and keeps the shell's files.
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await expect.poll(async () => (await keptUrls(page)).length, { timeout: 30_000 }).toBeGreaterThan(5);

  // The first open's own late loads (fetched before the worker took over) must finish before counting starts,
  // or a slow machine records them as second-open scripts that skipped the device.
  await page.waitForLoadState('networkidle');

  // Second open: reload; scripts come from the device, the data API from the network.
  const responses: { url: string; fromWorker: boolean }[] = [];
  page.on('response', (r) => responses.push({ url: r.url(), fromWorker: r.fromServiceWorker() }));
  await page.reload();
  await expect(page.getByRole('navigation', { name: /primary navigation/i })).toBeVisible({ timeout: 20_000 });

  const scripts = responses.filter((r) => /\/assets\/[^/]+\.js$/.test(new URL(r.url).pathname));
  expect(scripts.length, 'scripts were requested').toBeGreaterThan(3);
  expect(scripts.filter((s) => !s.fromWorker), 'every script served from the device').toEqual([]);
  const api = responses.filter((r) => new URL(r.url).port === '54321' || /\/(rest|auth|functions)\/v1\//.test(r.url));
  expect(api.length, 'the data API was called').toBeGreaterThan(0);
  expect(api.filter((a) => a.fromWorker), 'no API answer came from the device').toEqual([]);

  // Nothing but build files is kept, and no API origin ever appears in storage.
  for (const entry of await keptUrls(page)) {
    const url = new URL(entry.split(' ')[1]);
    expect(url.origin, entry).toBe(new URL(page.url()).origin);
    expect(url.pathname, entry).toMatch(BUILD_FILE);
  }

  // Sign-out: only build files remain.
  await page.getByRole('button', { name: /account menu/i }).click();
  await page.getByRole('menuitem', { name: /sign out/i }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect.poll(async () => (await keptUrls(page)).filter((e) => !BUILD_FILE.test(new URL(e.split(' ')[1]).pathname)), { timeout: 10_000 }).toEqual([]);
  expect((await keptUrls(page)).length, 'build files stay for the next open').toBeGreaterThan(5);
  } finally { await pm.cleanup(); }
});
