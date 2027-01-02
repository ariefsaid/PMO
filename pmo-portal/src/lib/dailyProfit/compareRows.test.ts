import { describe, expect, it } from 'vitest';
import { profitCompareColumns, profitRowsForCompare } from './compareRows';
import { COST_GROUP_KEYS } from './contract';
import { SAMPLE_PROFIT_PAGE, SAMPLE_PROFIT_PAGE_FAILED } from './sampleAnswers';

describe('the daily profit page as rows of the comparison', () => {
  it('gives every day of the period one row with every figure and every cost group', () => {
    const rows = profitRowsForCompare(SAMPLE_PROFIT_PAGE);
    expect(rows.map((r) => r.values.date)).toEqual(SAMPLE_PROFIT_PAGE.days.map((d) => d.date));
    expect(profitCompareColumns(SAMPLE_PROFIT_PAGE)).toEqual(['revenue', 'fixed', 'variable', 'profit', ...COST_GROUP_KEYS]);
    for (const r of rows) expect(Object.keys(r.values)).toEqual(['date', ...profitCompareColumns(SAMPLE_PROFIT_PAGE)]);
  });

  it('writes an amount with two decimals, as text', () => {
    const day = { ...SAMPLE_PROFIT_PAGE.days[0], revenueValidated: 5_000_000, profit: -1234.5 };
    const [row] = profitRowsForCompare({ ...SAMPLE_PROFIT_PAGE, days: [day] });
    expect(row.values).toMatchObject({ revenue: '5000000.00', profit: '-1234.50', people_monthly: day.byGroup.people_monthly.amount!.toFixed(2) });
  });

  it('leaves an amount that is not known empty, so it is never compared as 0', () => {
    const failed = SAMPLE_PROFIT_PAGE_FAILED.days.findIndex((d) => d.failed);
    const day = SAMPLE_PROFIT_PAGE_FAILED.days[failed];
    const broken = COST_GROUP_KEYS.find((key) => day.byGroup[key].failed)!;
    expect(profitRowsForCompare(SAMPLE_PROFIT_PAGE_FAILED)[failed].values).toMatchObject({ profit: '', [broken]: '' });
  });
});
