import React from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.unmock('@/src/hooks/usePurchaseTier');
const reads = vi.hoisted(() => ({ tiers: vi.fn(), lists: vi.fn() }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' } }) }));
vi.mock('@/src/lib/repositories/spendApprovalSettings', () => ({ spendApprovalSettingsRepository: { getTiersEnabled: reads.tiers } }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { orgSettings: { listSpendApprovers: reads.lists } } }));

import { usePurchaseTierReads } from './usePurchaseTier';

const mount = (enabled?: boolean) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderHook(() => usePurchaseTierReads(enabled), { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
};

describe('usePurchaseTierReads', () => {
  beforeEach(() => { reads.tiers.mockReset(); reads.lists.mockReset(); });

  it('starts both reads together, so neither waits for the other', () => {
    reads.tiers.mockReturnValue(new Promise(() => {}));
    reads.lists.mockReturnValue(new Promise(() => {}));
    expect(mount().result.current.pending).toBe(true);
    expect(reads.tiers).toHaveBeenCalledOnce();
    expect(reads.lists).toHaveBeenCalledOnce();
  });

  it('neither waits for nor fails with the lists while tiers are off', async () => {
    reads.tiers.mockResolvedValue(false);
    reads.lists.mockRejectedValue(new Error('no'));
    const { result } = mount();
    await waitFor(() => expect(result.current).toMatchObject({ tiersOn: false, pending: false, error: false }));
  });

  it('reports a failed list while tiers are on, and asks again on refetch', async () => {
    reads.tiers.mockResolvedValue(true);
    reads.lists.mockRejectedValue(new Error('no'));
    const { result } = mount();
    await waitFor(() => expect(result.current).toMatchObject({ tiersOn: true, error: true }));
    reads.lists.mockResolvedValue([]);
    result.current.refetch();
    await waitFor(() => expect(result.current.error).toBe(false));
  });

  it('asks nothing while it is not needed', () => {
    expect(mount(false).result.current.pending).toBe(false);
    expect(reads.tiers).not.toHaveBeenCalled();
  });
});
