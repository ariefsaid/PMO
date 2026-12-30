/**
 * The SPK list rows of the approved list-page picture that the first build left open: the plain states, the
 * hidden-for-role line, and the drawer that shows project and status and steps through the rows.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DashboardRow } from '@/src/lib/workOrderDashboard';

const h = vi.hoisted(() => ({ rows: [] as DashboardRow[], canBilling: true, costState: 'shown' as 'shown' | 'hidden', listError: false, error: undefined as unknown, create: true, loading: false, steps: true, maySeePrices: true }));

vi.mock('@/src/hooks/useWorkOrderBilling', () => ({ useWorkOrderBilling: () => ({ data: [], isPending: false, isError: false }) }));
vi.mock('@/src/hooks/useWorkOrderDashboard', () => ({
  useWorkOrderDashboard: () => ({
    rows: h.rows, disciplines: [], isPending: h.loading, isError: h.listError, error: h.error, refetch: vi.fn(),
    figuresPending: false, exceptionPending: false, costPending: false, exceptionError: false,
    billingError: false, figuresError: false, retryFigures: vi.fn(), canBilling: h.canBilling, costState: h.costState,
  }),
}));
vi.mock('@/src/hooks/useWorkOrders', () => ({ useProjectWorkOrders: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useWorkOrderAcceptances', () => ({
  useProjectWorkOrderLines: () => ({ data: [], isPending: false, isError: false }),
  useWorkOrderAcceptances: () => ({ data: [], isPending: false, isError: false }),
}));
vi.mock('@/src/hooks/useTasks', () => ({ useTasks: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => (action: string, entity: string) => entity === 'billingStage' ? h.steps : action !== 'create' || h.create }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'viewer-1', org_id: 'org-1' } }) }));
vi.mock('@/src/auth/useFeature', () => ({ useFeature: () => false }));
vi.mock('@/src/hooks/useWorkOrderProjectChoices', () => ({ useWorkOrderProjectChoices: () => ({ data: [], isError: false, isFetching: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useHidePrices', () => ({ useMaySeePrices: () => h.maySeePrices }));
vi.mock('./WorkOrderProjectPanels', () => ({ WorkOrderProjectPanels: () => null }));
vi.mock('./NewWorkOrderModal', () => ({ NewWorkOrderModal: () => null }));
vi.mock('../project-detail/WorkOrderImport', () => ({ WorkOrderImport: () => null }));

import { READ_TIMEOUT_MS } from '@/src/lib/supabase/readTimeoutFetch';
import { formatDay, formatTableMoney } from '@/src/lib/format';
import { WorkOrdersBoard } from './WorkOrdersBoard';

const row = (id: string, title: string, status: DashboardRow['status'], late = 0): DashboardRow => ({
  id, wo_number: id.toUpperCase(), title, status, project_id: 'p1', project_name: 'Tower A', end_date: '2026-12-10',
  disciplineIds: [], progress: 50, billing: { currency: 'USD', invoiced: 100, orderNet: 400, complete: true },
  cost: { currency: 'USD', direct: '100', plan: '200' }, openSteps: 1, late,
});
const renderBoard = (url = '/work-orders') => render(<MemoryRouter initialEntries={[url]}><WorkOrdersBoard /></MemoryRouter>);

beforeEach(() => {
  window.localStorage.clear();
  h.canBilling = true; h.costState = 'shown'; h.listError = false; h.error = undefined; h.create = true; h.loading = false; h.steps = true; h.maySeePrices = true;
  h.rows = [row('wo-1', 'Bridge work', 'Draft', 2), row('wo-2', 'Pump work', 'Issued', 0), row('wo-3', 'Road work', 'Issued', 0)];
});
afterEach(() => { window.localStorage.clear(); });

describe('plain states', () => {
  it('says "No work orders yet." with the primary for a role that may create', () => {
    h.rows = [];
    renderBoard();
    expect(screen.getByText('No work orders yet.')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'New work order' }).length).toBeGreaterThan(0);
  });
  it('draws the strip labels with grey blocks while the rows load, so nothing jumps when they arrive', () => {
    h.rows = []; h.loading = true;
    renderBoard();
    const strip = screen.getByTestId('list-page-summary');
    ['Late', 'Over budget', 'Order value', 'Billed', 'Left to bill'].forEach((label) => expect(strip).toHaveTextContent(label));
    expect(within(strip).queryAllByRole('button')).toHaveLength(0);
  });
  it('says the same line without the primary for a role that may not create', () => {
    h.rows = []; h.create = false;
    renderBoard();
    expect(screen.getByText('No work orders yet.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New work order' })).toBeNull();
  });
  it('keeps the chips and offers "Clear all filters" when no work order matches', async () => {
    renderBoard('/work-orders?status=Cancelled');
    expect(await screen.findByText('No work order matches these filters.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Clear all filters' })).toBeInTheDocument();
    expect(await screen.findByTestId('work-orders-filter-chips', {}, { timeout: 5000 })).toBeInTheDocument();
  });
  it('names the failed section in one line and keeps Retry', () => {
    h.listError = true;
    renderBoard();
    expect(screen.getByText("Work orders couldn't load.")).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /retry/i }).length).toBeGreaterThan(0);
  });
  it('shows the strip figures as failed, not absent, when the list read fails', () => {
    h.listError = true;
    renderBoard();
    expect(screen.getAllByRole('alert').length).toBeGreaterThan(0);
  });
  it('adds the read time limit to the failed section only when the read timed out', () => {
    h.listError = true;
    h.error = new DOMException('The request timed out', 'TimeoutError');
    renderBoard();
    expect(screen.getByText(`No answer in ${READ_TIMEOUT_MS / 1000} seconds.`)).toBeInTheDocument();
  });
  it('adds no time line when the read failed for another reason', () => {
    h.listError = true;
    h.error = new Error('permission denied');
    renderBoard();
    expect(screen.queryByText(/No answer in/)).toBeNull();
  });
  it('has Indonesian lines for the same states', () => {
    const id = JSON.parse(readFileSync(join(process.cwd(), 'public/locales/id/workOrders.json'), 'utf8'));
    expect(id.all.empty).toContain('Belum ada');
    expect(id.all.noMatch).toContain('yang cocok dengan filter ini');
    expect(id.all.clearAllFilters).toBe('Hapus semua filter');
    expect(id.projectBoard.groupBy.label).toBe('Kelompokkan menurut');
  });
});

describe('hidden for the role', () => {
  it('names the hidden strip figures, the reason and the fix in one line', () => {
    h.canBilling = false;
    renderBoard();
    expect(screen.getByTestId('figures-hidden')).toHaveTextContent('4 figures hidden: billed, left to bill, late, still missing. Your role does not see them. Ask an admin for access.');
  });
  it('shows the order value to a role without the invoice right, as the work order page does', async () => {
    h.canBilling = false;
    h.rows = [{ ...row('wo-1', 'Bridge work', 'Issued'), billing: null, order_value: 4513332, currency: 'USD' }];
    renderBoard();
    expect(screen.getByRole('columnheader', { name: /order value/i })).toBeInTheDocument();
    expect(screen.getByTestId('wo-value-wo-1')).toHaveTextContent(formatTableMoney(4513332, 'USD')!);
    expect(screen.queryByRole('columnheader', { name: /billed/i })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /open WO-1.*Bridge work/i }));
    expect(within(await screen.findByTestId('work-orders-drawer-facts')).getByText('Order value')).toBeInTheDocument();
  });
  it('keeps the order value hidden from a person who may not see prices', () => {
    h.canBilling = false;
    h.maySeePrices = false;
    h.rows = [{ ...row('wo-1', 'Bridge work', 'Issued'), billing: null, order_value: 4513332, currency: 'USD' }];
    renderBoard();
    expect(screen.queryByRole('columnheader', { name: /order value/i })).toBeNull();
    expect(document.body).not.toHaveTextContent('4,513,332');
    expect(screen.getByTestId('figures-hidden')).toHaveTextContent('5 figures hidden: order value, billed, left to bill, late, still missing.');
  });
  it('draws no Still missing column for a role that sees only some steps', () => {
    h.canBilling = false;
    renderBoard();
    expect(screen.queryByRole('columnheader', { name: /still missing/i })).toBeNull();
  });
  it('names the over budget figure when cost is hidden', () => {
    h.costState = 'hidden';
    renderBoard();
    expect(screen.getByTestId('figures-hidden')).toHaveTextContent('1 figure hidden: over budget. Your role does not see them. Ask an admin for access.');
  });
  it('shows no line when the role sees every figure', () => {
    renderBoard();
    expect(screen.queryByTestId('figures-hidden')).toBeNull();
  });
});

describe('the drawer', () => {
  it('shows project and status, and steps to the next and previous row in list order', async () => {
    renderBoard();
    await userEvent.click(screen.getByRole('button', { name: /open WO-1.*Bridge work/i }));
    const drawer = await screen.findByRole('dialog', { name: 'Bridge work' });
    expect(drawer).toHaveTextContent('Project');
    expect(drawer).toHaveTextContent('Tower A');
    expect(drawer).toHaveTextContent('Status');
    expect(drawer).toHaveTextContent('Draft');
    expect(within(drawer).getByTestId('work-orders-drawer-position')).toHaveTextContent('Row 1 of 3');
    expect(within(drawer).getByRole('button', { name: 'Previous row' })).toBeDisabled();
    await userEvent.click(within(drawer).getByRole('button', { name: 'Next row' }));
    const next = await screen.findByRole('dialog', { name: 'Pump work' });
    expect(within(next).getByTestId('work-orders-drawer-position')).toHaveTextContent('Row 2 of 3');
    expect(within(next).getByRole('link', { name: 'Open full page' })).toHaveAttribute('href', '/work-orders/wo-2');
    await userEvent.click(within(next).getByRole('button', { name: 'Previous row' }));
    expect(await screen.findByRole('dialog', { name: 'Bridge work' })).toBeInTheDocument();
  });
});

describe('#3846 the drawer facts: dates and open billing steps', () => {
  const openDrawer = async (over: Partial<DashboardRow>) => {
    h.rows = [{ ...row('wo-1', 'Bridge work', 'Issued'), ...over }];
    renderBoard();
    await userEvent.click(screen.getByRole('button', { name: /open WO-1.*Bridge work/i }));
    return within(await screen.findByTestId('work-orders-drawer-facts'));
  };
  const fact = (facts: Awaited<ReturnType<typeof openDrawer>>, label: string) => facts.getByText(label).parentElement!.querySelector('dd')!;

  it('puts Start and End after Billed and before Still missing, in the one date format', async () => {
    const facts = await openDrawer({ start_date: '2026-11-02' });
    const terms = facts.getAllByRole('term').map((term) => term.textContent);
    expect(terms.slice(terms.indexOf('Billed'), terms.indexOf('Still missing') + 1)).toEqual(['Billed', 'Start', 'End', 'Still missing']);
    expect(fact(facts, 'Start')).toHaveTextContent(formatDay('2026-11-02'));
    expect(fact(facts, 'End')).toHaveTextContent(formatDay('2026-12-10'));
  });
  it('shows a dash for a date that is not set', async () => {
    const facts = await openDrawer({ start_date: null, end_date: null });
    expect(fact(facts, 'Start')).toHaveTextContent(/^—$/);
    expect(fact(facts, 'End')).toHaveTextContent(/^—$/);
  });
  it('links the open steps to the billing steps of the work order', async () => {
    const facts = await openDrawer({ openSteps: 3, late: 2 });
    expect(fact(facts, 'Still missing')).toHaveTextContent('2 late·3 billing steps open');
    expect(facts.getByRole('link', { name: '3 billing steps open' })).toHaveAttribute('href', '/work-orders/wo-1/billing#billing-steps');
  });
  it('says None, without a link, when no step is open', async () => {
    const facts = await openDrawer({ openSteps: 0, late: 0 });
    expect(fact(facts, 'Still missing')).toHaveTextContent(/^None$/);
    expect(facts.queryByRole('link')).toBeNull();
  });
  it('leaves the count as it was, without a link, for a role that may not read billing steps', async () => {
    h.steps = false;
    const facts = await openDrawer({ openSteps: 3, late: 0 });
    expect(fact(facts, 'Still missing')).toHaveTextContent(/^3 open$/);
    expect(facts.queryByRole('link')).toBeNull();
  });
  it('gives the link to a role that reads billing steps but no invoices, and still draws it no column', async () => {
    h.canBilling = false;
    const facts = await openDrawer({ openSteps: 3, late: 0 });
    expect(facts.getByRole('link', { name: '3 billing steps open' })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: /still missing/i, hidden: true })).toBeNull();
  });
});

describe('Still missing, as the picture draws it', () => {
  it('puts the late count above the open count in the table cell', () => {
    renderBoard();
    const cell = screen.getByTestId('wo-missing-wo-1');
    expect(cell.textContent).toBe('2 late1 open');
  });
  it('#2061 shows the phone card with no project line, and the missing figure in the drawer it opens', async () => {
    const old = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    try {
      render(<MemoryRouter><ToastProvider><WorkOrdersBoard /></ToastProvider></MemoryRouter>);
      const card = within(screen.getByTestId('dt-card-branch')).getAllByRole('listitem')[0];
      expect(card).not.toHaveTextContent('Tower A');
      expect(card).not.toHaveTextContent('2 late');
      await userEvent.click(within(card).getByRole('button', { name: /Open WO-1/ }));
      expect(await screen.findByRole('dialog')).toHaveTextContent(/2 late·1 billing step open/);
    } finally { window.matchMedia = old; }
  });
});

describe('rows and strip as the picture draws them', () => {
  it('shows a dash for the cost and billed of a draft order, and the pale red pill on the worst over-budget row only', () => {
    h.rows = [{ ...row('wo-1', 'Bridge work', 'Draft', 2), cost: { currency: 'USD', direct: '0', plan: '200' } }, { ...row('wo-2', 'Pump work', 'Issued', 3), cost: { currency: 'USD', direct: '500', plan: '200' } }];
    renderBoard();
    expect(screen.queryByTestId('wo-cost-wo-1')).toBeNull();
    expect(screen.queryByTestId('wo-billed-wo-1')).toBeNull();
    expect(screen.getByText(/Over budget by/)).toHaveClass('bg-destructive/10');
  });
  it('names what the search finds', () => {
    renderBoard();
    expect(screen.getByPlaceholderText('Search work orders, titles or projects')).toBeInTheDocument();
  });
  it('draws the count as a bold number and muted words', () => {
    renderBoard();
    expect(screen.getByTestId('list-page-count').querySelector('.font-semibold')).toHaveTextContent('3');
  });
  it('shows the title on one clamped line above the number, and the project on two small muted lines', () => {
    renderBoard();
    const title = screen.getAllByTitle('Bridge work')[0];
    expect(title).toHaveClass('line-clamp-1');
    expect(title.closest('tr')).toHaveTextContent('WO-1');
    const project = screen.getAllByTitle('Tower A')[0];
    expect(project).toHaveClass('line-clamp-2', 'text-muted-foreground');
  });
  it('words the money figures as "of n" so the caption stays on the figure line, and keeps the work order noun on the counts', () => {
    renderBoard();
    const tiles = screen.getAllByTestId('stat-tile');
    expect(tiles.length).toBeGreaterThan(0);
    for (const tile of tiles) expect(tile).toHaveTextContent(/of 3(?! work)/);
    expect(screen.getByTestId('work-orders-tile-late')).toHaveTextContent('of 3 work orders');
  });
  it('puts the status pill on the title line of the phone card and the progress on the line below', () => {
    const old = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    try {
      render(<MemoryRouter><ToastProvider><WorkOrdersBoard /></ToastProvider></MemoryRouter>);
      const card = within(screen.getByTestId('dt-card-branch')).getAllByRole('listitem')[0];
      const head = card.querySelector('[data-card-line="1"]');
      expect(head).toHaveTextContent('Bridge work');
      expect(head).toHaveTextContent('Draft');
      expect(card.querySelector('[data-card-line="2"]')).toContainElement(within(card).getByTestId('wo-progress-wo-1'));
    } finally { window.matchMedia = old; }
  });
  it('right-aligns the count on the phone and keeps the figure strip after the list', () => {
    const old = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    try {
      render(<MemoryRouter><ToastProvider><WorkOrdersBoard /></ToastProvider></MemoryRouter>);
      expect(screen.getByTestId('list-page-count')).toHaveClass('text-end');
      expect(screen.getByTestId('list-figure-band')).toHaveAttribute('data-phone-rows', 'true');
      expect(screen.getByTestId('list-page-header')).toHaveClass('flex-nowrap');
    } finally { window.matchMedia = old; }
  });
  it('shows "3 of 16" style counts with the chips when a filter applies', async () => {
    renderBoard('/work-orders?status=Issued');
    expect(await screen.findByTestId('list-page-count')).toHaveTextContent('2 of 3 work orders');
  });
});
