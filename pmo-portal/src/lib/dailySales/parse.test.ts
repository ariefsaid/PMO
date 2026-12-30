import { describe, it, expect } from 'vitest';
import { parseDailySalesPage, parseDailySalesTotals } from './parse';
import { SAMPLE_PAGE_MIXED, SAMPLE_PAGE_NONE, SAMPLE_PAGE_SOME, SAMPLE_TOTALS_MIXED, SAMPLE_TOTALS_NONE } from './sampleAnswers';

/** The answers come as one jsonb value each. A malformed one throws, so a screen or a file is never built from a guess. */
describe('daily sales answers', () => {
  it('accepts the sample answers of every money form', () => {
    for (const page of [SAMPLE_PAGE_SOME, SAMPLE_PAGE_MIXED, SAMPLE_PAGE_NONE]) expect(parseDailySalesPage(JSON.parse(JSON.stringify(page)))).toEqual(page);
    for (const totals of [SAMPLE_TOTALS_MIXED, SAMPLE_TOTALS_NONE]) expect(parseDailySalesTotals(JSON.parse(JSON.stringify(totals)))).toEqual(totals);
  });

  it('keeps a hidden row free of money keys, and a no-money row too (INV-4)', () => {
    const hidden = SAMPLE_PAGE_MIXED.rows.find((r) => r.money_hidden)!;
    for (const key of ['rate', 'revenue', 'no_rate', 'stage_weight_pct']) expect(hidden).not.toHaveProperty(key);
    for (const row of SAMPLE_PAGE_NONE.rows) for (const key of ['money_hidden', 'rate', 'revenue', 'no_rate', 'stage_weight_pct']) expect(row).not.toHaveProperty(key);
  });

  it('refuses a row whose money form is not one of the three (contract.ts)', () => {
    const ok = SAMPLE_PAGE_SOME.rows[0];
    const page = (row: unknown) => ({ ...SAMPLE_PAGE_SOME, rows: [row] });
    // Form 3 with a key missing, or with no currency, or with a stripped null.
    const { currency: _c, ...noCurrency } = ok;
    const { revenue: _r, ...noRevenue } = ok;
    expect(() => parseDailySalesPage(page(noCurrency))).toThrow(/money form/);
    expect(() => parseDailySalesPage(page(noRevenue))).toThrow(/money form/);
    // Form 2 that carries money.
    expect(() => parseDailySalesPage(page({ ...SAMPLE_PAGE_MIXED.rows[1], revenue: 5 }))).toThrow(/money form/);
    // Form 1 and form 2 as the contract says pass, each under its own money access.
    expect(() => parseDailySalesPage({ ...SAMPLE_PAGE_NONE, rows: [SAMPLE_PAGE_NONE.rows[0]] })).not.toThrow();
    expect(() => parseDailySalesPage(page(SAMPLE_PAGE_MIXED.rows[1]))).not.toThrow();
  });

  it('refuses money_access none with a money key on any row, and some with a row in form 1', () => {
    expect(() => parseDailySalesPage({ ...SAMPLE_PAGE_NONE, rows: [SAMPLE_PAGE_NONE.rows[0], { ...SAMPLE_PAGE_NONE.rows[1], rate: null, revenue: 5, no_rate: false, stage_weight_pct: null, currency: 'IDR' }] })).toThrow(/money_access is none/);
    expect(() => parseDailySalesPage({ ...SAMPLE_PAGE_NONE, rows: [{ ...SAMPLE_PAGE_NONE.rows[0], money_hidden: true }] })).toThrow(/money_access is none/);
    expect(() => parseDailySalesPage({ ...SAMPLE_PAGE_SOME, rows: [SAMPLE_PAGE_SOME.rows[0], SAMPLE_PAGE_NONE.rows[0]] })).toThrow(/money_access is some/);
  });

  it('the money table of the contract holds in every sample row (rate before the weight, revenue authoritative)', () => {
    for (const row of [...SAMPLE_PAGE_SOME.rows, ...SAMPLE_PAGE_MIXED.rows].filter((r) => !r.money_hidden)) {
      expect(typeof row.currency).toBe('string');
      if (row.stage_weight_pct != null) { expect(row.stage_weight_pct).toBeGreaterThan(0); expect(row.stage_weight_pct).toBeLessThanOrEqual(100); }
      const lined = row.line_id !== null;
      const quantity = row.quantity ?? 0;
      const item = row.contract_item_name !== null;
      if (!lined) expect([row.rate, row.revenue, row.no_rate]).toEqual([null, null, false]);
      else if (quantity === 0) expect([row.rate, row.revenue, row.no_rate]).toEqual([null, 0, false]);
      else if (!item) expect([row.rate, row.revenue, row.no_rate]).toEqual([null, null, false]);
      else if (row.no_rate) expect([row.rate, row.revenue]).toEqual([null, null]);
      else { expect(row.rate).not.toBeNull(); expect(row.revenue).not.toBeNull(); }
    }
  });

  it('every day amount counts every readable row of its state, and the days are newest first', () => {
    const days = SAMPLE_PAGE_SOME.days;
    expect([...days].sort((a, b) => b.work_date.localeCompare(a.work_date))).toEqual(days);
    for (const day of days) {
      const rows = SAMPLE_PAGE_SOME.rows.filter((r) => r.work_date === day.work_date);
      expect(day.validated?.[0].lines).toBe(rows.filter((r) => r.status === 'validated').length);
      expect(day.in_process?.[0].lines).toBe(rows.filter((r) => r.status !== 'validated').length);
    }
  });

  it('refuses an answer that is not an object, has no rows, or has a row without its report', () => {
    expect(() => parseDailySalesPage(null)).toThrow(/malformed/);
    expect(() => parseDailySalesPage({ rows: 'x', lines_all: 1 })).toThrow(/rows/);
    const wrap = (rows: unknown[]) => ({ money_access: 'some', project_count: 1, columns: [], rows, lines_all: 1, days: [], next_cursor: null });
    expect(() => parseDailySalesPage(wrap([{ work_date: '2026-10-01' }]))).toThrow(/row/);
    expect(() => parseDailySalesPage({ ...wrap([]), money_access: undefined })).toThrow(/money_access/);
    expect(() => parseDailySalesPage({ ...wrap([]), columns: undefined })).toThrow(/columns/);
    expect(() => parseDailySalesPage({ rows: [], lines_all: 'many' })).toThrow(/lines_all/);
    expect(() => parseDailySalesTotals({ money_access: 'all' })).toThrow(/money_access/);
  });
});
