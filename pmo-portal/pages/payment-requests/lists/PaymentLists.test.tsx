import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { detail, indexRow, line, mutationSpies, pages } from './paymentLists.testkit';

const calls = vi.hoisted(() => ({
  m: {} as never as ReturnType<typeof import('./paymentLists.testkit').mutationSpies>, lists: {} as object, one: {} as object, finance: true, me: 'tono'
}));
vi.mock('@/src/hooks/useProcurementRecords', () => ({
  usePaymentListMutations: () => calls.m, usePaymentLists: (enabled = true) => (enabled ? calls.lists : {}),
  usePaymentList: (_id: string, enabled = true) => (enabled ? calls.one : {}), useFastTrackBills: () => ({ data: [] }), usePaymentListCandidates: () => pages([]),
}));
vi.mock('@/src/hooks/useOrgSwitch', () => ({ useOrgSwitch: () => ({ data: false, isError: false, isPending: false }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => calls.finance, CanWrite: ({ children }: { children: React.ReactNode }) => (calls.finance ? children : null) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: calls.me, org_id: 'org-1' }, session: { user: { id: calls.me } } }) }));
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => '2026-11-12' }));
import { PaymentListPage } from './PaymentListPage';
import { PaymentListsIndex } from './PaymentListsIndex';

const Where = () => <output data-testid="where">{useLocation().pathname}</output>;
const show = (path: string) => render(
  <QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={[path]}><ToastProvider><Where /><Routes>
    <Route path="/finance/payment-lists" element={<PaymentListsIndex />} />
    <Route path="/finance/payment-lists/:id" element={<PaymentListPage />} />
  </Routes></ToastProvider></MemoryRouter></QueryClientProvider>,
);
const read = (over: object) => ({ data: undefined, isPending: false, isError: false, refetch: vi.fn(), ...over });
beforeEach(() => { calls.m = mutationSpies(); calls.lists = pages([indexRow()]); calls.one = read({}); calls.finance = true; calls.me = 'tono'; });

describe('all payment lists', () => {
  it('shows each list with its bills, its state and its amount', () => {
    calls.lists = pages([indexRow({ status: 'sent' }), indexRow({ id: 'list-2', title: '5 Nov', status: 'ready', line_count: 7, paid_count: 5, totals: [{ currency: 'IDR', amount: 100 }, { currency: 'USD', amount: 53 }] })]);
    show('/finance/payment-lists');
    const first = within(screen.getByText('12 Nov').closest('tr')!);
    expect(first.getByText('12 bills · Tono Wijaya')).toBeInTheDocument();
    expect(first.getByText('Waiting for a decision')).toBeInTheDocument();
    const second = within(screen.getByText('5 Nov').closest('tr')!);
    expect(second.getByText('5 of 7 paid')).toBeInTheDocument();
    expect(second.getByText('USD 53')).toBeInTheDocument();
  });

  it('names the person who made a list that nobody sent yet', () => {
    calls.lists = pages([indexRow({ sender_name: null, created_by_name: 'Rina Sari' })]);
    show('/finance/payment-lists');
    expect(screen.getByText('12 bills · Rina Sari')).toBeInTheDocument();
  });

  it('makes a list for one planned date and opens it', async () => {
    calls.m.create.mutateAsync.mockResolvedValue('list-9');
    show('/finance/payment-lists');
    await userEvent.click(screen.getByRole('button', { name: 'New list' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Create list' }));
    expect(calls.m.create.mutateAsync).toHaveBeenCalledWith({ title: expect.stringContaining('12 Nov'), plannedDate: '2026-11-12' });
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/finance/payment-lists/list-9'));
  });

  it('offers no new list outside Finance', () => {
    calls.finance = false;
    show('/finance/payment-lists');
    expect(screen.queryByRole('button', { name: 'New list' })).not.toBeInTheDocument();
  });

  it('offers the first list when there is none', () => {
    calls.lists = pages([]);
    show('/finance/payment-lists');
    expect(screen.getByText('No payment lists yet')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'New list' })).toHaveLength(1);
  });

  it('offers to try again after a failed read', () => {
    calls.lists = pages([], { data: undefined, isError: true });
    show('/finance/payment-lists');
    expect(screen.getByText('Payment lists could not be loaded')).toBeInTheDocument();
  });

  it('keeps the lists readable while payment requests are off, with the paused note and no action', () => {
    calls.lists = pages([indexRow({ status: 'done' })], { data: { pages: [{ rows: [indexRow({ status: 'done' })], next_cursor: null, paused: true }] } });
    show('/finance/payment-lists');
    expect(screen.getByText('12 Nov')).toBeInTheDocument();
    expect(screen.getByText('Payment requests are paused')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New list' })).not.toBeInTheDocument();
  });

  it('offers no first list while payment requests are off', () => {
    calls.lists = pages([], { data: { pages: [{ rows: [], next_cursor: null, paused: true }] } });
    show('/finance/payment-lists');
    expect(screen.getByText('No payment lists yet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New list' })).not.toBeInTheDocument();
  });
});

describe('one payment list', () => {
  const open = (d: ReturnType<typeof detail>) => { calls.one = read({ data: d }); show('/finance/payment-lists/list-1'); };

  it('names the holder and the next step of a draft', () => {
    open(detail('draft', [line(1)]));
    expect(screen.getByRole('heading', { level: 1, name: 'Payment list 12 Nov' })).toBeInTheDocument();
    expect(screen.getByTestId('record-holder-line')).toHaveTextContent('Held by Tono Wijaya, Finance. Next: send it to an Executive.');
  });

  it('tells the decider that the list waits for them', () => {
    calls.me = 'dewi';
    open(detail('sent', [line(1)], {}, { decider_id: 'dewi', decider_name: 'Dewi Lestari', sender_name: 'Tono Wijaya', sent_at: '2026-11-10T03:00:00Z' }));
    expect(screen.getByTestId('record-holder-line')).toHaveTextContent(/Waiting for you\. Proposed by Tono Wijaya, 10 Nov/);
  });

  it('names the job role of the decider to everyone else', () => {
    open(detail('sent', [line(1)], {}, { decider_id: 'dewi', decider_name: 'Dewi Lestari', decider_role: 'Executive', sender_name: 'Tono Wijaya', sent_at: '2026-11-10T03:00:00Z' }));
    expect(screen.getByTestId('record-holder-line')).toHaveTextContent(/Waiting for Dewi Lestari, Executive\./);
  });

  it('recalls a sent list after the person confirms it', async () => {
    const d = detail('sent', [line(1)], {}, { decider_id: 'dewi', decider_name: 'Dewi Lestari', sender_name: 'Tono Wijaya', sent_at: '2026-11-10T03:00:00Z' });
    open({ ...d, may: { ...d.may, decide: false, recall: true } });
    await userEvent.click(screen.getByRole('button', { name: 'List actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Recall the list' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Recall' }));
    expect(calls.m.recall.mutateAsync).toHaveBeenCalledWith('list-1');
  });

  it('offers no recall when the read says that it is not possible', async () => {
    open(detail('ready', [line(1, { decision: 'pay' })], {}, { decider_name: 'Dewi Lestari', decided_at: '2026-11-11T03:00:00Z' }));
    expect(screen.getByTestId('record-holder-line')).toHaveTextContent(/Held by Finance\. Decided by Dewi Lestari, 11 Nov/);
    await userEvent.click(screen.getByRole('button', { name: 'List actions' }));
    expect(screen.queryByRole('menuitem', { name: 'Recall the list' })).not.toBeInTheDocument();
  });

  it('shows a list and its history while payment requests are off, with the paused note and no action', async () => {
    const d = detail('ready', [line(1, { decision: 'pay' })], { paused: true, events: [{ id: 'e', kind: 'decided', line_id: null, at: '2026-11-11T03:00:00Z', actor_name: 'Dewi Lestari', comment: null, data: {} }] as never });
    open({ ...d, may: { ...d.may, pay: false } });
    expect(screen.getByText('Payment requests are paused')).toBeInTheDocument();
    expect(screen.getByTestId('list-line-l1')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Record payment/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'List actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'History' }));
    expect(await screen.findByText(/Dewi Lestari · 11 Nov/)).toBeInTheDocument();
  });

  it('answers a list that the person may not read with not found', () => {
    calls.one = read({ data: null });
    show('/finance/payment-lists/list-1');
    expect(screen.getByText('Payment list not found')).toBeInTheDocument();
  });
});
