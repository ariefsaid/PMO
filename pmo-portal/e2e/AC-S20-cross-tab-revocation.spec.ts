// @e2e-isolation: self-isolated — own throwaway account; global sign-out revokes only its sessions.
import { test, expect } from '@playwright/test';
import { throwawayLike } from './support/throwawaySession';

test('AC-S20: revoking a session in one tab sends the other to login without further protected reads', async ({ page, context }) => {
  const user = await throwawayLike('pm@acme.test');
  const peer = await context.newPage();
  try {
    await user.signIn(page);
    await peer.addInitScript(() => {
      const state = { revoked: false, reads: [] as string[] };
      Object.assign(window, { __s20Revocation: state });
      window.addEventListener('storage', (event) => {
        if (event.key?.startsWith('sb-') && event.key.endsWith('-auth-token') && event.newValue === null) state.revoked = true;
      });
      const original = window.fetch.bind(window);
      window.fetch = (input, init) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (state.revoked && /\/(rest|functions|storage)\/v1\//.test(url)) state.reads.push(url);
        return original(input, init);
      };
    });
    await peer.goto('/projects');
    await expect(peer.getByRole('heading', { name: /^projects$/i })).toBeVisible();
    await page.getByRole('button', { name: /account menu/i }).click();
    await page.getByRole('menuitem', { name: /sign out/i }).click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(peer).toHaveURL(/\/login$/);
    const observation = await peer.evaluate(() => (window as typeof window & {
      __s20Revocation: { revoked: boolean; reads: string[] };
    }).__s20Revocation);
    expect(observation.revoked).toBe(true);
    expect(observation.reads).toEqual([]);
    const protectedReads: string[] = [];
    peer.on('request', (request) => {
      if (/\/(rest|functions|storage)\/v1\//.test(request.url())) protectedReads.push(request.url());
    });
    await peer.goto('/projects');
    await expect(peer).toHaveURL(/\/login$/);
    await expect(peer.getByRole('heading', { name: /sign in/i })).toBeVisible();
    expect(protectedReads).toEqual([]);
  } finally {
    await peer.close();
    await user.cleanup();
  }
});
