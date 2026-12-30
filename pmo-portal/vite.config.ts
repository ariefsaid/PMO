import BalancedSequencer from './unit-sequencer.mjs';
import path from 'path';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { routeRepositoryPreload, sharedRepositories } from './src/lib/build/routeRepositoryPreload';
import { inlineEnglishFallback } from './src/lib/build/inlineEnglishFallback';
import { catalogueBase, versionedCatalogues } from './src/lib/build/catalogueVersion';
import { appFileCache } from './src/lib/build/appFileCache';
import { apiPreconnect } from './src/lib/build/apiPreconnect';
import { pageHintSources, startupPreload } from './src/lib/build/startupPreload';
import { usesPageFirstReads } from './src/lib/routeQueries/pageFirstReadPaths';
import { codeSplittingGroups, vendorChunkFor } from './src/lib/build/vendorChunk';
import { startupGraph } from './src/lib/build/startupGraph';
import { componentGallery } from './src/lib/build/componentGallery';
import { isDeployBuild } from '../scripts/sourcemapPolicy.mjs';

// ADR-0042 §4: inline the product version + the deployed commit sha at build
// time so a running instance always reports its exact `vX.Y.Z · <sha>`.
// Cloudflare Pages sets CF_PAGES_COMMIT_SHA on every build (prod always stamps
// the deployed commit); local dev falls back to `git rev-parse --short HEAD`.
const pkgVersion = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
).version;
const gitSha =
  (process.env.CF_PAGES_COMMIT_SHA ?? '').slice(0, 7) ||
  (() => {
    try {
      return execSync('git rev-parse --short HEAD').toString().trim();
    } catch {
      return 'dev';
    }
  })();
const buildTime = new Date().toISOString();

// ── Shared Vitest config (perf: test-speed two-environment split) ────────────
// Base excludes: e2e (Playwright), build output, and the eval harness.
// ADR-0052 / FR-AT2-EV-006: `*.eval.ts` case files are a SEPARATE Vitest project
// (vitest.eval.config.ts → `npm run test:evals`) — never the default suite (a
// leaked eval case needs a live provider key + deployed target and would flake
// the fast lane). `evals/harness/runEval.ts` is excluded too (imported only by
// `*.eval.ts`, pulls in supabase-js auth+fetch). The scorer unit tests
// (`evals/harness/scorers.test.ts`) ARE `.test.ts` and DO run.
const BASE_TEST_EXCLUDE = [
  'e2e/**',
  'node_modules/**',
  'dist/**',
  'evals/cases/**',
  'evals/harness/runEval.ts',
];

// Pure-logic suites under src/lib — assigned to the fast `node` environment
// project. The handful that DO touch real DOM APIs (canvas, sessionStorage,
// XHR/ProgressEvent) carry a `// @vitest-environment jsdom` docblock, which
// overrides the project environment per-file, so they run correctly here
// without a per-file exclude list to maintain.
//
// P3c slice 5: `budgetBackstop.test.ts` lives under `supabase/functions/erpnext-sweep/` (outside this
// config's root) because its production sibling (`budgetBackstop.ts`) is Deno- AND Vitest-importable,
// like `pmo-portal/src/lib/budget/budgetGate.ts` — it needs an explicit entry since Vitest's `include`
// globs are resolved relative to `root` and never climb a `../`. Named explicitly (not a `../**`
// glob) so this does NOT pull in that directory's OTHER, Deno-native tests (`Deno.test`/`jsr:` specifier
// imports), which would crash immediately under Vitest/node.
const NODE_LOGIC_INCLUDE = [
  'src/lib/**/*.{test,spec}.ts',
  '../supabase/functions/erpnext-sweep/budgetBackstop.test.ts',
  // P3b task 6.4: `timesheetBackstop.test.ts` is the exact sibling of the entry above — same reason,
  // same shape (a Deno- AND Vitest-importable pure-orchestration module beside its Deno-native tests).
  '../supabase/functions/erpnext-sweep/timesheetBackstop.test.ts',
  // THEME-BACK-06: the queue-fairness proof drives those same pure orchestrators.
  '../supabase/functions/erpnext-sweep/queueFairness.test.ts',
  // ── unit-speed (#1584 scope 4, profiled 2026-10-31): pure-logic suites that lived on the
  // jsdom project but never touch the DOM. jsdom environment load measured ~460-680 ms/file
  // (612 s summed across the suite); these 70 files run under `node` after proving green
  // there (606 tests incl. `CardHead.children.scan`, which stayed on jsdom for its docblock).
  // Every entry was screened for DOM/RTL/axe/storage usage and then run under
  // `environment: 'node'` before moving. New pure-logic suites outside `src/lib` should be
  // added here; anything DOM-adjacent stays on the jsdom project below.
  'src/auth/*.test.ts',
  'src/auth/__tests__/policy.meeting.test.ts',
  'src/components/dashboard/restructure/*.test.ts',
  'src/components/dashboard/procurementStatusTone.test.ts',
  'src/components/dashboard/hub/pm/__tests__/metrics.atRisk.test.ts',
  'src/components/shell/__tests__/*.test.ts',
  'src/components/history/__tests__/historyLabels.test.ts',
  'src/components/history/__tests__/historyPresentation.test.ts',
  'src/components/integrations/erpSetupIncompleteness.test.ts',
  'src/components/integrations/integrationLabels.test.ts',
  'src/components/meetings/lazyChunk.test.ts',
  'src/components/meetings/minutesCopy.test.ts',
  'src/components/meetings/minutesDictionary.test.ts',
  'src/components/meetings/minutesSchema.test.ts',
  'src/components/meetings/minutesSlashMenu.test.ts',
  'src/components/meetings/minutesTailwind.css.test.ts',
  'src/components/timesheets/employeeChoiceLabels.test.ts',
  'src/components/ui/__tests__/DataTable.tableIds.test.ts',
  'src/components/blocks/__tests__/checkboxBorderContrast.test.ts',
  'src/components/ui/__tests__/destructiveTintContrast.test.ts',
  'components/*.test.ts',
  'components/__tests__/*.test.ts',
  'pages/__tests__/AdminUsers.avatarContrast.test.ts',
  'pages/__tests__/drawer-guard.test.ts',
  'pages/admin/costAttributionDraft.test.ts',
  'pages/budget-projection/forecastInterpretation.test.ts',
  'pages/procurement/*.test.ts',
  'pages/procurement/blocks/__tests__/*.test.ts',
  'pages/timesheets/__tests__/timesheetWeekModel.test.ts',
  'pages/sales-pipeline/__tests__/*.test.ts',
  'pages/project-detail/budget/__tests__/budgetModel.test.ts',
  'test/securityHeaders.test.ts',
  'test/smoke.test.ts',
];

const sharedTestOptions = {
  globals: true,
  setupFiles: ['./test/setup.ts'],
  css: false,
  // ── Timeout: 5s (vitest's default) was a CONTENTION detector, not a hang detector ────────
  // Measured 2026-07-28 on a 10-core dev machine. Isolated baselines: AC-AUTHF-036 = 951ms,
  // AC-A11Y-001 (operator/desktop axe scan) = 580ms. Under a full-suite run the SAME tests
  // took 5046ms and 5593ms — a 5-9x slowdown — and failed. They pass 6/6 in isolation.
  //
  // Cause: vitest forks one worker per core, and this suite's jsdom + axe-core + RTL renders
  // are all CPU-bound, so the run oversubscribes the machine and starves its own workers. CI
  // never sees it (dedicated runner), so the false reds land only on developers — who then
  // learn to re-run, which is how a REAL failure eventually gets waved through.
  //
  // 5s over a ~1s test is only 5x headroom, so it measures machine load rather than
  // correctness. A genuine hang (unresolved promise, infinite loop) never completes at ANY
  // timeout, so 15s loses no hang-detection while removing the false-red class.
  // ⚑ This is NOT a performance budget. If a test legitimately approaches 15s, fix the test.
  testTimeout: 15_000,
  hookTimeout: 15_000,
  // AUDIT-M17 (2026-07-04 audit): clear mock call history between tests globally — no more
  // relying on per-file afterEach discipline for call-count assertions. (Implementations set
  // via mockReturnValue/mockImplementation are preserved; this clears calls/results only.)
  clearMocks: true,
  // Dummy Supabase env so client.ts can instantiate in unit tests without a
  // real .env.local (tests that exercise supabase still mock all calls).
  env: {
    VITE_SUPABASE_URL: 'http://localhost:54321',
    VITE_SUPABASE_ANON_KEY: 'test-anon-key',
    VITE_POSTHOG_KEY: '',
    VITE_POSTHOG_HOST: 'https://us.i.posthog.com',
    VITE_ANALYTICS_ENABLED: 'false',
    VITE_DEMO_MODE: 'false',
    VITE_APP_ENV: 'test',
    // Pin the entitlement/feature flags to their defaults so the unit suite is DETERMINISTIC
    // regardless of a developer's .env.local (which scripts/e2e-local.sh writes with these ON for
    // the e2e dev server). Without this pin, running `npm run verify` after an e2e-local run reads
    // the flag-on .env.local and breaks features.test.ts + the flag-gated component tests.
    VITE_FEATURES_USERVIEWS: '',
    VITE_FEATURES_AI_COMPOSER: '',
    VITE_FEATURES_AGENT_ASSISTANT: '',
    VITE_FEATURES_CRM: '',
  },
};

// First-paint route hints: index.html downloads these modules' files on their route only (startupPreload.ts).
const FIRST_PAINT_MODULES = {
  '/projects': ['src/lib/repositories/projects.ts', 'src/lib/repositories/companies.ts'],
};

// Every signed-in page gets the same early download, from the page list the app itself uses.
const PAGE_HINTS: Record<string, string[]> = pageHintSources(readFileSync(path.resolve(__dirname, 'routePreload.ts'), 'utf8'), readFileSync(path.resolve(__dirname, 'pages/project-detail/lazyProjectChunks.ts'), 'utf8'));
// Every page's first read goes through the shared data file (`app-read`), so it downloads with the page's code. Without
// this it is found only when that code runs, one more trip later (#3757). Home also reads through two files of its own.
for (const route of Object.keys(PAGE_HINTS)) PAGE_HINTS[route].push('src/lib/repositories/procurement.ts');
// The file that starts a page's first reads was found only when the startup code ran, so those reads began one trip later (#3785).
for (const route of Object.keys(PAGE_HINTS)) if (usesPageFirstReads(route)) PAGE_HINTS[route].push('src/lib/routeQueries/pageFirstReads.ts');
PAGE_HINTS['/'].push('src/lib/repositories/dashboard.ts', 'src/lib/db/homeNeeds.ts');
for (const [route, files] of Object.entries(FIRST_PAINT_MODULES)) PAGE_HINTS[route] = [...(PAGE_HINTS[route] ?? []), ...files];

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(pkgVersion),
    __GIT_SHA__: JSON.stringify(gitSha),
    __BUILD_TIME__: JSON.stringify(buildTime),
    // Unit tests keep the unversioned `/locales` address (their fetch mocks key on it) and drive the
    // versioned one through `vi.stubEnv`.
    ...(process.env.VITEST
      ? {}
      : { 'import.meta.env.VITE_CATALOGUE_BASE': JSON.stringify(catalogueBase(path.resolve(__dirname, 'public/locales'))) }),
  },
  server: {
    port: 3000,
    host: '0.0.0.0',
  },
  // #3415: the e2e build is served over TLS so `vite preview` speaks HTTP/2, as production
  // (Cloudflare) does. Over plain http the preview server is HTTP/1.1, Chrome holds at most 6
  // requests in flight, and a cold open of a heavy screen queues its own locale files behind ~230
  // route files for seconds — the late-panel red this fixes. playwright.config.ts generates the
  // per-run certificate (scripts/lib/e2e-tls-cert.sh) and exports these two paths; unset in
  // normal dev/build/deploy, so nothing changes there.
  ...(process.env.E2E_TLS_KEY && process.env.E2E_TLS_CERT
    ? {
        preview: {
          https: {
            key: readFileSync(process.env.E2E_TLS_KEY),
            cert: readFileSync(process.env.E2E_TLS_CERT),
          },
        },
      }
    : {}),
  plugins: [componentGallery(), startupGraph({ keepLight: Object.values(FIRST_PAINT_MODULES).flat(), sharedReads: (share) => sharedRepositories(path.resolve(__dirname), share), inVendorChunk: (id) => vendorChunkFor(id) !== undefined }), inlineEnglishFallback(path.resolve(__dirname)), routeRepositoryPreload(path.resolve(__dirname)), versionedCatalogues(path.resolve(__dirname)), apiPreconnect(), startupPreload(PAGE_HINTS), react(), tailwindcss(), appFileCache(path.resolve(__dirname))],
  resolve: {
    alias: [
      { find: '@', replacement: path.resolve(__dirname, '.') },
      // Unit tests only: Node loads the date-fns ESM barrel as ~250 files, about 1.2 s per test file
      // (measured 2026-12-07; 21 of 50 sampled files paid it). The CommonJS barrel loads in ~0.1 s
      // and exports the same functions. The build is not affected: rollup tree-shakes the barrel.
      ...(process.env.VITEST
        ? [{ find: /^date-fns$/, replacement: path.resolve(__dirname, 'node_modules/date-fns/index.cjs') }]
        : []),
    ],
  },
  build: {
    // AC-PHO-011: 'hidden' writes maps without the sourceMappingURL comment; postbuild uploads then deletes them.
    sourcemap: isDeployBuild(process.env) ? 'hidden' : false,
    rollupOptions: {
      output: {
        // Delegated to a TESTED module (src/lib/build/vendorChunk.ts). It used to be an inline
        // closure here, which is how the react rule came to match the literal 'react-router-dom'
        // while the router's code actually lives in node_modules/react-router/ — silently dropping
        // the router out of vendor-react for the whole v7 era, with every test green.
        codeSplitting: { groups: codeSplittingGroups() },
      },
    },
  },
  test: {
    sequence: { sequencer: BalancedSequencer },
    // The Mac is shared by several sessions (PMO + MOS) and CI runs the full suite on every PR, so a
    // local run defaults to 2 workers; CI keeps Vitest's default (all cores of its dedicated runner).
    maxWorkers: process.env.CI ? undefined : 2,
    // ── Two-environment split (perf: test-speed) ──────────────────────────────
    // The jsdom `environment` setup dominated wall-clock (~508s summed across 603
    // files) even though ~165 pure-logic suites under `src/lib/**` never touch the
    // DOM. Vitest 4 dropped `environmentMatchGlobs`, so we split into two
    // `projects`: a fast `node`-environment project for the DOM-free logic tests
    // and a `jsdom` project for everything that renders. Both inherit the root
    // Vite config (plugins/resolve/define) via `extends: true` and the shared
    // `env`/`setupFiles`/`clearMocks` below. `setup.ts` is node-safe — every DOM
    // op in it is guarded by `typeof window !== 'undefined'`.
    //
    // The 3 `src/lib` .ts tests that DO touch real DOM APIs (canvas/createElement,
    // sessionStorage, XHR/ProgressEvent) carry a `// @vitest-environment jsdom`
    // docblock, which overrides the project environment per-file so they run on
    // jsdom even under the node project.
    projects: [
      {
        extends: true,
        test: {
          name: 'node',
          environment: 'node',
          ...sharedTestOptions,
          include: NODE_LOGIC_INCLUDE,
          exclude: BASE_TEST_EXCLUDE,
        },
      },
      {
        extends: true,
        test: {
          name: 'jsdom',
          environment: 'jsdom',
          ...sharedTestOptions,
          include: ['**/*.{test,spec}.{ts,tsx}'],
          // Everything the node project owns is excluded here so each file runs
          // exactly once (the 3 DOM-dependent src/lib suites carry a per-file
          // `@vitest-environment jsdom` docblock and run under the node project).
          exclude: [...BASE_TEST_EXCLUDE, ...NODE_LOGIC_INCLUDE],
        },
      },
    ],
    coverage: {
      provider: 'v8',
      // 'json' writes coverage/coverage-final.json (istanbul shape) for the
      // diff-aware changed-lines gate (scripts/changed-lines-coverage.mjs).
      reporter: ['text', 'html', 'json'],
      // Report EVERY source file, not just test-touched ones (Vitest 4 replaced
      // the old `all: true` with an explicit `include` glob). This makes a
      // newly-added untested file show up as uncovered changed lines rather than
      // being silently absent from the report.
      include: [
        'src/**/*.{ts,tsx}',
        'pages/**/*.{ts,tsx}',
        'components/**/*.{ts,tsx}',
        'data/**/*.{ts,tsx}',
        'App.tsx',
        'appRoutes.tsx',
        'publicPages.ts',
        'index.tsx',
        'types.ts',
      ],
      exclude: ['e2e/**', 'test/**', '**/*.config.*', 'dist/**'],
    },
  },
});
