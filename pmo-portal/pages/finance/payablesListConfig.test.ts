import { describe, expect, it } from 'vitest';
import type { TFunction } from 'i18next';
import type { FinancePosition } from '@/src/lib/finance/financePosition';
import { groupListBlockRows, queryListBlockRows, sortListBlockRows } from '@/src/lib/listBlock/listBlockConfig';
import { ageBandLabel, payablesListBlockConfig } from './payablesListConfig';

const t = ((key: string, fallback?: string) => fallback ?? key) as unknown as TFunction;

type PayableRow = FinancePosition['payables'][number];

const payable = (over: { id: string; supplier?: string; project?: string; ageDays?: number | null; amount?: number | null }): PayableRow => ({
  ageDays: over.ageDays ?? 10,
  amount: over.amount === undefined ? 100_00 : over.amount,
  procurement: {
    id: over.id,
    title: `Purchase ${over.id}`,
    code: over.id.toUpperCase(),
    currency: 'IDR',
    project_id: over.project ? 'p-1' : null,
    project: over.project ? { name: over.project, short_name: over.project } : null,
    vendor: over.supplier ? { name: over.supplier } : null,
  },
} as unknown as PayableRow);

const rows = [
  payable({ id: 'a', supplier: 'Northwind', project: 'Alpha', ageDays: 120, amount: 300_00 }),
  payable({ id: 'b', supplier: 'Garuda', project: 'Beta', ageDays: 20, amount: 100_00 }),
  payable({ id: 'c', supplier: undefined, project: undefined, ageDays: null, amount: null }),
];

const config = (over: Partial<Parameters<typeof payablesListBlockConfig>[0]> = {}) => payablesListBlockConfig({
  t,
  rows,
  overdueRows: [rows[0]],
  columns: [],
  search: '',
  overdueActive: false,
  loading: false,
  projectManagerName: (row) => (row.procurement.id === 'a' ? 'Sari' : ''),
  ...over,
});

describe('payables list config (floor)', () => {
  it('searches supplier, procurement, project and the project manager', () => {
    expect(queryListBlockRows(rows, config().search, 'garuda').map((row) => row.procurement.id)).toEqual(['b']);
    expect(queryListBlockRows(rows, config().search, 'sari').map((row) => row.procurement.id)).toEqual(['a']);
    expect(queryListBlockRows(rows, config().search, 'purchase c').map((row) => row.procurement.id)).toEqual(['c']);
  });

  it('keeps Overdue only as the one toggle, and never counts it while off', () => {
    expect(config().filters.map((filter) => filter.key)).toEqual(['overdue']);
    expect(config({ overdueActive: true }).filters[0].value).toBe('true');
    expect(config().filters[0].value).toBe('');
  });

  it('sorts by supplier, age and amount, unknown ages last', () => {
    const { sorts } = config();
    expect(sorts.map((sort) => sort.key)).toEqual(['supplier', 'procurement', 'project', 'age', 'amount']);
    expect(sortListBlockRows(rows, sorts, { key: 'age', dir: 'desc' }).map((row) => row.procurement.id)).toEqual(['a', 'b', 'c']);
    expect(sortListBlockRows(rows, sorts, { key: 'amount', dir: 'asc' }).map((row) => row.procurement.id)).toEqual(['b', 'a', 'c']);
  });

  it('groups by supplier and by the age band the page colours', () => {
    expect(groupListBlockRows(rows, config().groups, 'supplier').map((group) => group.key)).toEqual(['Northwind', 'Garuda', 'Supplier not recorded']);
    expect(groupListBlockRows(rows, config().groups, 'age').map((group) => group.key)).toEqual(['Over 90 days', 'Up to 30 days', 'Age unknown']);
    expect(ageBandLabel(45, t)).toBe('31 to 90 days');
  });

  it('exports the rows on screen and holds it while a read is pending', () => {
    expect(config().export?.entity).toBe('Payables');
    expect(config({ rows: [rows[0]] }).export?.rows.map((row) => row.procurement.id)).toEqual(['a']);
    expect(config({ loading: true }).export?.disabled).toBe(true);
  });

  it('states why import and a layout switch are absent', () => {
    expect(config().exceptions?.map((exception) => exception.control)).toEqual(['import', 'layout']);
  });
});
