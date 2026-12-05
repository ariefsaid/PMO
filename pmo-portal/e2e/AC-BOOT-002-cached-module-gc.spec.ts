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
 * GC is forced through CDP on the actual `/sw.js` service-worker target (`HeapProfiler.collectGarbage`
 * on the worker's own thread, where the streaming kept responses and their side data live), not through
 * the page: the command must land on the worker isolate, and only a worker-target GC reproduces the
 * abort reliably.
 *
 * The oracle is the person's goal — the visible email field after every document — never the departing
 * requests of a replaced document (those legitimately cancel, so only failures of the CURRENT document
 * are attached for diagnosis). Worker GCs and kept-cache streams are counted and floored at the end:
 * the precondition (the worker really collected, files really streamed from the kept cache) must hold
 * for either arm of this test to mean anything.
 */
import { test, expect, type Browser, type BrowserContext, type CDPSession, type Page, type Request } from '@playwright/test';

const ROUNDS = 20; // real navigation/reload documents
const GCS_PER_DOCUMENT = 4; // collections queued per document, on successive data points of its load
const FIELD_TIMEOUT = 30_000;

async function keptCount(page: Page): Promise<number> {
  return page.evaluate(async () => {
    let count = 0;
    for (const name of await caches.keys()) count += (await (await caches.open(name)).keys()).length;
    return count;
  });
}

/**
 * Garbage collections on the installed worker: find the `/sw.js` service-worker target, attach, and send
 * `HeapProfiler.collectGarbage` to that target. The target is re-resolved when the worker restarts.
 */
class WorkerGc {
  readonly errors: string[] = [];
  fired = 0;
  ok = 0;
  private root: CDPSession | null = null;
  private rootBrowser: Browser | null = null;
  private attaching: Promise<void> | null = null;
  private attachedTo: string | null = null;
  private sessionId: string | null = null;
  private nextId = 0;
  private replied = new Map<number, (error: string | null) => void>();

  constructor(private readonly browser: Browser) {}

  /** Attach once the worker exists. Safe to call again after a restart, never twice at once. */
  async attach(): Promise<void> {
    if (this.root && this.rootBrowser === this.browser && this.sessionId) return;
    this.attaching = this.attaching ?? this.doAttach().finally(() => { this.attaching = null; });
    await this.attaching;
  }

  private async doAttach(): Promise<void> {
    if (!this.root || this.rootBrowser !== this.browser) {
      this.root = await this.browser.newBrowserCDPSession();
      this.rootBrowser = this.browser;
      this.root.on('Target.receivedMessageFromTarget', (event) => {
        const message = JSON.parse(event.message) as { id?: number; error?: { message: string } };
        if (message.id === undefined) return;
        const resolve = this.replied.get(message.id);
        if (!resolve) return;
        this.replied.delete(message.id);
        resolve(message.error ? message.error.message : null);
      });
    }
    const { targetInfos } = await this.root.send('Target.getTargets');
    const worker = targetInfos.find((t) => t.type === 'service_worker' && t.url.endsWith('/sw.js'));
    if (!worker) throw new Error('no /sw.js service-worker target to collect garbage in');
    const attached = await this.root.send('Target.attachToTarget', { targetId: worker.targetId, flatten: false });
    this.attachedTo = worker.targetId;
    this.sessionId = attached.sessionId;
  }

  /** One forced collection on the worker thread; resolves when the worker acknowledges (or says why not). */
  async collect(): Promise<void> {
    this.fired += 1;
    const id = ++this.nextId;
    let settle!: (error: string | null) => void;
    const reply = new Promise<string | null>((resolve) => {
      settle = resolve;
      this.replied.set(id, resolve);
    });
    // A command into a worker that died mid-attach must not hang the document's drain.
    const guard = new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), 10_000));
    try {
      await this.attach();
      await this.root!.send('Target.sendMessageToTarget', {
        sessionId: this.sessionId!,
        message: JSON.stringify({ id, method: 'HeapProfiler.collectGarbage' }),
      });
    } catch (error) {
      this.replied.delete(id);
      this.attachedTo = null;
      this.sessionId = null;
      this.errors.push(error instanceof Error ? error.message : String(error));
      settle(null);
      return;
    }
    const failure = await Promise.race([reply, guard]);
    if (failure === 'timeout') this.errors.push('worker did not acknowledge the collection');
    else if (failure) {
      this.errors.push(failure);
      // A restarted worker answers on a dead session; re-resolve it for the next collection.
      this.attachedTo = null;
      this.sessionId = null;
    } else this.ok += 1;
  }

  async detach(): Promise<void> {
    try {
      if (this.root && this.attachedTo) await this.root.send('Target.detachFromTarget', { sessionId: this.sessionId! });
      await this.root?.detach();
    } catch {
      // The worker went away with the browser; nothing left to release.
    }
  }
}

async function resolveWorker(context: BrowserContext): Promise<void> {
  const existing = context.serviceWorkers().find((w) => w.url().endsWith('/sw.js'));
  if (existing) return;
  await context.waitForEvent('serviceworker', { predicate: (w) => w.url().endsWith('/sw.js'), timeout: 10_000 });
}

test.setTimeout(600_000);

test('AC-BOOT-002 the login form renders after every document while a GC-collected worker streams the kept files', async ({ page }) => {
  const browser = page.context().browser();
  if (!browser) throw new Error('this test needs its own browser process');
  const context = page.context();
  const gc = new WorkerGc(browser);
  const generation = { current: 0 };
  const gens = new Map<Request, number>();
  const failed: { gen: number; url: string; text: string }[] = [];
  const fired = new Set<string>();
  let budget = 0;
  const pending: Promise<void>[] = [];
  let servedByWorker = 0;

  // One collection per data point of the document, up to GCS_PER_DOCUMENT per document. Triggers are
  // DATA, never timers: a startup script's headers arriving, its request starting, a language file being
  // asked for, a data answer arriving. A script's response is the moment its body is still streaming
  // from the worker, which is exactly the window the code-cache side data and the GC inhabit.
  const queueGc = (trigger: string) => {
    if (budget <= 0 || fired.has(trigger)) return;
    fired.add(trigger);
    budget -= 1;
    pending.push(gc.collect());
  };

  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    gens.set(request, generation.current);
    if (/^\/assets\/[^/]+\.js$/.test(path)) queueGc('script-request');
    else if (path.startsWith('/catalogues/')) queueGc('i18n-request');
  });
  page.on('response', (response) => {
    const path = new URL(response.url()).pathname;
    if (/^\/assets\/[^/]+\.js$/.test(path)) {
      if (response.fromServiceWorker()) servedByWorker += 1;
      queueGc('script-response');
    } else if (path.startsWith('/rest/v1/') || path.startsWith('/auth/v1/')) queueGc('api-response');
  });
  page.on('requestfailed', (request) => {
    failed.push({ gen: gens.get(request) ?? -1, url: new URL(request.url()).pathname, text: request.failure()?.errorText ?? 'unknown' });
  });

  // First open: the login form, then the installed worker, then a filled kept cache. A dev server's
  // worker is unstamped and keeps nothing, so a cache that never fills fails here loudly.
  await page.goto('/login');
  await expect(page.getByLabel(/email/i)).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await resolveWorker(context);
  await gc.attach();
  await expect.poll(() => keptCount(page), { timeout: 30_000 }).toBeGreaterThan(5);
  await expect
    .poll(async () => (await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL ?? '')).endsWith('/sw.js'), { timeout: 15_000 })
    .toBe(true);

  // 20 real documents, alternating ordinary navigation and reload. GC triggers re-arm per document.
  for (let round = 1; round <= ROUNDS; round++) {
    budget = GCS_PER_DOCUMENT;
    fired.clear();
    pending.length = 0;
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
        `worker GC: ${gc.ok}/${gc.fired} ok, ${gc.errors.length} failed (${gc.errors.slice(0, 2).join('; ') || 'none'}). ` +
        `requests failed in THIS document: ${detail}. ` +
        `(expect: ${(error as Error).message.split('\n')[0]})`,
        { cause: error },
      );
    }
    await Promise.allSettled(pending); // drain this document's collections before opening the next one
  }

  await gc.detach();
  expect(servedByWorker, 'startup scripts actually streamed from the kept cache through the worker').toBeGreaterThan(10);
  expect(gc.ok, `forced worker collections actually ran (this oracle needs its precondition; failures: ${gc.errors.slice(0, 3).join('; ') || 'none'})`).toBeGreaterThanOrEqual(ROUNDS * 2);
});
