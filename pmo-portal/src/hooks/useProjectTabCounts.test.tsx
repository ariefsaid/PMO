import type { ReactNode } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const h = vi.hoisted(() => ({ tabCounts: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { projectTabs: { counts: h.tabCounts } } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1' } }) }));
import { useProjectTabCounts } from './useProjectTabCounts';

const setup = (inScope: boolean, scope?: string[]) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 45_000 } } });
  if (scope) client.setQueryData(['money-projects', 'u1'], scope);
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { client, open: () => renderHook(({ mine }) => useProjectTabCounts('p1', mine), { wrapper, initialProps: { mine: inScope } }) };
};
beforeEach(() => { h.tabCounts.mockReset().mockResolvedValue({ tasks: 3 }); });

it('#2133 asks for purchases only when the person has the Procurement tab', async () => {
  const mine = setup(true).open();
  await waitFor(() => expect(mine.result.current).toEqual({ tasks: 3 }));
  setup(false, ['p2']).open();
  await waitFor(() => expect(h.tabCounts.mock.calls).toEqual([['p1', true], ['p1', false]]));
});

it('#2133 waits for the money scope, so a stand-in manager sends one read and not two', async () => {
  const { client, open } = setup(false);
  const view = open();
  expect(h.tabCounts).not.toHaveBeenCalled();
  client.setQueryData(['money-projects', 'u1'], ['p1']);
  view.rerender({ mine: true });
  await waitFor(() => expect(view.result.current).toEqual({ tasks: 3 }));
  expect(h.tabCounts.mock.calls).toEqual([['p1', true]]);
});

it('#2133 gives nothing when the counts cannot be read', async () => {
  h.tabCounts.mockRejectedValue(new Error('down'));
  const { client, open } = setup(true);
  const view = open();
  await waitFor(() => expect(client.getQueryState(['project-tab-counts', 'o1', 'p1', true])?.status).toBe('error'));
  expect(view.result.current).toBeUndefined();
});

it('#2133 reads the counts again when the person comes back to the page', async () => {
  const { open } = setup(true);
  const first = open();
  await waitFor(() => expect(first.result.current).toEqual({ tasks: 3 }));
  first.unmount();
  h.tabCounts.mockResolvedValue({ tasks: 4 });
  const second = open();
  await waitFor(() => expect(second.result.current).toEqual({ tasks: 4 }));
  expect(h.tabCounts).toHaveBeenCalledTimes(2);
});
