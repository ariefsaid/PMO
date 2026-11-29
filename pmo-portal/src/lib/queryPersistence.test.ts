import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';

// In-memory IndexedDB stand-in: the module's own logic (keys, gates, wipes) is what is under test.
const { db, reads } = vi.hoisted(() => {
  (globalThis as { indexedDB?: unknown }).indexedDB = {};
  // A read can be held after it has taken its value, to open the window between reading a copy and restoring it.
  return { db: new Map<string, unknown>(), reads: { hold: null as Promise<void> | null, started: 0 } };
});
vi.mock('idb-keyval', () => ({
  createStore: () => 'store',
  get: async (k: string) => { const v = db.get(k); reads.started += 1; if (reads.hold) await reads.hold; return v; },
  set: async (k: string, v: unknown) => { db.set(k, v); },
  del: async (k: string) => { db.delete(k); },
  keys: async () => [...db.keys()],
  clear: async () => { db.clear(); },
}));

// Browser globals the module reads at load (the cross-tab listener) and at call time.
const { memory, storageListeners } = vi.hoisted(() => {
  const memory = new Map<string, string>();
  const storageListeners: Array<(e: { key: string; newValue: string | null }) => void> = [];
  const g = globalThis as Record<string, unknown>;
  g.localStorage = {
    getItem: (k: string) => memory.get(k) ?? null,
    setItem: (k: string, v: string) => { memory.set(k, v); },
    removeItem: (k: string) => { memory.delete(k); },
  };
  g.window = {
    dispatchEvent: () => true,
    addEventListener: (type: string, fn: never) => { if (type === 'storage') storageListeners.push(fn); },
    removeEventListener: () => undefined,
  };
  return { memory, storageListeners };
});

import {
  BUSTER, MAX_AGE_MS, NEVER_KEPT_ROOTS, isRefreshingDeviceCopy, queryIsKeepable, retireRestoredPrices, setKeepScreensOnDevice,
  setQueryPersistencePaused, startQueryPersistence, stopQueryPersistence, storageKey, valueIsKeepable,
} from './queryPersistence';
import { setPricesHidden } from './priceReadPath';
import { orgFeatureQueryKey } from '@/src/hooks/useOrgFeatures';
import { HIDE_PRICES_ENABLED_KEY, MAY_SEE_PRICES_KEY } from '@/src/hooks/useHidePrices';
import { MAY_ORDER_PURCHASES_KEY } from '@/src/hooks/approvalsQueryKeys';

const A = 'user-a', B = 'user-b', ORG = 'org-1', ORG2 = 'org-2';
const client = () => new QueryClient({ defaultOptions: { queries: { gcTime: MAX_AGE_MS } } });
const stored = (user: string, org: string) => db.get(storageKey(user, org)) as { clientState: { queries: Array<{ queryKey: unknown[] }> } } | undefined;
const keysStored = (user: string, org: string) => stored(user, org)?.clientState.queries.map((q) => q.queryKey[0]) ?? [];
/** Let the 2 s write throttle fire. */
const flush = () => vi.advanceTimersByTimeAsync(2500);

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] }); db.clear(); memory.clear(); });
afterEach(async () => { await stopQueryPersistence(); setQueryPersistencePaused(false); setPricesHidden(true, false); vi.useRealTimers(); });

describe('device copy: key scoping', () => {
  it('AC-PQC-003 keeps the copy under the signed-in person and organisation, and restores it for that pair only', async () => {
    const qc = client();
    await startQueryPersistence(qc, A, ORG);
    qc.setQueryData(['projects', ORG], [{ id: 'p1', name: 'A project' }]);
    await flush();
    expect([...db.keys()]).toEqual([storageKey(A, ORG)]);
    expect(keysStored(A, ORG)).toEqual(['projects']);
  });

  it('AC-PQC-003 reopening as the same person restores; another person or organisation gets nothing and the old copy is deleted', async () => {
    const first = client();
    await startQueryPersistence(first, A, ORG);
    first.setQueryData(['projects', ORG], [{ id: 'p1' }]);
    await flush();
    const copy = db.get(storageKey(A, ORG));

    const same = client();
    // A reload: nothing in memory, module state reset by the reload; the stored copy is all that is left.
    await stopQueryPersistence();
    db.set(storageKey(A, ORG), copy);
    await startQueryPersistence(same, A, ORG);
    expect(same.getQueryData(['projects', ORG])).toEqual([{ id: 'p1' }]);
    // Restored, but read fresh once when its screen mounts, even inside the usual fresh window.
    expect(same.getQueryState(['projects', ORG])?.isInvalidated).toBe(true);

    await stopQueryPersistence({ keepIdentity: true });
    db.set(storageKey(A, ORG), copy);
    const other = client();
    await startQueryPersistence(other, B, ORG);
    expect(other.getQueryData(['projects', ORG])).toBeUndefined();
    expect(db.has(storageKey(A, ORG))).toBe(false);

    await stopQueryPersistence({ keepIdentity: true });
    db.set(storageKey(A, ORG), copy);
    const otherOrg = client();
    await startQueryPersistence(otherOrg, A, ORG2);
    expect(otherOrg.getQueryData(['projects', ORG])).toBeUndefined();
    expect(db.has(storageKey(A, ORG))).toBe(false);
  });
});

describe('device copy: wipes', () => {
  it('AC-PQC-004 sign-out (stop) deletes every copy, and a write already queued for the old person never lands', async () => {
    const qc = client();
    await startQueryPersistence(qc, A, ORG);
    qc.setQueryData(['projects', ORG], [{ id: 'p1' }]);
    await flush();
    qc.setQueryData(['tasks', ORG], [{ id: 't1' }]); // queued behind the throttle
    await stopQueryPersistence();
    await flush();
    expect(db.size).toBe(0);
  });

  it('AC-PQC-005 a new build (different buster) discards the copy', async () => {
    db.set(storageKey(A, ORG), { timestamp: Date.now(), buster: 'older-build', clientState: { queries: [{ queryKey: ['projects'], queryHash: '["projects"]', state: { data: [1], status: 'success', dataUpdatedAt: Date.now() } }], mutations: [] } });
    const qc = client();
    await startQueryPersistence(qc, A, ORG);
    expect(qc.getQueryData(['projects'])).toBeUndefined();
    expect(db.has(storageKey(A, ORG))).toBe(false);
  });

  it('AC-PQC-005 a copy older than 24 hours is discarded', async () => {
    db.set(storageKey(A, ORG), { timestamp: Date.now() - MAX_AGE_MS - 1, buster: BUSTER, clientState: { queries: [{ queryKey: ['projects'], queryHash: '["projects"]', state: { data: [1], status: 'success', dataUpdatedAt: Date.now() } }], mutations: [] } });
    const qc = client();
    await startQueryPersistence(qc, A, ORG);
    expect(qc.getQueryData(['projects'])).toBeUndefined();
    expect(db.has(storageKey(A, ORG))).toBe(false);
  });

  it('AC-PQC-008 the shared-device setting off deletes the copy and stops writing; on resumes for the signed-in person', async () => {
    const qc = client();
    await startQueryPersistence(qc, A, ORG);
    qc.setQueryData(['projects', ORG], [{ id: 'p1' }]);
    await flush();
    await setKeepScreensOnDevice(false);
    expect(db.size).toBe(0);
    qc.setQueryData(['tasks', ORG], [{ id: 't1' }]);
    await flush();
    expect(db.size).toBe(0);
    await setKeepScreensOnDevice(true);
    qc.setQueryData(['tasks', ORG], [{ id: 't2' }]);
    await flush();
    expect(keysStored(A, ORG).sort()).toEqual(['projects', 'tasks']);
  });

  it('AC-PQC-008 view-as deletes the copy and writes nothing while it lasts', async () => {
    const qc = client();
    await startQueryPersistence(qc, A, ORG);
    qc.setQueryData(['projects', ORG], [{ id: 'p1' }]);
    await flush();
    setQueryPersistencePaused(true);
    await flush();
    expect(db.size).toBe(0);
    qc.setQueryData(['tasks', ORG], [{ id: 't1' }]);
    await flush();
    expect(db.size).toBe(0);
  });
});

describe('device copy: corrupted storage', () => {
  it.each([
    ['not a stored client', 'garbage'],
    ['a client with no timestamp', { buster: BUSTER, clientState: {} }],
    ['a client whose state is broken', { timestamp: Date.now(), buster: BUSTER, clientState: { queries: 42 } }],
  ])('AC-PQC-007 %s is dropped silently and the app runs from the network', async (_label, value) => {
    db.set(storageKey(A, ORG), value);
    const qc = client();
    await expect(startQueryPersistence(qc, A, ORG)).resolves.toBeUndefined();
    expect(qc.getQueryCache().getAll()).toHaveLength(0);
    expect(db.has(storageKey(A, ORG))).toBe(false);
    // And keeps working afterwards.
    qc.setQueryData(['projects', ORG], [{ id: 'p1' }]);
    await flush();
    expect(keysStored(A, ORG)).toEqual(['projects']);
  });

  it('AC-PQC-007 a write the browser refuses (quota) drops the copy instead of failing', async () => {
    const qc = client();
    await startQueryPersistence(qc, A, ORG);
    qc.setQueryData(['projects', ORG], [{ id: 'p1' }]);
    await flush();
    const real = db.set.bind(db);
    db.set = () => { throw new DOMException('full', 'QuotaExceededError'); };
    qc.setQueryData(['tasks', ORG], [{ id: 't1' }]);
    await flush();
    db.set = real;
    expect(db.has(storageKey(A, ORG))).toBe(false);
  });
});

describe('device copy: what is never kept', () => {
  const q = (queryKey: unknown[], data: unknown = [{ id: 1 }], extra: { status?: string; meta?: Record<string, unknown> } = {}) =>
    ({ queryKey, meta: extra.meta, state: { status: extra.status ?? 'success', data, dataUpdatedAt: Date.now() } }) as never;

  it('AC-PQC-006 the opt-out roots name the shipped access-answer keys', () => {
    expect(NEVER_KEPT_ROOTS).toEqual(expect.arrayContaining([MAY_SEE_PRICES_KEY, HIDE_PRICES_ENABLED_KEY, MAY_ORDER_PURCHASES_KEY, orgFeatureQueryKey('o')[0], 'money-projects', 'odoo', 'usage']));
  });

  it.each(NEVER_KEPT_ROOTS.map((r) => [r]))('AC-PQC-006 root %s is never kept', (root) => {
    expect(queryIsKeepable(q([root, ORG]))).toBe(false);
  });

  it.each([['m365-connection'], ['agent-run-stats'], ['assistant-thread']])('AC-PQC-006 prefix-matched root %s is never kept', (root) => {
    expect(queryIsKeepable(q([root]))).toBe(false);
  });

  it('AC-PQC-006 a query that marks itself sensitive, a failed or pending read are never kept; an ordinary result is', () => {
    expect(queryIsKeepable(q(['projects'], [1], { meta: { persist: false } }))).toBe(false);
    expect(queryIsKeepable(q(['projects'], undefined, { status: 'error' }))).toBe(false);
    expect(queryIsKeepable(q(['projects'], undefined, { status: 'pending' }))).toBe(false);
    expect(queryIsKeepable(q(['projects'], [{ id: 1, name: 'Tower', when: new Date(0) }]))).toBe(true);
  });

  it('AC-PQC-006 file bodies and signed links anywhere in the data are never kept', () => {
    expect(valueIsKeepable(new Blob(['x']))).toBe(false);
    expect(valueIsKeepable({ rows: [{ file: new Uint8Array(2) }] })).toBe(false);
    expect(valueIsKeepable([{ url: 'https://x.supabase.co/storage/v1/object/sign/docs/a.pdf?token=abc' }])).toBe(false);
    expect(valueIsKeepable({ link: 'https://tenant.sharepoint.com/a.docx?tempauth=xyz' })).toBe(false);
    expect(valueIsKeepable(new Map([['a', 'https://x/y?access_token=1']]))).toBe(false);
    expect(valueIsKeepable({ url: 'https://x.supabase.co/storage/v1/object/public/logo.png', note: 'tokens are fine as words' })).toBe(true);
  });

  it('AC-PQC-006 mutations are never written', async () => {
    const qc = client();
    await startQueryPersistence(qc, A, ORG);
    await qc.getMutationCache().build(qc, { mutationFn: async () => 'ok' }).execute({ amount: 1 });
    qc.setQueryData(['projects', ORG], [{ id: 'p1' }]);
    await flush();
    expect((db.get(storageKey(A, ORG)) as { clientState: { mutations: unknown[] } }).clientState.mutations).toEqual([]);
  });
});

describe('device copy: refreshing state', () => {
  it('FR-PQC-009 marks a restored query while its fresh read is in flight, and not once fresh data arrives', async () => {
    const qc = client();
    await startQueryPersistence(qc, A, ORG);
    qc.setQueryData(['projects', ORG], [{ id: 'p1' }]);
    await flush();
    const copy = db.get(storageKey(A, ORG));
    await stopQueryPersistence();
    db.set(storageKey(A, ORG), copy);
    vi.advanceTimersByTime(10);

    const reopened = client();
    await startQueryPersistence(reopened, A, ORG);
    vi.advanceTimersByTime(10);
    let release!: (v: unknown) => void;
    const fetching = reopened.fetchQuery({ queryKey: ['projects', ORG], queryFn: () => new Promise((r) => { release = r; }), staleTime: 0 });
    const query = reopened.getQueryCache().find({ queryKey: ['projects', ORG] })!;
    expect(isRefreshingDeviceCopy(query)).toBe(true);
    release([{ id: 'p1', fresh: true }]);
    await fetching;
    expect(isRefreshingDeviceCopy(query)).toBe(false);
  });
});

/** A copy as the store holds it, written `age` ms ago with one result of its own age. */
const copyWith = (queryKey: unknown[], data: unknown, { age = 0, resultAge = age, pricesHidden }: { age?: number; resultAge?: number; pricesHidden?: boolean } = {}) => ({
  timestamp: Date.now() - age, buster: BUSTER, pricesHidden,
  clientState: { mutations: [], queries: [{ queryKey, queryHash: JSON.stringify(queryKey), state: { data, status: 'success', dataUpdatedAt: Date.now() - resultAge } }] },
});

describe('device copy: scope follows role and access', () => {
  it('AC-PQC-003 a copy written under another role is not restored and is deleted', async () => {
    db.set(storageKey(A, ORG, 'Finance', 'finance'), copyWith(['projects', ORG], [{ id: 'p1' }]));
    const qc = client();
    await startQueryPersistence(qc, A, ORG, 'Project Manager', 'project_manager');
    expect(qc.getQueryData(['projects', ORG])).toBeUndefined();
    expect(db.has(storageKey(A, ORG, 'Finance', 'finance'))).toBe(false);
  });

  it('AC-PQC-003 a role change inside a session drops what the old role read', async () => {
    const qc = client();
    await startQueryPersistence(qc, A, ORG, 'Finance');
    qc.setQueryData(['projects', ORG], [{ id: 'p1' }]);
    await startQueryPersistence(qc, A, ORG, 'Project Manager');
    expect(qc.getQueryData(['projects', ORG])).toBeUndefined();
  });

  it('AC-PQC-010 a restored result whose fresh read fails is dropped, not left on screen', async () => {
    db.set(storageKey(A, ORG), copyWith(['projects', ORG], [{ id: 'p1' }], { age: 60_000 }));
    const qc = client();
    await startQueryPersistence(qc, A, ORG);
    expect(qc.getQueryData(['projects', ORG])).toEqual([{ id: 'p1' }]);
    await qc.fetchQuery({ queryKey: ['projects', ORG], queryFn: () => Promise.reject(new Error('refused')), staleTime: 0 }).catch(() => undefined);
    await vi.advanceTimersByTimeAsync(0);
    expect(qc.getQueryData(['projects', ORG])).toBeUndefined();
  });

  it('AC-PQC-011 prices hidden now but not when the copy was written: every restored result is dropped', async () => {
    db.set(storageKey(A, ORG), copyWith(['procurements', ORG], [{ id: 'po', total: 900 }], { age: 60_000, pricesHidden: false }));
    const qc = client();
    await startQueryPersistence(qc, A, ORG);
    vi.advanceTimersByTime(10);
    qc.setQueryData(['fresh'], 1);
    retireRestoredPrices(qc, true);
    expect(qc.getQueryData(['procurements', ORG])).toBeUndefined();
    expect(qc.getQueryData(['fresh'])).toBe(1);
  });

  it('AC-PQC-011 a copy written while prices were already hidden, or prices still visible, is kept', async () => {
    db.set(storageKey(A, ORG), copyWith(['procurements', ORG], [{ id: 'po' }], { age: 60_000, pricesHidden: true }));
    const qc = client();
    await startQueryPersistence(qc, A, ORG);
    retireRestoredPrices(qc, true);
    retireRestoredPrices(qc, false);
    expect(qc.getQueryData(['procurements', ORG])).toEqual([{ id: 'po' }]);
  });

  it('AC-PQC-011 the copy records whether prices were hidden when it was written', async () => {
    const qc = client();
    setPricesHidden(false);
    await startQueryPersistence(qc, A, ORG);
    qc.setQueryData(['procurements', ORG], [{ id: 'po' }]);
    await flush();
    expect((db.get(storageKey(A, ORG)) as { pricesHidden: boolean }).pricesHidden).toBe(false);
  });
});

describe('device copy: the setting across tabs', () => {
  it('AC-PQC-008 turned off in another tab: this tab deletes the copy and writes nothing more', async () => {
    const qc = client();
    await startQueryPersistence(qc, A, ORG);
    qc.setQueryData(['projects', ORG], [{ id: 'p1' }]);
    await flush();
    memory.set('keep-screens', 'off');
    qc.setQueryData(['tasks', ORG], [{ id: 't1' }]);
    await flush();
    expect(keysStored(A, ORG)).toEqual(['projects']); // the write is refused even before the event arrives
    storageListeners.forEach((fn) => fn({ key: 'keep-screens', newValue: 'off' }));
    await flush();
    expect(db.size).toBe(0);
  });
});

describe('device copy: age and what a copy may hold when read back', () => {
  it('AC-PQC-005 a result older than 24 h is not written, however recently the copy was saved', () => {
    const state = (age: number) => ({ queryKey: ['projects'], meta: undefined, state: { status: 'success', data: [1], dataUpdatedAt: Date.now() - age } }) as never;
    expect(queryIsKeepable(state(MAX_AGE_MS - 1000))).toBe(true);
    expect(queryIsKeepable(state(MAX_AGE_MS + 1000))).toBe(false);
  });

  it('AC-PQC-005 a fresh copy holding a result older than 24 h restores without it', async () => {
    db.set(storageKey(A, ORG), copyWith(['payroll', ORG], [{ pay: 1 }], { age: 1000, resultAge: MAX_AGE_MS + 1000 }));
    const qc = client();
    await startQueryPersistence(qc, A, ORG);
    expect(qc.getQueryData(['payroll', ORG])).toBeUndefined();
  });

  it('AC-PQC-006 a copy holding a never-kept result restores without it', async () => {
    db.set(storageKey(A, ORG), copyWith([MAY_SEE_PRICES_KEY, ORG, A], true));
    const qc = client();
    await startQueryPersistence(qc, A, ORG);
    expect(qc.getQueryData([MAY_SEE_PRICES_KEY, ORG, A])).toBeUndefined();
  });

  it('AC-PQC-006 secret-named fields, bare tokens and encoded signed links are never kept', () => {
    expect(valueIsKeepable({ token: 'abc' })).toBe(false);
    expect(valueIsKeepable({ config: { api_key: 'k' } })).toBe(false);
    expect(valueIsKeepable({ note: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig' })).toBe(false);
    expect(valueIsKeepable({ url: 'https://x/y?a=1%26token%3Dabc' })).toBe(false);
    expect(valueIsKeepable({ url: 'https://storage.googleapis.com/b/o?X-Goog-Signature=1' })).toBe(false);
    expect(valueIsKeepable({ name: 'Tower 100%', tokens_used: 3 })).toBe(true);
  });
});

describe('device copy: view-as, races and offline', () => {
  it('AC-PQC-008 what was read during a view-as preview is read again afterwards, not saved', async () => {
    const qc = client();
    await startQueryPersistence(qc, A, ORG);
    qc.setQueryData(['before'], 1);
    vi.advanceTimersByTime(10);
    setQueryPersistencePaused(true);
    vi.advanceTimersByTime(10);
    qc.setQueryData(['during'], 2);
    setQueryPersistencePaused(false);
    expect(qc.getQueryData(['during'])).toBeUndefined();
    expect(qc.getQueryData(['before'])).toBe(1);
  });

  it('AC-PQC-004 a restore that finishes after a switch to another person never lands', async () => {
    db.set(storageKey(A, ORG), copyWith(['projects', ORG], [{ id: 'a-only' }]));
    const qc = client();
    const seen: unknown[] = [];
    qc.getQueryCache().subscribe((e) => { if (e.type === 'added') seen.push(e.query.queryKey); });
    let release!: () => void;
    reads.hold = new Promise((r) => { release = r; });
    reads.started = 0;
    const first = startQueryPersistence(qc, A, ORG);
    await vi.waitFor(() => expect(reads.started).toBe(1)); // A's copy has been read, not yet restored
    void stopQueryPersistence();
    const second = startQueryPersistence(qc, B, ORG);
    release();
    reads.hold = null;
    await Promise.all([first, second]);
    expect(qc.getQueryData(['projects', ORG])).toBeUndefined();
    // Not even for a moment: the old person's results never enter the cache that screens observe.
    expect(seen).toEqual([]);
  });

  it('FR-PQC-009 restored data waiting for the network (offline) also shows as refreshing', async () => {
    await startQueryPersistence(client(), A, ORG);
    vi.advanceTimersByTime(10);
    const restored = (fetchStatus: string) => ({ state: { fetchStatus, data: [1], dataUpdatedAt: 1 } }) as never;
    expect(isRefreshingDeviceCopy(restored('paused'))).toBe(true);
    expect(isRefreshingDeviceCopy(restored('idle'))).toBe(false);
  });
});
