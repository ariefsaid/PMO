import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import React from 'react';
import { QueryClientTestProvider } from '@/test/QueryClientTestProvider';
import type { QcrListRow } from '@/src/lib/db/quantityChanges';

/**
 * #3284 role-job: a Project Manager's own job on /quantity-changes — raise a request, find it, narrow the list
 * and take it away as a spreadsheet. The job role is the shipped one: `QCR_AUTHOR` admits Admin, Executive,
 * Project Manager and Finance (a Quantity Surveyor's Engineer base does not), so the role doing this work in
 * the app today is the project manager.
 */
const h = vi.hoisted(() => {
  const mutation = () => ({ mutateAsync: vi.fn(), isPending: false });
  return {
    realRole: 'Project Manager',
    userId: 'pm1',
    projects: [{ id: 'p1', name: 'Pipeline', code: 'PIPE', project_manager_id: 'pm1' }] as unknown[],
    rows: [] as unknown[],
    hasMore: false,
    listArgs: { filter: {} as Record<string, string>, page: 0 },
    exportXlsx: vi.fn(),
    m: { raise: mutation(), setLimit: mutation(), setApproverRoles: mutation(), recordForecast: mutation(), updateDraft: mutation(), submit: mutation(), approve: mutation(), returnRequest: mutation(), withdraw: mutation(), recordSent: mutation(), recordDecision: mutation(), uploadFile: mutation(), archiveFile: mutation() },
  };
});
// The export reads every page of the filter itself: two windows here, of which the screen holds the first.
vi.mock('@/src/lib/repositories', () => ({
  repositories: { quantityChange: { list: async (_filter: unknown, page: number) => (page === 0 ? { rows: h.rows, hasMore: true } : { rows: [h.rows[0]], hasMore: false }) } },
}));
vi.mock('@/src/hooks/useQuantityChanges', () => ({
  useQuantityChangeRequests: (filter: Record<string, string>, page: number) => {
    h.listArgs = { filter, page };
    return { data: { rows: h.rows, hasMore: h.hasMore }, isPending: false, isError: false, refetch: vi.fn() };
  },
  useOverContract: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useQuantityChangeLimit: () => ({ data: null }),
  useQuantityChangeApproverRoles: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useQuantityChangeMutations: () => h.m,
}));
vi.mock('@/src/hooks/useOrgSwitch', () => ({ useStoredOrgSwitch: () => ({ data: true }) }));
vi.mock('@/src/hooks/useProjects', () => ({ useProjectPickerOptions: () => ({ data: h.projects }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: h.userId, org_id: 'o1', built_in_role: 'project_manager' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.realRole, effectiveRole: h.realRole }) }));
vi.mock('./RaiseQuantityChangeDialog', () => ({ RaiseQuantityChangeDialog: () => <div data-testid="raise-dialog" /> }));
vi.mock('@/src/components/export/useExport', () => ({ useExport: () => ({ exportXlsx: h.exportXlsx, busy: false }) }));

import QuantityChanges from './QuantityChanges';
import { pickView } from '@/src/test/pickView';

const row = (id: string, status: QcrListRow['status']): QcrListRow => ({
  id, org_id: 'o1', project_id: 'p1', work_order_id: 'w1', status, withdrawn_from: null, note: null,
  author_id: 'pm1', editor_ids: [], first_submitted_at: null, submitted_by: null, submitted_at: null, approved_by: null,
  approved_at: null, returned_by: null, returned_at: null, return_reason: null, withdrawn_by: null, withdrawn_at: null,
  withdraw_reason: null, sent_date: null, client_reference: null, decision_date: null, decided_by: null, decision_note: null,
  created_at: '2026-03-10T08:00:00Z', work_order_label: `WO ${id}`, author_name: 'Pat PM', line_count: 2,
});

const renderPage = (url = '/quantity-changes') => render(
  <QueryClientTestProvider><MemoryRouter initialEntries={[url]}><QuantityChanges /></MemoryRouter></QueryClientTestProvider>,
);

beforeEach(() => {
  h.realRole = 'Project Manager';
  h.userId = 'pm1';
  h.rows = [];
  h.hasMore = false;
  h.listArgs = { filter: {}, page: 0 };
  h.exportXlsx.mockClear();
});

describe('#3284 the Project Manager finds, filters and exports on /quantity-changes', () => {
  it('finds the raised requests and is offered the raise action', () => {
    h.rows = [row('q1', 'draft'), row('q2', 'pending_approval')];
    renderPage();
    expect(screen.getByRole('button', { name: 'New request' })).toBeInTheDocument();
    expect(screen.getByText('WO q1')).toBeInTheDocument();
    expect(screen.getByText('WO q2')).toBeInTheDocument();
  });

  it('narrows the list by status and by project, and the read follows the choice', async () => {
    h.rows = [row('q1', 'draft')];
    renderPage('/quantity-changes?project=p1');
    // The status pills are the block's toggle strip; the project chip rides the address.
    await pickView(/^Status$/, 'Pending approval');
    await waitFor(() => expect(h.listArgs).toEqual({ filter: { status: 'pending_approval', projectId: 'p1' }, page: 0 }));
  });

  it('exports the requests on screen as a spreadsheet, carrying the columns the list shows', async () => {
    h.rows = [row('q1', 'draft')];
    renderPage();
    // One Export & import menu in the header; the loaded-rows Export lives inside it.
    await userEvent.click(screen.getByRole('button', { name: /export & import/i }));
    await userEvent.click(await screen.findByRole('button', { name: /^Export$/ }));
    await waitFor(() => expect(h.exportXlsx).toHaveBeenCalledTimes(1));
    const [rows, columns, entity] = h.exportXlsx.mock.calls[0] as [unknown[], Array<{ key: string; exportValue?: (r: unknown) => unknown }>, string];
    expect(rows).toHaveLength(2); // the one on screen and the one on the next page
    expect(entity).toBe('Quantity change requests');
    expect(columns.map((c) => c.key)).toEqual(['workOrder', 'date', 'lines', 'author', 'status']);
    expect(columns[0].exportValue?.(row('q1', 'draft'))).toBe('WO q1');
  });
});
