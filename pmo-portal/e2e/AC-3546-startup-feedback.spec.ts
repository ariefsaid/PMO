// @e2e-isolation: read-only — public /privacy only; intercepts the entry script and changes no application data.
import { test, expect, type Page } from '@playwright/test';
import { ownedContextOptions } from './helpers';

const ENTRY_SCRIPT = (request: import('@playwright/test').Request): boolean => {
  if (request.resourceType() !== 'script') return false;
  const path = new URL(request.url()).pathname;
  return path === '/index.tsx' || /\/assets\/index-[^/]+\.js$/.test(path);
};

// The production bundle preloads app-startup-<hash>.js (#3428). Check the
// actual request list against the document's entry and head while entry is held.
async function expectInlineFeedback(page: Page, requests: string[]) {
  const declared = await page.evaluate(() => [
    location.pathname,
    ...Array.from(document.querySelectorAll<HTMLLinkElement>('head link[href]'), (link) => new URL(link.href).pathname),
    ...Array.from(document.scripts).filter((script) => script.src).map((script) => new URL(script.src).pathname),
  ]);
  expect(requests.filter((path) => !declared.includes(path) && path !== '/@react-refresh')).toEqual([]);
  await expect(page.locator('#startup-screen :is([src], [href])')).toHaveCount(0);
}

function gate() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => { release = resolve; });
  return { promise, release };
}

test('AC-3546 public startup feedback appears before entry, retries once, and uses the document language', async ({ browser }, testInfo) => {
  test.setTimeout(60_000);

  const englishContext = await browser.newContext(ownedContextOptions(testInfo, { locale: 'en-US' }));
  const englishPage = await englishContext.newPage();
  const englishEntry = gate();
  let englishEntryRequests = 0;
  const englishRequests: string[] = [];
  englishPage.on('request', (request) => englishRequests.push(new URL(request.url()).pathname));
  await englishContext.route('**/*', async (route) => {
    if (ENTRY_SCRIPT(route.request()) && englishEntryRequests === 0) {
      englishEntryRequests += 1;
      await englishEntry.promise;
    }
    await route.continue();
  });

  await englishPage.goto('/privacy', { waitUntil: 'commit' });
  await expect.poll(() => englishEntryRequests).toBe(1);
  await expect(englishPage.getByRole('status', { name: 'Loading page' })).toBeVisible();
  await expect(englishPage.locator('#startup-message')).toHaveText('Loading…');
  await expectInlineFeedback(englishPage, englishRequests);
  englishEntry.release();
  await expect(englishPage.getByRole('heading', { name: 'Privacy Policy' })).toBeVisible();
  await expect(englishPage.locator('[data-loading-feedback="startup"]')).toHaveCount(0);
  await englishContext.close();

  const explicitContext = await browser.newContext(ownedContextOptions(testInfo, { locale: 'en-US' }));
  await explicitContext.addInitScript(() => localStorage.setItem('login.language', 'id'));
  const explicitPage = await explicitContext.newPage();
  const firstFailure = gate();
  const secondFailure = gate();
  const failureGates = [firstFailure, secondFailure];
  let entryRequests = 0;
  const explicitRequests: string[] = [];
  explicitPage.on('request', (request) => explicitRequests.push(new URL(request.url()).pathname));
  await explicitContext.route('**/*', async (route) => {
    const request = route.request();
    if (ENTRY_SCRIPT(request)) {
      entryRequests += 1;
      if (entryRequests <= failureGates.length) {
        await failureGates[entryRequests - 1].promise;
        await route.fulfill({ status: 500, contentType: 'text/javascript', body: '' });
        return;
      }
    }
    await route.continue();
  });

  await explicitPage.goto('/privacy', { waitUntil: 'commit' });
  await expect.poll(() => entryRequests).toBe(1);
  await expect(explicitPage.getByRole('status', { name: 'Memuat halaman' })).toBeVisible();
  await expect(explicitPage.locator('#startup-message')).toHaveText('Memuat…');
  await expect(explicitPage.locator('#startup-feedback')).toHaveAttribute('lang', 'id');
  await expect(explicitPage.locator('html')).toHaveAttribute('lang', 'en');
  await expectInlineFeedback(explicitPage, explicitRequests);
  firstFailure.release();

  await expect.poll(() => entryRequests).toBe(2);
  await expect(explicitPage.getByRole('status', { name: 'Memuat halaman' })).toBeVisible();
  secondFailure.release();
  await expect(explicitPage.locator('#startup-message')).toHaveText('PMO tidak dapat dimulai. Muat ulang untuk mencoba lagi.');
  await expect(explicitPage.getByRole('button', { name: 'Muat ulang' })).toBeVisible();

  await explicitPage.getByRole('button', { name: 'Muat ulang' }).click();
  await expect(explicitPage.getByRole('heading', { name: 'Privacy Policy' })).toBeVisible();
  expect(entryRequests).toBe(3);
  await explicitContext.close();

  const browserIdContext = await browser.newContext(ownedContextOptions(testInfo, { locale: 'id-ID' }));
  const browserIdPage = await browserIdContext.newPage();
  const browserIdEntry = gate();
  let browserIdEntryRequests = 0;
  const browserIdRequests: string[] = [];
  browserIdPage.on('request', (request) => browserIdRequests.push(new URL(request.url()).pathname));
  await browserIdContext.route('**/*', async (route) => {
    if (ENTRY_SCRIPT(route.request()) && browserIdEntryRequests === 0) {
      browserIdEntryRequests += 1;
      await browserIdEntry.promise;
    }
    await route.continue();
  });
  await browserIdPage.goto('/privacy', { waitUntil: 'commit' });
  await expect.poll(() => browserIdEntryRequests).toBe(1);
  await expect(browserIdPage.getByRole('status', { name: 'Memuat halaman' })).toBeVisible();
  await expect(browserIdPage.locator('#startup-message')).toHaveText('Memuat…');
  await expect(browserIdPage.locator('#startup-feedback')).toHaveAttribute('lang', 'id');
  await expect(browserIdPage.locator('html')).toHaveAttribute('lang', 'en');
  await expectInlineFeedback(browserIdPage, browserIdRequests);
  browserIdEntry.release();
  await expect(browserIdPage.getByRole('heading', { name: 'Privacy Policy' })).toBeVisible();
  await browserIdContext.close();
});
