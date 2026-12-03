// @e2e-isolation: read-only — scratch toolbar geometry (removed before the final commit)
import { test } from '@playwright/test';
import { signIn, waitForFonts } from '../helpers';
import { overrideProfile } from '../support/profile-override';

const dump = (page: import('@playwright/test').Page) => page.evaluate(() => {
  const root = document.querySelector('[data-testid="list-page-mobile-toolbar"]');
  if (!root) return 'no toolbar';
  const out: string[] = [];
  const walk = (el: Element, depth: number) => {
    if (depth > 4) return;
    const r = el.getBoundingClientRect();
    out.push(`${'  '.repeat(depth)}${el.tagName.toLowerCase()}${(el as HTMLElement).dataset.testid ? '#' + (el as HTMLElement).dataset.testid : ''} top=${r.top.toFixed(1)} left=${r.left.toFixed(1)} w=${r.width.toFixed(1)} h=${r.height.toFixed(1)} ${(el.textContent ?? '').trim().slice(0, 24)}`);
    Array.from(el.children).forEach((c) => walk(c, depth + 1));
  };
  walk(root, 0);
  return out.join('\n');
});
for (const [code, nl] of [['en', 'en-US'], ['id', 'id-ID']] as const) {
  test(`chips ${code}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await overrideProfile(page, { locale: code, number_locale: nl });
    await signIn(page, 'finance@acme.test');
    await page.goto('/finance/receivables');
    await page.waitForLoadState('networkidle').catch(() => undefined);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    await page.route(/\/rest\/v1\/rpc\/shell_bootstrap/, (route) => route.fulfill({ status: 404, json: { message: 'not deployed' } }));
    await page.route(/\/rest\/v1\/external_domain_ownership/, async (route) => { await gate; await route.continue().catch(() => undefined); });
    await page.reload();
    await page.locator('[data-testid="invoice-list-body"], table').first().waitFor({ timeout: 15000 });
    await page.waitForTimeout(400);
    await waitForFonts(page);
    console.log(`PENDING ${code}\n${await dump(page)}`);
    release();
    await page.getByTestId('status-filters-pending').waitFor({ state: 'detached', timeout: 8000 });
    await page.waitForTimeout(400);
    console.log(`RESOLVED ${code}\n${await dump(page)}`);
  });
}
