// @e2e-isolation: read-only — types in the new purchase form and saves nothing; no DB writes.
/**
 * AC-2439 — a person types a price of 1,500,000,000 on a new purchase line and reads every digit of it.
 * Goal oracle: the digits fit between the currency sign and the end of the field, and the page does not scroll sideways.
 */
import { test, expect } from '@playwright/test';
import { signIn, waitForFonts } from './helpers';
import { localePatch, overrideProfile, overrideShellOrg } from './support/profile-override';

const CASES = [
  { locale: 'id', currency: 'USD', sign: 'US$', shown: '1.500.000.000' },
  { locale: 'id', currency: 'IDR', sign: 'Rp', shown: '1.500.000.000' },
  { locale: 'en', currency: 'IDR', sign: 'IDR', shown: '1,500,000,000' },
] as const;

for (const { locale, currency, sign, shown } of CASES) {
  test(`AC-2439 the price field shows ${sign} ${shown} in full (${locale})`, async ({ page }) => {
    await overrideProfile(page, localePatch(locale));
    await overrideShellOrg(page, { default_currency: currency });
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, 'admin@acme.test', { goto: '/procurement/new' });
    await page.goto('/procurement/new?have=need');
    const row = page.locator('[data-line-row="add"]').filter({ hasText: sign });
    const price = row.locator('input[inputmode="decimal"]');
    for (const width of [1440, 1024]) {
      await page.setViewportSize({ width, height: 900 });
      await price.fill('1500000000');
      await price.blur();
      await expect(price).toHaveValue(shown);
      await waitForFonts(page);
      const { need, has, signGap } = await price.evaluate((el: HTMLInputElement) => {
        const style = getComputedStyle(el);
        const pen = document.createElement('canvas').getContext('2d')!;
        pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        const start = el.getBoundingClientRect().left + el.clientLeft + parseFloat(style.paddingLeft);
        return { signGap: start - el.parentElement!.querySelector('[aria-hidden]')!.getBoundingClientRect().right, need: Math.max(el.scrollWidth, pen.measureText(el.value).width + parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)), has: el.clientWidth };
      });
      console.log(`AC-2439 ${locale} ${currency} ${width}: needs ${Math.round(need * 10) / 10} px, has ${has} px, ${Math.round(signGap)} px after the sign`);
      expect(need, `digits are cut in the price field at ${width} px`).toBeLessThanOrEqual(has);
      expect(signGap, 'the digits may not touch the currency sign').toBeGreaterThanOrEqual(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    }
  });
}
