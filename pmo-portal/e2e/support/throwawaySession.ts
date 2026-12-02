import { expect, type Page } from '@playwright/test';
import { ok, need, serviceClient } from './jobFixtures';
import { releaseProfileReferences } from './jobRole';

/**
 * #3186 — a spec that clicks Sign out must do it as its OWN user. The app signs out globally, which
 * deletes every refresh token of that user, including the shared fixture session `signIn` replays;
 * every later spec signing in as that seed user then lands on /login once its access token expires.
 * This clones a seed user's profile (role, job role, org) into a throwaway login, signs in through the
 * real form, and removes it afterwards. `operator: true` also makes it a platform operator.
 */
export async function throwawayLike(seedEmail: string, opts: { operator?: boolean } = {}) {
  const service = serviceClient('throwaway session');
  const seed = need('seed profile', await service.from('profiles').select('*').eq('email', seedEmail).single());
  const email = `signout-${crypto.randomUUID()}@example.test`;
  const password = `${crypto.randomUUID()}-Aa1!`;
  const created = await service.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error || !created.data.user) throw created.error ?? new Error('No user created');
  const id = created.data.user.id;
  const cleanup = async () => {
    await service.from('platform_operators').delete().eq('user_id', id);
    await service.from('notifications').delete().eq('owner_id', id);
    releaseProfileReferences(id);
    await service.from('profiles').delete().eq('id', id);
    await service.auth.admin.deleteUser(id);
  };
  try {
    ok('throwaway profile', await service.from('profiles').insert({ ...seed, id, email, full_name: `Sign-out ${seed.full_name}`, manager_id: null }));
    if (opts.operator) ok('throwaway operator', await service.from('platform_operators').insert({ user_id: id, granted_by: id }));
  } catch (error) { await cleanup(); throw error; }
  return {
    email,
    password,
    cleanup,
    async signIn(page: Page) {
      await page.goto('/login');
      await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); history.replaceState(null, '', location.href); });
      await page.reload();
      await page.getByLabel(/email/i).fill(email);
      await page.getByLabel(/password/i).fill(password);
      await page.getByRole('button', { name: /sign in/i }).click();
      await expect(page).toHaveURL(/\/$/, { timeout: 20_000 });
    },
  };
}
