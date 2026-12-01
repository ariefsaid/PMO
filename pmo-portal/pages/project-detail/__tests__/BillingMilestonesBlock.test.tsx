import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';
import { MemoryRouter } from 'react-router';
import type { WorkOrderRow } from '@/src/lib/db/workOrders';

type Q = { data: WorkOrderRow[] | undefined; isPending: boolean; isError: boolean; refetch: ReturnType<typeof vi.fn> };
const q = (data: WorkOrderRow[] | undefined = []): Q => ({ data, isPending: false, isError: false, refetch: vi.fn() });
const h = vi.hoisted(() => ({ list: {} as Q, role: 'Finance' as string }));
vi.mock('@/src/hooks/useWorkOrders', () => ({ useProjectWorkOrders: () => h.list }));
vi.mock('@/src/hooks/useWorkOrderBilling', () => ({
  useWorkOrderBilling: () => { throw new Error('Overview counts do not read billing details'); },
  useWorkOrderAcceptanceAge: () => { throw new Error('Overview counts do not read acceptance age'); },
}));
vi.mock('@/src/hooks/useProjectMoneyScope', () => ({ useMayViewProjectMoney: () => h.role !== 'Engineer' }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.role, effectiveRole: h.role }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u-1', org_id: 'org-1' }, role: h.role }) }));

import { BillingMilestonesBlock } from '../BillingMilestonesBlock';
import { FinanceI18nTestProvider } from '@/test/financeI18nTestProvider';

const wo = (over: Partial<WorkOrderRow> = {}): WorkOrderRow => ({
  id: 'wo-1', org_id: 'org-1', project_id: 'p1', wo_number: 'WO-1', client_po_number: null, title: 'Phase 1 fabrication',
  description: null, status: 'Issued', order_value: 1000, currency: 'USD', tax_treatment: 'exclusive', tax_amount: 0,
  tax_rate: null, tax_template: null, tax_base_numerator: 1, tax_base_denominator: 1, order_date: null,
  start_date: null, end_date: null, order_value_set_by: null, order_value_set_at: null,
  issued_by: null, issued_at: null, over_commit_ack_by: null, over_commit_ack_at: null,
  closed_at: null, cancelled_at: null, created_at: '2026-08-01T00:00:00Z', ...over,
}) as WorkOrderRow;

const renderBlock = (role = 'Finance', empty?: 'panel' | 'none' | 'line') => {
  h.role = role;
  return render(
    <MemoryRouter><FinanceI18nTestProvider><BillingMilestonesBlock projectId="p1" empty={empty} /></FinanceI18nTestProvider></MemoryRouter>,
  );
};

beforeEach(() => {
  h.list = q([wo(), wo({ id: 'wo-2', status: 'Draft' }), wo({ id: 'wo-3', status: 'Cancelled' })]);
});

describe('BillingMilestonesBlock project overview count', () => {
  it('links the non-cancelled count to the active project SPKs', () => {
    renderBlock();
    expect(screen.getByRole('link', { name: /2 billing milestones/i })).toHaveAttribute('href', '/projects/p1/orders?status=active');
    expect(screen.queryByText('Phase 1 fabrication')).not.toBeInTheDocument();
  });

  it('keeps the compact money-position line as the same filtered count', () => {
    renderBlock('Finance', 'line');
    expect(screen.getByRole('link', { name: /2 billing milestones/i })).toHaveAttribute('href', '/projects/p1/orders?status=active');
  });

  it('hides money scoped counts from roles without project money access', () => {
    const { container } = renderBlock('Engineer');
    expect(container).toBeEmptyDOMElement();
  });

  it('links the empty state to the project SPKs', () => {
    h.list = q([]);
    renderBlock();
    expect(screen.getByRole('link', { name: 'Open SPKs' })).toHaveAttribute('href', '/projects/p1/orders');
  });
});
