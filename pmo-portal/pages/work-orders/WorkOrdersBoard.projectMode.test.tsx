import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import type { DashboardRow } from '@/src/lib/workOrderDashboard';
import { AfterFirstDataContext } from '@/src/components/shell/afterFirstDataContext';

const h = vi.hoisted(() => ({
  rows: [] as DashboardRow[],
  orders: [] as Array<Record<string, unknown>>,
  acceptances: [] as Array<Record<string, unknown>>,
  disciplines: [] as Array<{ id: string; name: string }>,
  canBilling: false,
  lineEnabled: [] as boolean[],
  acceptanceEnabled: [] as boolean[],
  billingEnabled: [] as boolean[],
  billing: [] as Array<Record<string, unknown>>,
  areas: [{ id: 'north', code: 'N', name: 'North', archived_at: null }],
  groups: [] as Array<{ id: string; code: string; name: string; archived_at: null }>,
}));
vi.mock('@/src/hooks/useWorkOrderBilling', () => ({ useWorkOrderBilling: (_id: string, enabled: boolean) => { h.billingEnabled.push(enabled); return { data: h.billing, isPending: false, isError: false }; } }));
vi.mock('@/src/hooks/useWorkOrderDashboard', () => ({ useWorkOrderDashboard: () => ({ rows: h.rows, lists: { areas: h.areas, groups: h.groups, liveAreas: h.areas.filter((entry) => !entry.archived_at), liveGroups: h.groups.filter((entry) => !entry.archived_at), hasLists: h.areas.length > 0 || h.groups.length > 0 }, disciplines: h.disciplines, isPending: false, isError: false, refetch: vi.fn(), figuresPending: false, figuresError: false, retryFigures: vi.fn(), canBilling: h.canBilling, costState: 'hidden' }) }));
vi.mock('@/src/hooks/useWorkOrders', () => ({ useProjectWorkOrders: () => ({ data: h.orders, isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useWorkOrderAcceptances', () => ({
  useProjectWorkOrderLines: (_projectId: string, enabled = true) => { h.lineEnabled.push(enabled); return { data: [], isPending: false, isError: false }; },
  useWorkOrderAcceptances: (_projectId: string, enabled = true) => { h.acceptanceEnabled.push(enabled); return { data: h.acceptances, isPending: false, isError: false }; },
}));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'pm-1' } }) }));
vi.mock('@/src/auth/useFeature', () => ({ useFeature: () => true }));
vi.mock('@/src/hooks/useWorkOrderProjectChoices', () => ({ useWorkOrderProjectChoices: () => ({ data: [], isError: false }) }));
vi.mock('@/src/hooks/useIsDesktop', () => ({ useIsDesktop: () => true }));
vi.mock('@/src/components/export/ExportButton', () => ({
  ExportButton: ({ columns }: { columns: Array<{ header: string }> }) => <button type="button" data-testid="work-order-export-columns">{columns.map(({ header }) => header).join(' · ')}</button>,
}));
vi.mock('@/src/hooks/useHidePrices', () => ({ useMaySeePrices: () => true }));
vi.mock('./WorkOrderProjectPanels', () => ({ WorkOrderProjectPanels: () => null }));
vi.mock('./NewWorkOrderModal', () => ({ NewWorkOrderModal: () => null }));
vi.mock('../project-detail/WorkOrderImport', () => ({ WorkOrderImport: () => <button type="button">Import work orders</button> }));

import { formatDay } from '@/src/lib/format';
import { WorkOrdersBoard } from './WorkOrdersBoard';
import { ProjectMoneyScopeContext } from '@/src/hooks/useProjectMoneyScope';

const row = (id: string, title: string): DashboardRow => ({
  id, wo_number: id.toUpperCase(), title, status: 'Issued', project_id: 'p1', project_name: 'Site', end_date: null,
  disciplineIds: ['d-electrical'], progress: null, billing: null, cost: null, openSteps: 0, late: 0, openTaskCount: 1,
});
const LocationProbe = () => {
  const location = useLocation();
  return <output data-testid="route-search">{location.pathname}{location.search}</output>;
};
const renderBoard = (url = '/projects/p1/orders') => render(
  <MemoryRouter initialEntries={[url]}><LocationProbe /><WorkOrdersBoard projectId="p1" projectCurrency="USD" projectManagerId="pm-1" /></MemoryRouter>,
);

beforeEach(() => {
  h.rows = [row('wo-1', 'Bridge work'), row('wo-2', 'Pump work')];
  h.orders = [
    { id: 'wo-1', wo_number: 'WO-1', title: 'Bridge work', status: 'Issued', area_id: 'north', group_id: null, project_id: 'p1' },
    { id: 'wo-2', wo_number: 'WO-2', title: 'Pump work', status: 'Issued', area_id: null, group_id: null, project_id: 'p1' },
  ];
  h.acceptances = [];
  h.canBilling = false;
  h.billing = [];
  h.groups = [];
  h.disciplines = [{ id: 'd-electrical', name: 'Electrical' }];
  h.lineEnabled.length = 0;
  h.acceptanceEnabled.length = 0;
  h.billingEnabled.length = 0;
});

describe('project WorkOrdersBoard', () => {
  it('shows the order status as one badge while retaining the billing milestone as text', () => {
    h.canBilling = true;
    h.billing = [{ workOrderId: 'wo-1', projectId: 'p1', status: 'Issued', currency: 'USD', orderNet: 100, invoiced: 0, pending: 0, paid: 0, remaining: 100, figuresComplete: true, lineCount: 1, unpaidCount: 0 }];
    renderBoard();
    const row = screen.getByText('Bridge work').closest('tr')!;
    const billing = within(row).getByTestId('billing-milestone-wo-1');
    expect(billing).toHaveTextContent('Planned');
    expect(billing.querySelector('[data-slot="badge"]')).toBeNull();
    expect(row.querySelectorAll('[data-slot="badge"]')).toHaveLength(1);
  });
  it('shows the order value without the billing read, but not on a project outside the money scope', () => {
    h.orders = h.orders.map((order) => ({ ...order, order_value: 750, currency: 'USD' }));
    const board = (inScope: boolean) => <MemoryRouter><ProjectMoneyScopeContext.Provider value={inScope}>
      <WorkOrdersBoard projectId="p1" projectCurrency="USD" projectManagerId="pm-1" />
    </ProjectMoneyScopeContext.Provider></MemoryRouter>;
    const { unmount } = render(board(true));
    expect(screen.getByTestId('wo-value-wo-1')).toHaveTextContent('750');
    unmount();
    render(board(false));
    expect(screen.getByText('Bridge work')).toBeInTheDocument();
    expect(screen.queryByTestId('wo-value-wo-1')).toBeNull();
    expect(screen.queryByRole('columnheader', { name: /order value/i })).toBeNull();
  });
  it('waits for first content to read billing, or starts it when row actions open', async () => {
    h.canBilling = true;
    render(<MemoryRouter><AfterFirstDataContext.Provider value={false}>
      <WorkOrdersBoard projectId="p1" projectCurrency="USD" projectManagerId="pm-1" />
    </AfterFirstDataContext.Provider></MemoryRouter>);
    expect(screen.getByText('Bridge work')).toBeInTheDocument();
    expect(h.billingEnabled.at(-1)).toBe(false);
    await userEvent.click(screen.getAllByRole('button', { name: 'Row actions' })[0]);
    await waitFor(() => expect(h.billingEnabled.at(-1)).toBe(true));
  });
  it('keeps the selected SPK in the address and offers its import action', async () => {
    renderBoard('/projects/p1/orders?wo=wo-1');
    expect(screen.getByTestId('route-search')).toHaveTextContent('wo=wo-1');
    expect(screen.getByText('Bridge work')).toBeInTheDocument();
    expect(screen.queryByText('Pump work')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Export & import' }));
    expect(await screen.findByRole('button', { name: 'Import work orders' })).toBeInTheDocument();
  });

  it('keeps the SPK import action available when the project has no SPKs yet', async () => {
    h.rows = [];
    h.orders = [];
    renderBoard();

    await userEvent.click(screen.getByRole('button', { name: 'Export & import' }));
    expect(await screen.findByRole('button', { name: 'Import work orders' })).toBeInTheDocument();
  });

  it('keeps the order title in the project SPK export', async () => {
    renderBoard();

    await userEvent.click(screen.getByRole('button', { name: 'Export & import' }));
    expect(screen.getByTestId('work-order-export-columns')).toHaveTextContent('Title');
  });

  it('shows the authoritative closing value for a closed SPK to billing readers', () => {
    h.canBilling = true;
    h.rows = [{ ...row('wo-1', 'Bridge work'), status: 'Closed' }];
    h.orders = [{ ...h.orders[0], status: 'Closed', closing_value: 49_850_000 }];
    renderBoard();

    expect(screen.getByTestId('wo-closing-wo-1')).toHaveTextContent(/49[,.]850[,.]000/);
  });

  it('groups project SPKs by area and links each open-task count to the SPK filter', async () => {
    renderBoard();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Group by' }), 'area');

    expect(screen.getByTestId('route-search')).toHaveTextContent('groupBy=area');
    const northGroup = screen.getByRole('button', { name: /North/ });
    const noAreaGroup = screen.getByRole('button', { name: /No area/ });
    expect(northGroup.closest('tr')?.nextElementSibling).toHaveTextContent('Bridge work');
    expect(noAreaGroup.closest('tr')?.nextElementSibling).toHaveTextContent('Pump work');
    // The open-task link column is in the column chooser, not on by default, so the last column is never cut.
    await userEvent.click(screen.getByRole('button', { name: /columns/i }));
    await userEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Open tasks' }));
    await userEvent.keyboard('{Escape}');
    const taskLinks = screen.getAllByRole('link', { name: 'Open tasks · 1' });
    expect(taskLinks.map((link) => link.getAttribute('href'))).toEqual([
      '/projects/p1/tasks?wo=wo-1',
      '/projects/p1/tasks?wo=wo-2',
    ]);
  });

  it('E09-REQ-18: the figures the phone card leaves out open in the drawer from the row menu', async () => {
    h.canBilling = true;
    h.rows = [{ ...row('wo-1', 'Bridge work'), status: 'Closed', end_date: '2026-12-20' }];
    h.orders = [{ ...h.orders[0], status: 'Closed', closing_value: 49_850_000, client_po_number: 'PO-77', order_date: '2026-11-02' }];
    renderBoard();
    await userEvent.click(screen.getByRole('button', { name: 'Row actions' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'View details' }));

    const facts = within(await screen.findByTestId('work-orders-drawer-facts'));
    for (const label of ['Customer PO', 'Area', 'Group', 'Order date', 'Order value', 'Billed', 'Closing value', 'Still missing', 'End']) expect(facts.getByText(label)).toBeInTheDocument();
    expect(facts.getByText('PO-77')).toBeInTheDocument();
    expect(facts.getByText('North')).toBeInTheDocument();
    expect(facts.getByTestId('wo-closing-wo-1')).toHaveTextContent(/49[,.]850[,.]000/);
    expect(facts.getByRole('link', { name: 'Open tasks · 1' })).toHaveAttribute('href', '/projects/p1/tasks?wo=wo-1');
    expect(screen.getByTestId('route-search')).toHaveTextContent('/projects/p1/orders');
  });

  it('loads row action details only after a person opens a row menu', async () => {
    renderBoard();

    expect(h.lineEnabled).toEqual([false]);
    expect(h.acceptanceEnabled).toEqual([false]);
    await userEvent.click(screen.getAllByRole('button', { name: 'Row actions' })[0]);

    await waitFor(() => {
      expect(h.lineEnabled.at(-1)).toBe(true);
      expect(h.acceptanceEnabled.at(-1)).toBe(true);
    });
  });

  it('keeps the Contract tab group-by option for SPK groups', async () => {
    h.groups = [{ id: 'structural', code: 'S', name: 'Structural', archived_at: null }];
    h.orders = [
      { ...h.orders[0], group_id: 'structural' },
      { ...h.orders[1], group_id: null },
    ];
    renderBoard();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Group by' }), 'group');

    expect(screen.getByTestId('route-search')).toHaveTextContent('groupBy=group');
    expect(screen.getByRole('button', { name: /Structural/ }).closest('tr')?.nextElementSibling).toHaveTextContent('Bridge work');
    expect(screen.getByRole('button', { name: /No group/ }).closest('tr')?.nextElementSibling).toHaveTextContent('Pump work');
  });

  it('keeps Active and Performance project views with their original SPK scopes', async () => {
    h.rows = [
      { ...row('wo-draft', 'Draft work'), status: 'Draft' },
      row('wo-issued', 'Issued work'),
      { ...row('wo-closed', 'Closed work'), status: 'Closed' },
      { ...row('wo-cancelled', 'Cancelled work'), status: 'Cancelled' },
    ];
    renderBoard();

    expect(screen.getByRole('tab', { name: 'Active' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Performance' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Active' }));
    expect(screen.getByText('Draft work')).toBeInTheDocument();
    expect(screen.queryByText('Cancelled work')).not.toBeInTheDocument();
    expect(screen.getByTestId('route-search')).toHaveTextContent('status=active');

    await userEvent.click(screen.getByRole('tab', { name: 'Performance' }));
    expect(screen.queryByText('Draft work')).not.toBeInTheDocument();
    expect(screen.getByText('Issued work')).toBeInTheDocument();
    expect(screen.getByText('Closed work')).toBeInTheDocument();
    expect(screen.getByTestId('route-search')).toHaveTextContent('status=performance');
  });

  it('AC-3283: project SPKs filter through shared chips while keeping status views', async () => {
    h.rows = [
      row('wo-1', 'Bridge work'),
      { ...row('wo-2', 'Pump work'), disciplineIds: [] },
    ];
    renderBoard('/projects/p1/orders?wo=wo-1&discipline=d-electrical');

    expect(screen.getByRole('tab', { name: 'Issued' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Order filter options' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Discipline filter options' })).toBeInTheDocument();
    expect(screen.getByText('Bridge work')).toBeInTheDocument();
    expect(screen.queryByText('Pump work')).not.toBeInTheDocument();
  });

  it('keeps work-order edits reachable from the project SPK list', async () => {
    h.rows = [{ ...row('wo-1', 'Bridge work'), status: 'Draft' }];
    h.orders = [{ ...h.orders[0], status: 'Draft' }];
    renderBoard();

    await userEvent.click(screen.getAllByRole('button', { name: 'Row actions' })[0]);
    await userEvent.click(screen.getByRole('menuitem', { name: 'Edit work order' }));

    expect(screen.getByTestId('route-search')).toHaveTextContent('/projects/p1/contract?wo=wo-1&action=edit');
  });

  it.each([
    ['Edit work order', 'edit'],
    ['Issue work order', 'issue'],
    ['Allocate contract lines', 'allocate'],
  ])('#3846 "%s" tells the Contract tab to return to this list', async (name, action) => {
    h.rows = [{ ...row('wo-1', 'Bridge work'), status: 'Draft' }];
    h.orders = [{ ...h.orders[0], status: 'Draft', issue_eligibility: 'allowed' }];
    renderBoard();

    await userEvent.click(screen.getByRole('button', { name: 'Row actions' }));
    await userEvent.click(screen.getByRole('menuitem', { name }));

    expect(screen.getByTestId('route-search').textContent).toBe(`/projects/p1/contract?wo=wo-1&action=${action}&from=orders`);
  });

  it('#3846 marks the row named in the address', () => {
    renderBoard('/projects/p1/orders?wo=wo-1');
    expect(screen.getByText('Bridge work').closest('tr')).toHaveAttribute('data-current', 'true');
  });

  it('#3846 the drawer shows the start date before the end date, and the open steps as a link', async () => {
    h.rows = [{ ...row('wo-1', 'Bridge work'), end_date: '2026-12-20', openSteps: 3, late: 2 }];
    h.orders = [{ ...h.orders[0], start_date: '2026-11-02' }];
    renderBoard();
    await userEvent.click(screen.getByRole('button', { name: 'Row actions' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'View details' }));

    const facts = await screen.findByTestId('work-orders-drawer-facts');
    const terms = within(facts).getAllByRole('term').map((term) => term.textContent);
    expect(terms.slice(-3)).toEqual(['Start', 'End', 'Still missing']);
    expect(within(facts).getByText('Start').parentElement).toHaveTextContent(formatDay('2026-11-02'));
    expect(within(facts).getByRole('link', { name: '3 billing steps open' })).toHaveAttribute('href', '/work-orders/wo-1/billing#billing-steps');
  });

  it('keeps issuing an eligible draft reachable from the project SPK list', async () => {
    h.rows = [{ ...row('wo-1', 'Bridge work'), status: 'Draft' }];
    h.orders = [{ ...h.orders[0], status: 'Draft', issue_eligibility: 'allowed' }];
    renderBoard();

    await userEvent.click(screen.getByRole('button', { name: 'Row actions' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Issue work order' }));

    expect(screen.getByTestId('route-search')).toHaveTextContent('/projects/p1/contract?wo=wo-1&action=issue');
  });

  it('keeps editing a draft BAST reachable from the project SPK list', async () => {
    h.rows = [row('wo-1', 'Bridge work')];
    h.orders = [h.orders[0]];
    h.acceptances = [{ id: 'bast-1', work_order_id: 'wo-1', status: 'Draft', prepared_by: 'pm-1', prepared_at: '2026-11-02T00:00:00Z', acceptance_date: '2026-11-01' }];
    renderBoard();

    await userEvent.click(screen.getByRole('button', { name: 'Row actions' }));
    await userEvent.click(screen.getByRole('menuitem', { name: /Edit draft BAST/ }));

    expect(screen.getByTestId('route-search')).toHaveTextContent('/projects/p1/contract?wo=wo-1&action=editAcceptance&acceptance=bast-1');
  });

  it('keeps starting a claim from a confirmed BAST reachable from the project SPK list', async () => {
    h.rows = [row('wo-1', 'Bridge work')];
    h.orders = [h.orders[0]];
    h.acceptances = [{ id: 'bast-1', work_order_id: 'wo-1', status: 'Confirmed', prepared_by: 'pm-1', prepared_at: '2026-11-02T00:00:00Z', acceptance_date: '2026-11-01' }];
    renderBoard();

    await userEvent.click(screen.getByRole('button', { name: 'Row actions' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Start a claim from this BAST' }));

    expect(screen.getByTestId('route-search')).toHaveTextContent('/projects/p1/contract?wo=wo-1&action=claim');
  });
});
