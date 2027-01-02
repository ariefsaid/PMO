import { fireEvent, render, screen, waitFor, within, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast as sonnerToast } from 'sonner';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi, afterEach } from 'vitest';
import { QueryClientTestProvider } from '@/test/QueryClientTestProvider';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { jobTap, resetJobTap } from '@/src/test/jobTap';
import { formatCurrency } from '@/src/lib/format';
import { expectCreateShell, parentCrumb, renderTopBar } from '@/src/test/createShell';
const h = vi.hoisted(() => ({
  advOptions: null as null | { value: string; label: string; floatId?: string | null }[], advTruncated: false, searchRead: vi.fn(),
  transition: vi.fn(), create: vi.fn(), addLine: vi.fn(), capture: vi.fn(), cleanup: vi.fn(), may: vi.fn(() => true), navigate: vi.fn(), claims: [] as unknown[], claimsArgs: [] as unknown[][], readiness: 'ready' as string, choices: [] as { float_id: string; custodian_name: string; project_name?: string; currency?: string | null; remaining?: number }[], choicesArgs: [] as unknown[][], limit: null as number | null, orgCurrency: { currency: 'IDR', isResolved: true, isError: false }, setFloat: vi.fn(), adv: { pending: false, error: false, refetch: vi.fn() }, proj: { pending: false, error: false, refetch: vi.fn() } }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => h.may }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'user-1', org_id: 'org-1' } }) }));
// An advance's float is read from the advance record itself; `h.claims` stands in for that record here.
vi.mock('./expenses/useOwnAdvanceOptions', () => ({
  useOwnAdvanceOptions: () => ({ options: h.advOptions ?? [{ value: 'adv-1', label: 'EXP-1 · Rp 1', floatId: (h.claims.find((c) => (c as { id: string }).id === 'adv-1') as { imprest_float_id?: string | null } | undefined)?.imprest_float_id ?? null }], truncated: h.advTruncated, isPending: h.adv.pending, isError: h.adv.error, refetch: h.adv.refetch }),
}));
vi.mock('@/src/lib/repositories/expenseClaims', () => ({ ownAdvanceReads: { search: (...args: unknown[]) => h.searchRead(...args) } }));
const projectRows = vi.hoisted(() => [{ id: 'p1', name: 'Contractual Project one', short_name: 'North Terminal' }, { id: 'p2', name: 'Project two', short_name: null }]);
vi.mock('@/src/hooks/useProjectSearch', () => ({ useProjectSearch: () => ({ rows: projectRows, status: 'ready', onQueryChange: vi.fn(), onOpenChange: vi.fn(), onRetry: vi.fn(), hasMore: false, onLoadMore: vi.fn() }) }));
vi.mock('@/src/hooks/useProjectIdentities', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/src/hooks/useProjectIdentities')>()), useProjectIdentityById: (id?: string) => ({ data: projectRows.find((r) => r.id === id) ?? null, isError: false, isFetching: false, refetch: vi.fn() }) }));
import { optionNames, pickOption } from '@/src/test/pickCombobox';
const floatField = () => screen.findByRole('combobox', { name: 'Charge to site cash' });
const pickFloat = (name: RegExp = /Cass Custodian/) => pickOption(floatField(), name);
const pickProject = (id: string) => pickOption(screen.getByRole('combobox', { name: 'Project' }), id === 'p1' ? /North Terminal/ : /Project two/);
vi.mock('@/src/hooks/useExpenseClaims', () => ({ useClaimPurchases: () => ({ isPending: false, data: new Map() }), useExpenseClaims: (...args: unknown[]) => { h.claimsArgs.push(args); return { data: { rows: h.claims } }; }, useExpenseClaimMutations: () => ({ create: { mutateAsync: h.create }, addLine: { mutateAsync: h.addLine }, transition: { mutateAsync: h.transition } }) }));
vi.mock('@/src/hooks/useImprest', () => ({
  useImprestProcurementLimit: () => ({ data: h.limit }),
  useSetClaimFloat: () => ({ mutateAsync: h.setFloat }),
}));
vi.mock('@/src/lib/repositories/imprest', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/lib/repositories/imprest')>();
  return { imprestRepository: {
    ...actual.imprestRepository,
    floatChoices: (project: string, category: string | null, read?: { query: string; offset: number } | { floatId: string }) => {
      h.choicesArgs.push([project, category, read]);
      if (!read) return Promise.resolve(h.choices);
      if ('floatId' in read) return Promise.resolve(h.choices.filter((row) => row.float_id === read.floatId));
      const hits = h.choices.filter((row) => row.custodian_name.toLowerCase().includes(read.query.toLowerCase()));
      return Promise.resolve(hits.slice(read.offset, read.offset + 26));
    },
  } };
});
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrencyState: () => h.orgCurrency }));
vi.mock('@/src/hooks/useExpensePostingReadiness', () => ({ useExpensePostingReadiness: () => ({ state: h.readiness, retry: vi.fn() }) }));
vi.mock('@/src/hooks/useExpenseCapture', () => ({ useExpenseCapture: () => ({ capture: h.capture, cleanupUnlinkedAttachment: h.cleanup, recovery: null }) }));
vi.mock('react-router', async (importOriginal) => { const actual = await importOriginal<typeof import('react-router')>(); return { ...actual, useNavigate: () => h.navigate }; });
import ExpenseClaimNew from './ExpenseClaimNew';

// The toast library's store replays still-active toasts into the next provider — clear them.
afterEach(() => {
  act(() => { sonnerToast.dismiss(); });
});

const renderPage = () => render(<QueryClientTestProvider><MemoryRouter initialEntries={['/expenses/new']}><ToastProvider><Routes><Route path="/expenses/new" element={<ExpenseClaimNew />} /></Routes></ToastProvider></MemoryRouter></QueryClientTestProvider>);
describe('Expense claim one-page capture (AC-EXP1-001..005)', () => {
 beforeEach(() => { vi.clearAllMocks(); h.cleanup.mockResolvedValue(undefined); h.may.mockReturnValue(true); h.claims = []; h.readiness = 'ready'; h.choices = []; h.choicesArgs = []; h.limit = null; h.orgCurrency = { currency: 'IDR', isResolved: true, isError: false }; h.adv.pending = false; h.adv.error = false; h.proj.pending = false; h.proj.error = false; h.setFloat.mockResolvedValue(undefined); h.create.mockResolvedValue({ id: 'claim-1' }); h.addLine.mockResolvedValue({}); h.capture.mockResolvedValue('claim-1'); });
 it('AC-002 #1325: new expense project options show the short name only', async () => { renderPage(); expect(await optionNames(screen.getByRole('combobox', { name: 'Project' }))).toEqual([expect.stringContaining('North Terminal'), expect.stringContaining('Project two')]); });
 it('keeps project and budget category labelled as individual fields', () => {
  renderPage();
  const project = screen.getByLabelText('Project');
  const category = screen.getByLabelText('Budget category');
  expect(project).toHaveRole('combobox');
  expect(category).toHaveRole('combobox');
  expect(screen.getAllByLabelText(/project/i)).toEqual([project]);
  expect(screen.getAllByLabelText(/budget category/i)).toEqual([category]);
 });
 it('includes project, budget category and purpose in the saved draft header', async () => {
  renderPage();
  fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Client visit' } });
  await pickProject('p1');
  fireEvent.change(screen.getByLabelText('Budget category'), { target: { value: 'Vehicle' } });
  fireEvent.change(screen.getByLabelText('Purpose'), { target: { value: 'Visit the site' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
  await waitFor(() => expect(h.capture).toHaveBeenCalled());
  expect(h.capture.mock.calls[0][0].header).toMatchObject({ projectId: 'p1', budgetCategory: 'Vehicle', purpose: 'Visit the site' });
 });
 it('keeps each expense line grouped and shows the already computed total', () => {
  h.orgCurrency = { currency: 'USD', isResolved: true, isError: false };
  renderPage();
  fireEvent.change(screen.getByLabelText(/^Date/), { target: { value: '2026-10-20' } });
  fireEvent.change(screen.getByLabelText(/^Type/), { target: { value: 'Travel' } });
  fireEvent.change(screen.getByLabelText(/^Description/), { target: { value: 'Train fare' } });
  fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '10' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add line' }));
  fireEvent.change(screen.getAllByLabelText(/^Date/)[1], { target: { value: '2026-10-21' } });
  fireEvent.change(screen.getAllByLabelText(/^Type/)[1], { target: { value: 'Meals' } });
  fireEvent.change(screen.getAllByLabelText(/^Description/)[1], { target: { value: 'Lunch' } });
  fireEvent.change(screen.getAllByLabelText(/^Amount/)[1], { target: { value: '2.50' } });

  const firstLine = screen.getByRole('group', { name: 'Expense line 1' });
  expect(within(firstLine).getByLabelText(/^Date/)).toBeInTheDocument();
  expect(within(firstLine).getByLabelText(/^Type/)).toBeInTheDocument();
  expect(within(firstLine).getByLabelText(/^Description/)).toBeInTheDocument();
  expect(within(firstLine).getByLabelText(/^Amount/)).toBeInTheDocument();
  expect(screen.getByText('Total')).toBeInTheDocument();
  expect(screen.getByText(formatCurrency(12.5, 'USD', { precision: 'minor' }))).toBeInTheDocument();
 });
 it('shows the organization currency alongside the amount input', () => {
  h.orgCurrency = { currency: 'USD', isResolved: true, isError: false };
  renderPage();
  expect(screen.getByLabelText(/^Amount/)).toBeInTheDocument();
  expect(screen.getByText('USD')).toBeInTheDocument();
 });
 it('explains the category decision briefly and names the draft action', () => {
  renderPage();
  expect(screen.getByText('Decides who approves')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Save draft' })).toBeInTheDocument();
 });
 it('keeps the full category approval rule reachable beside Budget category', async () => {
  renderPage();
  const categoryLabel = screen.getByText('Budget category', { selector: 'label' });
  const categoryField = categoryLabel.parentElement;
  expect(categoryField).not.toBeNull();
  const help = within(categoryField!).getByRole('button', { name: 'About who approves' });

  fireEvent.click(help);

  expect(await screen.findByText(/^Decides who approves:/)).toBeVisible();
 });
 it('guards Back to Expenses while the claim has unsaved values', () => {
  renderPage();
  fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Unsaved trip' } });
  fireEvent.click(screen.getByRole('button', { name: 'Back to Expenses' }));
  expect(screen.getByRole('alertdialog', { name: 'Discard your changes?' })).toBeInTheDocument();
  expect(h.navigate).not.toHaveBeenCalled();
 });
 it('keeps the primary action in ONE place: the docked form bar, ghost Cancel and Save draft to its left, no copy at the top', () => {
  renderPage();
  const submits = screen.getAllByRole('button', { name: 'Submit claim' });
  const drafts = screen.getAllByRole('button', { name: 'Save draft' });
  expect(submits).toHaveLength(1);
  expect(drafts).toHaveLength(1);
  expect(submits[0]).toHaveAttribute('type', 'submit');
  expect(drafts[0]).toHaveAttribute('type', 'button');
  const bar = screen.getByTestId('form-bar');
  expect(bar).toHaveAttribute('data-mobile-action-bar');
  expect(bar).toContainElement(drafts[0]);
  expect(bar).toContainElement(submits[0]);
  // Fixed to the window foot, as on every create screen (#2447).
  expect(bar).toHaveClass('fixed');
  expect(bar.className).toContain('bottom-[var(--phone-nav-height)]');
  const cancel = screen.getByRole('button', { name: 'Cancel' });
  expect(bar).toContainElement(cancel);
  expect(cancel.className).toContain('hover:bg-muted');
  expect(cancel.compareDocumentPosition(drafts[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(drafts[0].compareDocumentPosition(submits[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
 });
 it('AC-EXP1-001 renders editable header, lines and receipts without a separate claim amount', () => { renderPage(); expect(screen.getByLabelText(/Title/)).toBeInTheDocument(); expect(screen.getByLabelText('Project')).toBeInTheDocument(); expect(screen.getByLabelText('Budget category')).toBeInTheDocument(); expect(screen.getByLabelText('Purpose')).toBeInTheDocument(); expect(screen.getByText('Lines')).toBeInTheDocument(); expect(screen.getByLabelText('Receipt (optional)')).toBeInTheDocument(); expect(screen.getAllByLabelText(/^Amount/)).toHaveLength(1); });
 it.each(['0', 'not-an-amount'])('C1: a populated invalid amount (%s) is reported as invalid, not missing', (amount) => {
  renderPage();
  fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Trip' } });
  fireEvent.change(screen.getByLabelText(/^Date/), { target: { value: '2026-10-20' } });
  fireEvent.change(screen.getByLabelText(/^Type/), { target: { value: 'Travel' } });
  fireEvent.change(screen.getByLabelText(/^Description/), { target: { value: 'Train fare' } });
  fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: amount } });
  fireEvent.submit(screen.getByRole('button', { name: 'Save draft' }).closest('form')!);

  expect(screen.getByText(/Enter an amount greater than zero/)).toBeInTheDocument();
  expect(screen.queryByText('Required')).not.toBeInTheDocument();
 });
 it('allows saving the claim header as a Draft before adding an expense line or receipt', async () => { renderPage(); fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Late receipt' } }); fireEvent.click(screen.getByRole('button', { name: 'Save draft' })); await waitFor(() => expect(h.capture).toHaveBeenCalled()); expect(h.capture.mock.calls[0][0]).toMatchObject({ header: { title: 'Late receipt' }, firstLine: null, additionalLines: [], receiptFile: null }); expect(h.navigate).toHaveBeenCalledWith('/expenses/claim-1', { replace: true }); });
 it('AC-EXP1-002 creates a Draft with every captured line, then replaces to detail', async () => { renderPage(); fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Travel expenses' } }); fireEvent.change(screen.getByLabelText(/^Date/), { target: { value: '2026-10-20' } }); fireEvent.change(screen.getByLabelText(/^Type/), { target: { value: 'Travel' } }); fireEvent.change(screen.getByLabelText(/^Description/), { target: { value: 'Train fare' } }); fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '42.50' } }); fireEvent.click(screen.getByRole('button', { name: 'Add line' })); const dates = screen.getAllByLabelText(/^Date/); fireEvent.change(dates[1], { target: { value: '2026-10-21' } }); fireEvent.change(screen.getAllByLabelText(/^Type/)[1], { target: { value: 'Meals' } }); fireEvent.change(screen.getAllByLabelText(/^Description/)[1], { target: { value: 'Lunch' } }); fireEvent.change(screen.getAllByLabelText(/^Amount/)[1], { target: { value: '18.25' } }); fireEvent.click(screen.getByRole('button', { name: 'Save draft' })); await waitFor(() => expect(h.capture).toHaveBeenCalled()); expect(h.capture.mock.calls[0][0].header).toMatchObject({ kind: 'claim', title: 'Travel expenses' }); expect(h.capture.mock.calls[0][0].firstLine).toMatchObject({ description: 'Train fare', amount: 42.5 }); expect(h.capture.mock.calls[0][0].additionalLines).toEqual([expect.objectContaining({ description: 'Lunch', amount: 18.25 })]); expect(h.navigate).toHaveBeenCalledWith('/expenses/claim-1', { replace: true }); });
 it('AC-EXP1-002 removes only the selected second line before saving', async () => {
  renderPage();
  fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Travel expenses' } });
  fireEvent.change(screen.getByLabelText(/^Date/), { target: { value: '2026-10-20' } });
  fireEvent.change(screen.getByLabelText(/^Type/), { target: { value: 'Travel' } });
  fireEvent.change(screen.getByLabelText(/^Description/), { target: { value: 'Train fare' } });
  fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '42.50' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add line' }));
  fireEvent.change(screen.getAllByLabelText(/^Date/)[1], { target: { value: '2026-10-21' } });
  fireEvent.change(screen.getAllByLabelText(/^Type/)[1], { target: { value: 'Meals' } });
  fireEvent.change(screen.getAllByLabelText(/^Description/)[1], { target: { value: 'Lunch' } });
  fireEvent.change(screen.getAllByLabelText(/^Amount/)[1], { target: { value: '18.25' } });
  fireEvent.click(screen.getByRole('button', { name: 'Remove line 2' }));
  expect(screen.getAllByLabelText(/^Amount/)).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
  await waitFor(() => expect(h.capture).toHaveBeenCalled());
  expect(h.capture.mock.calls[0][0].firstLine).toMatchObject({ description: 'Train fare', amount: 42.5 });
  expect(h.capture.mock.calls[0][0].additionalLines).toEqual([]);
 });
 it('AC-EXP-062 a failed advance read pauses Save and says why, so a claim is not filed without its advance link', async () => {
  h.adv.error = true; renderPage();
  fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Late receipt' } });
  expect(screen.getByText(/Couldn't load your advances/).closest('[role="alert"]')).not.toBeNull();
  const save = screen.getByRole('button', { name: 'Save draft' });
  expect(save).toBeDisabled();
  fireEvent.submit(save.closest('form')!);
  expect(h.capture).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(h.adv.refetch).toHaveBeenCalledTimes(1);
 });
 it('AC-EXP-062 Save waits while the advances are still loading, then works', async () => {
  h.adv.pending = true; const { unmount } = renderPage();
  fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Late receipt' } });
  expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled();
  expect(screen.getByText('Loading your advances…')).toBeInTheDocument();
  fireEvent.submit(screen.getByRole('button', { name: 'Save draft' }).closest('form')!);
  expect(h.capture).not.toHaveBeenCalled();
  unmount(); h.adv.pending = false; renderPage();
  fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Late receipt' } });
  expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled();
 });
 it('AC-EXP1-005 keeps the create permission gate unchanged', () => { h.may.mockReturnValue(false); renderPage(); expect(screen.getByText(/do not have permission/i)).toBeInTheDocument(); expect(h.create).not.toHaveBeenCalled(); expect(h.capture).not.toHaveBeenCalled(); });
 it('AC-EXP1-003 leaving an untouched page creates no claim or lines', () => { renderPage(); fireEvent.click(screen.getByRole('button', { name: 'Cancel' })); expect(h.navigate).toHaveBeenCalledWith('/expenses'); expect(h.create).not.toHaveBeenCalled(); expect(h.capture).not.toHaveBeenCalled(); expect(h.addLine).not.toHaveBeenCalled(); });
 it('holds navigation after entry until the user confirms discarding unsaved values', () => { renderPage(); fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Unsaved trip' } }); fireEvent.click(screen.getByRole('button', { name: 'Cancel' })); expect(screen.getByRole('alertdialog', { name: 'Discard your changes?' })).toBeInTheDocument(); expect(h.navigate).not.toHaveBeenCalled(); fireEvent.click(screen.getByRole('button', { name: 'Keep editing' })); expect(h.navigate).not.toHaveBeenCalled(); expect(screen.getByLabelText(/Title/)).toHaveValue('Unsaved trip'); expect(h.create).not.toHaveBeenCalled(); expect(h.capture).not.toHaveBeenCalled(); });
 it('treats a float selection by itself as unsaved and keeps it after Keep editing', async () => { h.choices = [{ float_id: 'f1', project_name: 'Project One', custodian_name: 'Custodian', currency: 'IDR' }]; renderPage(); await pickProject('p1'); await pickFloat(/Custodian/); expect(screen.getByLabelText(/Title/)).toHaveValue(''); fireEvent.click(screen.getByRole('button', { name: 'Cancel' })); expect(screen.getByRole('alertdialog', { name: 'Discard your changes?' })).toBeInTheDocument(); expect(h.navigate).not.toHaveBeenCalled(); fireEvent.click(screen.getByRole('button', { name: 'Keep editing' })); expect(await floatField()).toHaveTextContent('Custodian'); expect(h.navigate).not.toHaveBeenCalled(); expect(h.capture).not.toHaveBeenCalled(); });
 it('suggests a title from the selected receipt until the claimant edits it', () => { renderPage(); fireEvent.change(screen.getByLabelText('Receipt (optional)'), { target: { files: [new File(['receipt'], 'site-visit.pdf', { type: 'application/pdf' })] } }); expect(screen.getByLabelText(/Title/)).toHaveValue('site-visit'); fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Reviewed visit' } }); fireEvent.change(screen.getByLabelText('Receipt (optional)'), { target: { files: [new File(['receipt'], 'another.pdf', { type: 'application/pdf' })] } }); expect(screen.getByLabelText(/Title/)).toHaveValue('Reviewed visit'); });
 it('AC-EXP1-004 lands on the saved draft and cleans up an unconfirmed receipt when capture fails', async () => { h.capture.mockRejectedValueOnce(Object.assign(new Error('receipt upload failed'), { claimId: 'claim-1', draftSaved: true })); renderPage(); fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Travel expenses' } }); fireEvent.change(screen.getByLabelText('Receipt (optional)'), { target: { files: [new File(['receipt'], 'receipt.pdf', { type: 'application/pdf' })] } }); fireEvent.click(screen.getByRole('button', { name: 'Save draft' })); await waitFor(() => expect(h.navigate).toHaveBeenCalledWith('/expenses/claim-1', { replace: true })); expect(h.cleanup).toHaveBeenCalledTimes(1); expect(h.cleanup).toHaveBeenCalledWith({ beforeConfirmationOnly: true }); await waitFor(() => expect(document.querySelector('[data-sonner-toast]')).toHaveTextContent(/receipt upload failed/i)); });
 it('AC-EXP1-004 prevents overlapping submissions until the capture request settles', async () => { let resolveCapture!: (claimId: string) => void; h.capture.mockImplementationOnce(() => new Promise((resolve) => { resolveCapture = resolve; })); renderPage(); fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Trip' } }); const saveButton = screen.getByRole('button', { name: 'Save draft' }); fireEvent.click(saveButton); fireEvent.click(saveButton); expect(h.capture).toHaveBeenCalledTimes(1); expect(saveButton).toBeDisabled(); resolveCapture('claim-1'); await waitFor(() => expect(h.navigate).toHaveBeenCalledWith('/expenses/claim-1', { replace: true })); });
 it.each(['success', 'partial'] as const)('AC-EXP1-004 locks capture after %s navigation starts, even before unmount', async (outcome) => {
  if (outcome === 'partial') h.capture.mockRejectedValueOnce(Object.assign(new Error('line save failed'), { claimId: 'claim-1', draftSaved: true }));
  renderPage();
  fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Travel expenses' } });
  fireEvent.change(screen.getByLabelText(/^Date/), { target: { value: '2026-10-20' } });
  fireEvent.change(screen.getByLabelText(/^Type/), { target: { value: 'Travel' } });
  fireEvent.change(screen.getByLabelText(/^Description/), { target: { value: 'Train' } });
  fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '42.50' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add line' }));
  fireEvent.change(screen.getAllByLabelText(/^Date/)[1], { target: { value: '2026-10-21' } });
  fireEvent.change(screen.getAllByLabelText(/^Type/)[1], { target: { value: 'Meals' } });
  fireEvent.change(screen.getAllByLabelText(/^Description/)[1], { target: { value: 'Lunch' } });
  fireEvent.change(screen.getAllByLabelText(/^Amount/)[1], { target: { value: '18.25' } });
  const saveButton = screen.getByRole('button', { name: 'Save draft' });
  fireEvent.click(saveButton);
  await waitFor(() => expect(h.navigate).toHaveBeenCalledWith('/expenses/claim-1', { replace: true }));
  expect(saveButton).toBeDisabled();
  fireEvent.submit(saveButton.closest('form')!);
  expect(h.capture).toHaveBeenCalledTimes(1);
 });

 it('AC-EXP1-004 allows retry when no saved draft or navigation exists', async () => {
  h.capture.mockRejectedValueOnce(new Error('draft save failed'));
  renderPage();
  fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Travel expenses' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled());
  expect(h.navigate).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
  await waitFor(() => expect(h.navigate).toHaveBeenCalledWith('/expenses/claim-1', { replace: true }));
  expect(h.capture).toHaveBeenCalledTimes(2);
 });

 it('AC-EXP1-004 keeps the saved draft accessible if best-effort cleanup is refused', async () => {
  h.capture.mockRejectedValueOnce(Object.assign(new Error('receipt upload failed'), { claimId: 'claim-1', draftSaved: true }));
  h.cleanup.mockRejectedValueOnce(new Error('cleanup refused'));
  renderPage();
  fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Travel expenses' } });
  fireEvent.change(screen.getByLabelText('Receipt (optional)'), { target: { files: [new File(['receipt'], 'receipt.pdf', { type: 'application/pdf' })] } });
  fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
  await waitFor(() => expect(h.navigate).toHaveBeenCalledWith('/expenses/claim-1', { replace: true }));
  expect(h.cleanup).toHaveBeenCalledWith({ beforeConfirmationOnly: true });
 });

 it('AC-EXP1-004 opens the saved draft while best-effort receipt cleanup is still pending', async () => {
  h.capture.mockRejectedValueOnce(Object.assign(new Error('receipt upload failed'), { claimId: 'claim-1', draftSaved: true }));
  h.cleanup.mockReturnValueOnce(new Promise(() => {}));
  renderPage();
  fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Travel expenses' } });
  fireEvent.change(screen.getByLabelText('Receipt (optional)'), { target: { files: [new File(['receipt'], 'receipt.pdf', { type: 'application/pdf' })] } });
  fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
  await waitFor(() => expect(h.navigate).toHaveBeenCalledWith('/expenses/claim-1', { replace: true }));
  expect(h.cleanup).toHaveBeenCalledTimes(1);
 });

 it('lands on the saved claim and reports a later line failure instead of abandoning the draft', async () => { h.capture.mockRejectedValueOnce(Object.assign(new Error('line save failed'), { claimId: 'claim-1', draftSaved: true })); renderPage(); fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Travel expenses' } }); fireEvent.change(screen.getByLabelText(/^Date/), { target: { value: '2026-10-20' } }); fireEvent.change(screen.getByLabelText(/^Type/), { target: { value: 'Travel' } }); fireEvent.change(screen.getByLabelText(/^Description/), { target: { value: 'Train fare' } }); fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '42.50' } }); fireEvent.click(screen.getByRole('button', { name: 'Add line' })); fireEvent.change(screen.getAllByLabelText(/^Date/)[1], { target: { value: '2026-10-21' } }); fireEvent.change(screen.getAllByLabelText(/^Type/)[1], { target: { value: 'Meals' } }); fireEvent.change(screen.getAllByLabelText(/^Description/)[1], { target: { value: 'Lunch' } }); fireEvent.change(screen.getAllByLabelText(/^Amount/)[1], { target: { value: '18.25' } }); fireEvent.click(screen.getByRole('button', { name: 'Save draft' })); await waitFor(() => expect(h.navigate).toHaveBeenCalledWith('/expenses/claim-1', { replace: true })); expect(h.cleanup).not.toHaveBeenCalled(); await waitFor(() => expect(document.querySelector('[data-sonner-toast]')).toHaveTextContent(/line save failed/i)); });
 it('reads every claim of the claimant, not only the newest 200, for the category suggestion', () => { h.claimsArgs = []; renderPage(); expect(new Set(h.claimsArgs.map((a) => JSON.stringify(a)))).toEqual(new Set([JSON.stringify([{ claimantId: 'user-1', kind: 'claim' }, { every: true }])])); });
 it('suggests only the current claimant’s newest saved category for the selected project', async () => { h.claims = [{ id: 'own-old', kind: 'claim', claimant_id: 'user-1', project_id: 'p1', budget_category: 'Labor', title: 'Latest same-project claim', created_at: '2026-10-12T00:00:00Z' }, { id: 'other-user', kind: 'claim', claimant_id: 'user-2', project_id: 'p1', budget_category: 'Materials', title: 'Another claimant visit', created_at: '2026-10-13T00:00:00Z' }, { id: 'own-new', kind: 'claim', claimant_id: 'user-1', project_id: 'p1', budget_category: 'Special expenses', title: 'Newest same-project claim', created_at: '2026-10-14T00:00:00Z' }]; renderPage(); await pickProject('p1'); expect(screen.getByLabelText('Budget category')).toHaveValue('Special expenses'); expect(screen.getByText(/Newest same-project claim/)).toBeInTheDocument(); expect(screen.queryByText(/Another claimant visit/)).toBeNull(); });
 it.each([
  ['inactive', /Expense posting is off\. This saves in PMO only/],
  ['notConnected', /Expense posting is off\. This saves in PMO only/],
  ['unavailable', /Couldn't check expense posting/],
 ] as const)('keeps the %s posting-readiness caveat visible without blocking PMO-only draft capture', async (state, message) => { h.readiness = state; renderPage(); expect(screen.getByText(message)).toBeInTheDocument(); fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Trip' } }); fireEvent.change(screen.getByLabelText(/^Date/), { target: { value: '2026-10-20' } }); fireEvent.change(screen.getByLabelText(/^Type/), { target: { value: 'Travel' } }); fireEvent.change(screen.getByLabelText(/^Description/), { target: { value: 'Fare' } }); fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '5' } }); fireEvent.click(screen.getByRole('button', { name: 'Save draft' })); await waitFor(() => expect(h.capture).toHaveBeenCalled()); });
 it('sends the chosen advance with the header', async () => { renderPage(); fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Trip' } }); await pickOption(screen.getByRole('combobox', { name: 'Settle against advance' }), /EXP-1/); fireEvent.change(screen.getByLabelText(/^Date/), { target: { value: '2026-10-20' } }); fireEvent.change(screen.getByLabelText(/^Type/), { target: { value: 'Travel' } }); fireEvent.change(screen.getByLabelText(/^Description/), { target: { value: 'Fare' } }); fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '5' } }); fireEvent.click(screen.getByRole('button', { name: 'Save draft' })); await waitFor(() => expect(h.capture).toHaveBeenCalled()); expect(h.capture.mock.calls[0][0].header).toMatchObject({ advanceId: 'adv-1' }); });
});

describe('Charge to site cash (AC-IMP-084, FR-IMP-072)', () => {
  const FLOATS = [{ float_id: 'f1', custodian_name: 'Cass Custodian', remaining: 500000 }];
  const fill = (amount: string) => {
    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Diesel' } });
    fireEvent.change(screen.getByLabelText(/^Date/), { target: { value: '2026-11-03' } });
    fireEvent.change(screen.getByLabelText(/^Type/), { target: { value: 'Travel' } });
    fireEvent.change(screen.getByLabelText(/^Description/), { target: { value: 'Diesel' } });
    fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: amount } });
  };
  beforeEach(() => { vi.clearAllMocks(); h.may.mockReturnValue(true); h.claims = []; h.readiness = 'ready'; h.choices = FLOATS; h.choicesArgs = []; h.limit = null; h.orgCurrency = { currency: 'IDR', isResolved: true, isError: false }; h.setFloat.mockResolvedValue(undefined); h.capture.mockResolvedValue('claim-1'); h.cleanup.mockResolvedValue(undefined); });

  afterEach(() => { h.adv.pending = false; h.adv.error = false; h.advOptions = null; h.advTruncated = false; h.searchRead.mockReset(); });

  it('AC-IMP-084 Charge to site cash lists only floats on the chosen project', async () => {
    renderPage();
    expect(h.choicesArgs.at(-1)?.[0]).toBeUndefined();
    await pickProject('p1');
    expect(h.choicesArgs.at(-1)?.[0]).toBe('p1');
    expect(await optionNames(await floatField())).toEqual([expect.stringContaining('Cass Custodian')]);
    await pickProject('p2');
    expect(h.choicesArgs.at(-1)?.[0]).toBe('p2');
  });

  it('searches beyond the first page and keeps the chosen float when the search changes', async () => {
    h.choices = [
      ...Array.from({ length: 25 }, (_, i) => ({ float_id: `first-${i}`, custodian_name: `Custodian ${i}` })),
      { float_id: 'f26', custodian_name: 'Farther Site' },
    ];
    renderPage();
    await pickProject('p1');
    const field = await floatField();
    fireEvent.click(field);
    const search = await screen.findByPlaceholderText('Search by project or custodian');
    expect(screen.queryByRole('option', { name: 'Farther Site' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Show more site cash accounts' })).toBeInTheDocument();
    fireEvent.change(search, { target: { value: 'farther' } });
    fireEvent.click(await screen.findByRole('option', { name: 'Farther Site' }));
    expect(h.choicesArgs).toContainEqual(['p1', null, { query: 'farther', offset: 0 }]);
    expect(field).toHaveTextContent('Farther Site');
    fireEvent.change(screen.getByLabelText('Budget category'), { target: { value: 'Vehicle' } });
    await waitFor(() => expect(h.choicesArgs).toContainEqual(['p1', 'Vehicle', { floatId: 'f26' }]));
    expect(field).toHaveTextContent('Farther Site');
    fill('100');
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(h.setFloat).toHaveBeenCalledWith({ claimId: 'claim-1', floatId: 'f26' }));
  });

  it('AC-IMP-084 settle against advance lists only advances on the chosen float, and only off-float ones when none is chosen', async () => {
    h.claims = [{ id: 'adv-1', kind: 'advance', imprest_float_id: 'f1' }];
    renderPage();
    await pickProject('p1');
    expect(screen.queryByLabelText('Settle against advance')).toBeNull(); // adv-1 is on f1, nothing is charged to f1 yet
    await pickFloat();
    expect(await optionNames(screen.getByRole('combobox', { name: 'Settle against advance' }))).toEqual([expect.stringContaining('EXP-1')]);
  });

  it('an advance absent from the capped own-claims list still matches its float, read from its own record', async () => {
    h.claims = []; // the capped list does not hold it: the advance record's own float is what counts
    h.advOptions = [{ value: 'adv-old', label: 'EXP-OLD · Rp 7', floatId: 'f1' }];
    renderPage();
    await pickProject('p1');
    expect(screen.queryByLabelText('Settle against advance')).toBeNull(); // off-float: adv-old is on f1
    await pickFloat();
    expect(await optionNames(screen.getByRole('combobox', { name: 'Settle against advance' }))).toEqual([expect.stringContaining('EXP-OLD')]);
  });

  it('an advance whose float is unknown is never offered, on or off a float', async () => {
    h.advOptions = [{ value: 'adv-x', label: 'EXP-X · Rp 7' }];
    renderPage();
    await pickProject('p1');
    expect(screen.queryByLabelText('Settle against advance')).toBeNull();
    await pickFloat();
    expect(screen.queryByLabelText('Settle against advance')).toBeNull();
  });

  it('a complete list of advances is searchable in place: typing narrows it, no search read is made, and a pick can be cleared', async () => {
    h.advOptions = [
      { value: 'adv-1', label: 'ADV-0001 · Rp 5', floatId: null }, { value: 'adv-2', label: 'ADV-0002 · Rp 6', floatId: null }, { value: 'adv-3', label: 'ADV-0003 · Rp 7', floatId: 'f1' },
    ];
    renderPage();
    await pickProject('p1');
    const picker = () => screen.getByRole('combobox', { name: 'Settle against advance' });
    expect(await optionNames(picker())).toEqual([expect.stringContaining('ADV-0001'), expect.stringContaining('ADV-0002')]); // adv-3 is on a float
    await userEvent.click(picker());
    await userEvent.type(await screen.findByRole('combobox', { name: /^(search|cari) /i }), '0002');
    expect(screen.queryByRole('option', { name: /ADV-0001/ })).toBeNull();
    await userEvent.click(await screen.findByRole('option', { name: /ADV-0002/ }));
    expect(picker()).toHaveTextContent('ADV-0002');
    fill('100');
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(h.capture).toHaveBeenCalled());
    expect(h.capture.mock.calls[0][0].header.advanceId).toBe('adv-2');
    expect(h.searchRead).not.toHaveBeenCalled();
  });

  it('Clear on the advance picker saves the claim with no advance', async () => {
    h.advOptions = [{ value: 'adv-1', label: 'ADV-0001 · Rp 5', floatId: null }];
    renderPage();
    await pickProject('p1');
    await pickOption(screen.getByRole('combobox', { name: 'Settle against advance' }), /ADV-0001/);
    fireEvent.click(screen.getByRole('button', { name: /Clear advance/i }));
    fill('100');
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(h.capture).toHaveBeenCalled());
    expect(h.capture.mock.calls[0][0].header.advanceId).toBeNull();
  });

  it('past the list cap the advance is searched for the claimant, shows only those on the chosen float, and the pick is saved', async () => {
    h.advTruncated = true;
    const found = (id: string, floatId: string | null) => ({ advanceId: id, claimNumber: id.toUpperCase(), currency: 'IDR', outstanding: 500, floatId });
    h.searchRead.mockResolvedValue({ rows: [found('adv-777', 'f1'), found('adv-888', null)], hasMore: false });
    renderPage();
    await pickProject('p1');
    const picker = () => screen.getByRole('combobox', { name: 'Settle against advance' });
    expect(await optionNames(picker())).toEqual([expect.stringContaining('ADV-888')]); // no float chosen: off-float only
    expect(h.searchRead).toHaveBeenCalledWith({ claimantId: 'user-1', query: '', offset: 0 });
    await pickFloat();
    expect(await optionNames(picker())).toEqual([expect.stringContaining('ADV-777')]);
    await pickOption(picker(), /ADV-777/);
    fill('100');
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(h.capture).toHaveBeenCalled());
    expect(h.capture.mock.calls[0][0].header.advanceId).toBe('adv-777');
  });

  it('a failed search page says so with Retry and offers no advance', async () => {
    h.advTruncated = true;
    h.searchRead.mockRejectedValueOnce(new Error('down'));
    renderPage();
    await userEvent.click(screen.getByRole('combobox', { name: 'Settle against advance' }));
    expect(await screen.findByRole('button', { name: /retry/i })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /ADV/ })).toBeNull();
  });

  it('while the advances or their floats are loading Save waits; a failure shows Retry', () => {
    h.adv.pending = true;
    renderPage();
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled();
    expect(screen.getByText('Loading your advances…')).toBeInTheDocument();
  });

  it('clearing the float clears its linked advance before the draft is saved', async () => {
    h.claims = [{ id: 'adv-1', kind: 'advance', imprest_float_id: 'f1' }];
    renderPage();
    await pickProject('p1');
    await pickFloat();
    await pickOption(screen.getByRole('combobox', { name: 'Settle against advance' }), /EXP-1/);
    fireEvent.click(screen.getByRole('button', { name: 'Clear site cash' }));
    expect(await floatField()).toHaveTextContent('Not charged to site cash');
    expect(screen.queryByLabelText('Settle against advance')).toBeNull();
    fill('100');
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(h.capture).toHaveBeenCalled());
    expect(h.capture.mock.calls[0][0].header.advanceId).toBeNull();
    expect(h.setFloat).not.toHaveBeenCalled();
  });

  it('AC-IMP-084 the field is absent when the project has no float for the viewer', async () => {
    h.choices = [];
    renderPage();
    await pickProject('p1');
    expect(screen.queryByLabelText('Charge to site cash')).toBeNull();
  });

  it('AC-IMP-084 the field shows the month\'s remaining and the exception hint', async () => {
    renderPage();
    await pickProject('p1');
    fireEvent.change(screen.getByLabelText('Budget category'), { target: { value: 'Vehicle' } });
    await pickFloat();
    fill('700000');
    expect(screen.getByText(/500,000/)).toBeInTheDocument();
    expect(screen.getByText(/above this month's plan/i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '400000' } });
    expect(screen.queryByText(/above this month's plan/i)).toBeNull();
  });

  it('#1635 the remaining-this-month hint is in the float currency, not the organisation currency', async () => {
    h.choices = [{ ...FLOATS[0], currency: 'USD', project_name: 'North Terminal' }];
    renderPage();
    await pickProject('p1');
    fireEvent.change(screen.getByLabelText('Budget category'), { target: { value: 'Vehicle' } });
    await pickFloat();
    fill('100');
    const note = screen.getByRole('note');
    expect(note).toHaveTextContent(formatCurrency(500000, 'USD'));
    expect(note).not.toHaveTextContent(formatCurrency(500000, 'IDR'));
  });

  it('#1635 two floats of one custodian are told apart by project and custodian', async () => {
    h.choices = [{ ...FLOATS[0], project_name: 'North Terminal' }, { ...FLOATS[0], float_id: 'f2', project_name: 'Depot', remaining: 1 }];
    renderPage();
    await pickProject('p1');
    expect(await optionNames(await floatField())).toEqual(['North Terminal · Cass Custodian', 'Depot · Cass Custodian']);
  });

  it('AC-IMP-084 an amount above the org limit shows the limit hint', async () => {
    h.limit = 2000000;
    renderPage();
    await pickProject('p1');
    await pickFloat();
    fill('2500000');
    expect(screen.getByText(/procurement limit/i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '1500000' } });
    expect(screen.queryByText(/procurement limit/i)).toBeNull();
  });

  it('C5 marks fallback-float and procurement-limit amounts unknown until org currency resolves', async () => {
    h.orgCurrency = { currency: 'USD', isResolved: false, isError: false };
    h.choices = [{ ...FLOATS[0], currency: null, project_name: 'North Terminal' }];
    h.limit = 100;
    renderPage();
    await pickProject('p1');
    fireEvent.change(screen.getByLabelText('Budget category'), { target: { value: 'Vehicle' } });
    await pickFloat();
    fill('200');

    const note = screen.getByRole('note');
    expect(note).toHaveTextContent('Remaining this month for this category: Unknown.');
    expect(note).toHaveTextContent('Above the procurement limit (Unknown)');
    expect(note).not.toHaveTextContent('$');
    expect(note).not.toHaveTextContent('IDR');
  });

  it('AC-IMP-084 a chosen float is charged to the saved claim', async () => {
    renderPage();
    await pickProject('p1');
    await pickFloat();
    fill('100000');
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(h.setFloat).toHaveBeenCalledWith({ claimId: 'claim-1', floatId: 'f1' }));
    await waitFor(() => expect(h.navigate).toHaveBeenCalledWith('/expenses/claim-1', { replace: true }));
  });

  it('AC-IMP-084 no float link is written when none is chosen', async () => {
    renderPage();
    await pickProject('p1');
    fill('100000');
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(h.navigate).toHaveBeenCalled());
    expect(h.setFloat).not.toHaveBeenCalled();
  });

  it('AC-IMP-084 changing the project drops the chosen float', async () => {
    renderPage();
    await pickProject('p1');
    await pickFloat();
    await pickProject('p2');
    expect(await floatField()).toHaveTextContent('Not charged to site cash');
    fill('100000');
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(h.navigate).toHaveBeenCalled());
    expect(h.setFloat).not.toHaveBeenCalled();
  });

  it('AC-IMP-084 a refused float link lands on the saved draft and says so', async () => {
    h.setFloat.mockRejectedValueOnce(Object.assign(new Error('float is not on this project'), { code: 'P0001' }));
    renderPage();
    await pickProject('p1');
    await pickFloat();
    fill('100000');
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(h.navigate).toHaveBeenCalledWith('/expenses/claim-1', { replace: true }));
    await waitFor(() => expect(document.querySelector('[data-sonner-toast]')).toHaveTextContent(/float/i));
  });

 describe('#design-1115 Submit claim from the capture page', () => {
  const fillOneLine = () => {
    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Site diesel' } });
    fireEvent.change(screen.getByLabelText(/^Date/), { target: { value: '2026-11-10' } });
    fireEvent.change(screen.getByLabelText(/^Type/), { target: { value: 'Other' } });
    fireEvent.change(screen.getByLabelText(/^Description/), { target: { value: 'Generator diesel' } });
    fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '86.40' } });
  };
  it('does not submit a complete claim on Enter in a text field', async () => {
    renderPage(); fillOneLine();
    await userEvent.click(screen.getByLabelText(/Title/));
    await userEvent.keyboard('{Enter}');
    expect(h.capture).not.toHaveBeenCalled();
    expect(h.transition).not.toHaveBeenCalled();
  });
  it.each(['abc', '1.2.3', '-5'])('keeps Submit claim enabled for an amount typed as "%s", shows the message beside the field on the press and saves nothing', async (typed) => {
    renderPage(); fillOneLine();
    fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: typed } });
    const submit = screen.getByRole('button', { name: 'Submit claim' });
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    const message = await screen.findByText('Enter an amount greater than zero.');
    expect(screen.getByLabelText(/^Amount/)).toHaveAccessibleDescription(/Enter an amount greater than zero/);
    expect(message).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText(/^Amount/)).toHaveFocus());
    // a field fault has its message at the field: no strip repeats it at the top
    expect(screen.queryByText(/Enter a title and complete any expense line/)).not.toBeInTheDocument();
    expect(h.capture).not.toHaveBeenCalled();
    expect(h.transition).not.toHaveBeenCalled();
  });
  it('saves the claim, submits it for approval and lands on the claim', async () => {
    h.transition.mockResolvedValueOnce(undefined);
    renderPage(); fillOneLine();
    fireEvent.click(screen.getByRole('button', { name: 'Submit claim' }));
    await waitFor(() => expect(h.transition).toHaveBeenCalledWith({ id: 'claim-1', to: 'Submitted' }));
    expect(h.capture).toHaveBeenCalledTimes(1);
    expect(h.navigate).toHaveBeenCalledWith('/expenses/claim-1', { replace: true });
  });
  it('a refused submit leaves the saved draft open with the reason, never a lost claim', async () => {
    h.transition.mockRejectedValueOnce(new Error('approver missing'));
    renderPage(); fillOneLine();
    fireEvent.click(screen.getByRole('button', { name: 'Submit claim' }));
    await waitFor(() => expect(h.navigate).toHaveBeenCalledWith('/expenses/claim-1', { replace: true }));
    await waitFor(() => expect(document.querySelector('[data-sonner-toast]')).toHaveTextContent(/Saved as a draft, not submitted/));
  });
  it('a failed save with nothing stored keeps every typed line on the page', async () => {
    h.capture.mockRejectedValueOnce(new Error('network down'));
    renderPage(); fillOneLine();
    fireEvent.click(screen.getByRole('button', { name: 'Submit claim' }));
    await waitFor(() => expect(h.capture).toHaveBeenCalledTimes(1));
    expect((await screen.findByText(/Update failed: network down/)).closest('[role="alert"]')).not.toBeNull();
    expect(h.transition).not.toHaveBeenCalled();
    expect(h.navigate).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/^Description/)).toHaveValue('Generator diesel');
    expect(screen.getByLabelText(/^Amount/)).toHaveValue('86.40');
  });
 });
});

describe('E13 ENG-8 start at the new claim', () => {
  beforeEach(() => resetJobTap());
  it('starts once when the page mounts and sends no done there', () => {
    renderPage();
    expect(jobTap()).toEqual(['started:ENG-8']);
  });
});

describe('E07 shared FormBar on ExpenseClaimNew', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.cleanup.mockResolvedValue(undefined);
    h.may.mockReturnValue(true);
    h.claims = [];
    h.readiness = 'ready';
    h.choices = [];
    h.limit = null;
    h.orgCurrency = { currency: 'IDR', isResolved: true, isError: false };
    h.adv.pending = false;
    h.adv.error = false;
    h.setFloat.mockResolvedValue(undefined);
    h.capture.mockResolvedValue('claim-1');
    h.transition.mockResolvedValue(undefined);
  });

  it('shows the bar from the first paint, advances the disabled reason step-by-step and enables Submit claim once filled', () => {
    renderPage();
    const submit = screen.getByRole('button', { name: 'Submit claim' });
    const draft = screen.getByRole('button', { name: 'Save draft' });
    expect(screen.getByTestId('form-bar')).toBeInTheDocument();
    expect(submit).toBeDisabled();
    expect(draft).toBeEnabled();
    expect(screen.getByTestId('form-bar-reason')).toHaveTextContent('Enter a title first.');
    expect(submit).toHaveAccessibleDescription('Enter a title first.');

    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Site trip' } });
    expect(submit).toBeDisabled();
    expect(draft).toBeEnabled();
    expect(screen.getByTestId('form-bar-reason')).toHaveTextContent('Add a line first');

    fireEvent.change(screen.getByLabelText(/^Date/), { target: { value: '2026-11-10' } });
    expect(submit).toBeDisabled();
    expect(screen.getByTestId('form-bar-reason')).toHaveTextContent('Choose a type on every line.');

    fireEvent.change(screen.getByLabelText(/^Type/), { target: { value: 'Travel' } });
    expect(submit).toBeDisabled();
    expect(screen.getByTestId('form-bar-reason')).toHaveTextContent('Enter a description on every line.');

    fireEvent.change(screen.getByLabelText(/^Description/), { target: { value: 'Taxi to site' } });
    expect(submit).toBeDisabled();
    expect(screen.getByTestId('form-bar-reason')).toHaveTextContent('Enter an amount on every line.');

    fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '120000' } });
    expect(submit).toBeEnabled();
    expect(screen.queryByTestId('form-bar-reason')).toBeNull();
  });

  it('keeps Submit claim enabled when only an amount format is invalid and shows the error beside the field after pressing it', () => {
    renderPage();
    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Site trip' } });
    fireEvent.change(screen.getByLabelText(/^Date/), { target: { value: '2026-11-10' } });
    fireEvent.change(screen.getByLabelText(/^Type/), { target: { value: 'Travel' } });
    fireEvent.change(screen.getByLabelText(/^Description/), { target: { value: 'Taxi to site' } });
    fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '0' } });

    const submit = screen.getByRole('button', { name: 'Submit claim' });
    expect(submit).toBeEnabled();
    expect(screen.queryByTestId('form-bar-reason')).toBeNull();

    fireEvent.click(submit);
    expect(screen.getByText(/Enter an amount greater than zero/)).toBeInTheDocument();
    expect(h.capture).not.toHaveBeenCalled();
  });

  it('retains receipt attachment when submitting from the bar', async () => {
    renderPage();
    const receipt = new File(['receipt'], 'taxi.pdf', { type: 'application/pdf' });
    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Site taxi' } });
    fireEvent.change(screen.getByLabelText('Receipt (optional)'), { target: { files: [receipt] } });
    fireEvent.change(screen.getByLabelText(/^Date/), { target: { value: '2026-11-10' } });
    fireEvent.change(screen.getByLabelText(/^Type/), { target: { value: 'Travel' } });
    fireEvent.change(screen.getByLabelText(/^Description/), { target: { value: 'Taxi to site' } });
    fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '85.50' } });

    expect(screen.getByRole('button', { name: 'Remove taxi.pdf' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Submit claim' }));
    await waitFor(() => expect(h.transition).toHaveBeenCalledWith({ id: 'claim-1', to: 'Submitted' }));
    expect(h.capture.mock.calls[0][0]).toMatchObject({
      header: { title: 'Site taxi' },
      firstLine: { description: 'Taxi to site', amount: 85.5 },
      receiptFile: receipt,
    });
  });

  it('shows the bar reason while advances load or fail while keeping Cancel enabled', () => {
    h.adv.pending = true;
    const first = renderPage();
    expect(screen.getByTestId('form-bar-reason')).toHaveTextContent('Waiting for your advances to load.');
    expect(screen.getByRole('button', { name: 'Submit claim' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled();
    first.unmount();

    h.adv.pending = false;
    h.adv.error = true;
    renderPage();
    expect(screen.getByTestId('form-bar-reason')).toHaveTextContent("Advances didn't load. Retry above.");
    expect(screen.getByRole('button', { name: 'Submit claim' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled();
  });

  it('shows the spinner, keeps labels, disables Cancel and Save draft, and hides the reason while submitting', async () => {
    let resolveCapture!: (claimId: string) => void;
    h.capture.mockImplementationOnce(() => new Promise((resolve) => { resolveCapture = resolve; }));
    renderPage();
    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Site trip' } });
    fireEvent.change(screen.getByLabelText(/^Date/), { target: { value: '2026-11-10' } });
    fireEvent.change(screen.getByLabelText(/^Type/), { target: { value: 'Travel' } });
    fireEvent.change(screen.getByLabelText(/^Description/), { target: { value: 'Taxi to site' } });
    fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '120' } });

    fireEvent.click(screen.getByRole('button', { name: 'Submit claim' }));
    expect(screen.getByTestId('button-spinner')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Submit claim' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(screen.queryByTestId('form-bar-reason')).toBeNull();

    resolveCapture('claim-1');
    await waitFor(() => expect(h.navigate).toHaveBeenCalledWith('/expenses/claim-1', { replace: true }));
  });
});

describe('New expense claim in the create shell (#2447)', () => {
  beforeEach(() => { vi.clearAllMocks(); h.may.mockReturnValue(true); h.adv.pending = false; h.adv.error = false; });

  it('has one title above the panel, one phone back link and the bar at the window foot', () => {
    renderPage();
    expectCreateShell('New expense claim', 'Back to Expenses');
  });

  it('the top-bar parent link asks before it drops a dirty form', async () => {
    const toParent = vi.fn();
    renderTopBar('/expenses/new', toParent);
    renderPage();
    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Unsaved trip' } });
    await userEvent.click(parentCrumb());
    expect(await screen.findByRole('alertdialog', { name: 'Discard your changes?' })).toBeInTheDocument();
    expect(toParent).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(toParent).toHaveBeenCalledWith('/expenses');
  });
});
