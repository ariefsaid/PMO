import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import type { WorkOrderRow } from '@/src/lib/db/workOrders';

const h = vi.hoisted(() => ({ list: [] as WorkOrderRow[] }));
vi.mock('@/src/hooks/useWorkOrders', () => ({ useProjectWorkOrders: () => ({ data: h.list, isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useWorkOrderBilling', () => ({ useWorkOrderBilling: () => ({}), useWorkOrderAcceptanceAge: () => ({}) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Finance', effectiveRole: 'Finance' }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u-1', org_id: 'org-1' }, role: 'Finance' }) }));

import { BillingMilestonesBlock } from '../BillingMilestonesBlock';
import { FinanceI18nTestProvider } from '@/test/financeI18nTestProvider';

const wo = (id: string, status: WorkOrderRow['status']): WorkOrderRow => ({
  id, org_id: 'org-1', project_id: 'p1', wo_number: id, client_po_number: null, title: id,
  description: null, status, order_value: 1000, currency: 'USD', tax_treatment: 'exclusive', tax_amount: 0,
  tax_rate: null, tax_template: null, tax_base_numerator: 1, tax_base_denominator: 1, order_date: null,
  start_date: null, end_date: null, order_value_set_by: null, order_value_set_at: null,
  issued_by: null, issued_at: null, over_commit_ack_by: null, over_commit_ack_at: null,
  closed_at: null, cancelled_at: null, created_at: '2026-08-01T00:00:00Z',
} as WorkOrderRow);
const Probe = () => <output data-testid="route-probe">{useLocation().pathname + useLocation().search}</output>;

describe('Billing milestones floor', () => {
  it('opens the active SPK filter from the overview count', async () => {
    h.list = [wo('wo-1', 'Issued'), wo('wo-2', 'Draft')];
    render(
      <MemoryRouter initialEntries={['/projects/p1/overview']}>
        <FinanceI18nTestProvider>
          <Routes>
            <Route path="/projects/p1/overview" element={<><BillingMilestonesBlock projectId="p1" /><Probe /></>} />
            <Route path="/projects/p1/orders" element={<Probe />} />
          </Routes>
        </FinanceI18nTestProvider>
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole('link', { name: /2 billing milestones/i }));
    expect(screen.getByTestId('route-probe')).toHaveTextContent('/projects/p1/orders?status=active');
  });
});
