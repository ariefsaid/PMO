import React from 'react';
import { expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useMachinesLeftOut } from './useEquipment';
import { usePeopleLeftOut } from './usePeople';

const h = vi.hoisted(() => ({ machines: vi.fn(async () => ({ count: 2 })), people: vi.fn(async () => ({ count: 3 })) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1' } }) }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { equipment: { leftOut: h.machines }, people: { leftOut: h.people } } }));

it.each([['machines', useMachinesLeftOut, h.machines], ['people', usePeopleLeftOut, h.people]] as const)('the count of %s that no daily cost counts is of the whole month of today (REQ-11)', async (_what, useCount, read) => {
  const client = new QueryClient();
  const { result } = renderHook(() => useCount('2026-02-10', true), { wrapper: ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  expect(read).toHaveBeenCalledExactlyOnceWith('2026-02-01', '2026-02-28');
});
