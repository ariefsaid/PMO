import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { buildManagementPack } from '@/src/lib/reports/managementPack';
import type { ManagementPackFacts, ManagementPackRange } from '@/src/lib/db/managementPack';
import { resetActiveLocale } from '@/src/lib/locale/activeLocale';

const h = vi.hoisted(() => ({
  role: 'Finance' as string,
  revenue: true,
  userId: 'u-fin',
  query: { data: undefined as unknown, isPending: false, isError: false, error: null as unknown, refetch: vi.fn() },
  rangeCalls: [] as ManagementPackRange[],
  rangeFactory: null as ((range: ManagementPackRange) => unknown) | null,
  exportTable: vi.fn(),
  orgCurrency: { currency: 'IDR', isResolved: true, isError: false },
  salesInvoices: [] as unknown[],
}));

vi.mock('@/src/hooks/useIsDesktop', () => ({ useIsDesktop: () => true }));
vi.mock('@/src/auth/useFeature', () => ({ useFeature: () => h.revenue }));
vi.mock('@/src/hooks/useManagementPack', () => ({
  useManagementPack: (range: ManagementPackRange) => {
    h.rangeCalls.push(range);
    return { ...h.query, data: h.rangeFactory ? h.rangeFactory(range) : h.query.data };
  },
  useRecordProjectProgress: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock('@/src/hooks/useProjectsDelivery', () => ({ useProjectsDelivery: () => ({ data: {} }) }));
vi.mock('@/src/hooks/useProjects', () => ({ useProjects: () => { throw new Error('useProjects must not be called'); } }));
vi.mock('@/src/hooks/useRevenue', () => ({
  useRevenuePerProject: () => { throw new Error('useRevenuePerProject must not be called'); },
  useSalesInvoices: () => ({ data: h.salesInvoices, isPending: false, isError: false }),
}));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrencyState: () => h.orgCurrency }));
vi.mock('@/src/components/export/useExport', () => ({ useExport: () => ({ exportTable: h.exportTable, exportXlsx: vi.fn(), busy: false }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: h.userId, org_id: 'org-1' } }) }));
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ effectiveRole: h.role, realRole: h.role, canImpersonate: false, viewAs: vi.fn() }),
}));

import ManagementPack from './ManagementPack';

const project = (id: string, name: string, pm: string) => ({
  id,
  name,
  pmo_project_number: id === 'p1' ? 'PRJ-001' : 'PRJ-002',
  code: null,
  status: 'Ongoing Project', on_hand: true,
  currency: 'IDR',
  contract_net: 1_000,
  start_date: null,
  end_date: null,
  project_manager_id: pm,
  project_manager_name: null,
  client_name: id === 'p1' ? 'Client Alpha' : 'Client Beta',
});

const facts: ManagementPackFacts = {
  from: '2026-03-01',
  to: '2026-04-01',
  timezone: 'Asia/Jakarta',
  org_currency: 'IDR',
  undated_invoice_count: 0,
  projects: [project('p1', 'Alpha', 'u-pm'), project('p2', 'Beta', 'u-other')],
  invoiced: [{ project_id: 'p1', currency: 'IDR', month: '2026-04-01', net: 250, invoice_count: 1 }],
  invoiced_before: [],
  progress: [],
  invoice_counts: [{ project_id: 'p1', currency: 'IDR', invoice_count: 2 }],
};

function CurrentLocation() {
  const location = useLocation();
  return <output aria-label="Current location">{`${location.pathname}${location.search}`}</output>;
}

const projectCell = (name: string) => screen.getAllByText(name).find((el) => !el.closest('[data-testid="pack-earned-bars"]'))!;

const renderPage = (entry = '/finance/reports') => render(
  <MemoryRouter initialEntries={[entry]}>
    <ToastProvider><ManagementPack /><CurrentLocation /></ToastProvider>
  </MemoryRouter>,
);

function route() {
  return screen.getByLabelText('Current location').textContent;
}

beforeEach(() => {
  resetActiveLocale();
  h.role = 'Finance';
  h.revenue = true;
  h.userId = 'u-fin';
  h.query = { data: buildManagementPack(facts), isPending: false, isError: false, error: null, refetch: vi.fn() };
  h.rangeCalls = [];
  h.rangeFactory = null;
  h.exportTable.mockReset();
  h.orgCurrency = { currency: 'IDR', isResolved: true, isError: false };
  h.salesInvoices = [];
});
afterEach(() => {
  cleanup();
  resetActiveLocale();
});

describe('Finance reports floor controls', () => {
  it('3019: reads manager names and invoice counts from the pack, not from whole project and invoice lists', () => {
    // The useProjects and useRevenuePerProject mocks throw, so reaching this line proves neither was called.
    h.query.data = buildManagementPack({ ...facts, projects: [{ ...project('p1', 'Alpha', 'u-pm'), project_manager_name: 'Pack Manager' }, project('p2', 'Beta', 'u-other')] });
    renderPage();
    expect(screen.getByRole('img', { name: 'Pack Manager' })).toBeInTheDocument();
    expect(screen.getAllByTestId('pack-cell-invoices').some((cell) => cell.textContent === '2')).toBe(true);
  });

  it('3019: shows Unavailable with a retry that rereads the pack when the pack carries no invoice counts', async () => {
    const refetch = vi.fn();
    const { invoice_counts: _omit, ...withoutCounts } = facts;
    h.query = { data: buildManagementPack(withoutCounts), isPending: false, isError: false, error: null, refetch };
    renderPage();
    expect(screen.getAllByTestId('pack-cell-invoices')[0]).toHaveTextContent('Unavailable');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Retry invoice counts' }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('places the report figures between the dashboard heading and the work table', () => {
    renderPage();
    const heading = screen.getByRole('heading', { level: 1, name: 'Reports' });
    const figures = screen.getByRole('region', { name: 'Report figures' });
    const table = screen.getByTestId('management-pack-table-card');
    expect(heading.closest('[data-slot="card"]')).toBeNull();
    expect(figures.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(figures.closest('[data-slot="card"]')).toBeNull();
  });
  it('floor: From month updates the URL and rereads the selected range', () => {
    renderPage('/finance/reports?to=2026-04');
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-02-01' } });
    const params = new URLSearchParams(new URLSearchParams(route()?.split('?')[1]));
    expect(params.get('from')).toBe('2026-02');
    expect(h.rangeCalls).toContainEqual({ from: '2026-02-01', to: '2026-04-01' });
  });

  it('floor: As at month updates the heading and query range, and clearing the field clears the URL value', () => {
    h.rangeFactory = (range) => buildManagementPack({
      ...facts,
      from: range.from ?? facts.from,
      to: range.to ?? facts.to,
    });
    renderPage('/finance/reports?from=2026-03&to=2026-04');
    const asAt = screen.getByLabelText('As at');
    fireEvent.change(asAt, { target: { value: '2026-05-01' } });
    expect(new URLSearchParams(route()?.split('?')[1]).get('to')).toBe('2026-05');
    expect(h.rangeCalls).toContainEqual({ from: '2026-03-01', to: '2026-05-01' });
    expect(screen.getByRole('heading', { name: /^Projects as at May 2026/ })).toBeInTheDocument();

    fireEvent.change(asAt, { target: { value: '' } });
    expect(new URLSearchParams(route()?.split('?')[1]).has('to')).toBe(false);
  });

  it('floor: Search projects filters rows by client and updates the result count', async () => {
    renderPage();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search projects' }), { target: { value: 'Client Beta' } });
    await waitFor(() => expect(screen.queryByText('Alpha')).not.toBeInTheDocument());
    expect(projectCell('Beta')).toBeInTheDocument();
    expect(screen.getByText('Showing 1 of 2')).toBeInTheDocument();
  });

  it('floor: Search projects finds a project by the manager name carried in the pack', async () => {
    h.query.data = buildManagementPack({ ...facts, projects: [{ ...project('p1', 'Alpha', 'u-pm'), project_manager_name: 'Pack Manager' }, project('p2', 'Beta', 'u-other')] });
    renderPage();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search projects' }), { target: { value: 'Pack Manager' } });
    await waitFor(() => expect(screen.queryByText('Beta')).not.toBeInTheDocument());
    expect(projectCell('Alpha')).toBeInTheDocument();
  });

  it('floor: Export row sends only its project and a suffixed file stem to the exporter', async () => {
    renderPage();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Actions for Alpha' }));
    await user.click(screen.getByRole('menuitem', { name: 'Export current line' }));
    expect(h.exportTable).toHaveBeenCalledOnce();
    const [table, stem, format] = h.exportTable.mock.calls[0]!;
    expect(table.body.length).toBeGreaterThan(0);
    expect(table.body.every((row: unknown[]) => row[2] === 'Alpha')).toBe(true);
    expect(stem).toBe('Management-pack_2026-04_PRJ-001');
    expect(format).toBe('csv');
  });

  it('floor: New invoice from an empty report opens invoice creation', () => {
    h.query.data = buildManagementPack({ ...facts, projects: [], invoiced: [] });
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'New invoice' }));
    expect(route()).toBe('/finance/receivables?create=1');
  });

  it('floor: Review invoices fix link opens receivables from the hidden figure reason', async () => {
    h.query.data = buildManagementPack({
      ...facts,
      invoiced: [...facts.invoiced, { project_id: 'p1', currency: 'USD', month: '2026-04-01', net: 50, invoice_count: 1 }],
    });
    renderPage();
    const hiddenLine = screen.getByTestId('figures-hidden');
    await userEvent.setup().click(within(hiddenLine).getByRole('link', { name: 'Review invoices' }));
    expect(route()).toBe('/finance/receivables');
  });

  it('floor: Open invoices fix link opens receivables when the as-at figure is missing', async () => {
    const data = buildManagementPack(facts);
    data.to = '2026-05-01';
    h.query.data = data;
    renderPage();
    const hiddenLine = screen.getByTestId('figures-hidden');
    await userEvent.setup().click(within(hiddenLine).getByRole('link', { name: 'Open invoices' }));
    expect(route()).toBe('/finance/receivables');
  });
});

it('#2078 the project search reopens from the address and is written once typing settles', async () => {
  render(<MemoryRouter initialEntries={['/finance/reports?from=2026-03&q=Beta']}><ToastProvider><CurrentLocation /><ManagementPack /></ToastProvider></MemoryRouter>);
  const box = screen.getByRole('searchbox', { name: 'Search projects' });
  expect(box).toHaveValue('Beta');
  expect(screen.queryByText('Alpha')).not.toBeInTheDocument();
  fireEvent.change(box, { target: { value: '' } });
  expect(screen.getByLabelText('Current location')).toHaveTextContent('q=Beta');
  await waitFor(() => expect(screen.getByLabelText('Current location')).toHaveTextContent('/finance/reports?from=2026-03'));
  await waitFor(() => expect(screen.getByLabelText('Current location')).not.toHaveTextContent('q='));
  expect(projectCell('Alpha')).toBeInTheDocument();
});
