import type React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { PaymentRequestContext, PaymentRequestDetail, PaymentRequestListPage, PaymentRequestListRow } from '@/src/lib/paymentRequests/contract';

const session = vi.hoisted(() => ({ may: new Set<string>(), phone: false }));
const api = vi.hoisted(() => ({ list: vi.fn(), get: vi.fn(), context: vi.fn(), saveDraft: vi.fn(), send: vi.fn(), cancel: vi.fn(), upload: vi.fn(), attach: vi.fn(), detach: vi.fn(), fileUrl: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { paymentRequests: api } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'o' } }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => (action: string) => session.may.has(action) }));
vi.mock('@/src/hooks/useFkOptions', () => ({ useProjectOptions: () => ({ data: [], isPending: false }), useVendorOptions: () => ({ data: [], isPending: false }) }));
vi.mock('@/src/hooks/useIsDesktop', () => ({ useIsDesktop: () => !session.phone }));
vi.mock('@/src/hooks/useIsNarrow', () => ({ useIsNarrow: () => session.phone }));

import { PaymentRequestForm } from './PaymentRequestForm';
import { PaymentRequestList } from './PaymentRequestList';
import { PaymentRequestPage } from './PaymentRequestPage';

const open = (path: string) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([
    { path: '/payment-requests', element: <PaymentRequestList /> }, { path: '/payment-requests/new', element: <PaymentRequestForm /> }, { path: '/payment-requests/:id', element: <PaymentRequestPage /> },
    { path: '*', element: <p>elsewhere</p> },
  ], { initialEntries: [path] });
  const wrap = (children: React.ReactNode) => <QueryClientProvider client={qc}><ToastProvider>{children}</ToastProvider></QueryClientProvider>;
  render(wrap(<RouterProvider router={router} />));
  return router;
};
const refusal = (code: string, values: Record<string, unknown> = {}) => Object.assign(new Error(`${code}: refused`), { code: '23514', details: JSON.stringify(values) });

const row = (over: Partial<PaymentRequestListRow>): PaymentRequestListRow => ({
  id: 'r1', number: 'PR-0001', status: 'waiting', origin: 'native', handling: 'normal', description: 'Crane rental', doc_kind: 'rental', invoice_number: 'A/1', supplier_id: 's', supplier_name: 'Lift Co',
  project_id: 'p', project_name: 'North', procurement_id: 'b', requester_id: 'x', requester_name: 'Rina', total: 1110, currency: 'USD', sent_at: '2026-11-03T00:00:00Z', created_at: '2026-11-03T00:00:00Z', wanted_payment_date: null,
  waiting: [{ step: 'project', opened_at: '2026-11-03T00:00:00Z', holders: [{ id: 'me', name: 'Me' }] }], stuck: false, payment_state: null, ...over,
});
const page = (rows: PaymentRequestListRow[], over: Partial<PaymentRequestListPage> = {}): PaymentRequestListPage => ({ rows, counts: { all: rows.length, mine: 0, waiting_for_me: 0, returned: 0, done: 0 } as PaymentRequestListPage['counts'], paused: false, next_cursor: null, ...over });

const purchase: PaymentRequestContext['purchase'] = { id: 'b', code: 'B-1', title: 'Crane', status: 'Received', project_id: 'p', project_name: 'North', supplier_id: 's', supplier_name: 'Lift Co', currency: 'USD', payment_channel_id: null, budget_category: 'Equipment', approved_total: 5000, billed_total: 0 };
const context = (over: Partial<PaymentRequestContext> = {}): PaymentRequestContext => ({
  purchase, channels: null, fast_track_enabled: false, subcontract_capture_required: false, default_currency: 'USD', paused: false,
  required_documents: [{ id: 'd1', kind: 'rental', name: 'Supplier invoice', min_amount: null, note: '', tax_document: false, sort: 1 }, { id: 'd2', kind: 'rental', name: 'Tax invoice', min_amount: 3000, note: '', tax_document: true, sort: 2 }], ...over,
});
const may: PaymentRequestDetail['may'] = { edit: false, send: false, cancel: false, decide_step_id: null, record_match_lines: false, take_over: false, link_order: false, move_route: false, set_first_payment_tax: false, set_reference: false, fast_track_blocked: null };
const detail = (request: Partial<PaymentRequestDetail['request']>, over: Partial<PaymentRequestDetail> = {}) => ({
  request: {
    id: 'r1', number: 'PR-0001', status: 'waiting', handling: 'normal', description: 'Crane rental', round: 1, requester_id: 'me', requester_name: 'Me', project_id: 'p', project_name: 'North', supplier_id: 's', supplier_name: 'Lift Co',
    procurement_id: 'b', procurement_title: 'Crane', purchase_made_by_request: false, doc_kind: 'rental', invoice_number: 'A/1', invoice_date: '2026-10-31', amount: 1000, tax_treatment: 'exclusive', tax_amount: 110, currency: 'USD',
    budget_category: 'Equipment', no_number_kind: null, new_supplier_name: null, payment_channel_id: null, wanted_payment_date: null, handling_reason: null, sent_at: '2026-11-03T00:00:00Z', created_at: '2026-11-02T00:00:00Z', ...request,
  },
  steps: [], documents: [], files: [], events: [], holders: [{ step: 'project', opened_at: '2026-11-03T00:00:00Z', holders: [{ id: 'b', name: 'Budi' }] }], match_lines: [], similar_bills: [], order_comparison: null,
  paid_amount: 0, paused: false, stuck: false, references: { request: null, bill: null, payments: [], events: [] }, may, ...over,
}) as unknown as PaymentRequestDetail;

const file = (id: string, over: Partial<PaymentRequestDetail['files'][number]> = {}) => ({ id, name: `${id}.pdf`, path: `o/r1/${id}/a.pdf`, mime: 'application/pdf', size: 1, uploaded_at: '2026-11-02T00:00:00Z', uploaded_by: 'me', uploaded_by_name: 'Me', replaces_file_id: null, ...over }) as PaymentRequestDetail['files'][number];
const event = (kind: string, at: string, data: object = {}, over: object = {}) => ({ id: `${kind}-${at}`, kind, actor_id: 'me', actor_name: 'Me', at, comment: null, data, ...over }) as unknown as PaymentRequestDetail['events'][number];
/** A request that Lina returned at the document check. The project step is done, and f1 serves the supplier invoice. */
const returned = (request: Partial<PaymentRequestDetail['request']> = {}, over: Partial<PaymentRequestDetail> = {}) => detail({ status: 'returned', ...request }, {
  holders: [], may: { ...may, edit: true, send: true, cancel: true }, files: [file('f1')],
  documents: [{ id: 'rd1', required_document_id: 'd1', name: 'Supplier invoice', note: '', tax_document: false, sort: 1, file_ids: ['f1'] }] as unknown as PaymentRequestDetail['documents'],
  steps: [
    { id: 's1', step: 'project', status: 'done', round: 1, opened_at: '2026-11-03T00:00:00Z', decided_at: '2026-11-03T05:00:00Z', decided_by_name: 'Budi', comment: null },
    { id: 's2', step: 'documents', status: 'returned', round: 1, opened_at: '2026-11-03T05:00:00Z', decided_at: '2026-11-04T05:00:00Z', decided_by_name: 'Lina', comment: 'No stamp on the record' },
    { id: 's3', step: 'tax', status: 'not_used', round: 1, opened_at: '2026-11-03T05:00:00Z', decided_at: null, decided_by_name: null, comment: null },
  ] as unknown as PaymentRequestDetail['steps'],
  events: [event('sent', '2026-11-03T00:00:00Z')], ...over,
});
const lostAnswer = () => new TypeError('Failed to fetch');
const choose = async (button: HTMLElement, name: string) => {
  await userEvent.click(button);
  await userEvent.upload(screen.getByTestId('request-file-input'), new File(['x'], name, { type: 'application/pdf' }), { applyAccept: false });
};

beforeEach(() => {
  vi.resetAllMocks(); localStorage.clear(); sessionStorage.clear(); onlineManager.setOnline(true);
  session.may = new Set(['create']); session.phone = false;
  api.context.mockResolvedValue(context());
  api.saveDraft.mockResolvedValue({ id: 'r1', status: 'draft', updated_at: '', documents: [{ id: 'rd1', required_document_id: 'd1', name: 'Supplier invoice', note: '', tax_document: false, sort: 1 }] });
  api.send.mockResolvedValue({ id: 'r1', number: 'PR-0001', status: 'waiting', round: 1, procurement_id: 'b' });
  api.upload.mockResolvedValue('f1');
  api.get.mockResolvedValue(detail({}));
});

describe('the request list', () => {
  it('REQ-34 groups by the next step, names the holder and links to what waits', async () => {
    api.list.mockResolvedValue(page([row({}), row({ id: 'r2', description: 'Scaffold', status: 'draft', number: null, waiting: [] })], { counts: { all: 2, mine: 1, waiting_for_me: 1, returned: 0, done: 0 } as PaymentRequestListPage['counts'] }));
    const router = open('/payment-requests');
    expect((await screen.findAllByText('Crane rental')).length).toBeGreaterThan(0);
    expect(screen.getByText('Waiting for you')).toBeInTheDocument();
    expect(screen.getByText('Drafts')).toBeInTheDocument();
    expect(api.list).toHaveBeenCalledTimes(1);
    await userEvent.click(within(screen.getByTestId('request-findings')).getByRole('button', { name: '1 waits for you' }));
    expect(router.state.location.search).toContain('view=waiting_for_me');
  });

  it('REQ-02 shows the amount with its tax', async () => {
    api.list.mockResolvedValue(page([row({ total: 1110 })]));
    open('/payment-requests');
    const shown = await screen.findByRole('row', { name: /Crane rental/ });
    expect(shown).toHaveTextContent('1,110');
  });

  it('an empty list offers one way to start, and hides it from a person who may not ask', async () => {
    api.list.mockResolvedValue(page([]));
    open('/payment-requests');
    await waitFor(() => expect(screen.getAllByText('Request payment')).toHaveLength(1));
  });

  it('shows no start for a person who may not ask', async () => {
    session.may = new Set();
    api.list.mockResolvedValue(page([row({})]));
    open('/payment-requests');
    await screen.findAllByText('Crane rental');
    expect(screen.queryByText('Request payment')).toBeNull();
  });

  it('a filter without a result can be cleared', async () => {
    api.list.mockResolvedValue(page([]));
    const router = open('/payment-requests?status=approved');
    expect(await screen.findByText('No request matches these filters')).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'Clear all filters' })[0]);
    expect(router.state.location.search).toBe('');
  });

  it('a failed read keeps the filters and can be tried again', async () => {
    api.list.mockRejectedValueOnce(new Error('down')).mockResolvedValue(page([row({})]));
    const router = open('/payment-requests?handling=urgent');
    await userEvent.click(await screen.findByRole('button', { name: /try again|retry/i }));
    expect((await screen.findAllByText('Crane rental')).length).toBeGreaterThan(0);
    expect(router.state.location.search).toBe('?handling=urgent');
  });
});

describe('the request form', () => {
  const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const attach = async (name: string) => {
    await userEvent.click(screen.getByRole('button', { name: `Attach ${name}` }));
    await userEvent.upload(screen.getByTestId('request-file-input'), new File(['x'], 'invoice.pdf', { type: 'application/pdf' }), { applyAccept: false });
  };
  const fill = async (amount = '1000') => {
    open('/payment-requests/new?purchase=b');
    await screen.findByTestId('payment-request-form');
    type(/^Type/, 'rental'); type(/^Description/, 'Crane rental'); type(/^Invoice number/, 'A/1'); type(/^Invoice date/, '2026-10-31');
    type(/^Amount/, amount); type(/^Tax treatment/, 'exclusive'); type(/^Tax amount/, '110');
  };
  const send = () => userEvent.click(screen.getByRole('button', { name: 'Send request' }));

  it('REQ-08 says what is missing, and a larger amount adds its document', async () => {
    await fill();
    expect(screen.getByText('Supplier invoice is not attached')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send request' })).toBeDisabled();
    await attach('Supplier invoice');
    expect(screen.getByRole('button', { name: 'Send request' })).toBeEnabled();
    type(/^Amount/, '4000');
    expect(screen.getByText('Tax invoice is not attached')).toBeInTheDocument();
    expect(api.context).toHaveBeenCalledTimes(1);
  });

  it('REQ-03 saves an incomplete draft without its files and does not send it', async () => {
    await fill();
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(api.saveDraft).toHaveBeenCalledTimes(1));
    expect(api.saveDraft.mock.calls[0][0]).toMatchObject({ procurement_id: 'b', description: 'Crane rental', amount: 1000, tax_amount: 110 });
    expect(api.send).not.toHaveBeenCalled();
  });

  it('REQ-01 saves, uploads with the document of the request, sends and opens the request', async () => {
    await fill(); await attach('Supplier invoice'); await send();
    expect(await screen.findByTestId('payment-request-record')).toBeInTheDocument();
    expect(api.upload.mock.calls[0][0]).toMatchObject({ requestId: 'r1', documentIds: ['rd1'] });
    expect(api.saveDraft.mock.invocationCallOrder[0]).toBeLessThan(api.upload.mock.invocationCallOrder[0]);
    expect(api.upload.mock.invocationCallOrder[0]).toBeLessThan(api.send.mock.invocationCallOrder[0]);
  });

  it('a failed upload does not send, names the file and can be tried again', async () => {
    api.upload.mockRejectedValueOnce(Object.assign(new Error('storage'), { code: 'X' }));
    await fill(); await attach('Supplier invoice'); await send();
    expect(await screen.findByText(/invoice\.pdf did not upload/)).toBeInTheDocument();
    expect(api.send).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: /try again/i }));
    await waitFor(() => expect(api.upload).toHaveBeenCalledTimes(2));
  });

  it('REQ-05 a second use of the invoice stands at its field and links to the other request', async () => {
    api.send.mockRejectedValue(refusal('PR_DUPLICATE_INVOICE', { number: 'PR-0009' }));
    await fill(); await attach('Supplier invoice'); await send();
    expect(await screen.findByRole('link', { name: 'PR-0009' })).toBeInTheDocument();
    expect(screen.getByLabelText(/^Invoice number/)).toHaveAttribute('aria-invalid', 'true');
  });

  it.each([['PR_ABOVE_APPROVED', /above what was approved/, 'Open the purchase'], ['PR_NO_APPROVER', /No other person can check/, 'Send again']])('%s keeps the fields and offers the next action', async (code, text, next) => {
    api.send.mockRejectedValue(refusal(code));
    await fill(); await attach('Supplier invoice'); await send();
    const problem = await screen.findByTestId('request-problem');
    expect(problem).toHaveTextContent(text);
    expect(within(problem).getByText(next)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Description/)).toHaveValue('Crane rental');
  });

  it('without a connection nothing is held for later, and "Send again" sends once', async () => {
    await fill(); await attach('Supplier invoice');
    onlineManager.setOnline(false);
    await send();
    expect(await screen.findByText(/The connection was lost/)).toBeInTheDocument();
    onlineManager.setOnline(true);
    await new Promise((done) => setTimeout(done, 20));
    expect(api.saveDraft).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Send again' }));
    await waitFor(() => expect(api.send).toHaveBeenCalledTimes(1));
  });

  it('a send that was stored and whose answer was lost opens the sent request with its number', async () => {
    api.send.mockImplementation(async () => { api.get.mockResolvedValue(detail({ number: 'PR-0042' })); throw lostAnswer(); });
    await fill(); await attach('Supplier invoice'); await send();
    expect(await screen.findByTestId('payment-request-record')).toHaveTextContent('PR-0042');
    expect(screen.queryByText('Not sent yet')).toBeNull();
    expect(api.send).toHaveBeenCalledTimes(1);
  });

  it('a send that did not arrive offers "Send again", which sends the same request', async () => {
    api.get.mockResolvedValue(detail({ status: 'draft', number: null, round: 0 }, { may: { ...may, edit: true, send: true } }));
    api.send.mockRejectedValueOnce(lostAnswer());
    await fill(); await attach('Supplier invoice'); await send();
    await userEvent.click(within(await screen.findByTestId('request-problem')).getByRole('button', { name: 'Send again' }));
    await waitFor(() => expect(api.send).toHaveBeenCalledTimes(2));
    expect(api.saveDraft.mock.calls[1][1]).toMatchObject({ requestId: 'r1' });
    expect(api.upload).toHaveBeenCalledTimes(1);
  });

  it('while nobody knows whether the request was sent, it offers a check and no second send', async () => {
    api.get.mockRejectedValue(lostAnswer());
    api.send.mockRejectedValue(lostAnswer());
    await fill(); await attach('Supplier invoice'); await send();
    const problem = await screen.findByTestId('request-problem');
    expect(problem).toHaveTextContent('It is not known whether the request was sent');
    expect(screen.queryByRole('button', { name: 'Send again' })).toBeNull();
    fireEvent.change(screen.getByLabelText(/^Description/), { target: { value: 'Another text' } });
    expect(screen.getByRole('button', { name: 'Send request' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled();
    api.get.mockResolvedValue(detail({ number: 'PR-0042' }));
    await userEvent.click(within(problem).getByRole('button', { name: 'Check again' }));
    expect(await screen.findByTestId('payment-request-record')).toHaveTextContent('PR-0042');
    expect(api.send).toHaveBeenCalledTimes(1);
  });

  it('an amount with too many decimals says so', async () => {
    await fill('10.123');
    fireEvent.blur(screen.getByLabelText(/^Amount/));
    expect(screen.getAllByText('Enter an amount with at most 2 decimal places').length).toBeGreaterThan(0);
  });

  it('REQ-37 a purchase that subcontract capture records cannot be sent from here', async () => {
    api.context.mockResolvedValue(context({ subcontract_capture_required: true }));
    open('/payment-requests/new?purchase=b');
    await screen.findByTestId('payment-request-form');
    expect(screen.getByRole('button', { name: 'Send request' })).toBeDisabled();
    // The bar gives the whole reason, and the notice links to the capture. No closed field of files or payment stands below.
    expect(screen.getAllByText('A subcontract invoice is recorded through subcontract capture')).toHaveLength(2);
    expect(screen.getByText(/lines and revisions/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open subcontract capture' })).toHaveAttribute('href', '/procurement/b');
    expect(screen.getByLabelText(/^Invoice number/)).toBeDisabled();
    expect(screen.queryByText('Required documents')).toBeNull();
    expect(screen.queryByText('Handling')).toBeNull();
  });

  it('is closed for a person who may not ask, and reads nothing', async () => {
    session.may = new Set();
    open('/payment-requests/new');
    expect(await screen.findByText("You don't have access to this page")).toBeInTheDocument();
    expect(api.context).not.toHaveBeenCalled();
  });
});

describe('the head of the request list', () => {
  const ask = { name: 'Request payment' };
  it('holds the action inactive while the list loads, and drops it when the list cannot be read', async () => {
    api.list.mockReturnValue(new Promise(() => {}));
    open('/payment-requests');
    expect(await screen.findByRole('button', ask)).toBeDisabled();
  });
  it('has no action beside a list that could not be read', async () => {
    api.list.mockRejectedValue(new Error('offline'));
    open('/payment-requests');
    expect(await screen.findByText('The requests could not be loaded')).toBeInTheDocument();
    expect(screen.queryByRole('link', ask)).toBeNull();
    expect(screen.queryByRole('button', ask)).toBeNull();
  });
});

describe('the request page', () => {
  it('a request that needs no document says so, without an empty card', async () => {
    open('/payment-requests/r1');
    expect(await screen.findByText('No document is required for this request.')).toBeInTheDocument();
  });
  it('REQ-21 names the holder, and hides the cancel that the read does not allow', async () => {
    open('/payment-requests/r1');
    expect(await screen.findByTestId('request-holder')).toHaveTextContent('Budi');
    expect(screen.queryByRole('button', { name: 'Actions of the request' })).toBeNull();
    expect(api.get).toHaveBeenCalledTimes(1);
    expect(api.context).not.toHaveBeenCalled();
  });

  it('S4-1 every reader sees the stored accounting reference, and only Finance and an Admin change it', async () => {
    const references = { request: 'ACC-7001', bill: null, payments: [], events: [{ id: 'x1', entity_type: 'request' as const, old_reference: null, new_reference: 'ACC-7001', actor_name: 'Fina', at: '2026-11-04T00:00:00Z' }] };
    api.get.mockResolvedValue(detail({}, { references }));
    open('/payment-requests/r1');
    expect(await screen.findByText('ACC-7001')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change' })).toBeNull();
    expect(screen.getByText('Fina set the accounting reference of the request: ACC-7001')).toBeInTheDocument();
    cleanup();
    api.get.mockResolvedValue(detail({}, { references, may: { ...may, set_reference: true } }));
    open('/payment-requests/r1');
    expect(await screen.findByText('ACC-7001')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change' })).toBeNull();
    cleanup();
    session.may.add('pay');
    open('/payment-requests/r1');
    expect(await screen.findByRole('button', { name: 'Change' })).toBeInTheDocument();
  });

  it('S4-1 a request without a reference shows the field only to a person who may fill it', async () => {
    open('/payment-requests/r1');
    expect((await screen.findAllByText('Crane rental')).length).toBeGreaterThan(0);
    expect(screen.queryByText('Accounting reference')).toBeNull();
  });

  it('REQ-10 cancels after a confirmation', async () => {
    api.get.mockResolvedValue(detail({}, { may: { ...may, cancel: true } }));
    api.cancel.mockResolvedValue({ id: 'r1', status: 'cancelled', purchase: 'kept' });
    open('/payment-requests/r1');
    await userEvent.click(await screen.findByRole('button', { name: 'Actions of the request' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Cancel the request' }));
    expect(api.cancel).not.toHaveBeenCalled();
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel the request' }));
    await waitFor(() => expect(api.cancel).toHaveBeenCalledTimes(1));
  });

  it('a request that is missing or hidden gives the same page', async () => {
    api.get.mockRejectedValue(Object.assign(new Error('not found'), { code: 'P0002' }));
    open('/payment-requests/r1');
    expect(await screen.findByText('Payment request not found')).toBeInTheDocument();
  });

  it('with no other approver the requester and the Admin each read what to do', async () => {
    const stuck = detail({}, { stuck: true, holders: [{ step: 'project', opened_at: '2026-11-03T00:00:00Z', holders: [] }] });
    api.get.mockResolvedValue(stuck);
    open('/payment-requests/r1');
    expect(await screen.findByText('This request waits for another approver')).toBeInTheDocument();
    expect(screen.queryByText('Open the step settings')).toBeNull();
  });

  it('the Admin gets the link to the step settings', async () => {
    session.may = new Set(['manage']);
    api.get.mockResolvedValue(detail({}, { stuck: true, holders: [{ step: 'project', opened_at: '2026-11-03T00:00:00Z', holders: [] }] }));
    open('/payment-requests/r1');
    expect(await screen.findByRole('link', { name: 'Open the step settings' })).toBeInTheDocument();
  });

  it('a cancelled purchase and a rejection say who and why', async () => {
    const closing = (kind: string, data: object, comment: string | null) => [event(kind, '2026-11-06T00:00:00Z', data, { actor_id: null, actor_name: 'Budi', comment })];
    api.get.mockResolvedValue(detail({ status: 'cancelled' }, { holders: [], events: closing('cancelled', { reason: 'purchase_cancelled' }, null) }));
    open('/payment-requests/r1');
    expect(await screen.findByText(/Budi cancelled/)).toBeInTheDocument();
    api.get.mockResolvedValue(detail({ status: 'rejected' }, { holders: [], events: closing('rejected', {}, 'Use the order') }));
    open('/payment-requests/r1');
    expect(await screen.findByText(/This request is closed/)).toHaveTextContent('“Use the order”');
  });

  const document = { id: 'rd1', required_document_id: 'd1', name: 'Handover record', note: '', tax_document: false, sort: 1, file_ids: ['f2'] };
  const handover = file('f2', { name: 'handover.pdf' });
  const step = (name: string, over: object = {}) => ({ id: `s-${name}`, step: name, round: 1, status: 'waiting', opened_at: '2026-11-03T00:00:00Z', decided_at: null, decided_by: null, decided_by_name: null, comment: null, ...over });
  const mine = (name: string, over: object = {}) => detail({ requester_id: 'x', requester_name: 'Rina' }, {
    steps: [step(name)], holders: [{ step: name, opened_at: '2026-11-03T00:00:00Z', holders: [{ id: 'me', name: 'Me' }] }], documents: [document], files: [handover], may: { ...may, decide_step_id: `s-${name}` }, ...over,
  } as unknown as Partial<PaymentRequestDetail>);

  it('REQ-16 a returned request shows its comment and one form, with one way to send', async () => {
    api.get.mockResolvedValue(detail({ status: 'returned' }, { holders: [], documents: [document], files: [handover], may: { ...may, edit: true, send: true, cancel: true },
      steps: [step('documents', { status: 'returned', decided_at: '2026-11-04T00:00:00Z', decided_by_name: 'Lina', comment: 'No stamp' })] } as unknown as Partial<PaymentRequestDetail>));
    open('/payment-requests/r1');
    expect(await screen.findByText('Lina returned this request to you')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Crane rental' })).toBeInTheDocument();
    expect(screen.getAllByLabelText(/^Description/)).toHaveLength(1);
    expect(screen.getByRole('heading', { name: 'Required documents' })).toBeInTheDocument();
    expect(screen.getByText('1 of 1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send again' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send request' })).toBeNull();
  });

  it('REQ-13 the document check shows each file once, in a card before the facts', async () => {
    api.get.mockResolvedValue(mine('documents'));
    open('/payment-requests/r1');
    expect(await screen.findAllByText('handover.pdf')).toHaveLength(1);
    const files = screen.getByRole('heading', { name: 'Required documents' });
    expect(files.compareDocumentPosition(screen.getByRole('heading', { name: 'Filled in by the requester' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('REQ-11 the project approver sees the amounts beside the order', async () => {
    api.get.mockResolvedValue(mine('project', { order_comparison: { approved_total: 5000, billed_total: 100, received_value: 900, this_request: 1000, currency: 'USD' } }));
    open('/payment-requests/r1');
    expect(await screen.findByText('Received, not billed yet')).toBeInTheDocument();
    expect(screen.getByText('$800')).toBeInTheDocument();
  });

  it('a person who gave both checks reads why another person must approve', async () => {
    const done = { status: 'done', decided_by: 'me', decided_by_name: 'Me', decided_at: '2026-11-04T00:00:00Z' };
    api.get.mockResolvedValue(detail({ requester_id: 'x' }, { steps: [step('documents', done), step('tax', done), step('finance')], holders: [{ step: 'finance', opened_at: '2026-11-04T00:00:00Z', holders: [{ id: 't', name: 'Tono' }] }] } as unknown as Partial<PaymentRequestDetail>));
    open('/payment-requests/r1');
    expect(await screen.findByText('Another person must give the Finance approval')).toBeInTheDocument();
  });

  it('the history names the document that a new version belongs to', async () => {
    const at = (day: number) => `2026-11-0${day}T00:00:00Z`;
    const event = (id: string, kind: string, day: number, data: object = {}) => ({ id, kind, actor_id: 'me', actor_name: 'Rina', at: at(day), comment: null, data });
    api.get.mockResolvedValue(detail({}, { documents: [document], files: [{ ...handover, id: 'f1' }, { ...handover, replaces_file_id: 'f1' }],
      events: [event('1', 'file_added', 1, { file_id: 'f1' }), event('2', 'sent', 2), event('3', 'file_added', 3, { file_id: 'f2', replaces_file_id: 'f1' }), event('4', 'sent', 4)] } as unknown as Partial<PaymentRequestDetail>));
    open('/payment-requests/r1');
    expect(await screen.findByText('Handover record replaced with version 2')).toBeInTheDocument();
  });

  describe('on a phone', () => {
    const order = (...names: string[]) => names.map((name) => screen.getByText(name)).every((node, i, all) => i === 0 || (all[i - 1].compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0);
    it('the requester reads who holds the step, then the steps, the facts, the files and the history', async () => {
      session.phone = true;
      api.get.mockResolvedValue(detail({ wanted_payment_date: '2026-11-14' }, { documents: [document], files: [handover], steps: [step('project')] } as unknown as Partial<PaymentRequestDetail>));
      open('/payment-requests/r1');
      expect(await screen.findByTestId('request-holder')).toHaveTextContent(/^projectWaiting for Budi, since 3 Nov/);
      expect(screen.getByRole('heading', { name: 'Steps' })).toBeInTheDocument();
      expect(screen.getByText(/^Waiting since 3 Nov/)).toBeInTheDocument();
      expect(order('Steps', 'Invoice amount', 'Documents', 'History')).toBe(true);
    });
    it('a long supplier name takes another line and leaves the request number whole', async () => {
      session.phone = true;
      api.get.mockResolvedValue(detail({ supplier_name: 'Lifting and Scaffolding Services of the North' }));
      open('/payment-requests/r1');
      const number = await screen.findByText('PR-0001', { exact: true, selector: '.record-id' });
      expect(number.parentElement).toHaveTextContent('Lifting and Scaffolding Services of the North · PR-0001');
      expect(number.parentElement?.closest('.record-id')).toBeNull();
    });
    it('the person who decides reads the facts, then the open files, then the history', async () => {
      session.phone = true;
      api.get.mockResolvedValue(mine('project', { order_comparison: { approved_total: 5000, billed_total: 100, received_value: 900, this_request: 1000, currency: 'USD' } }));
      open('/payment-requests/r1');
      expect(await screen.findByText('handover.pdf')).toBeInTheDocument();
      expect(screen.queryByTestId('request-holder')).toBeNull();
      expect(order('Invoice amount', 'Before tax', 'Received, not billed yet', 'handover.pdf', 'History', 'Steps')).toBe(true);
    });
  });

  it('REQ-03 a saved draft opens as its form', async () => {
    api.get.mockResolvedValue(detail({ status: 'draft', number: null, round: 0, sent_at: null }, { holders: [], may: { ...may, edit: true, send: true, cancel: true } }));
    open('/payment-requests/r1');
    await screen.findByTestId('payment-request-form');
    expect(screen.getByLabelText(/^Description/)).toHaveValue('Crane rental');
  });

  it('REQ-21 the history entry of a replaced file opens the file that was replaced', async () => {
    api.fileUrl.mockReturnValue(new Promise(() => {}));
    api.get.mockResolvedValue(detail({}, {
      files: [file('f1', { name: 'first.pdf' }), file('f2', { name: 'second.pdf', replaces_file_id: 'f1' }), file('f3', { name: 'third.pdf', replaces_file_id: 'f2' })],
      events: [
        event('file_added', '2026-11-02T00:00:00Z', { file_id: 'f1', name: 'first.pdf' }), event('file_replaced', '2026-11-02T01:00:00Z', { file_id: 'f2', name: 'second.pdf', replaces_file_id: 'f1' }),
        event('sent', '2026-11-03T00:00:00Z'), event('file_replaced', '2026-11-04T00:00:00Z', { file_id: 'f3', name: 'third.pdf', replaces_file_id: 'f2' }),
      ],
    }));
    open('/payment-requests/r1');
    await userEvent.click(await screen.findByRole('button', { name: 'View second.pdf, version 2' }));
    expect(screen.getByTestId('request-file-viewer')).toHaveAccessibleName('second.pdf');
    expect(api.fileUrl).toHaveBeenLastCalledWith('o/r1/f2/a.pdf');
    await userEvent.click(screen.getByRole('button', { name: 'View first.pdf, version 1' }));
    expect(screen.getByTestId('request-file-viewer')).toHaveAccessibleName('first.pdf');
  });
});

describe('the page of a returned request', () => {
  const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const bar = () => within(screen.getByTestId('form-bar'));
  const sendAgain = () => bar().getByRole('button', { name: 'Send again' });
  const after = () => within(screen.getByRole('region', { name: 'After you send again' })).getAllByRole('listitem').map((li) => li.textContent);
  const show = async (held: PaymentRequestDetail) => { api.get.mockResolvedValue(held); open('/payment-requests/r1'); await screen.findByTestId('payment-request-form'); };

  it('has one editor: a changed invoice number is saved, sent, and stays the same', async () => {
    let held = returned();
    api.get.mockImplementation(async () => held);
    api.saveDraft.mockImplementation(async (fields) => { held = { ...held, request: { ...held.request, ...fields } }; return { id: 'r1', status: 'returned', updated_at: '', documents: held.documents }; });
    api.send.mockImplementation(async () => { held = detail({ ...held.request, status: 'waiting', round: 2 }); return { id: 'r1', number: 'PR-0001', status: 'waiting', round: 2, procurement_id: 'b' }; });
    open('/payment-requests/r1');
    await screen.findByText('Lina returned this request to you');
    expect(screen.getByText('“No stamp on the record”')).toBeInTheDocument();
    for (const label of [/^Invoice number/, /^Amount/, /^Description/]) expect(screen.getAllByLabelText(label)).toHaveLength(1);
    expect(screen.getAllByTestId('form-bar')).toHaveLength(1);
    expect(screen.getAllByTestId('request-document-row')).toHaveLength(1);
    type(/^Invoice number/, 'B/2');
    await userEvent.click(bar().getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.saveDraft).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(sendAgain()).toBeEnabled());
    expect(screen.getByLabelText(/^Invoice number/)).toHaveValue('B/2');
    await userEvent.click(sendAgain());
    const record = await screen.findByTestId('payment-request-record');
    expect(record).toHaveTextContent('B/2');
    expect(record).toHaveTextContent('PR-0001');
    expect(api.saveDraft.mock.calls.map(([fields]) => fields.invoice_number)).toEqual(['B/2', 'B/2']);
    expect(api.send).toHaveBeenCalledTimes(1);
  });

  it('REQ-17 the checks that run again follow what stands in the form', async () => {
    await show(returned());
    expect(after()).toEqual(['Document checkNot finished', 'Project approval stays validRepeated if you change the amount']);
    await userEvent.click(screen.getByRole('button', { name: 'Actions for f1.pdf' }));
    await choose(await screen.findByRole('menuitem', { name: 'Replace' }), 'stamped.pdf');
    expect(after()).toContain('Document checkSupplier invoice changed');
    type(/^Amount/, '1200');
    expect(after()[0]).toMatch(/^Project approvalYou changed what it checks/);
  });

  it('REQ-17 a file that was saved after the last send counts as changed', async () => {
    await show(returned({}, { files: [file('f1', { uploaded_at: '2026-11-04T06:00:00Z' })] }));
    expect(after()).toContain('Document checkSupplier invoice changed');
  });

  it('REQ-09 the fast track needs a reason, and a refusal stands at its field', async () => {
    api.context.mockResolvedValue(context({ fast_track_enabled: true }));
    await show(returned());
    await userEvent.click(await screen.findByRole('button', { name: /^fast.track$/i }));
    expect(after()).toEqual(['Fast track checkNot finished']);
    expect(sendAgain()).toHaveAccessibleDescription('Reason is missing');
    type(/^Reason/, 'The crane leaves');
    api.send.mockRejectedValue(refusal('PR_FAST_OFF'));
    await userEvent.click(sendAgain());
    await waitFor(() => expect(screen.getByRole('group', { name: 'Handling' })).toHaveAccessibleDescription(/The fast track is off/));
  });

  it.each([['PR_REASON_REQUIRED', 'Urgent', /^Reason/], ['PR_NEEDS_SUPPLIER', null, /^Supplier/]])('%s stands at its field', async (code, handling, field) => {
    await show(returned({ purchase_made_by_request: true, handling: handling ? 'urgent' : 'normal', handling_reason: handling ? 'Stops' : null }));
    api.context.mockResolvedValue(context({ purchase: null }));
    api.send.mockRejectedValue(refusal(code));
    await waitFor(() => expect(sendAgain()).toBeEnabled());
    await userEvent.click(sendAgain());
    await waitFor(() => expect(screen.getByLabelText(field)).toHaveAttribute('aria-invalid', 'true'));
  });

  it('a supplier without a record says when its record can be chosen', async () => {
    api.context.mockResolvedValue(context({ purchase: null }));
    await show(returned({ purchase_made_by_request: true, supplier_id: null, supplier_name: null, new_supplier_name: 'New Lift' }));
    expect(screen.getByText('New Lift is not registered yet. Choose its record after Finance registers it.')).toBeInTheDocument();
  });

  it('REQ-21 an earlier version of a file opens from the menu of the file', async () => {
    api.fileUrl.mockReturnValue(new Promise(() => {}));
    await show(returned({}, {
      files: [file('f0', { name: 'first.pdf' }), file('f1', { name: 'second.pdf', replaces_file_id: 'f0' })],
    }));
    await userEvent.click(screen.getByRole('button', { name: 'Actions for second.pdf' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'View version 1' }));
    expect(screen.getByTestId('request-file-viewer')).toHaveAccessibleName('first.pdf');
  });

  it('a second press sends nothing until the page shows the sent request', async () => {
    await show(returned());
    await waitFor(() => expect(sendAgain()).toBeEnabled());
    let answer: (held: PaymentRequestDetail) => void = () => {};
    api.send.mockImplementation(async () => { api.get.mockReturnValue(new Promise((done) => { answer = done; })); return { id: 'r1', number: 'PR-0001', status: 'waiting', round: 2, procurement_id: 'b' }; });
    await userEvent.click(sendAgain());
    await waitFor(() => expect(api.send).toHaveBeenCalledTimes(1));
    await screen.findAllByText('Request sent');
    fireEvent.submit(screen.getByTestId('payment-request-form'));
    await new Promise((done) => setTimeout(done, 20));
    expect(api.saveDraft).toHaveBeenCalledTimes(1);
    answer(detail({ round: 2 }));
    expect(await screen.findByTestId('payment-request-record')).toBeInTheDocument();
    expect(api.send).toHaveBeenCalledTimes(1);
  });

  it('a lost answer of the send opens the sent request', async () => {
    await show(returned());
    await waitFor(() => expect(sendAgain()).toBeEnabled());
    api.send.mockImplementation(async () => { api.get.mockResolvedValue(detail({ round: 2 })); throw lostAnswer(); });
    await userEvent.click(sendAgain());
    expect(await screen.findByTestId('payment-request-record')).toBeInTheDocument();
    expect((await screen.findAllByText('Request sent')).length).toBeGreaterThan(0);
  });
});
