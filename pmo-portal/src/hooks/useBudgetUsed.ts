import { useProjectBudgetPositions } from '@/src/hooks/useProjectBudgetPositions';
import { useFxIdrRate } from '@/src/hooks/useFxIdrRate';
import { budgetUsedFigure, type BudgetUsed } from '@/src/lib/budget/budgetUsed';
import type { ProjectWithRefs } from '@/src/lib/db/projects';

export type { BudgetUsed };

/**
 * The one reader of "Budget used" for a project. The header and the Budget tab card both show this value,
 * so they cannot disagree: known in both or "—" in both. It reads the position the header already fetches
 * (one request), plus the rupiah rate only when budget and spending are in different currencies.
 */
export function useBudgetUsed(project: ProjectWithRefs, enabled = true): BudgetUsed {
  const positions = useProjectBudgetPositions(enabled ? [project.id] : [], { refetchOnMount: false });
  const position = positions.data?.[project.id];
  // Equal-currency ratios are exact; an unknown position cannot consume a rate either.
  const needsRate = Boolean(position && position.budgetCurrency !== position.currency
    && position.activeBudgetAmount != null && position.spent != null);
  const idrRate = useFxIdrRate(needsRate);
  return budgetUsedFigure(position, project.currency, idrRate.status === 'ready' ? idrRate.match.rate : null);
}
