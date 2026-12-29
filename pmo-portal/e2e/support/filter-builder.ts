import type { Page } from '@playwright/test';

/** Projects filter builder (#1983): Add filter, field, condition, then the value the field takes. */
export async function addBuilderFilter(
  page: Page, field: string, opts: { operator?: string; option?: string | RegExp; text?: string } = {},
) {
  await page.getByRole('button', { name: 'Add filter', exact: true }).click();
  const dialog = page.getByRole('dialog');
  // Keep attribute selection in the filter builder: list pages may also expose the same label in
  // their Group by select, and a field label can appear twice when two filters share a caption.
  await dialog.getByRole('listbox', { name: 'Attributes' }).getByRole('option', { name: field, exact: true }).first().click();
  // A field with one condition goes straight to its value; only a field with a choice asks for the condition.
  await dialog.getByRole('listbox', { name: 'Attributes' }).waitFor({ state: 'hidden' });
  const condition = dialog.getByRole('option', { name: opts.operator ?? 'is', exact: true });
  const value = opts.option !== undefined ? dialog.getByRole('option', { name: opts.option, exact: true }) : dialog.getByRole('textbox');
  await condition.or(value).first().waitFor();
  if (await condition.first().isVisible()) await condition.first().click();
  if (opts.option !== undefined) await dialog.getByRole('option', { name: opts.option, exact: true }).first().click();
  if (opts.text !== undefined) {
    // The value editor opens by itself after the condition; open it by hand only when it did not.
    const box = dialog.getByRole('textbox');
    const opened = await box.waitFor({ state: 'visible', timeout: 5_000 }).then(() => true, () => false);
    if (!opened) await page.getByRole('button', { name: 'Value', exact: true }).click();
    await box.fill(opts.text);
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
  }
}

export const builderChip = (page: Page, field: string) =>
  page.getByRole('toolbar', { name: 'Active filters' }).getByRole('button', { name: `${field} filter options`, exact: true });

/** The chip group names its field, condition, and active value; its options button is intentionally textless. */
export const builderFilter = (page: Page, field: string, value: string) => {
  const escapedField = field.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const escapedValue = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return page.getByRole('toolbar', { name: 'Active filters' }).getByRole('group', {
    name: new RegExp(`${escapedField}.*${escapedValue}`),
  });
};
