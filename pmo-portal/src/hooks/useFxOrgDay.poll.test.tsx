// The org-day read re-checks every 60 s for a midnight rollover, but stops while the tab is hidden and refreshes on return.
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { POLLED_META } from '@/src/lib/activePolling';

vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' } }) }));
vi.mock('./useOrgFxContext', () => ({ useOrgFxContext: () => ({ data: { timezone: 'Asia/Jakarta' }, isPending: false, isError: false, refetch: vi.fn() }) }));

import { useFxOrgDay } from './useFxOrgDay';

describe('useFxOrgDay polling', () => {
  it('polls every 60 s while the tab is in use and is marked so a return refreshes it', () => {
    const client = new QueryClient();
    const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    renderHook(() => useFxOrgDay(true), { wrapper });
    const query = client.getQueryCache().find({ queryKey: ['fx-org-day', 'org-1', 'Asia/Jakarta'] })!;
    const interval = query.observers[0].options.refetchInterval as () => number | false;
    expect(typeof interval).toBe('function');
    expect(interval()).toBe(60_000);
    expect(query.meta).toEqual(POLLED_META);
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    expect(interval()).toBe(false);
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
  });
});
