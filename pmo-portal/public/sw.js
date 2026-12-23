/**
 * Service worker: the installed app keeps its own FILES on the device (#3027).
 *
 * Kept: content-hashed build assets and versioned language files (the list is written by the build,
 * src/lib/build/appFileCache.ts), plus the page shell (index.html), which is served from the kept copy at once
 * and refreshed from the network in the background.
 *
 * Never kept: business data, API answers, auth responses, anything from another origin (the data API
 * and edge functions), any non-GET request. Offline data capture is a later quarter (OD-SCOPE-15/16).
 *
 * Updates: a new release installs in the background and WAITS. The page tells the person and sends
 * SKIP_WAITING on their tap (or the next open applies it); the worker never switches under an open page.
 */

const BUILD_ID = '__BUILD_ID__';
// The build replaces the quoted marker below with its file list; unstamped (dev server) the list stays empty.
const PRECACHE_FILES = ['__PRECACHE_FILES__'].filter((f) => f.startsWith('/'));
const CACHE_PREFIX = 'pmo-app-';
const CACHE_NAME = CACHE_PREFIX + BUILD_ID;
const SHELL_KEY = '/index.html';
const REFRESH_DELAY_MS = 3000;
// Same rule as isHashedBuildFile in src/lib/build/appFileCache.ts (a test holds them together): a file whose
// name carries a content hash, or a content-addressed language folder, never changes at its address.
const HASHED_AREAS = [/^\/assets\/[^/]+-[A-Za-z0-9_-]{8}\.[a-z0-9]+$/, /^\/catalogues\/[0-9a-f]{12}\/[^/]+\/[^/]+\.json$/];
const isHashedBuildFile = (path) => HASHED_AREAS.some((re) => re.test(path)) && !path.endsWith('.map');

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      if (PRECACHE_FILES.length === 0) return; // dev server / unstamped worker: keep nothing
      const cache = await caches.open(CACHE_NAME);
      await Promise.all(
        PRECACHE_FILES.map(async (url) => {
          if (await cache.match(url)) return;
          const response = await fetch(url, { credentials: 'omit' });
          if (!response.ok) throw new Error('precache failed: ' + url);
          await cache.put(url, response);
        }),
      );
      // The shell is stored as part of this release so a first install works with no signal next time.
      try {
        const shell = await fetch(SHELL_KEY, { cache: 'reload', credentials: 'omit' });
        if (shell.ok && (shell.headers.get('content-type') || '').includes('text/html')) await cache.put(SHELL_KEY, shell);
      } catch {
        // The shell is re-fetched on the next online open.
      }
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(names.filter((n) => n.startsWith(CACHE_PREFIX) && n !== CACHE_NAME).map((n) => caches.delete(n)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
  // The page asks which files this release is made of, to tell "newer than me" from "the same build I already run".
  if (event.data && event.data.type === 'GET_BUILD' && event.ports && event.ports[0]) event.ports[0].postMessage({ build: BUILD_ID, files: PRECACHE_FILES });
});

// One handle per worker lifetime: opening the cache for every file of a page costs more than reading it.
let cacheHandle = null;
const appCache = () => (cacheHandle = cacheHandle || caches.open(CACHE_NAME));

// Kept-first: the kept shell is served at once and the network answer refreshes it for the next open. A new
// release is then announced by the update notice (the worker file changed), not by a slower open.
async function shellResponse(event) {
  const cache = await appCache();
  const kept = await cache.match(SHELL_KEY);
  // The refresh waits until the opening screen has made its own requests, so it never competes with them.
  const refresh = () => fetch(event.request)
    .then(async (response) => {
      const isShell = response.ok && response.status === 200 && (response.headers.get('content-type') || '').includes('text/html');
      if (isShell) await cache.put(SHELL_KEY, response.clone());
      return response;
    });
  if (!kept) return refresh(); // nothing kept yet (first open): the network answer, as without a worker
  event.waitUntil(new Promise((resolve) => setTimeout(resolve, REFRESH_DELAY_MS)).then(refresh).catch(() => {}));
  // A browser refuses a redirected answer to a page open, and the host sends /index.html on to / (a 308):
  // the kept copy is re-wrapped as a plain answer.
  return kept.redirected ? new Response(kept.body, { status: kept.status, statusText: kept.statusText, headers: kept.headers }) : kept;
}

// The addresses this worker already keeps, read once per worker lifetime. Until the read is done, every file takes the
// lookup path below.
let keptPaths = null;
if (PRECACHE_FILES.length > 0) {
  appCache()
    .then((cache) => cache.keys())
    .then((keys) => { keptPaths = new Set(keys.map((r) => new URL(r.url).pathname)); })
    .catch(() => {});
}

// Files a page opened for the first time. They load without the worker, because a lookup, a second fetch, a copy and a
// disk write for each of about 170 files held the page's first data request back. They are kept once the page is quiet.
const QUIET_MS = 1500;
const toKeep = new Set();
let lastNewFile = 0;
let keeping = null;

async function keepWhenQuiet() {
  while (Date.now() - lastNewFile < QUIET_MS) await new Promise((resolve) => setTimeout(resolve, QUIET_MS));
  const cache = await appCache();
  for (const path of toKeep) {
    toKeep.delete(path);
    try {
      // The browser's own cache answers this (hashed files are immutable), so nothing is downloaded twice.
      const response = await fetch(path, { credentials: 'omit' });
      if (response.status !== 200) continue;
      await cache.put(path, response);
      if (keptPaths) keptPaths.add(path);
    } catch {
      // No signal: the file is kept on a later open.
    }
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  // Another origin (the data API, edge functions, analytics) is never touched or stored.
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    if (PRECACHE_FILES.length === 0) return;
    event.respondWith(shellResponse(event));
    return;
  }

  if (PRECACHE_FILES.length > 0 && isHashedBuildFile(url.pathname)) {
    // First request for a file that is not kept: the browser loads it directly. A second request before it is kept
    // (a quick reload) goes through the worker below, which keeps it at once.
    if (keptPaths && !keptPaths.has(url.pathname) && !toKeep.has(url.pathname)) {
      toKeep.add(url.pathname);
      lastNewFile = Date.now();
      keeping = keeping || keepWhenQuiet().finally(() => { keeping = null; });
      event.waitUntil(keeping);
      return;
    }
    event.respondWith(
      // One lookup per file (a page loads about a hundred): no cache handle to open, no second promise.
      caches.match(url.pathname, { cacheName: CACHE_NAME }).then(async (kept) => {
        // A kept file is returned as a fresh response rebuilt from its bytes, never as the stored Response
        // object itself. Chromium streams the stored object to the page together with V8 code-cache side
        // data, and when the worker is garbage-collected while that stream is still open the delivery is
        // aborted: the startup script fails, the module graph keeps the failed import with no retry, and
        // the page stays blank (AC-BOOT-002 holds this). A rebuilt body carries no side data and keeps the
        // same bytes, status and headers, so the delivery cannot abort this way.
        if (kept) return new Response(await kept.blob(), { status: kept.status, statusText: kept.statusText, headers: kept.headers });
        // A failed fetch names its file in the console, so the next abort has a cause (#3258).
        const response = await fetch(request).catch((err) => {
          console.error('[sw] fetch failed', url.pathname, err && err.message);
          throw err;
        });
        // A file opened for the first time is kept for the next open (same-origin 200 only).
        if (response.ok && response.status === 200) {
          const clone = response.clone();
          toKeep.delete(url.pathname);
          event.waitUntil(appCache().then((cache) => cache.put(url.pathname, clone)).then(() => keptPaths && keptPaths.add(url.pathname)));
        }
        return response;
      }),
    );
  }
  // Everything else on this origin (unversioned catalogues, version.json, sw.js, fonts) goes straight to the network.
});
