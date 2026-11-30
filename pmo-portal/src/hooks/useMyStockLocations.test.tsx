import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';

const { listKeepers, listMyDefaultKept } = vi.hoisted(() => ({ listKeepers: vi.fn(), listMyDefaultKept: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { stock: { master: { listKeepers, listMyDefaultKept } } } }));
const currentUserValue = { id: 'me', org_id: 'org-1', role: 'Engineer', built_in_role: null } as Record<string, unknown>;
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: currentUserValue }) }));

import { useMyStockLocations } from './useStock';

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>
);

describe('useMyStockLocations', () => {
  beforeEach(() => {
    currentUserValue.id = 'me';
    // The legacy cases run as a Project Manager level account: no storekeeper fallback applies to them.
    currentUserValue.role = 'Project Manager';
    currentUserValue.built_in_role = null;
    listMyDefaultKept.mockReset();
    listMyDefaultKept.mockResolvedValue([]);
  });

  it("keeps only the locations where I am the keeper, never another keeper's", async () => {
    listKeepers.mockResolvedValue([
      { user_id: 'me', warehouse_id: 'w1' }, { user_id: 'other', warehouse_id: 'w2' }, { user_id: 'me', warehouse_id: 'w3' },
    ]);
    const { result } = renderHook(() => useMyStockLocations(), { wrapper });
    await waitFor(() => expect(result.current.keepsAny).toBe(true));
    expect([...result.current.ids].sort()).toEqual(['w1', 'w3']);
    expect(result.current.keeps('w1')).toBe(true);
    expect(result.current.keeps('w2')).toBe(false);
    expect(result.current.keeps(undefined)).toBe(false);
    // No storekeeper role to fill: the keeperless-location fallback stays off for this account.
    expect(result.current.keeps('w-none')).toBe(false);
  });

  it('keeps nothing while unread or when I keep no location and fill no storekeeper role', async () => {
    currentUserValue.role = 'Project Manager';
    listKeepers.mockResolvedValue([{ user_id: 'other', warehouse_id: 'w2' }]);
    const { result } = renderHook(() => useMyStockLocations(), { wrapper });
    expect(result.current.keepsAny).toBe(false);
    await waitFor(() => expect(listKeepers).toHaveBeenCalled());
    expect(result.current.keepsAny).toBe(false);
  });

  it('reports an unreadable list as an error and keeps nothing', async () => {
    listKeepers.mockRejectedValue(new Error('x'));
    const { result } = renderHook(() => useMyStockLocations(), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.keepsAny).toBe(false);
  });

  it('2825 RR-3: the locations the server keeps for me by default are kept, and only those', async () => {
    currentUserValue.role = 'Engineer';
    listKeepers.mockResolvedValue([{ user_id: 'other', warehouse_id: 'w1' }]);
    listMyDefaultKept.mockResolvedValue(['w-site']);
    const { result } = renderHook(() => useMyStockLocations(), { wrapper });
    await waitFor(() => expect(result.current.keeps('w-site')).toBe(true));
    expect(result.current.keepsAny).toBe(true);
    // A keeperless central store the server does not list is not kept (the scope is the server's).
    expect(result.current.keeps('w-central')).toBe(false);
    expect(result.current.keeps('w1')).toBe(false);
  });

  it('2825 RR-3: an unreadable keeper list grants no default', async () => {
    currentUserValue.role = 'Engineer';
    listKeepers.mockRejectedValue(new Error('x'));
    listMyDefaultKept.mockResolvedValue(['w-site']);
    const { result } = renderHook(() => useMyStockLocations(), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
    await waitFor(() => expect(listMyDefaultKept).toHaveBeenCalled());
    expect(result.current.keeps('w-site')).toBe(false);
    expect(result.current.keepsAny).toBe(false);
  });

  it('2825 RR-3: an unreadable default list grants no default and keeps the named locations', async () => {
    listKeepers.mockResolvedValue([{ user_id: 'me', warehouse_id: 'w1' }]);
    listMyDefaultKept.mockRejectedValue(new Error('x'));
    const { result } = renderHook(() => useMyStockLocations(), { wrapper });
    await waitFor(() => expect(result.current.keeps('w1')).toBe(true));
    await waitFor(() => expect(result.current.isPending).toBe(false));
    expect(result.current.isError).toBe(false);
    expect(result.current.keeps('w-site')).toBe(false);
  });
  it('1201 an Admin on a screen that says so starts no keeper read and waits for none', async () => {
    currentUserValue.role = 'Admin';
    listKeepers.mockResolvedValue([{ user_id: 'me', warehouse_id: 'w1' }]);
    const { result } = renderHook(() => useMyStockLocations(true, { skipAdmin: true }), { wrapper });
    await new Promise((r) => setTimeout(r, 50));
    expect(listKeepers).not.toHaveBeenCalled();
    expect(listMyDefaultKept).not.toHaveBeenCalled();
    expect(result.current.isPending).toBe(false);
    expect(result.current.keepsAny).toBe(false);
  });

  it('1201 the skip is for an Admin on a screen that asks for it: everyone else, and every other screen, still reads both lists', async () => {
    listKeepers.mockResolvedValue([]);
    currentUserValue.role = 'Engineer';
    renderHook(() => useMyStockLocations(true, { skipAdmin: true }), { wrapper });
    await waitFor(() => expect(listKeepers).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(listMyDefaultKept).toHaveBeenCalledTimes(1));
    currentUserValue.role = 'Admin';
    renderHook(() => useMyStockLocations(), { wrapper });
    await waitFor(() => expect(listKeepers).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(listMyDefaultKept).toHaveBeenCalledTimes(2));
  });
});
