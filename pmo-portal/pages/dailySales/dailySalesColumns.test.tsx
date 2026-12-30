import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';
import type { TFunction } from 'i18next';
import { buildExportRows } from '@/src/lib/export';
import { dailySalesColumns, exportColumnsOf } from './dailySalesColumns';
import { RateCell, RevenueCell } from './dailySalesCells';
import { SAMPLE_COLUMNS, SAMPLE_PAGE_MIXED, SAMPLE_PAGE_NONE, SAMPLE_PAGE_SOME } from '@/src/lib/dailySales/sampleAnswers';
import { i18nFor } from './dailySales.test-helpers';

const t = i18nFor('en').getFixedT('en', 'dailySales') as unknown as TFunction;
const options = { moneyAccess: 'some' as const, showProject: false, showDate: false, definitions: SAMPLE_COLUMNS };

describe('daily sales file (REQ-34, REQ-36, INV-4)', () => {
  it('REQ-36 puts the date first on every row, then the columns on screen in screen order', () => {
    const columns = dailySalesColumns(t, options);
    const file = buildExportRows(SAMPLE_PAGE_SOME.rows, exportColumnsOf(columns, new Set(), t));
    expect(file.header[0]).toBe('Date');
    expect(file.body.every((row) => /^\d{4}-\d{2}-\d{2}$/.test(String(row[0])))).toBe(true);
    expect(file.header.slice(1, 4)).toEqual(['Contract item', 'Item code', 'Stage']);
  });

  it('REQ-36 leaves out a column the person hid, and keeps one the person chose', () => {
    const columns = dailySalesColumns(t, options);
    const file = buildExportRows(SAMPLE_PAGE_SOME.rows, exportColumnsOf(columns, new Set(['rate', 'foreman']), t));
    expect(file.header).not.toContain('Rate');
    expect(file.header).not.toContain('Foreman');
    expect(file.header).toContain('Revenue');
    expect(file.header).toContain('Weld diameter (inch)');
  });

  it('REQ-38 writes the own times and the note of a report without lines in the file', () => {
    const columns = dailySalesColumns(t, options);
    const file = buildExportRows(SAMPLE_PAGE_SOME.rows, exportColumnsOf(columns, new Set(['times']), t));
    const item = file.header.indexOf('Contract item');
    expect(file.body.map((row) => String(row[item]))).toContain('Report without lines · 07:00–11:00 · Hujan lebat');
  });

  it('keeps numbers numbers, and writes 0 as 0, a no-rate line as "No rate" and a dash as a dash', () => {
    const columns = dailySalesColumns(t, options);
    const file = buildExportRows(SAMPLE_PAGE_SOME.rows, exportColumnsOf(columns, new Set(), t));
    const rate = file.header.indexOf('Rate');
    const revenue = file.header.indexOf('Revenue');
    const byItem = (name: string) => file.body[SAMPLE_PAGE_SOME.rows.findIndex((r) => r.contract_item_name === name || r.description === name)];
    expect(byItem('Fabrikasi pipa baja')[revenue]).toBe(25_500_000);
    expect(byItem('Fabrikasi pipa baja')[rate]).toBe(1_250_000);
    expect(byItem('Bantu bongkar material')[revenue]).toBe(0);
    expect(byItem('Uji tekan jalur 2')[rate]).toBe('No rate');
    expect(byItem('Uji tekan jalur 2')[revenue]).toBe('—');
  });

  it('INV-4 writes "Not shown" in every money cell of another project, and no money cell is empty', () => {
    const columns = dailySalesColumns(t, { ...options, showProject: true });
    const file = buildExportRows(SAMPLE_PAGE_MIXED.rows, exportColumnsOf(columns, new Set(), t));
    const money = [file.header.indexOf('Rate'), file.header.indexOf('Revenue')];
    SAMPLE_PAGE_MIXED.rows.forEach((row, i) => {
      for (const column of money) {
        const value = file.body[i][column];
        expect(value).not.toBe('');
        if (row.money_hidden) expect(value).toBe('Not shown');
        else expect(typeof value === 'number' || typeof value === 'string').toBe(true);
      }
    });
    // A hidden cell is text, so a spreadsheet sum counts only the managed lines. The file has no total row.
    expect(file.body).toHaveLength(SAMPLE_PAGE_MIXED.rows.length);
  });

  it('REQ-35 writes the work order beside the project while the project column shows', () => {
    const columns = dailySalesColumns(t, { ...options, showProject: true });
    const file = buildExportRows(SAMPLE_PAGE_MIXED.rows, exportColumnsOf(columns, new Set(), t));
    expect(file.header).toContain('Project');
    expect(file.header).toContain('Work order');
    expect(file.header.indexOf('Work order')).toBe(file.header.indexOf('Project') + 1);
  });

  it('INV-4 a person who sees no money has no money column on screen or in the file', () => {
    const columns = dailySalesColumns(t, { ...options, moneyAccess: 'none' });
    const file = buildExportRows(SAMPLE_PAGE_NONE.rows, exportColumnsOf(columns, new Set(), t));
    expect(file.header).not.toContain('Rate');
    expect(file.header).not.toContain('Revenue');
    expect(columns.map((c) => c.key)).not.toContain('rate');
    expect(file.body.flat().some((cell) => /IDR|No rate|Not shown/.test(String(cell)))).toBe(false);
  });

  it('REQ-26 has no cost column anywhere', () => {
    const keys = dailySalesColumns(t, options).map((c) => c.key);
    expect(keys.filter((k) => /cost|margin|profit/i.test(k))).toEqual([]);
  });

  it('writes a report without lines as one row with its note, and a removed line with quantity 0', () => {
    const lineless = SAMPLE_PAGE_SOME.rows.find((r) => r.line_id === null)!;
    const columns = dailySalesColumns(t, options);
    const file = buildExportRows([lineless, { ...SAMPLE_PAGE_SOME.rows[0], quantity: 0, removed: true }], exportColumnsOf(columns, new Set(), t));
    expect(file.body[0][file.header.indexOf('Contract item')]).toBe('Report without lines · 07:00–11:00 · Hujan lebat');
    expect(file.body[1][file.header.indexOf('Quantity')]).toBe(0);
  });
});

describe('rate and revenue of a line (contract rule)', () => {
  const rows = SAMPLE_PAGE_SOME.rows;
  const withoutItem = rows.find((r) => r.description === 'Pasang klem tambahan jalur 3')!;
  const withoutQuantity = rows.find((r) => r.description === 'Bantu bongkar material')!;
  const lineless = rows.find((r) => r.line_id === null)!;

  it('the samples follow the rule: no item with a quantity is null and null, no quantity is null and 0, no lines is null and null', () => {
    expect(withoutItem).toMatchObject({ rate: null, revenue: null });
    expect(withoutItem.quantity).toBe(12);
    expect(withoutQuantity).toMatchObject({ quantity: null, rate: null, revenue: 0 });
    expect(lineless).toMatchObject({ rate: null, revenue: null });
  });

  it('draws a dash for a line with a quantity and no item, "IDR 0" for a line without a quantity, and a dash for no lines', () => {
    const cells = (row: typeof withoutItem) => {
      const { container } = render(<div><span data-testid="rate"><RateCell row={row} t={t} /></span><span data-testid="revenue"><RevenueCell row={row} t={t} /></span></div>);
      const text = [screen.getAllByTestId('rate').at(-1)!.textContent, screen.getAllByTestId('revenue').at(-1)!.textContent].map((x) => (x ?? '').replace(/\s/g, ' '));
      container.remove();
      return text;
    };
    expect(cells(withoutItem)).toEqual(['—', '—']);
    expect(cells(withoutQuantity)).toEqual(['—', 'IDR 0']);
    expect(cells(lineless)).toEqual(['—', '—']);
  });

  it('writes the same in the file: a dash twice, then a dash and the number 0, then a dash twice', () => {
    const file = buildExportRows([withoutItem, withoutQuantity, lineless], exportColumnsOf(dailySalesColumns(t, options), new Set(), t));
    const rate = file.header.indexOf('Rate');
    const revenue = file.header.indexOf('Revenue');
    expect(file.body.map((row) => [row[rate], row[revenue]])).toEqual([['—', '—'], ['—', 0], ['—', '—']]);
  });
});
