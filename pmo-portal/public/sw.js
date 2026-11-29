/**
 * Service worker: the installed app keeps its own FILES on the device (#3027).
 *
 * Kept: content-hashed build assets and versioned language files (the list is written by the build,
 * src/lib/build/appFileCache.ts), plus the page shell (index.html), which is fetched from the network
 * first and only falls back to the kept copy when the network is slow or absent.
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
const SHELL_TIMEOUT_MS = 1500;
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
      // The shell request then starts while the worker wakes, instead of after it.
      if (self.registration && self.registration.navigationPreload) await self.registration.navigationPreload.enable();
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error) => { clearTimeout(timer); reject(error); },
    );
  });
}

// One handle per worker lifetime: opening the cache for every file of a page costs more than reading it.
let cacheHandle = null;
const appCache = () => (cacheHandle = cacheHandle || caches.open(CACHE_NAME));

async function shellResponse(event) {
  const cache = await appCache();
  const network = Promise.resolve(event.preloadResponse).then((preloaded) => preloaded || fetch(event.request));
  // Keep the freshest shell for the next slow or absent connection, whenever the network does answer.
  event.waitUntil(
    network
      .then(async (response) => {
        const isShell = response.ok && response.status === 200 && (response.headers.get('content-type') || '').includes('text/html');
        if (isShell) await cache.put(SHELL_KEY, response.clone());
      })
      .catch(() => {}),
  );
  try {
    return await withTimeout(network.then((r) => r.clone()), SHELL_TIMEOUT_MS);
  } catch {
    const kept = await cache.match(SHELL_KEY);
    if (kept) return kept;
    return network; // nothing kept yet: wait for the network, as without a worker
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
    event.respondWith(
      appCache().then(async (cache) => {
        const kept = await cache.match(url.pathname);
        if (kept) return kept;
        const response = await fetch(request);
        // A file opened for the first time is kept for the next open (same-origin 200 only).
        if (response.ok && response.status === 200) {
          event.waitUntil(cache.put(url.pathname, response.clone()));
        }
        return response;
      }),
    );
  }
  // Everything else on this origin (unversioned catalogues, version.json, sw.js, fonts) goes straight to the network.
});
