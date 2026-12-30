import { describe, expect, it } from 'vitest';
import { dsrLineAmountCents, dsrReportRevenue } from '../dsrRevenue';

describe('daily site report revenue (FR-DSR-010, NFR-DSR-003)', () => {
  it('AC-DSR-003 quantity 10 at a rate of 5 is exactly 50.00', () => {
    expect(dsrLineAmountCents('10', '5')).toBe(5000n);
    expect(dsrReportRevenue([{ quantity: 10, rate: 5 }]).total).toBe('50.00');
  });

  it('AC-DSR-003 three lines of 0.1 x 3 total 0.90 with no float error', () => {
    const r = dsrReportRevenue([
      { quantity: 0.1, rate: 3 },
      { quantity: '0.1', rate: '3' },
      { quantity: 0.1, rate: 3 },
    ]);
    expect(r.total).toBe('0.90');
    expect(r.totalCents).toBe(90n);
  });

  it('rounds each line half-up to cents once, as the database does', () => {
    expect(dsrLineAmountCents('0.125', '1')).toBe(13n);
    expect(dsrLineAmountCents('0.333', '4')).toBe(133n);
    // a sub-stage rate carries more decimals: 80% of 5.55 = 4.44
    expect(dsrLineAmountCents('1.5', '4.44')).toBe(666n);
    expect(dsrLineAmountCents('3', '1.23456789')).toBe(370n);
  });

  it('AC-DSR-004 a line with no rate shows no amount, counts as unrated and adds 0', () => {
    const r = dsrReportRevenue([
      { quantity: 10, rate: 5 },
      { quantity: 2, rate: null },
    ]);
    expect(r.lines[1]).toEqual({ amountCents: null, amount: null, unrated: true });
    expect(r.unratedCount).toBe(1);
    expect(r.total).toBe('50.00');
  });

  it('refuses a malformed number instead of guessing', () => {
    expect(dsrLineAmountCents('1e3', '1')).toBeNull();
    expect(dsrLineAmountCents('abc', '1')).toBeNull();
    expect(dsrReportRevenue([{ quantity: 'x', rate: 1 }]).unratedCount).toBe(1);
  });

  it('an empty report totals 0.00', () => {
    expect(dsrReportRevenue([])).toEqual({ lines: [], totalCents: 0n, total: '0.00', unratedCount: 0 });
  });
});

/** #2748: what the revenue parser accepts, refuses and shows, pinned before it moved to the one decimal module. */
describe('daily site report revenue decimals (characterisation)', () => {
  it.each<[string | number, string | number, bigint]>([
    [' 2.5 ', '\t4\n', 1000n], // outer blanks are ignored
    ['007', '1', 700n],
    ['1.000', '1', 100n], // a dot is always the decimal mark, never Indonesian grouping
    ['0', '5', 0n],
    [-0, 5, 0n],
    ['0.004', '1', 0n],
    ['0.005', '1', 1n],
    ['0.0049999999999999999999999999999', '1', 0n],
    ['1.00500000000000000000000000000', '1', 101n],
    [1.005, 1, 101n],
    ['0.1234567890123456789', '1000000000000000000', 12345678901234567890n],
    ['99999999999999.999', '99999999999999.99', 999999999999999890000000000000n],
    ['9007199254740993', '1', 900719925474099300n],
  ])('%j x %j is %s cents', (quantity, rate, cents) => {
    expect(dsrLineAmountCents(quantity, rate)).toBe(cents);
  });

  it.each<string | number>([
    '', '   ', '-1', '-0', '- 1', '+1', '.5', '5.', '1,5', '1,000', '1.000,5', '1,000.5', '1.2.3', '1 000', '1e3', '0x10', 'NaN',
    -1, -0.5, NaN, Infinity, -Infinity, 1e-7, 1e21,
  ])('refuses %j as a quantity and as a rate', (value) => {
    expect(dsrLineAmountCents(value, '1')).toBeNull();
    expect(dsrLineAmountCents('1', value)).toBeNull();
    expect(dsrReportRevenue([{ quantity: '1', rate: value }, { quantity: '2', rate: '3' }])).toEqual({
      lines: [{ amountCents: null, amount: null, unrated: true }, { amountCents: 600n, amount: '6.00', unrated: false }],
      totalCents: 600n, total: '6.00', unratedCount: 1,
    });
  });

  it('shows a large line and total with every digit, and sums the rounded lines', () => {
    const r = dsrReportRevenue([{ quantity: '9007199254740993', rate: '1.01' }, { quantity: '0.005', rate: '1' }, { quantity: '0.005', rate: '1' }]);
    expect(r.lines.map((l) => l.amount)).toEqual(['9097271247288402.93', '0.01', '0.01']);
    expect(r.total).toBe('9097271247288402.95');
  });
});
