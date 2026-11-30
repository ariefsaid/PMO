// @e2e-isolation: self-isolated — the first person is a throwaway clone of the PM (so Sign out, which is global, never
// revokes a shared seed session); reads seeded projects only; the device copy lives in this browser's IndexedDB.
import { test, expect, type Page } from '@playwright/test';
import { signIn } from './helpers';
import { throwawayLike } from './support/throwawaySession';

/**
 * AC-PQC-001  A screen reopens from the device copy before the network answers, then refreshes (#3021, ADR-0129).
 * AC-PQC-002  After sign-out and a sign-in as another person, none of the first person's data is on the device or
 *             on screen.
 *
 * "The network has not answered" is made exact: every data read is held until the spec releases it (only the sign-in
 * bootstrap, which says who is signed in, goes through). Whatever paints while held came from the device.
 * Seed: P003 "Acme Internal Platform" is an on-hand project in the Projects list, never mutated by any spec.
 */

test.setTimeout(120_000);
const PROJECT = 'Acme Internal Platform';

/** Every key and value in the device copy, read without creating the database when it is absent. */
async function deviceCopy(page: Page): Promise<{ keys: string[]; text: string }> {
  return page.evaluate(async () => {
    const names = (await indexedDB.databases()).map((d) => d.name);
    if (!names.includes('pmo-screens')) return { keys: [], text: '' };
    return new Promise((resolve) => {
      const open = indexedDB.open('pmo-screens');
      open.onerror = () => resolve({ keys: [], text: '' });
      open.onsuccess = () => {
        const db = open.result;
        if (!db.objectStoreNames.contains('v1')) { db.close(); resolve({ keys: [], text: '' }); return; }
        const store = db.transaction('v1').objectStore('v1');
        const keys = store.getAllKeys();
        const values = store.getAll();
        values.onsuccess = () => {
          db.close();
          resolve({ keys: keys.result.map(String), text: JSON.stringify(values.result) });
        };
      };
    });
  });
}

/** Hold every data read until released; the sign-in bootstrap still answers. */
async function holdDataReads(page: Page): Promise<() => Promise<void>> {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const pattern = /\/rest\/v1\/(?!rpc\/shell_bootstrap)/;
  await page.route(pattern, async (route) => {
    await gate;
    await route.continue().catch(() => undefined);
  });
  return async () => { release(); await page.unroute(pattern); };
}

test('AC-PQC-001 + AC-PQC-002: the Projects list reopens from the device copy while reads are held, then refreshes; after sign-out another person sees none of it', async ({ page }) => {
  const first = await throwawayLike('pm@acme.test');
  try {
  // ── AC-PQC-001 — first person sees the list, it is kept on the device ───────────────
  await first.signIn(page);
  await page.goto('/projects');
  await expect(page.getByText(PROJECT).first()).toBeVisible({ timeout: 20_000 });
  await expect.poll(async () => (await deviceCopy(page)).text.includes(PROJECT), { timeout: 15_000 }).toBe(true);
  const [firstKey] = (await deviceCopy(page)).keys;
  const firstUserId = firstKey.split(':')[0];

  // Reopen with no data read answered: the list paints from the device, marked as refreshing.
  const release = await holdDataReads(page);
  await page.reload();
  await expect(page.getByText(PROJECT).first()).toBeVisible({ timeout: 20_000 });
  const refreshing = page.getByTestId('device-copy-refreshing');
  await expect(refreshing).toBeVisible();
  await release();
  // The fresh read lands: the list is still there and the refreshing mark goes away.
  await expect(refreshing).toHaveCount(0, { timeout: 20_000 });
  await expect(page.getByText(PROJECT).first()).toBeVisible();

  // ── AC-PQC-002 — sign-out leaves nothing; the next person gets nothing of the first ─
  await page.getByRole('button', { name: /account menu/i }).click();
  await page.getByRole('menuitem', { name: /sign out/i }).click();
  await expect(page).toHaveURL(/\/login$/, { timeout: 15_000 });
  await expect.poll(async () => (await deviceCopy(page)).keys, { timeout: 10_000 }).toEqual([]);

  const releaseSecond = await holdDataReads(page);
  await signIn(page, 'exec@acme.test');
  await page.goto('/projects');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 20_000 });
  // With every read held, anything on screen could only come from the device: the first person's list must not.
  await expect(page.getByText(PROJECT)).toHaveCount(0);
  await expect(page.getByTestId('device-copy-refreshing')).toHaveCount(0);
  expect((await deviceCopy(page)).keys.some((k) => k.startsWith(`${firstUserId}:`))).toBe(false);
  await releaseSecond();
  // The second person's own fresh read then shows what they may see.
  await expect(page.getByText(PROJECT).first()).toBeVisible({ timeout: 20_000 });
  } finally { await first.cleanup(); }
});
