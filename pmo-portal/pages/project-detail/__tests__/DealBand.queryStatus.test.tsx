import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import type { Role } from '@/src/auth/AuthContext';
import type { ProjectWithRefs } from '@/src/lib/db/projects';

/**
 * PGB-017 regression test:
 * DealBand carries the query status and missing-record state into stat tiles.
 * Shows loading or an unavailable value with retry rather than inventing 0% / $0.
 */

let role: Role = 'Project Manager';
const mockRefetch = vi.fn().mockResolvedValue(undefined);
const pipelineQueryState = {
  data: undefined as { stages: unknown[]; projects: Array<Record<string, unknown>> } | undefined,
  isPending: false,
  isError: false,
  refetch: mockRefetch,
};

vi.mock('@/src/hooks/useProjectStageEntries', () => ({
  useProjectStageEntries: () => ({ data: [], isLoading: false, error: null }),
  useStageEntryMutations: () => ({ redate: { mutateAsync: vi.fn() }, addSkipped: { mutateAsync: vi.fn() } }),
}));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'USD' }));
vi.mock('@/src/hooks/useIsDesktop', () => ({ useIsDesktop: () => true }));
vi.mock('@/src/hooks/useDashboard', () => ({
  useSalesPipeline: () => pipelineQueryState,
}));
vi.mock('@/src/hooks/useProjectTransitions', () => ({ useProjectWinEligibility: () => ({ data: 'allowed' }) }));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u-alice', org_id: 'org-1' }, role }),
}));
vi.mock('@tanstack/react-query', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>);
  return { ...actual, useQueryClient: () => ({ invalidateQueries: vi.fn() }) };
});

import DealBand from '../../sales/DealBand';

const openDeal = {
  id: 'd1',
  name: 'Acme Tender Bid',
  code: 'OPP-0042',
  status: 'Tender Submitted',
  client_id: 'c1',
  project_manager_id: 'u-alice',
  contract_value: 1200000,
  currency: 'USD',
  budget: 0,
  spent: 0,
  decided_at: null,
  client: { name: 'Acme' },
  pm: { full_name: 'Alice Manager' },
} as unknown as ProjectWithRefs;

const freshClient = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
const component = () => (
    <MemoryRouter>
      <QueryClientProvider client={freshClient()}>
        <ImpersonationProvider realRole={role}>
          <ToastProvider>
            <DealBand project={openDeal} />
          </ToastProvider>
        </ImpersonationProvider>
      </QueryClientProvider>
    </MemoryRouter>
);
const renderComponent = () => render(component());
const tile = (name: string) => within(screen.getByText(name).parentElement as HTMLElement);
const recovered = (go: number, get = 0.25) => ({
  stages: [],
  projects: [{ id: 'd1', contract_value: 1200000, go_probability: go, get_probability: get, win_probability: go * get }],
});

beforeEach(() => {
  role = 'Project Manager';
  mockRefetch.mockReset();
  pipelineQueryState.data = undefined;
  pipelineQueryState.isPending = false;
  pipelineQueryState.isError = false;
});

describe('DealBand — PGB-017: query status and missing record state', () => {
  it('shows loading indicators on both probability inputs and Weighted while query is pending', () => {
    pipelineQueryState.isPending = true;
    renderComponent();

    // Must NOT invent 0% or $0
    expect(screen.queryByText('0%')).not.toBeInTheDocument();
    expect(screen.queryByText('$0')).not.toBeInTheDocument();

    // Should indicate loading
    const loadingElements = screen.getAllByText(/loading/i);
    expect(loadingElements).toHaveLength(3);
    expect(tile('% Go').getByText(/loading/i)).toBeInTheDocument();
    expect(tile('% Get').getByText(/loading/i)).toBeInTheDocument();
    expect(tile('Weighted').getByText(/loading/i)).toBeInTheDocument();
  });

  it('shows unavailable state with retry on both probabilities and Weighted when query errors', async () => {
    pipelineQueryState.isError = true;
    const rendered = renderComponent();

    // Must NOT invent 0% or $0
    expect(screen.queryByText('0%')).not.toBeInTheDocument();
    expect(screen.queryByText('$0')).not.toBeInTheDocument();

    // Should show unavailable copy and a Retry button
    expect(screen.getAllByText(/unavailable/i).length).toBeGreaterThan(0);
    const retryButtons = screen.getAllByRole('button', { name: /retry/i });
    expect(retryButtons.length).toBeGreaterThan(0);

    expect(tile('% Go').getByText(/unavailable/i)).toBeInTheDocument();
    expect(tile('% Get').getByText(/unavailable/i)).toBeInTheDocument();
    expect(tile('Weighted').getByText(/unavailable/i)).toBeInTheDocument();
    mockRefetch.mockImplementation(() => { pipelineQueryState.isError = false; pipelineQueryState.data = recovered(0.5); rendered.rerender(component()); });
    await userEvent.click(retryButtons[0]);
    expect(mockRefetch).toHaveBeenCalled();
    await waitFor(() => expect(tile('% Go').getByRole('spinbutton')).toHaveValue(50));
    expect(tile('% Get').getByRole('spinbutton')).toHaveValue(25);
    expect(tile('Weighted').getByText('$150,000')).toBeInTheDocument();
  });

  it('shows unavailable state with retry when project record is missing from successful pipeline query', async () => {
    pipelineQueryState.data = {
      stages: [],
      projects: [{ id: 'other-id', name: 'Other Project', status: 'Leads', contract_value: 50000, currency: 'USD', win_probability: 0.2 }],
    };
    const rendered = renderComponent();

    // Must NOT invent 0% or $0
    expect(screen.queryByText('0%')).not.toBeInTheDocument();
    expect(screen.queryByText('$0')).not.toBeInTheDocument();

    expect(tile('% Go').getByText(/unavailable/i)).toBeInTheDocument();
    expect(tile('% Get').getByText(/unavailable/i)).toBeInTheDocument();
    expect(tile('Weighted').getByText(/unavailable/i)).toBeInTheDocument();
    mockRefetch.mockImplementation(() => { pipelineQueryState.data = recovered(0.25); rendered.rerender(component()); });
    await userEvent.click(tile('Weighted').getByRole('button', { name: /retry/i }));
    await waitFor(() => expect(tile('% Go').getByRole('spinbutton')).toHaveValue(25));
    expect(tile('% Get').getByRole('spinbutton')).toHaveValue(25);
    expect(tile('Weighted').getByText('$75,000')).toBeInTheDocument();
  });

  it('shows genuine zero Go probability and weighted value when the record is present', () => {
    pipelineQueryState.data = recovered(0);
    renderComponent();
    expect(tile('% Go').getByRole('spinbutton')).toHaveValue(0);
    expect(tile('% Get').getByRole('spinbutton')).toHaveValue(25);
    expect(tile('Weighted').getByText('$0')).toBeInTheDocument();
    expect(screen.queryByText(/unavailable/i)).not.toBeInTheDocument();
  });

  it('shows probability but hides both money tiles for an Engineer', () => {
    role = 'Engineer';
    pipelineQueryState.data = recovered(0.5);
    renderComponent();
    expect(tile('% Go').getByText('50%')).toBeInTheDocument();
    expect(tile('% Get').getByText('25%')).toBeInTheDocument();
    expect(screen.queryByText('Weighted')).not.toBeInTheDocument();
    expect(screen.queryByText(/^(Estimated value|Value)$/)).not.toBeInTheDocument();
    expect(screen.queryByText('$600,000')).not.toBeInTheDocument();
    expect(screen.queryByText('$1,200,000')).not.toBeInTheDocument();
  });

});
