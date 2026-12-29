/** #2054: a Board card and a Grouped row open the purchase drawer the table rows open, over the list. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation, useNavigate } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';
import Procurement from './Procurement';

const row = (id: string, title: string, over: Record<string, unknown> = {}) => ({
  id, code: `PR-${id}`, title, status: 'Requested', total_value: 48_500, currency: 'USD', project_id: 'pr1', budget_category: 'Materials',
  requested_by_id: 'u-bob', approved_by_id: null, vendor_id: null, created_at: '2026-02-05T00:00:00Z', updated_at: '2026-02-05T00:00:00Z',
  project: { name: 'Site A', code: 'P1', project_manager_id: 'u-pm' }, vendor: null, requested_by: { full_name: 'Bob Engineer' }, ...over,
});
const seed = [row('pc1', 'Steel pipe'), row('pc2', 'Crane hire', { status: 'Paid' })];
const state = vi.hoisted(() => ({ rowRenders: 0, role: 'Project Manager', userId: 'u-pm' }));
const procState = { data: seed as unknown[], isPending: false, isError: false, refetch: vi.fn() };

vi.mock('./procurement/ProcurementListRow', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./procurement/ProcurementListRow')>();
  const Real = actual.ProcurementListRowBase;
  return { ...actual, ProcurementListRowBase: (props: React.ComponentProps<typeof Real>) => { state.rowRenders += 1; return <Real {...props} />; } };
});
vi.mock('@/src/hooks/useErpPurchases', () => ({
  useErpPurchases: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useErpOrphans: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useErpPurchaseLinks', () => ({ useLinkErpDocuments: () => ({ mutateAsync: vi.fn(), isPending: false }) }));
vi.mock('@/src/hooks/useProjects', () => ({ useProjects: () => ({ data: [] }), useProject: () => ({ data: null }) }));
vi.mock('@/src/components/procurement/DecisionSupportPanel', () => ({ DecisionSupportPanel: () => <div>Budget impact</div> }));
vi.mock('@/src/hooks/useProcurementDetail', () => ({ useProcurementDetail: (id?: string) => {
  const found = seed.find((item) => item.id === id);
  return { data: found ? { ...found, items: [], quotations: [], purchase_requests: [], purchase_orders: [], receipts: [], invoices: [], payments: [], statusEvents: [] } : undefined, isPending: false, isError: false, refetch: vi.fn() };
} }));
vi.mock('@/src/hooks/useProjectPosition', () => ({ useBudgetPosition: () => ({ rows: [], hasBudget: false, isPending: false, actualsPending: false }) }));
vi.mock('@/src/hooks/useProcurements', () => ({ useProcurements: () => procState, useProjectProcurements: () => procState }));
vi.mock('@/src/hooks/useScopedPurchaseList', () => ({ useScopedPurchaseList: () => ({
  ...procState, first: { rows: procState.data, total: procState.data.length, mayOrder: false, mayReadAllCases: false, totals: [] },
}) }));
vi.mock('@/src/hooks/useFkOptions', () => ({ useProjectOptions: () => ({ data: [] }), useVendorOptions: () => ({ data: [] }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: state.userId, org_id: 'org-1' }, role: state.role }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ effectiveRole: state.role, realRole: state.role }) }));

const RouteProbe = () => {
  const location = useLocation();
  const navigate = useNavigate();
  return <><button onClick={() => navigate(-1)}>History back</button><output data-testid="route">{location.pathname + location.search}</output></>;
};
const renderPage = (path: string) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <ToastProvider>
      <MemoryRouter initialEntries={[path]} useTransitions={false}><RouteProbe /><Procurement /></MemoryRouter>
    </ToastProvider>
  </QueryClientProvider>,
);
const route = () => screen.getByTestId('route').textContent;

beforeEach(() => { sessionStorage.clear(); state.rowRenders = 0; });

const expectDrawer = async () => {
  const drawer = await screen.findByRole('dialog', { name: 'Steel pipe' });
  expect(within(drawer).getByRole('button', { name: 'Approve' })).toBeInTheDocument();
  expect(within(drawer).getByRole('button', { name: 'Return' })).toBeInTheDocument();
  expect(within(drawer.querySelector<HTMLElement>('[data-drawer-header]')!).getByText('Requested')).toBeInTheDocument();
  expect(within(drawer).getByRole('link', { name: 'Open full page' })).toHaveAttribute('href', '/procurement/pc1');
  return drawer;
};

describe('#2054 Board card', () => {
  it('opens the drawer over the board, marks the card, and closes back onto the same board', async () => {
    renderPage('/procurement?view=board&q=Steel');
    const card = screen.getByRole('button', { name: 'Open Steel pipe' });
    await userEvent.click(card);
    const drawer = await expectDrawer();
    expect(route()).toMatch(/^\/procurement\?/);
    expect(route()).toContain('view=board');
    expect(route()).toContain('q=Steel');
    expect(route()).toContain('open=pc1');
    expect(card.className).toContain('ring-primary');

    await userEvent.click(within(drawer).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(route()).toBe('/procurement?view=board&q=Steel');
    await waitFor(() => expect(card).toHaveFocus());
  });

  it('Back closes the drawer and keeps the board', async () => {
    renderPage('/procurement?view=board');
    await userEvent.click(screen.getByRole('button', { name: 'Open Steel pipe' }));
    await expectDrawer();
    fireEvent.click(screen.getByText('History back'));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(route()).toBe('/procurement?view=board');
  });

  it('a modified click opens the full page in a new tab and no drawer', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    renderPage('/procurement?view=board');
    fireEvent.click(screen.getByRole('button', { name: 'Open Steel pipe' }), { ctrlKey: true });
    expect(open).toHaveBeenCalledWith('/procurement/pc1', '_blank', 'noopener');
    expect(route()).toBe('/procurement?view=board');
    open.mockRestore();
  });

  it('a shared link opens the drawer for a purchase the filter hides', async () => {
    renderPage('/procurement?view=board&status=Paid&open=pc1');
    expect(screen.queryByRole('button', { name: 'Open Steel pipe' })).not.toBeInTheDocument();
    await expectDrawer();
  });
});

describe('#2054 Grouped row', () => {
  it('opens the drawer from the title, marks the row, renders no row again, and returns the focus to it', async () => {
    renderPage('/procurement?view=grouped');
    const link = screen.getByRole('link', { name: 'Steel pipe' });
    state.rowRenders = 0;
    await userEvent.click(link);
    const drawer = await expectDrawer();
    expect(route()).toBe('/procurement?view=grouped&open=pc1');
    expect(link.closest('[aria-current="true"]')).not.toBeNull();
    expect(state.rowRenders).toBe(0);

    await userEvent.click(within(drawer).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(link).toHaveFocus());
    expect(link.closest('[aria-current="true"]')).toBeNull();
  });

  it('opens the drawer from the row body too, and closes onto the row title', async () => {
    renderPage('/procurement?view=grouped');
    await userEvent.click(screen.getByText('PR-pc1'));
    const drawer = await expectDrawer();
    await userEvent.click(within(drawer).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.getByRole('link', { name: 'Steel pipe' })).toHaveFocus());
  });

  it('a modified click keeps the page: the title its own link, the row body a new tab', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    renderPage('/procurement?view=grouped');
    const link = screen.getByRole('link', { name: 'Steel pipe' });
    expect(link).toHaveAttribute('href', '/procurement/pc1');
    fireEvent.click(link, { ctrlKey: true });
    expect(open).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('PR-pc1'), { metaKey: true });
    expect(open).toHaveBeenCalledWith('/procurement/pc1', '_blank', 'noopener');
    expect(route()).toBe('/procurement?view=grouped');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    open.mockRestore();
  });
});
