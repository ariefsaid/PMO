import { beforeEach, describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import React from 'react';

const h = vi.hoisted(() => ({
  enabled: true,
  read: null as null | Record<string, unknown>,
  document: { data: undefined as unknown, isPending: false, isError: false, refetch: vi.fn() },
  documentId: vi.fn(),
  transfer: {
    id: 'x1', number: 'WOT-7', projectId: 'p1', warehouseId: 'w1', fromWorkOrderId: 'wa', toWorkOrderId: 'wb',
    note: 'Leftover rebar', occurredOn: '2026-11-20', createdBy: 'me', createdAt: '2026-11-20T00:00:00Z',
    halves: [
      { id: 'd1', number: 'SD-1', kind: 'return' as const, status: 'Posted', workOrderId: 'wa' },
      { id: 'd2', number: 'SD-2', kind: 'issue' as const, status: 'Posted', workOrderId: 'wb' },
    ],
  },
}));

vi.mock('@/src/hooks/useOrgSwitch', () => ({ useOrgSwitch: () => h.read ?? { data: h.enabled } }));
vi.mock('@/src/hooks/useStockWorkOrderTransfer', () => ({
  useWoTransfer: () => ({ data: h.transfer, isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useStock', () => ({ useStockDocument: (id?: string) => { h.documentId(id); return h.document; } }));
vi.mock('@/src/hooks/useWorkOrderRecord', () => ({
  useWorkOrder: (id?: string) => ({ data: { wo_number: id === 'wa' ? 'WO-1' : 'WO-2', title: 'Slab' } }),
}));

import StockWorkOrderTransferDetail from './StockWorkOrderTransferDetail';

beforeEach(() => {
  h.enabled = true;
  h.read = null;
  h.document = { data: { lines: [
    { id: 'l1', quantity: '4', item: { code: 'RB-12', name: 'Rebar 12 mm', unit: { code: 'pc', whole_only: true } } },
    { id: 'l2', quantity: '1250.5', item: { code: 'CBL', name: 'Cable', unit: { code: 'm', whole_only: false } } },
  ] }, isPending: false, isError: false, refetch: vi.fn() };
});

const mount = () => render(
  <MemoryRouter initialEntries={['/stock/work-order-transfer/x1']}>
    <Routes>
      <Route path="/stock/work-order-transfer/:transferId" element={<StockWorkOrderTransferDetail />} />
    </Routes>
  </MemoryRouter>,
);

// Role-job (owner 2026-11-24): a keeper opens the move they made and finds both documents — the record
// now has the shared header and trail (map #3277 rules 9–10) instead of a bare page title.
describe('JOB-SPK-TRANSFER a keeper opens the transfer record', () => {
  it('reads the move between the two work orders and follows either document', () => {
    mount();
    expect(screen.getByRole('heading', { name: /WOT-7/ })).toBeInTheDocument();
    expect(screen.getByText('Recorded')).toBeInTheDocument();
    expect(screen.getByText('WO-1 - Slab')).toBeInTheDocument();
    expect(screen.getByText('WO-2 - Slab')).toBeInTheDocument();
    expect(screen.getByText('Leftover rebar')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'SD-1' })).toHaveAttribute('href', '/stock/documents/d1');
    expect(screen.getByRole('link', { name: 'SD-2' })).toHaveAttribute('href', '/stock/documents/d2');
  });

  it('#3854 reads which items moved and how much of each', () => {
    mount();
    expect(h.documentId).toHaveBeenCalledWith('d2');
    const moved = screen.getByTestId('work-order-transfer-items');
    expect(moved).toHaveTextContent('Rebar 12 mm · RB-124 pc');
    expect(moved).toHaveTextContent('Cable · CBL1,250.5 m');
  });

  it('#3854 items that cannot be read say so and can be tried again; the move itself stays', async () => {
    h.document = { data: undefined, isPending: false, isError: true, refetch: vi.fn() };
    mount();
    expect(screen.getByText('WO-1 - Slab')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
    expect(h.document.refetch).toHaveBeenCalled();
  });

  it('T3 the transfer renders inside the record shell', () => {
    mount();
    expect(screen.getByTestId('record-shell')).toHaveTextContent('WOT-7');
  });

  it('with the module off, says so and still offers the way back', () => {
    h.enabled = false;
    mount();
    expect(screen.getByRole('button', { name: /Back to/ })).toBeInTheDocument();
  });
});

describe('#3546 the transfer setting is still being read, or its read failed', () => {
  it('while the setting is read the record shows loading, never that transfers are off', () => {
    h.read = { data: undefined, isPending: true, isError: false, isFetching: true, refetch: vi.fn() };
    mount();
    expect(screen.getByTestId('liststate-loading')).toBeInTheDocument();
    expect(screen.queryByText('Work-order transfers are off')).not.toBeInTheDocument();
  });
  it('a failed read of the setting names it and Retry reads the setting only', () => {
    const refetch = vi.fn();
    h.read = { data: undefined, isPending: false, isError: true, isFetching: false, refetch };
    mount();
    expect(screen.getByText('The work-order transfer setting could not be loaded.')).toBeInTheDocument();
    expect(screen.queryByText('Work-order transfers are off')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(refetch).toHaveBeenCalledOnce();
    expect(h.document.refetch).not.toHaveBeenCalled();
  });
});
