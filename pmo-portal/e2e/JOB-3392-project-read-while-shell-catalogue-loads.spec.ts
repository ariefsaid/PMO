// @e2e-isolation: read-only — one seeded project opened by Finance with a shell-only catalogue held;
// nothing is written to the database.
import { test, expect, type Route } from '@playwright/test';
import { signIn } from './helpers';

/**
 * #3392 — a page waits for ITS catalogues, not for every catalogue in the boot wave.
 *
 * The route catalogue fence used react-i18next's suspense promise, and `loadNamespaces` waits for
 * every namespace in i18next's `options.ns` — including the 15 speculative shell catalogues. So one
 * shell-only catalogue the page never uses (`imprest`) could hold the page's first data read for the
 * catalogue read limit (8 s).
 *
 * The journey: Finance opens a seeded project overview while `/en/imprest.json` is held open. The
 * page's first `/rest/v1/projects` request must start while that response is still held — the read
 * is the goal, and it is only reachable after the fence lets the page paint. Then the held response
 * is released and the project's name must render.
 */
const PROJECT_ID = '41000000-0000-0000-0000-000000000001';
const PROJECT_NAME = 'Meridian Steelworks 4.2 MW Rooftop PV';

test('a project overview reads its project while an unrelated shell catalogue is still loading', async ({ page }) => {
  await signIn(page, 'finance@acme.test');

  // Hold the shell-only catalogue the project page never uses. The response is never sent until the
  // first project read has arrived, so an 8 s catalogue timeout is the only thing that could release
  // the page instead.
  const held: Route[] = [];
  // The sign-in above already fetched every shell catalogue; with the browser cache on, the next open may
  // reuse one and never ask the network for the held file. Make the measured open ask.
  await (await page.context().newCDPSession(page)).send('Network.setCacheDisabled', { cacheDisabled: true });
  await page.route(/\/en\/imprest\.json$/, (route) => { held.push(route); });

  const firstProjectRead = page.waitForRequest((request) => /\/rest\/v1\/projects\?/.test(request.url()), { timeout: 7_000 });
  await page.goto(`/projects/${PROJECT_ID}/overview`, { waitUntil: 'commit' });

  // The failure bound is the assertion, and it sits 1.5 s under the catalogue read limit: today the
  // read starts only once the held catalogue's 8 s timeout expires (9 s or more after navigation),
  // so a request owed inside this bound means the fence held the page.
  await firstProjectRead;

  // The hold must have happened, or this journey proves nothing. The shell may ask for the catalogue
  // before or after the page's first read (a faster boot reads first), so wait for the request.
  await expect.poll(() => held.length, { message: 'the app requested the held shell catalogue', timeout: 7_000 }).toBeGreaterThan(0);

  for (const route of held) await route.continue();

  await expect(page.getByRole('heading', { name: PROJECT_NAME })).toBeVisible();
});
