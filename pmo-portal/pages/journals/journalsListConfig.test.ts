import { describe, expect, it } from 'vitest';
import type { TFunction } from 'i18next';
import type { JournalListRow } from '@/src/lib/db/journals';
import { groupListBlockRows, queryListBlockRows, sortListBlockRows } from '@/src/lib/listBlock/listBlockConfig';
import { journalsListBlockConfig } from './journalsListConfig';

const t = ((key: string, fallback?: string) => fallback ?? key) as unknown as TFunction;

const journal = (over: Partial<JournalListRow> & { id: string }): JournalListRow => ({
  origin: 'pmo', kind: 'fee', date: '2026-11-10', memo: null, status: 'draft', ledger_name: null, total: '0.00',
  ...over,
} as JournalListRow);

const rows = [
  journal({ id: 'j1', kind: 'fee', memo: 'Bank fee November', total: '25000.00', status: 'submitted', date: '2026-11-10' }),
  journal({ id: 'j2', kind: 'payroll', memo: 'Payroll run', total: '900000.00', status: 'draft', date: '2026-11-05' }),
  journal({ id: 'j3', origin: 'outside-pmo', kind: null, ledger_name: 'ODOO-4711', total: '1000.00', status: 'posted', date: '2026-11-01' }),
];

const config = (over: Partial<Parameters<typeof journalsListBlockConfig>[0]> = {}) => journalsListBlockConfig({
  t,
  rows,
  columns: [],
  from: '2026-11-01',
  to: '2026-11-30',
  search: '',
  ...over,
});

describe('journals list config (floor)', () => {
  it('keeps the from/to date range as the read the list is made for', () => {
    const period = config().filters[0];
    expect(period.kind).toBe('dateRange');
    expect(period.value).toBe('2026-11-01..2026-11-30');
    expect(period.server).toBe(true);
  });

  it('searches memo, ledger reference and kind label', () => {
    expect(queryListBlockRows(rows, config().search, 'payroll').map((row) => row.id)).toEqual(['j2']);
    expect(queryListBlockRows(rows, config().search, 'odoo-4711').map((row) => row.id)).toEqual(['j3']);
    expect(queryListBlockRows(rows, config().search, 'bank fee').map((row) => row.id)).toEqual(['j1']);
  });

  it('sorts by memo, date, kind, ledger, total and status', () => {
    const { sorts } = config();
    expect(sorts.map((sort) => sort.key)).toEqual(['memo', 'date', 'kind', 'ledger', 'total', 'status']);
    expect(sortListBlockRows(rows, sorts, { key: 'date', dir: 'asc' }).map((row) => row.id)).toEqual(['j3', 'j2', 'j1']);
    expect(sortListBlockRows(rows, sorts, { key: 'total', dir: 'desc' }).map((row) => row.id)).toEqual(['j2', 'j1', 'j3']);
  });

  it('groups by kind (outside-PMO entries named as such) and by status', () => {
    const { groups } = config();
    expect(groupListBlockRows(rows, groups, 'kind').map((group) => group.key)).toEqual(['Fees', 'Payroll', 'Outside PMO']);
    expect(groupListBlockRows(rows, groups, 'status').map((group) => group.key)).toEqual(['submitted', 'draft', 'posted']);
  });

  it('exports the rows on screen with the table’s own columns, and states why import is absent', () => {
    expect(config().export?.entity).toBe('Journals');
    expect(config().export?.rows.map((row) => row.id)).toEqual(['j1', 'j2', 'j3']);
    expect(config().exceptions?.map((exception) => exception.control)).toEqual(['import', 'layout']);
  });
});
