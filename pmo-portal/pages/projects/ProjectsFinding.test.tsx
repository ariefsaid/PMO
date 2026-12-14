import { describe, expect, it } from 'vitest';
import { overBudgetTotals } from './overBudgetTotals';

describe('project budget context', () => {
  it('totals known overruns by currency without mixing currencies', () => {
    const projects = [{ id: 'a', currency: 'USD' }, { id: 'b', currency: 'USD' }, { id: 'c', currency: 'IDR' }];
    const position = (currency: string, spent: string, activeBudgetAmount: string) => ({ budgetPosition: { complete: true, currency, budgetCurrency: currency, spent, activeBudgetAmount } });
    expect(overBudgetTotals(projects, { a: position('USD', '120.10', '100.00'), b: position('USD', '30.25', '20.00'), c: position('IDR', '900', '800') })).toEqual(new Map([['USD', 3035n], ['IDR', 10000n]]));
  });
  it('withholds a partial total when any project is missing or incomplete', () => {
    const projects = [{ id: 'a', currency: 'USD' }, { id: 'b', currency: 'USD' }];
    expect(overBudgetTotals(projects, { a: { budgetPosition: { complete: true, currency: 'USD', budgetCurrency: 'USD', spent: '120', activeBudgetAmount: '100' } } })).toBeNull();
    expect(overBudgetTotals([{ id: 'a', currency: 'USD' }], { a: { budgetPosition: { complete: false, currency: 'USD', budgetCurrency: 'USD', spent: '120', activeBudgetAmount: '100' } } })).toBeNull();
  });
});
