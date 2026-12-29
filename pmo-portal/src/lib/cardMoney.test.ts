import { describe, expect, it, vi } from 'vitest';
import { cardMoney } from './cardMoney';
import { formatTileMoney, formatTableMoney } from './format';

const AMOUNTS = [272_000_000_000, 1_420_898_165, 75_235_583, 10_621_862, 999, 0, -2_685_007_944];
const digits = (text: string) => Number(text.replace(/[^\d-]/g, '').replace(/^-?/, (m) => m));

describe('cardMoney (#3849): the short and the exact amount are one number read twice', () => {
  it.each(AMOUNTS)('%d: the exact text reads back to the same number the short form was made from', (amount) => {
    const { short, exact } = cardMoney(amount, 'IDR', (value) => formatTableMoney(value, 'IDR'));
    expect(Math.abs(digits(exact))).toBe(Math.abs(amount));
    expect(short).toBe(formatTileMoney(Math.abs(digits(exact)) * Math.sign(amount) || 0, 'IDR'));
  });
  it('hands the exact formatter the very amount the tile formatter gets', () => {
    const exactFormat = vi.fn((value: number) => `exact ${value}`);
    const { exact } = cardMoney(1_420_898_165, 'IDR', exactFormat);
    expect(exactFormat).toHaveBeenCalledWith(1_420_898_165);
    expect(exact).toBe('exact 1420898165');
  });
  it('a non-zero amount never reads as zero', () => {
    expect(cardMoney(10_621_862, 'IDR', (v) => String(v)).short).not.toMatch(/^\D*0\D*$/);
  });
});
