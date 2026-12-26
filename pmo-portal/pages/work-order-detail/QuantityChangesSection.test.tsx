import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import React from 'react';

/** #2578 the work order's quantity change section: the count beside the limit, the doorway, and who sees a Raise button (AC-QCR-006). */
const h = vi.hoisted(() => ({
  sharedError: false, fallback: [] as unknown[], fallbackEnabled: [] as boolean[],
  may: true, budget: { request_count: 2, request_limit: 2 as number | null },
  list: [{ id: 'q1', created_at: '2026-03-10T08:00:00Z', author_name: 'Pat PM', status: 'draft' }] as unknown[], over: [{ boq_item_id: 'b1', open_request_id: null, earning_basis: 'unit_rate' }] as unknown[], allocated: [{ boq_item_id: 'b1' }] as unknown[],
}));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => h.may }));
vi.mock('@/src/hooks/useQuantityChanges', () => ({
  useQuantityChangeRequests: () => ({ data: { rows: h.list, hasMore: false }, isPending: false, isError: false, refetch: vi.fn() }),
  useWorkOrderRequestBudget: () => ({ data: h.budget }),
  useOverContract: () => ({ data: h.over }),
  useWorkOrderAllocatedLines: (_id: string, enabled = true) => { h.fallbackEnabled.push(enabled); return { data: enabled ? h.fallback : undefined }; },
}));
vi.mock('@/src/hooks/useWorkOrderRecord', () => ({ useWorkOrderAllocations: () => (h.sharedError ? { data: undefined, isError: true } : { data: h.allocated, isError: false }) }));
vi.mock('../quantityChanges/RaiseQuantityChangeDialog', () => ({ RaiseQuantityChangeDialog: () => null }));

import { QuantityChangesSection } from './QuantityChangesSection';

const renderIt = (status = 'Issued') => render(<MemoryRouter><QuantityChangesSection workOrderId="w1" projectId="p1" status={status} /></MemoryRouter>);

beforeEach(() => {
  h.sharedError = false; h.fallback = []; h.fallbackEnabled = [];
  h.may = true; h.budget = { request_count: 2, request_limit: 2 };
  h.over = [{ boq_item_id: 'b1', open_request_id: null, earning_basis: 'unit_rate' }]; h.allocated = [{ boq_item_id: 'b1' }];
});

describe('QuantityChangesSection', () => {
  it('W4 shares the page allocation read and reads its own copy only when that read failed', () => {
    const view = renderIt();
    expect(h.fallbackEnabled.every((e) => e === false)).toBe(true);
    view.unmount();
    h.sharedError = true; h.fallback = [{ boq_item_id: 'b1' }]; h.fallbackEnabled = [];
    renderIt();
    expect(h.fallbackEnabled.at(-1)).toBe(true);
  });

  it('shows the request count beside the limit and says when it is reached; the raise action is disabled', () => {
    renderIt();
    expect(screen.getByTestId('wo-qcr-count').textContent).toMatch(/2 \/ 2/);
    expect(screen.getByTestId('wo-qcr-count').textContent).toMatch(/reached its request limit/);
    expect(screen.getByRole('button', { name: 'Request a quantity change' })).toBeDisabled();
  });

  it('offers the raise action under the limit, and links to the project list', () => {
    h.budget = { request_count: 1, request_limit: null };
    renderIt();
    expect(screen.getByRole('button', { name: 'Request a quantity change' })).toBeEnabled();
    expect(screen.getByTestId('wo-qcr-all')).toHaveAttribute('href', '/quantity-changes?project=p1');
    expect(screen.getByText(/1 contract lines over their quantity/)).toBeInTheDocument();
  });

  it('lists the requests on the shared list block: search narrows them, Group sections them, Export is offered (#3282)', async () => {
    h.list = [
      { id: 'q1', created_at: '2026-03-10T08:00:00Z', author_name: 'Pat PM', status: 'draft' },
      { id: 'q2', created_at: '2026-03-11T08:00:00Z', author_name: 'Sari Eng', status: 'approved' },
    ];
    const user = userEvent.setup();
    renderIt();

    expect(within(screen.getByTestId('list-page-header')).getByRole('button', { name: /export & import/i })).toBeInTheDocument();

    await user.type(screen.getByLabelText(/Search quantity change requests/i), 'Sari');
    expect(screen.queryByText('Pat PM')).not.toBeInTheDocument();
    expect(screen.getByText('Sari Eng')).toBeInTheDocument();

    await user.clear(screen.getByLabelText(/Search quantity change requests/i));
    await user.selectOptions(screen.getByLabelText(/group by/i), 'status');
    expect(screen.getByRole('button', { name: /approved/i })).toBeInTheDocument();
  });

  it('a Closed work order cannot be raised on, and a role without permission sees no action', () => {
    const { unmount } = renderIt('Closed');
    expect(screen.queryByRole('button', { name: 'Request a quantity change' })).not.toBeInTheDocument();
    unmount();
    h.may = false;
    renderIt();
    expect(screen.queryByRole('button', { name: 'Request a quantity change' })).not.toBeInTheDocument();
  });

  it('#3136 counts only the over lines on this work order, the same lines the request offers', () => {
    h.budget = { request_count: 0, request_limit: 3 };
    h.over = [{ boq_item_id: 'b1', open_request_id: null, earning_basis: 'unit_rate' }, { boq_item_id: 'other-order', open_request_id: null, earning_basis: 'unit_rate' },
      { boq_item_id: 'b2', open_request_id: 'q9', earning_basis: 'unit_rate' }];
    h.allocated = [{ boq_item_id: 'b1' }, { boq_item_id: 'b2' }];
    renderIt();
    expect(screen.getByText(/2 contract lines over their quantity · 1 already requested/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Request a quantity change' })).toBeEnabled();
  });

  it('#3136 says nothing about over lines when the over line belongs to another work order', () => {
    h.over = [{ boq_item_id: 'other-order', open_request_id: null, earning_basis: 'unit_rate' }];
    renderIt();
    expect(screen.queryByText(/contract lines over their quantity/)).not.toBeInTheDocument();
  });
});

it('explains that bulk decisions are unavailable', () => {
  renderIt();
  expect(screen.getByText('Bulk decisions are unavailable. Review each item separately.')).toBeInTheDocument();
});
