import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { makeTestQueryClient } from '@/test/testQueryClient';
import type { IncidentRow } from '@/src/lib/db/incidents';

const h = vi.hoisted(() => ({
  pageArgs: [] as Array<Record<string, unknown>>,
  rows: [] as IncidentRow[],
  total: 0,
  allTotal: 0,
  exportArgs: [] as Array<Record<string, unknown>>,
  createMutate: vi.fn(),
  woCalls: [] as Array<[string, boolean | undefined]>,
  optionCalls: [] as Array<{ enabled?: boolean } | undefined>,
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
vi.mock('@/src/hooks/useFkOptions', () => ({ useProjectOptions: (opts?: { enabled?: boolean }) => { h.optionCalls.push(opts); return { data: [{ value: 'p1', label: 'Plant A' }] }; } }));
vi.mock('@/src/hooks/useWorkOrders', () => ({ useProjectWorkOrders: (id: string, enabled?: boolean) => { h.woCalls.push([id, enabled]); return h.wo; } }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1' }, role: 'Engineer' }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Engineer' }) }));

import { IncidentsList } from './IncidentsList';
import { pickView } from '@/src/test/pickView';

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

function LocationProbe() {
  return <output data-testid="location">{useLocation().search}</output>;
}

describe('#3282 IncidentsList embedded work-order scope', () => {
  beforeEach(() => {
    h.pageArgs.length = 0;
    h.woCalls.length = 0;
    h.optionCalls.length = 0;
    h.exportArgs.length = 0;
    h.createMutate.mockReset();
    h.rows = [makeIncident({ id: 'i1', type: 'Leaking flange' })];
    h.total = 1;
    h.allTotal = 1;
    h.wo = { data: [{ id: 'w1', title: 'Pump install', wo_number: 'WO-0007', status: 'Issued' }], isPending: false, isError: false, isFetching: false, refetch: vi.fn() };
  });

  it('passes workOrderId to useIncidentsPage and supports filtering to Overdue', async () => {
    render(
      <QueryClientProvider client={makeTestQueryClient()}>
        <ToastProvider>
          <MemoryRouter initialEntries={['/work-orders/w1/issues']}>
            <IncidentsList scope={{ workOrderId: 'w1', projectId: 'p1' }} embedded />
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>,
    );
    expect(h.pageArgs.at(-1)).toMatchObject({ workOrderId: 'w1' });
    expect(screen.getByText('Leaking flange')).toBeInTheDocument();
    await pickView(/filter by status/i, 'Overdue');
    expect(h.pageArgs.at(-1)).toMatchObject({ workOrderId: 'w1', overdue: true });
  });
  it('JOB-A3 keeps the project issue group in the URL and restores it on reload', async () => {
    const user = userEvent.setup();
    const view = render(
      <QueryClientProvider client={makeTestQueryClient()}><ToastProvider>
        <MemoryRouter initialEntries={['/projects/p1/issues?groupBy=workOrder']}>
          <LocationProbe /><IncidentsList scope={{ projectId: 'p1' }} embedded />
        </MemoryRouter>
      </ToastProvider></QueryClientProvider>,
    );
    expect(screen.getByRole('combobox', { name: 'Group by' })).toHaveValue('workOrder');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Group by' }), 'none');
    expect(screen.getByTestId('location')).toBeEmptyDOMElement();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Group by' }), 'workOrder');
    expect(screen.getByTestId('location')).toHaveTextContent('?groupBy=workOrder');
    view.unmount();
  });

  const renderGrouped = () => render(
    <QueryClientProvider client={makeTestQueryClient()}><ToastProvider>
      <MemoryRouter initialEntries={['/projects/p1/issues?groupBy=workOrder']}>
        <IncidentsList scope={{ projectId: 'p1' }} embedded />
      </MemoryRouter>
    </ToastProvider></QueryClientProvider>,
  );

  it('W1 a scoped list does not read every project, and reads work orders only when grouped by them', () => {
    const view = renderGrouped();
    expect(h.optionCalls.every((o) => o?.enabled === false)).toBe(true);
    expect(h.woCalls.at(-1)).toEqual(['p1', true]);
    view.unmount();
    h.woCalls.length = 0;
    render(
      <QueryClientProvider client={makeTestQueryClient()}><ToastProvider>
        <MemoryRouter initialEntries={['/projects/p1/issues']}>
          <IncidentsList scope={{ projectId: 'p1' }} embedded />
        </MemoryRouter>
      </ToastProvider></QueryClientProvider>,
    );
    expect(h.woCalls.every(([, enabled]) => enabled === false)).toBe(true);
  });

  it('#3546 names the work order group once the project work orders resolve', () => {
    renderGrouped();
    expect(screen.getByText('WO-0007 · Pump install')).toBeInTheDocument();
    expect(screen.queryByText('SPK unavailable')).not.toBeInTheDocument();
  });

  it('#3546 says loading, not unavailable, while the work orders are pending', () => {
    h.wo = { ...h.wo, data: undefined, isPending: true };
    renderGrouped();
    expect(screen.getByText('Loading SPK…')).toBeInTheDocument();
    expect(screen.queryByText('SPK unavailable')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });

  it('#3546 a failed work order read says unavailable and one Retry repeats only that read', async () => {
    const user = userEvent.setup();
    h.wo = { ...h.wo, data: undefined, isPending: false, isError: true };
    renderGrouped();
    expect(screen.getByText('SPK unavailable')).toBeInTheDocument();
    expect(screen.getByText('Leaking flange')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(h.wo.refetch).toHaveBeenCalledTimes(1);
  });

  it('leaves keyboard retry reachable while the failed lookup is pending again', async () => {
    Object.assign(h.wo, { data: undefined, isPending: true, isFetched: true, isFetching: true });
    renderGrouped();
    const button = screen.getByRole('button', { name: 'Retry' });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    button.focus();
    await userEvent.keyboard('{Enter}');
    expect(button).toHaveFocus();
    expect(h.wo.refetch).not.toHaveBeenCalled();
  });

  it('#3546 a loaded list without the linked work order says not found, with no Retry', () => {
    h.wo = { ...h.wo, data: [] };
    renderGrouped();
    expect(screen.getByText('SPK not found')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });

  it('#3546 an incident with no work order still groups under No SPK', () => {
    h.rows = [makeIncident({ work_order_id: null })];
    renderGrouped();
    expect(screen.getByText('No SPK')).toBeInTheDocument();
  });

});
