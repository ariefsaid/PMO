// @e2e-isolation: self-isolated — throwaway Engineer removed in finally. The transfer mode changes only in this browser.
import { expect, test } from '@playwright/test';
import { throwawayLike } from './support/throwawaySession';

test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

test('JOB-3546 waits for stock settings before telling an Engineer that two-step transfers are off', async ({ page }) => {
  const engineer = await throwawayLike('engineer@acme.test');
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  try {
    await engineer.signIn(page);
    const lists: string[] = [];
    page.on('request', request => {
      const path = new URL(request.url()).pathname;
      if (/^\/rest\/v1\/(?:rpc\/)?stock_(?:units|items|warehouses|warehouse_keepers|my_default_kept_warehouses|kept_locations|my_supervised_sites)$/.test(path)) lists.push(path);
    });
    let started = false;
    await page.route(url => url.pathname === '/rest/v1/organizations' && !!url.searchParams.get('select')?.split(',').includes('stock_transfer_mode'), async route => {
      started = true;
      await held;
      const response = await route.fetch();
      const rows = await response.json();
      await route.fulfill({ response, json: rows.map((row: object) => ({ ...row, stock_transfer_mode: 'one_step' })) });
    });
    await page.goto('/stock/transfers/new');
    await expect.poll(() => started).toBe(true);
    const main = page.getByRole('main').first();
    const disabled = main.getByRole('heading', { level: 1, name: 'Two-step stock transfers are off' });
    await expect(main.locator('[data-loading-feedback="section"]')).toBeVisible();
    await expect(main.getByText('Two-step stock transfers are off')).toHaveCount(0);
    expect(lists).toEqual([]);
    release();
    await expect(disabled).toBeVisible();
    await expect(main.getByText(/Direct transfers are recorded in Documents/)).toBeVisible();
    await expect(main.locator('[data-loading-feedback]')).toHaveCount(0);
    await expect(main.locator('form')).toHaveCount(0);
    expect(lists).toEqual([]);
  } finally {
    release();
    await engineer.cleanup();
  }
});
