// @e2e-isolation: read-only — opens three seeded pages and measures their controls; nothing is written.
/**
 * #2135 (WCAG 2.2 AA 2.5.8, target size minimum) — on a desktop pointer at 1440 by 900, every visible link, button and
 * field of the dashboard, a project record and the procurement list takes a click over at least 24 by 24 px.
 *
 * A control may stay smaller to the eye: `.hit-target` widens it with a transparent ::before, which a bounding box does
 * not show. So a small box is not a failure by itself. The check asks the browser which element a click 11.5 px from the
 * control's centre reaches. A link inside a sentence is excepted, as the rule itself does. The skip link is clipped
 * out of sight until it takes focus, so it is not measured.
 */
import { test, expect, type Page } from '@playwright/test';
import { signIn, waitForFonts } from '../helpers';

const MERIDIAN = '41000000-0000-0000-0000-000000000001';

const PAGES = [
  // `shows`: one of the once-small controls, so the check never passes on a page that has not loaded.
  { label: 'dashboard', path: '/', shows: (page: Page) => page.locator('main').getByRole('link', { name: /^(All (\d+ )?projects|Open projects)$/ }) },
  { label: 'project record', path: `/projects/${MERIDIAN}`, shows: (page: Page) => page.getByRole('link', { name: 'Open timeline' }) },
  { label: 'procurement list', path: '/procurement?tab=all', shows: (page: Page) => page.locator('tbody').getByRole('button', { name: /^Open / }) },
];

async function smallTargets(page: Page) {
  return page.evaluate(() => {
    const MIN = 24;
    const REACH = MIN / 2 - 0.5;
    const small: string[] = [];
    let measured = 0;
    const controls = document.querySelectorAll<HTMLElement>(
      'a[href], button, input, select, textarea, [role="button"], [role="link"], [role="tab"], [role="checkbox"], [role="switch"], [role="combobox"]',
    );
    for (const el of controls) {
      if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) || el.closest('[aria-hidden="true"], [inert], [data-shell-skip-link]')) continue;
      let box = el.getBoundingClientRect();
      if (box.width <= 1.5 || box.height <= 1.5) continue;
      measured += 1;
      const narrow = box.width < MIN - 0.5;
      const low = box.height < MIN - 0.5;
      if (!narrow && !low) continue;
      const inSentence = getComputedStyle(el).display === 'inline'
        && Array.from(el.parentElement!.childNodes).some((node) => node.nodeType === Node.TEXT_NODE && /\w/.test(node.textContent ?? ''));
      if (inSentence) continue;
      el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      box = el.getBoundingClientRect();
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      const points = [...(low ? [[x, y - REACH], [x, y + REACH]] : []), ...(narrow ? [[x - REACH, y], [x + REACH, y]] : [])];
      if (points.every(([px, py]) => el.contains(document.elementFromPoint(px, py)))) continue;
      const name = (el.getAttribute('aria-label') ?? el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
      small.push(`${el.tagName.toLowerCase()} "${name}" ${Math.round(box.width)} x ${Math.round(box.height)}`);
    }
    return { measured, small };
  });
}

for (const { label, path, shows } of PAGES) {
  test(`@layout #2135: every control on the ${label} has a 24 by 24 px hit area at 1440 by 900`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, 'admin@acme.test');
    if (path !== '/') await page.goto(path);
    await expect(shows(page).first()).toBeVisible({ timeout: 20_000 });
    // Best effort, as in the layout sweep: the later reads add rows and links.
    await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
    await waitForFonts(page);
    const { measured, small } = await smallTargets(page);
    expect(measured).toBeGreaterThan(10);
    expect(small, small.join('\n')).toEqual([]);
  });
}
