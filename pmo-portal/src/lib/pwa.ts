/**
 * The installed app: registration, update path and cache hygiene (#2713, #3027).
 *
 * The worker (public/sw.js) keeps build files only. A new release installs in the background and
 * waits; this module tells the person (src/components/AppUpdateNotice.tsx) and switches on their tap
 * or on the next open — never while a form holds unsaved edits (src/lib/unsavedWork.ts).
 *
 * A client cannot stay on a retired release: when it is older than `maxAgeDays`, or the server's
 * `/version.json` names a `minBuiltAt` newer than this build, the waiting release is switched on at
 * the next open, and the notice calls the update required.
 */
import { hasUnsavedWork } from './unsavedWork';

export type AppUpdateStatus = 'none' | 'ready' | 'required';

export interface AppUpdateState {
  status: AppUpdateStatus;
  /** The person tapped Update while edits were unsaved: the notice asks them to save first. */
  blockedByEdits: boolean;
}

const DAY_MS = 86_400_000;
export const DEFAULT_MAX_CLIENT_AGE_DAYS = 7;
/** A page this young is "just opened": a required update may switch on without a tap. */
export const JUST_OPENED_MS = 15_000;
/** Navigation and tab-return checks are spaced out so a busy session does not poll the server. */
export const UPDATE_CHECK_MIN_GAP_MS = 60_000;
/** The first server check waits until the opening screen has had its data requests; the browser already checks the worker file on every navigation. */
export const INITIAL_CHECK_DELAY_MS = 3_000;
/**
 * A browser that keeps nothing yet installs the worker this long after the page loaded. Installing downloads every build
 * file and then takes over each file request, so it must not compete with the first screen.
 */
export const FIRST_INSTALL_DELAY_MS = 6_000;
/** After the notice first shows, a switch without a tap waits this long, so the notice's text request goes out first (#3423). */
export const NOTICE_SETTLE_MS = 1_000;
/** A page that is still here this long after a switch without a tap shows the notice after all. */
export const LATE_NOTICE_MS = 5_000;
export const VERSION_SIGNAL_URL = '/version.json';
export const APP_CACHE_PREFIX = 'pmo-app-';

let state: AppUpdateState = { status: 'none', blockedByEdits: false };
const listeners = new Set<() => void>();
let registration: ServiceWorkerRegistration | null = null;
let applying = false;
let required = false;
let lastCheck = 0;
let noticeShownAt = 0;
const pageOpenedAt = Date.now();

const announce = (): void => listeners.forEach((l) => l());

function setState(next: Partial<AppUpdateState>): void {
  const merged = { ...state, ...next };
  if (merged.status === state.status && merged.blockedByEdits === state.blockedByEdits) return;
  if (state.status === 'none') noticeShownAt = Date.now();
  state = merged;
  announce();
}

export function subscribeAppUpdate(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export const getAppUpdateState = (): AppUpdateState => state;


/** Pure rule: is this build too old to keep running? `builtAt` is this build's own time. */
export function isClientTooOld(
  builtAt: string,
  now: number,
  signal: { minBuiltAt?: string; maxAgeDays?: number } | null,
): boolean {
  const built = Date.parse(builtAt);
  if (Number.isNaN(built)) return false;
  const maxAgeDays = signal?.maxAgeDays ?? DEFAULT_MAX_CLIENT_AGE_DAYS;
  if (now - built > maxAgeDays * DAY_MS) return true;
  const floor = signal?.minBuiltAt ? Date.parse(signal.minBuiltAt) : NaN;
  return !Number.isNaN(floor) && built < floor;
}

export const WAITING_REPLY_MS = 1_000;

/**
 * Is the waiting release different from the page running now? The kept page shell is refreshed from the
 * network in the background, so a page can already be the newest build while the old worker still controls
 * it and the same build waits behind it: that is no update. The waiting worker lists its files; the page's
 * own entry script is among them exactly when it is that build. No reply = assume newer (the safe side).
 */
export function waitingIsNewer(waiting: Pick<ServiceWorker, 'postMessage'>, timeoutMs = WAITING_REPLY_MS): Promise<boolean> {
  const entry = document.querySelector<HTMLScriptElement>('script[type="module"][src^="/assets/"]')?.getAttribute('src');
  if (!entry) return Promise.resolve(true);
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => resolve(true), timeoutMs);
    channel.port1.onmessage = (e: MessageEvent<{ files?: string[] }>) => {
      clearTimeout(timer);
      resolve(!(Array.isArray(e.data?.files) && e.data.files.includes(entry)));
    };
    try {
      waiting.postMessage({ type: 'GET_BUILD' }, [channel.port2]);
    } catch {
      clearTimeout(timer);
      resolve(true);
    }
  });
}

function refreshStatus(): void {
  const waiting = registration?.waiting;
  if (!waiting) {
    // Nothing waiting. An update-required client still reloads to the newest shell on tap, so keep the notice.
    setState({ status: required ? 'required' : 'none' });
    return;
  }
  void waitingIsNewer(waiting).then((newer) => {
    if (registration?.waiting !== waiting) return; // switched on or replaced while asking
    if (!newer && !required) {
      setState({ status: 'none' });
      return;
    }
    // Next open: a required update on a freshly opened page switches on without a tap; nothing is being entered yet.
    if (required && Date.now() - pageOpenedAt < JUST_OPENED_MS && !hasUnsavedWork()) switchWithoutTap();
    else setState({ status: required ? 'required' : 'ready' });
  });
}

/**
 * The notice first shows and the switch goes out at different moments (#3423). A notice that shows for the first time
 * loads its text through the old worker, and the browser drops the switch for good when that request arrives just after
 * SKIP_WAITING: the page then stays on the old release, and asking again does not help.
 */
function switchWithoutTap(): void {
  const settling = noticeShownAt + NOTICE_SETTLE_MS - Date.now();
  if (settling > 0) {
    setState({ status: 'required' });
    setTimeout(refreshStatus, settling); // decides again: typing may have begun
    return;
  }
  state = { ...state, status: 'required' }; // not announced: this page is about to reload
  setTimeout(announce, LATE_NOTICE_MS);
  applyAppUpdate();
}

/**
 * The update can be required (by age or by the server's minimum) before the browser has found the new worker (#3423).
 * A reload then only brings back the old worker's kept page, so look for the release first and reload only without one.
 */
async function findReleaseThenApply(reg: ServiceWorkerRegistration): Promise<void> {
  try {
    await reg.update();
  } catch {
    // Offline or blocked: the reload below is all that is left.
  }
  if (reg.waiting || reg.installing) applyAppUpdate();
  else if (hasUnsavedWork()) setState({ blockedByEdits: true }); // typing began while this was looking
  else window.location.reload();
}

/** Switches the waiting release on and reloads once. Returns false when edits are unsaved (nothing happens). */
export function applyAppUpdate(): boolean {
  if (hasUnsavedWork()) {
    setState({ blockedByEdits: true });
    return false;
  }
  setState({ blockedByEdits: false });
  const waiting = registration?.waiting;
  if (!waiting) {
    const installing = registration?.installing;
    if (installing) {
      // The minimum-version signal can arrive before precaching finishes. Reloading now
      // serves the old worker's kept shell and loses the person's update request.
      const installed = (): void => {
        if (installing.state === 'installed') {
          installing.removeEventListener('statechange', installed);
          applyAppUpdate();
        } else if (installing.state === 'redundant') {
          installing.removeEventListener('statechange', installed);
        }
      };
      installing.addEventListener('statechange', installed);
      return true;
    }
    if (registration) void findReleaseThenApply(registration);
    else window.location.reload();
    return true;
  }
  applying = true;
  waiting.postMessage({ type: 'SKIP_WAITING' });
  return true;
}

async function readVersionSignal(): Promise<{ minBuiltAt?: string; maxAgeDays?: number } | null> {
  try {
    const response = await fetch(VERSION_SIGNAL_URL, { cache: 'no-store', credentials: 'omit' });
    if (!response.ok) return null;
    return (await response.json()) as { minBuiltAt?: string; maxAgeDays?: number };
  } catch {
    return null; // no signal: the age rule still applies
  }
}

/** Looks for a newer release and re-reads the server's minimum. Spaced by UPDATE_CHECK_MIN_GAP_MS unless forced. */
export async function checkForAppUpdate(force = false, { lookForWorker = true } = {}): Promise<void> {
  const now = Date.now();
  if (!force && now - lastCheck < UPDATE_CHECK_MIN_GAP_MS) return;
  lastCheck = now;
  if (lookForWorker) {
    try {
      await registration?.update();
    } catch {
      // Offline or blocked: keep what is running.
    }
  }
  const signal = await readVersionSignal();
  required = isClientTooOld(__BUILD_TIME__, Date.now(), signal);
  refreshStatus();
}

/** Called on every in-app navigation. */
export function noteNavigation(): void {
  void checkForAppUpdate();
}

/** Deletes everything kept on the device that is not a build file. Called at sign-out; the worker stores none, so this is a backstop. */
export async function purgeNonBuildCaches(): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    const isBuildUrl = (raw: string): boolean => {
      const url = new URL(raw);
      return url.origin === window.location.origin && (/^\/(assets|catalogues\/[0-9a-f]+)\//.test(url.pathname) || url.pathname === '/index.html');
    };
    for (const name of await caches.keys()) {
      if (!name.startsWith(APP_CACHE_PREFIX)) {
        await caches.delete(name);
        continue;
      }
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        if (!isBuildUrl(request.url)) await cache.delete(request);
      }
    }
  } catch {
    // Storage blocked: nothing was kept.
  }
}

function watchInstalling(worker: ServiceWorker | null): void {
  if (!worker) return;
  worker.addEventListener('statechange', () => {
    if (worker.state === 'installed' && navigator.serviceWorker.controller) refreshStatus();
  });
}

export function registerServiceWorker(): void {
  if (typeof window === 'undefined' || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }

  const register = (): void => {
    try {
      navigator.serviceWorker
        .register('/sw.js', { scope: '/' })
        .then((reg) => {
          registration = reg ?? null;
          if (!reg || typeof reg.addEventListener !== 'function') return;
          reg.addEventListener('updatefound', () => watchInstalling(reg.installing));
          navigator.serviceWorker.addEventListener?.('controllerchange', () => {
            // Only the tab where the person tapped reloads; other open tabs are never reloaded under their edits.
            if (applying) window.location.reload();
          });
          document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') void checkForAppUpdate();
          });
          // The age rule needs no network: decide it now. The server's minimum is read once the opening screen is up.
          required = isClientTooOld(__BUILD_TIME__, Date.now(), null);
          lastCheck = Date.now(); // the open counts as a check; navigations right after it do not repeat it
          refreshStatus();
          setTimeout(() => void checkForAppUpdate(true, { lookForWorker: false }), INITIAL_CHECK_DELAY_MS);
        })
        .catch(() => {
          // Silently swallow registration failures in restricted or unsupported contexts
        });
    } catch {
      // Guard against synchronous exceptions in security-restricted environments
    }
  };

  const start = (): void => {
    if (navigator.serviceWorker.controller) register();
    else setTimeout(register, FIRST_INSTALL_DELAY_MS);
  };
  if (document.readyState === 'complete') {
    start();
  } else {
    window.addEventListener('load', start);
  }
}

/** Test seam: forget module state. */
export function resetAppUpdateForTests(): void {
  state = { status: 'none', blockedByEdits: false };
  registration = null;
  applying = false;
  required = false;
  lastCheck = 0;
  noticeShownAt = 0;
}
