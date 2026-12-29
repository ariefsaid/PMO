import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { AutoPagedDataTable } from '@/src/components/templates/table/AutoPagedDataTable';
import React, { Suspense, useCallback, useMemo, useRef, useState } from 'react';
import { lazyWithPreload } from '@/src/lib/lazyWithPreload';
import { Avatar } from '@/src/components/blocks/Avatar';
import { EarnedAgainstContract, EarnedInvoicedTrend } from '@/src/components/reports/ReportCharts';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { ProgressBar } from '@/src/components/blocks/figures';
import { ListPage } from '@/src/components/templates/ListPage';
import { TextField, DateField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { usePermission } from '@/src/auth/usePermission';
import { FinanceAccessDenied } from '@/src/components/finance/FinanceAccessDenied';
import { useFinanceAccess } from '@/src/components/finance/useFinanceAccess';
import { useAuth } from '@/src/auth/useAuth';
import { useManagementPack } from '@/src/hooks/useManagementPack';
import { useProjectsDelivery } from '@/src/hooks/useProjectsDelivery';
import { useExport } from '@/src/components/export/useExport';
import { BoardPackAction } from '@/src/components/reports/BoardPackAction';
import ManagementPackEarned from '@/pages/ManagementPackEarned';
import { leftToBillNoValueNote } from '@/src/lib/reports/leftToBillNoValueNote';
import {
  fromCents,
  leftToBillSummaryAt,
  rowInvoicedToDate,
  selectBilledWorkCumulative,
  selectBilledWorkInPeriod,
  selectBilledWorkOpening,
  unpricedIn,
  type BilledWorkTotal,
  type PackMonth,
  type PackRow,
  type PackTotalsMonth,
} from '@/src/lib/reports/managementPack';
import {
  buildManagementPackExport, managementPackFileStem, type ManagementPackExportLabels,
} from '@/src/lib/reports/managementPackExport';
import { monthInputToIso } from '@/src/lib/reports/months';
import { formatMonthYearShort, formatNumberMax2, formatTableMoney } from '@/src/lib/format';
import { useOrgCurrencyState } from '@/src/hooks/useOrgCurrency';
import { moneyTileProps } from '@/src/components/finance/moneyTile';
import { FigureHiddenLine, FigureScope } from '@/src/components/blocks/figures';
import { useFigureReport, type HiddenFigure } from '@/src/components/blocks/figures';
import { KPIRow, KPITile } from '@/src/components/blocks/figures';
import { ViewToggle } from '@/src/components/blocks/ViewToggle';
import { PROGRESS_RECORDABLE_PROJECT_STATUSES } from '@/src/lib/dashboardConstants';

import { DataTable, MenuButton, Toolbar, type Column } from '@/src/components/templates/table';
import { SettledText } from '@/src/components/templates/table/SettledText';
const RecordProgressModal = lazyWithPreload(() => import('@/src/components/reports/RecordProgressModal').then((module) => ({ default: module.RecordProgressModal })));
type Measure = 'recognisedToDate' | 'invoicedToDate' | 'unbilled' | 'leftToBill';
type TotalsMeasure = 'planned' | 'recognised' | 'invoiced' | 'unbilled' | 'leftToBill';
type TotalsRow = PackTotalsMonth & { currency: string };

const ManagementPackFigureReasons: React.FC<{ figures: HiddenFigure[] }> = ({ figures }) => {
  useFigureReport(figures);
  return null;
};

const TOTALS_MEASURES: TotalsMeasure[] = ['planned', 'recognised', 'invoiced', 'unbilled', 'leftToBill'];
const monthLabel = (iso: string) => formatMonthYearShort(iso);
const money = (cents: number | null, currency: string) =>
  cents === null ? '—' : formatTableMoney(fromCents(cents), currency) ?? '—';

const shortMonth = (iso: string) => monthLabel(iso).split(/\s+/)[0] ?? monthLabel(iso);

interface ActionCellProps {
  row: PackRow;
  canRecord: (row: PackRow) => boolean;
  onExportRow: (row: PackRow) => void;
  navigate: (to: string) => void;
  setProgressFor: (row: PackRow) => void;
  ariaLabel: string;
  labels: {
    openProject: string;
    viewInvoices: string;
    recordProgress: string;
    exportRow: string;
  };
}

const ActionCell: React.FC<ActionCellProps> = React.memo(({
  row,
  canRecord,
  onExportRow,
  navigate,
  setProgressFor,
  ariaLabel,
  labels,
}) => {
  const items = useMemo(() => [
    ...(row.projectId ? [{ label: labels.openProject, onClick: () => navigate(`/projects/${row.projectId}`) }] : []),
    { label: labels.viewInvoices, onClick: () => navigate(row.projectId ? `/finance/receivables?project=${encodeURIComponent(row.projectId)}` : '/finance/receivables?attribution=unassigned') },
    ...(canRecord(row) ? [{ label: labels.recordProgress, onClick: () => setProgressFor(row) }] : []),
    { label: labels.exportRow, onClick: () => onExportRow(row) },
  ], [row, canRecord, onExportRow, navigate, setProgressFor, labels]);

  return <MenuButton ariaLabel={ariaLabel} items={items} />;
});

type InvoiceCountStatus = 'error' | 'success';

function getInvoiceCountExportValue(
  status: InvoiceCountStatus,
  count: number,
): number | string {
  return status === 'success' ? count : '';
}

const ManagementPack: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const { t } = useTranslation();
  const may = usePermission();
  const { canView: canViewFinance } = useFinanceAccess();
  const navigate = useNavigate();
  const { currentUser } = useAuth();
  const [params, setParams] = useSearchParams();
  const label: Record<Measure | TotalsMeasure, string> = useMemo(() => ({
    planned: t('managementPack.col.planned', 'Planned'),
    recognised: t('managementPack.col.recognised', 'Recognised'),
    invoiced: t('managementPack.col.invoiced', 'Invoiced'),
    unbilled: t('financeHub:managementPack.col.doneNotYetBilled', 'Done, not yet billed'),
    recognisedToDate: t('managementPack.col.recognisedToDate', 'Recognised to date'),
    invoicedToDate: t('managementPack.col.invoicedToDate', 'Invoiced to date'),
    leftToBill: t('financeHub:managementPack.col.leftToBill', 'Left to bill'),
  }), [t]);
  const range = { from: monthInputToIso(params.get('from') ?? ''), to: monthInputToIso(params.get('to') ?? '') };
  const { data: pack, isPending, isError, error, refetch } = useManagementPack(range);
  const currencyState = useOrgCurrencyState();
  const orgCurrency = currencyState.isResolved ? currencyState.currency : null;
  const { exportTable, busy } = useExport();
  const [progressFor, setProgressFor] = useState<PackRow | null>(null);
  const [monthlyTotalsExpanded, setMonthlyTotalsExpanded] = useState(false);
  const search = params.get('q') ?? '';
  // Delivery feeds only the Record progress modal: read it for the project being recorded, when it opens.
  const { data: delivery } = useProjectsDelivery(progressFor?.projectId ? [progressFor.projectId] : []);
  // 3019: the pack carries the manager names and the invoice counts, so the page reads no other list.
  const invoiceCountStatus: InvoiceCountStatus = pack?.invoiceCounts === undefined ? 'error' : 'success';
  const invoiceCounts = useMemo(() => pack?.invoiceCounts ?? new Map<string, number>(), [pack?.invoiceCounts]);
  const refetchInvoiceCounts = refetch;
  const invoiceCountsUnavailableLabel = t('financeHub:managementPack.invoiceCountsUnavailable', 'Unavailable');
  const retryInvoiceCountsLabel = t('financeHub:managementPack.retryInvoiceCounts', 'Retry invoice counts');

  const state: 'loading' | 'error' | 'empty' | undefined = isError
    ? 'error'
    : isPending
      ? 'loading'
      : pack && pack.rows.length === 0
        ? 'empty'
        : undefined;
  const invalidRange = (error as { code?: string } | null)?.code === '22023';
  const leftToBillCellReason = t('financeHub:managementPack.figures.leftToBillUnknownReason', 'A foreign-currency invoice needs reconciliation before this amount can be known.');
  const unpricedReason = t('financeHub:managementPack.figures.unpricedReason', 'An invoice in this period has no amount yet.');
  // #2203: held contracts with no value are left out of Left to bill and said beside it, in one sentence everywhere.
  const noValueNote = useCallback((count: number) => leftToBillNoValueNote(t, count), [t]);
  const withNoValueNote = (amount: React.ReactNode, count: number) => count > 0
    ? <>{amount}<span className="block text-control text-muted-foreground">{noValueNote(count)}</span></>
    : amount;

  const setParam = (key: 'from' | 'to' | 'q', value: string) => setParams((current) => {
    const next = new URLSearchParams(current);
    if (value) next.set(key, value);
    else next.delete(key);
    return next;
  }, { replace: true });
  const setMonth = (key: 'from' | 'to', value: string) => setParam(key, monthInputToIso(value) ? value : '');

  const exportLabels: ManagementPackExportLabels = {
    period: t('financeHub:managementPack.col.period', 'Period'),
    projectNumber: t('managementPack.col.projectNumber', 'Project number'),
    project: t('managementPack.col.project', 'Project'),
    client: t('managementPack.col.client', 'Client'),
    currency: t('managementPack.col.currency', 'Currency'),
    taxBasis: t('managementPack.col.taxBasis', 'Tax basis'),
    planned: label.planned,
    recognised: label.recognised,
    invoicedByMonth: t('managementPack.col.invoiced', 'Invoiced'),
    selectedPeriod: t('financeHub:managementPack.figures.billedWorkInPeriod', 'Invoiced in period'),
    opening: t('financeHub:managementPack.figures.openingBilledWork', 'Opening invoiced'),
    selectedPeriodRow: t('financeHub:managementPack.export.selectedPeriodTotal', 'Selected period total'),
    openingRow: t('financeHub:managementPack.export.opening', 'Opening'),
    recognisedToDate: label.recognisedToDate,
    invoicedToDate: label.invoicedToDate,
    unbilled: label.unbilled,
    leftToBill: label.leftToBill,
    leftToBillNoValue: noValueNote,
    basis: t('managementPack.col.basis', 'Basis'),
    taxBasisValue: t('tax.basis.exclusive', 'excl. tax'),
    unassigned: t('managementPack.unassigned', 'Unassigned'),
    total: t('managementPack.total', 'Total'),
    basisInvoiced: t('managementPack.basis.invoiced', 'Invoiced'),
    basisProgress: t('managementPack.basis.progressShort', 'Progress'),
    basisEarned: t('financeHub:managementPack.basisEarned', 'Earned value'),
  };
  // One Export (long-format CSV, one row per project × month with its currency and tax basis).
  const packRef = useRef(pack);
  packRef.current = pack;

  const exportLabelsRef = useRef(exportLabels);
  exportLabelsRef.current = exportLabels;

  const onExport = useCallback(() => {
    const currentPack = packRef.current;
    if (currentPack) void exportTable(buildManagementPackExport(currentPack, exportLabelsRef.current), managementPackFileStem(currentPack), 'csv');
  }, [exportTable]);

  const onExportRow = useCallback((row: PackRow) => {
    const currentPack = packRef.current;
    if (!currentPack) return;
    void exportTable(buildManagementPackExport({ ...currentPack, rows: [row], totals: [] }, exportLabelsRef.current),
      `${managementPackFileStem(currentPack)}_${row.projectNumber ?? row.projectName ?? 'row'}`, 'csv');
  }, [exportTable]);

  const canRecord = useCallback((row: PackRow) =>
    // R-004: the project's PM records progress too; may('edit','projectProgress') carries that rule.
    row.kind === 'contract' &&
    PROGRESS_RECORDABLE_PROJECT_STATUSES.has(row.projectStatus ?? '') &&
    !!row.projectId &&
    may('edit', 'projectProgress', { currentUserId: currentUser?.id ?? null, record: { project_manager_id: row.projectManagerId } }),
    [may, currentUser?.id]);

  // C4 + Unknowable-Is-Not-Zero: an unknown Left to bill is an explained dash (reason on hover and for screen
  // readers), never the word "Unavailable" as a value; the page states the reason once with its fix link.
  const leftToBillUnknown = useMemo(
    () => (
      <span title={leftToBillCellReason}>
        —<span className="sr-only"> {leftToBillCellReason}</span>
      </span>
    ),
    [leftToBillCellReason],
  );
  // An invoiced total that includes an invoice with no amount yet is unknown: an explained dash, never a partial sum.
  const unpricedUnknown = useMemo(
    () => (
      <span title={unpricedReason}>
        —<span className="sr-only"> {unpricedReason}</span>
      </span>
    ),
    [unpricedReason],
  );

  const last = pack ? pack.months.length - 1 : -1;
  const measureCell = useCallback((key: Measure) => (row: PackRow) => {
    const m = last >= 0 ? row.months[last] : null;
    const value = !m ? null : key === 'invoicedToDate' ? rowInvoicedToDate(row, m) : m[key];
    return (
      <span data-testid={`pack-cell-${key}`} className="tabular text-right text-control">
        {key === 'leftToBill' && row.holdsContract && !row.contractValueMissing && value === null ? leftToBillUnknown
          : key === 'invoicedToDate' && m && value === null ? unpricedUnknown : money(value, row.currency)}
        {key === 'unbilled' && value !== null && value < 0 && (
          <span className="ml-1 text-control text-muted-foreground">{t('managementPack.billedAhead', 'billed ahead')}</span>
        )}
      </span>
    );
  }, [leftToBillUnknown, unpricedUnknown, t, last]);

  const filteredRows = (pack?.rows ?? []).filter((row) => {
    const pmName = row.projectManagerName ?? '';
    const haystack = [row.projectName, row.projectNumber, row.clientName, pmName, row.currency].filter(Boolean).join(' ').toLocaleLowerCase();
    return haystack.includes(search.trim().toLocaleLowerCase());
  });
  const latestMonth = (row: PackRow) => row.months[row.months.length - 1] ?? null;
  const invoiceCountFor = useCallback((row: PackRow) => invoiceCounts.get(`${row.projectId ?? ''}|${row.currency}`) ?? 0, [invoiceCounts]);
  // O11: when no contract row has recorded progress the whole column would read "Invoiced basis";
  // the page says it once instead and the column is left out.
  const anyProgress = (pack?.rows ?? []).some((row) => row.kind === 'contract' && row.latestProgress != null);
  const packTo = pack?.to;

  const actionLabels = useMemo(() => ({
    openProject: t('financeHub:managementPack.openProject', 'Open project'),
    viewInvoices: t('financeHub:managementPack.viewInvoices', 'View invoices'),
    recordProgress: t('managementPack.recordProgress', 'Record progress'),
    exportRow: t('financeHub:managementPack.exportRow', 'Export current line'),
  }), [t]);

  const columns = useMemo<Column<PackRow>[]>(() => [
    {
      key: 'project',
      header: t('managementPack.col.project', 'Project'),
      kind: 'primary',
      size: 180,
      primaryTitle: (row) => row.kind === 'unassigned' ? t('managementPack.unassigned', 'Unassigned') : row.projectName ?? '',
      cell: (row) =>
        row.kind === 'unassigned' ? (
          <StatusPill variant="neutral">{t('managementPack.unassigned', 'Unassigned')}</StatusPill>
        ) : (
          <span className="flex items-center gap-2">
            {row.projectManagerId && <Avatar name={row.projectManagerName ?? t('financeHub:managementPack.projectManager', 'Project manager')} size="xs" />}
            <span>{row.projectName}</span>
          </span>
        ),
      secondaryCell: (row) =>
        row.kind === 'unassigned'
          ? undefined
          : row.kind === 'otherCurrency'
            ? t('managementPack.otherCurrency', 'Invoiced in {{currency}}, not the contract currency', { currency: row.currency })
            : <span className="flex flex-col text-control text-muted-foreground">
                {row.projectNumber && <span>{row.projectNumber}</span>}
                {row.clientName && <span>{row.clientName}</span>}
              </span>,
    },
    ...(!anyProgress ? [] : [{
      key: 'progress',
      header: t('financeHub:managementPack.col.progress', 'Progress'),
      kind: 'percent',
      size: 120,
      cell: (row) => {
        if (row.kind !== 'contract') return <span className="text-muted-foreground">—</span>;
        const latest = row.latestProgress;
        const missingLatest = latest?.month !== packTo;
        return (
          <span className="flex min-w-0 flex-col gap-1">
            {latest ? <ProgressBar value={latest.pctComplete} tone={latest.pctComplete <= 90 ? 'primary' : latest.pctComplete <= 100 ? 'warning' : 'destructive'} compact aria-label={t('financeHub:managementPack.progressValue', 'Progress {{percent}}%', { percent: formatNumberMax2(latest.pctComplete) })} /> : <span className="text-control text-muted-foreground">{t('financeHub:hub.fix.reports.invoicedBasis', 'Invoiced basis')}</span>}
            {latest && <span className="whitespace-nowrap text-control text-muted-foreground"><span>{t('financeHub:managementPack.progressComplete', '{{percent}}% complete', { percent: formatNumberMax2(latest.pctComplete) })}</span><span> · {shortMonth(latest.month)}</span></span>}
            {latest && missingLatest && packTo && <StatusPill variant="warn">{t('financeHub:hub.fix.reports.noProgressForMonth', { defaultValue: 'No entry for {{month}}', month: shortMonth(packTo) })}</StatusPill>}
          </span>
        );
      },
    } satisfies Column<PackRow>]),
    {
      key: 'contract',
      header: t('managementPack.col.contract', 'Contract'),
      kind: 'money',
      align: 'num',
      // N2: wide enough for a full IDR figure so neighbouring totals never touch.
      size: 135,
      minSize: 135,
      cell: (row) => (
        <span data-testid="pack-cell-contract" className="tabular text-right text-control">
          {row.contractValueMissing ? "—" : money(row.contractNet, row.currency)}
        </span>
      ),
    },
    ...(['recognisedToDate', 'invoicedToDate', 'unbilled', 'leftToBill'] as Measure[]).map((k): Column<PackRow> => ({
      key: k,
      header: k === 'recognisedToDate' ? t('financeHub:managementPack.col.earned', 'Recognised revenue') : k === 'invoicedToDate' ? t('managementPack.col.invoiced', 'Invoiced') : label[k],
      kind: 'money', align: 'num', size: 120, minSize: 120, cell: measureCell(k),
    })),
    {
      key: 'invoiceCount',
      header: t('financeHub:managementPack.col.invoices', 'Invoices'),
      kind: 'number',
      align: 'num',
      size: 96,
      cell: (row) => (
        <span data-testid="pack-cell-invoices" className="tabular">
          {invoiceCountStatus === 'error' ? (
            invoiceCountsUnavailableLabel
          ) : (
            invoiceCountFor(row)
          )}
        </span>
      ),
      exportValue: (row) => getInvoiceCountExportValue(invoiceCountStatus, invoiceCountFor(row)),
    },
    {
      key: 'actions',
      header: <span className="sr-only">{t('managementPack.actions', 'Actions')}</span>,
      kind: 'actions',
      size: 52,
      cell: (row) => (
        <ActionCell
          row={row}
          canRecord={canRecord}
          onExportRow={onExportRow}
          navigate={navigate}
          setProgressFor={setProgressFor}
          ariaLabel={t('financeHub:managementPack.actionsForProject', 'Actions for {{project}}', { project: row.projectName ?? t('managementPack.unassigned', 'Unassigned') })}
          labels={actionLabels}
        />
      ),
    },
  ], [
    t,
    anyProgress,
    packTo,
    label,
    measureCell,
    invoiceCountStatus,
    invoiceCountsUnavailableLabel,
    invoiceCountFor,
    canRecord,
    onExportRow,
    navigate,
    setProgressFor,
    actionLabels,
  ]);

  // T10: one total row per currency (never summed across currencies) — cumulative figures at the as-at
  // month from the pack's own per-currency totals; the contract total adds only rows that carry a contract.
  const projectTotals = [...new Set(filteredRows.map((row) => row.currency))].map((currency) => {
    const rows = filteredRows.filter((r) => r.currency === currency);
    const contracts = rows.filter((r) => r.contractNet !== null);
    const ms = rows.map(latestMonth).filter((m): m is PackMonth => !!m);
    const contractTotal = contracts.reduce((sum, r) => sum + (r.contractNet ?? 0), 0);
    const sum = (key: 'recognisedToDate' | 'invoicedToDate' | 'unbilled' | 'invoiceCountToDate') => ms.reduce((total, month) => total + month[key], 0);
    const month = pack?.months[last];
    const leftToBill = month ? leftToBillSummaryAt(contracts, currency, month) : null;
    return {
      key: currency,
      label: `${t('managementPack.total', 'Total')} · ${currency}`,
      values: {
        contract: contracts.length > 0 ? money(contractTotal, currency) : null,
        recognisedToDate: money(sum('recognisedToDate'), currency),
        invoicedToDate: pack && unpricedIn(pack, currency, null, pack.to.slice(0, 7)) ? unpricedUnknown : money(sum('invoicedToDate'), currency),
        unbilled: money(sum('unbilled'), currency),
        leftToBill: leftToBill === null || leftToBill.cents === null ? leftToBillUnknown : withNoValueNote(money(leftToBill.cents, currency), leftToBill.noValueCount),
        invoiceCount:
          invoiceCountStatus === 'error' ? (
            invoiceCountsUnavailableLabel
          ) : (
            filteredRows.reduce((total, row) => total + invoiceCountFor(row), 0)
          ),
        // An unknown row makes the currency total unknown too: left out, explained by the note below the table.
      } as Record<string, React.ReactNode>,
    };
  });

  const totalsRows: TotalsRow[] = (pack?.totals ?? []).flatMap((tot) =>
    tot.months.map((m) => ({ ...m, currency: tot.currency })),
  );
  const earnedBars = (pack && last >= 0 ? filteredRows : []).flatMap((row) => {
    const m = row.months[last];
    return row.kind === 'contract' && row.contractNet != null && m ? [{ key: row.key, name: row.projectName ?? row.projectNumber ?? '—', currency: row.currency, contract: row.contractNet, earned: m.recognisedToDate - m.otherToDate }] : [];
  });
  const trendCurrencies = (pack?.totals ?? []).filter((tot) => tot.months.length >= 3);
  const totalsColumns: Column<TotalsRow>[] = [
    { key: 'month', header: t('managementPack.col.month', 'Month'), kind: 'date', size: 120, cell: (r) => monthLabel(r.month) },
    {
      key: 'currency',
      header: t('managementPack.col.currency', 'Currency'),
      kind: 'text',
      size: 100,
      cell: (r) => r.currency,
    },
    ...TOTALS_MEASURES.map((k): Column<TotalsRow> => ({
      key: k,
      header: label[k],
      kind: 'money',
      align: 'num',
      size: 140,
      cell: (r) => (
        <span className="tabular text-right text-control">
          {k === 'leftToBill' && r.leftToBill === null
            ? leftToBillUnknown
            : k === 'leftToBill' ? withNoValueNote(money(r.leftToBill, r.currency), r.leftToBillNoValue)
            : k === 'invoiced' && pack && unpricedIn(pack, r.currency, r.month.slice(0, 7), r.month.slice(0, 7)) ? unpricedUnknown : money(r[k], r.currency)}
        </span>
      ),
    })),
  ];
  const sortedTotals = [...(pack?.totals ?? [])].sort((left, right) => left.currency === orgCurrency ? -1 : right.currency === orgCurrency ? 1 : left.currency.localeCompare(right.currency));
  const latestTotals = sortedTotals.flatMap((tot) => {
    const month = tot.months[tot.months.length - 1];
    if (!month) return [];
    return [{ currency: tot.currency, month }];
  });
  const homeCurrency = orgCurrency ?? 'IDR';
  const selectedPeriod = selectBilledWorkInPeriod(pack, pack?.from.slice(0, 7) ?? null, pack?.to.slice(0, 7) ?? null);
  const cumulativeBilledWork = selectBilledWorkCumulative(pack, pack?.to.slice(0, 7) ?? null);
  const openingBilledWork = selectBilledWorkOpening(pack, pack?.from.slice(0, 7) ?? null);
  const recognisedRevenueLabel = t('financeHub:managementPack.figures.earnedToDate', 'Recognised revenue');
  // The basis of recognised revenue, read from the rows already in the pack: a recorded 0% is a real zero on a progress basis.
  const recognisedBases = new Set((pack?.rows ?? []).flatMap((row) => row.kind === 'contract' && row.currency === homeCurrency && row.months.length > 0 ? [row.months[row.months.length - 1]!.basis] : []));
  const recognisedBasisCaption = !pack ? '' : recognisedBases.size > 1
    ? t('financeHub:managementPack.figures.basisMixed', 'Progress or invoiced basis')
    : recognisedBases.has('progress')
      ? t('financeHub:managementPack.figures.basisProgress', 'By progress, {{month}}', { month: monthLabel(pack.to) })
      : recognisedBases.has('earned')
        ? t('financeHub:managementPack.figures.basisEarned', 'By earned value, {{month}}', { month: monthLabel(pack.to) })
        : t('financeHub:managementPack.figures.basisInvoiced', 'Follows invoiced amount');
  const heldContractValue = (pack?.rows ?? []).reduce((sum, row) => sum + (row.holdsContract && !row.contractValueMissing && row.currency === homeCurrency ? row.contractNet ?? 0 : 0), 0);
  // A real zero says why: the basis that produced it.
  const recognisedZeroCaption = !pack ? '' : recognisedBases.size > 1
    ? t('financeHub:managementPack.figures.zeroMixed', 'Nothing recognised yet')
    : recognisedBases.has('progress')
      ? t('financeHub:managementPack.figures.zeroProgress', 'By progress 0%, {{month}}', { month: monthLabel(pack.to) })
      : recognisedBases.has('earned')
        ? t('financeHub:managementPack.figures.zeroEarned', 'Earned value 0')
        : t('financeHub:managementPack.figures.invoicedToDateZeroCaption', 'No invoices yet');
  const figureSpecs: Array<{
    key: string;
    label: string;
    help: string;
    amount?: (month: PackTotalsMonth) => number | null;
    reading?: readonly BilledWorkTotal[];
    /** One basis caption of 6 words or fewer. `zero` is a real zero: the caption then says why it is zero. */
    caption?: (month: PackTotalsMonth, currency: string, zero: boolean) => string;
  }> = [
    {
      key: 'earnedToDate',
      label: recognisedRevenueLabel,
      help: t('financeHub:managementPack.figures.earnedToDateHelp', 'Cumulative recognised revenue through the as-at month. The caption names the basis.'),
      amount: (month) => month.recognisedToDate,
      caption: (_month, _currency, zero) => zero ? recognisedZeroCaption : recognisedBasisCaption,
    },
    {
      key: 'earnedNotInvoiced',
      label: t('financeHub:managementPack.figures.doneNotYetBilled', 'Done, not yet billed'),
      help: t('financeHub:managementPack.figures.doneNotYetBilledHelp', 'Earned to date minus invoiced to date, using the report’s revenue recognition basis.'),
      amount: (month) => month.unbilled,
      caption: (_month, _currency, zero) => zero
        ? t('financeHub:managementPack.figures.doneNotYetBilledZeroCaption', 'Recognised equals invoiced')
        : t('financeHub:managementPack.figures.doneNotYetBilledCaption', 'Recognised less invoiced'),
    },
    {
      key: 'billedWorkInPeriod',
      label: t('financeHub:managementPack.figures.billedWorkInPeriod', 'Invoiced in period'),
      help: t('financeHub:managementPack.figures.billedWorkInPeriodHelp', 'Invoice value dated inside the selected months, before tax.'),
      reading: selectedPeriod,
      caption: (_month, _currency, zero) => !pack ? '' : zero
        ? t('financeHub:managementPack.figures.billedWorkInPeriodZeroCaption', 'No invoices in period')
        : t('financeHub:managementPack.figures.billedWorkInPeriodCaption', 'Invoices {{from}} – {{to}}', { from: monthLabel(pack.from), to: monthLabel(pack.to) }),
    },
    {
      key: 'invoicedToDate',
      label: t('financeHub:managementPack.figures.invoicedToDate', 'Invoiced to date'),
      help: t('financeHub:managementPack.figures.invoicedToDateHelp', 'Cumulative invoice value from all history through the as-at month, before tax. The table lists the invoice count per project.'),
      amount: (month) => month.invoicedToDate,
      reading: cumulativeBilledWork,
      caption: (_month, _currency, zero) => !pack ? '' : zero
        ? t('financeHub:managementPack.figures.invoicedToDateZeroCaption', 'No invoices yet')
        : t('financeHub:managementPack.figures.invoicedToDateCaption', 'All history to {{month}}', { month: monthLabel(pack.to) }),
    },
    {
      key: 'openingBilledWork',
      label: t('financeHub:managementPack.figures.openingBilledWork', 'Opening invoiced'),
      help: t('financeHub:managementPack.figures.openingBilledWorkHelp', 'Invoice value from all history before the first selected month, before tax.'),
      reading: openingBilledWork,
      caption: (_month, _currency, zero) => pack
        ? zero
          ? t('financeHub:managementPack.figures.openingZeroCaption', 'No invoices before {{month}}', { month: monthLabel(pack.from) })
          : t('financeHub:managementPack.figures.openingCaption', 'Invoices before {{month}}', { month: monthLabel(pack.from) })
        : '',
    },
    {
      key: 'leftToBill',
      label: t('financeHub:managementPack.figures.leftToBill', 'Left to bill'),
      help: t('financeHub:managementPack.figures.leftToBillHelp', 'Signed contract value minus invoiced to date; unavailable if a foreign-currency invoice needs reconciliation.'),
      amount: (month) => month.leftToBill,
      // Counted over the currencies the tile shows (an unknown currency is not on it).
      caption: (_month, _currency, zero) => {
        const count = latestTotals.reduce((sum, { month }) => sum + (month.leftToBill === null ? 0 : month.leftToBillNoValue), 0);
        if (count > 0) return noValueNote(count);
        // "Fully invoiced" only when a held contract has a value; a zero with no contract value says nothing of the kind.
        return zero && heldContractValue > 0
          ? t('financeHub:managementPack.figures.leftToBillZeroCaption', 'Contract fully invoiced')
          : t('financeHub:managementPack.figures.leftToBillCaption', 'Contract less invoiced');
      },
    },
  ];
  /** One row of four tiles: the home currency is the figure, another currency a second line; unknown in the home currency hides the tile. */
  const tileFor = (spec: (typeof figureSpecs)[number]) => {
    const byCurrency: Record<string, number> = {};
    // A reading may report a currency with no totals series (billed only on unlisted projects, or only unpriced).
    const currencies = [...new Set([...latestTotals.map(({ currency }) => currency), ...(spec.reading ?? []).map((row) => row.currency)])];
    for (const currency of currencies) {
      const reading = spec.reading?.find((row) => row.currency === currency)?.amount;
      const month = latestTotals.find((row) => row.currency === currency)?.month;
      const cents = spec.reading
        ? reading === undefined || reading === null ? null : Math.round(reading * 100)
        : month ? spec.amount?.(month) ?? null : null;
      if (cents === null) { if (currency === homeCurrency) return null; continue; }
      byCurrency[currency] = Math.round(cents);
    }
    if (Object.keys(byCurrency).length === 0) return null;
    // Billed ahead (every shown currency negative): the figure is named for what it is and shows the positive amount.
    const billedAhead = spec.key === 'earnedNotInvoiced' && Object.values(byCurrency).every((cents) => cents < 0);
    const shown = billedAhead ? Object.fromEntries(Object.entries(byCurrency).map(([currency, cents]) => [currency, -cents])) : byCurrency;
    return { ...moneyTileProps(shown, homeCurrency), billedAhead, zero: Object.values(byCurrency).every((cents) => cents === 0) };
  };
  /** A billed-work reading with a currency whose invoice has no amount yet. */
  const unpricedSpec = (spec: (typeof figureSpecs)[number]) => spec.reading?.some((row) => row.amount === null) ?? false;
  const homeMonth = latestTotals.find(({ currency }) => currency === homeCurrency)?.month ?? latestTotals[0]?.month;
  const leftToBillUnknownSomewhere = latestTotals.some(({ month }) => month.leftToBill === null)
    || filteredRows.some((row) => row.holdsContract && !row.contractValueMissing && latestMonth(row)?.leftToBill === null);
  const showFigures = Boolean(pack) && !isError && latestTotals.length > 0;
  const leftToBillFigure = figureSpecs.find((spec) => spec.key === 'leftToBill');
  const leftToBillFigureHidden = leftToBillFigure ? tileFor(leftToBillFigure) === null : false;
  const reviewInvoices = { to: '/finance/receivables', label: t('financeHub:managementPack.reviewInvoices', 'Review invoices') };
  const figureReasons: HiddenFigure[] = [
    ...(leftToBillUnknownSomewhere && !leftToBillFigureHidden
      ? [{ label: t('financeHub:managementPack.figures.leftToBill', 'Left to bill'), reason: t('financeHub:managementPack.figures.leftToBillCaveat', 'unreconciled foreign-currency invoices are not included'), link: reviewInvoices, caveat: true }]
      : []),
    // A shown billed figure that leaves out a currency whose invoice has no amount yet; a hidden one reports itself.
    ...figureSpecs.filter((spec) => unpricedSpec(spec) && tileFor(spec) !== null)
      .map((spec) => ({ label: spec.label, reason: t('financeHub:managementPack.figures.unpricedCaveat', 'an invoice with no amount yet is not included'), link: reviewInvoices, caveat: true })),
    ...(pack && pack.undatedInvoiceCount > 0
      ? [{ label: '', reason: t('managementPack.undated', '{{count}} undated invoices are not included', { count: pack.undatedInvoiceCount }), caveat: true }]
      : []),
  ];

  if (!canViewFinance) return <FinanceAccessDenied surface="reports" />;

  const billedAheadLabel = t('financeHub:managementPack.figures.billedAhead', 'Billed ahead');
  const billedAheadHelp = t('financeHub:managementPack.figures.billedAheadHelp', 'Invoiced to date minus recognised revenue. Billing is ahead of the revenue recognised.');
  const billedAheadCaption = t('financeHub:managementPack.figures.billedAheadCaption', 'Invoiced exceeds recognised revenue');
  const reportFigures = isPending && !pack ? (
        <KPIRow dashboardCount={figureSpecs.length} aria-label={t('financeHub:managementPack.figures.title', 'Report figures')} className="min-[900px]:grid-flow-row min-[900px]:grid-cols-3 min-[900px]:auto-cols-auto">
          {figureSpecs.map((spec) => <KPITile key={spec.key} loading tone="blue" icon="grid" label={spec.label} value="" />)}
        </KPIRow>
      ) : isError && !invalidRange ? (
        // A failed read keeps the six figures in place, each with the failure and Retry, so the page keeps its shape.
        <KPIRow dashboardCount={figureSpecs.length} aria-label={t('financeHub:managementPack.figures.title', 'Report figures')} className="min-[900px]:grid-flow-row min-[900px]:grid-cols-3 min-[900px]:auto-cols-auto">
          {figureSpecs.map((spec) => <KPITile key={spec.key} testId={`pack-figure-${spec.key}`} error onRetry={() => { void refetch(); }} tone="blue" icon="grid" label={spec.label} value={null} />)}
        </KPIRow>
      ) : showFigures && homeMonth && (
        <KPIRow dashboardCount={figureSpecs.length} aria-label={t('financeHub:managementPack.figures.title', 'Report figures')} className="min-[900px]:grid-flow-row min-[900px]:grid-cols-3 min-[900px]:auto-cols-auto">
          {figureSpecs.map((spec) => {
            const tile = tileFor(spec);
            return (
              <KPITile
                key={spec.key}
                testId={`pack-figure-${spec.key}`}
                icon="grid"
                tone="blue"
                keepWhenUnknown
                label={tile?.billedAhead ? billedAheadLabel : spec.label}
                helpLabel={tile?.billedAhead ? billedAheadLabel : spec.label}
                help={tile?.billedAhead ? billedAheadHelp : spec.help}
                value={tile?.value ?? null}
                exactValue={tile?.exactValue}
                caption={tile ? tile.billedAhead ? billedAheadCaption : spec.caption?.(homeMonth, homeCurrency, tile.zero) : undefined}
                captionWrap
                unavailableReason={tile ? undefined : spec.key === 'leftToBill' ? leftToBillCellReason : unpricedSpec(spec) ? unpricedReason : t('financeHub:managementPack.figures.unknownReason', 'a foreign-currency invoice needs reconciliation')}
                hiddenLink={spec.key === 'leftToBill' || unpricedSpec(spec) ? reviewInvoices : { to: '/finance/receivables', label: t('financeHub:managementPack.figures.reconcile', 'Open invoices') }}
              />
            );
          })}
        </KPIRow>
      );

  return (
    <FigureScope>
    <ListPage
      dashboard={!embedded}
      forceFrame={!embedded}
      bodyInset={false}
      summary={!embedded ? reportFigures : undefined}
      title={embedded
        ? t('finance:area.reportTitle', 'Revenue by project and month')
        : t('finance:area.reports', 'Reports')}
      help={<p>{t('managementPack.description', 'Planned, recognised and invoiced revenue per project and month. All figures exclude tax.')}</p>}
      count={pack ? filteredRows.length : undefined}
      countLine={pack ? t('financeHub:managementPack.projectCount', { count: new Set(filteredRows.map((row) => row.projectId ?? row.key)).size, defaultValue_one: '{{count}} project', defaultValue_other: '{{count}} projects' }) : undefined}
      headerSubtitle={<>{pack && <span>{monthLabel(pack.from)} – {monthLabel(pack.to)}</span>}{pack && <span>{t('finance:managementPack.exclTax', 'excl. tax')}</span>}<FigureHiddenLine named /></>}
      headerKeepsAction
      total={pack ? pack.rows.length : undefined}
      headingLevel={embedded ? 2 : 1}
      primaryAction={!embedded ? <BoardPackAction onExport={onExport} disabled={!pack || busy} /> : undefined}
    >
      <div className="flex min-w-0 flex-col">
      {embedded && <div className="order-2 mt-6 md:order-1 md:mt-0">{reportFigures}</div>}

      <div data-testid="management-pack-table-card" className="order-1 min-w-0 md:order-2">
      <Toolbar data-testid="management-pack-table-toolbar" className="items-end gap-3">
        <div className="grid grid-cols-2 gap-3 w-full sm:w-auto">
          <DateField id="pack-from" label={t("managementPack.from", "From")} value={(params.get("from") ?? pack?.from.slice(0, 7)) ? (params.get("from") ?? pack?.from.slice(0, 7)) + "-01" : ""} onChange={(v) => setMonth("from", v.slice(0, 7))} />
          <DateField id="pack-as-at" label={t("managementPack.asAt", "As at")} value={(params.get("to") ?? pack?.to.slice(0, 7)) ? (params.get("to") ?? pack?.to.slice(0, 7)) + "-01" : ""} onChange={(v) => setMonth("to", v.slice(0, 7))} />
        </div>
        <SettledText value={search} onSettled={(q) => setParam('q', q)}>{(typed, setTyped) => (
          <TextField id="pack-search" type="search" label={t('financeHub:managementPack.search', 'Search projects')} value={typed} onChange={setTyped} />
        )}</SettledText>
        {pack && state === undefined && <ViewToggle wrap semantics="toggle" variant="segmented" ariaLabel={t('finance:area.reportView', 'Report view')}
          value={monthlyTotalsExpanded ? 'both' : 'projects'} onChange={(value) => setMonthlyTotalsExpanded(value === 'both')}
          options={[
            { value: 'projects', label: t('finance:area.projectsOnly', 'Projects only') },
            { value: 'both', label: t('finance:area.projectsAndMonthly', 'Projects and monthly totals'), ariaLabel: `${t('finance:area.showMonthlyTotals', 'Show monthly totals')} · ${t('finance:area.monthlyTotalsCount', '{{count}} months', { count: pack.months.length })}` },
          ]} />}
        <Button variant="outline" disabled={!pack || busy} onClick={onExport} className="ml-auto"><Icon name="export" className="size-4 mr-2" />{t('finance:area.export', 'Export')}</Button>
      </Toolbar>
      {state === 'loading' && (
        <ListState variant="loading" rows={6} />
      )}
      {state === 'error' && (
        invalidRange ? (
          <StatusNotice tone="error" role="alert" aria-live="assertive" className="flex-row items-center gap-3">
            <Icon name="alert" className="size-5 shrink-0 text-destructive" />
            <div className="flex-1">
              <div className="text-control font-semibold text-destructive-text">{t('managementPack.errorTitle', 'Reports could not be loaded.')}</div>
              <div className="mt-px text-control text-muted-foreground">{t('managementPack.invalidRange', 'Choose a start month on or before the as-at month, at most 24 months apart.')}</div>
            </div>
          </StatusNotice>
        ) : (
          <ListState
            variant="error"
            section={t('finance:area.reports', 'Reports')}
            onRetry={() => { void refetch(); }}
            retryLabel={t('managementPack.retry', 'Retry')}
          />
        )
      )}
      {state === 'empty' && (
        <ListState
          variant="empty"
          icon="table"
          title={t('managementPack.emptyTitle', 'No projects to report')}
          action={may('create', 'salesInvoice') ? { label: t('financeHub:hub.newInvoice', 'New invoice'), onClick: () => navigate('/finance/receivables?create=1') } : undefined}
        />
      )}

      {pack && state === undefined && (
        <div className="flex flex-col">
          {/* Keep the comparison and trend after the project rows at every width. */}
          {(earnedBars.length > 1 || trendCurrencies.length > 0) && (
            <div className="order-last mt-6 grid min-w-0 gap-6 px-4 pb-4 lg:grid-cols-2">
              <EarnedAgainstContract rows={earnedBars} />
              {trendCurrencies.map((tot) => <EarnedInvoicedTrend key={tot.currency} currency={tot.currency} months={tot.months.map((m) => ({ month: m.month, earnedToDate: m.recognisedToDate, invoicedToDate: m.invoicedToDate }))} />)}
            </div>
          )}
          {/* N6: group spacing between the filter panel and the table it introduces. */}
          <h2 className="mb-2 mt-4 px-4 text-[16px] font-semibold">
            {t('managementPack.projectsAsAt', 'Projects as at {{month}}', { month: monthLabel(pack.to) })}
          </h2>
          {invoiceCountStatus === 'error' && (
            <StatusNotice tone="error"
              role="status"
              aria-label={invoiceCountsUnavailableLabel}
              className="mb-3 flex-row flex-wrap items-center justify-between gap-2"
            >
              <span>{invoiceCountsUnavailableLabel}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => { void refetchInvoiceCounts(); }}
                className="h-8"
              >
                {retryInvoiceCountsLabel}
              </Button>
            </StatusNotice>
          )}
          <AutoPagedDataTable
            rows={filteredRows}
            columns={columns}
            rowKey={(row) => row.key}
            cardValuesEnd
            tableId="managementpack-1-table"
            accessibleName={t('managementPack.col.project', 'Project')}
            totals={projectTotals}
            // N6: the heading sits apart from the filter panel, so the table closes its own top edge.
            className="rounded-t-lg"
            state={filteredRows.length === 0 ? 'empty' : undefined}
            emptyTitle={t('financeHub:managementPack.noSearchMatches', 'No projects match your search')}
            emptySub={t('financeHub:managementPack.noSearchMatchesSub', 'Try another project, client or project manager name.')}
          />
        </div>
      )}
      </div>
      </div>

      {pack && state === undefined && (
        <>
          <ManagementPackFigureReasons figures={figureReasons} />
          {/* #2733: earned and billed revenue with margin on each basis; renders nothing while the organisation setting is off. */}
          <ManagementPackEarned />
          {pack.rows.some((row) => row.kind === 'unassigned') && <p className="mt-3 text-sm text-muted-foreground">{t('financeHub:managementPack.unassignedNote', 'Some invoices lack project assignments.')}{' '}<Link to="/finance/receivables?attribution=unassigned" className="font-medium text-primary-text underline underline-offset-2">{t('financeHub:managementPack.assignProjects', 'Assign projects')}</Link></p>}
          {monthlyTotalsExpanded && <div id="managementpack-monthly-totals" className="mt-2"><DataTable rows={totalsRows} columns={totalsColumns} rowKey={(r) => `${r.currency}|${r.month}`} tableId="managementpack-2-table" accessibleName={t('managementPack.monthlyTotals', 'Monthly totals')} /></div>}
        </>
      )}

      {progressFor && progressFor.projectId && pack && (
        <Suspense fallback={null}><RecordProgressModal
          open
          onClose={() => setProgressFor(null)}
          projectId={progressFor.projectId}
          projectName={progressFor.projectName ?? ''}
          defaultMonth={pack.to}
          deliveryPct={delivery?.[progressFor.projectId] ?? null}
          reserveDeliveryLine
        /></Suspense>
      )}
    </ListPage>
    </FigureScope>
  );
};

export default ManagementPack;
