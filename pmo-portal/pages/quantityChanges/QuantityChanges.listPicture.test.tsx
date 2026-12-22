import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { BahasaProvider } from '@/test/bahasa';
import type { OverContractRow } from '@/src/lib/db/quantityChanges';
import type { QcrListRow } from '@/src/lib/db/quantityChanges';

const h = vi.hoisted(() => {
  const mutation = () => ({ mutateAsync: vi.fn(), isPending: false });
  return {
    role: 'Finance',
    userId: 'fin1',
    projects: [
      { id: 'p1', name: 'Pipeline', code: 'PIPE', project_manager_id: 'pm1' },
      { id: 'p2', name: 'Terminal', code: 'TERM', project_manager_id: 'fin1' },
    ] as { id: string; name: string; code: string; project_manager_id: string }[],
    over: [] as OverContractRow[],
    list: { rows: [] as QcrListRow[], hasMore: false },
    fixtureRows: null as QcrListRow[] | null,
    listArgs: { filter: {} as Record<string, string>, page: 0 },
    limit: null as number | null,
    builtInRoles: true,
    approverRoles: [] as string[],
    approverState: { isError: false, isPending: false, refetch: vi.fn() },
    listState: { isPending: false, isError: false, refetch: vi.fn() },
    overState: { isPending: false, isError: false, refetch: vi.fn() },
    m: { raise: mutation(), setLimit: mutation(), setApproverRoles: mutation(), recordForecast: mutation(), updateDraft: mutation(), submit: mutation(), approve: mutation(), returnRequest: mutation(), withdraw: mutation(), recordSent: mutation(), recordDecision: mutation(), uploadFile: mutation(), archiveFile: mutation() },
  };
});
vi.mock('@/src/hooks/useQuantityChanges', () => ({
  useQuantityChangeRequests: (filter: Record<string, string>, page: number) => {
    h.listArgs = { filter, page };
    const data = h.fixtureRows ? { rows: h.fixtureRows.slice(page * 50, (page + 1) * 50), hasMore: h.fixtureRows.length > (page + 1) * 50 } : h.list;
    return { ...h.listState, data };
  },
  useOverContract: () => ({ ...h.overState, data: h.over }),
  useQuantityChangeLimit: () => ({ data: h.limit }),
  useQuantityChangeApproverRoles: () => ({ data: h.approverState.isError || h.approverState.isPending ? undefined : h.approverRoles, ...h.approverState }),
  useQuantityChangeMutations: () => h.m,
}));
vi.mock('@/src/hooks/useOrgSwitch', () => ({ useStoredOrgSwitch: () => ({ data: h.builtInRoles }) }));
vi.mock('@/src/hooks/useProjects', () => ({ useProjectPickerOptions: () => ({ data: h.projects }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: h.userId, org_id: 'o1' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.role, effectiveRole: h.role }) }));
vi.mock('./RaiseQuantityChangeDialog', () => ({
  // The real dialog closes itself after a successful create; mirror that contract.
  RaiseQuantityChangeDialog: ({ onCreated }: { onCreated: (id: string) => void }) => {
    const [done, setDone] = React.useState(false);
    return done ? null : (
      <div data-testid="raise-dialog"><button onClick={() => { setDone(true); onCreated('q-new'); }} /></div>
    );
  },
}));

import QuantityChanges from './QuantityChanges';

const overRow = (o: Partial<OverContractRow> = {}): OverContractRow => ({
  boq_item_id: 'b1', item_code: 'EXC', description: 'Excavation', unit: 'm3', rate: 50000, earning_basis: 'unit_rate',
  contract_quantity: 1000, progress_quantity: 1040, progress_source: 'assessment',
  forecast_quantity: null, over_progress: true, over_forecast: false, open_request_id: null, ...o,
});
const listRow = (o: Partial<QcrListRow> = {}): QcrListRow => ({
  id: 'q1', org_id: 'o1', project_id: 'p1', work_order_id: 'w1', status: 'draft', withdrawn_from: null, note: null,
  author_id: 'pm1', editor_ids: [], first_submitted_at: null, submitted_by: null, submitted_at: null, approved_by: null,
  approved_at: null, returned_by: null, returned_at: null, return_reason: null, withdrawn_by: null, withdrawn_at: null,
  withdraw_reason: null, sent_date: null, client_reference: null, decision_date: null, decided_by: null, decision_note: null,
  created_at: '2026-03-10T08:00:00Z', work_order_label: 'WO-1 · Excavation', author_name: 'Pat PM', line_count: 2, ...o,
});

const qc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const view = (entry = '/quantity-changes') => render(
  <QueryClientProvider client={qc()}>
    <MemoryRouter initialEntries={[entry]}>
      <ToastProvider><QuantityChanges /></ToastProvider>
    </MemoryRouter>
  </QueryClientProvider>,
);

beforeEach(() => {
  h.role = 'Finance';
  h.builtInRoles = true;
  h.approverRoles = [];
  h.approverState = { isError: false, isPending: false, refetch: vi.fn() };
  h.over = [];
  h.list = { rows: [], hasMore: false };
  h.fixtureRows = null;
  h.limit = null;
  h.listState = { isPending: false, isError: false, refetch: vi.fn() };
  h.overState = { isPending: false, isError: false, refetch: vi.fn() };
  Object.values(h.m).forEach((x) => x.mutateAsync.mockReset().mockResolvedValue(undefined));
});


describe('Quantity changes list picture', () => {
  it('opens on the All view, which carries the count of every request', () => {
    h.list = { rows: [listRow(), listRow({ id: 'q2', work_order_label: 'WO-2 · Piling' })], hasMore: false };
    view();
    expect(screen.getByRole('button', { name: /^All requests\s*2$/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('list-page-count')).toHaveTextContent(/^2 requests$/);
  });

  it('says no requests yet when the list is empty and nothing is filtered', () => {
    view();
    expect(screen.getByText('No quantity change requests yet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clear all filters' })).not.toBeInTheDocument();
  });

  it('names the filters when none match and clears them in one step', async () => {
    view('/quantity-changes?status=approved');
    expect(screen.getByText('No requests match these filters.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear all filters' }));
    expect(h.listArgs.filter).toEqual({});
  });

  it('reads the no-match line in Indonesian', () => {
    render(<BahasaProvider namespaces={['ui', 'quantityChanges']}><QueryClientProvider client={qc()}>
      <MemoryRouter initialEntries={['/quantity-changes?status=approved']}><ToastProvider><QuantityChanges /></ToastProvider></MemoryRouter>
    </QueryClientProvider></BahasaProvider>);
    expect(screen.getByText('Tidak ada permintaan yang cocok dengan filter ini.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hapus semua filter' })).toBeInTheDocument();
  });
});
