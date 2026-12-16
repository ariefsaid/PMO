import { expect, type Locator, type Page } from '@playwright/test';

/** A choice field: the searchable picker (type to narrow, pick the option) or, on an older build, the native select. */
export async function choose(page: Page, form: Locator, label: RegExp, search: string, option: string | RegExp) {
  const field = form.getByRole('combobox', { name: label });
  await expect(field).toBeVisible();
  if ((await field.evaluate((element) => element.tagName)) === 'SELECT') {
    await field.selectOption({ label: typeof option === 'string' ? option : (await field.locator('option').allTextContents()).find((text) => option.test(text)) ?? '' });
    return;
  }
  await field.click();
  const input = page.getByRole('combobox').and(page.locator('input')).last();
  if (await input.isVisible().catch(() => false)) await input.fill(search);
  await page.getByRole('option', { name: option }).first().click();
}
