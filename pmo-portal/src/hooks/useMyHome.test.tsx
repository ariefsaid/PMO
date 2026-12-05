import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const { get } = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1' } }) }));
vi.mock('@/src/lib/repositories/myHome', () => ({ myHomeRepository: { get } }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { notification: { listPage: vi.fn() } } }));

import { useMyHome } from './useMyHome';

const wrapper = (client: QueryClient) => ({ children }: { children: React.ReactNode }) =>
  <QueryClientProvider client={client}>{children}</QueryClientProvider>;

describe('useMyHome', () => {
  it('AC-S20: the home query hands its abort signal to the repository read', async () => {
    get.mockResolvedValue({ today: '2026-12-04', tasks: [], work_orders: [], issues: [], decider_role: null });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => useMyHome(), { wrapper: wrapper(client) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(get).toHaveBeenCalledWith(expect.any(AbortSignal));
  });
});
