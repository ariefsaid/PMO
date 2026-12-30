import { useSyncExternalStore } from 'react';
import { onlineManager } from '@tanstack/react-query';
import { pendingSignOut } from './signedOutGate';

/**
 * #3201: on while the app frame is drawn from the stored profile (`lastKnownProfile`), from an open with no connection until
 * the server has confirmed the session and the profile was read again. A returned connection alone does not end it.
 * While it is on, no save leaves this device and the cached reads stay paused. The database stays the authority.
 */
let active = false;
/** The server answered a check while the browser may still report no connection. */
let answered = false;
const listeners = new Set<() => void>();

export const isDeviceOnline = (): boolean => typeof navigator === 'undefined' || navigator.onLine !== false;
export const hasConnection = (): boolean => answered || isDeviceOnline();

// The words the browser uses for a request without a connection, so each screen shows the message it already has.
const noConnection = (): TypeError => new TypeError('Failed to fetch');

function set(on: boolean): void {
  if (active === on) return;
  active = on;
  // The library resumes paused reads at the browser's `online` event. Here they wait for the profile as well.
  if (on) {
    onlineManager.setEventListener((setOnline) => {
      if (typeof window === 'undefined' || !window.addEventListener) return;
      const online = () => setOnline(!active);
      const offline = () => setOnline(false);
      window.addEventListener('online', online);
      window.addEventListener('offline', offline);
      return () => {
        window.removeEventListener('online', online);
        window.removeEventListener('offline', offline);
      };
    });
  }
  onlineManager.setOnline(!on && hasConnection());
  listeners.forEach((listener) => listener());
}

const waits = (): boolean => (active || pendingSignOut.read() !== null) && !hasConnection();

/** Resolves when the browser reports a connection or the server answers, or when nothing waits for one any more. */
function connectionReturned(): Promise<void> {
  return new Promise((resolve) => {
    const check = () => {
      if (waits()) return;
      window.removeEventListener('online', check);
      listeners.delete(check);
      resolve();
    };
    window.addEventListener('online', check);
    listeners.add(check);
    check();
  });
}

const DATA = /\/(rest|functions|storage)\/v1\//;
const ACCOUNT_WRITE = /\/auth\/v1\/(user|factors|oauth)\b/;
const RENEWAL = /\/auth\/v1\/token\?.*grant_type=refresh_token/;
const isSave = (method: string, url: string): boolean =>
  method !== 'GET' && method !== 'HEAD' && (DATA.test(url) || ACCOUNT_WRITE.test(url)) && !/\/rest\/v1\/rpc\/shell_bootstrap\b/.test(url);

export const offlineFrame = {
  start(): void { answered = false; set(true); },
  end(): void { set(false); },
  /** The server answered: a held renewal goes out, whatever the browser reports. */
  serverAnswered(): void {
    answered = true;
    if (!active) onlineManager.setOnline(true);
    listeners.forEach((listener) => listener());
  },
  /** The server did not answer: the next renewal waits again. */
  serverLost(): void { answered = false; },
  isActive: (): boolean => active,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  assertMayWrite(): void {
    if (active) throw noConnection();
  },
  wrap(inner: typeof fetch): typeof fetch {
    return async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
      if (active && isSave(method, url)) throw noConnection();
      // A renewal that fails now makes the auth client refuse to try again for a minute. Send it when it can succeed.
      if (RENEWAL.test(url) && waits()) await connectionReturned();
      return inner(input, init);
    };
  },
};

/** True while each loading area must say that it waits for a connection. */
export const useOfflineFrame = (): boolean => useSyncExternalStore(offlineFrame.subscribe, offlineFrame.isActive, () => false);

/** #3201: how often the app asks if the server answers, while it waits for a connection. */
export const SERVER_CHECK_MS = 15_000;
const ANSWER_LIMIT_MS = 5_000;

/** Asks the server for a small answer. A browser can report no connection while the network works, so only an answer counts. */
export async function serverAnswers(): Promise<boolean> {
  const limit = new AbortController();
  const timer = setTimeout(() => limit.abort(), ANSWER_LIMIT_MS);
  try {
    const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/auth/v1/health`, {
      headers: { apikey: import.meta.env.VITE_SUPABASE_ANON_KEY }, cache: 'no-store', credentials: 'omit', signal: limit.signal,
    });
    return response.status < 500;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
