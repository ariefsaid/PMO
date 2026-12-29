import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { FinanceI18nTestProvider } from '@/test/financeI18nTestProvider';

const state = vi.hoisted(() => ({ value: {} as Record<string, unknown>, args: [] as unknown[] }));
vi.mock('@/src/hooks/useBudgetSpendingRecords', () => ({ useBudgetSpendingRecords: (...args: unknown[]) => { state.args = args; return state.value; } }));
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
beforeEach(() => { refetch.mockClear(); set({}); });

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
