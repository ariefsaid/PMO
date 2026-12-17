// @e2e-isolation: read-only — varies the manager in one list response and changes only browser preferences.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { signIn, waitForFonts } from '../helpers';

async function showManagerColumn(page: Page) {
  await page.route('**/rest/v1/projects?*', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch({ maxRetries: 2 });
    if (!response.ok()) return route.fulfill({ response });
    const rows: unknown = await response.json();
    if (!Array.isArray(rows)) return route.fulfill({ response });
    // The seed projects share a manager. One unassigned project makes the list render the PM column.
    await route.fulfill({ response, json: rows.map((row) => row.code === 'P003' && 'project_manager_id' in row
      ? { ...row, project_manager_id: null, pm: null }
      : row) });
  });
}

async function geometry(grid: Locator) {
  return grid.evaluate((scroller) => {
    const headers = [...scroller.querySelectorAll<HTMLElement>('th[data-col-key]')];
    const budget = scroller.querySelector('th[data-col-key="budget-used"]')!;
    const actions = scroller.querySelector('th[data-col-key="__row-menu"]')!;
    return {
      clientWidth: scroller.clientWidth,
      scrollWidth: scroller.scrollWidth,
      columns: Object.fromEntries(headers.map((header) => [
        header.dataset.colKey,
        {
          width: header.offsetWidth,
          track: header.closest('table')?.style.getPropertyValue(`--col-${header.dataset.colKey}-size`),
        },
      ])),
      overlap: budget.getBoundingClientRect().right - actions.getBoundingClientRect().left,
    };
  });
}

test('Executive Projects fits its default columns and retains a manual width', async ({ page }, testInfo) => {
  await showManagerColumn(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, 'exec@acme.test');
  await page.goto('/projects?view=table');

  const grid = page.getByTestId('dt-table-branch');
  const budget = grid.getByRole('columnheader', { name: '% of budget used' });
  const row = grid.getByRole('row').filter({ hasText: 'Cascade Foods 6.0 MW Ground-Mount PV' });
  await expect(budget).toBeVisible({ timeout: 20_000 });
  await expect(grid.getByRole('columnheader', { name: 'PM', exact: true })).toBeVisible();
  await expect(row.getByText('104%', { exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(row.getByText('$7,800,000', { exact: true })).toBeVisible();
  await waitForFonts(page);

  const clean = await geometry(grid);
  await testInfo.attach('clean geometry', { body: JSON.stringify(clean), contentType: 'application/json' });
  console.log('Projects clean', JSON.stringify(clean));
  await expect.poll(async () => {
    const { clientWidth, scrollWidth, overlap } = await geometry(grid);
    return Math.max(scrollWidth - clientWidth, overlap);
  }).toBeLessThanOrEqual(1);
  // The whole translated header and its sort button must fit even when they need more than 154 px.
  expect((await geometry(grid)).columns.contract.width).toBeLessThanOrEqual(170);

  const actions = row.getByRole('button', { name: 'Row actions' });
  await actions.click({ trial: true });
  await actions.focus();
  await actions.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Edit', exact: true })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Archive', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(actions).toBeFocused();

  const resize = grid.getByRole('separator', { name: /Resize Contract/ });
  await resize.focus();
  await expect(resize).toBeFocused();
  const before = (await geometry(grid)).columns.contract.width;
  await resize.press('ArrowRight');
  await expect.poll(async () => (await geometry(grid)).columns.contract.width).toBeGreaterThan(before);
  const resized = (await geometry(grid)).columns.contract.width;
  await page.reload();
  await expect(budget).toBeVisible();
  await waitForFonts(page);
  await expect.poll(async () => (await geometry(grid)).columns.contract.width).toBe(resized);
  const persisted = await geometry(grid);
  expect(persisted.scrollWidth - persisted.clientWidth).toBeLessThanOrEqual(1);
  expect(persisted.overlap).toBeLessThanOrEqual(1);
  await testInfo.attach('persisted geometry', { body: JSON.stringify(persisted), contentType: 'application/json' });
  console.log('Projects persisted', JSON.stringify(persisted));

  // A deliberately wide setting still scrolls. Pinned cells must mask the content sliding under them.
  await resize.press('End');
  await expect(resize).toHaveAttribute('aria-valuenow', '320');
  await page.mouse.move(0, 0);
  await expect.poll(async () => {
    const { clientWidth, scrollWidth } = await geometry(grid);
    return scrollWidth - clientWidth;
  }).toBeGreaterThan(1);
  await grid.evaluate((scroller) => { scroller.scrollLeft = scroller.scrollWidth; });
  const pinnedProject = row.locator('td[data-pinned="start"]');
  const pinnedActions = row.locator('td[data-pinned="end"]');
  await expect(pinnedProject).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(pinnedActions).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await pinnedProject.hover();
  await expect(pinnedProject).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(pinnedActions).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect.poll(async () => (await geometry(grid)).overlap).toBeLessThanOrEqual(1);
});
