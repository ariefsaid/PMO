import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { AfterFirstDataContext } from '@/src/components/shell/afterFirstDataContext';
import { DoneNotClaimedSection } from './DoneNotClaimedSection';

const { read } = vi.hoisted(() => ({ read: vi.fn().mockResolvedValue({ rows: [], truncated: false }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'org' } }) }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { billingStages: { readPlanCandidates: read } } }));

describe('DoneNotClaimedSection deferred read', () => {
  it('starts the billing-plan read only after the first data settles', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const content = (ready: boolean) => <QueryClientProvider client={client}><MemoryRouter>
      <AfterFirstDataContext.Provider value={ready}><DoneNotClaimedSection projectId="p1" workOrderId="w1" /></AfterFirstDataContext.Provider>
    </MemoryRouter></QueryClientProvider>;
    const view = render(content(false));
    expect(read).not.toHaveBeenCalled();
    view.rerender(content(true));
    await waitFor(() => expect(read).toHaveBeenCalledWith('p1', 'w1'));
  });
});
