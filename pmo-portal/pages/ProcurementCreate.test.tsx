import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render as rtlRender, act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { QueryClientTestProvider } from '@/test/QueryClientTestProvider';
import { setHidePricesActive, setPricesHidden } from '@/src/lib/priceReadPath';
// C11: the purchase-type fields mount with the form now, so renders run inside the shared test
// query client; with no signed-in org the reads stay disabled, as the page itself sees.
const render = ((ui: Parameters<typeof rtlRender>[0], options?: Parameters<typeof rtlRender>[1]) =>
  rtlRender(<QueryClientTestProvider>{ui}</QueryClientTestProvider>, options)) as typeof rtlRender;

import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter, Route, Routes } from 'react-router';
import ProcurementCreate from './ProcurementCreate';
import { ProcurementError } from '@/src/lib/db/procurementLifecycle';
import { expectCreateShell, parentCrumb, renderTopBar } from '@/src/test/createShell';
import { financeTestI18n, financeTestI18nReady } from '@/test/financeI18nTestInstance';

const workOrders = vi.hoisted(() => ({ data: [] as unknown[] }));
vi.mock('@/src/hooks/useWorkOrders', () => ({ useProjectWorkOrders: () => ({ data: workOrders.data, isLoading: false, isError: false, refetch: vi.fn() }) }));
const stockCatalog = vi.hoisted(() => ({
  data: [] as Array<{ id: string; code: string; name: string; archived_at: string | null; unit?: { code: string } | null }>,
}));
vi.mock('@/src/hooks/useStock', () => ({
  useStockItems: () => ({ data: stockCatalog.data, isPending: false, isError: false, refetch: vi.fn() }),
}));
const mocks = vi.hoisted(() => ({
  createRequest: vi.fn(),
  createAtomic: vi.fn(),
  createItem: vi.fn(),
  navigate: vi.fn(),
  toast: vi.fn(),
  canCreate: true,
  currency: 'USD',
  orgFxContext: { data: { currency: 'USD' } as { currency: string } | undefined, isPlaceholderData: false, isError: false, isPending: false, refetch: vi.fn() },
  realRole: 'Admin' as string,
  projectQuery: { data: [{ value: 'p1', label: 'Project One' }], isPending: false, isError: false, refetch: vi.fn() },
  vendorQuery: { data: [{ value: 'v1', label: 'Supplier One' }], isPending: false, isError: false, refetch: vi.fn() },
}));
vi.mock('react-router', async (importOriginal) => ({ ...await importOriginal<typeof import('react-router')>(), useNavigate: () => mocks.navigate }));
vi.mock('@/src/auth/usePermission', async () => {
  const { can } = await vi.importActual<typeof import('@/src/auth/policy')>('@/src/auth/policy');
  return {
    usePermission: () => (action: never, entity: string) => entity === 'procurement'
      ? mocks.canCreate
      : can(action, entity as never, { realRole: mocks.realRole } as never),
  };
});
vi.mock('@/src/auth/impersonation', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/src/auth/impersonation')>(),
  useOptionalRealRole: () => mocks.realRole,
}));
vi.mock('@/src/hooks/useOrgFxContext', () => ({ useOrgFxContext: () => mocks.orgFxContext }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrencyState: () => ({
  currency: mocks.orgFxContext.data?.currency ?? 'USD',
  isResolved: mocks.orgFxContext.data !== undefined && !mocks.orgFxContext.isPlaceholderData,
  isError: mocks.orgFxContext.isError,
}) }));
vi.mock('@/src/hooks/useFkOptions', () => ({
  useProjectOptions: () => mocks.projectQuery,
  useVendorOptions: () => mocks.vendorQuery,
}));
vi.mock('@/src/hooks/useProcurementCrud', () => ({
  useCreateProcurement: () => ({ mutateAsync: mocks.createRequest, isPending: false }),
  useCreateProcurementWithItems: () => ({ mutateAsync: mocks.createAtomic, isPending: false }),
  useCreateProcurementItem: () => ({ mutateAsync: mocks.createItem, isPending: false }),
}));
vi.mock('@/src/components/blocks/Toast', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/src/components/blocks/Toast')>(),
  useToast: () => ({ toast: mocks.toast }),
}));

function renderCreate(path = '/procurement/new?have=need') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes><Route path="/procurement/new" element={<ProcurementCreate />} /></Routes>
    </MemoryRouter>,
  );
}

function estimatedTotalCell() {
  const cell = screen.getByTestId('line-items-section').querySelector('tfoot tr td:nth-child(4)');
  if (!(cell instanceof HTMLElement)) throw new Error('Estimated total cell is missing from the line items table.');
  return cell;
}

describe('AC-PROC1 one-page request creation', () => {
  beforeEach(() => {
    setHidePricesActive(false);
    setPricesHidden(false);
    vi.clearAllMocks();
    stockCatalog.data = [];
    mocks.canCreate = true;
    mocks.currency = 'USD';
    mocks.orgFxContext = { data: { currency: 'USD' }, isPlaceholderData: false, isError: false, isPending: false, refetch: vi.fn() };
    mocks.realRole = 'Admin';
    mocks.projectQuery.isPending = false; mocks.projectQuery.isError = false;
    mocks.projectQuery.data = [{ value: 'p1', label: 'Project One' }];
    mocks.vendorQuery.isPending = false; mocks.vendorQuery.isError = false;
    mocks.vendorQuery.data = [{ value: 'v1', label: 'Supplier One' }];
    mocks.createRequest.mockResolvedValue({ id: 'new-id' });
    mocks.createAtomic.mockResolvedValue({ id: 'new-id' });
    mocks.createItem.mockResolvedValue({});
  });

  afterEach(async () => {
    cleanup();
    await financeTestI18n.changeLanguage('en');
  });

  it('persists a chosen standard item when saving a pending line', async () => {
    stockCatalog.data = [{ id: 'stock-1', code: 'S-1', name: 'Steel bolts', archived_at: null }];
    renderCreate();
    fireEvent.change(screen.getByLabelText(/title/i), { target: { value: 'Site supplies' } });
    fireEvent.change(screen.getByLabelText('New item description'), { target: { value: 'Steel bol' } });
    fireEvent.click(screen.getByRole('option', { name: /Steel bolts/ }));
    fireEvent.change(screen.getByLabelText('New item quantity'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('New item unit price'), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(mocks.createAtomic).toHaveBeenCalledOnce());
    expect(mocks.createAtomic.mock.calls[0][0].lines).toEqual([expect.objectContaining({ name: 'Steel bolts', stockItemId: 'stock-1' })]);
  });

  it('keeps reference pickers unavailable during loading and offers retry after failure', async () => {
    mocks.projectQuery.isPending = true;
    mocks.vendorQuery.isError = true;
    const view = renderCreate();
    expect(screen.getByRole('combobox', { name: 'Project' })).toBeDisabled();
    expect(screen.getByRole('combobox', { name: 'Supplier' })).toBeDisabled();
    expect(screen.getByText(/loading projects/i)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /retry suppliers/i }));
    expect(mocks.vendorQuery.refetch).toHaveBeenCalled();
    mocks.projectQuery.isPending = false;
    mocks.vendorQuery.isError = false;
    mocks.vendorQuery.data = [{ value: 'v2', label: 'New Supplier' }];
    view.rerender(<QueryClientTestProvider><MemoryRouter initialEntries={['/procurement/new?have=need']}><Routes><Route path="/procurement/new" element={<ProcurementCreate />} /></Routes></MemoryRouter></QueryClientTestProvider>);
    fireEvent.click(screen.getByRole('combobox', { name: 'Supplier' }));
    expect(await screen.findByRole('option', { name: /New Supplier/ })).toBeVisible();
  });

  it('C5 keeps new line money unknown until currency resolves, offers retry after failure, and preserves the submit payload', () => {
    mocks.orgFxContext = { data: undefined, isPlaceholderData: true, isError: true, isPending: false, refetch: vi.fn() };
    renderCreate();
    fireEvent.change(screen.getByLabelText('New item description'), { target: { value: 'Steel beams' } });
    fireEvent.change(screen.getByLabelText('New item quantity'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('New item unit price'), { target: { value: '100' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add line item' }));
    expect(screen.getAllByText('Unknown')).toHaveLength(4);
    expect(screen.queryByText(/\$200/)).not.toBeInTheDocument();
    expect(screen.getByText("Your organisation's currency could not be loaded.")).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(mocks.orgFxContext.refetch).toHaveBeenCalledTimes(1);
    fireEvent.change(screen.getByLabelText(/title/i), { target: { value: 'Steel request' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(mocks.createAtomic).toHaveBeenCalledWith({
      id: expect.any(String),
      header: { title: 'Steel request', projectId: null, vendorId: null },
      lines: [expect.objectContaining({ id: expect.any(String), name: 'Steel beams', quantity: 2, rate: 100 })],
    });
    const submitted = mocks.createAtomic.mock.calls[0][0] as { header: Record<string, unknown>; lines: Array<Record<string, unknown>> };
    expect(submitted.header).not.toHaveProperty('currency');
    expect(submitted.header).not.toHaveProperty('amount');
    expect(submitted.header).not.toHaveProperty('total');
    expect(submitted.header).not.toHaveProperty('tax');
    expect(submitted.header).not.toHaveProperty('taxBasis');
    expect(submitted.lines[0]).not.toHaveProperty('currency');
    expect(submitted.lines[0]).not.toHaveProperty('amount');
    expect(submitted.lines[0]).not.toHaveProperty('total');
    expect(submitted.lines[0]).not.toHaveProperty('tax');
    expect(submitted.lines[0]).not.toHaveProperty('taxBasis');
  });

  it('#2514 includes a complete pending line in the same draft save and preserves added lines', async () => {
    renderCreate();
    fireEvent.change(screen.getByLabelText(/title/i), { target: { value: 'Office supplies' } });

    fireEvent.change(screen.getByLabelText('New item description'), { target: { value: 'Envelopes' } });
    fireEvent.change(screen.getByLabelText('New item quantity'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('New item unit price'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add line item' }));
    await waitFor(() => expect(screen.getByLabelText('New item description')).toHaveValue(''));

    fireEvent.change(screen.getByLabelText('New item description'), { target: { value: 'Paper' } });
    fireEvent.change(screen.getByLabelText('New item quantity'), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText('New item unit price'), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));

    await waitFor(() => expect(mocks.createAtomic).toHaveBeenCalledOnce());
    expect(mocks.createAtomic.mock.calls[0][0]).toMatchObject({
      header: { title: 'Office supplies' },
      lines: [
        expect.objectContaining({ name: 'Envelopes', quantity: 2, rate: 5 }),
        expect.objectContaining({ name: 'Paper', quantity: 3, rate: 10 }),
      ],
    });
  });

  it('#2514 includes the valid pending line in the estimate once before and after Add', async () => {
    renderCreate();
    fireEvent.change(screen.getByLabelText('New item description'), { target: { value: 'Existing' } });
    fireEvent.change(screen.getByLabelText('New item quantity'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('New item unit price'), { target: { value: '7' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Add line item' })); });
    await waitFor(() => expect(screen.getByLabelText('New item description')).toHaveValue(''));
    expect(estimatedTotalCell()).toHaveTextContent('$7');

    fireEvent.change(screen.getByLabelText('New item description'), { target: { value: 'Pending' } });
    fireEvent.change(screen.getByLabelText('New item quantity'), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText('New item unit price'), { target: { value: '12' } });
    expect(estimatedTotalCell()).toHaveTextContent('$43');

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Add line item' })); });
    await waitFor(() => expect(screen.getByLabelText('New item description')).toHaveValue(''));
    expect(estimatedTotalCell()).toHaveTextContent('$43');
    expect(within(estimatedTotalCell()).getAllByText('$43')).toHaveLength(1);
  });

  it('#2514 keeps the estimate unknown when a pending numeric value is invalid', async () => {
    renderCreate();
    fireEvent.change(screen.getByLabelText('New item description'), { target: { value: 'Existing' } });
    fireEvent.change(screen.getByLabelText('New item quantity'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('New item unit price'), { target: { value: '7' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Add line item' })); });
    await waitFor(() => expect(screen.getByLabelText('New item description')).toHaveValue(''));

    fireEvent.change(screen.getByLabelText('New item description'), { target: { value: 'Invalid price' } });
    fireEvent.change(screen.getByLabelText('New item quantity'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('New item unit price'), { target: { value: '-1' } });
    expect(estimatedTotalCell()).toHaveTextContent('—');
    expect(estimatedTotalCell()).not.toHaveTextContent('$0');
    expect(screen.getByLabelText('New line total')).toHaveTextContent('—');

    fireEvent.change(screen.getByLabelText('New item unit price'), { target: { value: '' } });
    expect(estimatedTotalCell()).toHaveTextContent('—');
    expect(screen.getByLabelText('New line total')).toHaveTextContent('—');
  });

  it('SEC-RS-5: shows the five intake choices to Finance and only the plain request to an Engineer', () => {
    mocks.realRole = 'Finance';
    const finance = renderCreate('/procurement/new');
    expect(screen.getByRole('heading', { name: 'What do you have?' })).toBeVisible();
    expect(screen.getByRole('button', { name: /A new need/i })).toBeVisible();
    expect(screen.getByRole('button', { name: /An order/i })).toBeVisible();
    expect(screen.getByRole('button', { name: /A supplier invoice/i })).toBeVisible();
    expect(screen.getByRole('button', { name: /A scheduled payment/i })).toBeVisible();
    expect(screen.getByRole('button', { name: /A document already in the accounting system/i })).toBeVisible();
    finance.unmount();

    mocks.realRole = 'Engineer';
    renderCreate('/procurement/new');
    // B3: one choice is no choice — an Engineer starts straight on the request form.
    expect(screen.queryByRole('heading', { name: 'What do you have?' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /new procurement/i })).toBeVisible();
    expect(screen.getByLabelText(/title/i)).toBeVisible();
    expect(screen.queryByRole('button', { name: /An order/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /A supplier invoice/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /payment/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /A document already in the accounting system/i })).not.toBeInTheDocument();
  });

  it('B3: an Engineer\'s back control leaves for the Procurement list, not a one-choice chooser', () => {
    mocks.realRole = 'Engineer';
    renderCreate('/procurement/new');
    expect(screen.queryByRole('button', { name: /What do you have\?/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Back to Procurement/ })).toBeVisible();
  });

  it('SEC-RS-5: an Engineer following a ?have=invoice link gets the request choice, not an invoice draft', () => {
    mocks.realRole = 'Engineer';
    renderCreate('/procurement/new?have=invoice');
    // The request form opens (never an invoice draft): its save button says draft, not "record invoice".
    expect(screen.getByRole('heading', { name: /new procurement/i })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeVisible();
    expect(screen.queryByRole('button', { name: /record invoice/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /A supplier invoice/i })).not.toBeInTheDocument();
    expect(mocks.createRequest).not.toHaveBeenCalled();
  });

  it('SEC-RS-5: the payment choice reads as a scheduled payment, never one already made', () => {
    mocks.realRole = 'Finance';
    renderCreate('/procurement/new');
    const choice = screen.getByRole('button', { name: /A scheduled payment/i });
    expect(choice).toHaveTextContent('Schedule a supplier payment');
    expect(screen.queryByText(/already made/i)).not.toBeInTheDocument();
  });

  it('holds navigation and unload while the transactional save is pending', async () => {
    let resolve!: (value: unknown) => void;
    mocks.createAtomic.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    renderCreate();
    fireEvent.change(screen.getByLabelText(/title/i), { target: { value: 'Pending' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(mocks.createAtomic).toHaveBeenCalledOnce());
    fireEvent.click(screen.getByRole('button', { name: 'Change type' }));
    expect(mocks.navigate).not.toHaveBeenCalled();
    expect(screen.getByText(/saving.*wait/i)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Leave' })).toBeDisabled();
    const unload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    resolve({ id: 'new-id' });
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith('/procurement/new-id', { replace: true }));
  });

  it('starts only one save when submit events arrive together', async () => {
    mocks.createAtomic.mockImplementationOnce(() => new Promise(() => {}));
    const view = renderCreate();
    fireEvent.change(screen.getByLabelText(/title/i), { target: { value: 'Once' } });
    const form = view.container.querySelector('form')!;
    act(() => { fireEvent.submit(form); fireEvent.submit(form); });
    expect(mocks.createAtomic).toHaveBeenCalledTimes(1);
  });

  it('keeps Save in the shared FormBar while Change type sits beside the page title', () => {
    renderCreate();
    const bar = screen.getByTestId('form-bar');
    const saves = screen.getAllByRole('button', { name: 'Save draft' });
    expect(saves).toHaveLength(1);
    expect(saves[0]).toHaveAttribute('type', 'submit');
    expect(bar).toContainElement(saves[0]);
    expect(saves[0]).toBeDisabled();
    expect(within(bar).getByTestId('form-bar-reason')).toHaveTextContent('Enter a title first');
    expect(saves[0]).toHaveAccessibleDescription('Enter a title first');
    const cancel = within(bar).getByRole('button', { name: 'Cancel' });
    expect(cancel).toBeEnabled();
    expect(cancel.className).toContain('hover:bg-muted');
    // DOM order: Cancel precedes the primary, so the primary is first from the right.
    expect(cancel.compareDocumentPosition(saves[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const header = screen.getByRole('heading', { name: /new procurement/i }).closest('[data-testid="page-header"]');
    expect(header).not.toBeNull();
    expect(within(header as HTMLElement).getAllByRole('button')).toHaveLength(1);
    expect(within(header as HTMLElement).getByRole('button', { name: 'Change type' })).toBeVisible();
    expect(within(header as HTMLElement).queryByRole('button', { name: 'Save draft' })).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/title/i), { target: { value: 'Office supplies' } });
    expect(saves[0]).toBeEnabled();
    expect(screen.queryByTestId('form-bar-reason')).not.toBeInTheDocument();
  });

  it('retries an uncertain save with the same header and line IDs', async () => {
    mocks.createAtomic.mockRejectedValueOnce(new Error('network'));
    renderCreate();
    fireEvent.change(screen.getByLabelText(/title/i), { target: { value: 'Retry' } });
    fireEvent.change(screen.getByLabelText('New item description'), { target: { value: 'Paper' } });
    fireEvent.change(screen.getByLabelText('New item quantity'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('New item unit price'), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: /add line item/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith('/procurement/new-id', { replace: true }));
    expect(mocks.createAtomic).toHaveBeenCalledTimes(2);
    expect(mocks.createAtomic.mock.calls[1][0]).toEqual(mocks.createAtomic.mock.calls[0][0]);
  });

  it('AC-PROC1-001 shows the need form fields and line editor but no quotations', () => {
    renderCreate();
    expect(screen.getByRole('heading', { name: /new procurement/i })).toBeVisible();
    expect(screen.getByLabelText(/title/i)).toBeVisible();
    expect(screen.getByLabelText(/project/i)).toBeVisible();
    expect(screen.getByLabelText(/supplier/i)).toBeVisible();
    expect(screen.getByLabelText(/budget category/i)).toBeVisible();
    expect(screen.getByTestId('line-items-section')).toBeVisible();
    expect(screen.queryByText(/quotation/i)).not.toBeInTheDocument();
  });

  it('opens the create grid with its editable add row inside the table', () => {
    renderCreate();
    const table = screen.getByRole('table', { name: 'Line items' });
    expect(within(table).getByText('New line')).toBeVisible();
    expect(within(table).getByLabelText('New item description')).toBeInTheDocument();
    expect(within(table).getByRole('button', { name: 'Add line item' })).toBeInTheDocument();
    expect(screen.queryByText('No line items yet. Add one below.')).not.toBeInTheDocument();
  });

  it('keeps the short budget helper visible and reveals the full approval rule by keyboard', async () => {
    const user = userEvent.setup();
    renderCreate();
    expect(screen.getByText('Decides who approves')).toBeInTheDocument();
    expect(screen.queryByText(/spend within the project's budget/i)).not.toBeInTheDocument();
    const help = screen.getByRole('button', { name: 'About who approves' });
    help.focus();
    expect(help).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(await screen.findByText("Decides who approves: spend within the project's budget for this category goes to the project approver.")).toBeVisible();
  });

  it('keeps a Procurement exit alongside the type-change control for capture roles', () => {
    renderCreate();
    expect(screen.getByRole('button', { name: 'Back to Procurement' })).toBeVisible();
    const header = screen.getByRole('heading', { name: /new procurement/i }).closest('[data-testid="page-header"]');
    expect(within(header as HTMLElement).getByRole('button', { name: 'Change type' })).toBeVisible();
  });

  it('keeps quantity and unit-price labels with the line row and the estimate above the phone footer', () => {
    const originalMatchMedia = window.matchMedia;
    const originalWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 390 });
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn((media: string) => ({
        matches: false,
        media,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      } as unknown as MediaQueryList)),
    });

    try {
      renderCreate();
      const quantity = screen.getByLabelText('New item quantity');
      const unitPrice = screen.getByLabelText('New item unit price');
      const quantityDefinition = quantity.closest('dd');
      const priceDefinition = unitPrice.closest('dd');
      expect(quantityDefinition?.previousElementSibling).toHaveTextContent('Qty');
      expect(priceDefinition?.previousElementSibling).toHaveTextContent('Unit price');

      const estimate = screen.getByRole('group', { name: 'Estimated total' });
      expect(within(estimate).getByText('Estimated total')).toBeVisible();
      expect(within(estimate).getByText('—')).toBeVisible();
      expect(within(estimate).queryByText('Description')).not.toBeInTheDocument();
      expect(within(estimate).queryByText('Line total')).not.toBeInTheDocument();
      const bar = screen.getByTestId('form-bar');
      expect(estimate.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: originalWidth });
      Object.defineProperty(window, 'matchMedia', { configurable: true, value: originalMatchMedia });
    }
  });

  it('AC-PROC1-002 choosing a new need saves the request and its entered line before replacing to detail', async () => {
    renderCreate('/procurement/new');
    fireEvent.click(screen.getByRole('button', { name: /A new need/i }));
    fireEvent.change(screen.getByLabelText(/title/i), { target: { value: 'Office supplies' } });
    fireEvent.change(screen.getByLabelText('New item description'), { target: { value: 'Paper' } });
    fireEvent.change(screen.getByLabelText('New item quantity'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('New item unit price'), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: /add line item/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith('/procurement/new-id', { replace: true }));
    expect(mocks.createAtomic).toHaveBeenCalledWith({ id: expect.any(String), header: { title: 'Office supplies', projectId: null, vendorId: null }, lines: [expect.objectContaining({ id: expect.any(String), name: 'Paper', quantity: 2, rate: 10 })] });
    expect(mocks.createItem).not.toHaveBeenCalled();
    expect(mocks.navigate).toHaveBeenCalledWith('/procurement/new-id', { replace: true });
  });

  it('choosing an order saves the header and opens purchase-order capture', async () => {
    renderCreate('/procurement/new');
    fireEvent.click(screen.getByRole('button', { name: /An order/i }));
    fireEvent.change(screen.getByLabelText(/title/i), { target: { value: 'Cement order' } });
    fireEvent.click(screen.getByRole('button', { name: /^Save and record/ }));
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith('/procurement/new-id/timeline?record=po', { replace: true }));
    expect(mocks.createAtomic).toHaveBeenCalledWith({ id: expect.any(String), header: { title: 'Cement order', projectId: null, vendorId: null }, lines: [] });
    expect(mocks.createItem).not.toHaveBeenCalled();
  });

  it.each([
    ['invoice', 'A supplier invoice', 'invoice'],
    ['payment', 'A scheduled payment', 'payment'],
  ] as const)('choosing %s opens its matching capture without line items', async (have, choice, record) => {
    renderCreate('/procurement/new');
    fireEvent.click(screen.getByRole('button', { name: new RegExp(choice, 'i') }));
    fireEvent.change(screen.getByLabelText(/title/i), { target: { value: `Existing ${have}` } });
    fireEvent.click(screen.getByRole('button', { name: /^Save and record/ }));
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith(`/procurement/new-id/timeline?record=${record}`, { replace: true }));
    expect(mocks.createItem).not.toHaveBeenCalled();
  });

  it('takes Finance to accounting-system documents that are not in a procurement', () => {
    mocks.realRole = 'Finance';
    renderCreate('/procurement/new');
    fireEvent.click(screen.getByRole('button', { name: /A document already in the accounting system/i }));
    expect(mocks.navigate).toHaveBeenCalledWith('/procurement?tab=orphans');
    expect(mocks.createRequest).not.toHaveBeenCalled();
  });

  it('lists suppliers by name only: no type word is repeated on every option of the supplier picker', async () => {
    renderCreate();
    fireEvent.click(screen.getByRole('combobox', { name: 'Supplier' }));
    const supplierOption = await screen.findByRole('option', { name: /Supplier One/ });
    expect(supplierOption).toHaveTextContent(/^Supplier One$/);
  });

  it('AC-PROC1-004 skips the question for ?have=invoice and omits line items', () => {
    renderCreate('/procurement/new?have=invoice');
    expect(screen.queryByRole('heading', { name: 'What do you have?' })).not.toBeInTheDocument();
    expect(screen.getByLabelText(/title/i)).toBeVisible();
    expect(screen.getByLabelText(/project/i)).toBeVisible();
    expect(screen.getByLabelText(/supplier/i)).toBeVisible();
    expect(screen.queryByLabelText(/budget category/i)).not.toBeInTheDocument();
    expect(screen.queryByTestId('line-items-section')).not.toBeInTheDocument();
  });

  it('asks before Change type returns to the question when the form is dirty', () => {
    renderCreate('/procurement/new');
    fireEvent.click(screen.getByRole('button', { name: /A new need/i }));
    fireEvent.change(screen.getByLabelText(/title/i), { target: { value: 'Cable' } });
    fireEvent.click(screen.getByRole('button', { name: 'Change type' }));

    const guard = screen.getByRole('alertdialog', { name: 'Discard your changes?' });
    expect(guard).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'What do you have?' })).not.toBeInTheDocument();
    fireEvent.click(within(guard).getByRole('button', { name: 'Keep editing' }));
    expect(screen.getByLabelText(/title/i)).toHaveValue('Cable');

    fireEvent.click(screen.getByRole('button', { name: 'Change type' }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(screen.getByRole('heading', { name: 'What do you have?' })).toBeVisible();
  });

  it('C7 Discard on Change type empties the form, and Keep editing changes nothing', async () => {
    renderCreate('/procurement/new');
    fireEvent.click(screen.getByRole('button', { name: /A new need/i }));
    fireEvent.change(screen.getByLabelText(/title/i), { target: { value: 'Cable' } });
    fireEvent.change(screen.getByLabelText('Budget category'), { target: { value: 'Materials' } });
    fireEvent.click(screen.getByRole('combobox', { name: 'Supplier' }));
    fireEvent.click(await screen.findByRole('option', { name: /Supplier One/ }));
    fireEvent.change(screen.getByLabelText('New item description'), { target: { value: 'Paper' } });
    fireEvent.change(screen.getByLabelText('New item quantity'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('New item unit price'), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add line item' }));
    expect(screen.getByRole('button', { name: 'Edit Paper' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Change type' }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(screen.getByLabelText(/title/i)).toHaveValue('Cable');
    expect(screen.getByLabelText('Budget category')).toHaveValue('Materials');
    expect(screen.getByRole('button', { name: 'Edit Paper' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Change type' }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    fireEvent.click(screen.getByRole('button', { name: /A new need/i }));

    expect(screen.getByLabelText(/title/i)).toHaveValue('');
    expect(screen.getByLabelText('Budget category')).toHaveValue('');
    expect(screen.queryByText('Paper')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit Paper' })).not.toBeInTheDocument();

    // The emptied form still saves, and nothing from the discarded draft is sent.
    fireEvent.change(screen.getByLabelText(/title/i), { target: { value: 'Fresh request' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(mocks.createAtomic).toHaveBeenCalledOnce());
    expect(mocks.createAtomic).toHaveBeenCalledWith({
      id: expect.any(String),
      header: { title: 'Fresh request', projectId: null, vendorId: null },
      lines: [],
    });
  });

  it('AC-PROC1-003 preselects project from query and creates nothing when leaving', () => {
    const { unmount } = renderCreate('/procurement/new?project=p1&have=need');
    expect(screen.getByText('Project One')).toBeVisible();
    unmount();
    expect(mocks.createRequest).not.toHaveBeenCalled();
    expect(mocks.createItem).not.toHaveBeenCalled();
  });

  it('JOB-PU21 a project with one open work order starts the request on it and saves it with the request', async () => {
    workOrders.data = [
      { id: 'wo-open', status: 'Issued', title: 'Pump house', wo_number: 'WO-1' },
      { id: 'wo-done', status: 'Closed', title: 'Old job', wo_number: 'WO-0' },
      { id: 'wo-void', status: 'Cancelled', title: 'Dropped', wo_number: 'WO-X' },
    ];
    try {
      renderCreate('/procurement/new?project=p1&have=need&title=Pipes&lineName=Pipe&lineQty=3&lineRate=10');
      fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
      await waitFor(() => expect(mocks.createAtomic).toHaveBeenCalledOnce());
      expect(mocks.createAtomic.mock.calls[0][0].header).toMatchObject({ projectId: 'p1', workOrderId: 'wo-open' });
    } finally { workOrders.data = []; }
  });

  it('JOB-PU21 a project with several open work orders asks for one and never picks for the person', async () => {
    workOrders.data = [
      { id: 'wo-a', status: 'Issued', title: 'A', wo_number: 'WO-A' },
      { id: 'wo-b', status: 'Draft', title: 'B', wo_number: 'WO-B' },
    ];
    try {
      renderCreate('/procurement/new?project=p1&have=need&title=Pipes&lineName=Pipe&lineQty=3&lineRate=10');
      fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
      await waitFor(() => expect(mocks.createAtomic).toHaveBeenCalledOnce());
      expect(mocks.createAtomic.mock.calls[0][0].header).not.toHaveProperty('workOrderId');
    } finally { workOrders.data = []; }
  });

  it('AC-STK-RESTOCK-1 opens pre-filled from a Stock link: title, project, one line at the shortfall', async () => {
    renderCreate('/procurement/new?have=need&project=p1&from=%2Fstock%2Freorder&title=CEM%20-%20Cement&lineName=Cement%20(bag)&lineQty=30&lineRate=12.5');
    expect(screen.getByLabelText(/title/i)).toHaveValue('CEM - Cement');
    expect(screen.getByText('Project One')).toBeVisible();
    expect(screen.getByText('Cement (bag)')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(mocks.createAtomic).toHaveBeenCalledOnce());
    expect(mocks.createAtomic.mock.calls[0][0].header.projectId).toBe('p1');
    expect(mocks.createAtomic.mock.calls[0][0].lines).toEqual([expect.objectContaining({ name: 'Cement (bag)', quantity: 30, rate: 12.5 })]);
  });

  it('AC-STK-RESTOCK-1 with no known unit value the price stays empty (never 0) and the line waits in the entry row', () => {
    renderCreate('/procurement/new?have=need&from=%2Fstock%2Freorder&title=CEM&lineName=Cement%20(bag)&lineQty=30');
    expect(screen.getByDisplayValue('Cement (bag)')).toBeVisible();
    expect(screen.getByDisplayValue('30')).toBeVisible();
    expect(screen.getByLabelText('New item unit price')).toHaveValue('');
  });

  it('AC-STK-RESTOCK-2 Cancel and Back return to the page the request started from, not the list', () => {
    renderCreate('/procurement/new?have=need&from=%2Fstock%2Freorder');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(mocks.navigate).toHaveBeenLastCalledWith('/stock/reorder');
    fireEvent.click(screen.getByRole('button', { name: /^back/i }));
    expect(mocks.navigate).toHaveBeenLastCalledWith('/stock/reorder');
  });

  it('AC-STK-RESTOCK-2 ignores an external origin and falls back to the list', () => {
    renderCreate('/procurement/new?have=need&from=https%3A%2F%2Fevil.test');
    fireEvent.click(screen.getByRole('button', { name: /^back/i }));
    expect(mocks.navigate).toHaveBeenLastCalledWith('/procurement');
  });

  it('AC-PROC1-004 disables Save with a missing-title reason when empty and validates inline on submit', () => {
    renderCreate();
    const bar = screen.getByTestId('form-bar');
    const save = within(bar).getByRole('button', { name: 'Save draft' });
    expect(save).toBeDisabled();
    expect(save).toHaveAccessibleDescription('Enter a title first');

    fireEvent.submit(save.closest('form')!);
    expect(screen.getByText('A procurement title is required.')).toBeVisible();
    expect(mocks.createRequest).not.toHaveBeenCalled();
  });

  it('AC-PROC1-005 preserves the draft and retries the same atomic request after failure', async () => {
    mocks.createAtomic.mockRejectedValueOnce(new Error('network'));
    renderCreate();
    fireEvent.change(screen.getByLabelText(/title/i), { target: { value: 'Original request' } });
    fireEvent.change(screen.getByLabelText('New item description'), { target: { value: 'Paper' } });
    fireEvent.change(screen.getByLabelText('New item quantity'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('New item unit price'), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: /add line item/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(screen.getByText('Paper')).toBeVisible();
    expect(screen.getByLabelText(/title/i)).toBeDisabled();
    expect(screen.getByLabelText(/project/i)).toBeDisabled();
    expect(screen.getByLabelText(/supplier/i)).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith('/procurement/new-id', { replace: true }));
    expect(mocks.createAtomic.mock.calls[1][0]).toEqual(mocks.createAtomic.mock.calls[0][0]);
  });

  it('allows correction when the server definitively rejects invalid input', async () => {
    mocks.createAtomic.mockRejectedValueOnce(new ProcurementError('Invalid input', '22023'));
    renderCreate();
    fireEvent.change(screen.getByLabelText(/title/i), { target: { value: 'Invalid' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await screen.findByRole('alert');
    expect(screen.getByLabelText(/title/i)).toBeEnabled();
  });

  it('permits correcting an overflow line and retrying the draft', async () => {
    mocks.createAtomic.mockRejectedValueOnce(new ProcurementError('Numeric overflow', '22003'));
    renderCreate();
    fireEvent.change(screen.getByLabelText(/title/i), { target: { value: 'Overflow' } });
    fireEvent.change(screen.getByLabelText('New item description'), { target: { value: 'Paper' } });
    fireEvent.change(screen.getByLabelText('New item quantity'), { target: { value: '1000000' } });
    fireEvent.change(screen.getByLabelText('New item unit price'), { target: { value: '1000000' } });
    fireEvent.click(screen.getByRole('button', { name: /add line item/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Edit Paper' }));
    fireEvent.change(screen.getByLabelText('Edit quantity for Paper'), { target: { value: '2' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Save' }).at(-1)!);
    await waitFor(() => expect(screen.queryByLabelText('Edit quantity for Paper')).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith('/procurement/new-id', { replace: true }));
    expect(mocks.createAtomic.mock.calls[1][0].lines[0].quantity).toBe(2);
  });

  it.each([
    ['An order', 'po'], ['A supplier invoice', 'invoice'], ['A scheduled payment', 'payment'],
  ])('retains %s capture mode through an uncertain save and intake', async (choice, record) => {
    mocks.createAtomic.mockRejectedValueOnce(new Error('network'));
    renderCreate('/procurement/new');
    fireEvent.click(screen.getByRole('button', { name: new RegExp(choice, 'i') }));
    fireEvent.change(screen.getByLabelText(/title/i), { target: { value: 'Existing document' } });
    fireEvent.click(screen.getByRole('button', { name: /^Save and record/ }));
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Change type' }));
    expect(screen.getByRole('button', { name: /A new need/i })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: new RegExp(choice, 'i') }));
    expect(screen.getByLabelText(/title/i)).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /^Save and record/ }));
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith(`/procurement/new-id/timeline?record=${record}`, { replace: true }));
    expect(mocks.createAtomic.mock.calls[1][0]).toEqual(mocks.createAtomic.mock.calls[0][0]);
  });

  it('allows a stale supplier to be corrected after a definitive reference rejection', async () => {
    mocks.createAtomic.mockRejectedValueOnce(new ProcurementError('Reference unavailable', '23503'));
    mocks.vendorQuery.data = [{ value: 'v1', label: 'Supplier One' }, { value: 'v2', label: 'Supplier Two' }];
    renderCreate();
    fireEvent.change(screen.getByLabelText(/title/i), { target: { value: 'Supplies' } });
    fireEvent.click(screen.getByRole('combobox', { name: 'Supplier' }));
    fireEvent.click(await screen.findByRole('option', { name: /Supplier One/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await screen.findByRole('alert');
    expect(screen.getByRole('combobox', { name: 'Supplier' })).toBeEnabled();
    fireEvent.click(screen.getByRole('combobox', { name: 'Supplier' }));
    fireEvent.click(await screen.findByRole('option', { name: /Supplier Two/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith('/procurement/new-id', { replace: true }));
    expect(mocks.createAtomic.mock.calls[1][0].header.vendorId).toBe('v2');
  });

  it('keeps an uncertain attempt frozen when a later retry rejects a stale reference', async () => {
    mocks.createAtomic.mockRejectedValueOnce(new Error('network')).mockRejectedValueOnce(new ProcurementError('Reference unavailable', '23503'));
    renderCreate();
    fireEvent.change(screen.getByLabelText(/title/i), { target: { value: 'Original' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(mocks.createAtomic).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled());
    expect(screen.getByLabelText(/title/i)).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith('/procurement/new-id', { replace: true }));
    expect(mocks.createAtomic.mock.calls[2][0]).toEqual(mocks.createAtomic.mock.calls[0][0]);
  });

  it('keeps the classified permission reason in the form until another attempt', async () => {
    mocks.createAtomic.mockRejectedValueOnce(new ProcurementError('Request refused', '42501'));
    renderCreate();
    fireEvent.change(screen.getByLabelText(/title/i), { target: { value: 'Original' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    const alert = await screen.findByRole('alert');
    expect(alert.closest('form')).not.toBeNull();
    expect(alert.tagName).toBe('DIV');
    expect(alert).toHaveClass('rounded-md', 'border', 'border-destructive/25', 'bg-destructive/[0.04]', 'px-3', 'py-2', 'text-sm', 'text-destructive-text');
    expect(alert.querySelector('p')).toHaveClass('font-semibold');
    expect(alert.textContent).toBe("You don't have permission to do that.");
    expect(mocks.toast).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/title/i), { target: { value: 'Edited' } });
    expect(alert).toBeVisible();
  });

  it.each(['42501', '22023', '23503', 'P0001', '22003', '23514', '42601'])('allows editing after first definitive refusal %s', async (code) => {
    mocks.createAtomic.mockRejectedValueOnce(new ProcurementError('Refused', code));
    renderCreate();
    fireEvent.change(screen.getByLabelText(/title/i), { target: { value: 'Original' } });
    fireEvent.change(screen.getByLabelText('New item description'), { target: { value: 'Paper' } });
    fireEvent.change(screen.getByLabelText('New item quantity'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('New item unit price'), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: /add line item/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(screen.getByLabelText(/title/i)).toHaveValue('Original');
    expect(screen.getByLabelText(/title/i)).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Edit Paper' })).toBeEnabled();
    fireEvent.change(screen.getByLabelText(/title/i), { target: { value: 'Corrected' } });
    expect(screen.getByRole('alert')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalled());
    expect(mocks.createAtomic.mock.calls[1][0].id).not.toBe(mocks.createAtomic.mock.calls[0][0].id);
    expect(mocks.createAtomic.mock.calls[1][0].header.title).toBe('Corrected');
  });

  it.each(['REQUEST_TIMEOUT', '40001', '40P01', '57014', '08006', '500'])('keeps an uncertain %s outcome locked and explains reconciliation', async (code) => {
    mocks.createAtomic.mockRejectedValueOnce(new ProcurementError('Unknown outcome', code));
    renderCreate();
    fireEvent.change(screen.getByLabelText(/title/i), { target: { value: 'Original' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/may have completed/i);
    expect(screen.getByLabelText(/title/i)).toBeDisabled();
    expect(screen.getByRole('button', { name: /check.*status/i })).toBeVisible();
  });

  it('keeps the attempt locked when P0001 follows a timeout', async () => {
    mocks.createAtomic.mockRejectedValueOnce(new ProcurementError('Timeout', 'REQUEST_TIMEOUT'))
      .mockRejectedValueOnce(new ProcurementError('Refused', 'P0001'));
    renderCreate();
    fireEvent.change(screen.getByLabelText(/title/i), { target: { value: 'Original' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(mocks.createAtomic).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/may have completed/i));
    expect(screen.getByLabelText(/title/i)).toBeDisabled();
    expect(mocks.createAtomic.mock.calls[1][0]).toEqual(mocks.createAtomic.mock.calls[0][0]);
  });

  it('explains empty project and optional supplier pickers', async () => {
    mocks.projectQuery.data = [];
    mocks.vendorQuery.data = [];
    renderCreate();
    fireEvent.click(screen.getByRole('combobox', { name: 'Project' }));
    expect(await screen.findByText(/no projects available/i)).toBeVisible();
    fireEvent.click(screen.getByRole('combobox', { name: 'Supplier' }));
    expect(await screen.findByText(/supplier is optional/i)).toBeVisible();
  });

  it('shows server reconciliation instructions for a conflicting ID', async () => {
    mocks.createAtomic.mockRejectedValueOnce(new ProcurementError('Open the saved request to reconcile it before retrying.', '23505'));
    renderCreate();
    fireEvent.change(screen.getByLabelText(/title/i), { target: { value: 'Office supplies' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/reconcile it before retrying/i);
    expect(screen.getByRole('button', { name: /open saved request/i })).toBeVisible();
  });

  it('AC-PROC1-006 disables line controls while the request is saving', async () => {
    let resolveSave!: (value: unknown) => void;
    mocks.createAtomic.mockImplementationOnce(() => new Promise((resolve) => { resolveSave = resolve; }));
    renderCreate();
    fireEvent.change(screen.getByLabelText(/title/i), { target: { value: 'Office supplies' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(mocks.createAtomic).toHaveBeenCalled());
    const bar = screen.getByTestId('form-bar');
    expect(within(bar).getByTestId('button-spinner')).toBeInTheDocument();
    expect(within(bar).getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(screen.getByRole('button', { name: /add line item/i })).toBeDisabled();
    resolveSave({ id: 'new-id' });
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith('/procurement/new-id', { replace: true }));
  });

  it('AC-PROC1-008 formats draft line totals in the organization currency', () => {
    mocks.orgFxContext.data = { currency: 'IDR' };
    renderCreate();
    fireEvent.change(screen.getByLabelText('New item description'), { target: { value: 'Paper' } });
    fireEvent.change(screen.getByLabelText('New item quantity'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('New item unit price'), { target: { value: '10' } });
    expect(screen.getByLabelText('New line total')).toHaveTextContent('IDR');
    expect(screen.getByLabelText('New line total')).not.toHaveTextContent('$');
  });

  it('AC-PROC1-006 keeps the create permission gate on the route', () => {
    mocks.canCreate = false;
    renderCreate();
    expect(screen.getByRole('heading', { name: /do not have permission/i })).toBeVisible();
    expect(screen.queryByLabelText(/title/i)).not.toBeInTheDocument();
  });

  it('AC-PROC1-007 holds Back behind a confirm once something is typed, creates nothing', () => {
    renderCreate('/procurement/new');
    fireEvent.click(screen.getByRole('button', { name: 'Back to Procurement' }));
    expect(mocks.navigate).toHaveBeenCalledWith('/procurement');
    mocks.navigate.mockClear();
    fireEvent.click(screen.getByRole('button', { name: /A new need/i }));
    fireEvent.change(screen.getByLabelText(/title/i), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Back to Procurement' }));
    expect(mocks.navigate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(mocks.navigate).toHaveBeenCalledWith('/procurement');
    expect(mocks.createAtomic).not.toHaveBeenCalled();
  });

  it('AC-PROC1-008 an unpriced line shows an unknown total, never 0', () => {
    renderCreate();
    fireEvent.change(screen.getByLabelText('New item description'), { target: { value: 'Paper' } });
    fireEvent.click(screen.getByRole('button', { name: /add/i }));
    expect(screen.queryByText('$0')).not.toBeInTheDocument();
  });

  it('#2514 blocks an invalid pending row and explains the fields that need correction', async () => {
    renderCreate();
    fireEvent.change(screen.getByLabelText(/title/i), { target: { value: 'Office supplies' } });
    fireEvent.change(screen.getByLabelText('New item quantity'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('New item unit price'), { target: { value: '-1' } });

    const saveDraft = screen.getByRole('button', { name: 'Save draft' });
    const form = saveDraft.closest('form');
    fireEvent.click(saveDraft);

    expect(mocks.createAtomic).not.toHaveBeenCalled();
    expect(await screen.findByText('Item is required.')).toBeVisible();
    expect(screen.getByText('Unit price cannot be negative and must have no more than 2 decimal places.')).toBeVisible();
    expect(screen.getByLabelText('New item description')).toHaveFocus();
    expect(screen.getByLabelText('New item description')).toHaveValue('');
    expect(screen.getByLabelText('New item quantity')).toHaveValue('2');
    expect(screen.getByLabelText('New item unit price')).toHaveValue('-1');

    fireEvent.submit(form as HTMLFormElement);
    expect(mocks.createAtomic).not.toHaveBeenCalled();
  });

  it('#2514 localizes pending-row Save errors in Indonesian and restores English for later tests', async () => {
    await financeTestI18nReady;
    await financeTestI18n.changeLanguage('id');
    render(
      <I18nextProvider i18n={financeTestI18n}>
        <MemoryRouter initialEntries={['/procurement/new?have=need']}>
          <Routes><Route path="/procurement/new" element={<ProcurementCreate />} /></Routes>
        </MemoryRouter>
      </I18nextProvider>,
    );
    fireEvent.change(screen.getByRole('textbox', { name: /Title/ }), { target: { value: 'Perlengkapan kantor' } });
    fireEvent.change(screen.getByLabelText('Jumlah item baru'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('Harga satuan item baru'), { target: { value: '-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));

    expect(mocks.createAtomic).not.toHaveBeenCalled();
    expect(await screen.findByText('Nama item wajib diisi.')).toBeVisible();
    expect(screen.getByText('Harga satuan tidak boleh negatif dan maksimal 2 angka desimal.')).toBeVisible();
    expect(screen.getByLabelText('Deskripsi item baru')).toHaveFocus();
  });

  it('C1(c) treats add-row input as unsaved work for the existing leave guard', () => {
    renderCreate();
    fireEvent.change(screen.getByLabelText('New item quantity'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Back to Procurement' }));

    expect(screen.getByRole('alertdialog', { name: 'Discard your changes?' })).toBeVisible();
    expect(mocks.navigate).not.toHaveBeenCalled();
  });
});

describe('ProcurementCreate landmarks (#1339)', () => {
  // The app shell owns the one <main>; the page nests inside it, so a page-level <main> is a second landmark.
  const mainCount = (path: string) => {
    render(
      <MemoryRouter initialEntries={[path]}>
        <main><Routes><Route path="/procurement/new" element={<ProcurementCreate />} /></Routes></main>
      </MemoryRouter>,
    );
    return screen.getAllByRole('main').length;
  };

  it.each([
    ['intake', '/procurement/new', true],
    ['form', '/procurement/new?have=need', true],
    ['denied', '/procurement/new', false],
  ])('adds no second main landmark on the %s view', (_view, path, allowed) => {
    mocks.canCreate = allowed;
    expect(mainCount(path)).toBe(1);
  });
});

describe('New procurement in the create shell (#2447)', () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.canCreate = true; mocks.realRole = 'Admin'; });

  it('has one title above the panels, one phone back link and the bar at the window foot', () => {
    renderCreate();
    expectCreateShell('New procurement', 'Back to Procurement');
    expect(within(screen.getByTestId('page-header')).getByRole('button', { name: 'Change type' })).toBeInTheDocument();
  });

  it('the type step uses the same back link and keeps its own heading, with no title row', () => {
    renderCreate('/procurement/new');
    expect(screen.getByTestId('create-shell')).toContainElement(screen.getByRole('heading', { name: 'What do you have?' }));
    expect(screen.queryByTestId('page-header')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back to Procurement' }).parentElement).toHaveClass('hidden', 'max-[1100px]:flex');
  });

  it('the top-bar parent link asks before it drops a dirty form', async () => {
    const toParent = vi.fn();
    renderTopBar('/procurement/new', toParent);
    renderCreate();
    fireEvent.change(screen.getByLabelText(/^title/i), { target: { value: 'Pipes' } });
    fireEvent.click(parentCrumb());
    expect(await screen.findByRole('alertdialog', { name: 'Discard your changes?' })).toBeInTheDocument();
    expect(toParent).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(toParent).toHaveBeenCalledWith('/procurement');
  });
});
