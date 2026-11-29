import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';

// In-memory IndexedDB stand-in: the module's own logic (keys, gates, wipes) is what is under test.
const db = vi.hoisted(() => {
  (globalThis as { indexedDB?: unknown }).indexedDB = {};
  return new Map<string, unknown>();
});
vi.mock('idb-keyval', () => ({
  createStore: () => 'store',
  get: async (k: string) => db.get(k),
  set: async (k: string, v: unknown) => { db.set(k, v); },
  del: async (k: string) => { db.delete(k); },
  keys: async () => [...db.keys()],
  clear: async () => { db.clear(); },
}));

const memory = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => memory.get(k) ?? null,
  setItem: (k: string, v: string) => { memory.set(k, v); },
  removeItem: (k: string) => { memory.delete(k); },
});
vi.stubGlobal('window', { dispatchEvent: () => true, addEventListener: () => undefined, removeEventListener: () => undefined });

import {
  BUSTER, MAX_AGE_MS, NEVER_KEPT_ROOTS, isRefreshingDeviceCopy, queryIsKeepable, setKeepScreensOnDevice,
  setQueryPersistencePaused, startQueryPersistence, stopQueryPersistence, storageKey, valueIsKeepable,
} from './queryPersistence';
import { HIDE_PRICES_ENABLED_KEY, MAY_SEE_PRICES_KEY } from '@/src/hooks/useHidePrices';
import { MAY_ORDER_PURCHASES_KEY } from '@/src/hooks/approvalsQueryKeys';

const A = 'user-a', B = 'user-b', ORG = 'org-1', ORG2 = 'org-2';
const client = () => new QueryClient({ defaultOptions: { queries: { gcTime: MAX_AGE_MS } } });
const stored = (user: string, org: string) => db.get(storageKey(user, org)) as { clientState: { queries: Array<{ queryKey: unknown[] }> } } | undefined;
const keysStored = (user: string, org: string) => stored(user, org)?.clientState.queries.map((q) => q.queryKey[0]) ?? [];
/** Let the 2 s write throttle fire. */
const flush = () => vi.advanceTimersByTimeAsync(2500);

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] }); db.clear(); memory.clear(); });
afterEach(async () => { await stopQueryPersistence(); setQueryPersistencePaused(false); vi.useRealTimers(); });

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
    ({ queryKey, meta: extra.meta, state: { status: extra.status ?? 'success', data } }) as never;

  it('AC-PQC-006 the opt-out roots name the shipped access-answer keys', () => {
    expect(NEVER_KEPT_ROOTS).toEqual(expect.arrayContaining([MAY_SEE_PRICES_KEY, HIDE_PRICES_ENABLED_KEY, MAY_ORDER_PURCHASES_KEY]));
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
