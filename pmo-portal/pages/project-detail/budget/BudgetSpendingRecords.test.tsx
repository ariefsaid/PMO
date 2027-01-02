import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { formatDay } from '@/src/lib/format';
import { FinanceI18nTestProvider } from '@/test/financeI18nTestProvider';

const state = vi.hoisted(() => ({ value: {} as Record<string, unknown>, args: [] as unknown[] }));
vi.mock('@/src/hooks/useBudgetSpendingRecords', () => ({ useBudgetSpendingRecords: (...args: unknown[]) => { state.args = args; return state.value; } }));
const auth = vi.hoisted(() => ({ manage: true }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => auth.manage }));
import { BudgetSpendingRecords } from './BudgetSpendingRecords';

const record = (n = 1, amount = 1250) => ({
  key: `claim:${n}`, kind: 'claim', name: `Fender bolts ${n}`, party: 'Sam Reed', date: null, amount, currency: 'EUR', href: `/expenses/${n}`,
});
const refetch = vi.fn();
const set = (over: Record<string, unknown>) => { state.value = { records: [], time: [], isPending: false, isError: false, refetch, ...over }; };
const show = (over: Record<string, unknown> = {}) => render(
  <MemoryRouter><FinanceI18nTestProvider>
    <BudgetSpendingRecords projectId="p1" category="Materials" ledgerBasis="pmo" spent={1250} currency="EUR" {...over} />
  </FinanceI18nTestProvider></MemoryRouter>,
);
beforeEach(() => { refetch.mockClear(); auth.manage = true; set({}); });

it('links each record with its kind and amount, and adds no note when they explain all of Spent', () => {
  set({ records: [record()] });
  show();
  expect(screen.getByRole('link', { name: 'Fender bolts 1' })).toHaveAttribute('href', '/expenses/1');
  expect(screen.getByText('Expense claim · Sam Reed')).toBeInTheDocument();
  expect(screen.getByText('€1,250')).toBeInTheDocument();
  expect(screen.queryByText(/of Spent has no record/)).not.toBeInTheDocument();
});

it('says in one line how much of Spent has no record', () => {
  set({ records: [record()] });
  show({ spent: 1300 });
  expect(screen.getByText('€50 of Spent has no record you can open here, such as an equipment charge.')).toBeInTheDocument();
});

it('on an accounting ledger says that the ledger holds amounts without a record', () => {
  set({ records: [record()] });
  show({ ledgerBasis: 'erp', spent: 9 });
  expect(state.args).toEqual(['p1', 'Materials', false]);
  expect(screen.getByText(/The ledger can hold amounts with no record here/)).toBeInTheDocument();
});

it('keeps time cost apart from Spent', () => {
  set({ records: [record()], time: [{ ...record(9, 80), kind: 'time', name: 'WO-1 · Quay', href: '/work-orders/w1' }] });
  show();
  expect(screen.getByRole('link', { name: 'WO-1 · Quay' })).toHaveAttribute('href', '/work-orders/w1');
  expect(screen.getByText('Time cost comes from recorded hours. It is not added to Spent.')).toBeInTheDocument();
});

it('shows a long list in two steps and offers a retry when a read fails', async () => {
  set({ records: Array.from({ length: 30 }, (_, i) => record(i + 1, 1)) });
  const { unmount } = show({ spent: 30 });
  expect(screen.getAllByRole('link')).toHaveLength(25);
  await userEvent.click(screen.getByRole('button', { name: 'Show all records' }));
  expect(screen.getAllByRole('link')).toHaveLength(30);
  unmount();
  set({ isError: true });
  show();
  await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(refetch).toHaveBeenCalled();
});

describe('labour in project cost', () => {
  const labour = {
    from: '2026-10-01', unknown: false, unpricedHours: 12, amount: 900, currency: 'EUR', earlier: { hours: 310, unpricedHours: 0, amount: '295.00', currency: 'EUR' },
    orders: [{ id: 'w1', name: 'WO-1 · Quay', href: '/work-orders/w1', amount: 700 }, { id: null, name: null, href: null, amount: 200 }],
  };
  const labor = (over: Record<string, unknown> = {}, props: Record<string, unknown> = {}) => { set({ records: [record(1, 350)], labour: { ...labour, ...over } }); return show({ category: 'Labor', spent: 1250, ...props }); };

  it('shows the approved hours by work order and "No work order", then the paid records, then the earlier labour outside Spent', () => {
    labor();
    const panel = screen.getByTestId('budget-spending-records');
    const text = panel.textContent ?? '';
    const order = [`Approved hours, since ${formatDay('2026-10-01')}`, 'Hours times rate. Not the salary that was paid.', 'WO-1 · Quay', 'No work order', 'Fender bolts 1', `Labour before ${formatDay('2026-10-01')}`, '310 hours. Not counted in project cost.'];
    expect(order.map((part) => text.indexOf(part))).toEqual([...order.map((part) => text.indexOf(part))].sort((a, b) => a - b));
    for (const part of order) expect(text).toContain(part);
    expect(screen.getByRole('link', { name: 'WO-1 · Quay' })).toHaveAttribute('href', '/work-orders/w1');
    expect(screen.getByTestId('budget-labour-total')).toHaveTextContent('€900');
    // 900 of labour and 350 of paid records are all of Spent, so no line says that a part has no record.
    expect(text).not.toMatch(/of Spent|do not add up|not added to Spent/);
  });
  it('gives Admin and Finance a link to the people without a rate, and another reader the person who fills it in', () => {
    const { unmount } = labor();
    expect(screen.getByText(/12 hours have no rate yet/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See the people without a rate' })).toHaveAttribute('href', '/administration/labour-cost?view=unpriced');
    unmount();
    auth.manage = false;
    labor();
    expect(screen.queryByRole('link', { name: 'See the people without a rate' })).not.toBeInTheDocument();
    expect(screen.getByText('12 hours have no rate yet. Finance fills in the rate.')).toBeInTheDocument();
  });
  it('draws no line for hours without a rate or for earlier labour when there is none', () => {
    labor({ unpricedHours: 0, earlier: null });
    expect(screen.queryByText(/no rate yet/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Labour before/)).not.toBeInTheDocument();
  });
  it('says that the amount is unknown when the project has another currency than the rates', () => {
    labor({ unknown: true, currency: 'IDR' }, { spent: 350 });
    expect(screen.getByTestId('budget-labour-total')).toHaveTextContent('Unknown');
    expect(screen.getByText('Rates are in IDR, project in EUR. Labour is not added.')).toBeInTheDocument();
    expect(screen.queryByText('No work order')).not.toBeInTheDocument();
  });
  it('never shows a part of the cost as the cost when the labour could not be read', async () => {
    set({ isError: true, labour: { ...labour, orders: [], amount: 0 } });
    show({ category: 'Labor' });
    expect(screen.getByText('Project cost could not be loaded')).toBeInTheDocument();
    expect(screen.getByText('Labour is not read yet, so the amount is not shown.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(refetch).toHaveBeenCalled();
  });
});
