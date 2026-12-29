import React from 'react';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Card, CardHead } from '@/src/components/blocks/Card';
import { DataTable, type Column } from '@/src/components/templates/table/DataTable';
import { ListState } from '@/src/components/blocks/ListState';
import { cn } from '@/src/lib/ui/cn';
import { ProgressBar } from '@/src/components/blocks/figures';
import { ExportButton } from '@/src/components/export/ExportButton';
import { useActualsSnapshot, useApAgingSnapshot, useArAgingSnapshot } from '@/src/hooks/useErpSnapshots';
import { useCompanyOptions } from '@/src/hooks/useCompanies';
import { useCompanyCollections } from '@/src/hooks/useCompanyCollections';
import { useProjectPickerOptions } from '@/src/hooks/useProjects';
import { useFinancePosition } from '@/src/hooks/useFinancePosition';
import { currencyAmountsText, usePayablesPosition } from '@/src/lib/finance/payablesPosition';
import { AccountingSnapshotsSection } from '@/src/components/dashboard/AccountingSnapshotsSection';
import { CurrencyAmounts } from '@/src/components/finance/CurrencyAmounts';
import { AgeingStrip } from '@/src/components/finance/AgeingStrip';
import { formatTableMoney } from '@/src/lib/format';
import { budgetSpendKnown } from './financeData';
import { useFigureReport } from '@/src/components/blocks/figures';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import type { BudgetReviewRow } from '@/src/lib/db/dashboard';
import type { ProcurementWithRefs } from '@/src/lib/db/procurements';

import { calendarAgeDays, supplierInvoiceDate, type CurrencyTotals } from '@/src/lib/finance/financePosition';

/** Supplier invoices ready to pay: supplier · procurement · unpaid · invoice age. Blank columns drop out by themselves. */
/** On a phone a finance table's rows stack as cards (about 600px for a few rows): loading holds that height. */
import { PHONE_TABLE_HOLD } from './phoneTableHold';
export { PHONE_TABLE_HOLD };

export function ReadyToPayCard({ rows, pending, error, retry, unpaidOf, today }: { rows: ProcurementWithRefs[]; pending: boolean; error: boolean; retry: () => void; unpaidOf: (row: ProcurementWithRefs) => number | CurrencyTotals | null; today: string | null }) {
  const { t } = useTranslation('dashboard');
  // Invoice age is the Payables page's: days since the supplier's invoice date, on the organisation's day (unknown stays blank).
  const invoiceAgeDays = (row: ProcurementWithRefs) => calendarAgeDays(supplierInvoiceDate(row), today);
  const navigate = useNavigate();
  const ready = rows.filter((row) => row.status === 'Vendor Invoiced');
  const columns: Column<ProcurementWithRefs>[] = [
    { key: 'procurement', header: t('dashboard:hub.company.procurement', 'Procurement'), rowHeader: true, cell: (row) => <span className="font-medium">{row.title}</span>, exportValue: (row) => row.title },
    { key: 'supplier', header: t('dashboard:hub.company.supplier', 'Supplier'), cell: (row) => row.vendor?.name ?? null, exportValue: (row) => row.vendor?.name ?? '' },
    { key: 'amount', header: t('dashboard:hub.company.unpaid', 'Unpaid'), kind: 'money', align: 'num', cell: (row) => { const unpaid = unpaidOf(row); return unpaid === null ? null : typeof unpaid === 'number' ? formatTableMoney(unpaid, row.currency) : <CurrencyAmounts cents={unpaid} />; }, exportValue: (row) => { const unpaid = unpaidOf(row); return unpaid === null ? '' : typeof unpaid === 'number' ? unpaid : currencyAmountsText(unpaid); } },
    { key: 'age', header: t('home.invoiceAge', 'Invoice age'), align: 'num', cell: (row) => { const days = invoiceAgeDays(row); return days === null ? null : t('home.days', { count: days, defaultValue_one: '{{count}} day', defaultValue_other: '{{count}} days' }); }, exportValue: (row) => invoiceAgeDays(row) ?? '' },
  ];
  return (
    <Card data-testid="ready-to-pay">
      <CardHead level={2} actions={pending || error || ready.length === 0 ? undefined : <span className="-my-2 inline-flex">{/* The button sits in the head's line, so this head is as tall as its neighbours'. */}<ExportButton rows={ready} columns={columns} entity={t('dashboard:hub.company.readyToPay', 'Ready to pay')} label={t('dashboard:hub.company.export', 'Export')} /></span>}>{t('dashboard:hub.company.readyToPay', 'Ready to pay')}</CardHead>
      {error && !pending
        ? <div className="px-[var(--panel-inset)] pb-4"><ListState variant="error" title={t('dashboard:hub.company.readyToPayError', 'Ready-to-pay records could not be loaded.')} onRetry={retry} quiet /></div>
        : (
          <div className={cn('overflow-x-auto [--table-cell-inset:var(--panel-inset)]', pending && PHONE_TABLE_HOLD)}>
            <DataTable rows={ready} columns={columns} rowKey={(row) => row.id} onActivate={(row) => navigate(`/procurement/${row.id}`)} rowHref={(row) => `/procurement/${row.id}`} rowLabel={(row) => t('dashboard:hub.company.openProcurementNamed', 'Open {{name}}', { name: row.title })} state={pending ? 'loading' : ready.length === 0 ? 'empty' : undefined} emptyTitle={t('dashboard:hub.company.nothingReadyToPay', 'No supplier invoices are awaiting payment')} tableId="dashboard-company-ready-to-pay" embedded />
          </div>
        )}
    </Card>
  );
}

const usedPercent = (row: BudgetReviewRow) => budgetSpendKnown(row) && row.budget > 0 && row.budget_currency === row.currency ? Math.round(row.spent! / row.budget * 100) : null;

/** The active budgets, largest overrun first. Blank columns (spending nobody has recorded) drop out by themselves. */
export function BudgetReviewCard({ rows, pending, error, retry }: { rows: BudgetReviewRow[]; pending: boolean; error: boolean; retry: () => void }) {
  const { t } = useTranslation('dashboard');
  const navigate = useNavigate();
  // #1739: a PMO-basis org's figure is the ordered..paid purchase totals (committed + spent); only a ledger org's is "Spent".
  const spentHeader = rows.some((row) => row.ledger_owned === false) ? t('dashboard:hub.company.committedSpent', 'Committed + spent') : t('dashboard:hub.company.spent', 'Spent');
  const columns: Column<BudgetReviewRow>[] = [
    { key: 'project', header: t('dashboard:hub.company.project', 'Project'), rowHeader: true, cell: (row) => <span className="font-medium">{projectDisplayName(row)}</span>, exportValue: (row) => projectDisplayName(row) },
    { key: 'review', header: t('home.colReview', 'Review'), cell: (row) => !budgetSpendKnown(row)
      ? <span className="text-muted-foreground">{t('home.reviewSpendUnknown', 'Spending not recorded')}</span>
      : row.variance !== null && row.variance > 0
        ? <span className="font-semibold text-destructive-text">{t('home.reviewOverBudget', 'Over budget')}</span>
        : <span className="text-muted-foreground">{t('home.reviewWithin', 'Within budget')}</span>,
      exportValue: (row) => !budgetSpendKnown(row) ? 'Spending not recorded' : row.variance !== null && row.variance > 0 ? 'Over budget' : 'Within budget' },
    { key: 'budget', header: t('dashboard:hub.company.budget', 'Budget'), kind: 'money', align: 'num', cell: (row) => formatTableMoney(row.budget, row.currency), exportValue: (row) => row.budget },
    { key: 'spent', header: spentHeader, kind: 'money', align: 'num', cell: (row) => budgetSpendKnown(row) ? formatTableMoney(row.spent!, row.currency) : null, exportValue: (row) => row.spent ?? '' },
    { key: 'used', header: t('dashboard:hub.company.percentUsed', '% used'), kind: 'percent', cell: (row) => { const pct = usedPercent(row); return pct === null ? null : <div className="flex min-w-24 items-center gap-2"><ProgressBar value={pct} widthless className="min-w-10 flex-1" aria-label={t('dashboard:hub.company.usedAria', '{{percent}}% of contract used', { percent: pct })} /><span>{pct}%</span></div>; }, exportValue: (row) => usedPercent(row) ?? '' },
    { key: 'variance', header: t('dashboard:hub.company.variance', 'Variance'), kind: 'money', align: 'num', cell: (row) => row.variance === null ? null : formatTableMoney(row.variance, row.currency), exportValue: (row) => row.variance ?? '' },
  ];
  // No row has spending to review: the card is not drawn, and the page's one hidden line says so.
  const noFigures = !pending && !error && rows.length > 0 && !rows.some(budgetSpendKnown);
  useFigureReport(noFigures ? [{ label: t('dashboard:hub.company.budgetReview', 'Budget review'), reason: t('home.reasonBudgetSpend', 'project spending is not recorded') }] : []);
  if (!pending && !error && (rows.length === 0 || noFigures)) return null;
  return (
    <Card>
      <CardHead level={2} actions={<ExportButton rows={rows} columns={columns} entity={t('dashboard:hub.company.budgetReview', 'Budget review')} label={t('dashboard:hub.company.export', 'Export')} />}>{t('dashboard:hub.company.budgetReview', 'Budget review')}</CardHead>
      <div className="overflow-x-auto [--table-cell-inset:var(--panel-inset)]">
        <DataTable rows={rows} columns={columns} rowKey={(row) => row.id} onActivate={(row) => navigate(`/projects/${row.id}/budget`)} rowHref={(row) => `/projects/${row.id}/budget`} rowLabel={(row) => t('dashboard:hub.company.openBudgetFor', 'Open budget for {{name}}', { name: projectDisplayName(row) })} rowMenu={(row) => [
          { label: t('dashboard:hub.company.openProject', 'Open project'), onClick: () => navigate(`/projects/${row.id}`) },
          { label: t('dashboard:hub.company.openBudget', 'Open budget'), onClick: () => navigate(`/projects/${row.id}/budget`) },
        ]} state={pending ? 'loading' : error ? 'error' : undefined} onRetry={retry} errorTitle={t('dashboard:hub.company.budgetReviewError', 'Budget review could not be loaded.')} tableId="dashboard-company-budget-review" embedded />
      </div>
    </Card>
  );
}

/** PMO-computed ageing (the finance hub's source), shown when the accounting system has no ageing synced (L12). */
function PmoAgeing({ kind, values, unknownCounts, noDueDateCounts }: { kind: 'receivables' | 'payables'; values: React.ComponentProps<typeof AgeingStrip>['values']; unknownCounts?: React.ComponentProps<typeof AgeingStrip>['unknownCounts']; noDueDateCounts?: React.ComponentProps<typeof AgeingStrip>['noDueDateCounts'] }) {
  return <AgeingStrip kind={kind} values={values} unknownCounts={unknownCounts} noDueDateCounts={noDueDateCounts} />;
}

/** True once the accounting snapshot has loaded with no rows, so the PMO ageing may stand in for it. */
const snapshotEmpty = (query: { data?: unknown[]; isPending: boolean; isError: boolean }) => !query.isPending && !query.isError && (query.data ?? []).length === 0;

function ClientAgingBlock() {
  const arAging = useArAgingSnapshot();
  const finance = useFinancePosition(true);
  const { data: clientCompanies } = useCompanyOptions(undefined, 'Client');
  const clientCompanyIds = React.useMemo(() => (clientCompanies ?? []).map((company) => company.id), [clientCompanies]);
  const { customerLinks } = useCompanyCollections(clientCompanyIds);
  const pmo = finance.position.receivablesAgeing;
  if (snapshotEmpty(arAging) && finance.isPending) return <ListState variant="loading" shape="cards" rows={2} />;
  if (snapshotEmpty(arAging) && !finance.isError && Object.keys(pmo).length > 0) return <PmoAgeing kind="receivables" values={pmo} noDueDateCounts={finance.position.receivablesNoDueDateCounts} />;
  return <AccountingSnapshotsSection showActuals={false} showApAging={false} showArAging embedded actuals={[]} apAging={[]} arAging={arAging.data ?? []} arAgingPending={arAging.isPending} arAgingError={arAging.isError} onRetryArAging={() => void arAging.refetch()} customerLinks={customerLinks} />;
}

function PayablesAndActuals() {
  const actuals = useActualsSnapshot();
  const apAging = useApAgingSnapshot();
  const finance = useFinancePosition(true);
  const projects = useProjectPickerOptions();
  const projectNames = React.useMemo(() => new Map((projects.data ?? []).map((project) => [project.id, projectDisplayName(project)])), [projects.data]);
  // L12(b): the same payables ageing as the finance hub — linked accounting documents read, unknown balances counted by age.
  const payables = usePayablesPosition(finance.position, true);
  const pmo = payables.payablesAgeing;
  const pmoStandsIn = snapshotEmpty(apAging) && !finance.isPending && !finance.isError && (Object.keys(pmo).length > 0 || Object.keys(payables.payablesUnknownAgeing).length > 0);
  return <>
    <AccountingSnapshotsSection showActuals actualsCollapsed showApAging={!pmoStandsIn} showArAging={false} actualProjectNames={projectNames} actuals={actuals.data ?? []} actualsPending={actuals.isPending} actualsError={actuals.isError} onRetryActuals={() => void actuals.refetch()} apAging={apAging.data ?? []} apAgingPending={apAging.isPending || (snapshotEmpty(apAging) && finance.isPending)} apAgingError={apAging.isError} onRetryApAging={() => void apAging.refetch()} arAging={[]} />
    {pmoStandsIn && <Card><div className="p-4"><PmoAgeing kind="payables" values={pmo} unknownCounts={payables.payablesUnknownAgeing} /></div></Card>}
  </>;
}

/** Ageing and accounting snapshots for the finance role: its analysis, kept behind the "Analysis" heading. */
export function FinanceAnalysis() {
  return <div className="grid gap-[var(--space-panel-gap)]"><ClientAgingBlock /><PayablesAndActuals /></div>;
}
