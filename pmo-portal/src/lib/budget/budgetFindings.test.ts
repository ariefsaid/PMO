import { describe, expect, it } from 'vitest';
import { budgetFindings, type BudgetFindingRow, type BudgetFindingsInput } from './budgetFindings';

const row = (category: string, over: Partial<BudgetFindingRow> = {}): BudgetFindingRow => ({
  category, budget: 100, spent: 10, committed: 0, left: 90, used: 10, leftAfterOrders: 90, status: 'onTrack', ...over,
});
const over = (category: string, amount: number) => row(category, { spent: 100 + amount, left: -amount, used: 100 + amount, leftAfterOrders: -amount, status: 'overBudget' });
const overWithOrders = (category: string, amount: number) => row(category, { spent: 50, committed: 50 + amount, left: 50, used: 50, leftAfterOrders: -amount, status: 'overBudget' });
const atRisk = (category: string, used: number) => row(category, { spent: used, left: 100 - used, used, leftAfterOrders: 100 - used, status: 'atRisk' });
const unbudgeted = (category: string, spent: number, committed = 0) => row(category, { budget: 0, spent, committed, left: -spent, used: null, leftAfterOrders: -spent - committed, status: 'notBudgeted' });
const find = (rows: BudgetFindingRow[], rest: Partial<BudgetFindingsInput> = {}) => budgetFindings({ rows, spendingKnown: true, totalLeft: 0, uncategorized: null, ...rest });

describe('budgetFindings (#2426)', () => {
  it('names the category with the largest overrun and counts the others', () => {
    expect(find([over('Labor', 20), over('Materials', 70), over('Vehicle', 5)])).toEqual([
      { kind: 'over', category: 'Materials', amount: 70 }, { kind: 'moreOver', count: 2 },
    ]);
  });
  it('keeps the table order when two overruns are equal', () => {
    expect(find([over('Labor', 20), over('Materials', 20)])[0]).toEqual({ kind: 'over', category: 'Labor', amount: 20 });
  });
  it('says so when the overrun comes only with the open orders', () => {
    expect(find([overWithOrders('Labor', 30)])).toEqual([{ kind: 'overAfterOrders', category: 'Labor', amount: 30 }]);
  });
  it('compares both kinds of overrun by amount', () => {
    expect(find([over('Labor', 20), overWithOrders('Materials', 30)])[0]).toEqual({ kind: 'overAfterOrders', category: 'Materials', amount: 30 });
  });
  it('names spending where no budget exists', () => {
    expect(find([unbudgeted('Vehicle', 40, 10)])).toEqual([{ kind: 'unbudgetedSpent', category: 'Vehicle', amount: 40 }]);
  });
  it('names open orders where no budget exists', () => {
    expect(find([unbudgeted('Vehicle', 0, 15)])).toEqual([{ kind: 'unbudgetedOrders', category: 'Vehicle', amount: 15 }]);
  });
  it('counts two or more categories without a budget', () => {
    expect(find([unbudgeted('Vehicle', 40), unbudgeted('Overheads', 0, 5)])).toEqual([{ kind: 'unbudgetedMany', count: 2 }]);
  });
  it('counts the categories at risk after an overrun', () => {
    expect(find([atRisk('Labor', 92), over('Materials', 5), atRisk('Vehicle', 95)])).toEqual([
      { kind: 'over', category: 'Materials', amount: 5 }, { kind: 'atRiskCount', count: 2 },
    ]);
  });
  it('names the category at risk when nothing is over, and counts the others', () => {
    expect(find([atRisk('Labor', 92), atRisk('Vehicle', 95)])).toEqual([
      { kind: 'atRisk', category: 'Vehicle', percent: 95 }, { kind: 'moreAtRisk', count: 1 },
    ]);
  });
  it('uses the percentage with open orders when that caused the status', () => {
    expect(find([row('Labor', { spent: 40, committed: 53, left: 60, used: 40, leftAfterOrders: 7, status: 'atRisk' })])).toEqual([{ kind: 'atRisk', category: 'Labor', percent: 93 }]);
  });
  it('says the whole budget is over only when no category is over', () => {
    expect(find([row('Labor')], { totalLeft: -12 })).toEqual([{ kind: 'totalOver', amount: 12 }]);
    expect(find([over('Labor', 20)], { totalLeft: -12 }).map((item) => item.kind)).toEqual(['over']);
  });
  it('closes with the spending that has no category, and states it once', () => {
    const uncategorized = unbudgeted('Uncategorized', 300);
    expect(find([over('Labor', 20), uncategorized], { uncategorized: { amount: 300 } })).toEqual([
      { kind: 'over', category: 'Labor', amount: 20 }, { kind: 'uncategorized', amount: 300 },
    ]);
    expect(find([uncategorized], { uncategorized: { amount: null } })).toEqual([{ kind: 'uncategorized', amount: null }]);
  });
  it('leaves Watch out', () => {
    expect(find([row('Labor', { used: 75, status: 'watch' })])).toEqual([]);
  });
  it('says nothing when spending is not known', () => {
    expect(find([over('Labor', 20)], { spendingKnown: false, totalLeft: -5, uncategorized: { amount: 3 } })).toEqual([]);
  });
  it('says nothing when there is nothing to report', () => {
    expect(find([row('Labor'), row('Materials', { status: null })], { totalLeft: null })).toEqual([]);
  });
});
