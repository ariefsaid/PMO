// Blank-page evidence for every browser test, with no edit to any spec.
// tsconfig.json maps '@playwright/test' to THIS file (Playwright and tsc both honour `paths`), so each
// spec's `import { test, expect } from '@playwright/test'` gets the `test` below, whose auto fixture
// records, per browser context the test opens: failed requests (CDP Network.loadingFailed joined to
// requestWillBeSent: canceled, blockedReason, initiator), console errors, page errors, and a 2s sample
// of whether #root is empty. It attaches one JSON file only when the test fails; on a pass it is dropped.
// Guard: scripts/check-e2e-diagnostics.mjs (check:guards). Reaches the real package as 'playwright/test'.
// The slowJourneySummary fixture (#2958) keeps the route steps, request timings and navigation timings for a
// pass that uses 60% or more of its time limit, so the timing audit has something to read. Other passes keep
// nothing.
import { mkdir, writeFile } from 'node:fs/promises';
import { test as base, type BrowserContext, type CDPSession, type Page } from 'playwright/test';
import { MAX_STEPS, SLOW_JOURNEY_FILE, isSlowJourney, limitMs, networkSummary, stepSummary } from './slowJourney.mjs';

export * from 'playwright/test';

const CAP = 500; // ponytail: per-list cap keeps a runaway page from growing memory; raise if a failure needs more
const SAMPLE_MS = 2000;
const NETWORK_CAP = 2000; // requests kept per test for a slow-journey summary; later requests are dropped

type Json = Record<string, unknown>;

/** A journey can end while the page still reads. A request handler that then answers a closing page throws and would turn a
 *  passed journey red (30 Dec 2026, AC-DOCTREE-001). Every context therefore drops its handlers just before it closes. */
function dropLateAnswers(context: BrowserContext) {
  const close = context.close.bind(context);
  context.close = async (options) => {
    await Promise.all([context, ...context.pages()].map((target) => target.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {})));
    return close(options);
  };
}

export const test = base.extend<{ blankPageDiagnostics: void; slowJourneySummary: void }>({
  blankPageDiagnostics: [
    async ({ browser }, use, testInfo) => {
      const t0 = Date.now();
      const at = () => Date.now() - t0;
      const requestFailed: Json[] = [];
      const consoleErrors: Json[] = [];
      const pageErrors: Json[] = [];
      const rootSamples: Json[] = [];
      const push = (list: Json[], item: Json) => { if (list.length < CAP) list.push(item); };
      const timers: NodeJS.Timeout[] = [];

      const watchPage = (page: Page, context: BrowserContext) => {
        page.on('console', (m) => {
          if (m.type() === 'error') push(consoleErrors, { t: at(), text: m.text(), location: m.location() });
        });
        page.on('pageerror', (e) => push(pageErrors, { t: at(), message: e.message, stack: e.stack }));
        context.newCDPSession(page).then((cdp: CDPSession) => {
          const started = new Map<string, Json>();
          cdp.on('Network.requestWillBeSent', (e) => {
            const frame = e.initiator?.stack?.callFrames?.[0];
            started.set(e.requestId, {
              url: e.request.url, method: e.request.method, resourceType: e.type,
              initiator: { type: e.initiator?.type, url: e.initiator?.url, line: e.initiator?.lineNumber, topFrame: frame && `${frame.functionName || '(anon)'} ${frame.url}:${frame.lineNumber}` },
            });
          });
          cdp.on('Network.loadingFailed', (e) => {
            push(requestFailed, {
              t: at(), ...started.get(e.requestId), requestId: e.requestId, resourceType: e.type,
              errorText: e.errorText, canceled: e.canceled, blockedReason: e.blockedReason, corsErrorStatus: e.corsErrorStatus,
            });
          });
          cdp.send('Network.enable').catch(() => {});
          // Runtime.evaluate over CDP: never waits on Playwright's frame state, so a navigating page cannot stall it.
          const timer = setInterval(() => {
            cdp.send('Runtime.evaluate', {
              returnByValue: true,
              expression: `(() => { const r = document.getElementById('root'); return { url: location.href, readyState: document.readyState, rootPresent: !!r, rootEmpty: !r || r.childElementCount === 0 }; })()`,
            }).then((res) => push(rootSamples, { t: at(), ...(res.result.value as Json) }), () => {});
          }, SAMPLE_MS);
          timer.unref();
          timers.push(timer);
          page.once('close', () => clearInterval(timer));
        }, () => {});
      };
      const watchContext = (context: BrowserContext) => {
        context.pages().forEach((p) => watchPage(p, context));
        context.on('page', (p) => watchPage(p, context));
      };

      // The default `context` fixture and specs' own contexts both come from browser.newContext, so one patch covers both.
      const realNewContext = browser.newContext.bind(browser);
      browser.newContext = (async (...args: Parameters<typeof realNewContext>) => {
        const context = await realNewContext(...args);
        watchContext(context);
        dropLateAnswers(context);
        return context;
      }) as typeof browser.newContext;

      await use();

      browser.newContext = realNewContext;
      timers.forEach(clearInterval);
      if (testInfo.status !== testInfo.expectedStatus) {
        await testInfo.attach('blank-page-diagnostics.json', {
          contentType: 'application/json',
          body: JSON.stringify({ test: testInfo.title, status: testInfo.status, durationMs: at(), requestFailed, consoleErrors, pageErrors, rootSamples }, null, 2),
        });
      }
    },
    { auto: true },
  ],
  slowJourneySummary: [
    async ({ browser }, use, testInfo) => {
      const t0 = Date.now();
      const samples: { url: string; method: string; resourceType: string; startMs: number; durationMs: number; failed: boolean }[] = [];
      const steps: { url: string; atMs: number }[] = [];
      const navigations: Json[] = [];
      const record = (req: { url(): string; method(): string; resourceType(): string; timing(): { startTime: number; responseEnd: number } }, failed: boolean) => {
        const timing = req.timing();
        if (samples.length >= NETWORK_CAP) return;
        samples.push({
          url: req.url(), method: req.method(), resourceType: req.resourceType(),
          startMs: timing.startTime - t0,
          durationMs: timing.responseEnd >= 0 ? timing.responseEnd : Date.now() - timing.startTime,
          failed,
        });
      };
      const watchPage = (page: Page) => {
        // Every route the journey takes, client-side ones included: a single-page journey changes
        // history without loading a document, and its steps are what a reader needs.
        page.on('framenavigated', (frame) => {
          if (frame !== page.mainFrame() || frame.url() === 'about:blank' || steps.length >= MAX_STEPS) return;
          steps.push({ url: frame.url(), atMs: Date.now() - t0 });
        });
        page.on('load', () => {
          // Navigation timing is read in the page, so a navigation that is torn down cannot stall the test.
          page.evaluate(`(() => { const [nav] = performance.getEntriesByType('navigation'); return nav ? { path: location.pathname, domContentLoadedMs: Math.round(nav.domContentLoadedEventEnd), loadMs: Math.round(nav.loadEventEnd) } : null; })()`)
            .then((entry) => { if (entry && navigations.length < 200) navigations.push(entry as Json); }, () => {});
        });
      };
      const watchContext = (context: BrowserContext) => {
        context.on('requestfinished', (req) => record(req, false));
        context.on('requestfailed', (req) => record(req, true));
        context.pages().forEach(watchPage);
        context.on('page', watchPage);
      };

      const realNewContext = browser.newContext.bind(browser);
      browser.newContext = (async (...args: Parameters<typeof realNewContext>) => {
        const context = await realNewContext(...args);
        watchContext(context);
        return context;
      }) as typeof browser.newContext;

      await use();

      browser.newContext = realNewContext;
      if (testInfo.status !== testInfo.expectedStatus) return;
      const durationMs = Date.now() - t0;
      const limit = limitMs(testInfo.timeout, testInfo.annotations);
      if (!isSlowJourney(durationMs, limit)) return;
      await mkdir(testInfo.outputDir, { recursive: true });
      const file = testInfo.outputPath(SLOW_JOURNEY_FILE);
      await writeFile(file, `${JSON.stringify({ test: testInfo.title, durationMs, limitMs: limit, steps: stepSummary(steps), network: networkSummary(samples), navigations }, null, 2)}\n`);
      await testInfo.attach(SLOW_JOURNEY_FILE, { path: file, contentType: 'application/json' });
    },
    { auto: true },
  ],
});
