// @e2e-isolation: read-only — public /privacy + /terms nav; a localStorage toggle only, no DB reads/writes.
import { test, expect } from '@playwright/test';

/**
 * AC-CON-003: Given a user who has opted out, When they navigate and trigger errors, Then no network
 * request is made to the PostHog host, and the preference survives a reload.
 *
 * The CONTROL assertion is load-bearing. Analytics is disabled whenever VITE_POSTHOG_KEY is not a
 * valid phc_ key, which is the default everywhere except this lane's dev server — so without first
 * proving that an OPTED-IN session DOES attempt PostHog requests, the opt-out assertion would pass
 * against a build with no analytics at all and prove nothing.
 */
const PH_HOST = /ph-e2e\.invalid/;
const POSTHOG_KEY = 'phc_e2econsentlanefakekey00000'; // matches playwright.config.ts's consent webServer env
// posthog-js's OWN persisted consent flag (consent.js: `OPT_OUT_PREFIX + token`, localStorage by
// default) — '1' granted, '0' denied. Reading this directly is what makes the in-session test below
// reliable: it is a synchronous SDK-internal state flip, not a network-flush timing race (see that
// test's own comment for why observing NETWORK traffic in-session turned out not to be viable here).
const SDK_CONSENT_KEY = `__ph_opt_in_out_${POSTHOG_KEY}`;

async function countPosthogRequests(
  page: import('@playwright/test').Page,
  run: (hits: string[]) => Promise<void>,
) {
  const hits: string[] = [];
  await page.route(PH_HOST, async (route) => {
    hits.push(route.request().url());
    await route.abort();
  });
  await run(hits);
  return hits;
}

test('AC-CON-003 CONTROL: an opted-in session DOES attempt PostHog requests', async ({ page }) => {
  const hits = await countPosthogRequests(page, async (hits) => {
    await page.goto('/privacy');
    await expect
      .poll(() => hits.length, { message: 'the control must fail if analytics is not actually enabled in this lane' })
      .toBeGreaterThan(0);
  });
  expect(hits.length, 'the control must fail if analytics is not actually enabled in this lane')
    .toBeGreaterThan(0);
});

test('AC-CON-003 (in-session): opting out immediately flips the REAL SDK\'s own consent state, before any reload, and it survives an SPA navigation and a thrown error', async ({ page }) => {
  // The reload-based test below only proves "we never called init() again" — a DIFFERENT
  // protection (client.ts's readOptOut() guard on doInit). This test is the case security flagged
  // as untested: the SDK is still LIVE in this tab (init already ran) and only
  // `posthog.opt_out_capturing()` (plus our own belt-and-braces guard on capture/captureException)
  // stands between the user and PostHog for the rest of this session.
  //
  // This asserts the REAL SDK's own persisted consent flag (posthog-js's `ConsentManager`,
  // `__ph_opt_in_out_<token>` in localStorage) rather than counting network requests. Tried the
  // network-count approach first and abandoned it: against this lane's synthetic host + `route.abort`
  // /`route.fulfill`, NO capture-endpoint traffic was ever observed within any reasonable wait —
  // even for a fully opted-IN session that never opts out at all (posthog-js's request queue appears
  // to need a real remote-config response shape to proceed past its startup fetches, not a synthetic
  // one). That makes a "zero requests" assertion in this narrow in-session window vacuous in EITHER
  // direction. The consent flag, in contrast, is a synchronous state write `opt_out_capturing()`
  // makes immediately and does not depend on anything reaching the network — and it is exactly the
  // mechanism spec/ADR-0067 relies on to say "capture stops now, in this session".
  // The SDK now loads after the first screen (deferred start), so "live in this tab" is waited for, as
  // the CONTROL proves it: the SDK's own startup requests. An opt-out before that skips init entirely.
  const hits = await countPosthogRequests(page, async (hits) => {
    await page.goto('/privacy');
    await expect.poll(() => hits.length, { message: 'the SDK must be live before this in-session test opts out' }).toBeGreaterThan(0);
  });
  expect(hits.length).toBeGreaterThan(0);
  const toggle = page.getByRole('checkbox', { name: /usage analytics/i });

  // Baseline: an opted-in session has NOT denied consent at the SDK level (granted or pending).
  const beforeOptOut = await page.evaluate((key) => localStorage.getItem(key), SDK_CONSENT_KEY);
  expect(beforeOptOut).not.toBe('0');

  await toggle.check();
  await expect(toggle).toBeChecked();

  const readConsent = () => page.evaluate((key) => localStorage.getItem(key), SDK_CONSENT_KEY);
  await expect.poll(readConsent, { message: 'posthog.opt_out_capturing() must flip the REAL SDK consent flag immediately' })
    .toBe('0');

  // SPA navigation (react-router `Link`, not a full page load) — the in-memory SDK state (and our
  // `initialized` flag) survives this, unlike the reload-based test below.
  await page.getByRole('link', { name: /^Terms$/ }).click();
  await expect(page).toHaveURL(/\/terms$/);
  expect(await readConsent(), 'consent must not silently re-grant across an SPA navigation').toBe('0');

  // AC-CON-003's own wording is "navigate AND TRIGGER ERRORS" — dispatch an uncaught error;
  // AnalyticsProvider's global `window.addEventListener('error', ...)` routes this into
  // `analyticsClient.captureException`, which (belt-and-braces) no-ops for an opted-out browser
  // regardless of what the SDK's own consent flag says (client.test.ts unit-covers that no-op
  // directly against a mock; this e2e's job is only the consent-flag side of the story).
  await page.evaluate(() => {
    window.setTimeout(() => {
      throw new Error('AC-CON-003 in-session opt-out probe');
    }, 0);
  });
  await page.waitForTimeout(500);
  expect(await readConsent(), 'consent must not silently re-grant after an uncaught error').toBe('0');

  // Back to /privacy (SPA nav again) — the checkbox lives there, not on /terms.
  await page.getByRole('link', { name: /^Privacy$/ }).click();
  await expect(page.getByRole('checkbox', { name: /usage analytics/i })).toBeChecked();
  expect(await readConsent()).toBe('0');
});

test('AC-CON-003: after opting out, the open page and every later one make ZERO new PostHog requests, and the choice survives a reload', async ({ page }) => {
  // The one request allowed to finish after the opt-out is one already on its way at that moment. The
  // settings script is held open here so that this is a known request: it is under way when the person
  // opts out, and its failure afterwards is what used to make posthog-js ask for its settings again.
  const seen: string[] = [];
  let failSettingsScript = () => {};
  const optedOut = new Promise<void>((resolve) => { failSettingsScript = resolve; });
  await page.route(PH_HOST, async (route) => {
    const url = route.request().url();
    seen.push(url);
    if (/\/config\.js$/.test(new URL(url).pathname)) await optedOut;
    await route.abort();
  });

  // Not 'load': the held script may delay that event.
  await page.goto('/privacy', { waitUntil: 'domcontentloaded' });
  await expect
    .poll(() => seen.some((url) => /\/config\.js(\?|$)/.test(url)), { message: 'the settings script must be on its way before the opt-out' })
    .toBe(true);
  const onItsWay = seen.length;
  const newRequests = () => seen.slice(onItsWay);

  const toggle = page.getByRole('checkbox', { name: /usage analytics/i });
  await toggle.check();
  await expect(toggle).toBeChecked();
  failSettingsScript();

  // The page that was open at the opt-out: longer than the library's 3-second event queue.
  await page.getByRole('link', { name: /^Terms$/ }).click();
  await expect(page).toHaveURL(/\/terms$/);
  await page.getByRole('link', { name: /^Privacy$/ }).click();
  await expect(page.getByRole('checkbox', { name: /usage analytics/i })).toBeChecked();
  await page.waitForTimeout(4000);
  expect(newRequests(), 'the open page must start no PostHog request after the opt-out').toEqual([]);

  // After a reload init() never runs, so there is no request of any kind.
  await page.reload();
  await expect(page.getByRole('checkbox', { name: /usage analytics/i })).toBeChecked();
  await page.goto('/terms');
  await page.goto('/privacy');
  await page.waitForTimeout(2000);
  expect(newRequests(), 'no PostHog request may start after the reload').toEqual([]);
  await expect(page.getByRole('checkbox', { name: /usage analytics/i })).toBeChecked();
});
