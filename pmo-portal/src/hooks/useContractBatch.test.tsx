import React from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const h = vi.hoisted(() => ({ batch: vi.fn(), finances: vi.fn(), boq: vi.fn(), billing: vi.fn(), milestones: vi.fn(), money: true }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Finance' }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org1' } }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/src/hooks/useProjectMoneyScope', () => ({ useMayViewProjectMoney: () => h.money }));
vi.mock('@/src/lib/repositories', () => ({ repositories: {
  projectOverview: { read: h.batch },
  revenue: { getProjectFinances: h.finances },
  progressBilling: { listBoq: h.boq, summary: h.billing },
  milestone: { list: h.milestones },
} }));
import { ContractBatchProvider } from './useContractBatch';
import { useProjectFinances } from './useProjectFinances';
import { useBoqItems, useProjectBilling } from './useProgressBilling';
import { useMilestones } from './useMilestones';

function Leaves() {
  const finances = useProjectFinances('p1');
  const boq = useBoqItems('p1');
  const billing = useProjectBilling('p1');
  const milestones = useMilestones('p1');
  return <div><span>Contract tools</span><output>{JSON.stringify([finances.data, boq.data, billing.data, milestones.data])}</output></div>;
}
function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 45_000 } } });
  render(<QueryClientProvider client={client}><ContractBatchProvider projectId="p1"><Leaves /></ContractBatchProvider></QueryClientProvider>);
}
beforeEach(() => { vi.clearAllMocks(); h.money = true; });

it('shows the tools while one shared read fills the three unchanged financial queries', async () => {
  let resolve!: (value: unknown) => void;
  h.batch.mockReturnValue(new Promise((done) => { resolve = done; }));
  setup();
  expect(screen.getByText('Contract tools')).toBeInTheDocument();
  await waitFor(() => expect(h.batch).toHaveBeenCalledWith('p1', { money: true, commitments: false, budget: false }));
  expect(h.finances).not.toHaveBeenCalled();
  expect(h.boq).not.toHaveBeenCalled();
  expect(h.billing).not.toHaveBeenCalled();
  expect(h.milestones).not.toHaveBeenCalled();
  resolve({ finances: { value: 7 }, boqItems: [{ id: 'b1' }], billing: { contractNet: 5 }, milestones: [{ id: 'm1' }], commentCount: 0, fxContext: null });
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('[{"value":7},[{"id":"b1"}],{"contractNet":5},[{"id":"m1"}]]'));
  expect(h.finances).not.toHaveBeenCalled();
  expect(h.boq).not.toHaveBeenCalled();
  expect(h.billing).not.toHaveBeenCalled();
  expect(h.milestones).not.toHaveBeenCalled();
});

it('falls back to the original reads if the batch fails', async () => {
  h.batch.mockRejectedValue(new Error('batch unavailable'));
  h.finances.mockResolvedValue({ value: 7 }); h.boq.mockResolvedValue([]); h.billing.mockResolvedValue({ contractNet: 5 }); h.milestones.mockResolvedValue([]);
  setup();
  await waitFor(() => expect(h.finances).toHaveBeenCalledWith('p1'));
  await waitFor(() => expect(h.boq).toHaveBeenCalledWith('p1'));
  await waitFor(() => expect(h.billing).toHaveBeenCalledWith('p1'));
  await waitFor(() => expect(h.milestones).toHaveBeenCalledWith('p1'));
});

it('does not request the money batch outside the existing project scope', async () => {
  h.money = false;
  h.boq.mockResolvedValue([]); h.billing.mockResolvedValue(null); h.finances.mockResolvedValue(null); h.milestones.mockResolvedValue([]);
  setup();
  await waitFor(() => expect(h.boq).toHaveBeenCalledWith('p1'));
  expect(h.batch).not.toHaveBeenCalled();
});

it('sends no second money read while the page summary is on its way, and reads once it has settled without data', async () => {
  h.boq.mockResolvedValue([]); h.billing.mockResolvedValue({ contractNet: 5 }); h.finances.mockResolvedValue({ value: 7 }); h.milestones.mockResolvedValue([]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 45_000 } } });
  const page = (waiting: boolean) => <QueryClientProvider client={client}><ContractBatchProvider projectId="p1" enabled={false} waiting={waiting}><Leaves /></ContractBatchProvider></QueryClientProvider>;
  const { rerender } = render(page(true));
  await new Promise((done) => setTimeout(done, 20));
  expect(h.finances).not.toHaveBeenCalled();
  expect(h.billing).not.toHaveBeenCalled();
  rerender(page(false));
  await waitFor(() => expect(h.finances).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(h.billing).toHaveBeenCalledTimes(1));
  expect(h.batch).not.toHaveBeenCalled();
});
