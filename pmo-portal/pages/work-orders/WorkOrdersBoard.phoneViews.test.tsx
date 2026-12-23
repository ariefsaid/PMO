/** #3488 (client QA PMO-005): on a narrow screen the SPK status views are one dropdown, so none is cut off. */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { DashboardRow } from '@/src/lib/workOrderDashboard';

const row = (id: string, status: DashboardRow['status']): DashboardRow => ({
  id, wo_number: id.toUpperCase(), title: id, status, project_id: 'p1', project_name: 'Tower A', end_date: '2026-12-10',
  disciplineIds: [], progress: 100, billing: { currency: 'USD', invoiced: 100, orderNet: 400, complete: true },
  cost: { currency: 'USD', direct: '100', plan: '200' }, openSteps: 0, late: 0,
});
const h = vi.hoisted(() => ({ rows: [] as DashboardRow[] }));

vi.mock('@/src/hooks/useWorkOrderBilling', () => ({ useWorkOrderBilling: () => ({ data: [], isPending: false, isError: false }) }));
vi.mock('@/src/hooks/useWorkOrderDashboard', () => ({
  useWorkOrderDashboard: () => ({
    rows: h.rows, disciplines: [{ id: 'd1', name: 'Civil' }], isPending: false, isError: false, refetch: vi.fn(),
    figuresPending: false, figuresError: false, retryFigures: vi.fn(), canBilling: true, costState: 'shown',
  }),
}));
vi.mock('@/src/hooks/useWorkOrders', () => ({ useProjectWorkOrders: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useWorkOrderAcceptances', () => ({
  useProjectWorkOrderLines: () => ({ data: [], isPending: false, isError: false }),
  useWorkOrderAcceptances: () => ({ data: [], isPending: false, isError: false }),
}));
vi.mock('@/src/hooks/useTasks', () => ({ useTasks: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'viewer-1', org_id: 'org-1' } }) }));
vi.mock('@/src/auth/useFeature', () => ({ useFeature: () => false }));
vi.mock('@/src/hooks/useWorkOrderProjectChoices', () => ({ useWorkOrderProjectChoices: () => ({ data: [], isError: false }) }));
vi.mock('./WorkOrderProjectPanels', () => ({ WorkOrderProjectPanels: () => null }));
vi.mock('./NewWorkOrderModal', () => ({ NewWorkOrderModal: () => null }));
vi.mock('@/src/hooks/useIsDesktop', () => ({ useIsDesktop: () => false }));
vi.mock('../project-detail/WorkOrderImport', () => ({ WorkOrderImport: () => <button type="button">Import work orders</button> }));

import { WorkOrdersBoard } from './WorkOrdersBoard';


const LocationProbe = () => {
  const location = useLocation();
  return <output data-testid="route-search">{location.search}</output>;
};

describe('SPK status views on a phone', () => {
  it('shows every view in one Status filter with its count, and picking Cancelled writes status=Cancelled', async () => {
    h.rows = [row('wo-1', 'Draft'), row('wo-2', 'Issued'), row('wo-3', 'Cancelled')];
    render(<MemoryRouter initialEntries={['/work-orders']}><ToastProvider><LocationProbe /><WorkOrdersBoard /></ToastProvider></MemoryRouter>);
    await userEvent.click(screen.getByRole('button', { name: /Filters/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Add filter' }, { timeout: 5000 }));
    await userEvent.click(await screen.findByRole('option', { name: 'Status' }));
    await userEvent.click(await screen.findByRole('option', { name: 'is' }));
    expect(await screen.findByRole('option', { name: 'All 3' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('option', { name: 'Cancelled 1' }));
    expect(screen.getByTestId('route-search').textContent).toContain('status=Cancelled');
    expect(screen.getByTestId('list-filter-chips')).toHaveTextContent('Cancelled 1');
  });
});
