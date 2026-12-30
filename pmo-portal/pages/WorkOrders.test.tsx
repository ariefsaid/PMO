import { beforeEach, describe, it, expect, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import type { Role } from '@/src/auth/AuthContext';
import { renderWithQueryClient } from '@/test/renderWithQueryClient';
import type { DashboardRow } from '@/src/lib/workOrderDashboard';
import { setPricesHidden } from '@/src/lib/priceReadPath';

/** #2805: the work-order dashboard lists every work order with its figures; filters narrow it; a row opens the work order. */
const h = vi.hoisted(() => ({
  exportXlsx: vi.fn(),
  choicesEnabled: [] as boolean[],
  revenue: false,
  state: {
    rows: [] as unknown[], isPending: false, isError: false, refetch: () => undefined, figuresPending: false, figuresError: false,
    retryFigures: () => undefined, canBilling: true, costState: 'shown' as string, disciplines: [] as unknown[],
  },
}));
vi.mock('@/src/hooks/useWorkOrderDashboard', () => ({ COST_PROJECT_CAP: 6, useWorkOrderDashboard: () => h.state }));
vi.mock('@/src/hooks/useOrgFeatures', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/src/hooks/useOrgFeatures')>(),
  useOrgFeatures: () => ({ data: { revenue: h.revenue } }),
}));

vi.mock('@/src/hooks/useWorkOrderProjectChoices', () => ({
  useWorkOrderProjectChoices: (enabled: boolean) => { h.choicesEnabled.push(enabled); return { isSuccess: enabled, isError: false, data: enabled ? [{ value: 'p1', label: 'Depot', currency: 'USD' }] : undefined }; },
}));
vi.mock('@/src/hooks/useWorkOrderLists', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/src/hooks/useWorkOrderLists')>(),
  useWorkOrderLists: () => ({ areas: [], groups: [], liveAreas: [], liveGroups: [], hasLists: false }),
}));
vi.mock('@/src/components/export/useExport', () => ({ useExport: () => ({ exportXlsx: h.exportXlsx, busy: false }) }));

import WorkOrders from './WorkOrders';
import * as columnTools from '@/src/components/templates/table/dataTableColumns';

const row = (over: Partial<DashboardRow>): DashboardRow => ({
  id: 'w1', wo_number: 'WO-1', title: 'Pipe laying', status: 'Issued', project_id: 'p1', project_name: 'Depot', end_date: null,
  disciplineIds: [], progress: 40, billing: { currency: 'USD', invoiced: 1000, orderNet: 5000, complete: true },
  cost: { currency: 'USD', direct: '900.00', plan: '800.00' }, openSteps: 0, late: 0, ...over,
});
const renderPage = (path = '/work-orders', role: Role = 'Engineer') => renderWithQueryClient(
  <ImpersonationProvider realRole={role}><MemoryRouter initialEntries={[path]}><ToastProvider><WorkOrders /></ToastProvider></MemoryRouter></ImpersonationProvider>,
);
const rowFor = (label: string) => screen.getByRole('row', { name: new RegExp(label) });

beforeEach(() => {
  h.revenue = false;
  h.state = { ...h.state, rows: [], isPending: false, isError: false, canBilling: true, costState: 'shown', disciplines: [], figuresError: false };
});

describe('#1126 New work order from the page', () => {
  it('is offered by the create right only, and opens the form led by the Project field', async () => {
    h.state = { ...h.state, rows: [row({})] };
    const page = renderPage('/work-orders', 'Project Manager');
    await userEvent.click(screen.getByRole('button', { name: 'New work order' }));
    const dialog = await screen.findByRole('dialog', {}, { timeout: 10000 });
    expect(within(dialog).getByRole('combobox', { name: /Project/ })).toBeEnabled();
    page.unmount();
    renderPage('/work-orders', 'Engineer');
    expect(screen.queryByRole('button', { name: 'New work order' })).toBeNull();
  }, 15000);

  it('reads the project list when the form is asked for, not when the page opens', async () => {
    h.state = { ...h.state, rows: [row({})] };
    h.choicesEnabled = [];
    renderPage('/work-orders', 'Project Manager');
    expect(h.choicesEnabled.every((e) => e === false)).toBe(true);
    expect(screen.getByRole('button', { name: 'New work order' })).toBeEnabled();
    await userEvent.click(screen.getByRole('button', { name: 'New work order' }));
    expect(h.choicesEnabled.at(-1)).toBe(true);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('#2956 the empty list offers one create action, in its empty state', () => {
    renderPage('/work-orders', 'Project Manager');
    const create = screen.getByRole('button', { name: 'New work order' });
    expect(screen.getByTestId('list-page-header')).not.toContainElement(create);
  });

  it('#2956 a filter over no rows leaves the create action in the header', () => {
    renderPage('/work-orders?status=Draft', 'Project Manager');
    expect(screen.getByTestId('list-page-header')).toContainElement(screen.getByRole('button', { name: 'New work order' }));
    expect(screen.getByRole('button', { name: 'Clear all filters' })).toBeInTheDocument();
  });
});

describe('Work orders dashboard', () => {
  it('offers work in hand only to a finance reader when revenue is enabled', () => {
    h.revenue = true;
    const page = renderPage('/work-orders', 'Finance');
    expect(screen.getByRole('link', { name: 'Work in hand' })).toHaveAttribute('href', '/finance/work-in-hand');
    page.unmount();
    renderPage('/work-orders', 'Engineer');
    expect(screen.queryByRole('link', { name: 'Work in hand' })).toBeNull();
  });

  it('does not offer work in hand when revenue is disabled', () => {
    renderPage('/work-orders', 'Finance');
    expect(screen.queryByRole('link', { name: 'Work in hand' })).toBeNull();
  });
  it('PC20 exports the listed work orders to Excel with the columns shown', async () => {
    h.state = { ...h.state, rows: [row({}), row({ id: 'w2', wo_number: 'WO-2', title: 'Fencing' })] };
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: /^(Export (and|&) import|Options)$/i }));
    await userEvent.click(screen.getByRole('button', { name: 'Export' }));
    const [rows, columns, entity] = h.exportXlsx.mock.calls[0];
    expect(rows.map((r: DashboardRow) => r.wo_number)).toEqual(['WO-1', 'WO-2']);
    expect(columns.find((c: { key: string }) => c.key === 'status').exportValue(rows[0])).toBe('Issued');
    expect(entity).toBe('WorkOrders');
  });

  it('AC-WOD-003 lists each work order with progress, direct cost against budget, billed and late, and opens it', async () => {
    h.state = { ...h.state, rows: [row({ late: 2, openSteps: 3 }), row({ id: 'w2', wo_number: 'WO-2', title: 'Fencing', status: 'Draft', project_name: 'Yard', progress: null, billing: null, cost: null })] };
    renderPage();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Work order');
    const first = rowFor('WO-1');
    expect(within(first).getByText('40%')).toBeInTheDocument();
    expect(within(first).getByText(/Over budget by \$100/)).toBeInTheDocument();
    expect(within(first).getByTestId('wo-billed-w1')).toHaveTextContent('$1,000');
    expect(within(first).queryByText('$5,000')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /columns/i }));
    await userEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Order value' }));
    expect(within(rowFor('WO-1')).getByText('$5,000')).toBeInTheDocument();
    expect(within(first).getByTestId('wo-missing-w1')).toHaveTextContent('2 late');
    await userEvent.keyboard('{Escape}');
    expect(within(rowFor('WO-2')).getByText('Draft')).toBeInTheDocument();
    await userEvent.click(within(rowFor('WO-1')).getByRole('button', { name: 'Open WO-1 · Pipe laying' }));
    const preview = await screen.findByRole('dialog', { name: 'Pipe laying' });
    expect(within(preview).getByRole('link', { name: 'Open full page' })).toHaveAttribute('href', '/work-orders/w1');
  });

  it('AC-WOD-004 a role without the invoice or plan right sees no billed or cost figure', () => {
    h.state = { ...h.state, canBilling: false, costState: 'hidden', rows: [row({ billing: null, cost: null })] };
    renderPage();
    expect(screen.queryByRole('columnheader', { name: 'Billed' })).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Direct cost' })).toBeNull();
    expect(screen.queryByText(/\$/)).toBeNull();
    // This role reads only some billing steps, so a late count would be a wrong number. The hidden line names it instead.
    expect(screen.queryByTestId('work-orders-tile-late')).toBeNull();
    expect(screen.getByTestId('figures-hidden')).toHaveTextContent('5 figures hidden: billed, left to bill, over budget, late, still missing.');
    expect(screen.queryByRole('button', { name: /over budget/ })).toBeNull();
  });

  it('AC-WOD-004 a role that may see prices reads the order value without the invoice right, and a role with hidden prices does not', () => {
    h.state = { ...h.state, canBilling: false, costState: 'hidden', rows: [row({ billing: null, cost: null, order_value: 5000, currency: 'USD' })] };
    const page = renderPage();
    expect(screen.getByRole('columnheader', { name: 'Order value' })).toBeInTheDocument();
    page.unmount();
    setPricesHidden(true);
    renderPage();
    expect(screen.queryByRole('columnheader', { name: 'Order value' })).toBeNull();
    expect(screen.queryByText(/\$/)).toBeNull();
    expect(screen.getByTestId('figures-hidden')).toHaveTextContent('6 figures hidden: order value, billed, left to bill, over budget, late, still missing.');
  });

  it('AC-WOD-009 the over-budget tile counts and filters to work orders whose direct cost passed their budget', async () => {
    h.state = { ...h.state, rows: [row({}), row({ id: 'w2', wo_number: 'WO-2', title: 'Fencing', cost: { currency: 'USD', direct: '100.00', plan: '800.00' } })] };
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Show work orders over budget (1)' }));
    expect(rowFor('WO-1')).toBeInTheDocument();
    expect(screen.queryByRole('row', { name: /WO-2/ })).toBeNull();
  });

  it('AC-WOD-010 a work order without a number leads with its title', () => {
    h.state = { ...h.state, rows: [row({ wo_number: null, title: 'Unnumbered fencing' })] };
    renderPage();
    const first = rowFor('Unnumbered fencing');
    expect(within(first).getByRole('button', { name: 'Open Unnumbered fencing' })).toBeInTheDocument();
    expect(within(first).queryByText(/not numbered/i)).toBeNull();
  });

  it('AC-WOD-005 searches, filters to late and clears back to the All view', async () => {
    h.state = { ...h.state, rows: [row({ late: 1 }), row({ id: 'w2', wo_number: 'WO-2', title: 'Fencing', project_name: 'Yard' })] };
    renderPage();
    const lateTile = screen.getByRole('button', { name: 'Show late work orders (1)' });
    await userEvent.click(lateTile);
    expect(lateTile).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('row', { name: /WO-2/ })).toBeNull();
    expect(rowFor('WO-1')).toBeInTheDocument();
    await userEvent.click(lateTile);
    expect(rowFor('WO-2')).toBeInTheDocument();
    await userEvent.type(screen.getByRole('searchbox'), 'yard');
    await waitFor(() => expect(screen.queryByRole('row', { name: /WO-1/ })).toBeNull());
    expect(rowFor('WO-2')).toBeInTheDocument();
  });

  it('says so when there is none, and offers a retry on error', () => {
    const { unmount } = renderPage();
    expect(screen.getByText('No work orders yet.')).toBeInTheDocument();
    unmount();
    h.state = { ...h.state, isError: true };
    renderPage();
    expect(screen.getByText("Work orders couldn't load.")).toBeInTheDocument();
  });
});

it('speed: phone cards scan blank columns once for the board, independent of row count', async () => {
  const media = window.matchMedia;
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({ matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn() }));
  const scan = vi.spyOn(columnTools, 'dropBlankColumns');
  try {
    const scansFor = async (count: number) => {
      scan.mockClear();
      h.state = { ...h.state, rows: Array.from({ length: count }, (_, i) => row({ id: `w${i}`, wo_number: `WO-${i}` })) };
      const { unmount } = renderPage();
      expect(screen.getByTestId('dt-card-branch')).toBeInTheDocument();
      // Up to 20 phone cards: on a loaded CI runner with coverage the last card lands past the 1 s default (#3524).
      expect(await screen.findByText(`WO-${count - 1}`, undefined, { timeout: 3_000 })).toBeInTheDocument();
      const calls = scan.mock.calls.length;
      unmount();
      return calls;
    };
    // The board and the DataTable scan when their inputs settle, never once per card: more rows, the same scans.
    const ten = await scansFor(10);
    expect(await scansFor(20)).toBe(ten);
    expect(ten).toBeLessThanOrEqual(3);
  } finally { window.matchMedia = media; scan.mockRestore(); }
});
