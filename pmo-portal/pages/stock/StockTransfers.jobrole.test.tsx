/**
 * AC-3285 role-job (Stock transfers): a Storekeeper finds the transfer that needs a decision,
 * narrows to what is in transit and exports the list. Proven: sending, receiving and the shortfall
 * dialog in StockTransfers.test.tsx; this is the list as the job meets it.
 */
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import React from 'react';
import i18next from 'i18next';
import { ToastProvider } from '@/src/components/ui';
import stockEn from '@/public/locales/en/stock.json';

const h = vi.hoisted(() => ({
  rows: [] as unknown[],
  exportXlsx: vi.fn(),
}));
vi.mock('@/src/hooks/useStockTransfers', () => ({
  useIsTwoStep: () => true,
  useStockTransfers: () => ({ isPending: false, isError: false, data: h.rows, refetch: vi.fn() }),
  useProofStatus: () => ({ data: [] }),
}));
vi.mock('@/src/hooks/useStock', () => ({
  useStockWarehouses: () => ({ data: [{ id: 'w1', name: 'Central store' }, { id: 'w2', name: 'Site A store' }] }),
}));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1', role: 'Engineer', built_in_role: 'storekeeper' } }),
}));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Engineer', effectiveRole: 'Engineer' }) }));
vi.mock('@/src/components/stock/StockTabs', () => ({ StockTabs: () => null }));
vi.mock('@/src/components/export/useExport', () => ({ useExport: () => ({ exportXlsx: h.exportXlsx, busy: false }) }));

import StockTransfers from './StockTransfers';

const line = { id: 'l', lineNo: 1, itemId: 'i1', qtySent: '10', qtyCounted: null, qtyAccepted: null, qtyRejected: null, rejectReason: null, qualityResult: null, shortResolution: null, shortReason: null };
const transfer = (id: string, number: string, status: string, lines = [line]) => ({
  id, number, status, fromWarehouseId: 'w1', toWarehouseId: 'w2', sentAt: '2026-11-20T08:00:00Z', lines,
});

const renderPage = () => render(<MemoryRouter><ToastProvider><StockTransfers /></ToastProvider></MemoryRouter>);

beforeAll(() => { i18next.addResourceBundle('en', 'stock', stockEn, true, true); });
beforeEach(() => {
  vi.clearAllMocks();
  h.rows = [
    transfer('t1', 'TST-1', 'Sent'),
    transfer('t2', 'TST-2', 'Closed'),
    transfer('t3', 'TST-3', 'Received', [line]),
  ];
});

describe('AC-3285 Stock transfers — the Storekeeper’s job', () => {
  it('AC-3285 finds the transfer waiting on a decision, narrows to what is in transit and exports it', async () => {
    renderPage();
    // Finds it: all three transfers are on screen, grouped as the job acts on them.
    expect(await screen.findByText('TST-3')).toBeInTheDocument();
    expect(screen.getByText('TST-1')).toBeInTheDocument();
    expect(screen.getByText('TST-2')).toBeInTheDocument();

    // Narrows to what is still on the road: today's status is a view pill, so the pill is the filter.
    await userEvent.click(screen.getByRole('tab', { name: 'In transit (1)' }));
    await waitFor(() => expect(screen.queryByText('TST-2')).not.toBeInTheDocument());
    expect(screen.getByText('TST-1')).toBeInTheDocument();

    // Exports what is shown.
    await userEvent.click(screen.getByRole('button', { name: /export/i }));
    const exported = h.exportXlsx.mock.calls[0]?.[0] as Array<{ number: string }>;
    expect(exported.map((r) => r.number)).toEqual(['TST-1']);
  });
});
