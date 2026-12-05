/* eslint-disable */
// @e2e-isolation: read-only — throwaway #3392 diagnosis probe, never merged.
import { test, type Route } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { loadEnv } from 'vite';
import { signIn, requireServiceRoleKey } from './helpers';

const viteEnv = loadEnv('development', process.cwd(), 'VITE_');
const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? viteEnv.VITE_SUPABASE_URL;

// What each held file is: route = the destination page's own catalogue; shell = a speculative shell catalogue.
const HOLDS: Record<string, RegExp | null> = {
  none: null,
  routeNs: /\/en\/recordFolders\.json$/,
  home: /\/en\/home\.json$/,
  shellImprest: /\/en\/imprest\.json$/,
  shellProfilePrefs: /\/en\/profilePreferences\.json$/,
  administration: /\/en\/administration\.json$/,
  repoDepFx: /\/assets\/fxRates-[^/]+\.js$/,
  repoDepBudgets: /\/assets\/budgets-[^/]+\.js$/,
};

for (const [hold, re] of Object.entries(HOLDS)) test(`zz opus 3392 hold ${hold}`, async ({ page }) => {
  test.setTimeout(90_000);
  const admin = createClient(url!, requireServiceRoleKey()!, { auth: { persistSession: false } });
  const p = await admin.from('projects').select('id').eq('status', 'Ongoing Project').limit(1).single();
  await signIn(page, 'finance@acme.test');
  const held: Route[] = [];
  if (re) await page.route(re, (r) => { held.push(r); });
  const t0 = Date.now();
  const boot = page.waitForResponse((r) => r.url().includes('/rpc/shell_bootstrap'), { timeout: 30_000 });
  const read = page.waitForRequest((r) => /\/rest\/v1\/projects\?/.test(r.url()), { timeout: 60_000 }).then(() => Date.now());
  await page.goto(`/projects/${p.data!.id}/overview`, { waitUntil: 'commit' });
  await boot;
  const tBoot = Date.now();
  // Failure bound, not a wait: an unheld page reads well inside it.
  const whileHeld = await Promise.race([read.then((t) => t - tBoot), new Promise<null>((r) => setTimeout(() => r(null), 10_000))]);
  const heldCount = held.length;
  const tRelease = Date.now();
  for (const r of held) await r.continue().catch(() => undefined);
  const after = await read.then((t) => t - tRelease, () => null);
  const marks = await page.evaluate(() => performance.getEntriesByType('mark').filter((m) => /^(gate|page:commit|pv:active|q:fetch:\["project"|repo:(call|ready):getWithRefs)/.test(m.name)).map((m) => `${Math.round(m.startTime)} ${m.name.slice(0, 50)}`));
  console.log('OPUS3392HOLD ' + JSON.stringify({ hold, heldCount, readMsAfterBootWhileHeld: whileHeld, readMsAfterRelease: whileHeld === null ? after : 'n/a', bootMs: tBoot - t0, marks: marks.slice(0, 14), heldUrls: held.map((r) => r.request().url().split('/').pop()) }));
});
