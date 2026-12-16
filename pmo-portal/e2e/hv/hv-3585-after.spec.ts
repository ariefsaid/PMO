// @e2e-isolation: read-only — HV #3585 AFTER pictures of the Executive Home; box branch box/hv-3585 only, no DB writes.
import { test, type Page } from '@playwright/test';
import { mkdirSync, appendFileSync, writeFileSync } from 'node:fs';
import { signIn, waitForFonts } from '../helpers';
import { overrideProfile } from '../support/profile-override';

const OUT = `${process.env.HV_OUT ?? `${process.env.HOME}/hv-out`}/3585`;
mkdirSync(OUT, { recursive: true });
test.setTimeout(300_000);
test.use({ actionTimeout: 15_000, navigationTimeout: 30_000 });
const log = (m: string) => appendFileSync(`${OUT}/walk.log`, `${new Date().toISOString()} ${m}\n`);

async function snap(page: Page, tag: string, full = false) {
  await page.waitForTimeout(1500);
  try { await page.screenshot({ path: `${OUT}/${tag}.png`, fullPage: full }); } catch (e) { log(`shot-fail ${tag} ${e}`); }
  try { writeFileSync(`${OUT}/${tag}.txt`, `URL ${page.url()}\n${await page.locator('main').innerText()}`); } catch { /* text is optional */ }
  log(`snap ${tag} ${page.url()}`);
}

async function settleHome(page: Page) {
  await page.goto('/');
  await page.getByTestId('home-finding').waitFor({ timeout: 40_000 }).catch(() => log('home-finding not shown'));
  await page.getByRole('heading', { name: /Waits on you|Menunggu Anda/ }).waitFor({ timeout: 40_000 }).catch(() => log('waits heading not shown'));
  await waitForFonts(page);
  await page.waitForTimeout(4000);
}

for (const width of [1440, 390]) for (const lang of ['en', 'id'] as const) for (const dark of [false, true]) {
  test(`AFTER 3585 ${width} ${lang} ${dark ? 'dark' : 'light'}`, async ({ browser }, info) => {
    const ctx = await browser.newContext({ baseURL: info.project.use.baseURL as string, viewport: { width, height: width === 390 ? 844 : 900 }, colorScheme: dark ? 'dark' : 'light' });
    const page = await ctx.newPage();
    await ctx.addInitScript(({ lang: l, dark: d }) => { try { localStorage.setItem('login.language', l); localStorage.setItem('theme', d ? 'dark' : 'light'); } catch { /* optional */ } }, { lang, dark });
    await overrideProfile(page, { locale: lang });
    await signIn(page, 'exec@acme.test');
    for (const size of ['default', 'large', 'larger'] as const) {
      await ctx.addInitScript((s) => { try { localStorage.setItem('text-size', s); } catch { /* optional */ } }, size);
      await page.evaluate((s) => localStorage.setItem('text-size', s), size);
      await settleHome(page);
      const tag = `${width}-${lang}-${dark ? 'dark' : 'light'}-${size}`;
      await snap(page, `01-home-entry-${tag}`);
      if (size === 'default') {
        // Disclosure stage: the ordering rule opened.
        await page.getByText(/How this is ordered|Cara urutan ini dibuat/).click().catch((e) => log(`no rule ${e}`));
        await snap(page, `02-rule-open-${tag}`);
        // The off-track row moves to Project health on Home.
        await page.getByTestId('home-exceptions').getByRole('link', { name: /off track|melenceng/ }).click().catch((e) => log(`no off-track ${e}`));
        await snap(page, `03-offtrack-opened-${tag}`);
        if (lang === 'en' && !dark) {
          await settleHome(page);
          if (width === 1440) await snap(page, `00-home-full-${tag}`, true);
          // Row 1 opens its queue, then Back and a reload return to the same list.
          await page.getByTestId('home-exceptions').getByRole('listitem').first().getByRole('link').click().catch((e) => log(`no row 1 ${e}`));
          await snap(page, `04-first-opened-${tag}`);
          await page.goBack(); await snap(page, `05-after-back-${tag}`);
          await page.reload(); await page.waitForTimeout(6000); await snap(page, `06-after-reload-${tag}`);
        }
      }
    }
    await ctx.close();
  });
}
