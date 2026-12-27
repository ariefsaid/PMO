import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';

/**
 * #3284 role-job: a Finance Officer's own job on /subcontract-certificates — prepare a certificate's month,
 * find the one waiting, narrow the list and take it away as a spreadsheet. Finance is the shipped base for
 * `prepare` (`subcontractCertificate`), and the built-in role that does the work day to day is Finance Officer.
 */
const h = vi.hoisted(() => ({
  rows: [] as unknown[], hasMore: false, realRole: 'Finance',
  prepare: { mutate: vi.fn(), isPending: false }, setRate: { mutate: vi.fn(), isPending: false },
  currentUser: { id: 'u-finance', org_id: 'o1', built_in_role: 'finance_officer' } as { id: string; org_id?: string; built_in_role?: string } | null,
  exportXlsx: vi.fn(),
  certificateArgs: {} as Record<string, unknown>,
}));
// The export reads every page of the filter itself: two windows here, of which the screen holds the first.
vi.mock('@/src/lib/repositories', () => ({
  repositories: { subcontractCertificates: { list: async (filters: { offset?: number }) => (!filters.offset ? { rows: h.rows, hasMore: true } : { rows: [h.rows[0]], hasMore: false }) } },
}));
vi.mock('@/src/hooks/useSubcontractCertificates', () => ({
  useCertificates: (args: Record<string, unknown>) => {
    h.certificateArgs = args;
    return { data: { rows: h.rows, hasMore: h.hasMore }, isPending: false, isError: false, refetch: vi.fn() };
  },
  useRateLines: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useSubcontractPos: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useCertificateMutations: () => ({ prepare: h.prepare, setRate: h.setRate }),
}));
vi.mock('@/src/hooks/useProjects', () => ({ useProjectPickerOptions: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useFkOptions', () => ({ useVendorOptions: () => ({ data: [{ value: 'v1', label: 'Vendor One' }] }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: h.currentUser }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.realRole, effectiveRole: h.realRole }) }));
vi.mock('@/src/auth/usePermission', async () => {
  const { can } = await import('@/src/auth/policy');
  return { usePermission: () => (action: never, entity: never, ctx?: object) => can(action, entity, { realRole: h.realRole as never, ...ctx }) };
});
vi.mock('@/src/components/export/useExport', () => ({ useExport: () => ({ exportXlsx: h.exportXlsx, busy: false }) }));

import SubcontractCertificatesPage from './SubcontractCertificates';

const row = (id: string, status: string) => ({
  id, po_id: 'po1', procurement_id: 'pr1', project_id: 'p1', work_order_id: 'w1', vendor_company_id: 'v1', currency: 'IDR',
  period_start: '2026-03-01', period_end: '2026-03-31', status, prepared_by: 'u', submitted_by: null, approved_by: null, gross: 538.3,
  backcharge_total: 38.3, net: 500, invoice_id: null, bill_refusal: null,
  acceptance_id: null, returned_reason: null, cancel_reason: null, created_at: '2026-03-31T00:00:00Z',
});

const renderPage = (url = '/subcontract-certificates') => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[url]}><ToastProvider><SubcontractCertificatesPage /></ToastProvider></MemoryRouter>
  </QueryClientProvider>,
);

beforeEach(() => {
  h.rows = [];
  h.hasMore = false;
  h.realRole = 'Finance';
  h.currentUser = { id: 'u-finance', org_id: 'o1', built_in_role: 'finance_officer' };
  h.exportXlsx.mockClear();
  h.certificateArgs = {};
});

describe('#3284 the Finance Officer finds, filters and exports on /subcontract-certificates', () => {
  it('finds the certificates to prepare and can prepare a new one', () => {
    h.rows = [row('c1', 'draft'), row('c2', 'submitted')];
    renderPage();
    expect(screen.getAllByRole('link', { name: 'Mar 2026' })).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'New certificate' })).toBeInTheDocument();
    // One Export & import menu in the page header (the certificates tab's own export).
    expect(screen.getByRole('button', { name: /export & import/i })).toBeInTheDocument();
  });

  it('narrows the list by status, and the read follows the choice', async () => {
    h.rows = [row('c1', 'draft')];
    renderPage();
    // The status pills are the block's toggle strip on the certificates tab.
    await userEvent.click(screen.getByRole('button', { name: 'Submitted' }));
    await waitFor(() => expect(h.certificateArgs).toMatchObject({ status: 'submitted', offset: 0 }));
  });

  it('exports the certificates on screen as a spreadsheet, carrying the columns the list shows', async () => {
    h.rows = [row('c1', 'draft')];
    renderPage();
    // One Export & import menu in the header; the loaded-rows Export lives inside it.
    await userEvent.click(screen.getByRole('button', { name: /export & import/i }));
    await userEvent.click(await screen.findByRole('button', { name: /^Export$/ }));
    await waitFor(() => expect(h.exportXlsx).toHaveBeenCalledTimes(1));
    const [rows, columns, entity] = h.exportXlsx.mock.calls[0] as [unknown[], Array<{ key: string; exportValue?: (r: unknown) => unknown }>, string];
    expect(rows).toHaveLength(2); // the one on screen and the one on the next page
    expect(entity).toBe('Progress certificates');
    expect(columns.map((c) => c.key)).toEqual(['period', 'vendor', 'status', 'gross', 'backcharge', 'net']);
    expect(columns[1].exportValue?.(row('c1', 'draft'))).toBe('Vendor One');
  });
});
