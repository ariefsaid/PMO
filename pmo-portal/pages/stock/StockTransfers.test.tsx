import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import React from 'react';
import i18next from 'i18next';
import stockEn from '@/public/locales/en/stock.json';

const h = vi.hoisted(() => ({
  proofRead: vi.fn(), warehouseRead: vi.fn(),
  proof: { isError: false, refetch: vi.fn() },
  navigate: vi.fn(), twoStep: true, rows: [] as unknown[],
  settings: { isFetched: false, isPending: false, isError: false, isFetching: false, data: { mode: 'two_step' } as unknown, refetch: vi.fn() },
  list: { isPending: false, isError: false, isFetching: false, refetch: vi.fn() },
  wh: { refetch: vi.fn(), isPending: false, isError: false, data: [{ id: 'w1', name: 'Central store' }, { id: 'w2', name: 'Site A store' }] as unknown },
}));
vi.mock('react-router', async (orig) => ({ ...(await orig<typeof import('react-router')>()), useNavigate: () => h.navigate }));
vi.mock('@/src/hooks/useStockTransfers', () => ({
  useTransferSettings: () => h.settings,
  useStockTransfers: () => ({ ...h.list, data: h.list.isPending || h.list.isError ? undefined : h.rows }),
  useProofStatus: (_status: string, enabled = true) => { h.proofRead(enabled); return { ...h.proof, data: h.proof.isError ? undefined : [{ movementId: 't3', proofStatus: 'outstanding' }] }; },
}));
vi.mock('@/src/hooks/useStock', () => ({ useStockWarehouses: (_all: boolean, options?: { enabled: boolean }) => { h.warehouseRead(options?.enabled ?? true); return h.wh; } }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Engineer', effectiveRole: 'Engineer' }) }));
vi.mock('@/src/components/stock/StockTabs', () => ({ StockTabs: () => null }));

import StockTransfers from './StockTransfers';

const line = (extra: Record<string, unknown> = {}) => ({ id: 'l', lineNo: 1, itemId: 'i1', qtySent: '10', qtyCounted: null, qtyAccepted: null, qtyRejected: null, rejectReason: null, qualityResult: null, shortResolution: null, shortReason: null, ...extra });
const transfer = (id: string, number: string, status: string, lines = [line()]) => ({ id, number, status, fromWarehouseId: 'w1', toWarehouseId: 'w2', sentAt: '2026-11-20T08:00:00Z', lines });

beforeAll(() => { i18next.addResourceBundle('en', 'stock', stockEn, true, true); });
beforeEach(() => {
  h.navigate.mockReset();
  h.proof = { isError: false, refetch: vi.fn() };
  h.settings = { isFetched: false, isPending: false, isError: false, isFetching: false, data: { mode: 'two_step' }, refetch: vi.fn() };
  h.list = { isPending: false, isError: false, isFetching: false, refetch: vi.fn() };
  h.wh = { refetch: vi.fn(), isPending: false, isError: false, data: [{ id: 'w1', name: 'Central store' }, { id: 'w2', name: 'Site A store' }] };
  h.rows = [
    transfer('t1', 'TST-1', 'Sent'),
    transfer('t2', 'TST-2', 'Closed'),
    transfer('t3', 'TST-3', 'Received', [line({ qtyCounted: '7', qtyAccepted: '7' })]),
  ];
});
const renderPage = () => render(<MemoryRouter><StockTransfers /></MemoryRouter>);

describe('stock transfers list', () => {
  it('lists a shortfall waiting for a decision first, then what is in transit, then what is closed', () => {
    renderPage();
    const table = screen.getByRole('table', { name: 'Stock transfers' });
    const text = table.textContent ?? '';
    expect(text.indexOf('Short, waiting for a decision (1)')).toBeLessThan(text.indexOf('In transit (1)'));
    expect(text.indexOf('In transit (1)')).toBeLessThan(text.indexOf('Closed (1)'));
  });

  it('a row opens its transfer, and the open shortfall and missing proof are read in the row link', async () => {
    renderPage();
    const link = screen.getByRole('link', { name: 'TST-3' });
    expect(link).toHaveAttribute('href', '/stock/transfers/t3');
    expect(within(link).getByText('1 shortfall open · Proof outstanding')).toBeInTheDocument();
    await userEvent.click(link);
    expect(h.navigate).toHaveBeenCalledWith('/stock/transfers/t3');
  });

  it('says two-step transfers are off when the organisation has not turned them on', () => {
    h.settings.data = { mode: 'one_step' };
    renderPage();
    expect(screen.getByText('Two-step stock transfers are off')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Send stock transfer' })).not.toBeInTheDocument();
  });

  it('shows loading, not the off message or a zero, while the setting is pending', () => {
    h.settings = { ...h.settings, isPending: true, data: undefined };
    renderPage();
    expect(screen.queryByText('Two-step stock transfers are off')).not.toBeInTheDocument();
    expect(screen.queryByText('No stock transfers yet')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Send stock transfer' })).not.toBeInTheDocument();
  });

  it('waits for a confirmed mode after a failed refresh of cached settings', () => {
    h.settings.isError = true;
    const view = renderPage();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Send stock transfer' })).not.toBeInTheDocument();
    h.settings.isError = false;
    view.rerender(<MemoryRouter><StockTransfers /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'Send stock transfer' })).toBeInTheDocument();
  });

  it('enables store and proof lookups only for confirmed two-step transfers', () => {
    h.settings.data = { mode: 'one_step' };
    const view = renderPage();
    expect(h.proofRead).toHaveBeenLastCalledWith(false);
    expect(h.warehouseRead).toHaveBeenLastCalledWith(false);
    h.settings.data = { mode: 'two_step' };
    view.rerender(<MemoryRouter><StockTransfers /></MemoryRouter>);
    expect(h.proofRead).toHaveBeenLastCalledWith(true);
    expect(h.warehouseRead).toHaveBeenLastCalledWith(true);
  });

  it('keeps the settings retry focused until the mode is known', async () => {
    h.settings = { ...h.settings, isError: true, data: undefined };
    const view = renderPage();
    const retry = screen.getByRole('button', { name: 'Retry' });
    await userEvent.click(retry);
    h.settings = { ...h.settings, isError: false, isPending: true, isFetched: true, isFetching: true };
    view.rerender(<MemoryRouter><StockTransfers /></MemoryRouter>);
    expect(retry).toHaveFocus();
    expect(retry).toHaveAttribute('aria-disabled', 'true');
    await userEvent.keyboard('{Enter}');
    expect(h.settings.refetch).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Two-step stock transfers are off')).toBeNull();
  });

  it('shows an error, not the off message, when the setting fails, and retries it once', async () => {
    h.settings = { ...h.settings, isError: true, data: undefined };
    const view = renderPage();
    expect(screen.queryByText('Two-step stock transfers are off')).not.toBeInTheDocument();
    const retry = screen.getByRole('button', { name: 'Retry' });
    await userEvent.click(retry);
    expect(h.settings.refetch).toHaveBeenCalledTimes(1);
    h.settings.isFetching = true;
    view.rerender(<MemoryRouter><StockTransfers /></MemoryRouter>);
    expect(retry).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(retry);
    expect(h.settings.refetch).toHaveBeenCalledTimes(1);
  });

  it('withholds the count while the list is pending or failed and retries only the list', async () => {
    h.list = { ...h.list, isError: true };
    renderPage();
    expect(screen.queryByText('No stock transfers yet')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(h.list.refetch).toHaveBeenCalledTimes(1);
    expect(h.settings.refetch).not.toHaveBeenCalled();
  });

  it('tells no transfers apart from no search matches', async () => {
    renderPage();
    await userEvent.type(screen.getByRole('searchbox'), 'zzz');
    expect(screen.getByText('No transfers match')).toBeInTheDocument();
    expect(screen.queryByText('No stock transfers yet')).not.toBeInTheDocument();
  });

  it('keeps the transfer link and reports missing delivery evidence without retrying healthy reads', async () => {
    h.proof.isError = true;
    renderPage();
    expect(screen.getByRole('link', { name: 'TST-1' })).toBeInTheDocument();
    expect(screen.getByText(stockEn.transfers.proofFailed)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(h.proof.refetch).toHaveBeenCalledTimes(1);
    expect(h.wh.refetch).not.toHaveBeenCalled();
    expect(h.list.refetch).not.toHaveBeenCalled();
  });

  it('keeps rows visible when only the store names fail, and never calls a search empty meanwhile', async () => {
    h.wh = { refetch: vi.fn(), isPending: false, isError: true, data: undefined };
    renderPage();
    expect(screen.getByRole('link', { name: 'TST-1' })).toBeInTheDocument();
    const retry = screen.getByRole('button', { name: 'Retry' });
    await userEvent.click(retry);
    expect(h.wh.refetch).toHaveBeenCalledTimes(1);
    expect(h.list.refetch).not.toHaveBeenCalled();
    await userEvent.type(screen.getByRole('searchbox'), 'Central');
    expect(screen.queryByText('No transfers match')).not.toBeInTheDocument();
    expect(screen.queryByTestId('list-page-count')).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Retry' })).toHaveLength(1);
  });
});
