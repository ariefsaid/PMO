import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const state = vi.hoisted(() => ({ result: { data: [{ boqItemId: 'b1', itemCode: 'A', description: 'Pipe', unit: 'm', scopeQty: 10, progressQty: null, measuredQty: 7, billedQty: 4, billedAmount: 400, unbilledQty: null, surplusQty: 0, status: 'partly_billed' }], total: 1 as number | null, hasMore: false, hasSharedProgress: true, isError: false, isPending: false, isFetching: false, refetch: vi.fn() }, pages: [] as number[] }));
vi.mock('@/src/hooks/useBillingStages', () => ({ useBillingReconciliation: (_p: string, _w: string | null, page: number) => { state.pages.push(page); return state.result; } }));
import { BillingReconciliation } from '../BillingReconciliation';

beforeEach(() => { state.result.isError = false; state.result.isPending = false; state.result.isFetching = false; state.result.hasMore = false; state.result.total = 1; state.result.refetch.mockReset(); state.pages.length = 0; });

describe('BillingReconciliation', () => {
  it('offers retry after the reconciliation read fails', async () => {
    state.result.isError = true;
    const user = userEvent.setup();
    render(<BillingReconciliation projectId="p1" workOrderId={null} currency="IDR" />);
    expect(screen.getByRole('alert')).toHaveTextContent('Reconciliation could not be loaded.');
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(state.result.refetch).toHaveBeenCalled();
  });
  it('does not present stale numbers while refreshing the reconciliation', () => {
    state.result.isFetching = true;
    render(<BillingReconciliation projectId="p1" workOrderId={null} currency="IDR" />);
    expect(screen.getByText('Loading reconciliation…')).toBeInTheDocument();
    expect(screen.queryByText('Pipe')).not.toBeInTheDocument();
    state.result.isFetching = false;
  });
  it('shows progress, measured and billed quantities without inventing unknown progress', () => {
    render(<BillingReconciliation projectId="p1" workOrderId="w1" currency="IDR" />);
    expect(screen.getByText('Pipe')).toBeInTheDocument();
    expect(screen.getByText('7')).toBeInTheDocument();
    expect(screen.getByText('4')).toBeInTheDocument();
    expect(screen.getAllByText('Unknown')).toHaveLength(2);
    expect(screen.getByText('Partly billed')).toBeInTheDocument();
    expect(screen.getByText('Progress for shared items is recorded at project level.')).toBeInTheDocument();
  });
  it('moves the project reconciliation to the next server page', async () => {
    state.result.hasMore = true; state.result.total = 120;
    render(<BillingReconciliation projectId="p1" workOrderId={null} currency="IDR" />);
    expect(screen.getByText('Progress for shared items is recorded at project level.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(state.pages.at(-1)).toBe(1);
    expect(screen.getByText('Progress for shared items is recorded at project level.')).toBeInTheDocument();
  });
  it('goes back to the last page when lines were removed since', async () => {
    state.result.hasMore = true; state.result.total = 120;
    const view = render(<BillingReconciliation projectId="p1" workOrderId={null} currency="IDR" />);
    await userEvent.click(screen.getByRole('button', { name: 'Page 3' }));
    expect(state.pages.at(-1)).toBe(2);
    state.result.hasMore = false; state.result.total = 60;
    view.rerender(<BillingReconciliation projectId="p1" workOrderId={null} currency="IDR" />);
    expect(state.pages.at(-1)).toBe(1);
  });
});
