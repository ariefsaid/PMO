import type { Query, QueryClient } from '@tanstack/react-query';
import { persistQueryClientRestore, persistQueryClientSubscribe, type PersistedClient } from '@tanstack/react-query-persist-client';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { clear, createStore, del, get, keys, set } from 'idb-keyval';

/**
 * Keeps the last screens a signed-in person was shown on this device (#3021, ADR-0129, spec persisted-query-cache).
 * One IndexedDB copy per person and organisation; only query results the server already returned under that
 * person's own RLS. Wiped on sign-out, session end, a person or organisation switch, a new build, after 24 h,
 * and when the device setting is off. Corrupted or refused (quota) storage is dropped without a message.
 */

export const MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const BUSTER = `${__APP_VERSION__}+${__BUILD_TIME__}`;
const SETTING_KEY = 'keep-screens';
const SETTING_EVENT = 'keepscreenschange';

/**
 * Never written to the device. Roots are the first query-key element.
 * - Access answers are always asked fresh, so a copy on disk never decides what a person may see.
 * - Credentials: a sign-in link and signed file URLs (the value scan below also catches any signed URL).
 * - Operator answers cross organisations; integration and Microsoft 365 connections are connection settings.
 * - The assistant's chat and runs.
 * A query can also opt out on its own with `meta: { persist: false }`.
 */
export const NEVER_KEPT_ROOTS: readonly string[] = [
  'may-see-prices',
  'org-hide-prices-enabled',
  'may-order-purchases',
  'org-lifecycle-state',
  'operator',
  'field-login-link',
  'stock-handover-photo',
  'integrations',
];
export const NEVER_KEPT_PREFIXES: readonly string[] = ['m365-', 'agent', 'assistant'];

const SIGNED_URL = /\/object\/sign\/|[?&#](?:access_)?token=|[?&](?:tempauth|sig|signature|x-amz-signature)=/i;
const verdicts = new WeakMap<object, boolean>();

/** False for anything holding a file body, a signed URL or a token in a link. Memoised per data object. */
export function valueIsKeepable(value: unknown, depth = 0): boolean {
  if (typeof value === 'string') return !SIGNED_URL.test(value);
  if (typeof value === 'function' || typeof value === 'symbol') return false;
  if (value === null || typeof value !== 'object') return true;
  if ((typeof Blob !== 'undefined' && value instanceof Blob) || value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return false;
  const known = verdicts.get(value);
  if (known !== undefined) return known;
  const children = value instanceof Map ? [...value.keys(), ...value.values()]
    : value instanceof Set || Array.isArray(value) ? [...value]
      : Object.values(value);
  // ponytail: depth cap 12; real query data is shallow, deeper is simply not kept.
  const ok = depth < 12 && children.every((child) => valueIsKeepable(child, depth + 1));
  verdicts.set(value, ok);
  return ok;
}

export function queryIsKeepable(query: Pick<Query, 'queryKey' | 'state' | 'meta'>): boolean {
  if (query.state.status !== 'success' || query.meta?.persist === false) return false;
  const root = String(query.queryKey[0]);
  if (NEVER_KEPT_ROOTS.includes(root) || NEVER_KEPT_PREFIXES.some((p) => root.startsWith(p))) return false;
  return valueIsKeepable(query.state.data);
}

export function keepScreensOnDevice(): boolean {
  try { return localStorage.getItem(SETTING_KEY) !== 'off'; } catch { return false; }
}

export const KEEP_SCREENS_EVENT = SETTING_EVENT;

export function storageKey(userId: string, orgId: string): string {
  return `${userId}:${orgId}`;
}

// IndexedDB keeps Dates, Maps and Sets as they are (structured clone), so a restored screen gets the same shapes.
const store = typeof indexedDB === 'undefined' ? null : createStore('pmo-screens', 'v1');
let activeKey: string | null = null;
let paused = false;
let unsubscribe: (() => void) | null = null;
let restoredAt = 0;
let current: { qc: QueryClient; userId: string; orgId: string } | null = null;

/** Writes go only to the active person's key, never while paused (view-as) or after a wipe. */
const storage = {
  getItem: async (key: string) => (store && key === activeKey ? ((await get(key, store)) as string | undefined) ?? null : null),
  setItem: async (key: string, value: string) => {
    if (!store || key !== activeKey || paused) return;
    try { await set(key, value, store); } catch { await del(key, store).catch(() => undefined); }
  },
  removeItem: async (key: string) => { if (store) await del(key, store).catch(() => undefined); },
};

function options(qc: QueryClient, key: string) {
  const persister = createAsyncStoragePersister({
    storage,
    key,
    throttleTime: 2000,
    serialize: (client) => client as unknown as string,
    deserialize: (stored) => stored as unknown as PersistedClient,
  });
  return {
    queryClient: qc,
    persister,
    buster: BUSTER,
    maxAge: MAX_AGE_MS,
    dehydrateOptions: { shouldDehydrateQuery: queryIsKeepable, shouldDehydrateMutation: () => false },
  };
}

/**
 * Restore this person's copy into the cache, then keep it up to date. Call once the profile (person and
 * organisation) is known and before the screens mount. Idempotent for the same person and organisation.
 */
export async function startQueryPersistence(qc: QueryClient, userId: string, orgId: string): Promise<void> {
  current = { qc, userId, orgId };
  const key = storageKey(userId, orgId);
  if (activeKey === key) return;
  unsubscribe?.();
  unsubscribe = null;
  restoredAt = 0;
  activeKey = null;
  if (!store || !keepScreensOnDevice()) return stopQueryPersistence({ keepIdentity: true });
  activeKey = key;
  const opts = options(qc, key);
  try {
    // Only one person's copy is ever on the device.
    const others = (await keys(store)).filter((k) => k !== key);
    if (others.length) await Promise.all(others.map((k) => del(k, store)));
    // Restore drops an expired, busted or unreadable copy itself; anything it throws is ignored here.
    await persistQueryClientRestore(opts).catch(() => storage.removeItem(key));
  } catch { /* IndexedDB unavailable: run from the network. */ }
  if (activeKey !== key) {
    // Wiped (sign-out, switch) while reading: drop whatever was restored for the old person.
    qc.clear();
    return;
  }
  restoredAt = Date.now();
  // A device copy is from an earlier session, however recent: every screen reads it fresh once when it mounts.
  void qc.invalidateQueries({ refetchType: 'none' });
  unsubscribe = persistQueryClientSubscribe(opts);
}

/** Stop writing and delete every copy on this device. */
export async function stopQueryPersistence({ keepIdentity = false } = {}): Promise<void> {
  activeKey = null;
  restoredAt = 0;
  if (!keepIdentity) current = null;
  unsubscribe?.();
  unsubscribe = null;
  if (store) await clear(store).catch(() => undefined);
}

/** View-as: nothing is written and the stored copy is deleted while it lasts. */
export function setQueryPersistencePaused(next: boolean): void {
  if (next === paused) return;
  paused = next;
  if (next && activeKey) void storage.removeItem(activeKey);
}

/** The shared-device setting. Off wipes the copy at once; on starts keeping again for the signed-in person. */
export async function setKeepScreensOnDevice(on: boolean): Promise<void> {
  try { localStorage.setItem(SETTING_KEY, on ? 'on' : 'off'); } catch { /* applies this session */ }
  window.dispatchEvent(new Event(SETTING_EVENT));
  const who = current;
  if (!on) await stopQueryPersistence({ keepIdentity: true });
  else if (who) await startQueryPersistence(who.qc, who.userId, who.orgId);
}

/** True for a query showing the device copy while its fresh read is in flight. */
export function isRefreshingDeviceCopy(query: Pick<Query, 'state'>): boolean {
  return restoredAt > 0 && query.state.fetchStatus === 'fetching' && query.state.data !== undefined && query.state.dataUpdatedAt < restoredAt;
}
