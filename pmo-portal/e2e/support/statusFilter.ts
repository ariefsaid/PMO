import { expect, type Page } from '@playwright/test';

const parts = (page: Page, name: RegExp) => ({
  tab: page.getByRole('tab', { name }).or(page.locator('button[aria-pressed]').filter({ hasText: name })).first(),
  select: page.getByRole('combobox', { name: /^Status( filter)?$/ }).first(),
});

/** Choose a list's status view. A wide list draws the views as tabs; a list without the room draws one drop-down. */
export async function chooseStatus(page: Page, name: RegExp): Promise<void> {
  const { tab, select } = parts(page, name);
  await expect(tab.or(select).first()).toBeVisible({ timeout: 20_000 });
  if (await tab.isVisible()) return tab.click();
  const label = (await select.locator('option').allTextContents()).find((text) => name.test(text.trim()));
  if (label === undefined) throw new Error(`The status filter has no option for ${name}`);
  await select.selectOption({ label });
}

/** The status view the list shows now, as a tab or in the drop-down. */
export async function expectStatus(page: Page, name: RegExp): Promise<void> {
  const { tab, select } = parts(page, name);
  await expect(tab.or(select).first()).toBeVisible({ timeout: 20_000 });
  if (await tab.isVisible()) await expect(tab).toHaveAttribute(await tab.getAttribute('aria-pressed') === null ? 'aria-selected' : 'aria-pressed', 'true');
  else await expect(select.locator('option:checked')).toHaveText(name);
}
