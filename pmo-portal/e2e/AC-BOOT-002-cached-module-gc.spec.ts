// @e2e-isolation: self-isolated — owns no data: it drives the signed-out login page of its own context, its own service worker and its own CacheStorage, and signs in nowhere.
/**
 * AC-BOOT-002 (#3388) — the login form renders after EVERY document while the installed worker streams
 * its kept files, even when that worker is garbage-collected mid-stream.
 *
 * Journey: a person opens the app cold (production build, no session), gets the login form, and keeps
 * opening and reloading; every document must show that form again. While each document loads, the
 * worker serving the app's kept files is forced to collect garbage — the situation a real device
 * drifts into between opens. Shipping the stored CacheStorage Response object itself made the stream
 * abortable (Chromium attaches V8 code-cache side data to it): one worker GC mid-stream aborts a
 * startup script, the module graph keeps the failed import with no retry, and the page stays blank.
 * The fix returns a fresh Response rebuilt from the kept bytes, which carries no side data.
 *
 * The oracle is the person's goal — the visible email field after every document — never the departing
 * requests of a replaced document (those legitimately cancel, so only failures of the CURRENT document
 * are attached for diagnosis). Worker GCs and kept-cache streams are counted and floored at the end:
 * the precondition (the worker really collected, files really streamed from the kept cache) must hold
 * for either arm of this test to mean anything.
 */
import { test, expect, type BrowserContext, type Page, type Request, type Worker } from '@playwright/test';

// Expose gc() on every isolate of this browser process, the worker's included; the forced collections
// run on the worker's own thread, where the streaming kept responses and their code-cache side data live.
test.use({ launchOptions: { args: ['--js-flags=--expose-gc'] } });

const ROUNDS = 20; // real navigation/reload documents
const GCS_PER_ROUND = 4; // matches the confirmed reproduction: 80 forced worker collections per case
const FIELD_TIMEOUT = 20_000;

async function keptCount(page: Page): Promise<number> {
  return page.evaluate(async () => {
    let count = 0;
    for (const name of await caches.keys()) count += (await (await caches.open(name)).keys()).length;
    return count;
  });
}

async function resolveWorker(context: BrowserContext): Promise<Worker> {
  const existing = context.serviceWorkers().find((w) => w.url().endsWith('/sw.js'));
  if (existing) return existing;
  return context.waitForEvent('serviceworker', { predicate: (w) => w.url().endsWith('/sw.js'), timeout: 10_000 });
}

/** One forced collection on the worker isolate: the exposed gc() when present, allocation pressure otherwise. */
async function collectGarbage(worker: Worker): Promise<string> {
  return worker.evaluate(() => {
    const expose = globalThis as { gc?: () => void };
    if (typeof expose.gc === 'function') {
      expose.gc();
      return 'gc';
    }
    for (let round = 0; round < 50; round++) {
      const junk = new Array(4_096).fill(new Object());
      if (junk.length < 0) throw new Error('unreachable: keeps the allocations live');
    }
    return 'pressure';
  });
}

test.setTimeout(300_000);

test('AC-BOOT-002 the login form renders after every document while a GC-collected worker streams the kept files', async ({ page }) => {
  const context = page.context();
  const generation = { current: 0 };
  const gens = new Map<Request, number>();
  const failed: { gen: number; url: string; text: string }[] = [];
  const fired = new Set<string>();
  let budget = 0;
  let gcFired = 0;
  let gcOk = 0;
  const gcErrors: string[] = [];
  let servedByWorker = 0;
  let gcChain: Promise<void> = Promise.resolve();

  // One forced collection per data trigger, up to GCS_PER_ROUND per document, chained so the worker
  // collects them in order. Triggers are DATA, never timers: module requests starting, i18next
  // catalogues starting, asset responses and API answers arriving.
  const queueGc = (trigger: string) => {
    if (budget <= 0 || fired.has(trigger)) return;
    fired.add(trigger);
    budget -= 1;
    gcFired += 1;
    gcChain = gcChain.then(async () => {
      try {
        await collectGarbage(await resolveWorker(context));
        gcOk += 1;
      } catch (error) {
        // The worker was between restarts; the next trigger still collects. Keep why for the report.
        gcErrors.push(error instanceof Error ? error.message : String(error));
      }
    });
  };

  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    gens.set(request, generation.current);
    const trigger = /^\/assets\/[^/]+\.js$/.test(path) ? 'asset-request'
      : path.startsWith('/catalogues/') ? 'i18n-request' : null;
    if (trigger) queueGc(trigger);
  });
  page.on('response', (response) => {
    const path = new URL(response.url()).pathname;
    if (/^\/assets\/[^/]+\.js$/.test(path)) {
      if (response.fromServiceWorker()) servedByWorker += 1;
      queueGc('asset-response');
    }
    if (path.startsWith('/rest/v1/') || path.startsWith('/auth/v1/')) queueGc('api-response');
  });
  page.on('requestfailed', (request) => {
    failed.push({ gen: gens.get(request) ?? -1, url: new URL(request.url()).pathname, text: request.failure()?.errorText ?? 'unknown' });
  });

  // First open: the login form, then the installed worker, then a filled kept cache. A dev server's
  // worker is unstamped and keeps nothing, so a cache that never fills fails here loudly.
  await page.goto('/login');
  await expect(page.getByLabel(/email/i)).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => keptCount(page), { timeout: 30_000 }).toBeGreaterThan(5);
  await expect
    .poll(async () => (await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL ?? '')).endsWith('/sw.js'), { timeout: 15_000 })
    .toBe(true);

  // 20 real documents, alternating ordinary navigation and reload. GC triggers re-arm per document.
  for (let round = 1; round <= ROUNDS; round++) {
    budget = GCS_PER_ROUND;
    fired.clear();
    generation.current += 1;
    const navGen = generation.current;
    await (round % 2 === 1 ? page.goto('/login') : page.reload());
    try {
      await expect(page.getByLabel(/email/i)).toBeVisible({ timeout: FIELD_TIMEOUT });
    } catch (error) {
      const inThisDocument = failed.filter((f) => f.gen === navGen);
      const detail = inThisDocument.length
        ? inThisDocument.map((f) => `${f.url} — ${f.text}`).join('; ')
        : 'none recorded in this document';
      throw new Error(
        `login field not visible after document ${round}/${ROUNDS}. ` +
        `worker GC: ${gcOk}/${gcFired} ok, ${gcErrors.length} skipped (${gcErrors.slice(0, 2).join('; ')}). ` +
        `requests failed in THIS document: ${detail}. ` +
        `(expect: ${(error as Error).message.split('\n')[0]})`,
        { cause: error },
      );
    }
    await gcChain; // drain this document's collections before opening the next one
  }

  expect(servedByWorker, 'startup scripts actually streamed from the kept cache through the worker').toBeGreaterThan(10);
  expect(gcOk, `forced worker collections actually ran (this oracle needs its precondition; failures: ${gcErrors.slice(0, 3).join('; ') || 'none'})`).toBeGreaterThanOrEqual(ROUNDS * 2);
});
