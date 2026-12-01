import { describe, expect, it, vi } from 'vitest';
import type { TFunction } from 'i18next';
import type { SalesInvoiceRow } from '@/src/lib/db/revenue';
import { groupListBlockRows, sortListBlockRows } from '@/src/lib/listBlock/listBlockConfig';
import { salesInvoicesListBlockConfig } from './salesInvoicesListConfig';

const t = ((key: string, fallback?: string) => fallback ?? key) as unknown as TFunction;

const invoice = (over: Partial<SalesInvoiceRow> & { id: string }): SalesInvoiceRow => ({
  org_id: 'o', project_id: null, erp_project: null, customer_id: null, customer_name: null, si_number: null,
  reference_number: null, invoice_date: null, amount: null, currency: 'IDR', tax_treatment: 'exclusive',
  tax_amount: 0, erp_outstanding_amount: null, status: 'Unpaid', erp_docstatus: null, erp_modified: null,
  erp_amended_from: null, erp_cancelled_at: null, created_at: '2026-11-01T00:00:00Z', author_user_id: null,
  billing_kind: 'contract', ...over,
} as SalesInvoiceRow);

const rows = [
  invoice({ id: 'i1', si_number: 'INV-2', customer_name: 'Northwind', amount: 200, erp_outstanding_amount: 200, invoice_date: '2026-11-10' }),
  invoice({ id: 'i2', si_number: 'INV-1', customer_name: 'Garuda', amount: 100, erp_outstanding_amount: 100, invoice_date: '2026-11-02' }),
  invoice({ id: 'i3', si_number: null, customer_name: null, amount: null, project_id: 'p-1' }),
];

const labels: Record<string, string> = { 'p-1': 'Northwind ERP' };
const config = (over: Partial<Parameters<typeof salesInvoicesListBlockConfig>[0]> = {}) => salesInvoicesListBlockConfig({
  t,
  statusFilters: ['All', 'Draft', 'Submitted', 'Unpaid', 'PartlyPaid', 'Paid', 'Cancelled'],
  statusFilter: 'All',
  groupMode: 'none',
  search: '',
  rows,
  columns: [],
  exportColumns: [],
  customerId: null,
  customerLabel: null,
  projectId: null,
  projectLabel: null,
  overdueActive: false,
  organizationToday: '2026-12-01',
  projectLabelOf: (inv) => (inv.project_id ? labels[inv.project_id] ?? null : null),
  groupSummary: vi.fn(() => null),
  ...over,
});

describe('sales invoices list config (floor)', () => {
  it('keeps the status segment for the revenue mode the org is in', () => {
    const status = config().filters.find((filter) => filter.key === 'status');
    expect(status?.options?.map((option) => option.value)).toEqual(['All', 'Draft', 'Submitted', 'Unpaid', 'PartlyPaid', 'Paid', 'Cancelled']);
    const native = config({ statusFilters: ['All', 'Draft', 'Unpaid', 'PartlyPaid', 'Paid', 'Cancelled'] }).filters.find((filter) => filter.key === 'status');
    expect(native?.options?.map((option) => option.value)).not.toContain('Submitted');
  });

  it('keeps Overdue only as a toggle and the client/project drills as context filters', () => {
    const withDrills = config({ overdueActive: true, customerId: 'co-1', customerLabel: 'Northwind', projectId: 'p-1', projectLabel: 'Northwind ERP' });
    expect(withDrills.filters.find((filter) => filter.key === 'overdue')?.value).toBe('true');
    const customer = withDrills.filters.find((filter) => filter.key === 'customer');
    expect(customer?.value).toBe('co-1');
    expect(customer?.pinnedByContext).toBe(true);
    expect(customer?.options).toEqual([{ value: 'co-1', label: 'Northwind' }]);
    expect(withDrills.filters.find((filter) => filter.key === 'project')?.pinnedByContext).toBe(true);
  });

  it('keeps the three groupings, with the open balance beside each heading', () => {
    const { groups } = config();
    expect(groups.map((group) => group.value)).toEqual(['none', 'client', 'project']);
    expect(groups.filter((group) => group.active).map((group) => group.value)).toEqual(['none']);
    expect(config({ groupMode: 'project' }).groups.filter((group) => group.active).map((group) => group.value)).toEqual(['project']);
    expect(groupListBlockRows(rows, groups, 'client').map((group) => group.key)).toEqual(['Northwind', 'Garuda', 'Client not recorded']);
    expect(groupListBlockRows(rows, groups, 'project').map((group) => group.key)).toEqual(['Unassigned project', 'Northwind ERP']);
    expect(groups[1].summary).toBeTypeOf('function');
  });

  it('sorts by number, date, customer, status, amount and outstanding', () => {
    const { sorts } = config();
    expect(sorts.map((sort) => sort.key)).toEqual(['number', 'customer', 'project', 'date', 'status', 'amount', 'outstanding']);
    expect(sortListBlockRows(rows, sorts, { key: 'date', dir: 'desc' }).map((row) => row.id)).toEqual(['i1', 'i2', 'i3']);
    expect(sortListBlockRows(rows, sorts, { key: 'outstanding', dir: 'asc' }).map((row) => row.id)).toEqual(['i2', 'i1', 'i3']);
  });

  it('exports the rows on screen, and holds the file while overdue has no business day', () => {
    expect(config().export?.entity).toBe('Sales Invoices');
    expect(config().export?.rows.map((row) => row.id)).toEqual(['i1', 'i2', 'i3']);
    expect(config({ overdueActive: true, organizationToday: null }).export?.disabled).toBe(true);
    expect(config({ overdueActive: false, organizationToday: null }).export?.disabled).toBe(false);
  });

  it('states why import and a layout switch are absent', () => {
    expect(config().exceptions?.map((exception) => exception.control)).toEqual(['import', 'layout']);
  });
});
