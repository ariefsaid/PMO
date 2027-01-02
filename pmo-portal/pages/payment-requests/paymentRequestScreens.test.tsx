import type React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { PaymentRequestContext, PaymentRequestDetail, PaymentRequestListPage, PaymentRequestListRow } from '@/src/lib/paymentRequests/contract';

const session = vi.hoisted(() => ({ may: new Set<string>(), phone: false }));
const api = vi.hoisted(() => ({ list: vi.fn(), get: vi.fn(), context: vi.fn(), saveDraft: vi.fn(), send: vi.fn(), cancel: vi.fn(), upload: vi.fn(), attach: vi.fn(), detach: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { paymentRequests: api } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'o' } }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => (action: string) => session.may.has(action) }));
vi.mock('@/src/hooks/useFkOptions', () => ({ useProjectOptions: () => ({ data: [], isPending: false }), useVendorOptions: () => ({ data: [], isPending: false }) }));
vi.mock('@/src/hooks/useIsDesktop', () => ({ useIsDesktop: () => !session.phone }));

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
  project_id: 'p', project_name: 'North', procurement_id: 'b', requester_id: 'x', requester_name: 'Rina', amount: 1000, currency: 'USD', sent_at: '2026-11-03T00:00:00Z', created_at: '2026-11-03T00:00:00Z', wanted_payment_date: null,
  waiting: [{ step: 'project', opened_at: '2026-11-03T00:00:00Z', holders: [{ id: 'me', name: 'Me' }] }], stuck: false, payment_state: null, ...over,
});
const page = (rows: PaymentRequestListRow[], over: Partial<PaymentRequestListPage> = {}): PaymentRequestListPage => ({ rows, counts: { all: rows.length, mine: 0, waiting_for_me: 0, returned: 0, done: 0 } as PaymentRequestListPage['counts'], paused: false, next_cursor: null, ...over });

const purchase: PaymentRequestContext['purchase'] = { id: 'b', code: 'B-1', title: 'Crane', status: 'Received', project_id: 'p', project_name: 'North', supplier_id: 's', supplier_name: 'Lift Co', currency: 'USD', payment_channel_id: null, budget_category: 'Equipment', approved_total: 5000, billed_total: 0 };
const context = (over: Partial<PaymentRequestContext> = {}): PaymentRequestContext => ({
  purchase, channels: null, fast_track_enabled: false, subcontract_capture_required: false, default_currency: 'USD', paused: false,
  required_documents: [{ id: 'd1', kind: 'rental', name: 'Supplier invoice', min_amount: null, note: '', tax_document: false, sort: 1 }, { id: 'd2', kind: 'rental', name: 'Tax invoice', min_amount: 3000, note: '', tax_document: true, sort: 2 }], ...over,
});
const may: PaymentRequestDetail['may'] = { edit: false, send: false, cancel: false, decide_step_id: null, record_match_lines: false, take_over: false, link_order: false, move_route: false, set_first_payment_tax: false, set_reference: false };
const detail = (request: Partial<PaymentRequestDetail['request']>, over: Partial<PaymentRequestDetail> = {}) => ({
  request: {
    id: 'r1', number: 'PR-0001', status: 'waiting', handling: 'normal', description: 'Crane rental', round: 1, requester_id: 'me', requester_name: 'Me', project_id: 'p', project_name: 'North', supplier_id: 's', supplier_name: 'Lift Co',
    procurement_id: 'b', procurement_title: 'Crane', purchase_made_by_request: false, doc_kind: 'rental', invoice_number: 'A/1', invoice_date: '2026-10-31', amount: 1000, tax_treatment: 'exclusive', tax_amount: 110, currency: 'USD',
    budget_category: 'Equipment', sent_at: '2026-11-03T00:00:00Z', created_at: '2026-11-02T00:00:00Z', ...request,
  },
  steps: [], documents: [], files: [], events: [], holders: [{ step: 'project', opened_at: '2026-11-03T00:00:00Z', holders: [{ id: 'b', name: 'Budi' }] }], match_lines: [], similar_bills: [], order_comparison: null,
  paid_amount: 0, paused: false, stuck: false, may, ...over,
}) as unknown as PaymentRequestDetail;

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
  it('REQ-21 names the holder, and hides the cancel that the read does not allow', async () => {
    open('/payment-requests/r1');
    expect(await screen.findByTestId('request-holder')).toHaveTextContent('Budi');
    expect(screen.queryByRole('button', { name: 'Actions of the request' })).toBeNull();
    expect(api.get).toHaveBeenCalledTimes(1);
    expect(api.context).not.toHaveBeenCalled();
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
    const event = (kind: string, data: object, comment: string | null) => [{ id: 'e', kind, actor_name: 'Budi', at: '2026-11-06T00:00:00Z', comment, data }] as unknown as PaymentRequestDetail['events'];
    api.get.mockResolvedValue(detail({ status: 'cancelled' }, { holders: [], events: event('cancelled', { reason: 'purchase_cancelled' }, null) }));
    open('/payment-requests/r1');
    expect(await screen.findByText(/Budi cancelled/)).toBeInTheDocument();
    api.get.mockResolvedValue(detail({ status: 'rejected' }, { holders: [], events: event('rejected', {}, 'Use the order') }));
    open('/payment-requests/r1');
    expect(await screen.findByText(/This request is closed/)).toHaveTextContent('“Use the order”');
  });

  const document = { id: 'rd1', required_document_id: 'd1', name: 'Handover record', note: '', tax_document: false, sort: 1, file_ids: ['f2'] };
  const file = { id: 'f2', path: 'p', name: 'handover.pdf', size: 1, mime: 'application/pdf', uploaded_at: '2026-11-02T00:00:00Z', replaces_file_id: null };
  const step = (name: string, over: object = {}) => ({ id: `s-${name}`, step: name, round: 1, status: 'waiting', opened_at: '2026-11-03T00:00:00Z', decided_at: null, decided_by: null, decided_by_name: null, comment: null, ...over });
  const mine = (name: string, over: object = {}) => detail({ requester_id: 'x', requester_name: 'Rina' }, {
    steps: [step(name)], holders: [{ step: name, opened_at: '2026-11-03T00:00:00Z', holders: [{ id: 'me', name: 'Me' }] }], documents: [document], files: [file], may: { ...may, decide_step_id: `s-${name}` }, ...over,
  } as unknown as Partial<PaymentRequestDetail>);

  it('REQ-16 a returned request shows its comment and one form, with one way to send', async () => {
    api.get.mockResolvedValue(detail({ status: 'returned' }, { holders: [], documents: [document], files: [file], may: { ...may, edit: true, send: true, cancel: true },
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
    expect(files.compareDocumentPosition(screen.getByRole('heading', { name: 'Invoice' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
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
    api.get.mockResolvedValue(detail({}, { documents: [document], files: [{ ...file, id: 'f1' }, { ...file, replaces_file_id: 'f1' }],
      events: [event('1', 'file_added', 1, { file_id: 'f1' }), event('2', 'sent', 2), event('3', 'file_added', 3, { file_id: 'f2', replaces_file_id: 'f1' }), event('4', 'sent', 4)] } as unknown as Partial<PaymentRequestDetail>));
    open('/payment-requests/r1');
    expect(await screen.findByText('Handover record replaced with version 2')).toBeInTheDocument();
  });

  describe('on a phone', () => {
    const order = (...names: string[]) => names.map((name) => screen.getByText(name)).every((node, i, all) => i === 0 || (all[i - 1].compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0);
    it('the requester reads who holds the step, then the steps, the facts, the files and the history', async () => {
      session.phone = true;
      api.get.mockResolvedValue(detail({ wanted_payment_date: '2026-11-14' }, { documents: [document], files: [file], steps: [step('project')] } as unknown as Partial<PaymentRequestDetail>));
      open('/payment-requests/r1');
      expect(await screen.findByTestId('request-holder')).toHaveTextContent(/^projectWaiting for Budi, since 3 Nov/);
      expect(screen.getByRole('heading', { name: 'Steps' })).toBeInTheDocument();
      expect(screen.getByText(/^Waiting since 3 Nov/)).toBeInTheDocument();
      expect(order('Steps', 'Invoice amount', 'Documents', 'History')).toBe(true);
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
});
