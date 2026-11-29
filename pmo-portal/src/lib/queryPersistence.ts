import type { Query, QueryCacheNotifyEvent, QueryClient } from '@tanstack/react-query';
import { persistQueryClientRestore, persistQueryClientSubscribe, type PersistedClient } from '@tanstack/react-query-persist-client';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { clear, createStore, del, get, keys, set } from 'idb-keyval';
import { arePricesHidden } from './priceReadPath';

/**
 * Keeps the last screens a signed-in person was shown on this device (#3021, ADR-0129, spec persisted-query-cache).
 * One IndexedDB copy per person, organisation and role; only query results the server already returned under that
 * person's own RLS, each younger than 24 h. Wiped on sign-out, session end, a person, organisation or role change,
 * a new build, and when the device setting is off (in any tab). Corrupted or refused (quota) storage is dropped
 * without a message.
 */

export const MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const BUSTER = `${__APP_VERSION__}+${__BUILD_TIME__}`;
const SETTING_KEY = 'keep-screens';
const SETTING_EVENT = 'keepscreenschange';

/**
 * Never written to the device. Roots are the first query-key element.
 * - Access answers are always asked fresh, so a copy on disk never decides what a person may see: price visibility,
 *   who may order, view-as eligibility, the projects whose money a person may see, the organisation's features.
 * - Credentials: a sign-in link and signed file URLs (the value scan below also catches any signed URL).
 * - Operator answers and usage totals can cross organisations; integration, ERP (Odoo) and Microsoft 365
 *   connections are connection settings.
 * - The assistant's chat and runs.
 * A query can also opt out on its own with `meta: { persist: false }`.
 */
export const NEVER_KEPT_ROOTS: readonly string[] = [
  'may-see-prices',
  'org-hide-prices-enabled',
  'may-order-purchases',
  'org-lifecycle-state',
  'money-projects',
  'orgFeatures',
  'operator',
  'usage',
  'field-login-link',
  'stock-handover-photo',
  'integrations',
  'odoo',
];
export const NEVER_KEPT_PREFIXES: readonly string[] = ['m365-', 'agent', 'assistant'];

const SIGNED_URL = /\/object\/sign\/|[?&#](?:access_)?token=|[?&](?:tempauth|sig|signature|x-amz-signature|x-goog-signature)=/i;
const JWT = /^eyJ[\w-]+\.[\w-]+\./;
const SECRET_FIELD = /^(?:access_|refresh_)?token$|secret|password|api_?key/i;
const verdicts = new WeakMap<object, boolean>();

function stringIsKeepable(text: string): boolean {
  if (SIGNED_URL.test(text) || JWT.test(text)) return false;
  if (!text.includes('%')) return true;
  try { return !SIGNED_URL.test(decodeURIComponent(text)); } catch { return true; }
}

/** False for anything holding a file body, a signed link, a token or a secret-named field. Memoised per data object. */
export function valueIsKeepable(value: unknown, depth = 0): boolean {
  if (typeof value === 'string') return stringIsKeepable(value);
  if (typeof value === 'function' || typeof value === 'symbol') return false;
  if (value === null || typeof value !== 'object') return true;
  if ((typeof Blob !== 'undefined' && value instanceof Blob) || value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return false;
  const known = verdicts.get(value);
  if (known !== undefined) return known;
  const plain = !(value instanceof Map || value instanceof Set || Array.isArray(value));
  const children = value instanceof Map ? [...value.keys(), ...value.values()]
    : value instanceof Set || Array.isArray(value) ? [...value]
      : Object.values(value);
  const fields = value instanceof Map ? [...value.keys()].filter((k): k is string => typeof k === 'string') : plain ? Object.keys(value) : [];
  // ponytail: depth cap 12; real query data is shallow, deeper is simply not kept.
  const ok = depth < 12 && !fields.some((f) => SECRET_FIELD.test(f)) && children.every((child) => valueIsKeepable(child, depth + 1));
  verdicts.set(value, ok);
  return ok;
}

/** Also applied to what a copy holds when it is read back, so a planted or older copy restores only what could be written. */
export function queryIsKeepable(query: Pick<Query, 'queryKey' | 'state' | 'meta'>): boolean {
  if (query.state.status !== 'success' || query.meta?.persist === false) return false;
  // Each result's own age: a read the person has not repeated in 24 h leaves the device, however often the app opens.
  if (!(Date.now() - query.state.dataUpdatedAt < MAX_AGE_MS)) return false;
  const root = String(query.queryKey[0]);
  if (NEVER_KEPT_ROOTS.includes(root) || NEVER_KEPT_PREFIXES.some((p) => root.startsWith(p))) return false;
  return valueIsKeepable(query.state.data);
}

export function keepScreensOnDevice(): boolean {
  try { return localStorage.getItem(SETTING_KEY) !== 'off'; } catch { return false; }
}

export const KEEP_SCREENS_EVENT = SETTING_EVENT;

/** Person, organisation and role: a role change starts a new copy, and starting one deletes every other. */
export function storageKey(userId: string, orgId: string, role: string | null = null, builtInRole: string | null = null): string {
  return `${userId}:${orgId}:${role ?? ''}:${builtInRole ?? ''}`;
}

interface Scope { qc: QueryClient; userId: string; orgId: string; role: string | null; builtInRole: string | null }

// IndexedDB keeps Dates, Maps and Sets as they are (structured clone), so a restored screen gets the same shapes.
const store = typeof indexedDB === 'undefined' ? null : createStore('pmo-screens', 'v1');
let activeKey: string | null = null;
let paused = false;
let unsubscribe: (() => void) | null = null;
let pausedAt = 0;
let restoredAt = 0;
// Whether prices were hidden from this person when the restored copy was written (null: nothing restored).
let restoredPricesHidden: boolean | null = null;
// Every start and stop moves it on, so a restore or subscription from an earlier start never lands.
let generation = 0;
let current: Scope | null = null;

/** Writes go only to the active person's key, never while paused (view-as), after a wipe, or with the setting off in any tab. */
const storage = {
  getItem: async (key: string) => (store && key === activeKey ? ((await get(key, store)) as string | undefined) ?? null : null),
  setItem: async (key: string, value: string) => {
    if (!store || key !== activeKey || paused || !keepScreensOnDevice()) return;
    try { await set(key, value, store); } catch { await del(key, store).catch(() => undefined); }
  },
  removeItem: async (key: string) => { if (store) await del(key, store).catch(() => undefined); },
};

type StoredClient = PersistedClient & { pricesHidden?: boolean };

/** Read back through the same rules as writing; anything not shaped like a copy throws and is deleted. */
function readBack(stored: unknown): PersistedClient {
  const client = stored as StoredClient;
  const queries = client?.clientState?.queries;
  if (!Array.isArray(queries)) throw new Error('unreadable device copy');
  restoredPricesHidden = client.pricesHidden ?? false;
  return { ...client, clientState: { queries: queries.filter((q) => queryIsKeepable(q as never)), mutations: [] } };
}

function options(qc: QueryClient, key: string, gen: number) {
  const persister = createAsyncStoragePersister({
    storage,
    key,
    throttleTime: 2000,
    serialize: (client) => ({ ...client, pricesHidden: arePricesHidden() }) as unknown as string,
    deserialize: (stored) => (gen === generation && key === activeKey ? readBack(stored) : undefined) as unknown as PersistedClient,
  });
  return {
    queryClient: qc,
    persister,
    buster: BUSTER,
    maxAge: MAX_AGE_MS,
    dehydrateOptions: { shouldDehydrateQuery: queryIsKeepable, shouldDehydrateMutation: () => false },
  };
}

/** A restored result whose fresh read fails (refused, or any error) is dropped, so it never stays on screen. */
function dropRefusedRestore(qc: QueryClient) {
  return (event: QueryCacheNotifyEvent) => {
    if (event.type !== 'updated' || event.action.type !== 'error') return;
    const { state, queryKey } = event.query;
    if (state.data !== undefined && state.dataUpdatedAt < restoredAt) void qc.resetQueries({ queryKey, exact: true });
  };
}

/**
 * Restore this person's copy into the cache, then keep it up to date. Call once the profile (person, organisation
 * and role) is known and before the screens mount. Idempotent for the same scope.
 */
export async function startQueryPersistence(
  qc: QueryClient, userId: string, orgId: string, role: string | null = null, builtInRole: string | null = null,
): Promise<void> {
  current = { qc, userId, orgId, role, builtInRole };
  const key = storageKey(userId, orgId, role, builtInRole);
  if (activeKey === key) return;
  const scopeChanged = activeKey !== null;
  const gen = ++generation;
  unsubscribe?.();
  unsubscribe = null;
  restoredAt = 0;
  restoredPricesHidden = null;
  activeKey = null;
  // A role change inside a session: what the old role read is not carried into the new copy.
  if (scopeChanged) qc.clear();
  if (!store || !keepScreensOnDevice()) return stopQueryPersistence({ keepIdentity: true });
  activeKey = key;
  const opts = options(qc, key, gen);
  try {
    // Only one person's copy is ever on the device.
    const others = (await keys(store)).filter((k) => k !== key);
    if (others.length) await Promise.all(others.map((k) => del(k, store)));
    // Restore drops an expired, busted or unreadable copy itself; anything it throws is ignored here.
    await persistQueryClientRestore(opts).catch(() => storage.removeItem(key));
  } catch { /* IndexedDB unavailable: run from the network. */ }
  if (gen !== generation) {
    // Another start or a wipe happened while reading: drop whatever was restored if the scope is no longer this one.
    if (activeKey !== key) qc.clear();
    return;
  }
  restoredAt = Date.now();
  // A device copy is from an earlier session, however recent: every screen reads it fresh once when it mounts.
  void qc.invalidateQueries({ refetchType: 'none' });
  const stopSaving = persistQueryClientSubscribe(opts);
  const stopWatching = qc.getQueryCache().subscribe(dropRefusedRestore(qc));
  unsubscribe = () => { stopSaving(); stopWatching(); };
}

/** Stop writing and delete every copy on this device. */
export async function stopQueryPersistence({ keepIdentity = false } = {}): Promise<void> {
  generation += 1;
  activeKey = null;
  restoredAt = 0;
  restoredPricesHidden = null;
  if (!keepIdentity) current = null;
  unsubscribe?.();
  unsubscribe = null;
  if (store) await clear(store).catch(() => undefined);
}

/** View-as: nothing is written and the stored copy is deleted while it lasts; what was read during it is read again after. */
export function setQueryPersistencePaused(next: boolean): void {
  if (next === paused) return;
  paused = next;
  if (next) {
    pausedAt = Date.now();
    if (activeKey) void storage.removeItem(activeKey);
    return;
  }
  const since = pausedAt;
  void current?.qc.resetQueries({ predicate: (q) => q.state.dataUpdatedAt >= since });
}

/**
 * Call with the first confirmed price answer. If prices are hidden from this person now but were not when the restored
 * copy was written, every restored result is dropped and read again, so no restored price is drawn.
 */
export function retireRestoredPrices(qc: QueryClient, hiddenNow: boolean): void {
  if (!hiddenNow || restoredAt === 0 || restoredPricesHidden !== false) return;
  restoredPricesHidden = true;
  const before = restoredAt;
  void qc.resetQueries({ predicate: (q) => q.state.dataUpdatedAt > 0 && q.state.dataUpdatedAt < before });
}

/** The shared-device setting. Off wipes the copy at once; on starts keeping again for the signed-in person. */
export async function setKeepScreensOnDevice(on: boolean): Promise<void> {
  try { localStorage.setItem(SETTING_KEY, on ? 'on' : 'off'); } catch { /* applies this session */ }
  window.dispatchEvent(new Event(SETTING_EVENT));
  await applySetting(on);
}

async function applySetting(on: boolean): Promise<void> {
  const who = current;
  if (!on) await stopQueryPersistence({ keepIdentity: true });
  else if (who) await startQueryPersistence(who.qc, who.userId, who.orgId, who.role, who.builtInRole);
}

// The setting changed in another tab: follow it here too.
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', (event: StorageEvent) => {
    if (event.key === SETTING_KEY) void applySetting(event.newValue !== 'off');
  });
}

/** True for a query showing the device copy while its fresh read is in flight or waiting for the network (offline). */
export function isRefreshingDeviceCopy(query: Pick<Query, 'state'>): boolean {
  return restoredAt > 0 && query.state.fetchStatus !== 'idle' && query.state.data !== undefined && query.state.dataUpdatedAt < restoredAt;
}
