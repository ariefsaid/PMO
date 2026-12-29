import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { WorkOrderStep } from '@/src/lib/db/workOrderBillingSteps';
const h = vi.hoisted(() => ({ error: true, retry: vi.fn(), steps: [] as unknown[], orders: undefined as unknown, ordersAsked: vi.fn() }));
vi.mock('@/src/auth/AuthContext', async () => ({ AuthContext: (await import('react')).createContext({}) }));
vi.mock('@/src/hooks/useBillingSteps', () => ({ useWorkOrderSteps: () => ({ isError: h.error, isPending: false, refetch: h.retry, data: h.steps }) }));
vi.mock('@/src/hooks/useWorkOrders', () => ({ useProjectWorkOrders: (...args: unknown[]) => { h.ordersAsked(...args); return { data: h.orders }; } }));
import { ClaimWorkOrderSteps } from './ClaimWorkOrderSteps';

const step = (position: number, name: string, over: Partial<WorkOrderStep> = {}): WorkOrderStep => ({
  id: `s${position}`, workOrderId: 'wo1', projectId: 'p1', position, name, ownerRoleKey: null, assigneeId: null, assigneeName: null,
  targetDays: null, optional: false, startedOn: null, doneOn: null, skippedOn: null, documents: [], ...over,
});
const show = () => render(<MemoryRouter><ClaimWorkOrderSteps workOrderId="wo1" /></MemoryRouter>);
const block = () => screen.getByTestId('claim-wo-steps');

describe('Claim work order steps', () => {
  beforeEach(() => { h.error = false; h.steps = []; h.orders = [{ id: 'other', wo_number: 'WO-999' }, { id: 'wo1', wo_number: 'WO-014' }]; h.ordersAsked.mockClear(); });

  it('offers retry for failed steps and keeps genuine empty results empty', () => {
    h.error = true;
    const content = <QueryClientProvider client={new QueryClient()}><MemoryRouter><ClaimWorkOrderSteps workOrderId="wo1" /></MemoryRouter></QueryClientProvider>;
    const view = render(content);
    fireEvent.click(screen.getByRole('button', { name: /try again|retry/i }));
    expect(h.retry).toHaveBeenCalled();
    h.error = false;
    view.rerender(<QueryClientProvider client={new QueryClient()}><MemoryRouter><ClaimWorkOrderSteps workOrderId="wo1" /></MemoryRouter></QueryClientProvider>);
    expect(screen.queryByTestId('claim-wo-steps')).not.toBeInTheDocument();
  });

  it('names the work order, says which list holds the invoice and shows each step with its status', () => {
    h.steps = [
      step(1, 'Contract signed', { startedOn: '2026-11-01', doneOn: '2026-11-02' }),
      step(2, 'Entry permit', { optional: true, startedOn: '2026-11-02', skippedOn: '2026-11-09' }),
      step(3, 'QS check', { startedOn: '2026-11-09' }),
      step(4, 'Tax papers'),
    ];
    show();
    expect(within(block()).getByRole('heading', { name: 'Work order billing steps WO-014' })).toBeInTheDocument();
    expect(block()).toHaveTextContent('guide');
    expect(block()).toHaveTextContent("This list belongs to the work order and does not hold the invoice. The claim's stages above hold it. Each list has its own progress.");
    expect(block()).toHaveTextContent('2 of 4 steps finished · now: QS check');
    expect(block().querySelector('details')).toHaveAttribute('open');
    const rows = within(block()).getAllByRole('listitem');
    expect(rows).toHaveLength(4);
    expect(rows[0]).toHaveTextContent(/Contract signed.*Done/);
    expect(rows[1]).toHaveTextContent(/Entry permit.*Skipped/);
    expect(rows[2]).toHaveTextContent(/QS check.*Current/);
    expect(rows[3]).toHaveTextContent(/Tax papers.*Not yet open/);
  });

  it('is read-only: only the link and the disclosure can be operated', () => {
    h.steps = [step(1, 'QS check', { startedOn: '2026-11-09' })];
    show();
    expect(block().querySelectorAll('button, input, select, textarea, [role="checkbox"], [role="button"]')).toHaveLength(0);
    expect(block().querySelectorAll('summary')).toHaveLength(1);
    const links = within(block()).getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', '/work-orders/wo1/billing');
  });

  it('counts only the steps the viewer receives: a hidden step leaves no trace', () => {
    // Position 2 is hidden from the role, so the read does not return it.
    h.steps = [step(1, 'Contract signed', { startedOn: '2026-11-01', doneOn: '2026-11-02' }), step(3, 'QS check', { startedOn: '2026-11-09' })];
    show();
    expect(block()).toHaveTextContent('1 of 2 steps finished');
    expect(within(block()).getAllByRole('listitem')).toHaveLength(2);
    expect(block()).not.toHaveTextContent('3');
  });

  it.each([[6, true], [7, false]])('with %i steps the list starts open: %s', (count, open) => {
    h.steps = Array.from({ length: count }, (_, i) => step(i + 1, `Step ${i + 1}`));
    show();
    expect(block().querySelector('details')?.hasAttribute('open')).toBe(open);
  });

  it('says every step is finished and starts closed when none is left', () => {
    h.steps = [step(1, 'Contract signed', { startedOn: '2026-11-01', doneOn: '2026-11-02' }), step(2, 'Entry permit', { startedOn: '2026-11-02', skippedOn: '2026-11-09' })];
    show();
    expect(block()).toHaveTextContent('Every billing step is finished.');
    expect(block()).not.toHaveTextContent('2 of 2');
    expect(block().querySelector('details')).not.toHaveAttribute('open');
  });

  it.each([['the orders are not loaded', undefined], ['the order has no number', [{ id: 'wo1', wo_number: null }]]])('keeps the plain title when %s', (_, orders) => {
    h.orders = orders;
    h.steps = [step(1, 'QS check', { startedOn: '2026-11-09' })];
    show();
    expect(within(block()).getByRole('heading', { name: 'Work order billing steps' })).toBeInTheDocument();
  });

  it('takes the number from the orders the drawer\'s page already loaded, never from a read of its own', () => {
    h.steps = [step(1, 'QS check', { startedOn: '2026-11-09' })];
    show();
    expect(h.ordersAsked).toHaveBeenCalledWith('p1', false);
    expect(h.ordersAsked.mock.calls.every(([, enabled]) => enabled === false)).toBe(true);
  });
});
