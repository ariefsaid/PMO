/**
 * chunkReload — a ONE-TIME guarded auto-reload for a stale lazy-route chunk.
 *
 * Root cause (live PostHog, 2026-07-13): `TypeError: Failed to fetch dynamically
 * imported module: .../SalesPipeline-*.js` — a browser tab left open across a
 * redeploy still holds the OLD `index.html`'s asset manifest, so a route-level
 * `React.lazy()` import 404s against the NEW build's hashed filenames. The fix
 * everyone else's app does: reload once to pick up the fresh manifest.
 */
import { safeTrack } from './analytics/safeTrack';

/** The known cross-browser phrasings of a stale dynamic-import failure. */
const CHUNK_ERROR_PATTERN =
  /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i;

/** True when `error` is a page part that failed to download, whatever the browser calls it. */
export function isChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  return CHUNK_ERROR_PATTERN.test(message);
}

declare global {
  /** Written by the generated code of `src/lib/build/routeRepositoryPreload.ts`, which can import nothing. */
  var __pmoMissedPageFiles: Set<string> | undefined;
}
/** #3289: the failures of the repository files that a page part owns. The page shows without them. */
globalThis.__pmoMissedPageFiles ??= new Set();

/** True when a read fails on a repository file that its page part had already asked for in vain. */
export function isMissedPageFile(error: unknown): error is Error {
  return error instanceof Error && isChunkLoadError(error) && globalThis.__pmoMissedPageFiles?.has(error.message) === true;
}

/** The waits before the first and the second retry of a failed download. */
const RETRY_DELAYS_MS = [300, 900];

/** Runs `load` again when its download fails. Any other failure is thrown at once: a repeat cannot repair it. */
export async function importWithRetry<M>(load: () => Promise<M>): Promise<M> {
  for (const delay of RETRY_DELAYS_MS) {
    try {
      return await load();
    } catch (error) {
      if (!isChunkLoadError(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  return load();
}

/**
 * Pure predicate: true when `message` looks like a stale-chunk dynamic-import
 * failure AND this session hasn't already reloaded for one (the guard that
 * prevents a reload loop if the SAME stale chunk somehow keeps failing).
 */
export function shouldReloadForChunkError(message: string, alreadyReloaded: boolean): boolean {
  if (alreadyReloaded) return false;
  return isChunkLoadError(message);
}

/** sessionStorage key marking "already reloaded once for a stale chunk this tab session". */
export const CHUNK_RELOAD_SESSION_KEY = 'pmo_chunk_reloaded';

/**
 * The one-shot rule itself: when `message` is a stale-chunk failure and this tab session has not reloaded
 * for one yet, mark the session and reload. Returns true when it reloaded. Shared by the window guard and by
 * an error boundary that consumed the failure before any window event (a lazy component React caught).
 * Throws if sessionStorage does; callers that must not throw wrap it.
 */
export function reloadOnceForChunkError(message: string): boolean {
  const alreadyReloaded = window.sessionStorage.getItem(CHUNK_RELOAD_SESSION_KEY) === '1';
  if (!shouldReloadForChunkError(message, alreadyReloaded)) return false;
  window.sessionStorage.setItem(CHUNK_RELOAD_SESSION_KEY, '1');
  window.location.reload();
  return true;
}

/**
 * Installs the `window` `error`/`unhandledrejection` listeners that reload the tab
 * ONCE when a lazy-route chunk import fails (stale post-deploy manifest). Routed
 * through `safeTrack` (NFR-APH-REL-001 pattern) so a fault in the guard itself
 * (e.g. `sessionStorage` disabled in a locked-down browser) can never throw into
 * the window's own event-dispatch machinery. Call once from the app entry.
 */
export function installChunkReloadGuard(): void {
  const handle = (message: string): void => {
    // NFR-APH-REL-001 pattern (safeTrack): a broken guard (e.g. sessionStorage
    // disabled) must never crash error handling itself.
    safeTrack(() => { reloadOnceForChunkError(message); });
  };

  window.addEventListener('error', (event: ErrorEvent) => handle(event.message ?? ''));
  window.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => {
    const reason = event.reason as unknown;
    const message =
      reason instanceof Error ? reason.message : typeof reason === 'string' ? reason : '';
    handle(message);
  });
}
