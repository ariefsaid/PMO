import { describe, it, expect, vi, beforeAll, beforeEach, onTestFinished } from 'vitest';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { optionNames, pickOption } from '@/src/test/pickCombobox';
import { ToastProvider } from '@/src/components/blocks/Toast';
import i18next from 'i18next';
import stockEn from '@/public/locales/en/stock.json';
import statusEn from '@/public/locales/en/status.json';

const h = vi.hoisted(() => ({ realRole: 'Engineer', effectiveRole: 'Engineer', hasSource: true, sourceError: false, retrySource: vi.fn(), twoStep: true, send: vi.fn(), navigate: vi.fn(), supervised: [] as string[], destSupervisor: null as string | null, kept: ['w1', 'w2'] as string[], key: null as string | null, refs: { data: [] as object[], isError: false, isPending: false, refetch: vi.fn() }, refSearch: vi.fn(),
  orders: { data: [] as object[], isError: false, isLoading: false, refetch: vi.fn() }, requests: { data: { rows: [] as object[] }, isError: false, isPending: false, refetch: vi.fn() }, requestRead: vi.fn() }));
vi.unmock('@/src/components/workOrders/CostAttributionFields'); // the shared picker is part of this form's job (#3866)
vi.mock('@/src/hooks/useWorkOrders', () => ({ useProjectWorkOrders: (projectId: string, enabled: boolean) => (projectId === 'p1' && enabled ? h.orders : { data: undefined, isError: false, isLoading: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useWorkOrderCosts', () => ({ useCostDisciplines: () => ({ data: [], isError: false, isLoading: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useMaterialRequests', () => ({ useMaterialRequests: (filter: object, enabled: boolean) => { h.requestRead(filter, enabled); return h.requests; } }));
vi.mock('react-router', async (orig) => ({ ...(await orig<typeof import('react-router')>()), useNavigate: () => h.navigate }));
vi.mock('@/src/hooks/useStockTransfers', () => ({ useTransferSettings: () => ({ data: { mode: h.twoStep ? 'two_step' : 'one_step' } }), useDestinationSupervisor: () => ({ data: h.destSupervisor }), useTransferRefresh: () => async () => [], useReferenceDocuments: (search: string, open: boolean) => { h.refSearch(search, open); return h.refs; } }));
vi.mock('@/src/hooks/useStock', () => ({
  useStockWarehouses: () => ({ data: [
    { id: 'w1', code: 'CEN', name: 'Central', kind: 'central' }, { id: 'w2', code: 'SITE1', name: 'Site one', kind: 'site', project_id: 'p1' },
    { id: 'w3', code: 'SITE2', name: 'Site two', kind: 'site', project_id: 'p2' }, { id: 'w9', code: 'TRN-1', name: 'In transit TST-1', kind: 'transit' }], isError: h.sourceError, refetch: h.retrySource }),
  useStockKeepers: () => ({ data: [{ user_id: 'me', warehouse_id: 'w1' }, { user_id: 'p2', warehouse_id: 'w2' }, { user_id: 'p3', warehouse_id: 'w1' }] }),
  useMyStockLocations: () => ((rows: { user_id: string; warehouse_id: string }[], me: string) => { const ids = new Set(rows.filter((k) => k.user_id === me).map((k) => k.warehouse_id)); return { ids, keeps: (id?: string | null) => !!id && ids.has(id), keepsAny: ids.size > 0, isError: false, isPending: false, refetch: () => undefined }; })(h.hasSource ? [{ user_id: 'me', warehouse_id: 'w1' }] : [], 'me'),
  useStockItems: () => ({ data: [{ id: 'i1', code: 'PIPE', name: 'Pipe', unit_id: 'u1', archived_at: null }] }),
  useStockUnits: () => ({ data: [{ id: 'u1', code: 'pc', whole_only: false }] }),
  useMySupervisedSites: () => ({ data: h.supervised }),
  useKeptLocations: () => ({ data: h.kept }),
}));
vi.mock('@/src/hooks/useTasks', () => ({ useAssignableProfiles: () => ({ data: [{ id: 'p2', full_name: 'Site Foreman', is_active: true }, { id: 'p3', full_name: 'Central Clerk', is_active: true }, { id: 'me', full_name: 'Me', is_active: true }, { id: 'sup', full_name: 'Site Supervisor', is_active: true, built_in_role: 'site_supervisor' }] }) }));
vi.mock('@/src/lib/repositories/stockTransfers', () => ({ stockTransfersRepository: { send: h.send } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1', built_in_role: h.key } }) }));
vi.mock('@/src/auth/usePermission', async () => {
  const { can } = await import('@/src/auth/policy');
  const may = (action: never, entity: never, ctx?: object) => can(action, entity, { realRole: 'Engineer', builtInRoleKey: h.key, ...ctx });
  return { usePermission: () => may };
});
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.realRole, effectiveRole: h.effectiveRole }) }));

import StockTransferSend from './StockTransferSend';

beforeAll(() => { i18next.addResourceBundle('en', 'stock', stockEn, true, true); i18next.addResourceBundle('en', 'status', statusEn, true, true); });
beforeEach(() => { vi.clearAllMocks(); h.twoStep = true; h.realRole = 'Engineer'; h.effectiveRole = 'Engineer'; h.hasSource = true; h.sourceError = false; h.supervised = []; h.destSupervisor = null; h.kept = ['w1', 'w2']; h.key = null; h.refs = { data: [], isError: false, isPending: false, refetch: vi.fn() }; h.send.mockResolvedValue('tr-1');
  h.orders = { data: [], isError: false, isLoading: false, refetch: vi.fn() }; h.requests = { data: { rows: [] }, isError: false, isPending: false, refetch: vi.fn() }; });
const renderPage = () => render(<QueryClientProvider client={new QueryClient()}><ToastProvider><MemoryRouter><StockTransferSend /></MemoryRouter></ToastProvider></QueryClientProvider>);

describe('StockTransferSend (AC-TST-023)', () => {
  it('#3866: the note says what the documents do not say, and no longer asks for a work order', () => {
    renderPage();
    expect(screen.getByLabelText('Note')).toHaveAccessibleDescription('Use this for what the documents do not say: a special reason or an exception.');
  });

  it('disables sending and links the missing-field reason', () => {
    renderPage();
    const bar = screen.getByTestId('form-bar');
    const primary = within(bar).getByRole('button', { name: 'Send stock transfer' });
    expect(primary).toBeDisabled();
    expect(primary).toHaveAccessibleDescription(screen.getByTestId('form-bar-reason').textContent ?? '');
  });
  it('shows a disabled bar in view-as without exposing the form', () => {
    h.realRole = 'Admin'; h.effectiveRole = 'Engineer';
    renderPage();
    const bar = screen.getByTestId('form-bar');
    expect(within(bar).getByRole('button', { name: 'Send stock transfer' })).toBeDisabled();
    expect(within(bar).getByTestId('form-bar-reason')).toHaveTextContent(/view/i);
    expect(screen.queryByLabelText(/From warehouse/)).not.toBeInTheDocument();
  });
  it('offers a retry when source locations fail to load', async () => {
    h.sourceError = true;
    renderPage();
    expect(screen.getByTestId('form-bar-reason')).toHaveTextContent('Retry loading the details');
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(h.retrySource).toHaveBeenCalled();
  });
  it('explains what to do when no source warehouse is available', async () => {
    h.hasSource = false;
    renderPage();
    expect(screen.getByTestId('form-bar-reason')).toHaveTextContent('Ask an administrator');
  });
  it('names the next missing field in the bar', async () => {
    renderPage();
    expect(await screen.findByTestId('form-bar-reason')).toHaveTextContent('Choose a source warehouse first');
  });
  it('shows the shared action bar', async () => {
    renderPage();
    expect(await screen.findByTestId('form-bar')).toBeInTheDocument();
  });

  it('AC-TST-023 a one-step organisation sees that two-step transfers are off, not a form', () => {
    h.twoStep = false;
    renderPage();
    expect(screen.getByText('Two-step stock transfers are off')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send stock transfer' })).not.toBeInTheDocument();
  });

  it('AC-TST-023 the pickers list the kept source and every real destination, never an in-transit location', async () => {
    renderPage();
    const from = await optionNames(screen.getByRole('combobox', { name: /From warehouse/ }));
    expect(from.some((n) => /Central/.test(n))).toBe(true);
    expect(from.some((n) => /SITE1/.test(n))).toBe(false);     // not kept by this person
    const to = await optionNames(screen.getByRole('combobox', { name: /To warehouse/ }));
    expect(to.some((n) => /Site one/.test(n))).toBe(true);
    expect(to.some((n) => /TRN-1/.test(n))).toBe(false);
  });

  /** Fill a valid transfer using the options' real values: central (w1) to the site (w2), receiver p2, one line of 4 pipe. */
  const fillValidTransfer = async (qty = '4') => {
    await pickOption(screen.getByRole('combobox', { name: /From warehouse/ }), /Central/);
    await pickOption(screen.getByRole('combobox', { name: /To warehouse/ }), /Site one/);
    await pickOption(screen.getByRole('combobox', { name: /Receiver/ }), /Site Foreman/);
    await userEvent.click(screen.getByRole('combobox', { name: /^Item/ }));
    await userEvent.click(await screen.findByRole('option', { name: 'Pipe · PIPE' }));
    await userEvent.type(screen.getByRole('textbox', { name: /^Quantity/ }), qty);
  };

  const letter = { id: 'd1', label: 'SK-014/LOG/XII/2026 · Pipe move order', project: 'PLTS Cikarang', category: 'Letters', date: '2026-12-22', status: 'Approved' };
  const reference = () => screen.getByRole('combobox', { name: /Reference document/ });

  it('QA PMO-014: a letter is searched by number or title, named in the confirmation and sent with the transfer', async () => {
    h.refs.data = [letter];
    renderPage();
    expect(h.refSearch).toHaveBeenLastCalledWith('', false);                // nothing is read before the picker opens
    await fillValidTransfer();
    await userEvent.click(reference());
    await userEvent.type(await screen.findByPlaceholderText('Search number or title'), 'sk 014');
    await waitFor(() => expect(h.refSearch).toHaveBeenLastCalledWith('sk 014', true));
    const option = await screen.findByRole('option', { name: /SK-014/ });
    expect(option).toHaveTextContent(/PLTS Cikarang · Letters · .*2026 · Approved/);
    await userEvent.click(option);
    expect(reference()).toHaveTextContent('SK-014/LOG/XII/2026 · Pipe move order');
    await userEvent.click(screen.getByRole('button', { name: 'Send stock transfer' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Reference document: SK-014/LOG/XII/2026 · Pipe move order')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send transfer' }));
    await waitFor(() => expect(h.send).toHaveBeenCalledTimes(1));
    expect(h.send.mock.calls[0][0]).toMatchObject({ referenceDocumentId: 'd1' });
  });

  it('QA PMO-014: no match points to the note, and a failed list says that sending still works', async () => {
    const view = renderPage();
    await userEvent.click(reference());
    expect(await screen.findByText('No matching document. Write the reference in Note.')).toBeInTheDocument();
    view.unmount();
    h.refs = { ...h.refs, isError: true };
    renderPage();
    expect(reference()).toHaveAccessibleDescription(/could not load. You can still send without a reference/);
    await fillValidTransfer();
    expect(screen.getByRole('button', { name: 'Send stock transfer' })).toBeEnabled();
  });

  it('AC-TST-023 sending refuses a blank form without asking, then confirms once and sends the lines with a named receiver and one request id', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Send stock transfer' }));
    expect(h.send).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();          // a missing field is a field error, not a confirmation
    await fillValidTransfer();
    await userEvent.click(screen.getByRole('button', { name: 'Send stock transfer' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Send this transfer?')).toBeInTheDocument();
    expect(within(dialog).getByText('From Central · CEN to Site one · SITE1')).toBeInTheDocument();
    expect(within(dialog).getByText('Pipe · PIPE: 4 pc')).toBeInTheDocument();  // the item, its quantity and unit
    expect(h.send).not.toHaveBeenCalled();                                  // nothing posts before the one confirmation
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send transfer' }));
    await waitFor(() => expect(h.send).toHaveBeenCalledTimes(1));
    expect(h.send.mock.calls[0][0]).toEqual({ fromWarehouseId: 'w1', toWarehouseId: 'w2', toUserId: 'p2', note: '', lines: [{ itemId: 'i1', quantity: '4' }] });
    expect(h.send.mock.calls[0][1]).toMatch(/[0-9a-f-]{36}/);
    await waitFor(() => expect(h.navigate).toHaveBeenCalledWith('/stock/transfers/tr-1'));
  });

  it.each([['id-ID', '1.000', '1000'], ['id-ID', '1,5', '1.5'], ['en-US', '1,000.5', '1000.5']])('%s: a quantity typed "%s" is sent as %s', async (numberLocale, typed, posted) => {
    setActiveLocale({ locale: numberLocale === 'id-ID' ? 'id' : 'en', numberLocale, timezone: 'Asia/Jakarta' });
    onTestFinished(() => resetActiveLocale());
    renderPage();
    await fillValidTransfer(typed);
    await userEvent.click(screen.getByRole('button', { name: 'Send stock transfer' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Send transfer' }));
    await waitFor(() => expect(h.send).toHaveBeenCalledTimes(1));
    expect(h.send.mock.calls[0][0].lines).toEqual([{ itemId: 'i1', quantity: posted }]);
  });

  it('the confirmation prints an Indonesian 1,125 as typed, never as 1.125', async () => {
    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
    onTestFinished(() => resetActiveLocale());
    renderPage();
    await fillValidTransfer('1,125');
    await userEvent.click(screen.getByRole('button', { name: 'Send stock transfer' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Pipe · PIPE: 1,125 pc')).toBeInTheDocument();
  });

  it.each([['id-ID', '1.5'], ['en-US', '1,5']])('%s: a quantity typed in the other convention ("%s") is refused and nothing is sent', async (numberLocale, typed) => {
    setActiveLocale({ locale: numberLocale === 'id-ID' ? 'id' : 'en', numberLocale, timezone: 'Asia/Jakarta' });
    onTestFinished(() => resetActiveLocale());
    renderPage();
    await fillValidTransfer(typed);
    await userEvent.click(screen.getByRole('button', { name: 'Send stock transfer' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(h.send).not.toHaveBeenCalled();
  });

  it('FR-SKD-005 cancelling the guard sends nothing and keeps the filled form', async () => {
    renderPage();
    await fillValidTransfer();
    await userEvent.click(screen.getByRole('button', { name: 'Send stock transfer' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(h.send).not.toHaveBeenCalled();
    expect(h.navigate).not.toHaveBeenCalled();
    // The form kept the chosen source: the select's value is the option value, the label is what the person sees.
    expect(screen.getByRole('combobox', { name: /From warehouse/ })).toHaveTextContent('Central');
    expect(screen.getByRole('combobox', { name: /To warehouse/ })).toHaveTextContent('Site one');
    expect(screen.getByRole('textbox', { name: /^Quantity/ })).toHaveValue('4');
  });

  it('JOB-1122-1 the receiver picker offers only people who can receive at the destination, never the sender', async () => {
    renderPage();
    await pickOption(screen.getByRole('combobox', { name: /To warehouse/ }), /Site one/);
    const names = await optionNames(screen.getByRole('combobox', { name: /Receiver/ }));
    expect(names).toContain('Site Foreman');
    expect(names).not.toContain('Central Clerk');   // keeps the source, not the destination
    expect(names).not.toContain('Me');
  });
});

describe('StockTransferSend: the destination work order supervisor is the default receiver (#3103)', () => {
  it('J3103-1 the supervisor is offered and preselected for the destination; the sender can still pick another receiver', async () => {
    h.destSupervisor = 'sup';
    renderPage();
    await pickOption(screen.getByRole('combobox', { name: /To warehouse/ }), /Site one/);
    const receiver = screen.getByRole('combobox', { name: /Receiver/ });
    expect(receiver).toHaveTextContent('Site Supervisor');
    await pickOption(receiver, /Site Foreman/);
    expect(screen.getByRole('combobox', { name: /Receiver/ })).toHaveTextContent('Site Foreman');
  });
  it('J3103-2 with no supervisor on the destination nobody is preselected and no supervisor is offered', async () => {
    h.destSupervisor = null;
    renderPage();
    await pickOption(screen.getByRole('combobox', { name: /To warehouse/ }), /Site one/);
    expect(screen.getByRole('combobox', { name: /Receiver/ })).toHaveTextContent('Anyone who keeps the destination');
    expect(await optionNames(screen.getByRole('combobox', { name: /Receiver/ }))).not.toContain('Site Supervisor');
  });
});

it("asks before leaving a transfer with a note", async () => { renderPage(); await userEvent.type(screen.getByRole("textbox", {name: /note/i}), "Keep this draft"); await userEvent.click(screen.getByRole("button", {name: "Cancel"})); expect(h.navigate).not.toHaveBeenCalled(); expect(screen.getByRole("button", {name: /keep editing/i})).toBeInTheDocument(); });

describe('StockTransferSend: the work order and the material request (#3866)', () => {
  const orders = [{ id: 'wo1', wo_number: 'WO-014', title: 'Tower base', status: 'Issued' }, { id: 'wo2', wo_number: 'WO-015', title: 'Tower roof', status: 'Issued' }];
  const order = () => screen.getByRole('combobox', { name: /Work order \(optional\)/ });
  const request = () => screen.getByRole('combobox', { name: /Material request \(optional\)/ });
  const toSiteOne = () => pickOption(screen.getByRole('combobox', { name: /To warehouse/ }), /Site one/);

  it('both fields are off until the destination is chosen, and the request until the work order is chosen', async () => {
    h.orders.data = orders;
    renderPage();
    for (const field of [order(), request()]) {
      expect(field).toBeDisabled();
      expect(field).toHaveAccessibleDescription('Choose the destination first.');
    }
    await toSiteOne();
    expect(order()).toBeEnabled();
    expect(order()).toHaveAccessibleDescription('Stock received is recorded for this work order.');
    expect(request()).toBeDisabled();
    expect(request()).toHaveAccessibleDescription('Choose the work order first.');
    expect(h.requestRead.mock.calls.every(([, enabled]) => enabled === false)).toBe(true); // nothing is read before a work order is chosen
  });

  it('a destination without a project says so', async () => {
    h.kept = ['w1', 'w2']; h.key = 'site_supervisor'; h.supervised = ['w3'];
    renderPage();
    await pickOption(screen.getByRole('combobox', { name: /From warehouse/ }), /Site two/);
    await pickOption(screen.getByRole('combobox', { name: /To warehouse/ }), /Central/);
    expect(order()).toBeDisabled();
    expect(order()).toHaveAccessibleDescription('This location has no project.');
    expect(request()).toBeDisabled();
  });

  it('a transfer that leaves a site names no work order: the balance would count the material at both sites', async () => {
    h.kept = ['w1', 'w2']; h.key = 'site_supervisor'; h.supervised = ['w3']; h.orders.data = orders;
    renderPage();
    await pickOption(screen.getByRole('combobox', { name: /From warehouse/ }), /Central/);
    await toSiteOne();
    await pickOption(order(), /WO-014/);
    await pickOption(screen.getByRole('combobox', { name: /From warehouse/ }), /Site two/);
    expect(order()).toBeDisabled();
    expect(order()).toHaveAccessibleDescription('A transfer from a site does not name a work order.');
    expect(order()).not.toHaveTextContent('WO-014');
    expect(request()).toBeDisabled();
  });

  it('the send carries both; the list holds the approved requests of the chosen work order', async () => {
    h.orders.data = orders; h.requests.data.rows = [{ id: 'mr1', number: 'MR-0031', neededBy: '2027-01-12' }];
    renderPage();
    await pickOption(screen.getByRole('combobox', { name: /From warehouse/ }), /Central/);
    await toSiteOne();
    await pickOption(order(), /WO-014/);
    expect(h.requestRead).toHaveBeenLastCalledWith({ workOrderId: 'wo1', statuses: ['approved'] }, true);
    await pickOption(request(), /MR-0031/);
    expect(request()).toHaveTextContent('MR-0031');
    await userEvent.click(screen.getByRole('combobox', { name: /^Item/ }));
    await userEvent.click(await screen.findByRole('option', { name: 'Pipe · PIPE' }));
    await userEvent.type(screen.getByRole('textbox', { name: /^Quantity/ }), '4');
    await userEvent.click(screen.getByRole('button', { name: 'Send stock transfer' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Send transfer' }));
    await waitFor(() => expect(h.send).toHaveBeenCalledTimes(1));
    expect(h.send.mock.calls[0][0]).toMatchObject({ workOrderId: 'wo1', materialRequestId: 'mr1' });
  });

  it('changing the work order clears the request, and a destination of another project clears both', async () => {
    h.orders.data = orders; h.requests.data.rows = [{ id: 'mr1', number: 'MR-0031', neededBy: '2027-01-12' }];
    renderPage();
    await toSiteOne();
    await pickOption(order(), /WO-014/);
    await pickOption(request(), /MR-0031/);
    await pickOption(order(), /WO-015/);
    expect(request()).not.toHaveTextContent('MR-0031');
    await pickOption(request(), /MR-0031/);
    await pickOption(screen.getByRole('combobox', { name: /To warehouse/ }), /Site two/);
    await waitFor(() => expect(order()).not.toHaveTextContent('WO-015'));
    expect(request()).toBeDisabled();
    expect(request()).not.toHaveTextContent('MR-0031');
  });

  it('a work order without an approved request says so, and a failed request list offers its own retry', async () => {
    h.orders.data = orders;
    const view = renderPage();
    await toSiteOne();
    await pickOption(order(), /WO-014/);
    expect(request()).toBeEnabled();
    expect(request()).toHaveAccessibleDescription('No approved request for this work order.');
    view.unmount();
    h.requests.isError = true;
    renderPage();
    await toSiteOne();
    await pickOption(order(), /WO-014/);
    await userEvent.click(request());
    await userEvent.click(await screen.findByRole('button', { name: /retry/i }));
    expect(h.requests.refetch).toHaveBeenCalled();
  });
});

describe('StockTransferSend: a site supervisor sends only from a keeperless site (2886)', () => {
  it('S1 a kept site is not offered to its supervisor as a source; a keeperless one is, and only to a location with a keeper', async () => {
    h.key = 'site_supervisor'; h.supervised = ['w2', 'w3']; h.kept = ['w1', 'w2'];
    renderPage();
    const from = screen.getByRole('combobox', { name: /From warehouse/ });
    const sources = await optionNames(from);
    expect(sources.some((n) => /SITE1/.test(n))).toBe(false);   // kept: its keeper sends
    expect(sources.some((n) => /Site two/.test(n))).toBe(true);
    await pickOption(from, /Site two/);
    const to = await optionNames(screen.getByRole('combobox', { name: /To warehouse/ }));
    expect(to.some((n) => /Central/.test(n))).toBe(true);
    expect(to.some((n) => /Site one/.test(n))).toBe(true);
    expect(to.some((n) => /Site two/.test(n))).toBe(false);     // #3559: never its own source
  });
  it('S1 on a supervisor\'s send a destination with no keeper is not offered', async () => {
    h.key = 'site_supervisor'; h.supervised = ['w3']; h.kept = ['w1'];
    renderPage();
    await pickOption(screen.getByRole('combobox', { name: /From warehouse/ }), /Site two/);
    const to = await optionNames(screen.getByRole('combobox', { name: /To warehouse/ }));
    expect(to.some((n) => /Central/.test(n))).toBe(true);
    expect(to.some((n) => /SITE1/.test(n))).toBe(false);
  });
});
