import React from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ workOrders: vi.fn(), materialRequests: vi.fn(), navigate: vi.fn() }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'user-1', org_id: 'org-1' } }) }));
vi.mock('@/src/lib/repositories/deliveryRecordSearch', () => ({
  deliveryRecordSearchRepository: { workOrders: h.workOrders, materialRequests: h.materialRequests },
}));

import { useDeliveryRecordSearch } from '../useDeliveryRecordSearch';

function Wrapper({ children }: { children: React.ReactNode }) {
  const [client] = React.useState(() => new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } }));
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
const both = { enabled: true, workOrders: true, materialRequests: true };
const search = (query: string, opts = both) => renderHook(() => useDeliveryRecordSearch(query, h.navigate, opts), { wrapper: Wrapper });

beforeEach(() => {
  h.navigate.mockReset();
  h.workOrders.mockReset().mockResolvedValue({ items: [{ id: 'w1', number: 'WO-7', title: 'East slab' }], hasMore: false });
  h.materialRequests.mockReset().mockResolvedValue({ items: [{ id: 'm1', number: 'MR-7', title: 'East slab' }], hasMore: false });
});

describe('useDeliveryRecordSearch (#3591)', () => {
  it('returns a palette row per record, and each row opens its record page', async () => {
    const { result } = search('  East SLAB ');
    await waitFor(() => expect(result.current.items).toHaveLength(2));
    expect(h.workOrders).toHaveBeenCalledWith('east slab');
    expect(result.current.items.map(({ run: _run, ...row }) => row)).toEqual([
      { id: 'workOrders:w1', group: 'Records', title: 'East slab', sub: 'Work order', code: 'WO-7', codeTokens: ['WO-7'], searchCodes: ['WO-7'], icon: 'doc' },
      { id: 'materialRequests:m1', group: 'Records', title: 'East slab', sub: 'Material request', code: 'MR-7', codeTokens: ['MR-7'], searchCodes: ['MR-7'], icon: 'file' },
    ]);
    result.current.items.forEach((row) => row.run());
    expect(h.navigate.mock.calls).toEqual([['/work-orders/w1'], ['/material-requests/m1']]);
  });

  it('sends no request for a type the person may not open', async () => {
    const { result } = search('slab', { ...both, workOrders: false });
    await waitFor(() => expect(result.current.items.map((row) => row.id)).toEqual(['materialRequests:m1']));
    expect(h.workOrders).not.toHaveBeenCalled();
    expect(result.current.isFetching).toBe(false);
  });

  it('sends nothing while the palette is closed or the text is under two characters', () => {
    search('slab', { ...both, enabled: false });
    search('s');
    expect(h.workOrders).not.toHaveBeenCalled();
    expect(h.materialRequests).not.toHaveBeenCalled();
  });

  it('starts both searches together and shows one type while the other is still running', async () => {
    h.workOrders.mockReturnValue(new Promise(() => {}));
    const { result } = search('slab');
    expect(h.workOrders).toHaveBeenCalledTimes(1);
    expect(h.materialRequests).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(result.current.items.map((row) => row.id)).toEqual(['materialRequests:m1']));
    expect(result.current.isFetching).toBe(true);
  });

  it('retries only the search that failed', async () => {
    h.workOrders.mockRejectedValueOnce(new Error('offline'));
    const { result } = search('slab');
    await waitFor(() => expect(result.current.isError).toBe(true));
    result.current.refetch();
    await waitFor(() => expect(result.current.isError).toBe(false));
    expect(h.workOrders).toHaveBeenCalledTimes(2);
    expect(h.materialRequests).toHaveBeenCalledTimes(1);
  });
});
