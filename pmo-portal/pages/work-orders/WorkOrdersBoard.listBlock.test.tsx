/**
 * The SPK list on the assembled list block (#3278): the header, the view pills, the summary strip's
 * filter, the column sort and the column chooser. The module list and a project's SPK tab share this
 * component, so the reference composition is asserted once here.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import type { DashboardRow } from '@/src/lib/workOrderDashboard';

const h = vi.hoisted(() => ({ rows: [] as DashboardRow[] }));

vi.mock('@/src/hooks/useWorkOrderDashboard', () => ({
  useWorkOrderDashboard: () => ({
    rows: h.rows, disciplines: [{ id: 'd1', name: 'Civil' }], isPending: false, isError: false, refetch: vi.fn(),
    figuresPending: false, figuresError: false, retryFigures: vi.fn(), canBilling: true, costState: 'shown',
  }),
}));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'viewer-1', org_id: 'org-1' } }) }));
vi.mock('@/src/auth/useFeature', () => ({ useFeature: () => false }));
vi.mock('@/src/hooks/useWorkOrderProjectChoices', () => ({ useWorkOrderProjectChoices: () => ({ data: [], isError: false }) }));
vi.mock('./WorkOrderProjectPanels', () => ({ WorkOrderProjectPanels: () => null }));
vi.mock('./NewWorkOrderModal', () => ({ NewWorkOrderModal: () => null }));
vi.mock('../project-detail/WorkOrderImport', () => ({ WorkOrderImport: () => <button type="button">Import work orders</button> }));

import { WorkOrdersBoard } from './WorkOrdersBoard';

const row = (id: string, title: string, status: DashboardRow['status'], late = 0): DashboardRow => ({
  id, wo_number: id.toUpperCase(), title, status, project_id: 'p1', project_name: 'Tower A', end_date: '2026-12-10',
  disciplineIds: [], progress: 100, billing: { currency: 'USD', invoiced: 100, orderNet: 400, complete: true },
  cost: { currency: 'USD', direct: '100', plan: '200' }, openSteps: 0, late,
});

const LocationProbe = () => {
  const location = useLocation();
  return <output data-testid="route-search">{location.pathname}{location.search}</output>;
};

const renderBoard = (url = '/work-orders') => render(
  <MemoryRouter initialEntries={[url]}><LocationProbe /><WorkOrdersBoard /></MemoryRouter>,
);

const rowTitles = () => screen.getAllByRole('row').slice(1).map((row) => within(row).getByRole('link').textContent);

beforeEach(() => {
  window.localStorage.clear();
  h.rows = [
    row('wo-1', 'Bridge work', 'Draft', 2),
    row('wo-2', 'Pump work', 'Issued', 0),
  ];
});
afterEach(() => { window.localStorage.clear(); });

describe('the SPK list on the block', () => {
  it('offers the header controls, the view pills, Export & import and the summary figures', () => {
    renderBoard();
    const header = screen.getByTestId('list-page-header');
    expect(within(header).getByRole('button', { name: 'Export & import' })).toBeInTheDocument();
    expect(within(header).getByRole('button', { name: 'New work order' })).toBeInTheDocument();
    // The status bar is the view pills now: All, Late, Over budget, then the four statuses.
    for (const name of ['All', 'Late', 'Over budget', 'Draft', 'Issued', 'Closed', 'Cancelled']) {
      expect(screen.getByRole('tab', { name })).toBeInTheDocument();
    }
    // The strip's money and the two exceptions.
    expect(screen.getByText('Order value')).toBeInTheDocument();
    expect(screen.getByTestId('work-orders-tile-late')).toBeInTheDocument();
  });

  it('narrows to the rows a view pill names, and keeps the view in the address', async () => {
    renderBoard();
    await userEvent.click(screen.getByRole('tab', { name: 'Draft' }));
    expect(rowTitles()).toEqual(['WO-1']);
    expect(screen.getByTestId('route-search')).toHaveTextContent('status=Draft');
  });

  it('applies the view a summary figure names, and clears it on a second click', async () => {
    renderBoard();
    await userEvent.click(screen.getByTestId('work-orders-tile-late'));
    expect(rowTitles()).toEqual(['WO-1']);
    expect(screen.getByTestId('route-search')).toHaveTextContent('status=late');
    await userEvent.click(screen.getByTestId('work-orders-tile-late'));
    expect(rowTitles()).toEqual(['WO-1', 'WO-2']);
    expect(screen.getByTestId('route-search')).not.toHaveTextContent('status=late');
  });

  it('sorts by a column header and remembers a hidden column across a reload', async () => {
    const { unmount } = renderBoard();
    const progressHeader = screen.getByRole('columnheader', { name: 'Progress' });
    await userEvent.click(within(progressHeader).getByRole('button'));
    expect(progressHeader).toHaveAttribute('aria-sort', 'ascending');
    // Both rows read 100%, so order is unchanged — the header owns the sort state, which is the point.

    await userEvent.click(screen.getByRole('button', { name: /columns/i }));
    await userEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Progress' }));
    expect(screen.queryByRole('columnheader', { name: 'Progress' })).toBeNull();

    unmount();
    renderBoard();
    expect(screen.queryByRole('columnheader', { name: 'Progress' })).toBeNull();
  });

  it('shows the pager at the bottom of the list', () => {
    renderBoard();
    expect(screen.getByRole('navigation', { name: /pagination/i })).toBeInTheDocument();
  });
});
