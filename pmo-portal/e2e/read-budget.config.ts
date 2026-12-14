import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: '.', testMatch: 'PERF-BUDGET-001-read-budget.spec.ts',
  fullyParallel: true, workers: 2, retries: 0, globalTimeout: (process.env.PERF_BUDGET_FULL === '1' || process.env.PERF_BUDGET_RELEASE === '1' ? 60 : 15) * 60 * 1000,
  // The app is served over TLS so it speaks HTTP/2, as production does (#3415); the per-run
  // self-signed certificate is accepted here, and the launch flag covers the manually created
  // contexts in the spec (they bypass the config's context options).
  use: {
    baseURL: process.env.PERF_URL ?? 'https://127.0.0.1:4277',
    ignoreHTTPSErrors: true,
    launchOptions: { args: ['--ignore-certificate-errors'] },
  },
  reporter: 'list',
});
