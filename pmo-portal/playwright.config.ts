import { defineConfig, devices } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { portFromEnv } from './e2e/support/ports.mjs';

// E2E_CONSENT_LANE=0 drops the `consent` project AND its analytics-enabled :3100 dev server — for
// local runs that don't touch those specs (scripts/e2e-local.sh sets it). CI never sets it.
const consentLane = process.env.E2E_CONSENT_LANE !== '0';

// #1968: which server serves the app — 'dev' (Vite dev server, fast rebuilds, HMR; local default) or
// 'build' (a real production bundle: `vite build` + `vite preview` on the same ports; CI default).
// CI ran e2e against the dev server: every page load made ~3,900 module requests (2.5–2.7 s per
// load on the runner), which both slowed CI and diverged from what production serves. The build
// serves ~100 requests per load. Locally the dev server stays the default for fast iteration;
// opt into build parity with E2E_SERVER=build. The two webServers build to SEPARATE outDirs
// (`dist`, `dist-consent`): Playwright starts them CONCURRENTLY and two vite builds cannot share
// one output directory. The commands call vite directly (not `npm run build`) to skip the postbuild
// sourcemap step — it is a deploy-only concern (AC-PHO-011) and would read the wrong outDir here.
const e2eServer = process.env.E2E_SERVER ?? (process.env.CI ? 'build' : 'dev');
if (e2eServer !== 'dev' && e2eServer !== 'build') {
  throw new Error(`E2E_SERVER must be 'dev' or 'build', got '${e2eServer}'`);
}
// Export the RESOLVED mode (the default depends on CI) so a spec can gate on which server it is
// testing — e.g. the #3415 HTTP/2 guard, which only applies to the production-parity build server.
// This is the config's own choice, never a re-reading of process.env.CI in a test.
process.env.E2E_SERVER = e2eServer;

// #1862: the app and consent-lane ports are overridable so a run can pick a free port instead of
// failing before Playwright starts when another worktree's dev server already holds :3000.
// Defaults (3000/3100) keep CI unchanged. scripts/e2e-local.sh picks free ports and exports these.
const appPort = portFromEnv('E2E_PORT', 3000);
const consentPort = portFromEnv('E2E_CONSENT_PORT', 3100);

// #3415: serve the built app over HTTP/2, as production does. Over plain http the preview server
// speaks HTTP/1.1, so Chrome keeps at most 6 requests in flight to it; a cold open of a heavy
// screen pulls ~230 files and its own locale files wait in that queue for 3.6-4.4 s, which made
// the procurement journeys read late under their 5 s check. https turns on Vite's HTTP/2 server
// (HTTP/1.1 fallback, vite.config.ts `preview.https`), so the harness matches Cloudflare.
// Only build mode: the dev server (local default) stays http and keeps its fast iteration.
const e2eHttps = e2eServer === 'build';
const appProtocol = e2eHttps ? 'https' : 'http';
if (e2eHttps && process.env.E2E_NO_WEBSERVER !== '1') {
  // Generated per run and never committed (scripts/lib/e2e-tls-cert.sh, outside the tree); the
  // two webServers below inherit these through process.env and pass them to vite preview.
  const [tlsKey, tlsCert] = execFileSync('bash', [fileURLToPath(new URL('../scripts/lib/e2e-tls-cert.sh', import.meta.url))], {
    encoding: 'utf8',
  })
    .trim()
    .split('\n');
  process.env.E2E_TLS_KEY = tlsKey;
  process.env.E2E_TLS_CERT = tlsCert;
}

const appUrl = `${appProtocol}://localhost:${appPort}`;
const consentUrl = `${appProtocol}://localhost:${consentPort}`;

// Acceptance (BDD) layer. Each spec maps 1:1 to an AC-### from docs/specs/*.spec.md.
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // #1869: heal/restore the org-wide project-number pattern even after a killed AC-CODE-002 run.
  globalSetup: './e2e/global-project-number-pattern.ts',
  globalTeardown: './e2e/global-project-number-pattern.ts',
  // No retries anywhere: a real failure runs once (not 3x), and a flake fails instead of being
  // retried green — which is also why no lane passes --fail-on-flaky-tests any more.
  retries: 0,
  // A project page loads about 200 script files; a busy CI runner draws it after more than 5 s (23 Dec 2026, two full runs).
  // CI waits 10 s for content. Put this back to the default when the page files are grouped.
  expect: { timeout: process.env.CI ? 10_000 : 5_000 },
  // #306: session-injection removes the per-spec bcrypt that forced workers:1. If CI surfaces
  // shared-DB DATA-race flakes (not auth), revert to `process.env.CI ? 1` — the auth-reuse win
  // stands regardless; DB data isolation is a separate follow-up.
  workers: process.env.CI ? 4 : undefined,
  reporter: [['html', { open: 'never' }]],
  // Write ephemeral artifacts (traces, screenshots, error-context) OUTSIDE the worktree. Two reasons:
  //   1. They are gitignored throwaway output — `/tmp` is the honest home for them.
  //   2. Locally, `supabase functions serve` runs an in-process edge runtime with a project file
  //      watcher. When Playwright wrote `test-results/…` into the worktree mid-run, that watcher
  //      RESTARTED the edge runtime — which returned a transient 503 (cold-start) or, worse,
  //      interrupted `admin-invite-user` mid-invite and surfaced a 502. Moving the artifacts out of
  //      the watched tree stops the restart churn and stabilizes AC-INV-001 (and every other spec).
  outputDir: path.join(os.tmpdir(), 'pmo-portal-test-results'),
  use: {
    baseURL: appUrl,
    // #3415: the build servers present the per-run self-signed certificate from
    // scripts/lib/e2e-tls-cert.sh. The launch flag is what lets Chromium register/run the service
    // worker on that origin too (ignoreHTTPSErrors alone covers the page navigation).
    ...(e2eHttps
      ? { ignoreHTTPSErrors: true, launchOptions: { args: ['--ignore-certificate-errors'] } }
      : {}),
    // With retries 0, 'on-first-retry' would never record; keep the trace of every failure.
    trace: 'retain-on-failure',
    // #2958: a PASSING journey that uses 60% or more of its limit keeps a small JSON summary instead —
    // its route steps, request timings and navigation timings (e2e/support/slowJourney.mjs). A trace for
    // every pass would grow the artifact, so a fast pass keeps nothing. E2E_SLOW_JOURNEY_SHARE overrides
    // the share for a local proof (0 keeps every pass); CI leaves it unset and so keeps the default.
    // Retained only on failure so local/CI runs stay light; these are the CI diagnostics that let
    // `npx playwright show-trace`/the report reconstruct a failing spec's DOM without re-running it.
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    // Pin the browser clock to UTC so the UI's "current week" (derived from the browser's local
    // time) matches the seed's UTC `date_trunc('week', current_date)` week on ANY host timezone.
    // Without this, a host ahead of UTC (e.g. GMT+7, late-UTC-Sunday = local-Monday) computes a
    // different current week than the UTC-seeded data, breaking the timesheet journeys (AC-911,
    // AC-TSE-021). CI is UTC end-to-end so this is a no-op there.
    timezoneId: 'UTC',
    // AC-L10N-061: pin the browser locale too. `timezoneId` alone left the locale inherited from
    // the host — en-US on the dev Mac and on CI — so every money/date assertion in the e2e suite
    // was certifying a locale nobody chose, and would have silently kept passing on a host that
    // defaults elsewhere. The language-switch journey (AC-L10N-060) changes the IN-APP locale via
    // the profile, which is independent of this browser-level pin.
    locale: 'en-US',
  },
  projects: [
    // #306: real form-login happens once here (per seed role), before the chromium project.
    // Captures each role's storageState to e2e/.auth/<email>.json for e2e/helpers.ts signIn().
    // fullyParallel:false pins the 9 role logins (all in auth.setup.ts) to serial: they do REAL
    // bcrypt sign-ins, and running them ~4-concurrent under the global workers:4 would reintroduce
    // the GoTrue-saturation flake this issue removes — with an outsized blast radius, since
    // `dependencies: ['setup']` means one failed login would block every spec.
    { name: 'setup', testMatch: /auth\.setup\.ts/, fullyParallel: false },
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
      dependencies: ['setup'],
      // Exclude the setup file AND the serial lane — the serial project owns e2e/serial/**.
      // AC-CON-003-*/AC-CON-012-*/AC-VISUAL-CHECKBOX-001-* specs run against their own dev
      // server (port 3100, see webServer below) and are excluded here too so they are never
      // also picked up against port 3000.
      testIgnore: [/auth\.setup\.ts/, /\.test\.mjs$/, /e2e\/serial\//, /AC-CON-003-/, /AC-CON-012-/, /AC-VISUAL-CHECKBOX-001-/,
        // the read budget runs only in its own CI job on a clean rich seed (e2e/read-budget.config.ts): data other tests write changes the counts
        /PERF-BUDGET-001-/],
    },
    {
      // @e2e-isolation: serial lane — org-global specs. Run in a SECOND invocation at --workers=1
      // (see the `e2e` npm script) so these never overlap the parallel batch or each other.
      name: 'serial',
      use: { ...devices['Desktop Chrome'] },
      dependencies: ['setup'],
      testMatch: /e2e\/serial\/.*\.spec\.ts/,
      fullyParallel: false,
    },
    ...(consentLane ? [{
      // AC-CON-003/AC-CON-012 run against a SECOND dev server with analytics actually ENABLED.
      // Without it the specs are vacuous: getAnalyticsConfig() disables analytics whenever
      // VITE_POSTHOG_KEY is not a valid phc_ key, which it never is in e2e — so "no request to
      // the PostHog host" / "no third-party request" would pass before any of this work existed.
      // See observability-analytics plan (2026-07-25, in git history) D6.
      name: 'consent',
      use: { ...devices['Desktop Chrome'], baseURL: consentUrl },
      testMatch: /AC-CON-(003|012)-.*\.spec\.ts|AC-VISUAL-CHECKBOX-001-.*\.spec\.ts/,
      fullyParallel: false,
    }] : []),
  ],
  // #3391: the served-fn smoke is Node fetch only; the app builds write dist/ inside the tree the
  // function server watches, restarting its runtime mid-check. E2E_NO_WEBSERVER=1 skips them.
  webServer: process.env.E2E_NO_WEBSERVER === '1' ? [] : [
    {
      command: e2eServer === 'build'
        ? `bash ../scripts/e2e-build-cache.sh dist && npx vite preview --port ${appPort} --strictPort`
        : `npm run dev -- --port ${appPort} --strictPort`,
      url: appUrl,
      // #3415: readiness polling of an https (self-signed) app URL.
      ...(e2eHttps ? { ignoreHTTPSErrors: true } : {}),
      // The authoritative CI/local-promotion lane must serve this checkout, never
      // silently attach to port 3000 from another worktree.
      reuseExistingServer: false,
      timeout: 120_000,
    },
    ...(consentLane ? [{
      // Analytics-ENABLED lane for AC-CON-003 only. The key is a syntactically valid throwaway (it
      // must satisfy isValidPosthogKey); the host is unroutable on purpose, so every PostHog request
      // is trivially identifiable and is intercepted by the spec rather than actually leaving.
      // In build mode the analytics env below is baked in at `vite build` time (import.meta.env is
      // a build-time substitution) — exactly what the lane's CONTROL assertion verifies each run.
      command: e2eServer === 'build'
        ? `bash ../scripts/e2e-build-cache.sh dist-consent && npx vite preview --outDir dist-consent --port ${consentPort} --strictPort`
        : `npm run dev -- --port ${consentPort} --strictPort`,
      url: consentUrl,
      ...(e2eHttps ? { ignoreHTTPSErrors: true } : {}),
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        ...process.env,
        VITE_ANALYTICS_ENABLED: 'true',
        VITE_POSTHOG_KEY: 'phc_e2econsentlanefakekey00000',
        VITE_POSTHOG_HOST: 'https://ph-e2e.invalid',
      },
    }] : []),
  ],
});
