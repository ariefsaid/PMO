import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ names: vi.fn(), byIds: vi.fn() }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'org-1' } }) }));
vi.mock('@/src/lib/repositories/profileNames', () => ({ profileNamesRepository: { list: h.names, byIds: h.byIds } }));
import { useProfileNames, useProfileNamesByIds } from './useProfileNames';

it('shares one narrow name lookup between multiple consumers', async () => {
  const names = [{ id: 'u1', full_name: 'Dana Eng' }];
  h.names.mockResolvedValue(names);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => [useProfileNames(), useProfileNames()], { wrapper });
  await waitFor(() => expect(result.current.every((query) => query.data === names)).toBe(true));
  expect(h.names).toHaveBeenCalledTimes(1);
  const renamed = [{ id: 'u1', full_name: 'Dana Updated' }];
  h.names.mockResolvedValue(renamed);
  await act(async () => { await client.invalidateQueries({ queryKey: ['org-profiles'] }); });
  await waitFor(() => expect(result.current.map((query) => query.data)).toEqual([renamed, renamed]));
  expect(h.names).toHaveBeenCalledTimes(2);
});

it('does not read names while the caller does not show them', () => {
  h.names.mockClear();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => useProfileNames(false), { wrapper });
  expect(result.current.fetchStatus).toBe('idle');
  expect(h.names).not.toHaveBeenCalled();
});

it('#3757: reads only the listed ids, once, and nothing for none', async () => {
  h.byIds.mockResolvedValue([{ id: 'u1', full_name: 'Dana Eng' }]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const none = renderHook(() => useProfileNamesByIds([]), { wrapper });
  expect(none.result.current.fetchStatus).toBe('idle');
  const { result } = renderHook(() => useProfileNamesByIds(['u2', 'u1', 'u2']), { wrapper });
  await waitFor(() => expect(result.current.data).toEqual([{ id: 'u1', full_name: 'Dana Eng' }]));
  expect(h.byIds).toHaveBeenCalledExactlyOnceWith(['u1', 'u2']);
});
