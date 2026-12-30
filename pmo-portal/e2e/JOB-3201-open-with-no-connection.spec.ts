// @e2e-isolation: self-isolated — each journey signs in as its own throwaway member; no shared user or org-wide row changes.
/**
 * JOB-3201 — a person opens the installed app with no connection. The frame opens at once and its data areas say that
 * they wait for a connection. When the connection returns, the profile is read again before anything else counts.
 * Needs a production build (E2E_SERVER=build — what CI serves): the dev server's worker keeps no files, so nothing opens offline.
 */
import { test, expect, type Page } from '@playwright/test';
import { ok, serviceClient } from './support/jobFixtures';
import { throwawayLike } from './support/throwawaySession';

const COPY = 'pmo.last-profile.v1';
const WAITING = 'Waiting for a connection…';
const frame = (page: Page) => page.getByRole('navigation', { name: /primary navigation/i });
const main = (page: Page) => page.getByRole('main');

/** Opens the page once more with the app's files on the device, then cuts the connection. */
async function goOffline(page: Page, path: string, beforeCut?: () => Promise<void>) {
  await page.goto(path);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await expect.poll(() => page.evaluate(async () => {
    let n = 0;
    for (const name of await caches.keys()) n += (await (await caches.open(name)).keys()).length;
    return n;
  }), { timeout: 60_000 }).toBeGreaterThan(5);
  await page.reload();
  await expect(frame(page)).toBeVisible({ timeout: 20_000 });
  await page.waitForLoadState('networkidle');
  await expect.poll(() => page.evaluate((key) => localStorage.getItem(key) !== null, COPY)).toBe(true);
  await beforeCut?.();
  await page.context().setOffline(true);
}

test('JOB-3201 the frame opens with no connection, waits, and shows the data when the connection returns', async ({ page }) => {
  test.setTimeout(120_000);
  const pm = await throwawayLike('pm@acme.test');
  try {
    await pm.signIn(page);
    await goOffline(page, '/projects');
    // The usual case: the access token ran out while the app was closed, and only the server can renew it.
    await page.evaluate(() => {
      const key = Object.keys(localStorage).find((k) => /^sb-.*-auth-token$/.test(k))!;
      localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)!), expires_at: 1 }));
    });
    await page.reload();
    // The old wait was 8.5 seconds, ending on the profile error page.
    await expect(frame(page)).toBeVisible({ timeout: 5_000 });
    await expect(main(page).getByText(WAITING).filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText('Your profile could not be loaded.')).toHaveCount(0);

    await page.context().setOffline(false);
    await expect(main(page).getByRole('link').first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(WAITING)).toHaveCount(0);
  } finally { await page.context().setOffline(false); await pm.cleanup(); }
});

test('JOB-3201 a role that changed while the person was away takes effect when the connection returns', async ({ page }) => {
  test.setTimeout(120_000);
  const service = serviceClient('offline role change');
  const pm = await throwawayLike('pm@acme.test');
  try {
    await pm.signIn(page);
    await goOffline(page, '/projects');
    await page.reload();
    await expect(frame(page)).toBeVisible({ timeout: 5_000 });
    ok('role change', await service.from('profiles').update({ role: 'Engineer', built_in_role: null }).eq('email', pm.email));
    await page.context().setOffline(false);
    await expect.poll(() => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '{}').profile?.role, COPY), { timeout: 20_000 }).toBe('Engineer');
    await expect(frame(page).getByRole('link', { name: 'Sales Pipeline' })).toHaveCount(0);
  } finally { await page.context().setOffline(false); await pm.cleanup(); }
});

test('JOB-3201 a session that ended while the person was away goes to sign-in, and the stored profile is removed', async ({ page }) => {
  test.setTimeout(120_000);
  const service = serviceClient('offline session end');
  const pm = await throwawayLike('pm@acme.test');
  try {
    await pm.signIn(page);
    await goOffline(page, '/projects');
    await page.reload();
    await expect(frame(page)).toBeVisible({ timeout: 5_000 });
    const token = await page.evaluate(() => {
      const key = Object.keys(localStorage).find((k) => /^sb-.*-auth-token$/.test(k))!;
      return JSON.parse(localStorage.getItem(key)!).access_token as string;
    });
    expect((await service.auth.admin.signOut(token, 'global')).error).toBeNull();
    await page.context().setOffline(false);
    await expect(page).toHaveURL(/\/login$/, { timeout: 20_000 });
    expect(await page.evaluate((key) => localStorage.getItem(key), COPY)).toBeNull();
  } finally { await page.context().setOffline(false); await pm.cleanup(); }
});

test('JOB-3201 a browser that wrongly reports no connection does not keep the page waiting', async ({ page }) => {
  test.setTimeout(120_000);
  const pm = await throwawayLike('pm@acme.test');
  try {
    await pm.signIn(page);
    await page.goto('/projects');
    await expect(main(page).getByRole('link').first()).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => page.evaluate((key) => localStorage.getItem(key) !== null, COPY)).toBe(true);
    await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'onLine', { get: () => false }));
    // The held renewal is the hard case: the access token ran out and no `online` event will come.
    await page.evaluate(() => {
      const key = Object.keys(localStorage).find((k) => /^sb-.*-auth-token$/.test(k))!;
      localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)!), expires_at: 1 }));
    });
    await page.reload();
    expect(await page.evaluate(() => navigator.onLine)).toBe(false);
    await expect(main(page).getByRole('link').first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(WAITING)).toHaveCount(0);
  } finally { await pm.cleanup(); }
});

test('JOB-3201 a sign-out with no connection stays after a reload, and ends the session when the connection returns', async ({ page }) => {
  test.setTimeout(120_000);
  const pm = await throwawayLike('pm@acme.test');
  const session = () => page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => /^sb-.*-auth-token$/.test(k));
    return key ? JSON.parse(localStorage.getItem(key)!).access_token as string : null;
  });
  try {
    await pm.signIn(page);
    await goOffline(page, '/projects', async () => {
      // The menu's code is kept on the device once the menu was open.
      await page.getByRole('button', { name: /account menu/i }).click();
      await expect(page.getByRole('menuitem', { name: /sign out/i })).toBeVisible();
    });
    await page.reload();
    await expect(frame(page)).toBeVisible({ timeout: 5_000 });
    const token = await session();
    await page.getByRole('button', { name: /account menu/i }).click();
    await page.getByRole('menuitem', { name: /sign out/i }).click();
    await expect(page).toHaveURL(/\/login$/, { timeout: 5_000 });
    await expect(page.getByLabel('Email')).toBeVisible();

    await page.reload();
    await expect(page.getByLabel('Email')).toBeVisible({ timeout: 10_000 });
    await expect(frame(page)).toHaveCount(0);

    await page.context().setOffline(false);
    await expect.poll(session, { timeout: 30_000 }).toBeNull();
    await expect(page.getByLabel('Email')).toBeVisible();
    // The server no longer accepts the session that was signed out.
    expect((await serviceClient('offline sign-out').auth.getUser(token!)).error).not.toBeNull();
    await pm.signIn(page);
    await expect(frame(page)).toBeVisible({ timeout: 20_000 });
  } finally { await page.context().setOffline(false); await pm.cleanup(); }
});
