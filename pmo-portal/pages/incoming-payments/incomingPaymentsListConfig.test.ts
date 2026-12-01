import { describe, expect, it } from 'vitest';
import type { TFunction } from 'i18next';
import type { IncomingPaymentRow } from '@/src/lib/db/revenue';
import { countActiveListBlockFilters, clearListBlockFilters, groupListBlockRows, queryListBlockRows, sortListBlockRows } from '@/src/lib/listBlock/listBlockConfig';
import { incomingPaymentsListBlockConfig } from './incomingPaymentsListConfig';

const t = ((key: string, fallback?: string) => fallback ?? key) as unknown as TFunction;

const payment = (over: Partial<IncomingPaymentRow> & { id: string }): IncomingPaymentRow => ({
  org_id: 'o', customer_id: null, customer_name: null, sales_invoice_id: null, ip_number: null,
  reference_number: null, date: null, amount: null, currency: 'IDR', status: 'Paid',
  erp_docstatus: null, erp_modified: null, erp_amended_from: null, erp_cancelled_at: null,
  created_at: '2026-11-01T00:00:00Z', ...over,
} as IncomingPaymentRow);

const rows = [
  payment({ id: 'r1', ip_number: 'PAY-2', pmo_number: null, customer_name: 'Northwind', date: '2026-11-10', amount: 200, received_amount: 198 }),
  payment({ id: 'r2', ip_number: 'PAY-1', customer_name: 'Garuda', date: '2026-11-02', amount: 100 }),
];

const config = (over: Partial<Parameters<typeof incomingPaymentsListBlockConfig>[0]> = {}) => incomingPaymentsListBlockConfig({
  t,
  statusFilters: ['All', 'Scheduled', 'Paid', 'Received', 'Cancelled'],
  statusFilter: 'All',
  search: '',
  rows,
  columns: [],
  exportColumns: [],
  receiptNumber: (p) => p.ip_number ?? p.pmo_number ?? null,
  displayStatus: (p) => (p.cancelled_at ? 'Cancelled' : p.status === 'Paid' ? 'Paid' : 'Scheduled'),
  periodWindow: false,
  unappliedOnly: false,
  ...over,
});

describe('incoming payments list config (floor)', () => {
  it('keeps the status segment, including Cancelled when the read holds one', () => {
    const status = config().filters.find((filter) => filter.key === 'status');
    expect(status?.options?.map((option) => option.value)).toEqual(['All', 'Scheduled', 'Paid', 'Received', 'Cancelled']);
  });

  it('keeps a dashboard month window and the unapplied drill as context, not as choices', () => {
    const drilled = config({ periodWindow: true, unappliedOnly: true });
    const period = drilled.filters.find((filter) => filter.key === 'period');
    expect(period?.pinnedByContext).toBe(true);
    expect(period?.value).not.toBe('');
    expect(drilled.filters.find((filter) => filter.key === 'unapplied')?.value).toBe('true');
    // Only a real choice counts, and clearing keeps the drills the person arrived with.
    expect(countActiveListBlockFilters(drilled.filters)).toBe(0);
    expect(clearListBlockFilters(drilled.filters).find((filter) => filter.key === 'unapplied')?.value).toBe('true');
  });

  it('searches the receipt number and the customer name in the loaded rows', () => {
    expect(queryListBlockRows(rows, config().search, 'pay-1').map((row) => row.id)).toEqual(['r2']);
    expect(queryListBlockRows(rows, config().search, 'northwind').map((row) => row.id)).toEqual(['r1']);
  });

  it('sorts by number, customer, date, received amount and status', () => {
    const { sorts } = config();
    expect(sorts.map((sort) => sort.key)).toEqual(['number', 'customer', 'date', 'amount', 'status']);
    expect(sortListBlockRows(rows, sorts, { key: 'date', dir: 'asc' }).map((row) => row.id)).toEqual(['r2', 'r1']);
    expect(sortListBlockRows(rows, sorts, { key: 'amount', dir: 'asc' }).map((row) => row.id)).toEqual(['r2', 'r1']);
  });

  it('groups by client and by status', () => {
    expect(groupListBlockRows(rows, config().groups, 'customer').map((group) => group.key)).toEqual(['Northwind', 'Garuda']);
    expect(groupListBlockRows(rows, config().groups, 'status').map((group) => group.key)).toEqual(['Paid']);
  });

  it('exports the rows on screen, and states why import and a layout switch are absent', () => {
    expect(config().export?.entity).toBe('Incoming Payments');
    expect(config().export?.rows.map((row) => row.id)).toEqual(['r1', 'r2']);
    expect(config().exceptions?.map((exception) => exception.control)).toEqual(['import', 'layout']);
  });
});
