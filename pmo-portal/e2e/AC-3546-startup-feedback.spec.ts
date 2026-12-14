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

  const englishContext = await browser.newContext(ownedContextOptions(testInfo));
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

  const indonesianContext = await browser.newContext(ownedContextOptions(testInfo));
  const indonesianPage = await indonesianContext.newPage();
  const firstFailure = gate();
  const secondFailure = gate();
  const failureGates = [firstFailure, secondFailure];
  let entryRequests = 0;
  const indonesianRequests: string[] = [];
  indonesianPage.on('request', (request) => indonesianRequests.push(new URL(request.url()).pathname));
  await indonesianContext.route('**/*', async (route) => {
    const request = route.request();
    if (request.isNavigationRequest() && new URL(request.url()).pathname === '/privacy') {
      const response = await route.fetch();
      const body = (await response.text()).replace('<html lang="en">', '<html lang="id">');
      await route.fulfill({ response, body });
      return;
    }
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

  await indonesianPage.goto('/privacy', { waitUntil: 'commit' });
  await expect.poll(() => entryRequests).toBe(1);
  await expect(indonesianPage.getByRole('status', { name: 'Memuat halaman' })).toBeVisible();
  await expect(indonesianPage.locator('#startup-message')).toHaveText('Memuat…');
  await expectInlineFeedback(indonesianPage, indonesianRequests);
  firstFailure.release();

  await expect.poll(() => entryRequests).toBe(2);
  await expect(indonesianPage.getByRole('status', { name: 'Memuat halaman' })).toBeVisible();
  secondFailure.release();
  await expect(indonesianPage.locator('#startup-message')).toHaveText('PMO tidak dapat dimulai. Muat ulang untuk mencoba lagi.');
  await expect(indonesianPage.getByRole('button', { name: 'Muat ulang' })).toBeVisible();

  await indonesianPage.getByRole('button', { name: 'Muat ulang' }).click();
  await expect(indonesianPage.getByRole('heading', { name: 'Privacy Policy' })).toBeVisible();
  expect(entryRequests).toBe(3);
  await indonesianContext.close();
});
