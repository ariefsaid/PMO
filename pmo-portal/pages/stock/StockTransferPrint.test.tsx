import { describe, it, expect, vi, beforeAll } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import React from 'react';
import i18next from 'i18next';
import { setOrgTerms } from '@/src/lib/i18n/orgTerms';
import { setOrgRoleNames } from '@/src/hooks/useOrgRoleNames';
import stockEn from '@/public/locales/en/stock.json';

import i18nextRuntime from 'i18next';
import { orgTermsPlugin } from '@/src/lib/i18n';
const h = vi.hoisted(() => ({ error: false, retry: vi.fn(), enabled: true, blocks: ['Dispatched by', 'Received by'], itemIdsAsked: [] as string[][] }));
vi.mock('@/src/hooks/useMaterialRequests', () => ({ useDeliveryNoteSettings: () => ({ isPending: false, data: { enabled: h.enabled, signatureBlocks: h.blocks } }) }));
vi.mock('@/src/hooks/useOrgName', () => ({ useOrgName: () => 'Acme' }));
vi.mock('@/src/hooks/useStockTransfers', () => ({ useStockTransfer: () => ({ isPending: false, isError: false, data: { id: 't1', number: 'TST-1', fromWarehouseId: 'w1', toWarehouseId: 'w2', note: null, referenceLabel: 'SK-014 · Pipe move order', workOrderId: 'wo1', workOrderLabel: 'WO-014 · Tower base', materialRequestId: 'mr1', sentAt: '2026-11-20T08:00:00Z', lines: [{ id: 'l1', lineNo: 1, itemId: 'i1', qtySent: '10' }] }, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useStock', () => ({
  useStockItems: () => { throw new Error('the whole catalogue must not be read'); },
  useStockItemsByIds: (ids: string[]) => { h.itemIdsAsked.push(ids); return { isError: h.error, isLoading: false, refetch: h.retry, data: [{ id: 'i1', code: 'PIPE', name: 'Pipe', unit_id: 'u1' }] }; }, useStockUnits: () => ({ isError: h.error, refetch: h.retry, data: [{ id: 'u1', code: 'm' }] }),
  useStockWarehouses: () => ({ isError: h.error, refetch: h.retry, data: [{ id: 'w1', code: 'CEN', name: 'Central store' }, { id: 'w2', code: 'S1', name: 'Site one' }] }),
}));
import StockTransferPrint from './StockTransferPrint';

// The shipped runtime registers this plugin at boot; the test instance does not, so attach it here.
orgTermsPlugin.init(i18nextRuntime);

beforeAll(() => { i18next.addResourceBundle('en', 'stock', stockEn, true, true); });
const renderPage = () => render(<MemoryRouter initialEntries={['/stock/transfers/t1/print']}><Routes><Route path="/stock/transfers/:transferId/print" element={<StockTransferPrint />} /></Routes></MemoryRouter>);

describe('StockTransferPrint (#1122 item 7)', () => {
  it('JOB-1122-7 prints the lines with where they go and the organisation signature blocks', () => {
    h.enabled = true;
    renderPage();
    expect(screen.getAllByText('TST-1').length).toBeGreaterThan(0);
    expect(screen.getByText('PIPE')).toBeInTheDocument();
    expect(screen.getByText('CEN · Central store')).toBeInTheDocument();
    expect(screen.getByText('SK-014 · Pipe move order')).toBeInTheDocument();
    expect(screen.getByText('Received by')).toBeInTheDocument();
    // Only the transfer's own item is asked for, never the catalogue.
    expect(h.itemIdsAsked.at(-1)).toEqual(['i1']);
  });
  it('#3866 prints the work order, and the fixed line for a request the reader may not see', () => {
    h.enabled = true;
    renderPage();
    expect(screen.getByText('WO-014 · Tower base')).toBeInTheDocument();
    expect(screen.getByText('Material request')).toBeInTheDocument();
    expect(screen.getByText('Not visible to your role')).toBeInTheDocument();
  });
  it('AC-TR-010 shows a renamed term in the title and a renamed role on the signature line', () => {
    h.enabled = true;
    setOrgTerms({ en: { deliveryNote: { singular: 'dispatch docket', plural: 'dispatch dockets' } } });
    setOrgRoleNames({ en: { storekeeper: 'Yard keeper' } });
    h.blocks = ['Storekeeper', 'Received by'];
    renderPage();
    expect(screen.getAllByText(/Dispatch docket/).length).toBeGreaterThan(0);
    expect(screen.getByText('Yard keeper')).toBeInTheDocument();
    expect(screen.queryByText('Storekeeper')).not.toBeInTheDocument();
    setOrgTerms({});
    setOrgRoleNames({});
    h.blocks = ['Dispatched by', 'Received by'];
  });
  it('says why when delivery notes are off', () => {
    h.enabled = false;
    renderPage();
    expect(screen.getByRole('alert')).toHaveTextContent(/switched off/);
  });
});

it("prevents printing when catalogue reads fail and offers retry", () => { h.enabled = true; h.error = true; renderPage(); expect(screen.queryByText("PIPE")).toBeNull(); fireEvent.click(screen.getByRole("button", {name: /retry/i})); expect(h.retry).toHaveBeenCalled(); });
