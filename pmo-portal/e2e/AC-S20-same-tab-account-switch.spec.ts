// @e2e-isolation: self-isolated — two throwaway accounts (PM and engineer clones); each global sign-out revokes only its own sessions.
import { test, expect, type Page } from '@playwright/test';
import { throwawayLike } from './support/throwawaySession';

/** Every visible text line and every sidebar/menu link label on the page right now. */
const readPage = (page: Page) => page.evaluate(() => ({
  lines: document.body.innerText.split('\n').map((line) => line.trim()).filter((line) => line.length >= 3),
  menu: [...document.querySelectorAll('nav a, [role="navigation"] a')].map((a) => (a.textContent ?? '').trim()).filter(Boolean),
}));

test('AC-S20: a second person signing in on the same tab never sees the first person\'s names, figures or menu items', async ({ page }) => {
  const a = await throwawayLike('pm@acme.test');
  const b = await throwawayLike('engineer@acme.test');
  try {
    await a.signIn(page);
    await expect(page.getByRole('main')).toBeVisible();
    await page.waitForLoadState('networkidle');
    // The rail loads on demand: read the menu only once the navigation holds a link.
    await expect(page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('link').first()).toBeVisible({ timeout: 15_000 });
    const dashboardOfA = await readPage(page);
    // Warm a list both roles read, so a cache left by A would be what B's first paint shows.
    await page.getByRole('link', { name: /^projects$/i }).first().click();
    await expect(page.getByRole('heading', { name: /^projects$/i })).toBeVisible();
    await page.waitForLoadState('networkidle');
    const projectsOfA = await readPage(page);
    const seenByA = { lines: [...dashboardOfA.lines, ...projectsOfA.lines], menu: dashboardOfA.menu };
    const aName = 'Diego Salvatierra';
    expect(seenByA.lines.join('\n')).toContain(aName);

    await page.getByRole('button', { name: /account menu/i }).click();
    await page.getByRole('menuitem', { name: /sign out/i }).click();
    await expect(page).toHaveURL(/\/login$/);

    // Same tab, no reload. B's data answers slowly, so any of A's leftovers would be on screen first.
    await page.route(/\/(rest|functions)\/v1\//, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1_500));
      await route.continue();
    });
    await page.evaluate(() => {
      const seen = new Set<string>();
      const snap = () => seen.add(JSON.stringify({
        text: document.body.innerText,
        menu: [...document.querySelectorAll('nav a, [role="navigation"] a')].map((a) => (a.textContent ?? '').trim()),
      }));
      new MutationObserver(snap).observe(document.body, { childList: true, subtree: true, characterData: true });
      snap();
      Object.assign(window, { __s20Snapshots: seen });
    });
    await page.getByLabel(/email/i).fill(b.email);
    await page.getByLabel(/password/i).fill(b.password);
    await page.getByRole('button', { name: /sign in/i }).click();
    await expect(page).not.toHaveURL(/\/login/, { timeout: 20_000 });
    await expect(page.getByRole('main')).toBeVisible();
    await page.waitForLoadState('networkidle');
    await expect(page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('link').first()).toBeVisible({ timeout: 15_000 });
    const dashboardOfB = await readPage(page);
    expect(dashboardOfB.lines.join('\n')).toContain('Tomas Beck');
    await page.getByRole('link', { name: /^projects$/i }).first().click();
    await expect(page.getByRole('heading', { name: /^projects$/i })).toBeVisible();
    await page.waitForLoadState('networkidle');
    const projectsOfB = await readPage(page);
    const seenByB = { lines: [...dashboardOfB.lines, ...projectsOfB.lines], menu: dashboardOfB.menu };

    // What belonged to A alone: its names, figures and menu items that B's own settled page does not have.
    const bLines = new Set(seenByB.lines);
    const bMenu = new Set(seenByB.menu);
    const aOnlyLines = seenByA.lines.filter((line) => !bLines.has(line));
    const aOnlyMenu = seenByA.menu.filter((item) => !bMenu.has(item));
    expect(aOnlyLines.length, 'the PM and engineer pages must differ, or this proves nothing').toBeGreaterThan(0);
    expect(aOnlyMenu.length, 'the PM and engineer menus must differ, or this proves nothing').toBeGreaterThan(0);

    const snapshots = (await page.evaluate(() => [...(window as typeof window & { __s20Snapshots: Set<string> }).__s20Snapshots]))
      .map((s) => JSON.parse(s) as { text: string; menu: string[] });
    const leaks: string[] = [];
    for (const snap of snapshots) {
      const lines = new Set(snap.text.split('\n').map((line) => line.trim()));
      for (const line of aOnlyLines) if (lines.has(line)) leaks.push(`text: ${line}`);
      for (const item of aOnlyMenu) if (snap.menu.includes(item)) leaks.push(`menu: ${item}`);
      if (snap.text.includes(aName)) leaks.push(`name: ${aName}`);
    }
    expect([...new Set(leaks)]).toEqual([]);
  } finally {
    await a.cleanup();
    await b.cleanup();
  }
});
