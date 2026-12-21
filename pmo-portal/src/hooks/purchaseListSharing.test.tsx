// 3058: home, the Finance hub and Payables read the purchase table once between them (one cache key), not once per screen.
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { renderHook, waitFor, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { procurementsKey, requestedProcurementsKey } from './approvalsQueryKeys';

const h = vi.hoisted(() => ({ list: vi.fn() }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' }, role: 'Finance' }) }));
vi.mock('@/src/hooks/useExternalDomainOwnership', () => ({ useExternalDomainOwnership: () => ({ data: [], isPending: false, isError: false }) }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { procurement: { list: h.list }, revenue: {} } }));

import { useProcurements } from './useProcurements';

afterEach(() => { cleanup(); vi.clearAllMocks(); });

it('three screens asking for the lean purchase list in turn make one read of the table', async () => {
  h.list.mockResolvedValue([{ id: 'p1', status: 'Ordered' }]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 45_000 } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  for (const _screen of ['home', 'finance hub', 'payables']) {
    const view = renderHook(() => useProcurements({ lean: true, enabled: true }), { wrapper });
    await waitFor(() => expect(view.result.current.isSuccess).toBe(true));
    view.unmount();
  }
  expect(h.list).toHaveBeenCalledTimes(1);
  expect(h.list).toHaveBeenCalledWith({ signal: expect.any(AbortSignal), lean: true });
});

it('the approvals queue stays a separate, server-filtered read under the same prefix', () => {
  expect(procurementsKey('org-1', false, false, true)).toEqual(['procurements', 'org-1', 'lean-list']);
  expect(requestedProcurementsKey('org-1')).toEqual(['procurements', 'org-1', 'requested']);
});
