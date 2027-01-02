import { AutoPagedDataTable as DataTable } from '@/src/components/templates/table/AutoPagedDataTable';
import React, { useCallback, useMemo, useState } from 'react';
import { ListFilterChips, type ListFilterDef } from '@/pages/lists/ListFilterChips';
import { useNavigate } from 'react-router';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { useUrlFilters } from '@/src/hooks/useUrlFilters';
import { isMostUrgentLateRow } from '@/src/lib/ui/lateTextRows';
import { ListPage } from '@/src/components/templates/ListPage';
import { Button } from '@/src/components/blocks/ActionButton';
import { NextStepButton } from '@/src/components/blocks/ActionButton/NextStepButton';
import { SelectionActionBar } from '@/src/components/blocks/SelectionActionBar';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { StatusBadge } from '@/src/components/blocks/StatusBadge';
import { ListState } from '@/src/components/blocks/ListState';
import { AgeingStrip } from '@/src/components/finance/AgeingStrip';
import { FinanceAccessDenied } from '@/src/components/finance/FinanceAccessDenied';
import { useFinanceAccess } from '@/src/components/finance/useFinanceAccess';
import { useExport } from '@/src/components/export/useExport';
import { useProjects } from '@/src/hooks/useProjects';
import { useOrgCurrencyState } from '@/src/hooks/useOrgCurrency';
import type { FinancePosition } from '@/src/lib/finance/financePosition';
import { currencyAmountsText, payableAmounts } from '@/src/lib/finance/payablesPosition';
import { formatTableMoney } from '@/src/lib/format';
import { CurrencyAmounts } from '@/src/components/finance/CurrencyAmounts';
import { FigureHiddenLine, FigureScope } from '@/src/components/blocks/figures';
import { moneyTileProps } from '@/src/components/finance/moneyTile';
import { initials } from '@/src/lib/initials';
import { usePaymentChannelNames, usePaymentChannelsOn } from '@/src/hooks/usePaymentChannels';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import { usePayablesPagePosition } from '@/src/hooks/usePayablesPagePosition';
import { useFastTrackBills } from '@/src/hooks/useProcurementRecords';
import { useOrgSwitch } from '@/src/hooks/useOrgSwitch';
import { isLiveBill } from '@/src/lib/procurement/procurementMoney';
import { usePayablesHoldStates, useThreeWayMatchOn } from '@/src/hooks/useThreeWayMatch';
import { payablesBillStatus, type PayablesBillStatus } from '@/src/lib/finance/financePosition';
import { NewVendorBillDialog } from './NewVendorBillDialog';
import { AddToList } from '../payment-requests/slots/AddToList';
import { FastTrackLabel } from '../payment-requests/slots/FastTrackLabel';
import { usePermission } from '@/src/auth/usePermission';
import { QueueClientCell } from './receivables/InvoiceQueueGrid';

import {
  cycleSort,
  sortTableRows,
  useColumnVisibility,
  type Column,
  type SortState,
} from '@/src/components/templates/table';
/** The age bars sit in a panel on the same inset as the figure strip and the table beside it: one left edge below the page gutter. */
const AGEING_PANEL = 'min-w-0 px-3 py-2';

type PayableRow = FinancePosition['payables'][number];

/** #3232: the bill status words, in the reader's language through i18n; the English words as fallback defaults. */
const BILL_STATUS_WORDS: Record<PayablesBillStatus, string> = { held: 'Held', scheduled: 'Scheduled', awaiting: 'Awaiting payment' };
const billStatusWord = (t: TFunction, status: PayablesBillStatus): string =>
  t(`financeHub:hub.fix.payables.status.${status}`, { defaultValue: BILL_STATUS_WORDS[status] });

/** Known unpaid balances by currency; unknown balances are counted separately, never as zero. */
function currencyTotals(rows: PayableRow[]): Record<string, number> {
  return rows.reduce<Record<string, number>>((totals, row) => {
    for (const [currency, amount] of Object.entries(payableAmounts(row) ?? {})) totals[currency] = (totals[currency] ?? 0) + amount;
    return totals;
  }, {});
}

/**
 * plain-words C20-3a: the line under the procurement title is a reference a person can act on. The
 * procurement code; failing that the supplier's name; failing both the empty marker — never a
 * fragment of the record's own id, which says nothing about what the payable is for.
 */
function procurementReference(row: PayableRow): string {
  return row.procurement.code ?? row.procurement.vendor?.name ?? '—';
}

const PayablesPage: React.FC = () => {
  const { t } = useTranslation();
  const { t: listWord } = useTranslation('paymentLists');
  const navigate = useNavigate();
  const openProcurement = (procurementId: string) => navigate(`/procurement/${procurementId}`, {
    state: { recordContext: { origin: 'finance-payables' } },
  });
  const { canView } = useFinanceAccess();
  const payablesPosition = usePayablesPagePosition(canView);
  const isPending = payablesPosition.isPending;
  const isError = payablesPosition.isError;
  const agePending = payablesPosition.agePending;
  const ageError = payablesPosition.ageError;
  const ageingPending = payablesPosition.ageingPending;
  const ageingError = payablesPosition.ageingError;
  const projects = useProjects({ enabled: canView });
  const currencyState = useOrgCurrencyState();
  const orgCurrency = currencyState.isResolved ? currencyState.currency : null;
  const home = orgCurrency ?? 'IDR';
  const { exportXlsx, busy } = useExport();
  // R2: the search box is URL-owned (`?q=`) so Back/refresh (and a shared link) keep it; the bill-status filter
  // is URL-owned the same way (#3232).
  const { values, setFilter, setFilters } = useUrlFilters(['q', 'overdue', 'supplier', 'project', 'group', 'status']);
  const search = values.q;
  const setSearch = (value: string) => setFilter('q', value, { replace: true });
  const overdueFilter = values.overdue === 'true';
  const statusFilter = values.status;
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [newBillOpen, setNewBillOpen] = useState(false);
  // UX only: the database decides who may record a supplier bill, and who may read a bill's match.
  const may = usePermission();
  const canRecordBill = may('create', 'procurementInvoice');
  const canViewMatch = may('view', 'billMatch');
  const requestsOn = useOrgSwitch('paymentRequests').data === true;
  const canAddToList = requestsOn && may('create', 'paymentList');
  // A fast track purchase whose tax nobody confirmed yet: its amount is an estimate. The label of each row shares this read.
  const fastTrack = useFastTrackBills(canView && requestsOn);
  const estimatedIds = useMemo(() => new Set((fastTrack.data ?? []).filter((bill) => !bill.tax_confirmed).map((bill) => bill.procurement_id)), [fastTrack.data]);

  const projectManagers = useMemo(() => new Map((projects.data ?? []).map((project) => [project.id, project.pm?.full_name ?? ''])), [projects.data]);
  const query = search.trim().toLocaleLowerCase();
  const supplierFilter = values.supplier;
  const projectFilter = values.project;
  const groupMode = values.group === 'supplier' || values.group === 'project' || values.group === 'none' ? values.group : 'step';
  const searchRows = useMemo(() => payablesPosition.payables.filter(({ procurement }) => {
    if (supplierFilter && (procurement.vendor_id ?? '') !== supplierFilter) return false;
    if (projectFilter && (procurement.project_id ?? '') !== projectFilter) return false;
    if (!query) return true;
    const manager = projectManagers.get(procurement.project_id ?? '') ?? '';
    return [procurement.vendor?.name, procurement.title, procurement.code, procurement.project?.name, procurement.project?.short_name, manager]
      .some((value) => value?.toLocaleLowerCase().includes(query));
  }), [payablesPosition.payables, projectFilter, projectManagers, query, supplierFilter]);
  // #3232: whether payment on each row's bills is held by the three-way match — the gate's own answer, one read.
  // Off while the match is off (then nothing is held) or this reader may not see matches.
  const { on: matchOn } = useThreeWayMatchOn(canViewMatch);
  const holdIds = useMemo(() => searchRows.map((row) => row.procurement.id), [searchRows]);
  const holds = usePayablesHoldStates(holdIds, canViewMatch && matchOn);
  const statusOf = useCallback((row: PayableRow): PayablesBillStatus => payablesBillStatus(row, holds.data?.has(row.procurement.id) === true), [holds.data]);
  const lateRows = useMemo(
    () => searchRows
      .filter((row) => row.ageDays !== null && row.ageDays > 90)
      .sort((a, b) => (b.ageDays ?? 0) - (a.ageDays ?? 0)),
    [searchRows],
  );
  const statusFiltered = statusFilter ? searchRows.filter((row) => statusOf(row) === statusFilter) : searchRows;
  const visibleRows = overdueFilter ? lateRows.filter((row) => !statusFilter || statusOf(row) === statusFilter) : statusFiltered;
  const tablePending = isPending || (overdueFilter && agePending);
  const tableError = isError || (overdueFilter && ageError);
  const overdueCountAvailable = !isPending && !isError && !agePending && !ageError;

  // #2698: the request's payment channel, beside its payment state. Only where the org switched the feature on.
  const { on: channelsOn } = usePaymentChannelsOn();
  const payableRequests = useMemo(() => payablesPosition.payables.map((row) => row.procurement), [payablesPosition.payables]);
  const channelNames = usePaymentChannelNames(payableRequests, channelsOn && canView);

  const columns = useMemo<Column<PayableRow>[]>(() => [
    {
      key: 'supplier',
      header: t('financeHub:hub.supplier', 'Supplier'),
      kind: 'text',
      size: 196, minSize: 190, maxSize: 196,
      rowHeader: true,
      cell: (row) => <QueueClientCell name={row.procurement.vendor?.name ?? t('financeHub:hub.unknownSupplier', 'Supplier not recorded')} project={row.procurement.project ? projectDisplayName(row.procurement.project) : null} manager={projectManagers.get(row.procurement.project_id ?? '') ?? ''} />,
      exportValue: (row) => row.procurement.vendor?.name ?? '',
    },
    {
      key: 'procurement',
      header: t('financeHub:hub.fix.payables.procurement', 'Procurement'),
      kind: 'text',
      size: 124, minSize: 110, maxSize: 140,
      cell: (row) => <div className="min-w-0 max-w-[11rem]"><div className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap font-medium" title={row.procurement.title}>{row.procurement.title}</div><div className={row.procurement.code ? 'record-id' : 'text-control text-muted-foreground'}>{procurementReference(row)}</div></div>,
      exportValue: (row) => `${row.procurement.title} · ${procurementReference(row)}`,
    },
    {
      key: 'project',
      defaultHidden: true,
      header: t('financeHub:hub.project', 'Project'),
      kind: 'text',
      size: 210,
      cell: (row) => {
        const manager = projectManagers.get(row.procurement.project_id ?? '') ?? '';
        return <div className="flex min-w-0 items-center gap-2"><span className="min-w-0 whitespace-normal break-words text-muted-foreground">{row.procurement.project ? projectDisplayName(row.procurement.project) : '—'}</span>{manager && <span role="img" aria-label={manager} title={manager} className="grid size-[22px] shrink-0 place-items-center rounded-full bg-secondary text-support font-semibold text-secondary-foreground">{initials(manager, { fallback: '' })}</span>}</div>;
      },
      exportValue: (row) => row.procurement.project ? projectDisplayName(row.procurement.project) : '',
    },
    ...(channelsOn ? [{
      key: 'paymentChannel',
      header: t('procurement:paymentChannel.columnHeader', 'Payment channel'),
      keepWhenBlank: true,
      kind: 'text' as const,
      size: 132, minSize: 132, maxSize: 140,
      cell: (row: PayableRow) => <span className="min-w-0 truncate text-muted-foreground">{channelNames.data?.[row.procurement.id] ?? '—'}</span>,
      exportValue: (row: PayableRow) => channelNames.data?.[row.procurement.id] ?? '',
    }] : []),
    {
      // #3232: each bill's payment state — held by the match, waiting scheduled, or awaiting payment.
      key: 'status',
      header: t('financeHub:hub.fix.payables.statusHeader', 'Status'),
      kind: 'status',
      // Wide enough for the whole state word ("Menunggu pembayaran") on one line.
      size: 172,
      minSize: 172,
      maxSize: 172,
      cell: (row) => {
        const status = statusOf(row);
        // The hold answers for the whole purchase: with more bills, the ones that agree with the order wait as well.
        const live = (row.procurement.procurement_invoices ?? []).filter(isLiveBill).length;
        const bill = holds.data?.get(row.procurement.id);
        const notes = [bill && listWord(live > 1 ? 'payables.held' : 'payables.heldOnly', { bill }), !bill && requestsOn && live > 1 && listWord('bills', { count: live }), estimatedIds.has(row.procurement.id) && listWord('estimated')].filter(Boolean);
        return <>{status === 'held' ? <StatusBadge tone="warning">{billStatusWord(t, status)}</StatusBadge> : <StatusPill variant={status === 'scheduled' ? 'warn' : 'neutral'}>{billStatusWord(t, status)}</StatusPill>}<FastTrackLabel procurementId={row.procurement.id} />{notes.map((note) => <span key={String(note)} className="block whitespace-normal text-control text-muted-foreground">{note}</span>)}</>;
      },
      exportValue: (row) => billStatusWord(t, statusOf(row)),
    },
    {
      key: 'age',
      header: t('financeHub:hub.invoiceAge', 'Invoice age'),
      kind: 'status',
      size: 110,
      cell: (row) => {
        const isLateAge = row.ageDays !== null && row.ageDays > 90;
        return agePending
          ? <span aria-label={t('ui.listState.loading', 'Loading…')} className="text-muted-foreground">…</span>
          : ageError
            ? <span title={t('financeHub:hub.positionError', 'Balance ageings could not be loaded.')} className="text-muted-foreground">—</span>
            : row.ageDays === null ? null : isLateAge
            // Late in words, not only in colour: the pill reads "100 days overdue" to a screen reader.
            ? <StatusPill variant="overdue" data-testid="payables-late-age" className={isMostUrgentLateRow(lateRows, row) ? 'font-semibold' : undefined}>{t('financeHub:hub.daysSinceInvoice', '{{count}} days', { count: row.ageDays })}<span className="sr-only">{' '}{t('financeHub:hub.overdueWord', 'overdue')}</span></StatusPill>
            : <StatusPill variant={row.ageDays <= 30 ? 'neutral' : 'warn'}>{t('financeHub:hub.daysSinceInvoice', '{{count}} days', { count: row.ageDays })}</StatusPill>;
      },
      exportValue: (row) => agePending || ageError || row.ageDays === null ? '' : `${row.ageDays} days`,
    },
    {
      key: 'amount',
      header: t('financeHub:hub.amount', 'Amount'),
      kind: 'money',
      align: 'num',
      size: 120,
      // Unknown is not zero and not a dash: the figure is left out and the table note says why, once.
      cell: (row) => row.amounts ? <CurrencyAmounts cents={row.amounts} /> : row.amount === null ? null : formatTableMoney(row.amount / 100, row.procurement.currency),
      exportValue: (row) => row.amounts ? currencyAmountsText(row.amounts) : row.amount === null ? '' : row.amount / 100,
    },
    {
      key: 'next-step', header: t('financeHub:hub.fix.payables.nextStep', 'Next step'), kind: 'text', size: 142, minSize: 142, maxSize: 142,
      cell: (row) => <NextStepButton tone={statusOf(row) === 'scheduled' ? 'accent' : 'warning'} aria-label={t('financeHub:hub.fix.payables.reviewSupplier', 'Review: {{supplier}}', { supplier: row.procurement.vendor?.name ?? row.procurement.title })} onClick={(event) => { event.stopPropagation(); navigate(`/procurement/${row.procurement.id}`, { state: { recordContext: { origin: 'finance-payables' } } }); }}>{t('financeHub:hub.fix.payables.review', 'Review')}</NextStepButton>,
    },
  ], [ageError, agePending, channelNames.data, channelsOn, lateRows, projectManagers, t, listWord, estimatedIds, requestsOn, holds.data, statusOf, navigate]);

  const columnVisibility = useColumnVisibility('finance-payables', columns);
  const [sort, setSort] = useState<SortState | undefined>(undefined);
  const sortedRows = useMemo(() => (sort ? sortTableRows(visibleRows, columns, sort) : visibleRows), [visibleRows, columns, sort]);
  const filterDefs = useMemo<ListFilterDef[]>(() => {
    const suppliers = new Map<string, string>();
    const projectsById = new Map<string, string>();
    for (const { procurement } of payablesPosition.payables) {
      if (procurement.vendor_id) suppliers.set(procurement.vendor_id, procurement.vendor?.name ?? procurement.vendor_id);
      if (procurement.project_id && procurement.project) projectsById.set(procurement.project_id, projectDisplayName(procurement.project));
    }
    const toOptions = (m: Map<string, string>) => [...m].sort((a, b) => a[1].localeCompare(b[1])).map(([value, label]) => ({ value, label }));
    return [
      {
        key: 'status', label: t('financeHub:hub.fix.payables.statusFilterLabel', 'Status'), kind: 'select',
        options: [
          { value: 'held', label: t('financeHub:hub.fix.payables.status.held', 'Held') },
          { value: 'scheduled', label: t('financeHub:hub.fix.payables.status.scheduled', 'Scheduled') },
          { value: 'awaiting', label: t('financeHub:hub.fix.payables.status.awaiting', 'Awaiting payment') },
        ],
      },
      { key: 'supplier', label: t('financeHub:hub.supplier', 'Supplier'), kind: 'select', options: toOptions(suppliers) },
      { key: 'project', label: t('financeHub:hub.project', 'Project'), kind: 'select', options: toOptions(projectsById) },
    ];
  }, [payablesPosition.payables, t]);
  const groupBy = useMemo(() => groupMode === 'none' ? undefined : (row: PayableRow) => groupMode === 'step'
    ? statusOf(row) === 'scheduled' ? t('finance:receivables.stepWaiting', 'Waiting') : t('finance:receivables.stepNeedsYou', 'Needs you')
    : groupMode === 'supplier'
    ? row.procurement.vendor?.name ?? t('financeHub:hub.unknownSupplier', 'Supplier not recorded')
    : row.procurement.project ? projectDisplayName(row.procurement.project) : '—', [groupMode, statusOf, t]);
  const overdueFilterControl = (overdueFilter || (overdueCountAvailable && lateRows.length > 0)) ? <Button
    variant="outline"
    size="sm"
    data-testid="payables-overdue-toggle"
    aria-pressed={overdueFilter}
    className="aria-pressed:border-primary/40 aria-pressed:bg-primary/10 aria-pressed:text-primary"
    onClick={() => setFilter('overdue', overdueFilter ? '' : 'true')}
  >{t('uxs05.overdueOnly', 'Overdue only')}{overdueCountAvailable ? ` · ${lateRows.length}` : null}</Button> : null;

  const totalValues = useMemo(() => currencyTotals(visibleRows), [visibleRows]);
  const totals = (isPending || isError ? [] : Object.entries(totalValues)).map(([currency, amount]) => ({
    key: `total-${currency}`,
    label: t('financeHub:hub.totalCurrency', 'Total · {{currency}}', { currency }),
    values: { amount: formatTableMoney(amount / 100, currency) ?? '' },
  }));
  const totalsMatchBand = visibleRows.length === payablesPosition.payables.length
    && Object.keys(totalValues).length > 0
    && Object.keys(totalValues).length === Object.keys(payablesPosition.payablesTotals).length
    && Object.entries(totalValues).every(([currency, amount]) => payablesPosition.payablesTotals[currency] === amount);
  const oldest = payablesPosition.payables.find((row) => row.ageDays !== null);

  if (!canView) return <FinanceAccessDenied />;

  const knownSupplierIds = new Set(payablesPosition.payables.flatMap(({ procurement }) => procurement.vendor_id ? [procurement.vendor_id] : []));
  const supplierCount = knownSupplierIds.size;
  const unknownSupplierInvoices = payablesPosition.payables.filter(({ procurement }) => !procurement.vendor_id).length;
  const supplierCaption = unknownSupplierInvoices > 0
    ? [
      supplierCount > 0 ? t('financeHub:hub.fix.payables.supplierCount', { defaultValue_one: '{{count}} supplier', defaultValue_other: '{{count}} suppliers', count: supplierCount }) : null,
      t('financeHub:hub.fix.payables.unknownSupplierInvoices', { defaultValue_one: '{{count}} invoice, supplier not recorded', defaultValue_other: '{{count}} invoices, supplier not recorded', count: unknownSupplierInvoices }),
    ].filter(Boolean).join(' · ')
    : t('financeHub:hub.fix.payables.supplierCount', { defaultValue_one: '{{count}} supplier', defaultValue_other: '{{count}} suppliers', count: supplierCount });
  const noKnownTotal = Object.keys(payablesPosition.payablesTotals).length === 0;
  const toPay = noKnownTotal && payablesPosition.payables.length > 0 ? null : moneyTileProps(payablesPosition.payables.length === 0 ? { [home]: 0 } : payablesPosition.payablesTotals, home, 'band');

  const figures = {
    tilesLabel: t('financeHub:hub.payablesFigures', 'Payables figures'),
    figures: [
      {
        iconName: 'dollar' as const, iconTone: 'info' as const,
        label: t('financeHub:hub.toPaySuppliers', 'To pay suppliers'),
        help: t('financeHub:hub.payablesHint', 'Unpaid supplier invoice balances (invoice amount with tax, less withheld tax, back-charges and payments), grouped by currency. Unknown balances are counted, not added.'),
        sub: isPending || isError ? undefined : supplierCaption,
        value: isPending ? t('ui.listState.loading', 'Loading…') : isError ? '—' : toPay?.value ?? null,
        exactValue: toPay?.exactValue,
        unavailableReason: toPay || isPending || isError ? undefined : t('financeHub:hub.fix.payables.unknownCount', { defaultValue: payablesPosition.payablesUnknownCount === 1 ? '{{count}} balance unknown' : '{{count}} balances unknown', count: payablesPosition.payablesUnknownCount }),
      },
      ...((agePending || ageError || oldest) ? [{
        iconName: 'clock' as const, iconTone: 'warning' as const,
        label: t('financeHub:hub.oldestInvoiceAge', 'Oldest invoice age'),
        sub: t('financeHub:hub.invoiceAgeContext', 'since supplier invoice date'),
        value: agePending ? t('ui.listState.loading', 'Loading…') : ageError || oldest?.ageDays === null || !oldest ? '—' : t('financeHub:hub.daysSinceInvoice', '{{count}} days', { count: oldest.ageDays }),
      }] : []),
    ],
    after: <div className="border-b">
      {ageingPending && <div className={AGEING_PANEL}><section aria-label={t('finance:area.payablesAgeingBasis', 'Invoice age, by days')} className="min-w-0">
        <h2 className="mb-2 text-[14px] font-semibold">{t('financeHub:hub.invoiceAge', 'Invoice age')}</h2>
        <ListState variant="loading" shape="chart" rows={1} className="p-0" loadingLabel={t('ui.listState.loading', 'Loading…')} />
      </section></div>}
      {ageingError && !isError && !overdueFilter && <ListState variant="error" title={t('financeHub:hub.positionError', 'Balance ageings could not be loaded.')} onRetry={payablesPosition.retryAge} className="mb-5" />}
      {!ageingPending && !ageingError && <div className={AGEING_PANEL}><AgeingStrip band kind="payables" flush compact payablesStatusColors heading={t('financeHub:hub.invoiceAge', 'Invoice age')} ariaLabel={t('finance:area.payablesAgeingBasis', 'Invoice age, by days')} values={payablesPosition.payablesAgeing} unknownCounts={payablesPosition.payablesUnknownAgeing} /></div>}
    </div>,
  };

  const selectedRows = payablesPosition.payables.filter((row) => selectedKeys.has(row.procurement.id));
  const selecting = selectedRows.length > 0;
  const selectedTotal = Object.entries(currencyTotals(selectedRows)).map(([currency, amount]) => formatTableMoney(amount / 100, currency)).join(' + ');
  const exportOff = isPending || isError || agePending || ageError;

  return (
    <FigureScope>
    <ListPage
      title={t('financeHub:hub.payablesTitle', 'Payables')}
      summary={figures}
      summaryFlush
      help={<p>{t('financeHub:hub.payablesHelp', 'Invoice age is counted from the supplier invoice date.')}</p>}
      count={isPending || isError || (overdueFilter && (agePending || ageError)) ? undefined : sortedRows.length}
      total={isPending || isError ? undefined : payablesPosition.payables.length}
      viewsConfig={selecting ? undefined : {
        compact: true,
        ariaLabel: t('financeHub:hub.payablesTitle', 'Payables'),
        value: overdueFilter ? 'overdue' : 'all',
        onChange: (value) => setFilter('overdue', value === 'overdue' ? 'true' : ''),
        options: [
          { value: 'all', label: t('financeHub:hub.payablesTitle', 'Payables'), count: payablesPosition.payables.length },
          { value: 'overdue', label: t('uxs05.overdueOnly', 'Overdue only'), count: overdueCountAvailable ? lateRows.length : undefined },
        ],
      }}
      searchConfig={selecting ? undefined : {
        value: search,
        onChange: setSearch,
        settled: true,
        placeholder: t('financeHub:hub.searchPayables', 'Search payables'),
        ariaLabel: t('financeHub:hub.searchPayables', 'Search payables'),
        searchSurface: 'finance-payables',
        module: 'finance',
        resultCount: sortedRows.length,
      }}
      activeFilterCount={overdueFilter ? 1 : 0}
      filterBuilder={selecting ? undefined : <div className="flex min-w-0 flex-wrap items-center gap-2">
        <ListFilterChips
          defs={filterDefs}
          values={{ status: statusFilter ?? '', supplier: supplierFilter, project: projectFilter }}
          onChange={(next) => setFilters({ status: next.status ?? '', supplier: next.supplier ?? '', project: next.project ?? '' })}
          testId="payables-filters"
        />
        {overdueFilterControl}
      </div>}
      groupConfig={selecting ? undefined : {
        label: t('financeHub:hub.group.label', 'Group by'),
        value: groupMode,
        onChange: (next) => setFilter('group', next === 'step' ? '' : next),
        options: [
          { value: 'step', label: t('financeHub:hub.fix.payables.groupStep', 'Group by: Next step') },
          { value: 'none', label: t('financeHub:hub.group.none', 'Group by: None') },
          { value: 'supplier', label: t('financeHub:hub.group.supplier', 'Group by: Supplier') },
          { value: 'project', label: t('financeHub:hub.group.project', 'Group by: Project') },
        ],
      }}
      columnsConfig={selecting ? undefined : columnVisibility.columnsConfig}
      showing={{ shown: sortedRows.length, total: payablesPosition.payables.length }}
      primaryAction={canRecordBill ? <Button variant="primary" data-testid="new-vendor-bill" onClick={() => setNewBillOpen(true)}>{t('financeHub:hub.newVendorBill.button', 'New vendor bill')}</Button> : undefined}
      exportImport={selecting ? undefined : {
        content: <Button variant="outline" loading={busy} disabled={exportOff} onClick={() => void exportXlsx(sortedRows, columns, 'Payables')}>{t('financeHub:hub.export', 'Export')}</Button>,
      }}
      bulkBar={<div className={selecting ? 'flex border-b p-3' : 'hidden'}>
        <SelectionActionBar label={listWord('add.actions')} summary={listWord('add.selected', { count: selectedRows.length, total: selectedTotal })}>
          <Button variant="outline" loading={busy} disabled={exportOff} onClick={() => void exportXlsx(selectedRows, columns, 'Payables')}>{t('financeHub:hub.exportSelected', 'Export selected')}</Button>
          <AddToList purchaseIds={selectedRows.map((row) => row.procurement.id)} onAdded={() => setSelectedKeys(new Set())} />
        </SelectionActionBar>
      </div>}
    >
      <div className="mb-3 empty:hidden"><FigureHiddenLine /></div>
      <div className="flex min-w-0 flex-col">
      {isError && <ListState
        variant="error"
        title={t('financeHub:hub.payablesLoadError', 'Supplier invoices could not be loaded.')}
        onRetry={payablesPosition.retry}
        className="mb-5"
      />}
      <div className="order-1 mb-5 min-w-0 sm:order-2 sm:mb-0" data-testid="finance-payables-table-card">
      <DataTable
        rows={sortedRows}
        columns={columns}
        hiddenColumns={columnVisibility.hiddenColumns}
        mobileCardTitle={(row) => <div className="min-w-0">{columns[0].cell(row)}</div>}
        mobileCardDetails={(row) => <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-control">
          {columns.filter((column) => column.key !== 'supplier' && column.kind !== 'actions' && !columnVisibility.hiddenColumns.has(column.key)).map((column) => {
            const value = column.cell(row);
            return value == null || value === false || value === '' ? null : (
              <div key={column.key} className={column.key === 'status' ? 'col-span-2 min-w-0' : 'min-w-0'}><dt className="text-label text-muted-foreground">{column.header}</dt><dd className={column.key === 'status' ? 'min-w-0 [&>*]:max-w-none [&_.truncate]:overflow-visible [&_.truncate]:text-clip' : 'min-w-0 [&>div]:items-start [&>div]:text-left'}>{value}</dd></div>
            );
          })}
        </dl>}
        groupBy={groupBy}
        sort={sort}
        onSort={(key) => setSort((current) => cycleSort(current, key))}
        rowKey={(row) => row.procurement.id}
        rowHref={(row) => `/procurement/${row.procurement.id}`}
        rowLabel={(row) => t('financeHub:hub.openSupplierInvoice', 'Open supplier invoice for {{supplier}}', { supplier: row.procurement.vendor?.name ?? row.procurement.title })}
        onActivate={(row) => openProcurement(row.procurement.id)}
        selection={{ selectedIds: selectedKeys, onChange: setSelectedKeys }}
        rowMenu={(row) => [
          { label: t('financeHub:hub.openProcurement', 'Open procurement'), onClick: () => openProcurement(row.procurement.id) },
          // Walk PU7: a held bill's three-way match is reviewed on the purchase's Documents tab.
          { label: t('financeHub:hub.openBills', 'Open bills and match'), onClick: () => navigate(`/procurement/${row.procurement.id}/files`, { state: { recordContext: { origin: 'finance-payables' } } }) },
          ...(row.procurement.vendor_id ? [{ label: t('financeHub:hub.openSupplier', 'Open supplier'), onClick: () => navigate(`/companies/${row.procurement.vendor_id}`) }] : []),
        ]}
        totals={totalsMatchBand ? [] : totals}
        state={tablePending ? 'loading' : tableError ? 'error' : visibleRows.length === 0 ? 'empty' : undefined}
        emptyTitle={overdueFilter && statusFilter ? t('financeHub:hub.fix.payables.noStatusOverdueMatch', 'No supplier invoices over 90 days match this status.')
          : overdueFilter ? t('financeHub:hub.noOverduePayablesMatch', 'No supplier invoices over 90 days match the current filters.')
          : statusFilter ? t('financeHub:hub.fix.payables.noStatusMatch', 'No supplier invoices match this status.')
          : search ? t('financeHub:hub.noPayablesMatch', 'No payables match this search.') : t('financeHub:hub.noPayables', 'No supplier invoices waiting to be paid.')}
        errorTitle={overdueFilter && ageError && !isError ? t('financeHub:hub.positionError', 'Balance ageings could not be loaded.') : t('financeHub:hub.payablesLoadError', 'Supplier invoices could not be loaded.')}
        onRetry={overdueFilter && ageError && !isError ? payablesPosition.retryAge : payablesPosition.retry}
        accessibleName={t('financeHub:hub.payablesTable', 'Supplier invoices waiting to be paid')}
        tableId="finance-payables-table"
        className="rounded-t-none border-t-0"
      />
      {!isPending && !isError && payablesPosition.payablesUnknownCount > 0 && <p className="mt-2 text-control text-muted-foreground">{t('financeHub:hub.fix.payables.unknownNote', { defaultValue: payablesPosition.payablesUnknownCount === 1 ? '{{count}} invoice has no amount and is left out of the total' : '{{count}} invoices have no amount and are left out of the total', count: payablesPosition.payablesUnknownCount })}</p>}
      {selecting && canAddToList && <p className="p-3 text-right text-control text-muted-foreground">{listWord('add.foot')}</p>}
      </div>
      </div>
      {newBillOpen && <NewVendorBillDialog onClose={() => setNewBillOpen(false)} />}
    </ListPage>
    </FigureScope>
  );
};

export { PaymentListsIndex } from '../payment-requests/lists/PaymentListsIndex';
export { PaymentListPage } from '../payment-requests/lists/PaymentListPage';

export default PayablesPage;
