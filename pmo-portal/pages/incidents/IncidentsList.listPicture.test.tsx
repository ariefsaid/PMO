import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { BahasaProvider } from '@/test/bahasa';
import { makeTestQueryClient } from '@/test/testQueryClient';
import type { IncidentRow } from '@/src/lib/db/incidents';

const h = vi.hoisted(() => ({
  pageArgs: [] as Array<Record<string, unknown>>,
  rows: [] as IncidentRow[],
  total: 0,
  allTotal: 0,
  exportArgs: [] as Array<Record<string, unknown>>,
  createMutate: vi.fn(),
  wo: { data: undefined as unknown, isPending: false, isError: false, isFetching: false, refetch: vi.fn() },
}));

vi.mock('@/src/hooks/useIncidents', () => ({
  useIncidentsPage: (args: Record<string, unknown>) => {
    h.pageArgs.push(args);
    return {
      list: { data: { rows: h.rows, total: h.total }, isPending: false, isError: false, refetch: vi.fn() },
      allTotal: h.allTotal,
    };
  },
  useIncidentsExportAll: () => ({
    mutateAsync: async (params: Record<string, unknown>) => {
      h.exportArgs.push(params);
      return h.rows;
    },
    isPending: false,
  }),
  useIncidentMutations: () => ({
    create: { mutateAsync: h.createMutate, isPending: false },
    update: { mutateAsync: vi.fn(), isPending: false },
    transition: { mutateAsync: vi.fn(), isPending: false },
    remove: { mutateAsync: vi.fn(), isPending: false },
  }),
  useAssigneeOptions: () => ({ data: [{ value: 'u1', label: 'Sari Eng' }] }),
  useIncidentEvidenceMutations: () => ({ upload: { mutateAsync: vi.fn(), isPending: false } }),
}));
vi.mock('@/src/hooks/useIssueClosingReport', () => ({ useIssueClosingReportSettings: () => ({ data: { enabled: false } }) }));
vi.mock('@/src/hooks/useIncidentTypes', () => ({ useIncidentTypes: () => ({ data: [{ id: 'it1', label: 'Leak', archived_at: null }] }) }));
vi.mock('@/src/hooks/useFkOptions', () => ({ useProjectOptions: () => ({ data: [{ value: 'p1', label: 'Plant A' }] }) }));
vi.mock('@/src/hooks/useWorkOrders', () => ({ useProjectWorkOrders: () => h.wo }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1' }, role: 'Engineer' }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Engineer' }) }));

import { IncidentsList } from './IncidentsList';

const makeIncident = (over: Partial<IncidentRow>): IncidentRow => ({
  id: 'i1',
  org_id: 'o1',
  incident_date: '2026-11-20',
  type: 'Leaking flange',
  severity: 'High',
  status: 'Open',
  location: 'Bay 2',
  description: 'Oil drip',
  project_id: 'p1',
  work_order_id: 'w1',
  assignee_id: 'u1',
  action: null,
  due_at: '2020-01-01T00:00:00Z',
  reported_by: 'u1',
  created_at: '2026-11-20T00:00:00Z',
  updated_at: '2026-11-20T00:00:00Z',
  ...over,
} as IncidentRow);

const Probe = () => <output data-testid="location">{useLocation().search}</output>;
const page = (url = '/incidents') => (
  <QueryClientProvider client={makeTestQueryClient()}><ToastProvider>
    <MemoryRouter initialEntries={[url]}><Probe /><IncidentsList /></MemoryRouter>
  </ToastProvider></QueryClientProvider>
);

describe('Incidents list picture', () => {
  beforeEach(() => {
    h.rows = [makeIncident({ id: 'i1', type: 'Leaking flange' }), makeIncident({ id: 'i2', type: 'Dropped panel' })];
    h.total = 2; h.allTotal = 2;
    h.wo = { data: [], isPending: false, isError: false, isFetching: false, refetch: vi.fn() };
  });

  it('opens on the All view, which carries the count of every incident', () => {
    render(page());
    expect(screen.getByRole('button', { name: /^All incidents\s*2$/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('list-page-count')).toHaveTextContent(/^2 incidents$/);
    expect(screen.getByText('Leaking flange')).toBeInTheDocument();
  });

  it('says no incidents are reported when there are none', () => {
    h.rows = []; h.total = 0; h.allTotal = 0;
    render(page());
    expect(screen.getByText('No incidents reported')).toBeInTheDocument();
  });

  it('names the filters when none match and clears them in one step', async () => {
    h.rows = []; h.total = 0; h.allTotal = 2;
    render(page('/incidents?status=Closed'));
    expect(screen.getByText('No incidents match these filters.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear all filters' }));
    expect(screen.getByTestId('location')).toBeEmptyDOMElement();
  });

  it('reads the no-match line in Indonesian', () => {
    h.rows = []; h.total = 0; h.allTotal = 2;
    render(<BahasaProvider namespaces={['ui', 'incidents']}>{page('/incidents?status=Closed')}</BahasaProvider>);
    expect(screen.getByText('Tidak ada insiden yang cocok dengan filter ini.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hapus semua filter' })).toBeInTheDocument();
  });
});
