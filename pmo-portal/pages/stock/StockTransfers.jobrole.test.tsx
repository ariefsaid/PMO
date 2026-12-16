/**
 * AC-3285 role-job (Stock transfers): a Storekeeper opens the transfers and finds the one that needs
 * a decision, in the order the job acts on them (a shortfall, then what is on the road, then what is
 * closed). Sending, receiving and the shortfall dialog are proven in StockTransfers.test.tsx.
 *
 * Phase B turns today's three groups into view pills and adds the block's search, its filter chips and
 * its Export & import menu; the config (`pages/stock/stockLists.ts`) already names them.
 */
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import React from 'react';
import i18next from 'i18next';
import { ToastProvider } from '@/src/components/blocks/Toast';
import stockEn from '@/public/locales/en/stock.json';

const h = vi.hoisted(() => ({
  rows: [] as unknown[],
}));
vi.mock('@/src/hooks/useStockTransfers', () => ({
  useTransferSettings: () => ({ isPending: false, isError: false, isFetching: false, data: { mode: 'two_step' }, refetch: vi.fn() }),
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


const exported = vi.hoisted(() => ({ exportXlsx: vi.fn() }));
vi.mock('@/src/components/export/useExport', () => ({ useExport: () => ({ exportXlsx: exported.exportXlsx, busy: false }) }));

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
  it('AC-3285 finds the transfer waiting on a decision, first in the order the job acts', async () => {
    renderPage();
    const table = await waitFor(() => screen.getByRole('table', { name: 'Stock transfers' }));
    const text = table.textContent ?? '';
    // All three are on one list, and the shortfall leads: it is the one that needs a decision.
    expect(text).toContain('TST-3');
    expect(text).toContain('TST-1');
    expect(text).toContain('TST-2');
    expect(text.indexOf('Short, waiting for a decision')).toBeLessThan(text.indexOf('In transit'));
    expect(text.indexOf('In transit')).toBeLessThan(text.indexOf('Closed'));

    // Exports what is shown: on a wide screen the Export & import menu holds it, on a narrow one the
    // Options disclosure does — click whichever the block rendered, then its Export.
    const menu = screen.queryAllByRole('button', { name: /export & import/i })
      .concat(screen.queryAllByRole('button', { name: /^options$/i }));
    expect(menu.length).toBeGreaterThan(0);
    await userEvent.click(menu[0]!);
    await userEvent.click(await screen.findByRole('button', { name: /^export$/i }));
    expect(exported.exportXlsx).toHaveBeenCalled();
    expect((exported.exportXlsx.mock.calls[0]?.[0] as unknown[]).length).toBeGreaterThan(0);
  });
});
