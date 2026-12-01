import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import type { FinancePosition } from '@/src/lib/finance/financePosition';

/**
 * #3286 role-job test — Payables, job role Finance Officer.
 *
 * The payer opens the list, finds the supplier invoice they were asked about, shows only what is overdue,
 * and takes the screen's rows away as a file.
 */

const state = vi.hoisted(() => ({
  position: null as unknown,
  exportXlsx: vi.fn(async () => undefined),
}));

vi.mock('@/src/hooks/usePaymentChannels', () => ({
  usePaymentChannelsOn: () => ({ on: false }),
  usePaymentChannelNames: () => ({ data: undefined }),
}));
vi.mock('@/src/hooks/useFinancePosition', () => ({
  useFinancePosition: () => ({ position: state.position, isPending: false, isError: false, retry: vi.fn() }),
}));
vi.mock('@/src/hooks/useProcurements', () => ({
  useProcurements: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useFxOrgDay', () => ({
  useFxOrgDay: () => ({ day: '2026-07-19', isPending: false, isError: false, retry: vi.fn() }),
}));
vi.mock('@/src/hooks/useErpPurchases', () => ({
  useErpPurchases: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useProjects', () => ({
  useProjects: () => ({
    data: [{ id: 'project-1', name: 'North project', short_name: 'North', code: 'PRJ-10', pmo_project_number: null, pm: { full_name: 'Dana Wibowo' } }],
  }),
}));
vi.mock('@/src/components/export/useExport', () => ({ useExport: () => ({ exportXlsx: state.exportXlsx, busy: false }) }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({
  useOrgCurrencyState: () => ({ currency: 'IDR', isResolved: true, isError: false }),
}));
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ realRole: 'Finance', effectiveRole: 'Finance' }),
}));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({
    currentUser: { id: 'u-finance', org_id: 'org-1', built_in_role: 'finance_officer' },
    role: 'Finance',
  }),
}));

import PayablesPage from './PayablesPage';

function payablesFixture(): FinancePosition {
  const payable = (id: string, title: string, code: string, supplier: string, ageDays: number) => ({
    procurement: {
      id, title, code, status: 'Vendor Invoiced', vendor_id: `supplier-${id}`, vendor: { name: supplier },
      total_value: 62_400_000, currency: 'IDR', vendor_invoiced_at: null, updated_at: '2026-07-19T00:00:00Z',
      procurement_invoices: [{ invoice_date: '2026-04-10', amount: 62_400_000, erp_outstanding_amount: 62_400_000 }],
      project_id: 'project-1', project: { name: 'North project', short_name: 'North', code: 'PRJ-10', pmo_project_number: null },
    },
    ageDays,
    amount: 6_240_000_000,
  });
  return {
    receivablesCount: 0, receivablesUnknownCount: 0, overdue: [], overdueTotals: {}, overdueUnknownCount: 0,
    drafts: { canApprove: [], awaitingOther: [], all: [] }, toSend: [], unappliedPayments: [], unappliedTotals: {},
    payables: [
      payable('procurement-1', 'Equipment inspection', 'PR-104', 'Sinar Supplier', 100),
      payable('procurement-2', 'Site fencing', 'PR-105', 'Garuda Fencing', 20),
    ],
    payablesTotals: { IDR: 12_480_000_000 },
    payablesUnknownCount: 0,
    receivablesAgeing: {},
    payablesAgeing: { IDR: { d0_30: 6_240_000_000, d31_60: 0, d61_90: 0, over90: 6_240_000_000 } },
  } as unknown as FinancePosition;
}

const mount = (entry = '/finance/payables') => render(
  <MemoryRouter initialEntries={[entry]}>
    <Routes>
      <Route path="/finance/payables" element={<PayablesPage />} />
      <Route path="/procurement/:id" element={<p>PROCUREMENT RECORD</p>} />
      <Route path="/companies/:id" element={<p>SUPPLIER RECORD</p>} />
      <Route path="/" element={<p>DASHBOARD</p>} />
    </Routes>
  </MemoryRouter>,
);

beforeEach(() => {
  state.position = payablesFixture();
  state.exportXlsx.mockClear();
});

describe('a Finance Officer runs the payables list', () => {
  it('finds a supplier invoice and shows only the overdue ones', async () => {
    mount();
    expect(await screen.findByText('Sinar Supplier')).toBeInTheDocument();
    expect(screen.getByText('Garuda Fencing')).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Search payables'), 'garuda');
    await waitFor(() => expect(screen.queryByText('Sinar Supplier')).not.toBeInTheDocument());
    expect(screen.getByText('Garuda Fencing')).toBeInTheDocument();

    await userEvent.clear(screen.getByLabelText('Search payables'));
    await waitFor(() => expect(screen.getByText('Sinar Supplier')).toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: /overdue only/i }));
    await waitFor(() => expect(screen.queryByText('Garuda Fencing')).not.toBeInTheDocument());
    expect(screen.getByText('Sinar Supplier')).toBeInTheDocument();
  });

  it('exports the rows on screen', async () => {
    mount('/finance/payables?overdue=true');
    await screen.findByText('Sinar Supplier');
    await userEvent.click(screen.getByRole('button', { name: /^export$/i }));
    await waitFor(() => expect(state.exportXlsx).toHaveBeenCalledTimes(1));
    const [rows, , entity] = state.exportXlsx.mock.calls[0] as unknown as [Array<{ procurement: { id: string } }>, unknown, string];
    expect(entity).toBe('Payables');
    expect(rows.map((row) => row.procurement.id)).toEqual(['procurement-1']);
  });
});
