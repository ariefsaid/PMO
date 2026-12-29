/** The app's own records behind one budget category's spending (#3588): claims, supplier invoices, purchases, stock and time cost. */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Button } from '@/src/components/blocks/ActionButton';
import { ListState } from '@/src/components/blocks/ListState';
import { DataTable, type Column } from '@/src/components/templates/table/DataTable';
import { useBudgetSpendingRecords } from '@/src/hooks/useBudgetSpendingRecords';
import { unexplainedSpending, type SpendingRecord, type SpendingRecordKind } from '@/src/lib/budget/spendingRecords';
import { budgetCategoryLabel } from '@/src/lib/i18n/budgetCategoryLabel';
import { formatCurrency, formatDay } from '@/src/lib/format';

const FIRST_RECORDS = 25;

interface Props {
  projectId: string;
  category: string;
  /** `pmo`: Spent is built from these records. Anything else: Spent comes from an accounting ledger. */
  ledgerBasis: 'erp' | 'pmo' | null | undefined;
  spent: number | null;
  currency: string;
}

export function BudgetSpendingRecords({ projectId, category, ledgerBasis, spent, currency }: Props) {
  const { t } = useTranslation('finance');
  const { t: tc } = useTranslation();
  const pmoBasis = ledgerBasis === 'pmo';
  const { records, time, isPending, isError, refetch } = useBudgetSpendingRecords(projectId, category, pmoBasis);
  if (isPending) return <ListState variant="loading" rows={2} />;
  if (isError) return <ListState variant="error" title={t('budgetRecords.loadFailed', 'The records could not be read')} onRetry={refetch} retryLabel={tc('common.retry', 'Retry')} />;

  const rest = pmoBasis ? unexplainedSpending(spent, currency, records) : null;
  const note = !pmoBasis
    ? records.length > 0
      ? t('budgetRecords.ledgerNote', 'Spent comes from the accounting ledger. The ledger can hold amounts with no record here, so these records may not add up to Spent.')
      : t('projectDetail.budget.ledgerRowsUnavailable', 'Transaction-level ledger records are unavailable in the project finance summary.')
    : rest !== null && rest > 0
      ? t('budgetRecords.unlisted', '{{amount}} of Spent has no record you can open here, such as an equipment charge.', { amount: formatCurrency(rest, currency) })
      : rest === 0
        ? records.length === 0 ? t('budgetRecords.none', 'Nothing is spent in this category yet.') : null
        : t('budgetRecords.doNotAddUp', 'These records do not add up to Spent.');
  const label = budgetCategoryLabel(category, t);
  return (
    <div className="min-w-0 space-y-3" data-testid="budget-spending-records">
      {records.length > 0 && <RecordsTable records={records} name={t('budgetRecords.table', 'Records behind the {{category}} spending', { category: label })} tableId="project-budget-spending-records" />}
      {note && <p className="text-sm text-muted-foreground">{note}</p>}
      {time.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-medium">{t('budgetRecords.timeTitle', 'Time cost by work order')}</h3>
          <RecordsTable records={time} name={t('budgetRecords.timeTitle', 'Time cost by work order')} tableId="project-budget-time-cost" />
          <p className="text-sm text-muted-foreground">{t('budgetRecords.timeNote', 'Time cost comes from recorded hours. It is not added to Spent.')}</p>
        </div>
      )}
    </div>
  );
}

function RecordsTable({ records, name, tableId }: { records: SpendingRecord[]; name: string; tableId: string }) {
  const { t } = useTranslation('finance');
  const [all, setAll] = useState(false);
  const kinds: Record<SpendingRecordKind, string> = {
    claim: t('budgetRecords.kind.claim', 'Expense claim'),
    invoice: t('budgetRecords.kind.invoice', 'Supplier invoice'),
    purchase: t('budgetRecords.kind.purchase', 'Purchase'),
    stock: t('budgetRecords.kind.stock', 'Stock document'),
    time: t('budgetRecords.kind.time', 'Work order'),
  };
  const columns: Column<SpendingRecord>[] = [
    {
      key: 'record', header: t('budgetRecords.record', 'Record'), kind: 'primary',
      cell: (r) => <Link to={r.href} className="touch-target rounded-sm font-medium text-primary-text underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">{r.name ?? kinds[r.kind]}</Link>,
      secondaryCell: (r) => [kinds[r.kind], r.party, r.date ? formatDay(r.date) : null].filter(Boolean).join(' · '),
      primaryTitle: (r) => r.name ?? kinds[r.kind],
    },
    { key: 'amount', header: t('budgetRecords.amount', 'Amount'), kind: 'money', align: 'num', cell: (r) => formatCurrency(r.amount, r.currency) },
  ];
  return (
    <div className="min-w-0 space-y-2">
      <DataTable embedded sortable={false} rows={all ? records : records.slice(0, FIRST_RECORDS)} columns={columns} rowKey={(r) => r.key} tableId={tableId} accessibleName={name} />
      {!all && records.length > FIRST_RECORDS && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <span>{t('odooLedger.lines.showing', 'Showing {{shown}} of {{total}}', { shown: FIRST_RECORDS, total: records.length })}</span>
          <Button variant="outline" size="sm" onClick={() => setAll(true)}>{t('budgetRecords.showAll', 'Show all records')}</Button>
        </div>
      )}
    </div>
  );
}
