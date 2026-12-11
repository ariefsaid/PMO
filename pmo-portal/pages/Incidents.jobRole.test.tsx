import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { QueryClientTestProvider } from '@/test/QueryClientTestProvider';
import type { Role } from '@/src/auth/AuthContext';

/**
 * #3284 role-job: a Safety Officer's own job on /incidents — file an incident, find the ones still open, narrow
 * the list and take every matching one away as a spreadsheet. The Safety Officer's base access is Engineer, so
 * the page is walked at that level; investigating and closing stay the manager's (`incidentClose.transition`).
 */
const h = vi.hoisted(() => ({
  realRole: 'Engineer' as Role,
  rows: [] as Array<Record<string, unknown>>,
  pageCalls: [] as Array<Record<string, unknown>>,
  exportAll: vi.fn(),
  mutations: {
    create: { mutateAsync: vi.fn(), isPending: false },
    update: { mutateAsync: vi.fn(), isPending: false },
    transition: { mutateAsync: vi.fn(), isPending: false },
    remove: { mutateAsync: vi.fn(), isPending: false },
  },
  exportXlsx: vi.fn(),
}));
vi.mock('@/src/hooks/useIncidents', () => ({
  useIncidentsPage: (args: Record<string, unknown>) => {
    h.pageCalls.push(args);
    const status = args.status as string | undefined;
    const rows = h.rows.filter((row) => !status || row.status === status);
    return {
      list: { data: { rows, total: rows.length }, isPending: false, isError: false, refetch: vi.fn() },
      allTotal: h.rows.length,
    };
  },
  useIncidentsExportAll: () => ({ mutateAsync: h.exportAll, isPending: false }),
  useIncidentMutations: () => h.mutations,
  useAssigneeOptions: () => ({ data: [{ value: 'u1', label: 'Ana Safety' }] }),
  useIncidentEvidenceMutations: () => ({ upload: { mutateAsync: vi.fn(), isPending: false }, makeTask: { mutateAsync: vi.fn(), isPending: false } }),
  useIncidentFiles: () => ({ data: [] }),
}));
vi.mock('@/src/hooks/useIncidentTypes', () => ({ useIncidentTypes: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useWorkOrders', () => ({ useProjectWorkOrders: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useFkOptions', () => ({ useProjectOptions: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useIssueClosingReport', () => ({ useIssueClosingReportSettings: () => ({ data: { enabled: false } }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1', built_in_role: 'safety_officer' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.realRole, effectiveRole: h.realRole }) }));
vi.mock('@/src/auth/usePermission', async () => {
  const { can } = await import('@/src/auth/policy');
  return { usePermission: () => (action: never, entity: never, ctx?: object) => can(action, entity, { realRole: h.realRole, ...ctx }) };
});
vi.mock('@/src/components/export/useExport', () => ({ useExport: () => ({ exportXlsx: h.exportXlsx, busy: false }) }));

import Incidents from './Incidents';

const incident = (id: string, status: string, severity = 'Low') => ({
  id, org_id: 'o1', incident_date: '2026-03-15', type: `Incident ${id}`, severity, location: 'Site B',
  description: 'Trip hazard', status, assignee_id: null, reported_by: 'u1', created_at: '2026-03-15T00:00:00Z',
});

const renderPage = (url = '/incidents') => render(
  <QueryClientTestProvider><MemoryRouter initialEntries={[url]}><ToastProvider><Incidents /></ToastProvider></MemoryRouter></QueryClientTestProvider>,
);

beforeEach(() => {
  h.realRole = 'Engineer';
  h.rows = [];
  h.pageCalls.length = 0;
  h.exportAll.mockReset();
  h.exportAll.mockResolvedValue([]);
  h.exportXlsx.mockClear();
});

describe('#3284 the Safety Officer finds, filters and exports on /incidents', () => {
  it('finds the open incidents and is offered File incident', () => {
    h.rows = [incident('i1', 'Open'), incident('i2', 'Investigating')];
    renderPage();
    expect(screen.getByRole('button', { name: 'File incident' })).toBeInTheDocument();
    expect(screen.getByText('Incident i1')).toBeInTheDocument();
    expect(screen.getByText('Incident i2')).toBeInTheDocument();
  });

  it('narrows the list by status and by overdue, and the read follows the choice', async () => {
    h.rows = [incident('i1', 'Open')];
    renderPage();
    // The block's view pills are toggle buttons (no tabpanel behind them).
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    await waitFor(() => expect(h.pageCalls.at(-1)).toMatchObject({ status: 'Open' }));
    await userEvent.click(screen.getByRole('button', { name: 'Overdue' }));
    await waitFor(() => expect(h.pageCalls.at(-1)).toMatchObject({ overdue: true }));
  });

  it('exports every matching incident (not just the page on screen), with the columns the list shows', async () => {
    h.rows = [incident('i1', 'Open')];
    renderPage();
    // One Export & import menu in the header; the server-side Export lives inside it.
    await userEvent.click(screen.getByRole('button', { name: /export & import/i }));
    await userEvent.click(await screen.findByRole('button', { name: /^Export$/ }));
    // The server-side read carries the current filters; the export then writes every row it returned.
    await waitFor(() => expect(h.exportAll).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(h.exportXlsx).toHaveBeenCalledTimes(1));
    const [, columns, entity] = h.exportXlsx.mock.calls[0] as [unknown[], Array<{ key: string }>, string];
    expect(entity).toBe('Incidents');
    expect(columns.map((c) => c.key)).toEqual(['type', 'severity', 'status', 'assignee', 'incident_date', 'location']);
  });
});
