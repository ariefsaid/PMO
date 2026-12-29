import { DataTable, type Column } from '@/src/components/templates/table/DataTable';
import type { NativeProjectStatementTotals, StatementReportPeriod } from '@/src/lib/adapterSeam/erpnext/statementReports';
import { formatDayYear } from '@/src/lib/format';
import { formatNativeStatementAmount } from '@/src/lib/nativeStatementPresentation';
import { FIGURE_LINE_CLASS } from '@/src/components/blocks/figures';

export interface ProjectStatementTotalsProps {
  current: Readonly<NativeProjectStatementTotals>;
  prior: Readonly<NativeProjectStatementTotals>;
  periods: {
    current: Pick<StatementReportPeriod, 'fromDate' | 'toDate'>;
    prior: Pick<StatementReportPeriod, 'fromDate' | 'toDate'>;
  };
  labels: {
    current: string;
    prior: string;
    income: string;
    expense: string;
    net: string;
    amounts: string;
  };
}

interface ProjectTotalRow {
  readonly key: 'income' | 'expense' | 'net';
  readonly label: string;
}

function periodRange(period: Pick<StatementReportPeriod, 'fromDate' | 'toDate'>): string {
  return `${formatDayYear(period.fromDate)} – ${formatDayYear(period.toDate)}`;
}

function periodCaption(
  sideLabel: string,
  period: Pick<StatementReportPeriod, 'fromDate' | 'toDate'>,
  currency: NativeProjectStatementTotals['currency'],
): string {
  return `${sideLabel} · ${periodRange(period)} · ${currency}`;
}

function responsivePeriodCaption(
  sideLabel: string,
  period: Pick<StatementReportPeriod, 'fromDate' | 'toDate'>,
  currency: NativeProjectStatementTotals['currency'],
) {
  return (
    <>
      <span data-period-caption="mobile" className="md:hidden">
        {sideLabel}<span className="block text-label font-normal">{periodRange(period)}</span>
      </span>
      <span data-period-caption="desktop" className="hidden md:inline">
        {periodCaption(sideLabel, period, currency)}
      </span>
    </>
  );
}

export function ProjectStatementTotals({ current, prior, periods, labels }: ProjectStatementTotalsProps) {
  const rows: ProjectTotalRow[] = [
    { key: 'income', label: labels.income },
    { key: 'expense', label: labels.expense },
    { key: 'net', label: labels.net },
  ];
  const amountFor = (totals: Readonly<NativeProjectStatementTotals>, key: ProjectTotalRow['key']) => {
    if (key === 'income') return totals.income;
    if (key === 'expense') return totals.expense;
    return totals.net;
  };
  const columns: Column<ProjectTotalRow>[] = [
    {
      key: 'amount',
      header: labels.amounts,
      cell: (row) => row.label,
    },
    {
      key: 'current',
      header: responsivePeriodCaption(labels.current, periods.current, current.currency),
      align: 'num',
      colClassName: 'col-span-2',
      cell: (row) => (
        <span className={`block ${FIGURE_LINE_CLASS} text-right`}>
          {formatNativeStatementAmount(amountFor(current, row.key))}
        </span>
      ),
    },
    {
      key: 'prior',
      header: responsivePeriodCaption(labels.prior, periods.prior, prior.currency),
      align: 'num',
      colClassName: 'col-span-2',
      cell: (row) => (
        <span className={`block ${FIGURE_LINE_CLASS} text-right`}>
          {formatNativeStatementAmount(amountFor(prior, row.key))}
        </span>
      ),
    },
  ];

  return (
    <DataTable
      rows={rows}
      columns={columns}
      rowKey={(row) => row.key}
      accessibleName={labels.amounts}
    tableId="components-financial-statements-projectstatementtotals-table" />
  );
}
