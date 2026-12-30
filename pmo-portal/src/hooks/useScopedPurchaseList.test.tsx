import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ scopedPage: vi.fn(), scopedRemainder: vi.fn(), scopedRest: vi.fn() }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'user', org_id: 'org' } }) }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { procurement: h } }));
import { useScopedPurchaseList } from './useScopedPurchaseList';
const rows = (start: number, end: number) => Array.from({ length: end - start }, (_, i) => ({ id: `id-${start + i}`, created_at: '2026-01-01T00:00:00Z' }));
const first = { setRevision: 'original', rows: rows(0, 50), total: 52, filteredTotal: 52, needsYouTotal: 0, mayOrder: false, mayReadAllCases: false, totals: [], filteredTotals: [], needsYouTotals: [] };
const wrapper = ({ children }: React.PropsWithChildren) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>;
beforeEach(() => { h.scopedPage.mockReset(); h.scopedRemainder.mockReset(); h.scopedRest.mockReset(); });

describe('scoped purchase list', () => {
  it('exposes the first page before the rest and publishes the full set only when complete', async () => {
    let finish!: (value: ReturnType<typeof rows>) => void;
    h.scopedPage.mockResolvedValueOnce(first).mockReturnValueOnce(new Promise((resolve) => {
      finish = value => resolve({ ...first, rows: value });
    }));
    const { result } = renderHook(() => useScopedPurchaseList(true), { wrapper });
    await waitFor(() => expect(result.current.first?.rows).toHaveLength(50));
    expect(result.current.isPending).toBe(true);
    expect(result.current.data).toBeUndefined();
    await waitFor(() => expect(h.scopedPage).toHaveBeenCalledTimes(2));
    finish(rows(50, 52));
    await waitFor(() => expect(result.current.data).toHaveLength(52));
    expect(result.current.isPending).toBe(false);
  });
  it('surfaces a remainder failure instead of publishing a partial list', async () => {
    h.scopedPage.mockResolvedValueOnce(first).mockRejectedValueOnce(new Error('failed'));
    const { result } = renderHook(() => useScopedPurchaseList(true), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.data).toBeUndefined();
  });
});

it('fetches one requested page at a time and reuses the prefix for whole-set views', async () => {
  const page = (start: number) => ({ ...first, rows: rows(start, Math.min(start + 50, 123)), total: 123, filteredTotal: 123 });
  h.scopedPage.mockResolvedValueOnce(page(0)).mockResolvedValueOnce(page(50)).mockResolvedValueOnce(page(100));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { result, rerender } = renderHook(({ number, whole }) => useScopedPurchaseList(true, number, whole), {
    initialProps: { number: 1, whole: false },
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  await waitFor(() => expect(result.current.loaded).toHaveLength(50));
  expect(h.scopedRemainder).not.toHaveBeenCalled();
  expect(h.scopedPage).toHaveBeenCalledTimes(1);
  rerender({ number: 2, whole: false });
  await waitFor(() => expect(result.current.loaded).toHaveLength(100));
  expect(result.current.data).toBeUndefined();
  expect(h.scopedPage).toHaveBeenLastCalledWith({ cursor: { id: 'id-49', createdAt: '2026-01-01T00:00:00Z' } }, expect.any(AbortSignal));
  rerender({ number: 1, whole: false });
  expect(h.scopedPage).toHaveBeenCalledTimes(2);
  rerender({ number: 1, whole: true });
  await waitFor(() => expect(result.current.data).toHaveLength(123));
  expect(h.scopedPage).toHaveBeenCalledTimes(3);
});

it('rejects a later page with changed rights or duplicate rows', async () => {
  h.scopedPage.mockResolvedValueOnce(first).mockResolvedValueOnce({ ...first, rows: rows(0, 2), mayOrder: true });
  const { result } = renderHook(() => useScopedPurchaseList(true, 2, false), { wrapper });
  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(result.current.data).toBeUndefined();
  expect(result.current.loaded).toBeUndefined();
});

it('starts again at page one, without an error, when a purchase changes between two pages', async () => {
  const newer = { ...first, setRevision: 'replacement' };
  const tail = { ...newer, rows: rows(50, 52) };
  h.scopedPage.mockResolvedValueOnce(first).mockResolvedValueOnce(tail)
    .mockResolvedValueOnce({ ...newer, rows: [{ ...first.rows[0], id: 'replacement' }, ...first.rows.slice(1)] })
    .mockResolvedValueOnce(tail);
  const errors: boolean[] = [];
  const { result } = renderHook(() => { const list = useScopedPurchaseList(true); errors.push(list.isError); return list; }, { wrapper });
  await waitFor(() => expect(result.current.data?.[0].id).toBe('replacement'));
  expect(errors).not.toContain(true);
  expect(h.scopedPage).toHaveBeenNthCalledWith(3, undefined, expect.any(AbortSignal));
  expect(h.scopedPage).toHaveBeenCalledTimes(4);
});

it('says so after two fresh starts when the list keeps changing, and Retry starts at page one', async () => {
  let revision = 0;
  h.scopedPage.mockImplementation((after?: unknown) => Promise.resolve({ ...first, setRevision: `r${++revision}`, rows: after ? rows(50, 52) : first.rows }));
  const { result } = renderHook(() => useScopedPurchaseList(true), { wrapper });
  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(result.current.loaded).toBeUndefined();
  expect(h.scopedPage).toHaveBeenCalledTimes(6);
  h.scopedPage.mockImplementation((after?: unknown) => Promise.resolve({ ...first, rows: after ? rows(50, 52) : first.rows }));
  await result.current.refetch();
  await waitFor(() => expect(result.current.data).toHaveLength(52));
});

it('requests the whole tail once after first paint for a large board', async () => {
  const start = { ...first, total: 1050, filteredTotal: 1050 };
  h.scopedPage.mockResolvedValueOnce(start).mockImplementation(async input => ({
    ...start, rows: rows(50, input.remainder ? 1050 : 100),
  }));
  const { result } = renderHook(() => useScopedPurchaseList(true), { wrapper });
  await waitFor(() => expect(result.current.data).toHaveLength(1050));
  expect(h.scopedPage).toHaveBeenCalledTimes(2);
  expect(h.scopedPage).toHaveBeenLastCalledWith({
    cursor: { id: 'id-49', createdAt: '2026-01-01T00:00:00Z' }, remainder: true,
  }, expect.any(AbortSignal));
});

it('continues from the last row of a bounded whole-set batch', async () => {
  const start = { ...first, total: 1051, filteredTotal: 1051 };
  h.scopedPage.mockResolvedValueOnce(start)
    .mockResolvedValueOnce({ ...start, rows: rows(50, 1050) })
    .mockResolvedValueOnce({ ...start, rows: rows(1050, 1051) });
  const { result } = renderHook(() => useScopedPurchaseList(true), { wrapper });
  await waitFor(() => expect(result.current.data).toHaveLength(1051));
  expect(h.scopedPage).toHaveBeenLastCalledWith({
    cursor: { id: 'id-1049', createdAt: '2026-01-01T00:00:00Z' }, remainder: true,
  }, expect.any(AbortSignal));
});

it('reuses every visible page in a batch when leaving the board mid-request', async () => {
  const start = { ...first, total: 1051, filteredTotal: 1051 };
  let finish!: () => void;
  h.scopedPage.mockResolvedValueOnce(start).mockReturnValueOnce(new Promise(resolve => {
    finish = () => resolve({ ...start, rows: rows(50, 1050) });
  })).mockResolvedValueOnce({ ...start, rows: rows(1050, 1051) });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { result, rerender } = renderHook(({ number, whole }) => useScopedPurchaseList(true, number, whole), {
    initialProps: { number: 1, whole: true },
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  await waitFor(() => expect(h.scopedPage).toHaveBeenCalledTimes(2));
  rerender({ number: 21, whole: false });
  finish();
  await waitFor(() => expect(result.current.loaded).toHaveLength(1050));
  expect(h.scopedPage).toHaveBeenCalledTimes(2);
  rerender({ number: 22, whole: false });
  await waitFor(() => expect(result.current.data).toHaveLength(1051));
});

it('passes each query cancel signal into the scoped page calls', async () => {
  h.scopedPage.mockResolvedValueOnce(first);
  const { result } = renderHook(() => useScopedPurchaseList(true, 1, false), { wrapper });
  await waitFor(() => expect(result.current.first).toEqual(first));
  expect(h.scopedPage).toHaveBeenCalledWith(undefined, expect.any(AbortSignal));
});

it('#2480 reads the rest of a list of three batches or more in one step, from the last loaded row', async () => {
  const start = { ...first, total: 5024, filteredTotal: 5024 };
  h.scopedPage.mockResolvedValueOnce(start);
  h.scopedRest.mockResolvedValueOnce({ ...start, rows: rows(50, 5024) });
  const { result } = renderHook(() => useScopedPurchaseList(true), { wrapper });
  await waitFor(() => expect(result.current.data).toHaveLength(5024));
  expect(result.current.data?.map((row) => row.id)).toEqual(rows(0, 5024).map((row) => row.id));
  expect(h.scopedPage).toHaveBeenCalledTimes(1);
  expect(h.scopedRest).toHaveBeenCalledExactlyOnceWith(start, { id: 'id-49', createdAt: '2026-01-01T00:00:00Z' }, 50, expect.any(AbortSignal));
});

it('#2480 starts again at page one, without an error, when a purchase is added while the rest is read', async () => {
  const start = { ...first, total: 5024, filteredTotal: 5024 };
  const newer = { ...start, setRevision: 'one more', total: 5025, filteredTotal: 5025 };
  h.scopedPage.mockResolvedValueOnce(start).mockResolvedValueOnce({ ...newer, rows: rows(-1, 49) });
  h.scopedRest.mockResolvedValueOnce({ ...newer, rows: rows(50, 1050) }).mockResolvedValueOnce({ ...newer, rows: rows(49, 5024) });
  const errors: boolean[] = [];
  const { result } = renderHook(() => { const list = useScopedPurchaseList(true); errors.push(list.isError); return list; }, { wrapper });
  await waitFor(() => expect(result.current.data).toHaveLength(5025));
  expect(new Set(result.current.data?.map((row) => row.id)).size).toBe(5025);
  expect(errors).not.toContain(true);
});
