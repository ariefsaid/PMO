import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './e2e', testMatch: 'PERF-BUDGET-001-read-budget.spec.ts',
  fullyParallel: true, workers: 2, retries: 0, globalTimeout: (process.env.PERF_BUDGET_FULL === '1' ? 30 : 15) * 60 * 1000,
  use: { baseURL: process.env.PERF_URL ?? 'http://127.0.0.1:4277' },
  reporter: 'list',
});
