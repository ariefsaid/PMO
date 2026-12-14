import { parseExactCents } from '@/src/lib/exactDecimal';
import type { CanonicalBudgetReading } from '@/src/lib/db/projectMoney';

type BudgetPosition = Pick<CanonicalBudgetReading, 'complete' | 'currency' | 'budgetCurrency' | 'spent' | 'activeBudgetAmount'>;

/** Never present a partial total or combine currencies when some projects are not on this page. */
export function overBudgetTotals(
  projects: readonly { id: string; currency: string }[],
  money: Record<string, { budgetPosition?: BudgetPosition }> | undefined,
): Map<string, bigint> | null {
  if (!projects.length) return null;
  const totals = new Map<string, bigint>();
  for (const project of projects) {
    const position = money?.[project.id]?.budgetPosition;
    const spent = position?.spent == null ? null : parseExactCents(position.spent);
    const budget = position?.activeBudgetAmount == null ? null : parseExactCents(position.activeBudgetAmount);
    if (!position?.complete || position.currency !== project.currency || position.budgetCurrency !== project.currency || spent === null || budget === null || spent <= budget) return null;
    totals.set(project.currency, (totals.get(project.currency) ?? 0n) + spent - budget);
  }
  return totals;
}
