// @e2e-isolation: self-isolated — a disposable Project Manager login in the seed organisation per variant; read-only on records; the login is removed in finally.
/**
 * HV-3591 AFTER pictures (private evidence, not a regression gate). The same states as the BEFORE
 * walk: command search by ordinary words and by a work order number, the record it opens, and the
 * Projects list after Back with its search kept. Writes PNG and a text dump per state under HV_OUT.
 */
import { test, expect, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { roleJobUser } from '../support/roleJobUser';
import { ok, runId, serviceClient } from '../support/jobFixtures';

const OUT = resolve(process.env.HV_OUT ?? 'test-results/hv-3591-after', '3591-after');
const STEP = { timeout: 15_000 };
test.setTimeout(300_000);

const VARIANTS = [
  { name: '1440-en-light-default', w: 1440, h: 900, locale: 'en', dark: false, text: 'default' },
  { name: '390-en-light-default', w: 390, h: 844, locale: 'en', dark: false, text: 'default' },
  { name: '1440-en-dark-default', w: 1440, h: 900, locale: 'en', dark: true, text: 'default' },
  { name: '1440-id-light-default', w: 1440, h: 900, locale: 'id', dark: false, text: 'default' },
  { name: '390-id-dark-default', w: 390, h: 844, locale: 'id', dark: true, text: 'default' },
  { name: '1440-en-light-large', w: 1440, h: 900, locale: 'en', dark: false, text: 'large' },
  { name: '1440-en-light-larger', w: 1440, h: 900, locale: 'en', dark: false, text: 'larger' },
  { name: '390-en-light-larger', w: 390, h: 844, locale: 'en', dark: false, text: 'larger' },
] as const;

async function capture(page: Page, variant: string, state: string) {
  mkdirSync(OUT, { recursive: true });
  await page.waitForTimeout(800);
  const file = `${variant}--${state}`;
  await page.screenshot({ path: resolve(OUT, `${file}.png`) });
  const focus = await page.evaluate(() => {
    const a = document.activeElement as HTMLElement | null;
    return a ? `${a.tagName} ${(a.getAttribute('aria-label') ?? a.textContent ?? '').trim().slice(0, 60)}` : 'none';
  });
  const dialogs = await page.locator('[role="dialog"]').allInnerTexts().catch(() => []);
  const main = await page.locator('main').first().innerText().catch(() => '');
  writeFileSync(resolve(OUT, `${file}.txt`), `URL ${page.url()}\nFOCUS ${focus}\nDIALOGS ${JSON.stringify(dialogs).slice(0, 3000)}\n----\n${main.slice(0, 5000)}\n`);
  appendFileSync(resolve(OUT, 'captures.tsv'), [file, new URL(page.url()).pathname + new URL(page.url()).search, variant, new Date().toISOString()].join('\t') + '\n');
}

for (const v of VARIANTS) {
  test(`HV-3591 after: ${v.name}`, async ({ browser }) => {
    const svc = serviceClient('HV-3591-after');
    const pm = await roleJobUser(svc, 'project_manager', runId(`hv3591-${v.name}`));
    const context = await browser.newContext({ viewport: { width: v.w, height: v.h }, colorScheme: v.dark ? 'dark' : 'light' });
    await context.addInitScript((size) => { try { localStorage.setItem('text-size', size); } catch { /* private mode */ } }, v.text);
    const page = await context.newPage();
    try {
      ok('locale', await svc.from('profiles').update({ locale: v.locale }).eq('id', pm.id));
      await pm.signIn(page);

      // 1. Projects with a search typed: the context to come back to.
      await page.goto('/projects?q=meridian');
      await expect(page.getByText(/meridian/i).first()).toBeVisible(STEP);
      await capture(page, v.name, '01-projects-search-meridian');

      // 2. Command search by ordinary words, then by a work order number prefix.
      await page.keyboard.press('Control+k');
      const search = page.getByRole('combobox');
      await search.fill('meridian');
      await expect(page.getByRole('option').first()).toBeVisible(STEP);
      await capture(page, v.name, '02-command-search-meridian');
      await search.fill('WO-');
      const workOrder = page.getByRole('option').filter({ hasText: /WO-/ }).first();
      await expect(workOrder).toBeVisible(STEP);
      await capture(page, v.name, '03-command-search-work-orders');

      // 3. The chosen work order's own page.
      await workOrder.click();
      await expect(page).toHaveURL(/\/work-orders\/[0-9a-f-]{36}/, STEP);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible(STEP);
      await capture(page, v.name, '04-work-order-opened');

      // 4. Back: Projects keeps the search the person typed.
      await page.goBack();
      await expect(page).toHaveURL(/\/projects\?q=meridian/, STEP);
      await expect(page.getByText(/meridian/i).first()).toBeVisible(STEP);
      await capture(page, v.name, '05-projects-after-back');

      // 5. New project, Cancel: focus returns to the button used (shell-wide rule).
      const opener = page.getByRole('button', { name: /new project|proyek baru/i }).first();
      if (await opener.isVisible().catch(() => false)) {
        await opener.click();
        await page.getByRole('button', { name: /^(cancel|batal)$/i }).first().click(STEP);
        await expect(page).toHaveURL(/\/projects/, STEP);
        await capture(page, v.name, '06-after-cancel-focus');
      }
    } finally {
      await context.close();
      await pm.cleanup();
    }
  });
}

// #3591 (from #3586): the shared tab strip at 390 px keeps the active tab and lists the rest under More.
test('HV-3591 after: record tabs at 390 px', async ({ browser }) => {
  const svc = serviceClient('HV-3591-after');
  const pm = await roleJobUser(svc, 'project_manager', runId('hv3591-tabs'));
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  try {
    await pm.signIn(page);
    const projectId = (await svc.from('projects').select('id').eq('org_id', '00000000-0000-0000-0000-000000000001').ilike('name', '%meridian%').limit(1).single()).data?.id;
    const procurementId = (await svc.from('procurements').select('id').eq('org_id', '00000000-0000-0000-0000-000000000001').limit(1).single()).data?.id;
    for (const [name, path] of [['project', `/projects/${projectId}`], ['procurement', `/procurement/${procurementId}`]] as const) {
      await page.goto(path);
      const more = page.getByTestId('tabs-more').first();
      await expect(page.getByRole('tab', { selected: true }).first()).toBeVisible(STEP);
      await capture(page, '390-tabs', `${name}-strip`);
      if (await more.isVisible().catch(() => false)) {
        await more.click();
        await expect(page.getByRole('menu')).toBeVisible(STEP);
        await capture(page, '390-tabs', `${name}-more-open`);
        await page.keyboard.press('Escape');
      }
    }
  } finally {
    await context.close();
    await pm.cleanup();
  }
});
