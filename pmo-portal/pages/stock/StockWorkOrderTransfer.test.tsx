import { describe, it, expect, vi, beforeAll, beforeEach, onTestFinished } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import React from 'react';
import { optionNames, pickOption } from '@/src/test/pickCombobox';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
import { ToastProvider } from '@/src/components/blocks/Toast';
import i18next from 'i18next';
import stockEn from '@/public/locales/en/stock.json';
import stockId from '@/public/locales/id/stock.json';
import refusalsEn from '@/public/locales/en/refusals.json';
import refusalsId from '@/public/locales/id/refusals.json';

const h = vi.hoisted(() => ({
  enabled: true, read: null as null | Record<string, unknown>, settingsError: false, retrySettings: vi.fn(), role: 'Engineer', real: 'Engineer', post: vi.fn(), postWithProof: vi.fn(), navigate: vi.fn(),
  settings: { handoverScope: 'transfers', proofTiming: 'before_posting' } as { handoverScope: string; proofTiming: string },
  noIssued: false, pipeWorkItem: 'e1' as string | null, workItemReads: [] as (string | undefined)[],
}));
vi.mock('react-router', async (orig) => ({ ...(await orig<typeof import('react-router')>()), useNavigate: () => h.navigate }));
vi.mock('@/src/hooks/useOrgSwitch', () => ({ useOrgSwitch: () => h.read ?? { data: h.enabled } }));
vi.mock('@/src/hooks/useStockWorkOrderTransfer', () => ({
  useWoTransferRefresh: () => async () => [],
  useProjectWorkOrdersForStock: (p?: string) => ({ data: p ? h.noIssued ? [{ id: 'wd', wo_number: null, title: 'Unnumbered', status: 'Draft' }] : [
    { id: 'wa', wo_number: 'WO-1', title: 'Slab', status: 'Issued' }, { id: 'wb', wo_number: 'WO-2', title: 'Wall', status: 'Issued' }, { id: 'wc', wo_number: 'WO-3', title: 'Old', status: 'Cancelled' },
    { id: 'wd', wo_number: null, title: 'Unnumbered', status: 'Draft' }, { id: 'we', wo_number: null, title: 'Second draft', status: 'Draft' }, { id: 'wf', wo_number: 'WO-6', title: 'Finished', status: 'Closed' }] : [] }),
  useReturnable: (w?: string) => ({ refetch: async () => ({}), data: w === 'wa' ? [{ itemId: 'i1', itemCode: 'PIPE', itemName: 'Pipe', unitCode: 'pc', quantity: '3', boqItemId: h.pipeWorkItem, value: null }, { itemId: 'i2', itemCode: 'PIPE-B', itemName: 'Pipe', unitCode: 'm', quantity: '9', boqItemId: 'e2', value: null }] : w ? [] : undefined }),
}));
vi.mock('@/src/hooks/useStockTransfers', () => ({ useTransferSettings: () => ({ data: h.settings, isError: h.settingsError, refetch: h.retrySettings }) }));
vi.mock('@/src/hooks/useProjectSearch', () => ({ useProjectSearch: () => ({ rows: [{ id: 'p1', name: 'Tower A', short_name: null, code: 'TA-1' }, { id: 'p2', name: 'Tower A', short_name: null, code: 'TA-2' }], status: 'ready', onQueryChange: () => undefined, onOpenChange: () => undefined, onRetry: () => undefined, hasMore: false, onLoadMore: () => undefined }) }));
vi.mock('@/src/hooks/useProjectIdentities', () => ({ useProjectIdentityById: () => ({ data: { id: 'p1', name: 'Tower A', short_name: null }, isError: false, isFetching: false, refetch: () => undefined }), useProjectIdentitiesByIds: () => ({ data: { p1: { id: 'p1', name: 'Tower A', short_name: null } }, isError: false, isFetching: false, refetch: () => undefined }) }));
vi.mock('@/src/hooks/useStock', () => ({
  useIssuableWorkItems: (p?: string) => { h.workItemReads.push(p); const data = p ? [{ id: 'e1', item_code: 'A.1', description: 'Slab' }, { id: 'e3', item_code: 'A.3', description: 'Core' }] : undefined; return { data, isPending: !p, isError: false, refetch: async () => ({ data: [{ id: 'e1' }] }) }; },
  useStockWarehouses: () => ({ data: [
    { id: 'w1', code: 'SITE1', name: 'Site one', kind: 'site', project_id: 'p1' }, { id: 'w2', code: 'CEN', name: 'Central', kind: 'central', project_id: null },
    { id: 'w3', code: 'SITE9', name: 'Other site', kind: 'site', project_id: 'p1' }] }),
  useMyStockLocations: () => ((rows: { user_id: string; warehouse_id: string }[], me: string) => { const ids = new Set(rows.filter((k) => k.user_id === me).map((k) => k.warehouse_id)); return { ids, keeps: (id?: string | null) => !!id && ids.has(id), keepsAny: ids.size > 0, isError: false, isPending: false, refetch: () => undefined }; })([{ user_id: 'me', warehouse_id: 'w1' }, { user_id: 'me', warehouse_id: 'w2' }], 'me'),
}));
vi.mock('@/src/lib/repositories/stockWorkOrderTransfer', () => ({ stockWorkOrderTransferRepository: { post: h.post, postWithProof: h.postWithProof } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.real, effectiveRole: h.role }) }));

import StockWorkOrderTransfer from './StockWorkOrderTransfer';

beforeAll(() => { i18next.addResourceBundle('en', 'stock', stockEn, true, true); });
beforeEach(() => {
  vi.clearAllMocks();
  h.noIssued = false; h.pipeWorkItem = 'e1'; h.workItemReads = [];
  h.enabled = true; h.read = null; h.settingsError = false; h.role = 'Engineer'; h.real = 'Engineer';
  h.settings = { handoverScope: 'transfers', proofTiming: 'before_posting' };
  h.post.mockResolvedValue('wot-1'); h.postWithProof.mockResolvedValue('wot-1');
});
const renderPage = () => render(<ToastProvider><MemoryRouter initialEntries={['/stock/work-order-transfer']}><StockWorkOrderTransfer /></MemoryRouter></ToastProvider>);

const fill = async (qty: string) => {
  await pickOption(screen.getByRole('combobox', { name: /Project/ }), /TA-1/);
  await pickOption(screen.getByRole('combobox', { name: /From work order/ }), /WO-1/);
  await pickOption(screen.getByRole('combobox', { name: /To work order/ }), /WO-2/);
  await pickOption(screen.getByRole('combobox', { name: /Where the material is/ }), /Site one/);
  await pickOption(screen.getByRole('combobox', { name: /Item 1/ }), /^Pipe · PIPE(?!-)/);
  await userEvent.type(screen.getByRole('textbox', { name: /Quantity 1/ }), qty);
};

describe('StockWorkOrderTransfer (AC-WOT-016, 017, 019)', () => {
  it('disables moving and links the missing-field reason', () => {
    renderPage();
    const bar = screen.getByTestId('form-bar');
    const primary = within(bar).getByRole('button', { name: /Move to the other work order/ });
    expect(primary).toBeDisabled();
    expect(primary).toHaveAccessibleDescription(screen.getByTestId('form-bar-reason').textContent ?? '');
  });
  it('shows a disabled bar in view-as without exposing the form', () => {
    h.real = 'Admin'; h.role = 'Engineer';
    renderPage();
    const bar = screen.getByTestId('form-bar');
    expect(within(bar).getByRole('button', { name: /Move to the other work order/ })).toBeDisabled();
    expect(within(bar).getByTestId('form-bar-reason')).toHaveTextContent(/view/i);
    expect(screen.queryByLabelText(/Project/)).not.toBeInTheDocument();
  });
  it('offers a retry when transfer settings fail', async () => {
    h.settingsError = true;
    renderPage();
    expect(screen.getByTestId('form-bar-reason')).toHaveTextContent('Retry loading the details');
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(h.retrySettings).toHaveBeenCalled();
  });
  it('names the next missing field in the bar', async () => {
    renderPage();
    expect(await screen.findByTestId('form-bar-reason')).toHaveTextContent('Choose a project first');
  });
  it('shows the shared action bar', async () => {
    renderPage();
    expect(await screen.findByTestId('form-bar')).toBeInTheDocument();
  });

  it('keeps the move form with its title and stock navigation in one page card', () => {
    renderPage();
    const header = screen.getByRole('heading', { level: 1, name: 'Move leftover between work orders' });
    const frame = header.closest('[data-slot="card"]');
    expect(frame).toContainElement(screen.getByRole('combobox', { name: /Project/ }));
    expect(within(frame as HTMLElement).getByRole('link', { name: 'On hand' })).toBeInTheDocument();
    expect(within(frame as HTMLElement).queryByRole('link', { name: 'Move leftover between work orders' })).not.toBeInTheDocument();
  });
  it('AC-WOT-019 while the setting is off the page shows that transfers are off, not a form', () => {
    h.enabled = false;
    renderPage();
    expect(screen.getByText('Work-order transfers are off')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Move to the other work order/ })).not.toBeInTheDocument();
  });

  it('#3546 while the setting is read the page shows loading, never that transfers are off', () => {
    h.read = { data: undefined, isPending: true, isError: false, isFetching: true, refetch: vi.fn() };
    renderPage();
    expect(screen.getByTestId('liststate-loading')).toBeInTheDocument();
    expect(screen.queryByText('Work-order transfers are off')).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: /Project/ })).not.toBeInTheDocument();
  });
  it('#3546 a failed read of the setting names it and Retry reads the setting only', async () => {
    const refetch = vi.fn();
    h.read = { data: undefined, isPending: false, isError: true, isFetching: false, refetch };
    renderPage();
    expect(screen.getByText('The work-order transfer setting could not be loaded.')).toBeInTheDocument();
    expect(screen.queryByText('Work-order transfers are off')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(refetch).toHaveBeenCalledOnce();
    expect(h.retrySettings).not.toHaveBeenCalled();
  });
  it('#3142 the row number is set apart from the label, never run into it', () => {
    renderPage();
    expect(screen.getByText('Item 1')).toBeInTheDocument();
    expect(screen.getByText('Quantity 1')).toBeInTheDocument();
    expect(screen.queryByText('Item1')).not.toBeInTheDocument();
  });

  it('AC-WOT-009 view-only impersonation sees no form (the real role is the authority, so the UI hides it)', () => {
    h.real = 'Admin'; h.role = 'Engineer';
    renderPage();
    expect(screen.queryByRole('combobox', { name: /Project/ })).not.toBeInTheDocument();
  });

  it('Cancel returns to the work order the move was started from, and to the stock documents when opened directly', async () => {
    const from = render(<ToastProvider><MemoryRouter initialEntries={[{ pathname: '/stock/work-order-transfer', state: { pmoRowReturn: { idx: 0 } } }]}><StockWorkOrderTransfer /></MemoryRouter></ToastProvider>);
    await userEvent.click(screen.getByRole('button', { name: /Cancel|actions\.cancel/ }));
    expect(h.navigate).toHaveBeenLastCalledWith(-1);
    from.unmount();
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: /Cancel|actions\.cancel/ }));
    expect(h.navigate).toHaveBeenLastCalledWith('/stock/documents');
  });

  it('AC-WOT-016 the pickers list the kept project locations and the open work orders, never a cancelled one or another kind of location', async () => {
    renderPage();
    await pickOption(screen.getByRole('combobox', { name: /Project/ }), /TA-1/);
    const from = await optionNames(screen.getByRole('combobox', { name: /From work order/ }));
    expect(from.some((n) => /WO-1/.test(n))).toBe(true);
    expect(from.some((n) => /WO-3/.test(n))).toBe(false);
    // #3860: the later pickers wait for the source work order.
    expect(screen.getByRole('combobox', { name: /Where the material is/ })).toBeDisabled();
    await pickOption(screen.getByRole('combobox', { name: /From work order/ }), /WO-1/);
    const loc = await optionNames(screen.getByRole('combobox', { name: /Where the material is/ }));
    expect(loc.some((n) => /Site one/.test(n))).toBe(true);
    expect(loc.some((n) => /CEN/.test(n))).toBe(false);       // central is not a project location
    expect(loc.some((n) => /SITE9/.test(n))).toBe(false);     // not kept by this person
    // #3556: an SPK cannot be moved onto itself
    expect((await optionNames(screen.getByRole('combobox', { name: /To work order/ }))).some((n) => /WO-1/.test(n))).toBe(false);
  });

  it('#3556 changing the project drops both work orders, the location and the lines, so nothing posts against the old project', async () => {
    renderPage();
    await fill('2');
    await pickOption(screen.getByRole('combobox', { name: /Project/ }), /TA-2/);
    expect(screen.getByRole('combobox', { name: /From work order/ })).toHaveTextContent(/^(?!.*WO-1)/);
    expect(screen.getByRole('combobox', { name: /To work order/ })).toHaveTextContent(/^(?!.*WO-2)/);
    expect(screen.getByRole('textbox', { name: /Quantity 1/ })).toHaveValue('');
    await userEvent.click(screen.getByRole('button', { name: 'Move to the other work order' }));
    expect(h.post).not.toHaveBeenCalled();
  });

  it('AC-WOT-016 a quantity above what the work order holds is refused before submitting, in the person\'s words', async () => {
    renderPage();
    await fill('5');
    await userEvent.click(screen.getByRole('button', { name: 'Move to the other work order' }));
    expect(await screen.findByText('The work order holds only 3 of this item.')).toBeInTheDocument();
    expect(h.post).not.toHaveBeenCalled();
  });

  it.each([['id-ID', '2,5', '2.5'], ['en-US', '2.5', '2.5']])('%s: a quantity typed "%s" is posted as %s', async (numberLocale, typed, posted) => {
    setActiveLocale({ locale: numberLocale === 'id-ID' ? 'id' : 'en', numberLocale, timezone: 'Asia/Jakarta' });
    onTestFinished(() => resetActiveLocale());
    renderPage();
    await fill(typed);
    await userEvent.click(screen.getByRole('button', { name: 'Move to the other work order' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Move to the other work order' }));
    await waitFor(() => expect(h.post).toHaveBeenCalledTimes(1));
    expect(h.post.mock.calls[0][0].lines[0].quantity).toBe(posted);
  });

  it.each([['id-ID', '2.5'], ['en-US', '2,5']])('%s: a quantity typed in the other convention ("%s") is refused beside the field', async (numberLocale, typed) => {
    setActiveLocale({ locale: numberLocale === 'id-ID' ? 'id' : 'en', numberLocale, timezone: 'Asia/Jakarta' });
    onTestFinished(() => resetActiveLocale());
    renderPage();
    await fill(typed);
    await userEvent.click(screen.getByRole('button', { name: 'Move to the other work order' }));
    expect(await screen.findAllByRole('alert')).not.toHaveLength(0);
    expect(h.post).not.toHaveBeenCalled();
  });

  it('AC-WOT-016 a valid move confirms, then posts the payload with the work item of the returned lines and one request id', async () => {
    renderPage();
    await fill('2');
    await userEvent.click(screen.getByRole('button', { name: 'Move to the other work order' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move to the other work order' }));
    await waitFor(() => expect(h.post).toHaveBeenCalledTimes(1));
    expect(h.post.mock.calls[0][0]).toEqual({ warehouseId: 'w1', fromWorkOrderId: 'wa', toWorkOrderId: 'wb', note: '', disciplineId: null, lines: [{ itemId: 'i1', quantity: '2', boqItemId: 'e1' }] });
    expect(h.post.mock.calls[0][1]).toMatch(/[0-9a-f-]{36}/);
    await waitFor(() => expect(h.navigate).toHaveBeenCalledWith('/stock/work-order-transfer/wot-1'));
  });

  it('#3141 when the organisation needs the signed paper before posting, the form takes the file and posts with it', async () => {
    h.settings = { handoverScope: 'transfers_and_issues', proofTiming: 'before_posting' };
    renderPage();
    await fill('2');
    const paper = new File(['paper'], 'signed.jpg', { type: 'image/jpeg' });
    await userEvent.upload(screen.getByLabelText('Signed handover paper'), paper);
    await userEvent.click(screen.getByRole('button', { name: 'Move to the other work order' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move to the other work order' }));
    await waitFor(() => expect(h.postWithProof).toHaveBeenCalledTimes(1));
    expect(h.postWithProof).toHaveBeenCalledWith(
      { warehouseId: 'w1', fromWorkOrderId: 'wa', toWorkOrderId: 'wb', note: '', disciplineId: null, lines: [{ itemId: 'i1', quantity: '2', boqItemId: 'e1' }] },
      expect.stringMatching(/[0-9a-f-]{36}/), 'org-1', paper,
    );
    expect(h.post).not.toHaveBeenCalled();
    await waitFor(() => expect(h.navigate).toHaveBeenCalledWith('/stock/work-order-transfer/wot-1'));
  });

  it('#3141 without the paper the form names what is missing and posts nothing', async () => {
    h.settings = { handoverScope: 'transfers_and_issues', proofTiming: 'before_posting' };
    renderPage();
    await fill('2');
    const primary = screen.getByRole('button', { name: 'Move to the other work order' });
    expect(primary).toBeDisabled();
    expect(primary).toHaveAccessibleDescription('Attach the signed paper first');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(h.postWithProof).not.toHaveBeenCalled();
    expect(h.post).not.toHaveBeenCalled();
  });

  it('AC-WOT-017 every work-order transfer string and refusal exists in English and Bahasa Indonesia', () => {
    const keys = (o: Record<string, unknown>, p = ''): string[] => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? keys(v as Record<string, unknown>, `${p}${k}.`) : [`${p}${k}`]));
    const en = keys(stockEn.workOrderTransfer as Record<string, unknown>).sort();
    const id = keys(stockId.workOrderTransfer as Record<string, unknown>).sort();
    expect(id).toEqual(en);
    for (const code of ['STK_WOT_OFF', 'STK_WOT_EXCEEDS', 'STK_WOT_PROJECT', 'STK_WOT_LOCATION', 'STK_WOT_INCOMPLETE', 'STK_WOT_SYSTEM']) {
      expect((refusalsEn as Record<string, string>)[code]).toBeTruthy();
      expect((refusalsId as Record<string, string>)[code]).toBeTruthy();
    }
  });

  it('#3558 two items with the same name are told apart by code and unit, and the search finds one by its code', async () => {
    renderPage();
    await fill('2');
    const item = screen.getByRole('combobox', { name: /Item 1/ });
    expect((await optionNames(item)).join('|')).toMatch(/Pipe · PIPE.*pc.*Pipe · PIPE-B.*m/);
    await userEvent.click(item);
    await userEvent.type(await screen.findByRole('combobox', { name: /search/i }).catch(() => document.activeElement as HTMLElement), 'PIPE-B');
    expect(await screen.findByRole('option', { name: /Pipe · PIPE-B/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /^Pipe · PIPE(?!-)/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('option', { name: /Pipe · PIPE-B/ }));
    expect(screen.getByRole('textbox', { name: /Quantity 1/ })).toHaveValue('2');
    await userEvent.click(screen.getByRole('button', { name: 'Move to the other work order' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Move to the other work order' }));
    await waitFor(() => expect(h.post).toHaveBeenCalledTimes(1));
    expect(h.post.mock.calls[0][0].lines).toEqual([{ itemId: 'i2', quantity: '2', boqItemId: 'e2' }]);
  });

  const move = async () => {
    await userEvent.click(screen.getByRole('button', { name: 'Move to the other work order' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Move to the other work order' }));
  };

  it('#3860 both work order lists hold issued orders only and say what they leave out', async () => {
    renderPage();
    await pickOption(screen.getByRole('combobox', { name: /Project/ }), /TA-1/);
    const from = screen.getByRole('combobox', { name: /From work order/ });
    expect(await optionNames(from)).toEqual(['WO-1 · Slab', 'WO-2 · Wall']);
    await userEvent.click(from);
    expect(await screen.findByText('Not shown: 2 drafts (no number yet), 1 closed, 1 cancelled.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('option', { name: /WO-1/ }));
    expect(await optionNames(screen.getByRole('combobox', { name: /To work order/ }))).toEqual(['WO-2 · Wall']);
  });

  it('#3860 a project with no issued work order says so and says when an order gets its number', async () => {
    h.noIssued = true;
    renderPage();
    await pickOption(screen.getByRole('combobox', { name: /Project/ }), /TA-1/);
    await userEvent.click(screen.getByRole('combobox', { name: /From work order/ }));
    expect(await screen.findByText('No issued work orders in this project. A work order gets its number when it is issued.')).toBeInTheDocument();
  });

  it('#3860 the fields that depend on the source wait for it and name it', () => {
    renderPage();
    for (const [name, says] of [[/To work order/, 'Choose the from work order first'], [/Where the material is/, 'Choose a work order first'], [/Item 1/, 'Choose the from work order first']] as const) {
      expect(screen.getByRole('combobox', { name })).toBeDisabled();
      expect(screen.getByRole('combobox', { name })).toHaveTextContent(says);
    }
  });

  it('#3860 an item under one work item asks nothing more and reads no work items', async () => {
    renderPage();
    await fill('2');
    expect(screen.queryByRole('combobox', { name: /Work item/ })).not.toBeInTheDocument();
    expect(h.workItemReads.every((p) => p === undefined)).toBe(true);
  });

  it('#3860 an item under more than one work item asks which one moves, from the project, and posts it', async () => {
    h.pipeWorkItem = null;
    renderPage();
    await fill('2');
    const field = screen.getByRole('combobox', { name: /Work item 1/ });
    expect(field).toHaveAccessibleDescription('Pipe is held under more than one work item on WO-1. Choose the work item to charge on the second work order.');
    expect(screen.getByRole('button', { name: 'Move to the other work order' })).toHaveAccessibleDescription('Choose a work item first');
    await pickOption(field, /A\.3/);
    await move();
    await waitFor(() => expect(h.post).toHaveBeenCalledTimes(1));
    expect(h.post.mock.calls[0][0].lines).toEqual([{ itemId: 'i1', quantity: '2', boqItemId: 'e3' }]);
  });

  it('#3860 another item on the line drops the work item question when it has a single one', async () => {
    h.pipeWorkItem = null;
    renderPage();
    await fill('2');
    await pickOption(screen.getByRole('combobox', { name: /Work item 1/ }), /A\.3/);
    await pickOption(screen.getByRole('combobox', { name: /^Item 1/ }), /PIPE-B/);
    expect(screen.queryByRole('combobox', { name: /Work item/ })).not.toBeInTheDocument();
    await move();
    await waitFor(() => expect(h.post).toHaveBeenCalledTimes(1));
    expect(h.post.mock.calls[0][0].lines).toEqual([{ itemId: 'i2', quantity: '2', boqItemId: 'e2' }]);
  });

  it('#3860 a source that holds nothing says so and offers another work order', async () => {
    renderPage();
    await pickOption(screen.getByRole('combobox', { name: /Project/ }), /TA-1/);
    await pickOption(screen.getByRole('combobox', { name: /From work order/ }), /WO-2/);
    expect(screen.getByText('WO-2 holds no material that can be moved.')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: /Item 1/ })).toBeDisabled();
    expect(screen.getByRole('combobox', { name: /Item 1/ })).toHaveTextContent('Nothing to choose');
    expect(screen.getByTestId('form-bar-reason')).toHaveTextContent('This work order holds nothing to move');
    await userEvent.click(screen.getByRole('button', { name: 'Choose another work order' }));
    expect(screen.getByRole('combobox', { name: /From work order/ })).toHaveFocus();
    expect(screen.getByRole('combobox', { name: /From work order/ })).not.toHaveTextContent('WO-2');
  });

  it('#3860 a move refused for a missing work item names the line, shows the field and moves focus to it; the entries stay', async () => {
    renderPage();
    await fill('2');
    // The holding changed after the form read it: the item now sits under two work items, so the server refuses the line.
    h.post.mockImplementation(async () => { h.pipeWorkItem = null; throw Object.assign(new Error('STK_BOQ_MISMATCH: name the work item for each line (the returned lines have more than one)'), { code: 'P0001' }); });
    await move();
    const alert = (await screen.findByText('The move was not posted.')).closest('[role="alert"]') as HTMLElement;
    expect(alert).toHaveTextContent('Line 1, Pipe, has no work item. Choose the work item for line 1, then move again.');
    const field = screen.getByRole('combobox', { name: /Work item 1/ });
    expect(field).toHaveAccessibleDescription('Choose the work item Pipe is charged to.');
    await waitFor(() => expect(field).toHaveFocus());
    expect(screen.getByRole('textbox', { name: /Quantity 1/ })).toHaveValue('2');
    // The button stays usable; pressed without the fix it sends nothing and returns to the field.
    await userEvent.click(screen.getByRole('button', { name: 'Move to the other work order' }));
    await waitFor(() => expect(field).toHaveFocus());
    expect(h.post).toHaveBeenCalledTimes(1);
    await userEvent.click(within(alert).getByRole('button', { name: 'Go to line 1' }));
    expect(field).toHaveFocus();
    await pickOption(field, /A\.1/);
    expect(screen.queryByText('The move was not posted.')).not.toBeInTheDocument();
  });

  it('#3860 a work item outside the project is refused in words that name the project, on its line', async () => {
    h.pipeWorkItem = null;
    renderPage();
    await fill('2');
    await pickOption(screen.getByRole('combobox', { name: /Work item 1/ }), /A\.3/);
    h.post.mockRejectedValue(Object.assign(new Error('STK_BOQ_MISMATCH: every line needs a work item of this project'), { code: 'P0001' }));
    await move();
    const field = await screen.findByRole('combobox', { name: /Work item 1/ });
    await waitFor(() => expect(field).toHaveAccessibleDescription('That work item is not in Tower A. Choose one from the list.'));
    expect(field).toHaveTextContent('A.3');
    await waitFor(() => expect(field).toHaveFocus());
  });
});
