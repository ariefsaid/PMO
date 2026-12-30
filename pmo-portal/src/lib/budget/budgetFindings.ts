import { UNCATEGORIZED } from './budgetModel';

/** What a budget category's row says about it. The label is a translation; code compares this key. */
export type BudgetStatusKey = 'notBudgeted' | 'overBudget' | 'atRisk' | 'watch' | 'onTrack';

export interface BudgetFindingRow {
  category: string;
  budget: number;
  spent: number | null;
  committed: number | null;
  /** Budget minus spending. */
  left: number | null;
  /** Spending as a percentage of the budget. */
  used: number | null;
  /** Budget minus spending and open orders; null when open orders do not count here or are not known. */
  leftAfterOrders: number | null;
  /** Null when the figures behind it are not known. */
  status: BudgetStatusKey | null;
}

export type BudgetFinding =
  | { kind: 'over' | 'overAfterOrders' | 'unbudgetedSpent' | 'unbudgetedOrders'; category: string; amount: number }
  | { kind: 'atRisk'; category: string; percent: number }
  | { kind: 'moreOver' | 'unbudgetedMany' | 'atRiskCount' | 'moreAtRisk'; count: number }
  | { kind: 'totalOver'; amount: number }
  /** Null: such spending exists but its amount cannot be stated. */
  | { kind: 'uncategorized'; amount: number | null };

export interface BudgetFindingsInput {
  /** The category rows in the order of the table. */
  rows: readonly BudgetFindingRow[];
  spendingKnown: boolean;
  /** The project's figure "Left after open orders". */
  totalLeft: number | null;
  uncategorized: { amount: number | null } | null;
}

/** The first of the largest, so equal amounts keep the order of the table. */
const largest = <T,>(items: readonly T[], size: (item: T) => number): T | undefined =>
  items.reduce<T | undefined>((best, item) => (best === undefined || size(item) > size(best) ? item : best), undefined);

/** The exceptions of an active budget, worst first (#2426). Empty when there is nothing to report: it never says "all on track". */
export function budgetFindings({ rows, spendingKnown, totalLeft, uncategorized }: BudgetFindingsInput): BudgetFinding[] {
  if (!spendingKnown) return [];
  const findings: BudgetFinding[] = [];

  const over = rows.filter((row) => row.status === 'overBudget').map((row): Extract<BudgetFinding, { category: string; amount: number }> =>
    row.left !== null && row.left < 0
      ? { kind: 'over', category: row.category, amount: -row.left }
      : { kind: 'overAfterOrders', category: row.category, amount: -(row.leftAfterOrders ?? 0) });
  const worst = largest(over, (item) => item.amount);
  if (worst) findings.push(worst);
  if (over.length > 1) findings.push({ kind: 'moreOver', count: over.length - 1 });

  // Paid spending without a category has its own clause below, so its row is not counted here as well.
  const unbudgeted = rows.filter((row) => row.status === 'notBudgeted' && !(uncategorized && row.category === UNCATEGORIZED));
  if (unbudgeted.length > 1) findings.push({ kind: 'unbudgetedMany', count: unbudgeted.length });
  else if (unbudgeted.length === 1) {
    const [{ category, spent, committed }] = unbudgeted;
    findings.push((spent ?? 0) > 0
      ? { kind: 'unbudgetedSpent', category, amount: spent! }
      : { kind: 'unbudgetedOrders', category, amount: committed ?? 0 });
  }

  const atRisk = rows.filter((row) => row.status === 'atRisk').map((row) => ({
    category: row.category,
    // Below 90 the spending did not cause the status; the open orders did.
    percent: (row.used ?? 0) >= 90 || row.leftAfterOrders === null || row.budget <= 0
      ? row.used ?? 0
      : (row.budget - row.leftAfterOrders) / row.budget * 100,
  }));
  if (worst) {
    if (atRisk.length > 0) findings.push({ kind: 'atRiskCount', count: atRisk.length });
  } else {
    const nearest = largest(atRisk, (item) => item.percent);
    if (nearest) findings.push({ kind: 'atRisk', category: nearest.category, percent: Math.round(nearest.percent) });
    if (atRisk.length > 1) findings.push({ kind: 'moreAtRisk', count: atRisk.length - 1 });
    if (totalLeft !== null && totalLeft < 0) findings.push({ kind: 'totalOver', amount: -totalLeft });
  }

  if (uncategorized) findings.push({ kind: 'uncategorized', amount: uncategorized.amount });
  return findings;
}
