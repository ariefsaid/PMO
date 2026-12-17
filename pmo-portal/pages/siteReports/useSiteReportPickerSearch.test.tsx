import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { expect, it, vi } from 'vitest';
import { useSiteReportPickerSearch } from './useSiteReportPickerSearch';

const page = (id: string) => ({ rows: [{ id }], hasMore: false });
function deferredPage() {
  let resolve!: (value: ReturnType<typeof page>) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<ReturnType<typeof page>>((resolvePage, rejectPage) => {
    resolve = resolvePage;
    reject = rejectPage;
  });
  return { promise, resolve, reject };
}

function renderSearch(loadPage: (scope: string, query: string, offset: number) => Promise<ReturnType<typeof page>>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: PropsWithChildren) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return renderHook(
    ({ scope }) => useSiteReportPickerSearch(['test-picker', scope], true, (query, offset) => loadPage(scope, query, offset)),
    { wrapper, initialProps: { scope: 'order-a' } },
  );
}

it('shares one pending retry across repeated activation and resumes error or ready after it settles', async () => {
  const firstRetry = deferredPage();
  const secondRetry = deferredPage();
  const load = vi.fn()
    .mockResolvedValueOnce({ ...page('first-page'), hasMore: true })
    .mockRejectedValueOnce(new Error('next page failed'))
    .mockReturnValueOnce(firstRetry.promise)
    .mockReturnValueOnce(secondRetry.promise);
  const { result } = renderSearch(load);
  act(() => result.current.onOpenChange(true));
  await waitFor(() => expect(result.current.hasMore).toBe(true));
  act(() => result.current.onLoadMore());
  await waitFor(() => expect(result.current.status).toBe('error'));

  const retry = result.current.onRetry;
  act(() => { retry(); retry(); });
  await waitFor(() => expect(result.current.status).toBe('loading'));
  act(() => { result.current.onRetry(); retry(); });
  expect(load).toHaveBeenCalledTimes(3);

  await act(async () => firstRetry.reject(new Error('still offline')));
  await waitFor(() => expect(result.current.status).toBe('error'));
  act(() => result.current.onRetry());
  await waitFor(() => expect(result.current.status).toBe('loading'));
  expect(load).toHaveBeenCalledTimes(4);

  await act(async () => secondRetry.resolve(page('recovered')));
  await waitFor(() => expect(result.current.status).toBe('ready'));
  expect(result.current.rows).toEqual([{ id: 'recovered' }]);
  expect(load.mock.calls).toEqual([
    ['order-a', '', 0], ['order-a', '', 1], ['order-a', '', 0], ['order-a', '', 0],
  ]);
});

it('hides the last query as soon as typing changes and ignores late responses from old queries and scopes', async () => {
  const oldQuery = deferredPage();
  const oldScope = deferredPage();
  const current = deferredPage();
  const load = vi.fn()
    .mockResolvedValueOnce(page('initial'))
    .mockReturnValueOnce(oldQuery.promise)
    .mockReturnValueOnce(oldScope.promise)
    .mockReturnValueOnce(current.promise);
  const { result, rerender } = renderSearch(load);
  act(() => result.current.onOpenChange(true));
  await waitFor(() => expect(result.current.rows).toEqual([{ id: 'initial' }]));

  act(() => result.current.onQueryChange('pipe'));
  expect(result.current.status).toBe('loading');
  expect(result.current.rows).toEqual([]);
  await waitFor(() => expect(load).toHaveBeenLastCalledWith('order-a', 'pipe', 0));
  act(() => result.current.onQueryChange('valve'));
  await waitFor(() => expect(load).toHaveBeenLastCalledWith('order-a', 'valve', 0));

  await act(async () => oldQuery.resolve(page('late-pipe')));
  expect(result.current.status).toBe('loading');
  expect(result.current.rows).toEqual([]);

  rerender({ scope: 'order-b' });
  await waitFor(() => expect(load).toHaveBeenLastCalledWith('order-b', 'valve', 0));
  expect(result.current.rows).toEqual([]);
  await act(async () => current.resolve(page('current-valve')));
  await waitFor(() => expect(result.current.rows).toEqual([{ id: 'current-valve' }]));
  await act(async () => oldScope.resolve(page('late-valve')));
  expect(result.current.status).toBe('ready');
  expect(result.current.rows).toEqual([{ id: 'current-valve' }]);
});
