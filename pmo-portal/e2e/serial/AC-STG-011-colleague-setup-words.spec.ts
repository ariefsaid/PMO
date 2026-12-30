// @e2e-isolation: serial — changes an organisation stage name and the project classification lists, then restores them.
import { expect, test, type Page } from '@playwright/test';
import { login, visibleToast } from '../helpers';

/** #2989: two Admins have Project setup open. The one who saves last keeps the word the other one changed. */
test.setTimeout(120_000);

const SETUP = '/administration/projects#projects-numbering';
const english = (page: Page) => page.getByLabel('Negotiation, English name');
const bahasa = (page: Page) => page.getByLabel('Negotiation, Bahasa Indonesia name');
const serviceLines = (page: Page) => page.getByLabel('Service lines');
const sectors = (page: Page) => page.getByLabel('Sectors');
const stageSave = (page: Page) => page.locator('#stage-names').getByRole('button', { name: 'Save', exact: true });
const listSave = (page: Page) => page.getByRole('button', { name: 'Save changes', exact: true });

async function openSetup(page: Page) {
  await page.goto(SETUP);
  await expect(english(page)).toBeVisible();
  await expect(serviceLines(page)).toBeVisible();
}
async function saveStages(page: Page) {
  await stageSave(page).click();
  await expect(visibleToast(page, 'Stage names saved')).toBeVisible();
}
async function saveLists(page: Page) {
  await listSave(page).click();
  await expect(visibleToast(page, 'Changes saved')).toBeVisible();
}

test('AC-STG-011 an Admin saves one word and keeps the word a colleague changed meanwhile', async ({ page, browser }) => {
  const suffix = String(Date.now()).slice(-6);
  await login(page, 'admin@acme.test');
  await openSetup(page);
  const before = {
    en: await english(page).inputValue(), id: await bahasa(page).inputValue(),
    lines: await serviceLines(page).inputValue(), sectors: await sectors(page).inputValue(),
  };
  const line = `${before.lines}\nLine ${suffix}`.trim();
  const sector = `${before.sectors}\nSector ${suffix}`.trim();
  const colleagueContext = await browser.newContext();
  try {
    const colleague = await colleagueContext.newPage();
    await login(colleague, 'admin@acme.test');
    await openSetup(colleague);
    await bahasa(colleague).fill(`Tawar ${suffix}`);
    await saveStages(colleague);
    await sectors(colleague).fill(sector);
    await saveLists(colleague);

    // The first page still shows the old words. It saves only what its person typed.
    await expect(bahasa(page)).toHaveValue(before.id);
    await english(page).fill(`Terms ${suffix}`);
    await saveStages(page);
    await serviceLines(page).fill(line);
    await saveLists(page);

    await page.reload();
    await expect.soft(english(page)).toHaveValue(`Terms ${suffix}`);
    await expect.soft(bahasa(page)).toHaveValue(`Tawar ${suffix}`);
    await expect.soft(serviceLines(page)).toHaveValue(line);
    await expect.soft(sectors(page)).toHaveValue(sector);
  } finally {
    await colleagueContext.close();
    await page.reload();
    await expect(english(page)).toBeVisible();
    await english(page).fill(before.en);
    await bahasa(page).fill(before.id);
    if (await stageSave(page).isEnabled()) await saveStages(page);
    await serviceLines(page).fill(before.lines);
    await sectors(page).fill(before.sectors);
    if (await listSave(page).isEnabled()) await saveLists(page);
  }
});
