// @e2e-isolation: read-only — one unauthenticated document load; no DB writes.
import { test, expect } from '@playwright/test';

/**
 * #3415 guard — the e2e harness serves the app over HTTP/2, as production does.
 *
 * The acceptance lane used to run `vite preview` over plain http, which is HTTP/1.1: Chrome holds
 * at most 6 requests to that server in flight, and a cold open of a heavy screen (~230 files)
 * queued its own locale files for 3.6-4.4 s, so the panel landed after the journey's 5 s check
 * (#3415, docs/private cause report). Production is served over HTTP/2 by Cloudflare, so that was
 * a test-harness defect. playwright.config.ts now points the build servers at https with a
 * per-run certificate (vite.config.ts `preview.https`), which makes Vite speak HTTP/2.
 *
 * This guard fails loudly if the harness silently regresses to HTTP/1.1 — the journeys alone only
 * show it as a late-panel red that looks like app slowness. The dev-server lane (E2E_SERVER=dev,
 * the default on a workstation) is http by design and is not what this guard covers, so it skips
 * there (playwright.config.ts exports the resolved mode); the box and CI run the build server.
 */
test('#3415 the app document is served over HTTP/2 (h2)', async ({ page }) => {
  test.skip(
    process.env.E2E_SERVER === 'dev',
    'the dev server (E2E_SERVER=dev) is http/HTTP/1.1 by design; the production-parity build server the box and CI run is what this guard covers',
  );
  await page.goto('/login');
  const protocol = await page.evaluate(
    () => (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming).nextHopProtocol,
  );
  expect(protocol).toBe('h2');
});
