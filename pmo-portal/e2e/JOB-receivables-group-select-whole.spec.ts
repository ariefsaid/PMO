// @e2e-isolation: read-only — reads seeded lists in Indonesian; the language changes in responses only.
import { expect, test, type Locator } from '@playwright/test';
import { signIn, waitForFonts } from './helpers';
import { localePatch, overrideProfile } from './support/profile-override';

/** A native select cuts its text without reporting it, so the chosen words are measured in the select's own font. */
const roomBesideWords = (group: Locator) => group.evaluate((element) => {
  const select = element as HTMLSelectElement;
  const style = getComputedStyle(select);
  const words = document.createElement('span');
  Object.assign(words.style, { position: 'absolute', visibility: 'hidden', whiteSpace: 'nowrap', font: style.font, letterSpacing: style.letterSpacing });
  words.textContent = select.selectedOptions[0].text;
  document.body.append(words);
  const needed = words.getBoundingClientRect().width;
  words.remove();
  const edges = [style.paddingLeft, style.paddingRight, style.borderLeftWidth, style.borderRightWidth].reduce((sum, px) => sum + parseFloat(px), 0);
  return select.getBoundingClientRect().width - edges - needed;
});

// The receivables list, a second finance list with the same long choice, and a list that sets its own select width.
const LISTS = [
  { path: '/finance/receivables', choice: 'Kelompokkan menurut: Langkah berikutnya' },
  { path: '/finance/payables', choice: 'Kelompokkan menurut: Langkah berikutnya' },
  { path: '/sales?view=table', choice: 'Kelompokkan menurut: Sektor' },
];

test('the group choice above a list is read whole in Indonesian at 1440, on one line with the column button', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await overrideProfile(page, localePatch('id'));
  await signIn(page, 'admin@acme.test');
  for (const { path, choice } of LISTS) {
    await page.goto(path);
    const group = page.getByRole('combobox', { name: 'Kelompokkan menurut', exact: true });
    await expect(group, path).toBeEnabled({ timeout: 30_000 });
    await group.selectOption({ label: choice });
    await expect(group.locator('option:checked'), path).toHaveText(choice);
    await waitForFonts(page);
    // Half a pixel covers sub-pixel rounding; the fault cut 4 px or more.
    await expect.poll(() => roomBesideWords(group), { message: `${path}: px left beside the chosen words` }).toBeGreaterThanOrEqual(-0.5);
    const columns = page.getByRole('button', { name: 'Kolom', exact: true });
    await expect.poll(async () => {
      const [select, button] = await Promise.all([group.boundingBox(), columns.boundingBox()]);
      return select && button ? Math.abs(select.y + select.height / 2 - (button.y + button.height / 2)) : -1;
    }, { message: `${path}: px between the lines of the group select and the column button` }).toBeLessThanOrEqual(2);
  }
});
