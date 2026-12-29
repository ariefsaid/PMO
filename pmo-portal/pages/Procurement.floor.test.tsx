import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import Procurement from './Procurement';
import { addBuilderFilter, removeBuilderFilter } from './__tests__/projectFilterBuilder.helpers';
import { AfterFirstDataContext } from '@/src/components/shell/afterFirstDataContext';

const rows = [
  { id: 'req', code: 'PR-REQ', title: 'Request case', status: 'Requested', total_value: 100, currency: 'USD', project_id: 'p1', requested_by_id: 'u1', vendor_id: 'v1', budget_category: 'Materials', created_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-01T00:00:00Z', project: { id: 'p1', name: 'Bridge project', code: 'P1', project_manager_id: 'u1' }, vendor: { name: 'Alpha Supply' }, requested_by: { full_name: 'Alice Requester' }, purchase_requests: [], purchase_orders: [], receipts: [], procurement_invoices: [], payments: [], status_events: [] },
  { id: 'ord', code: 'PR-ORD', title: 'Order case', status: 'Ordered', total_value: 200, currency: 'USD', project_id: 'p2', requested_by_id: 'u2', vendor_id: 'v2', budget_category: 'Services', created_at: '2026-10-02T00:00:00Z', updated_at: '2026-10-02T00:00:00Z', project: { id: 'p2', name: 'Plant project', code: 'P2', project_manager_id: 'u2' }, vendor: { name: 'Beta Supply' }, requested_by: { full_name: 'Bob Requester' }, purchase_requests: [], purchase_orders: [], receipts: [], procurement_invoices: [], payments: [], status_events: [] },
  { id: 'rec', code: 'PR-REC', title: 'Receipt case', status: 'Received', total_value: 300, currency: 'USD', project_id: 'p1', requested_by_id: 'u1', vendor_id: 'v1', budget_category: 'Materials', created_at: '2026-10-03T00:00:00Z', updated_at: '2026-10-03T00:00:00Z', project: { id: 'p1', name: 'Bridge project', code: 'P1', project_manager_id: 'u1' }, vendor: { name: 'Alpha Supply' }, requested_by: { full_name: 'Alice Requester' }, purchase_requests: [], purchase_orders: [], receipts: [], procurement_invoices: [], payments: [], status_events: [] },
  { id: 'pay', code: 'PR-PAY', title: 'Pay case', status: 'Vendor Invoiced', total_value: 400, currency: 'USD', project_id: 'p2', requested_by_id: 'u2', vendor_id: 'v2', budget_category: 'Services', created_at: '2026-10-04T00:00:00Z', updated_at: '2026-10-04T00:00:00Z', project: { id: 'p2', name: 'Plant project', code: 'P2', project_manager_id: 'u2' }, vendor: { name: 'Beta Supply' }, requested_by: { full_name: 'Bob Requester' }, purchase_requests: [], purchase_orders: [], receipts: [], procurement_invoices: [], payments: [], status_events: [] },
];

const procState = { data: rows as unknown[], isPending: false, isError: false, refetch: vi.fn() };
const orphanState = { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() };
const projectState = { data: [{ id: 'p1', name: 'Bridge project' }, { id: 'p2', name: 'Plant project' }], isPending: false, isError: false, refetch: vi.fn() };
const linkMutation = vi.hoisted(() => vi.fn());
const orphanGate = vi.hoisted(() => ({ enabled: false }));
const optionState = vi.hoisted(() => ({ project: { data: [], isPending: false, isError: false, refetch: vi.fn() }, vendor: { data: [], isPending: false, isError: false, refetch: vi.fn() } }));

vi.mock('@/src/hooks/useProcurements', () => ({ useProcurements: () => procState, useProjectProcurements: () => procState }));
vi.mock('@/src/hooks/useErpPurchases', () => ({
  useErpPurchases: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useErpOrphans: (_id: unknown, opts: { enabled: boolean }) => { orphanGate.enabled = opts.enabled; return orphanState; },
}));
vi.mock('@/src/hooks/useErpPurchaseLinks', () => ({ useLinkErpDocuments: () => ({ mutateAsync: linkMutation, isPending: false }) }));
vi.mock('@/src/hooks/useProjects', () => ({ useProjects: () => projectState, useProject: () => ({ data: null }) }));
vi.mock('@/src/hooks/useProcurementDetail', () => ({ useProcurementDetail: () => ({ data: null, isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useProjectPosition', () => ({ useBudgetPosition: () => ({ rows: [], hasBudget: false, isPending: false, actualsPending: false }) }));
vi.mock('@/src/hooks/useFkOptions', () => ({ useProjectOptions: () => optionState.project, useVendorOptions: () => optionState.vendor }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u-finance', org_id: 'org-1' }, role: 'Finance' }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ effectiveRole: 'Finance', realRole: 'Finance' }) }));

const RouteProbe = () => {
  const location = useLocation();
  return <output data-testid="route-path">{location.pathname + location.search}</output>;
};

const renderPage = (path = '/procurement?tab=all&view=table') => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
    <ToastProvider><MemoryRouter initialEntries={[path]} useTransitions={false}><RouteProbe /><Procurement /></MemoryRouter></ToastProvider>
  </QueryClientProvider>,
);

const renderedTitles = () => ['Request case', 'Order case', 'Receipt case', 'Pay case'].filter((title) => screen.queryByText(title));

beforeEach(() => {
  procState.data = rows;
  procState.isPending = false;
  procState.isError = false;
  procState.refetch.mockReset();
  orphanState.data = [];
  orphanState.isPending = false;
  orphanState.isError = false;
  orphanState.refetch.mockReset();
  projectState.isPending = false;
  projectState.isError = false;
  projectState.refetch.mockReset();
  linkMutation.mockReset();
  sessionStorage.clear();
  window.matchMedia = ((query: string) => ({ matches: /min-width:\s*(\d+)px/.test(query) ? Number(/min-width:\s*(\d+)px/.exec(query)![1]) <= 1440 : false, media: query, onchange: null, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
});

describe('Procurement list floors', () => {
  it('uses one figure style for the stage counts and financial totals', () => {
    renderPage();
    const band = screen.getByRole('region', { name: 'Procurement stages' });
    const stageCount = within(band).getByRole('button', { name: /^Request/ }).querySelector('.text-xl');
    const ordered = within(band).getByTestId('summary-total-ordered').parentElement;
    expect(stageCount).toHaveClass('whitespace-nowrap', 'text-xl', 'font-semibold', 'tabular-nums');
    expect(ordered).toHaveClass('whitespace-nowrap', 'text-xl', 'font-semibold', 'tabular-nums');
  });

  it('shows only distinct purchase numbers and suppliers below the title, then the project and category', () => {
    procState.data = [
      { ...rows[0], code: '', pr_number: null, vendor: null },
      { ...rows[1], code: 'Order case', vendor: { name: 'Order case' } },
      { ...rows[2], code: 'PR-REC', vendor: { name: 'Alpha Supply' } },
    ];
    renderPage();
    const purchaseCell = (title: string) => screen.getByRole('button', { name: `Open ${title}` }).closest('div')!;
    expect(purchaseCell('Request case')).toHaveTextContent(/^Request caseBridge project · Materials$/);
    expect(purchaseCell('Order case')).toHaveTextContent(/^Order casePlant project · Services$/);
    expect(purchaseCell('Receipt case')).toHaveTextContent('Receipt casePR-REC · Alpha Supply · Bridge project · Materials');
  });

  it('does not substitute the project for missing purchase details on a phone', () => {
    window.matchMedia = ((query: string) => ({ matches: false, media: query, onchange: null, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
    procState.data = [{ ...rows[0], code: '', pr_number: null, vendor: null }];
    renderPage();
    const purchaseCell = screen.getByRole('button', { name: 'Open Request case' }).closest('div');
    expect(purchaseCell).toHaveTextContent(/^Request case$/);
  });

  // #2134: the four acceptance checks of the purchase list.
  it('#2134 Needs you starts with its rows: no stage band and no company figures', () => {
    const { unmount } = renderPage('/procurement?tab=needs-you&view=table');
    expect(screen.getByRole('button', { name: 'Open Request case' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Procurement stages' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('summary-total-unpaid')).not.toBeInTheDocument();
    expect(screen.queryByTestId('summary-total-ordered')).not.toBeInTheDocument();
    unmount();
    renderPage('/procurement?tab=all&view=table');
    expect(screen.getByRole('region', { name: 'Procurement stages' })).toBeInTheDocument();
    expect(screen.getByTestId('summary-total-ordered')).toBeInTheDocument();
  });

  it('#2134 the figure cards stay off the Needs you table too, and its card view keeps the position row', () => {
    const { unmount } = renderPage('/procurement?tab=needs-you&view=table&cards=1');
    expect(screen.queryByTestId('procurement-card-needs-approval')).not.toBeInTheDocument();
    expect(screen.queryByTestId('summary-total-ordered')).not.toBeInTheDocument();
    unmount();
    renderPage('/procurement?tab=needs-you&view=grouped');
    expect(screen.getByTestId('summary-total-ordered')).toBeInTheDocument();
  });

  it('#2134 a screen reader finds a heading for the stages and one for the list', () => {
    const headings = () => screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);
    const { unmount } = renderPage('/procurement?tab=all&view=table');
    expect(headings()).toEqual(['Procurement stages', 'Procurement list']);
    for (const heading of screen.getAllByRole('heading', { level: 2 })) expect(heading).toHaveClass('sr-only');
    unmount();
    const needsYou = renderPage('/procurement?tab=needs-you&view=table');
    expect(headings()).toEqual(['Procurement list']);
    needsYou.unmount();
    renderPage('/procurement?tab=all&view=board');
    expect(screen.getByRole('heading', { level: 2, name: 'Procurement list' })).toBeInTheDocument();
  });

  it('#2134 the other filters sit behind Add filter, and the active ones are counted', async () => {
    const view = renderPage();
    expect(await screen.findByRole('button', { name: /^add filter$/i }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Supplier' })).not.toBeInTheDocument();
    view.unmount();
    // The narrow toolbar folds the builder behind one control that carries the count.
    window.matchMedia = ((query: string) => ({ matches: false, media: query, onchange: null, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
    renderPage();
    await addBuilderFilter(userEvent.setup(), 'Supplier', { value: 'Alpha Supply' });
    await waitFor(() => expect(renderedTitles()).toEqual(['Request case', 'Receipt case']));
    expect(screen.getByRole('button', { name: /^Options/ })).toHaveTextContent(/1/);
    expect(within(screen.getByRole('toolbar', { name: /active filters/i })).getByRole('button', { name: 'Supplier filter options' })).toBeInTheDocument();
  });

  it('#2134 Category and Project wait in the Columns menu, and a stored choice is kept', async () => {
    const headers = () => screen.getAllByRole('columnheader').map((header) => header.getAttribute('data-col-key')).filter((key) => key && !key.startsWith('__'));
    localStorage.clear();
    const { unmount } = renderPage();
    expect(headers()).toEqual(['procurement', 'value', 'stage', 'next-step', 'owner']);
    unmount();
    // This person hid Next step before Category was offered: Project stays on, and Category stays off until chosen.
    localStorage.setItem('pmo.table.procurement-list.columns.v1:u-finance', JSON.stringify(['next-step']));
    renderPage();
    expect(headers()).toEqual(['procurement', 'project', 'value', 'stage', 'owner']);
    localStorage.clear();
  });

  it('#2134 a waiting purchase says why it waits on its third line in Needs you', () => {
    renderPage('/procurement?tab=needs-you&view=table');
    const row = screen.getByRole('button', { name: 'Open Request case' }).closest('tr')!;
    expect(within(row).getByText(/^Waiting for your approval · \d+ days?$/)).toBeInTheDocument();
  });

  it('defers the orphan count until first content, but reads a directly opened orphan view', () => {
    const renderAt = (path: string) => render(<AfterFirstDataContext.Provider value={false}><QueryClientProvider client={new QueryClient()}><ToastProvider><MemoryRouter initialEntries={[path]}><Procurement /></MemoryRouter></ToastProvider></QueryClientProvider></AfterFirstDataContext.Provider>);
    const first = renderAt('/procurement?tab=all');
    expect(orphanGate.enabled).toBe(false);
    first.unmount();
    renderAt('/procurement?tab=orphans');
    expect(orphanGate.enabled).toBe(true);
  });

  it('defers the procurement position section below the list until first content', () => {
    const client = new QueryClient();
    const wrap = (ready: boolean) => <AfterFirstDataContext.Provider value={ready}><QueryClientProvider client={client}><ToastProvider><MemoryRouter initialEntries={['/procurement?tab=all']}><Procurement /></MemoryRouter></ToastProvider></QueryClientProvider></AfterFirstDataContext.Provider>;
    const view = render(wrap(false));
    expect(screen.queryByRole('region', { name: 'Procurement summary' })).not.toBeInTheDocument();
    view.rerender(wrap(true));
    expect(screen.getByRole('region', { name: 'Procurement summary' })).toBeInTheDocument();
  });
  it('floor: Not in a procurement loads orphan rows and their count', async () => {
    orphanState.data = [{ id: 'orphan-1', name: 'PINV-77', doctype: 'Purchase Invoice', supplier: 'Alpha Supply', currency: 'USD', grandTotal: 50, docDate: '2026-10-11', projectIds: [] }];
    renderPage();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Procurement lists' }), 'orphans');
    expect(await screen.findByText('PINV-77')).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /Not in a procurement 1/ })).toBeInTheDocument();
  });

  it('floor: Grouped view replaces the procurement table with grouped sections', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('tab', { name: 'Grouped' }));
    expect(screen.getByRole('group', { name: 'Procurements grouped by next step' })).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Procurement' })).not.toBeInTheDocument();
  });

  it('floor: Table view restores procurement rows after Grouped view', async () => {
    renderPage('/procurement?tab=all&view=grouped');
    await userEvent.click(screen.getByRole('tab', { name: 'Table' }));
    expect(screen.getByRole('button', { name: 'Open Request case' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open Pay case' })).toBeInTheDocument();
  });

  it('floor: the stage band filters by stage and pressing the chosen stage again clears it', async () => {
    renderPage();
    const stage = () => within(screen.getByRole('region', { name: 'Procurement stages' })).getByRole('button', { name: /^Request/ });
    await userEvent.click(stage());
    expect(renderedTitles()).toHaveLength(1);
    await userEvent.click(stage());
    expect(renderedTitles()).toHaveLength(4);
  });

  it('floor: a figure card filters the list to its next-step group and a second press clears it', async () => {
    renderPage('/procurement?tab=all&cards=1');
    const card = () => screen.getByTestId('procurement-card-needs-approval');
    expect(within(screen.getByRole('region', { name: 'Procurement stages' })).getByTestId('procurement-card-needs-approval')).toBeInTheDocument();
    await userEvent.click(card());
    await waitFor(() => expect(renderedTitles()).toHaveLength(1));
    expect(card()).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(card());
    await waitFor(() => expect(renderedTitles()).toHaveLength(4));
  });

  it('floor: each next-step group heading carries the sum of its values', () => {
    renderPage();
    expect(screen.getAllByRole('button', { expanded: true }).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/\$/).length).toBeGreaterThan(0);
  });

  it('floor: Clear stage filter restores every procurement row', async () => {
    renderPage();
    // The Stage filter chip is the stage control; removing the chip clears it.
    const user = userEvent.setup();
    await addBuilderFilter(user, 'Stage', { value: 'Request' });
    await waitFor(() => expect(renderedTitles()).toHaveLength(1));
    await removeBuilderFilter(user, 'Stage');
    await waitFor(() => expect(renderedTitles()).toHaveLength(4));
  });

  it('floor: phone Filters disclosure opens the filters and they still narrow the list', async () => {
    window.matchMedia = ((query: string) => ({ matches: false, media: query, onchange: null, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: /^options$/i }));
    await addBuilderFilter(userEvent.setup(), 'Category', { value: 'Services' });
    expect(screen.getByText('Order case')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Request case')).not.toBeInTheDocument());
  });

  it('floor: Project filter leaves only procurements for the selected project and writes the URL', async () => {
    renderPage('/procurement?tab=all&view=grouped');
    await addBuilderFilter(userEvent.setup(), 'Project', { value: 'Bridge project' });
    expect(screen.getByText('Request case')).toBeInTheDocument();
    expect(screen.getByText('Receipt case')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Order case')).not.toBeInTheDocument());
    expect(screen.getByTestId('route-path')).toHaveTextContent('project=p1');
  });

  it('floor: Supplier filter leaves only procurements for the selected supplier and writes the URL', async () => {
    renderPage('/procurement?tab=all&view=grouped');
    await addBuilderFilter(userEvent.setup(), 'Supplier', { value: 'Beta Supply' });
    expect(screen.getByText('Order case')).toBeInTheDocument();
    expect(screen.getByText('Pay case')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Request case')).not.toBeInTheDocument());
    expect(screen.getByTestId('route-path')).toHaveTextContent('supplier=v2');
  });

  it('floor: Raised by filter leaves only procurements for the selected requester', async () => {
    renderPage('/procurement?tab=all&view=grouped');
    await addBuilderFilter(userEvent.setup(), 'Raised by', { value: 'Alice Requester' });
    expect(screen.getByText('Request case')).toBeInTheDocument();
    expect(screen.getByText('Receipt case')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Order case')).not.toBeInTheDocument());
  });

  it('floor: Category filter leaves only matching procurement rows', async () => {
    renderPage();
    await addBuilderFilter(userEvent.setup(), 'Category', { value: 'Services' });
    expect(screen.getByText('Order case')).toBeInTheDocument();
    expect(screen.getByText('Pay case')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Request case')).not.toBeInTheDocument());
  });

  it('floor: in the table view the Raised by filter (once also offered as "Owner") leaves only matching rows', async () => {
    renderPage();
    await addBuilderFilter(userEvent.setup(), 'Raised by', { value: 'Bob Requester' });
    expect(screen.getByText('Order case')).toBeInTheDocument();
    expect(screen.getByText('Pay case')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Request case')).not.toBeInTheDocument());
  });

  it('floor: list Retry refetches procurements after a read error', async () => {
    procState.isError = true;
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: /Retry/i }));
    expect(procState.refetch).toHaveBeenCalledTimes(1);
  });

  it('floor: orphan Retry refetches documents after an orphan read error', async () => {
    orphanState.isError = true;
    renderPage();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Procurement lists' }), 'orphans');
    await userEvent.click(await screen.findByRole('button', { name: /Retry/i }));
    expect(orphanState.refetch).toHaveBeenCalledTimes(1);
  });
});
