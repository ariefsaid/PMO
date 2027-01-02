/** The app's own records behind one budget category's spending (#3588): claims, supplier invoices, purchases, stock and time cost. */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Button } from '@/src/components/blocks/ActionButton';
import { ListState } from '@/src/components/blocks/ListState';
import { DataTable, type Column } from '@/src/components/templates/table/DataTable';
import { useBudgetSpendingRecords } from '@/src/hooks/useBudgetSpendingRecords';
import { unexplainedSpending, type SpendingRecord, type SpendingRecordKind } from '@/src/lib/budget/spendingRecords';
import { usePermission } from '@/src/auth/usePermission';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { EarlierLabourLine } from '../EarlierLabourLine';
import { budgetCategoryLabel } from '@/src/lib/i18n/budgetCategoryLabel';
import { formatCurrency, formatDay, formatNumberExact } from '@/src/lib/format';

const FIRST_RECORDS = 25;
const RECORD_LINK = 'touch-target rounded-sm font-medium text-primary-text underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring';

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
  const may = usePermission();
  const desktop = useIsDesktop();
  const { records, time, labour, isPending, isError, refetch } = useBudgetSpendingRecords(projectId, category, pmoBasis);
  if (isPending) return <ListState variant="loading" rows={2} />;
  if (isError && labour) return <ListState variant="error" title={t('budgetRecords.labour.loadFailed', 'Project cost could not be loaded')} sub={t('budgetRecords.labour.loadFailedSub', 'Labour is not read yet, so the amount is not shown.')} onRetry={refetch} retryLabel={tc('common.retry', 'Retry')} />;
  if (isError) return <ListState variant="error" title={t('budgetRecords.loadFailed', 'The records could not be read')} onRetry={refetch} retryLabel={tc('common.retry', 'Retry')} />;

  const labourPart = labour && !labour.unknown && labour.orders.length > 0 ? [{ amount: labour.amount, currency: labour.currency ?? currency }] : [];
  const rest = pmoBasis ? unexplainedSpending(spent, currency, [...records, ...labourPart]) : null;
  const note = !pmoBasis
    ? records.length > 0
      ? t('budgetRecords.ledgerNote', 'Spent comes from the accounting ledger. The ledger can hold amounts with no record here, so these records may not add up to Spent.')
      : t('projectDetail.budget.ledgerRowsUnavailable', 'Transaction-level ledger records are unavailable in the project finance summary.')
    : rest !== null && rest > 0
      ? t('budgetRecords.unlisted', '{{amount}} of Spent has no record you can open here, such as an equipment charge.', { amount: formatCurrency(rest, currency) })
      : rest === 0
        ? records.length === 0 && labourPart.length === 0 ? t('budgetRecords.none', 'Nothing is spent in this category yet.') : null
        : t('budgetRecords.doNotAddUp', 'These records do not add up to Spent.');
  const label = budgetCategoryLabel(category, t);
  return (
    <div className="min-w-0 space-y-3" data-testid="budget-spending-records">
      {labour && (
        <section className="space-y-2 text-sm" aria-labelledby="budget-labour-title" data-testid="budget-labour">
          <div className="flex items-baseline justify-between gap-4">
            <h3 id="budget-labour-title" className="font-semibold">{t('budgetRecords.labour.title', 'Approved hours, since {{date}}', { date: formatDay(labour.from) })}</h3>
            <span className="shrink-0 font-semibold tabular-nums" data-testid="budget-labour-total">{labour.unknown ? t('budgetRecords.labour.unknown', 'Unknown') : formatCurrency(labour.amount, labour.currency ?? currency)}</span>
          </div>
          <p className="text-muted-foreground">{t('budgetRecords.labour.basis', 'Hours times rate. Not the salary that was paid.')}</p>
          {labour.unknown && labour.currency && labour.currency !== currency && <p>{t('budgetRecords.labour.otherCurrency', 'Rates are in {{rates}}, project in {{project}}. Labour is not added.', { rates: labour.currency, project: currency })}</p>}
          {!labour.unknown && labour.orders.length > 0 && (
            <ul className="divide-y divide-border ps-4">
              {labour.orders.map((row) => (
                <li key={row.id ?? 'none'} className="flex items-baseline justify-between gap-4 py-2">
                  <span className="min-w-0 break-words">{row.href
                    ? <Link to={row.href} className={RECORD_LINK}>{row.name}</Link>
                    : row.id === null ? t('budgetRecords.labour.noWorkOrder', 'No work order') : row.name ?? t('budgetRecords.kind.time', 'Work order')}</span>
                  <span className="shrink-0 tabular-nums">{formatCurrency(row.amount, labour.currency ?? currency)}</span>
                </li>
              ))}
            </ul>
          )}
          {labour.unpricedHours > 0 && (
            <p className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <span className="text-warning-foreground">
                {may('manage', 'labourCost')
                  ? <>{t('budgetRecords.labour.unpriced', { count: labour.unpricedHours, hours: formatNumberExact(labour.unpricedHours), defaultValue_one: '{{hours}} hour has no rate yet.', defaultValue_other: '{{hours}} hours have no rate yet.' })}{' '}
                    <Link to="/administration/labour-cost?view=unpriced" className={RECORD_LINK}>{t('budgetRecords.labour.openPeople', 'See the people without a rate')}</Link></>
                  : t('budgetRecords.labour.unpricedOther', { count: labour.unpricedHours, hours: formatNumberExact(labour.unpricedHours), defaultValue_one: '{{hours}} hour has no rate yet. Finance fills in the rate.', defaultValue_other: '{{hours}} hours have no rate yet. Finance fills in the rate.' })}
              </span>
              <span className="text-muted-foreground">{t('budgetRecords.labour.notCounted', 'Not counted yet')}</span>
            </p>
          )}
        </section>
      )}
      {labour && !desktop && records.length > 0 && records.every((record) => record.currency === currency) && (
        <p className="flex items-baseline justify-between gap-4 text-sm font-semibold"><span>{t('budgetRecords.labour.paid', 'Paid')}</span>
          <span className="tabular-nums">{formatCurrency(records.reduce((sum, record) => sum + Math.round(record.amount * 100), 0) / 100, currency)}</span></p>
      )}
      {records.length > 0 && <RecordsTable records={records} name={t('budgetRecords.table', 'Records behind the {{category}} spending', { category: label })} tableId="project-budget-spending-records" />}
      {note && <p className="text-sm text-muted-foreground">{note}</p>}
      {labour && <EarlierLabourLine labour={labour.earlier} from={labour.from} testId="budget-earlier-labour" inset="" />}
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
      cell: (r) => <Link to={r.href} className={RECORD_LINK}>{r.name ?? kinds[r.kind]}</Link>,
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
