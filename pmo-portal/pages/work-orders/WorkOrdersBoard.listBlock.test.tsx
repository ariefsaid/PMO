/**
 * The SPK list on the assembled list block (#3278): the header, the Status filter, the summary strip's
 * filter, the column sort and the column chooser. The module list and a project's SPK tab share this
 * component, so the reference composition is asserted once here.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import type { DashboardRow } from '@/src/lib/workOrderDashboard';
import { ToastProvider } from '@/src/components/blocks/Toast';
import i18next from 'i18next';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// The page is loaded on a narrow screen, where the filters load only when opened. The wide screen is in WorkOrdersBoard.wideFilter.test.ts.
const screenAtLoad = vi.hoisted(() => {
  const usual = window.matchMedia;
  window.matchMedia = ((query: string) => ({ ...usual(query), matches: false })) as typeof window.matchMedia;
  return { usual };
});
const h = vi.hoisted(() => ({ rows: [] as DashboardRow[], modalLoads: 0, filterLoads: 0, listPending: false, listError: false, exceptionPending: false, exceptionError: false, costPending: false, billingError: false, permission: true, detailsEnabled: [] as boolean[], retryFigures: vi.fn(), choices: {} as Record<string, unknown>, refetchChoices: vi.fn() }));

vi.mock('@/src/hooks/useWorkOrderBilling', () => ({ useWorkOrderBilling: () => ({ data: [], isPending: false, isError: false }) }));
vi.mock('@/src/hooks/useWorkOrderDashboard', () => ({
  useWorkOrderDashboard: (_project: unknown, _cost: unknown, enabled: boolean) => (h.detailsEnabled.push(enabled), {
    rows: h.rows, disciplines: [{ id: 'd1', name: 'Civil' }], isPending: h.listPending, isError: h.listError, refetch: vi.fn(),
    figuresPending: h.exceptionPending || h.costPending, exceptionPending: h.exceptionPending, costPending: h.costPending, exceptionError: h.exceptionError,
    billingError: h.billingError, figuresError: false, retryFigures: h.retryFigures, canBilling: true, costState: 'shown',
  }),
}));
vi.mock('@/src/hooks/useWorkOrders', () => ({ useProjectWorkOrders: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useWorkOrderAcceptances', () => ({
  useProjectWorkOrderLines: () => ({ data: [], isPending: false, isError: false }),
  useWorkOrderAcceptances: () => ({ data: [], isPending: false, isError: false }),
}));
vi.mock('@/src/hooks/useTasks', () => ({ useTasks: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => h.permission !== false }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'viewer-1', org_id: 'org-1' } }) }));
vi.mock('@/src/auth/useFeature', () => ({ useFeature: () => false }));
vi.mock('@/src/hooks/useWorkOrderProjectChoices', () => ({ useWorkOrderProjectChoices: () => ({ data: [], isError: false, isFetching: false, refetch: h.refetchChoices, ...h.choices }) }));
vi.mock('./WorkOrderProjectPanels', () => ({ WorkOrderProjectPanels: () => null }));
vi.mock('./NewWorkOrderModal', () => {
  h.modalLoads++;
  return { NewWorkOrderModal: ({ onClose }: { onClose: () => void }) => <div>Work order form ready<button type="button" onClick={() => { (document.activeElement as HTMLElement | null)?.blur(); document.getElementById('probe-main')?.focus(); onClose(); }}>Discard form</button></div> };
});
vi.mock('../project-detail/WorkOrderImport', () => ({ WorkOrderImport: () => <button type="button">Import work orders</button> }));
vi.mock('../lists/ListFilterChips', async (load) => { h.filterLoads++; return load<typeof import('../lists/ListFilterChips')>(); });

import { WorkOrdersBoard } from './WorkOrdersBoard';

window.matchMedia = screenAtLoad.usual;

const row = (id: string, title: string, status: DashboardRow['status'], late = 0): DashboardRow => ({
  id, wo_number: id.toUpperCase(), title, status, project_id: 'p1', project_name: 'Tower A', end_date: '2026-12-10',
  disciplineIds: [], progress: 100, billing: { currency: 'USD', invoiced: 100, orderNet: 400, complete: true },
  cost: { currency: 'USD', direct: '100', plan: '200' }, openSteps: 0, late,
});

async function openStatusOptions() {
  await userEvent.click(await screen.findByRole('button', { name: 'Add filter' }));
  await userEvent.click(await screen.findByRole('option', { name: 'Status' }));
  await screen.findByRole('option', { name: 'Draft' });
}

const LocationProbe = () => {
  const location = useLocation();
  return <output data-testid="route-search">{location.pathname}{location.search}</output>;
};

const renderBoard = (url = '/work-orders') => render(
  <MemoryRouter initialEntries={[url]}><LocationProbe /><WorkOrdersBoard /></MemoryRouter>,
);

/** The rows a person can see, by the title each row shows. */
const visibleTitles = () => ['Bridge work', 'Pump work'].filter((title) => screen.queryByText(title) !== null);

beforeEach(() => {
  window.localStorage.clear();
  h.listPending = false;
  h.listError = false;
  h.exceptionPending = false;
  h.exceptionError = false;
  h.costPending = false;
  h.billingError = false;
  h.permission = true;
  h.choices = {};
  h.refetchChoices = vi.fn();
  h.detailsEnabled = [];
  h.rows = [
    row('wo-1', 'Bridge work', 'Draft', 2),
    row('wo-2', 'Pump work', 'Issued', 0),
  ];
});
afterEach(() => { window.localStorage.clear(); });

describe('the SPK list on the block', () => {
  it('keeps a shared-link filter count while loading mobile filters only on request', async () => {
    const old = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    try {
      h.rows[1] = { ...h.rows[1], project_id: 'p2', project_name: 'Tower B' };
      render(<MemoryRouter initialEntries={['/work-orders?project=p1']}><ToastProvider><WorkOrdersBoard /></ToastProvider></MemoryRouter>);
      expect(screen.getByTestId('mobile-toolbar-count')).toHaveTextContent('1');
      expect(h.filterLoads).toBe(0);
      await userEvent.click(screen.getByRole('button', { name: /Options/ }));
      expect(await screen.findByTestId('work-orders-filter-chips', {}, { timeout: 5000 })).toBeInTheDocument();
      expect(h.filterLoads).toBe(1);
    } finally { window.matchMedia = old; }
  });
  it('starts the secondary reads only after the rows have had a paint', () => {
    const frames = new Map<number, FrameRequestCallback>();
    let next = 0;
    const request = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => { frames.set(++next, callback); return next; });
    const cancel = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => { frames.delete(id); });
    try {
      renderBoard();
      expect(screen.getByText('Bridge work')).toBeInTheDocument();
      expect(h.detailsEnabled.at(-1)).toBe(false);
      const advance = () => { const pending = [...frames.values()]; frames.clear(); act(() => pending.forEach((callback) => callback(0))); };
      advance();
      expect(h.detailsEnabled.at(-1)).toBe(false);
      advance();
      expect(h.detailsEnabled.at(-1)).toBe(true);
    } finally { request.mockRestore(); cancel.mockRestore(); }
  });
  it('shows the rows and marks unresolved exception counts as pending', () => {
    h.exceptionPending = true;
    h.costPending = true;
    h.rows = [row('wo-1', 'Bridge work', 'Issued', 0)];
    renderBoard();
    expect(screen.getByText('Bridge work')).toBeInTheDocument();
    expect(screen.getByTestId('work-orders-tile-late')).toHaveTextContent('…');
    expect(screen.getByTestId('work-orders-tile-over')).toHaveTextContent('…');
    expect(screen.getByRole('row', { name: /Bridge work/ })).toHaveTextContent('…');
  });
  it('waits for exception figures before claiming a late-filtered list is empty', () => {
    h.exceptionPending = true;
    h.rows = [row('wo-1', 'Bridge work', 'Issued', 0)];
    renderBoard('/work-orders?status=late');
    expect(screen.getByTestId('liststate-loading')).toBeInTheDocument();
    expect(screen.queryByText('No work order matches these filters.')).not.toBeInTheDocument();
  });
  it('retries the exception reads when a late-filtered list cannot be checked', async () => {
    h.exceptionError = true;
    renderBoard('/work-orders?status=late');
    expect(screen.queryByText('No work order matches these filters.')).not.toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: /retry/i })[0]);
    expect(h.retryFigures).toHaveBeenCalledOnce();
  });
  it('keeps a failed strip cell its label, number-free, with a Retry that leaves the loaded rows in place (E09-REQ-27)', async () => {
    h.exceptionError = true;
    renderBoard();
    const tile = screen.getByTestId('work-orders-tile-late');
    expect(tile).toHaveTextContent('Late');
    expect(tile).not.toHaveTextContent('—');
    expect(within(tile).getByRole('alert')).toHaveTextContent(/could not be loaded/i);
    // The healthy figure beside it keeps its number, and the rows stay on screen.
    expect(screen.getByTestId('work-orders-tile-over')).toHaveTextContent(/^Over budget0/);
    expect(screen.getByText('Bridge work')).toBeInTheDocument();
    await userEvent.click(within(tile).getByRole('button', { name: /retry/i }));
    expect(h.retryFigures).toHaveBeenCalledOnce();
  });
  it('loads the new work order form when requested', async () => {
    renderBoard();
    expect(h.modalLoads).toBe(0);
    await userEvent.click(screen.getByRole('button', { name: 'New work order' }));
    expect(await screen.findByText('Work order form ready')).toBeInTheDocument();
    expect(h.modalLoads).toBe(1);
  });
  it('offers the header controls, the Status filter, Export & import and the summary figures', async () => {
    renderBoard();
    const header = screen.getByTestId('list-page-header');
    expect(within(header).getByRole('button', { name: 'Export & import' })).toBeInTheDocument();
    expect(within(header).getByRole('button', { name: 'New work order' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Draft' })).toBeNull();
    await openStatusOptions();
    for (const name of ['All', 'Late', 'Over budget', 'Draft', 'Issued', 'Closed', 'Cancelled']) {
      expect(screen.getByRole('option', { name })).toBeInTheDocument();
    }
    await userEvent.click(screen.getByRole('option', { name: 'All' }));
    expect(visibleTitles()).toEqual(['Bridge work', 'Pump work']);
    expect(screen.getByTestId('route-search')).not.toHaveTextContent('status=');
    // The strip's money and the two exceptions (the column of the same name lives in the table, so
    // the strip is read through its own surface).
    const summary = screen.getByTestId('list-page-summary');
    expect(within(summary).getByText('Order value')).toBeInTheDocument();
    expect(within(summary).getByTestId('work-orders-tile-late')).toBeInTheDocument();
  });

  it('filters by status and keeps the selection in the address', async () => {
    renderBoard();
    await openStatusOptions();
    await userEvent.click(screen.getByRole('option', { name: 'Draft' }));
    expect(visibleTitles()).toEqual(['Bridge work']);
    expect(screen.getByTestId('route-search')).toHaveTextContent('status=Draft');
  });

  it('applies the view a summary figure names, and clears it on a second click', async () => {
    renderBoard();
    await userEvent.click(screen.getByTestId('work-orders-tile-late'));
    expect(visibleTitles()).toEqual(['Bridge work']);
    expect(screen.getByTestId('route-search')).toHaveTextContent('status=late');
    await userEvent.click(screen.getByTestId('work-orders-tile-late'));
    expect(visibleTitles()).toEqual(['Bridge work', 'Pump work']);
    expect(screen.getByTestId('route-search')).not.toHaveTextContent('status=late');
  });

  describe('the count line in the header', () => {
    const countLine = () => screen.queryByTestId('list-page-count');
    const showingLine = () => screen.queryByText(/^Showing \d+ of \d+$/);

    it('uses the singular for one row', () => {
      h.rows = [row('wo-1', 'Bridge work', 'Draft')];
      renderBoard();
      expect(countLine()).toHaveTextContent(/^1 work order$/);
    });
    it('uses the plural for two rows', () => {
      renderBoard();
      expect(countLine()).toHaveTextContent(/^2 work orders$/);
    });
    it('reports a settled empty list as a plural zero', () => {
      h.rows = [];
      renderBoard();
      expect(countLine()).toHaveTextContent(/^0 work orders$/);
    });
    it('withholds the count while the list is pending', () => {
      h.listPending = true;
      renderBoard();
      expect(countLine()).toBeNull();
      expect(screen.queryByText(/^0 work orders?$/)).toBeNull();
    });
    it('withholds the count when the list fails, and never shows a zero', () => {
      h.listError = true;
      renderBoard();
      expect(countLine()).toBeNull();
      expect(screen.queryByText(/^0 work orders?$/)).toBeNull();
    });
    it('keeps the known total but withholds the filtered figure while a filter is pending', () => {
      h.exceptionPending = true;
      renderBoard('/work-orders?status=late');
      expect(countLine()).toHaveTextContent(/^2 work orders$/);
      expect(showingLine()).toBeNull();
    });
    it('keeps the known total but withholds the filtered figure when a filter fails', () => {
      h.exceptionError = true;
      renderBoard('/work-orders?status=late');
      expect(countLine()).toHaveTextContent(/^2 work orders$/);
      expect(showingLine()).toBeNull();
    });
    it('reads the English and Indonesian count forms from the catalogues', async () => {
      const catalogue = (lng: 'en' | 'id') => JSON.parse(readFileSync(join(process.cwd(), `public/locales/${lng}/workOrders.json`), 'utf8'));
      const i18n = i18next.createInstance();
      await i18n.init({
        lng: 'en', fallbackLng: 'en', defaultNS: 'workOrders', interpolation: { escapeValue: false },
        resources: { en: { workOrders: catalogue('en') }, id: { workOrders: catalogue('id') } },
      });
      expect([0, 1, 2].map((count) => i18n.t('listCount', { count }))).toEqual(['0 work orders', '1 work order', '2 work orders']);
      await i18n.changeLanguage('id');
      expect(i18n.t('listCount', { count: 1 })).toBe('1 perintah kerja');
      expect(i18n.t('listCount', { count: 2 })).toBe('2 perintah kerja');
    });
  });

  it('opens worst first and highlights only the worst exception in each group', async () => {
    h.rows = [
      { ...row('ordinary', 'Ordinary', 'Issued'), openSteps: 8 },
      { ...row('over', 'Over', 'Issued'), cost: { currency: 'USD', direct: '300', plan: '200' } },
      { ...row('late-one', 'Late one', 'Draft', 1), openSteps: 3 },
      { ...row('late-two', 'Late two', 'Issued', 2), cost: { currency: 'USD', direct: '300', plan: '200' } },
      { ...row('late-tie', 'Late tie', 'Issued', 1), openSteps: 10, cost: { currency: 'USD', direct: '300', plan: '200' } },
    ];
    renderBoard();
    const names = ['Late two', 'Late tie', 'Late one', 'Over', 'Ordinary'];
    const actual = screen.getAllByRole('row').filter((r) => names.some((name) => r.textContent?.includes(name))).map((r) => names.find((name) => r.textContent?.includes(name)));
    expect(actual).toEqual(names);
    expect(screen.getByRole('columnheader', { name: 'Still missing' })).toHaveAttribute('aria-sort', 'descending');
    expect(screen.getByRole('row', { name: /Late two/ }).querySelector('.text-destructive-text')).not.toBeNull();
    expect(screen.getByRole('row', { name: /Late tie/ }).querySelector('.text-destructive-text')).toBeNull();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Group by' }), 'status');
    expect(screen.getByRole('row', { name: /Late one/ }).querySelector('.text-destructive-text')).not.toBeNull();
    expect(screen.getByRole('row', { name: /Late two/ }).querySelector('.text-destructive-text')).not.toBeNull();
    expect(screen.getByRole('row', { name: /Late tie/ }).querySelector('.text-destructive-text')).toBeNull();
  });

  it('keeps existing choices and hides the new Budget column until selected', async () => {
    localStorage.setItem('pmo.table.work-orders.columns.v1:viewer-1', JSON.stringify(['progress']));
    const { unmount } = renderBoard();
    expect(screen.queryByRole('columnheader', { name: 'Progress' })).toBeNull();
    expect(screen.getByRole('columnheader', { name: 'Order value' })).toBeVisible();
    expect(screen.queryByRole('columnheader', { name: 'Budget' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /columns/i }));
    await userEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Budget' }));
    unmount();
    const restored = renderBoard();
    expect(screen.getByRole('columnheader', { name: 'Budget' })).toBeVisible();
    expect(screen.queryByRole('columnheader', { name: 'Progress' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /columns/i }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Reset columns' }));
    restored.unmount();
    renderBoard();
    expect(screen.getByRole('columnheader', { name: 'Progress' })).toBeVisible();
    expect(screen.queryByRole('columnheader', { name: 'Budget' })).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Order value' })).toBeNull();
  });

  it('keeps chosen figures visible after reload even when every amount is unavailable', async () => {
    h.rows = h.rows.map(row => ({ ...row, cost: null, billing: null, late: 0, openSteps: 0, end_date: null }));
    const { unmount } = renderBoard();
    expect(screen.getAllByRole('columnheader').map(header => header.textContent)).toEqual([
      'Work order', 'Project', 'Status', 'Progress', 'Direct cost', 'Budget variance', 'Billed', 'Still missing',
    ]);
    await userEvent.click(screen.getByRole('button', { name: /columns/i }));
    for (const name of ['Budget', 'Order value', 'End']) {
      await userEvent.click(screen.getByRole('menuitemcheckbox', { name }));
    }
    unmount();
    renderBoard();
    for (const name of ['Budget', 'Order value', 'End']) {
      expect(screen.getByRole('columnheader', { name })).toBeVisible();
    }
  });

  it('sets the shared desktop cell inset without competing horizontal padding utilities', () => {
    renderBoard();
    const row = screen.getByRole('row', { name: /Bridge work/ });
    for (const cell of [...screen.getAllByRole('columnheader'), ...within(row).getAllByRole('cell'), within(row).getByRole('rowheader')]) {
      expect(cell).toHaveClass('[--table-cell-inset:0.75rem]', '[--table-edge-inset:var(--space-content-inset)]');
      expect(cell).not.toHaveClass('px-3');
    }
  });

  it('shows the eight default columns, leads with the name, and remembers added figures', async () => {
    const { unmount } = renderBoard();
    expect(screen.getAllByRole('columnheader').map((header) => header.textContent)).toEqual([
      'Work order', 'Project', 'Status', 'Progress', 'Direct cost', 'Budget variance', 'Billed', 'Still missing',
    ]);
    const identity = within(screen.getByRole('row', { name: /Bridge work/ })).getByRole('rowheader');
    expect(identity).toHaveTextContent('Bridge workWO-1');
    await userEvent.click(screen.getByRole('button', { name: /columns/i }));
    await userEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Budget' }));
    await userEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Order value' }));
    expect(screen.getByRole('columnheader', { name: 'Budget' })).toBeInTheDocument();
    unmount();
    renderBoard();
    expect(screen.getByRole('columnheader', { name: 'Budget' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Order value' })).toBeInTheDocument();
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

  it('opens a filtered paged row in a drawer with its figures and full page link', async () => {
    h.rows = Array.from({ length: 30 }, (_, index) => row(`wo-${index + 1}`, `Work ${index + 1}`, 'Issued'));
    renderBoard('/work-orders?status=Issued&page=2');
    await userEvent.click(screen.getByRole('button', { name: /open WO-26.*Work 26/i }));
    const drawer = await screen.findByRole('dialog', { name: 'Work 26' });
    expect(drawer).toHaveTextContent('WO-26');
    expect(drawer).toHaveTextContent('Direct cost');
    expect(drawer).toHaveTextContent('100');
    expect(drawer).toHaveTextContent('Budget');
    expect(drawer).toHaveTextContent('Order value');
    expect(within(drawer).getByRole('link', { name: 'Open full page' })).toHaveAttribute('href', '/work-orders/wo-26');
    await userEvent.click(within(drawer).getByRole('button', { name: /close/i }));
    expect(screen.getByTestId('route-search')).toHaveTextContent('/work-orders?status=Issued&page=2');
    expect(screen.getByText('Work 26')).toBeInTheDocument();
  });

  it('leaves the retained list accessible when the full page opens', async () => {
    h.rows = [row('wo-1', 'Work 1', 'Issued')];
    renderBoard();
    await userEvent.click(screen.getByRole('button', { name: /open WO-1.*Work 1/i }));
    const drawer = await screen.findByRole('dialog', { name: 'Work 1' });
    await userEvent.click(within(drawer).getByRole('link', { name: 'Open full page' }));
    expect(screen.getByTestId('route-search')).toHaveTextContent('/work-orders/wo-1');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('rowheader', { name: /Work 1/ })).toBeVisible();
  });

  it('pages the list at the bottom once it outgrows one page', async () => {
    h.rows = Array.from({ length: 30 }, (_, index) => row(`wo-${index + 1}`, `Work ${index + 1}`, 'Issued'));
    renderBoard();
    const pager = screen.getByRole('navigation', { name: /pagination/i });
    expect(within(pager).getByRole('button', { name: /next page/i })).toBeInTheDocument();
    expect(screen.queryByText('Work 26')).toBeNull();
    await userEvent.click(within(pager).getByRole('button', { name: /next page/i }));
    expect(screen.getByText('Work 26')).toBeInTheDocument();
  });

  describe('the one-row toolbar with count and numbered pages (story 9.1)', () => {
    // Two projects, so the Project chip (and its removable state) is on the toolbar row.
    const manyRows = (n: number) => Array.from({ length: n }, (_, index) => index % 2
      ? { ...row(`wo-${index + 1}`, `Work ${index + 1}`, 'Issued'), project_id: 'p2', project_name: 'Tower B' }
      : row(`wo-${index + 1}`, `Work ${index + 1}`, 'Issued'));

    it('keeps search, chips, group, columns and the count in one toolbar row, paging 25 rows by default (E09-REQ-01, E09-REQ-04)', async () => {
      h.rows = manyRows(60);
      renderBoard();
      const toolbarRow = screen.getByTestId('work-orders-toolbar-row');
      expect(within(toolbarRow).getByRole('searchbox', { name: 'Search by number, title or project' })).toBeInTheDocument();
      expect(await within(toolbarRow).findByTestId('work-orders-filter-chips')).toBeInTheDocument();
      expect(within(toolbarRow).getByRole('combobox', { name: 'Group by' })).toBeInTheDocument();
      expect(within(toolbarRow).getByRole('button', { name: /columns/i })).toBeInTheDocument();
      expect(within(toolbarRow).getByTestId('list-page-count')).toHaveTextContent('60 work orders');
      // No second count line under the title.
      expect(screen.getAllByTestId('list-page-count')).toHaveLength(1);
      expect(screen.getByText('Work 25')).toBeInTheDocument();
      expect(screen.queryByText('Work 26')).toBeNull();
      const sizeSelect = screen.getByRole('combobox', { name: 'Rows per page' });
      expect(within(sizeSelect).getAllByRole('option').map((option) => option.textContent)).toEqual(['25', '50', '100']);
    });

    it('counts matching of total while a filter is active, and the total alone while the figure is unsettled (E09-REQ-02)', () => {
      h.rows = [row('wo-1', 'Bridge work', 'Draft', 2), { ...row('wo-2', 'Pump work', 'Issued'), project_id: 'p2', project_name: 'Tower B' }];
      const { unmount } = renderBoard('/work-orders?project=p1');
      expect(screen.getByTestId('list-page-count')).toHaveTextContent('1 of 2 work orders');
      unmount();
      h.exceptionPending = true;
      renderBoard('/work-orders?status=late');
      expect(screen.getByTestId('list-page-count')).toHaveTextContent('2 work orders');
    });

    it('moves the page into the address, and a reload on the same address returns the same page (E09-REQ-05)', async () => {
      h.rows = manyRows(60);
      const { unmount } = renderBoard();
      await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
      expect(screen.getByTestId('route-search')).toHaveTextContent('page=2');
      expect(screen.getByText('Work 26')).toBeInTheDocument();
      unmount();
      renderBoard('/work-orders?page=2');
      expect(screen.getByText('Work 26')).toBeInTheDocument();
      expect(screen.queryByText('Work 25')).toBeNull();
    });

    it('offers the page size in the address, keeps it across a remount, and resets the page with it', async () => {
      h.rows = manyRows(60);
      const { unmount } = renderBoard();
      await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Rows per page' }), '50');
      expect(screen.getByTestId('route-search')).toHaveTextContent('pageSize=50');
      expect(screen.getByText('Work 50')).toBeInTheDocument();
      expect(screen.queryByText('Work 51')).toBeNull();
      unmount();
      renderBoard('/work-orders?pageSize=50');
      expect(screen.getByText('Work 50')).toBeInTheDocument();
      expect(screen.queryByText('Work 51')).toBeNull();
    });

    it('deletes the page from the address when a filter changes', async () => {
      h.rows = manyRows(60);
      renderBoard('/work-orders?page=3');
      expect(screen.getByText('Work 51')).toBeInTheDocument();
      await openStatusOptions();
      await userEvent.click(screen.getByRole('option', { name: 'Issued' }));
      expect(screen.getByTestId('route-search')).not.toHaveTextContent('page=');
    });

    it('keeps the chips and toolbar and offers Clear all filters when nothing matches (E09-REQ-25)', async () => {
      h.rows = [row('wo-1', 'Bridge work', 'Draft', 2), { ...row('wo-2', 'Pump work', 'Issued'), project_id: 'p2', project_name: 'Tower B' }];
      renderBoard('/work-orders?q=zzz');
      const toolbarRow = screen.getByTestId('work-orders-toolbar-row');
      expect(await within(toolbarRow).findByTestId('work-orders-filter-chips')).toBeInTheDocument();
      expect(within(toolbarRow).getByTestId('list-page-count')).toHaveTextContent('0 of 2 work orders');
      expect(screen.getByText('No work order matches these filters.')).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Clear all filters' }));
      expect(screen.getByTestId('route-search')).not.toHaveTextContent('q=zzz');
      expect(screen.getByText('Bridge work')).toBeInTheDocument();
    });

    it('gates the empty list create action by the create permission (E09-REQ-26)', () => {
      h.rows = [];
      h.permission = false;
      const { unmount } = renderBoard();
      expect(screen.getByText('No work orders yet.')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'New work order' })).toBeNull();
      unmount();
      h.permission = true;
      renderBoard();
      expect(screen.getByText('No work orders yet.')).toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: 'New work order' }).length).toBeGreaterThan(0);
    });

    it('renders failed billing figures as Retry cells while rows and exceptions stay loaded (E09-REQ-27)', async () => {
      h.billingError = true;
      renderBoard();
      const summary = screen.getByTestId('list-page-summary');
      expect(within(summary).getAllByText(/could not be loaded/i)).toHaveLength(3);
      expect(screen.getByText('Bridge work')).toBeInTheDocument();
      expect(screen.getByTestId('work-orders-tile-late')).toHaveTextContent('2');
      await userEvent.click(within(summary).getAllByRole('button', { name: /retry/i })[0]);
      expect(h.retryFigures).toHaveBeenCalledOnce();
    });
  });
});

describe('asking for the form while the project choices are not ready', () => {
  const FAILED = { data: undefined, isError: true, isFetching: false };
  const tree = (projectId?: string) => (
    <MemoryRouter initialEntries={['/work-orders']}><WorkOrdersBoard projectId={projectId} projectCurrency={projectId ? 'USD' : undefined} /></MemoryRouter>
  );

  it('says the project choices are loading and lets the person cancel', async () => {
    h.choices = { data: undefined, isError: false, isFetching: true };
    renderBoard();
    await userEvent.click(screen.getByRole('button', { name: 'New work order' }));
    expect(screen.getByText(/loading projects/i).closest('[role=status]')).not.toBeNull();
    expect(screen.queryByText('Work order form ready')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /cancel/i }));
    expect(screen.queryByText(/loading projects/i)).toBeNull();
  });

  it('keeps the failed attempt visible with one Retry, and retries only the project choices', async () => {
    h.choices = FAILED;
    renderBoard();
    await userEvent.click(screen.getByRole('button', { name: 'New work order' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/projects couldn.t load/i);
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(h.refetchChoices).toHaveBeenCalledOnce();
    expect(h.retryFigures).not.toHaveBeenCalled();
  });

  it('ignores a second Retry while the retry runs, then opens the form once on success', async () => {
    h.choices = FAILED;
    const view = render(tree());
    await userEvent.click(screen.getByRole('button', { name: 'New work order' }));
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    // A cached failure may remain visible while fetching.
    h.choices = { data: undefined, isError: true, isFetching: true };
    view.rerender(tree());
    const retry = screen.getByRole('button', { name: /retry/i });
    await userEvent.click(retry);
    expect(h.refetchChoices).toHaveBeenCalledOnce();
    h.choices = { data: [{ value: 'p1', label: 'Tower A', currency: 'USD' }], isError: false, isFetching: false };
    view.rerender(tree());
    expect(await screen.findByText('Work order form ready')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getAllByText('Work order form ready')).toHaveLength(1);
  });

  it('does the same from the empty-list action and from a project tab', async () => {
    h.rows = [];
    h.choices = FAILED;
    const view = render(tree('p1'));
    await userEvent.click(screen.getAllByRole('button', { name: 'New work order' })[0]);
    expect(screen.getByRole('alert')).toBeInTheDocument();
    h.choices = { data: [{ value: 'p1', label: 'Tower A', currency: 'USD' }], isError: false, isFetching: false };
    view.rerender(tree('p1'));
    expect(await screen.findByText('Work order form ready')).toBeInTheDocument();
  });

  it('puts recovery before the rows and keeps keyboard focus through a retry without cached data', async () => {
    h.choices = FAILED;
    const view = render(tree());
    const start = screen.getByRole('button', { name: 'New work order' });
    await userEvent.click(start);
    const retry = screen.getByRole('button', { name: /retry/i });
    expect(retry.compareDocumentPosition(screen.getAllByText('Bridge work')[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await userEvent.click(retry);
    h.choices = { data: undefined, isError: false, isPending: true, isFetched: true, isFetching: true };
    view.rerender(tree());
    expect(retry).toHaveFocus();
    expect(retry).toHaveAttribute('aria-busy', 'true');
    await userEvent.keyboard('{Enter}');
    expect(h.refetchChoices).toHaveBeenCalledTimes(1);
    h.choices = FAILED;
    view.rerender(tree());
    expect(retry).toHaveFocus();
    await userEvent.click(screen.getByRole('button', { name: /cancel/i }));
    expect(start).toHaveFocus();
  });

  it('returns focus to New work order when the closed form leaves focus on the page container', async () => {
    h.choices = { data: [{ value: 'p1', label: 'Tower A', currency: 'USD' }], isError: false, isFetching: false };
    render(<div><main id="probe-main" tabIndex={-1}>{tree()}</main></div>);
    await userEvent.click(screen.getByRole('button', { name: 'New work order' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Discard form' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'New work order' })).toHaveFocus());
  });

  it('Cancel after a failure closes the attempt', async () => {
    h.choices = FAILED;
    renderBoard();
    await userEvent.click(screen.getByRole('button', { name: 'New work order' }));
    await userEvent.click(screen.getByRole('button', { name: /cancel/i }));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('phone work order cards', () => {
  it('#2061 shows number, order value and progress, phone controls, and every other figure in the drawer', async () => {
    const old = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    try {
      render(<MemoryRouter><ToastProvider><WorkOrdersBoard /></ToastProvider></MemoryRouter>);
      const card = within(screen.getByTestId('dt-card-branch')).getAllByRole('listitem')[0];
      expect(within(card).getAllByRole('term').map((term) => term.textContent)).toEqual(['Work order', 'Order value', 'Progress']);
      expect(card.querySelectorAll('[data-card-line]')).toHaveLength(2);
      expect(screen.getByTestId('work-orders-phone-controls')).toHaveTextContent('Filter');
      expect(screen.getByTestId('work-orders-phone-controls')).toHaveTextContent('Options');
      expect(screen.getByTestId('work-orders-phone-controls')).toHaveTextContent('Late first');
      expect(screen.getByTestId('dt-card-branch').compareDocumentPosition(screen.getByTestId('work-orders-tile-late')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      await userEvent.click(within(screen.getByTestId('work-orders-phone-controls')).getByRole('button', { name: 'Filters' }));
      expect(await screen.findByRole('button', { name: 'Add filter' }, { timeout: 5000 })).toBeInTheDocument();
      await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Sort work orders' }), 'number:asc');
      expect(within(screen.getByTestId('dt-card-branch')).getAllByRole('listitem')[0]).toHaveTextContent('Bridge work');
      await userEvent.click(within(card).getByRole('button', { name: /Open WO-1/ }));
      expect(await screen.findByRole('dialog')).toHaveTextContent('Budget variance');
      for (const label of ['Billed', 'Still missing', 'End', 'Direct cost']) expect(screen.getByRole('dialog')).toHaveTextContent(label);
    } finally { window.matchMedia = old; }
  });
});
