import { beforeEach, describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import React from 'react';

const h = vi.hoisted(() => ({
  enabled: true,
  transfer: {
    id: 'x1', number: 'WOT-7', projectId: 'p1', warehouseId: 'w1', fromWorkOrderId: 'wa', toWorkOrderId: 'wb',
    note: 'Leftover rebar', occurredOn: '2026-11-20', createdBy: 'me', createdAt: '2026-11-20T00:00:00Z',
    halves: [
      { id: 'd1', number: 'SD-1', kind: 'return' as const, status: 'Posted', workOrderId: 'wa' },
      { id: 'd2', number: 'SD-2', kind: 'issue' as const, status: 'Posted', workOrderId: 'wb' },
    ],
  },
}));

vi.mock('@/src/hooks/useOrgSwitch', () => ({ useOrgSwitch: () => ({ data: h.enabled }) }));
vi.mock('@/src/hooks/useStockWorkOrderTransfer', () => ({
  useWoTransfer: () => ({ data: h.transfer, isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useWorkOrderRecord', () => ({
  useWorkOrder: (id?: string) => ({ data: { wo_number: id === 'wa' ? 'WO-1' : 'WO-2', title: 'Slab' } }),
}));

import StockWorkOrderTransferDetail from './StockWorkOrderTransferDetail';

beforeEach(() => { h.enabled = true; });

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
