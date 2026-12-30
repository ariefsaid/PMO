import { render as rtlRender, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { QueryClientTestProvider } from '@/test/QueryClientTestProvider';
// C11: the follow-up task button mounts with its host page now, so every render here runs
// inside the shared test query client and the button's open-task read is stubbed quiet.
const render = ((ui: Parameters<typeof rtlRender>[0], options?: Parameters<typeof rtlRender>[1]) =>
  rtlRender(<QueryClientTestProvider>{ui}</QueryClientTestProvider>, options)) as typeof rtlRender;
vi.mock('@/src/lib/repositories', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/lib/repositories')>();
  return { repositories: { ...actual.repositories, task: { ...actual.repositories.task, findOpenForRecord: async () => null } } };
});

import React from 'react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  detail: { data: undefined as unknown, isPending: false, isError: false, error: null as unknown, refetch: vi.fn() },
  updateVendor: vi.fn().mockResolvedValue(undefined),
  history: { data: { pages: [{ rows: [{ slip_id: 'slip-history', slip_number: 'TAX-HISTORY', status: 'void' }] }] }, isLoading: false, isError: false, hasNextPage: false, refetch: vi.fn(), fetchNextPage: vi.fn() },
  realRole: 'Finance',
  effectiveRole: 'Finance',
  toast: vi.fn(),
  vendor: { data: [{ value: 'vendor-new', label: 'New supplier' }], isPending: false, isError: false, refetch: vi.fn() },
}));
vi.mock('@/src/hooks/useProcurementFilesBatch', () => ({ useProcurementFilesBatch: () => ({ data: undefined, isError: false }) }));
vi.mock('@/src/hooks/useDomainOwnershipMode', async () => await import('@/test/domainOwnershipMock'));
vi.mock('@/src/hooks/useProcurementItemEligibility', () => ({ useProcurementItemEligibility: () => ({ data: true, isPending: false, isError: false, isFetching: false, refetch: vi.fn() }) }));

vi.mock('@/src/hooks/useProcurementDetail', () => ({
  useProcurementDetail: () => h.detail,
  useProcurementMutations: () => ({ transition: { mutateAsync: vi.fn(), isPending: false }, createQuotation: { mutateAsync: vi.fn(), isPending: false }, createReceipt: { mutateAsync: vi.fn(), isPending: false }, createInvoice: { mutateAsync: vi.fn(), isPending: false }, captureVendorInvoice: { mutateAsync: vi.fn(), isPending: false }, setEfaktur: { mutateAsync: vi.fn(), isPending: false } }),
}));
vi.mock('@/src/hooks/useProcurementCrud', () => ({ useProcurementCrudMutations: () => ({ updateHeader: { mutateAsync: vi.fn(), isPending: false }, updateVendor: { mutateAsync: h.updateVendor, isPending: false }, createItem: { mutateAsync: vi.fn(), isPending: false }, updateItem: { mutateAsync: vi.fn(), isPending: false }, deleteItem: { mutateAsync: vi.fn(), isPending: false }, selectQuote: { mutateAsync: vi.fn(), isPending: false } }) }));
vi.mock('@/src/hooks/useVendorWithholdingSlips', () => ({
  useVendorWithholdingCoverage: () => ({ data: [], isLoading: false, isError: false, refetch: vi.fn() }),
  useVendorWithholdingRegister: () => h.history,
  useVendorWithholdingSlipMutations: () => ({ record: { mutateAsync: vi.fn(), isPending: false }, correct: { mutateAsync: vi.fn(), isPending: false }, void: { mutateAsync: vi.fn(), isPending: false } }),
}));
vi.mock('@/pages/procurement/VendorWithholdingSlipModal', () => ({ VendorWithholdingSlipModal: ({ invoice, onSave }: { invoice: { id: string }; onSave: (input: { slipId: string }) => void }) => <div role="dialog" aria-label="Record modal"><span>{invoice.id}</span><button onClick={() => onSave({ slipId: 'new-slip' })}>Save evidence</button></div> }));
vi.mock('@/pages/procurement/VendorWithholdingSlipDetails', () => ({ VendorWithholdingSlipDetails: ({ slipId, onClose, onOpenProcurement, suppressArrivalFocus }: { slipId: string; onClose: () => void; onOpenProcurement?: (procurementId: string, slipId: string, invoiceId: string) => void; suppressArrivalFocus?: boolean }) => <div data-testid="slip-detail" data-suppress-arrival-focus={suppressArrivalFocus ? 'true' : 'false'}>Details: {slipId}<button onClick={onClose}>Close slip</button><button onClick={() => onOpenProcurement?.('case-b', slipId, 'invoice-2')}>Open bill in case</button></div> }));
vi.mock('@/pages/procurement/ProcurementLedger', () => ({ ProcurementLedger: ({ invoices, onRecordWithholdingSlip, onWithholdingHistory, onSetVendor, vendorMissing, canWriteWithholdingSlip, targetInvoiceId }: { invoices: { id: string; vi_number?: string }[]; onRecordWithholdingSlip: (invoice: { id: string }) => void; onWithholdingHistory: (invoiceId: string) => void; onSetVendor?: () => void; vendorMissing: boolean; canWriteWithholdingSlip: boolean; targetInvoiceId?: string }) => <section aria-label="Bill row" data-target-invoice={targetInvoiceId}><span>{invoices[0]?.vi_number}</span>{vendorMissing && onSetVendor ? <button onClick={onSetVendor}>Set supplier</button> : canWriteWithholdingSlip ? <button onClick={() => onRecordWithholdingSlip(invoices[0])}>Record bukti potong</button> : null}<button onClick={() => onWithholdingHistory(invoices[0].id)}>Bill history</button></section> }));
vi.mock('@/src/hooks/useFkOptions', () => ({ useVendorOptions: () => h.vendor, useProjectOptions: () => ({ data: [] }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'requester', org_id: 'org-1' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.realRole, effectiveRole: h.effectiveRole }) }));
vi.mock('@/src/hooks/useErpItemOptions', () => ({ useErpItemOptions: () => ({ connected: false }) }));
vi.mock('@/src/hooks/useBudget', () => ({ useProjectBudget: () => ({ data: 1, isPending: false, isError: false }) }));
// The budget panel and header line also read the project's budget positions (no QueryClient is mounted here).
vi.mock('@/src/hooks/useProjectBudgetPositions', () => ({
  useProjectBudgetPositions: () => ({ data: undefined, isPending: false, isError: false }),
}));
vi.mock('@/src/hooks/useProcurements', () => ({ useProjectCommittedSpend: () => ({ data: 0 }), useProjectReservedSpend: () => ({ data: 0 }) }));
vi.mock('@/src/hooks/useAgentContext', () => ({ useAgentContext: () => ({ setEntity: vi.fn() }) }));
vi.mock('@/src/hooks/useListReturn', () => ({ useListReturn: () => ({ returnToList: vi.fn() }) }));
vi.mock('@/src/components/history/RecordHistory', () => ({ RecordHistory: () => null }));
vi.mock('@/src/components/blocks/Toast', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/components/blocks/Toast')>();
  return { ...actual, useToast: () => ({ toast: h.toast }) };
});

vi.mock('@/src/hooks/useProcurementRecords', () => ({ useProcurementRecordMutations: () => ({ createPurchaseRequest: { mutateAsync: vi.fn(), isPending: false }, createRfq: { mutateAsync: vi.fn(), isPending: false }, createPurchaseOrder: { mutateAsync: vi.fn(), isPending: false }, createPayment: { mutateAsync: vi.fn(), isPending: false } }) }));
vi.mock('@/src/hooks/useProcurementFiles', () => import('@/pages/__tests__/helpers/procurementFilesMock'));
vi.mock('@/src/hooks/useProjects', () => import('@/pages/__tests__/helpers/projectScopeMock'));
vi.mock('@/src/hooks/useErpPurchases', () => import('@/pages/__tests__/helpers/erpPurchasesMock'));
import ProcurementDetails from '../ProcurementDetails';

const procurement = {
  id: 'proc-001', code: 'PROC-001', title: 'Office equipment', status: 'Paid' as const, total_value: 50000, currency: 'IDR',
  pr_number: 'PR-001', po_number: null, vq_number: null, approval_notes: null, rejection_notes: null,
  requested_by_id: 'requester', approved_by_id: null, vendor_id: 'vendor-1', project_id: 'project-1', org_id: 'org-1',
  created_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-01T00:00:00Z', project: null, vendor: null,
  requested_by: null, approved_by: null, items: [], quotations: [], receipts: [],
  invoices: [{ id: 'invoice-1', vi_number: 'VI-001', currency: 'IDR', withheld_amount: 20000, withheld_pph_type: 'pph23' }],
  purchase_requests: [], rfqs: [], purchase_orders: [], payments: [], statusEvents: [],
};
function LocationText() { const location = useLocation(); return <output data-testid="location">{location.pathname}{location.search}</output>; }
function renderAt(path: string) {
  return render(<MemoryRouter initialEntries={[path]}><Routes><Route path="/procurement/:procurementId/:tab?" element={<><ProcurementDetails /><LocationText /></>} /></Routes></MemoryRouter>);
}
beforeEach(() => {
  h.detail.data = procurement; h.detail.isPending = false; h.detail.isError = false; h.detail.error = null;
  h.updateVendor.mockClear();
  h.toast.mockClear();
  h.vendor.isPending = false; h.vendor.isError = false; h.vendor.data = [{ value: 'vendor-new', label: 'New supplier' }];
  h.realRole = 'Finance'; h.effectiveRole = 'Finance';
  h.history.data = { pages: [{ rows: [{ slip_id: 'slip-history', slip_number: 'TAX-HISTORY', status: 'void' }] }] };
  h.history.isLoading = false; h.history.isError = false;
});

describe('AC-BUPOT-016/018 ProcurementDetails wiring', () => {
  it('waits for supplier references and retries failures before allowing selection', async () => {
    h.detail.data = { ...procurement, vendor_id: null };
    h.vendor.isPending = true;
    const view = renderAt('/procurement/proc-001/files');
    fireEvent.click(screen.getByRole('button', { name: 'Set supplier' }));
    expect(screen.getByRole('combobox', { name: 'Supplier' })).toBeDisabled();
    expect(screen.getByText(/loading suppliers/i)).toBeVisible();
    h.vendor.isPending = false; h.vendor.isError = true;
    view.rerender(<QueryClientTestProvider><MemoryRouter initialEntries={['/procurement/proc-001/files']}><Routes><Route path="/procurement/:procurementId/:tab?" element={<><ProcurementDetails /><LocationText /></>} /></Routes></MemoryRouter></QueryClientTestProvider>);
    fireEvent.click(screen.getByRole('button', { name: /retry suppliers/i }));
    expect(h.vendor.refetch).toHaveBeenCalled();
    h.vendor.isError = false; h.vendor.data = [{ value: 'updated', label: 'Updated supplier' }];
    view.rerender(<QueryClientTestProvider><MemoryRouter initialEntries={['/procurement/proc-001/files']}><Routes><Route path="/procurement/:procurementId/:tab?" element={<><ProcurementDetails /><LocationText /></>} /></Routes></MemoryRouter></QueryClientTestProvider>);
    fireEvent.click(screen.getByRole('combobox', { name: 'Supplier' }));
    expect(await screen.findByRole('option', { name: 'Updated supplier' })).toBeVisible();
  });

  it('closes the open supplier picker when cached references fail and permits selection after retry', async () => {
    h.detail.data = { ...procurement, vendor_id: null };
    const view = renderAt('/procurement/proc-001/files');
    fireEvent.click(screen.getByRole('button', { name: 'Set supplier' }));
    fireEvent.click(screen.getByRole('combobox', { name: 'Supplier' }));
    const cached = await screen.findByRole('option', { name: 'New supplier' });
    h.vendor.isError = true;
    view.rerender(<QueryClientTestProvider><MemoryRouter initialEntries={['/procurement/proc-001/files']}><Routes><Route path="/procurement/:procurementId/:tab?" element={<><ProcurementDetails /><LocationText /></>} /></Routes></MemoryRouter></QueryClientTestProvider>);
    expect(screen.getByRole('combobox', { name: 'Supplier' })).toBeDisabled();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    fireEvent.click(cached);
    expect(screen.getByRole('button', { name: 'Save supplier' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /retry suppliers/i }));
    expect(h.vendor.refetch).toHaveBeenCalled();
    h.vendor.isError = false; h.vendor.data = [{ value: 'updated', label: 'Updated supplier' }];
    view.rerender(<QueryClientTestProvider><MemoryRouter initialEntries={['/procurement/proc-001/files']}><Routes><Route path="/procurement/:procurementId/:tab?" element={<><ProcurementDetails /><LocationText /></>} /></Routes></MemoryRouter></QueryClientTestProvider>);
    fireEvent.click(screen.getByRole('combobox', { name: 'Supplier' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Updated supplier' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save supplier' }));
    await waitFor(() => expect(h.updateVendor).toHaveBeenCalledWith('updated'));
  });

  it('lets Finance set only the missing supplier on a billed procurement record, then permits slip recording', async () => {
    const vendorlessBilled = { ...procurement, vendor_id: null };
    h.detail.data = vendorlessBilled;
    const view = renderAt('/procurement/proc-001/files');
    fireEvent.click(screen.getByRole('button', { name: 'Set supplier' }));

    fireEvent.click(screen.getByRole('combobox', { name: 'Supplier' }));
    expect(await screen.findByRole('option', { name: 'New supplier' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('option', { name: 'New supplier' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save supplier' }));

    await waitFor(() => expect(h.updateVendor).toHaveBeenCalledWith('vendor-new'));
    h.detail.data = { ...vendorlessBilled, vendor_id: 'vendor-new' };
    view.rerender(<QueryClientTestProvider><MemoryRouter initialEntries={['/procurement/proc-001/files']}><Routes><Route path="/procurement/:procurementId/:tab?" element={<><ProcurementDetails /><LocationText /></>} /></Routes></MemoryRouter></QueryClientTestProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Record bukti potong' }));
    expect(screen.getByRole('dialog', { name: 'Record modal' })).toHaveTextContent('invoice-1');
  });

  it('#2044 Set supplier takes the focus, Escape closes the picker first and then the dialog, and the focus returns', async () => {
    h.detail.data = { ...procurement, vendor_id: null };
    const user = userEvent.setup();
    renderAt('/procurement/proc-001/files');
    const opener = screen.getByRole('button', { name: 'Set supplier' });
    await user.click(opener);
    const dialog = await screen.findByRole('dialog', { name: 'Set supplier' });
    const picker = within(dialog).getByRole('combobox', { name: 'Supplier' });
    await waitFor(() => expect(picker).toHaveFocus());

    await user.keyboard('{Enter}');
    expect(await screen.findByRole('option', { name: 'New supplier' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('option', { name: 'New supplier' })).not.toBeInTheDocument());
    expect(screen.getByRole('dialog', { name: 'Set supplier' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Set supplier' })).not.toBeInTheDocument());
    expect(opener).toHaveFocus();
    expect(h.updateVendor).not.toHaveBeenCalled();
  });

  it('#2044 the supplier dialog stays in the Files tab, open, while the person reads the record behind it', async () => {
    h.detail.data = { ...procurement, vendor_id: null };
    const user = userEvent.setup();
    renderAt('/procurement/proc-001/files');
    await user.click(screen.getByRole('button', { name: 'Set supplier' }));
    const dialog = await screen.findByRole('dialog', { name: 'Set supplier' });
    expect(screen.getByRole('tabpanel')).toContainElement(dialog);
    await user.click(within(screen.getByRole('region', { name: 'Bill row' })).getByText('VI-001'));
    expect(dialog).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
  });

  it('#2081 Enter on the chosen supplier saves it once, and Enter or Esc does nothing while the save runs', async () => {
    h.detail.data = { ...procurement, vendor_id: null };
    let finish = () => {};
    h.updateVendor.mockImplementationOnce(() => new Promise<undefined>((done) => { finish = () => done(undefined); }));
    const user = userEvent.setup();
    renderAt('/procurement/proc-001/files');
    await user.click(screen.getByRole('button', { name: 'Set supplier' }));
    const dialog = await screen.findByRole('dialog', { name: 'Set supplier' });
    const picker = within(dialog).getByRole('combobox', { name: 'Supplier' });
    await waitFor(() => expect(picker).toHaveFocus());
    await user.keyboard('{Enter}');
    await user.keyboard('New');
    await waitFor(() => expect(screen.getByRole('option', { name: 'New supplier' })).toHaveAttribute('data-highlighted'));
    await user.keyboard('{Enter}');
    await waitFor(() => expect(picker).toHaveFocus());
    expect(picker).toHaveTextContent('New supplier');
    // Choosing from the open list only chooses.
    expect(h.updateVendor).not.toHaveBeenCalled();
    await user.keyboard('{Enter}{Enter}{Escape}');
    expect(h.updateVendor).toHaveBeenCalledOnce();
    expect(h.updateVendor).toHaveBeenCalledWith('vendor-new');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(dialog).toBeInTheDocument();
    finish();
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
  });

  it('#2081 Space still opens the list again after a supplier is chosen, and Enter there does not save', async () => {
    h.detail.data = { ...procurement, vendor_id: null };
    const user = userEvent.setup();
    renderAt('/procurement/proc-001/files');
    await user.click(screen.getByRole('button', { name: 'Set supplier' }));
    const picker = await screen.findByRole('combobox', { name: 'Supplier' });
    await user.click(picker);
    await user.click(await screen.findByRole('option', { name: 'New supplier' }));
    await waitFor(() => expect(picker).toHaveFocus());
    await user.keyboard(' ');
    await screen.findByRole('option', { name: 'New supplier' });
    await user.keyboard('{Enter}');
    expect(h.updateVendor).not.toHaveBeenCalled();
  });

  it('#2081 the Save supplier button that is off says why', async () => {
    h.detail.data = { ...procurement, vendor_id: null };
    const user = userEvent.setup();
    renderAt('/procurement/proc-001/files');
    await user.click(screen.getByRole('button', { name: 'Set supplier' }));
    const save = await screen.findByRole('button', { name: 'Save supplier' });
    expect(save).toBeDisabled();
    expect(save).toHaveAccessibleDescription('Choose a supplier first');
    expect(screen.getByText('Choose a supplier first')).toBeVisible();
    await user.click(screen.getByRole('combobox', { name: 'Supplier' }));
    await user.click(await screen.findByRole('option', { name: 'New supplier' }));
    expect(save).toBeEnabled();
    expect(save).not.toHaveAccessibleDescription();
  });

  it('hides Set supplier from Engineer under the live procurements_update role policy', () => {
    h.realRole = 'Engineer'; h.effectiveRole = 'Engineer';
    h.detail.data = { ...procurement, vendor_id: null };
    renderAt('/procurement/proc-001/files');
    expect(screen.queryByRole('button', { name: 'Set supplier' })).not.toBeInTheDocument();
  });

  it('hides Set supplier while an Admin is impersonating another role', () => {
    h.realRole = 'Admin'; h.effectiveRole = 'Engineer';
    h.detail.data = { ...procurement, vendor_id: null };
    renderAt('/procurement/proc-001/files');
    expect(screen.queryByRole('button', { name: 'Set supplier' })).not.toBeInTheDocument();
  });

  it('shows Set supplier to Finance under the live procurements_update role policy', () => {
    h.realRole = 'Finance'; h.effectiveRole = 'Finance';
    h.detail.data = { ...procurement, vendor_id: null };
    renderAt('/procurement/proc-001/files');
    expect(screen.getByRole('button', { name: 'Set supplier' })).toBeInTheDocument();
  });

  it('shows the stale-supplier recovery message and refetches after a conditional write conflict', async () => {
    h.detail.data = { ...procurement, vendor_id: null };
    h.updateVendor.mockRejectedValueOnce(Object.assign(new Error('A vendor was already set.'), { code: 'VENDOR_ALREADY_SET' }));
    renderAt('/procurement/proc-001/files');
    fireEvent.click(screen.getByRole('button', { name: 'Set supplier' }));
    fireEvent.click(screen.getByRole('combobox', { name: 'Supplier' }));
    fireEvent.click(await screen.findByRole('option', { name: 'New supplier' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save supplier' }));
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith('A supplier was already set. Refresh to see it.', undefined, 'warning'));
    expect(h.detail.refetch).toHaveBeenCalled();
  });

  it('opens the record modal from a paid bill row', () => {
    renderAt('/procurement/proc-001/files');
    expect(within(screen.getByRole('region', { name: 'Bill row' })).getByText('VI-001')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Record bukti potong' }));
    expect(screen.getByRole('dialog', { name: 'Record modal' })).toHaveTextContent('invoice-1');
    expect(screen.getByRole('button', { name: 'Save evidence' })).toBeInTheDocument();
  });

  it('opens slip details from the URL and closing removes bupot targets, preserving other params', async () => {
    renderAt('/procurement/proc-001?keep=1&bupot=slip-from-url&bupotBill=invoice-2&tabHint=history');
    expect(screen.getByTestId('slip-detail')).toHaveTextContent('Details: slip-from-url');
    fireEvent.click(screen.getByRole('button', { name: 'Close slip' }));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/procurement/proc-001?keep=1&tabHint=history'));
  });

  it('#961 open-case-scroll carries the selected slip and linked bill to the target Files ledger (the case ledger, #1404)', async () => {
    renderAt('/procurement/proc-001?bupot=slip-from-url');
    fireEvent.click(screen.getByRole('button', { name: 'Open bill in case' }));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/procurement/case-b/files?bupot=slip-from-url&bupotBill=invoice-2'));
    expect(screen.getByRole('tab', { name: /^Files/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('slip-detail')).toHaveTextContent('Details: slip-from-url');
    expect(screen.getByTestId('slip-detail')).toHaveAttribute('data-suppress-arrival-focus', 'true');
    expect(screen.getByRole('region', { name: 'Bill row' })).toHaveAttribute('data-target-invoice', 'invoice-2');
  });

  it('#961 F15 states that this bill has no withholding history', async () => {
    h.history.data = { pages: [{ rows: [] }] };
    renderAt('/procurement/proc-001/files');
    fireEvent.click(screen.getByRole('button', { name: 'Bill history' }));
    expect(await screen.findByText('No withholding slips recorded for this bill.')).toBeInTheDocument();
    expect(screen.queryByTestId('liststate-loading')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('opens a retained slip from the bill history entry point, including void entries', async () => {
    renderAt('/procurement/proc-001/files');
    const historyOpener = screen.getByRole('button', { name: 'Bill history' });
    historyOpener.focus();
    fireEvent.click(historyOpener);
    expect(await screen.findByRole('heading', { name: 'Bukti potong history', level: 2 })).toHaveFocus();
    expect(screen.getByText(/TAX-HISTORY · void/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(historyOpener).toHaveFocus());
    fireEvent.click(historyOpener);
    fireEvent.click(screen.getByRole('button', { name: 'View bukti potong' }));
    expect(screen.getByTestId('slip-detail')).toHaveTextContent('Details: slip-history');
  });
});

// Case-reference register (#1020) has its own tests; isolate it from the details-page harness.
vi.mock('@/src/hooks/useErpPurchaseLinks', () => import('@/pages/__tests__/helpers/erpPurchaseLinksMock'));
vi.mock('@/src/hooks/useErpJournalLines', () => import('@/pages/__tests__/helpers/erpJournalLinesMock'));
vi.mock('@/src/hooks/useProcurementGates', () => import('@/pages/__tests__/helpers/procurementGatesMock'));
vi.mock('@/src/hooks/useProcurementMicrosoftReferences', () => ({ useProcurementMicrosoftReferences: () => ({ query: { data: [] } }) }));
vi.mock('@/pages/procurement/ProcurementMicrosoftReferences', () => ({ ProcurementMicrosoftReferences: () => null }));
