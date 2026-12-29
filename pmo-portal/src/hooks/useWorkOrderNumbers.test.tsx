import React from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ listNumbersByIds: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { workOrder: { listNumbersByIds: h.listNumbersByIds } } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1', role: 'Finance' } }) }));

import { useWorkOrderNumbersByIds } from './useWorkOrderNumbers';

let client: QueryClient;
const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
beforeEach(() => { client = new QueryClient({ defaultOptions: { queries: { retry: false } } }); h.listNumbersByIds.mockReset().mockResolvedValue([{ id: 'a', wo_number: 'WO-1' }]); });

it('reads nothing when no waiting invoice has a work order', () => {
  const { result } = renderHook(() => useWorkOrderNumbersByIds([]), { wrapper });
  expect(result.current.fetchStatus).toBe('idle');
  expect(h.listNumbersByIds).not.toHaveBeenCalled();
});

it('reads the numbers of the asked orders once, in one stable order', async () => {
  const { result } = renderHook(() => useWorkOrderNumbersByIds(['b', 'a', 'b']), { wrapper });
  await waitFor(() => expect(result.current.data).toEqual([{ id: 'a', wo_number: 'WO-1' }]));
  expect(h.listNumbersByIds).toHaveBeenCalledExactlyOnceWith(['a', 'b']);
});
