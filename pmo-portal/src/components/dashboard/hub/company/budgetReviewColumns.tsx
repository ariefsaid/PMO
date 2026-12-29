import type { TFunction } from 'i18next';
import type { Column } from '@/src/components/templates/table';
import { ProgressBar } from '@/src/components/blocks/figures';
import { formatTableMoney } from '@/src/lib/format';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import type { BudgetReviewRow } from '@/src/lib/db/dashboard';
import { budgetSpendKnown } from './financeData';

const usedPercent = (row: BudgetReviewRow) => budgetSpendKnown(row) && row.budget > 0 && row.budget_currency === row.currency ? Math.round(row.spent! / row.budget * 100) : null;

/** The Budget review columns, shared by its card and the dashboard header's Export so both save one file. Outside FinanceBlocks: that chunk loads later. */
export function budgetReviewColumns(rows: BudgetReviewRow[], t: TFunction<'dashboard'>): Column<BudgetReviewRow>[] {
  // #1739: a PMO-basis org's figure is the ordered..paid purchase totals (committed + spent); only a ledger org's is "Spent".
  const spentHeader = rows.some((row) => row.ledger_owned === false) ? t('dashboard:hub.company.committedSpent', 'Committed + spent') : t('dashboard:hub.company.spent', 'Spent');
  return [
    { key: 'project', header: t('dashboard:hub.company.project', 'Project'), rowHeader: true, cell: (row) => <span className="font-medium">{projectDisplayName(row)}</span>, exportValue: (row) => projectDisplayName(row) },
    { key: 'review', header: t('home.colReview', 'Review'), cell: (row) => !budgetSpendKnown(row)
      ? <span className="text-muted-foreground">{t('home.spendUnknown', 'Spending not known')}</span>
      : row.variance !== null && row.variance > 0
        ? <span className="font-semibold text-destructive-text">{t('home.reviewOverBudget', 'Over budget')}</span>
        : <span className="text-muted-foreground">{t('home.reviewWithin', 'Within budget')}</span>,
      exportValue: (row) => !budgetSpendKnown(row) ? 'Spending not known' : row.variance !== null && row.variance > 0 ? 'Over budget' : 'Within budget' },
    { key: 'budget', header: t('dashboard:hub.company.budget', 'Budget'), kind: 'money', align: 'num', cell: (row) => formatTableMoney(row.budget, row.currency), exportValue: (row) => row.budget },
    { key: 'spent', header: spentHeader, kind: 'money', align: 'num', cell: (row) => budgetSpendKnown(row) ? formatTableMoney(row.spent!, row.currency) : null, exportValue: (row) => budgetSpendKnown(row) ? row.spent! : '' },
    { key: 'used', header: t('dashboard:hub.company.percentUsed', '% used'), kind: 'percent', cell: (row) => { const pct = usedPercent(row); return pct === null ? null : <div className="flex min-w-24 items-center gap-2"><ProgressBar value={pct} widthless className="min-w-10 flex-1" aria-label={t('dashboard:hub.company.usedAria', '{{percent}}% of contract used', { percent: pct })} /><span>{pct}%</span></div>; }, exportValue: (row) => usedPercent(row) ?? '' },
    { key: 'variance', header: t('dashboard:hub.company.variance', 'Variance'), kind: 'money', align: 'num', cell: (row) => row.variance === null ? null : formatTableMoney(row.variance, row.currency), exportValue: (row) => row.variance ?? '' },
  ];
}
