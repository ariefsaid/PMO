import { RecordHeaderIcon } from '@/src/components/templates/RecordHeader';
import { createPortal } from 'react-dom';
import { ListSummaryTargetContext } from '@/src/components/templates/ListSummaryTargetContext';
import { FigureBandGrid, LIST_BAND_VALUE_CLASS } from '@/src/components/templates/ListFigureBand';
import { WithheldPrice } from '@/src/components/blocks/figures';
import React, { useCallback, useDeferredValue, useMemo, useState } from 'react';
import { useMayOrderPurchases } from '@/src/hooks/useOrderJobRoles';
import { Avatar } from '@/src/components/blocks/Avatar';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { FilterBar, type FilterBarFilter } from '@/src/components/blocks/FilterBar';
import { Tooltip } from '@/src/components/blocks/Tooltip';
import { Drawer } from '@/src/components/templates/Drawer';
import { ConfirmDialog, ReasonDialog } from '@/src/components/blocks/dialogs';
import { Button } from '@/src/components/blocks/ActionButton';
import { SelectionActionBar } from '@/src/components/blocks/SelectionActionBar';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { Icon, type IconName } from '@/src/components/blocks/Icon';
import { ICON_TONE } from '@/src/components/blocks/figures/iconTone';
import type { Tone } from '@/src/components/blocks/tone';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { ExportButton, useExport } from '@/src/components/export';
import { useBuiltInRoleKey, usePermission } from '@/src/auth/usePermission';
import { can, isDeliveryRole, listsOwnProjectsOnly } from '@/src/auth/policy';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { safeTrack, trackJobDone, trackJobStarted, trackPurchaseApproved } from '@/src/lib/analytics';
import { useAuth } from '@/src/auth/useAuth';
import { useProject } from '@/src/hooks/useProjects';
import { useProcurements, useProjectProcurements } from '@/src/hooks/useProcurements';
import { useProcurementListScope } from '@/src/hooks/useProcurementListScope';
import { useProcurementDetail } from '@/src/hooks/useProcurementDetail';
import { useErpPurchases } from '@/src/hooks/useErpPurchases';
import { useListReturn } from '@/src/hooks/useListReturn';
import { repositories } from '@/src/lib/repositories';
import { PROCUREMENT_LIFECYCLE_ORDER, type ProcurementStatus } from '@/src/lib/db/procurementLifecycle';
import type { ProcurementDetail } from '@/src/lib/db/procurementLifecycle';
import type { ProcurementWithRefs } from '@/src/lib/db/procurements';
import { budgetCategoryLabel } from '@/src/lib/i18n/budgetCategoryLabel';
import { formatQuantity } from '@/src/lib/stockFormat';
import { itemsNetTotal } from '@/src/lib/itemsNet';
import { DecisionSupportPanel } from './DecisionSupportPanel';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import { useMaySeePrices } from '@/src/hooks/useHidePrices';
import { formatBandMoney, formatCurrency, formatDay, formatPercent } from '@/src/lib/format';
import { mayDecideRoutedApproval } from '@/src/lib/procurement/approvalRoute';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { RecordHistoryDrawer } from '@/src/components/history/RecordHistoryLink';
import { ProcurementStatusPill } from './ProcurementStatusPill';
import { procurementTone } from './procurementTone';
import { StatusBadge } from '@/src/components/blocks/StatusBadge';
import { TwoLineCell } from '@/src/components/blocks/TwoLineCell';
import { OwnerCell } from '@/src/components/blocks/OwnerCell';
import { nextStepText } from './nextStepText';
import { useProcurementStatusName } from './useProcurementStatusName';
import { pendingProcurementApprovals } from '@/src/lib/selectors/approvals';
import {
  type ProcurementStage,
  PROCUREMENT_STAGES,
  stageForStatus,
  stageDates,
  payStepLabel,
} from '@/src/lib/procurement/stage';
import { procurementMoney, type ProcurementMoneyResult } from '@/src/lib/procurement/procurementMoney';
import {
  deriveProcurementRow,
  groupErpDocumentsByProcurement,
  type ProcurementRowDerivation,
} from '@/src/lib/procurement/rowDerivations';
import { allowedActions, sortActions, stateMainAction } from '@/src/lib/procurement/mainAction';
import { hasPayableBill, invoicedById, purchaseHasValue } from '@/src/lib/procurement/purchaseValue';
import { useBudgetPosition } from '@/src/hooks/useProjectPosition';
import { matchesSearch } from '@/src/lib/procurementSearch';
import { hideColumnsThatDoNotFit } from './hideColumnsThatDoNotFit';

import { usePageSize } from '@/src/hooks/usePageSize';
import {
  DataTable,
  MenuButton,
  type Column,
  type DataTableProps,
  type RowMenuItem,
  type SortState,
} from '@/src/components/templates/table';
/**
 * ProcurementBlockProps: omit `projectId` for the company-wide procurement index;
 * pass a project id for the project-detail slice. Both surfaces use the same list,
 * stage band, selection actions, and `?open=<id>` quick-view drawer.
 */
export interface ProcurementBlockProps {
  projectId?: string;
  /** A host that already owns the scoped list can share its rows and ordering right. */
  providedRows?: ProcurementWithRefs[];
  providedMayOrder?: boolean;
  /** The first page can render while whole-set summaries and paging are still loading. */
  partialTotal?: number;
  /** Narrows the rows after the role scope (the route's "Needs you" tab). */
  rowFilter?: (row: ProcurementWithRefs) => boolean;
  /** Overrides the default newest-created order for route-owned work queues. */
  rowOrder?: (a: ProcurementWithRefs, b: ProcurementWithRefs) => number;
  /** Optional native table grouping owned by the host collection. */
  groupBy?: (row: ProcurementWithRefs) => string;
  groupOrder?: readonly string[];
  groupLabel?: (key: string) => React.ReactNode;
  /** False when the host page already shows "New procurement" as its primary action. */
  showCreate?: boolean;
  /** The host page renders the search and filters itself (one filter bar above all its views). */
  filtersOutside?: boolean;
  /** Column keys the person has hidden with the list page's column menu. */
  hiddenColumns?: ReadonlySet<string>;
  /** The right-hand line of a group heading (the group's total). */
  groupHeader?: (label: string, rows: ProcurementWithRefs[]) => React.ReactNode;
  /** Clears the host page's filters too when the user clears a zero-match table. */
  onClearFilters?: () => void;
  /** Reports the already-loaded project list count to its host tab. */
  onCountChange?: (count: number | null) => void;
  /** Extra company-wide figures that share the stage strip. */
  summaryExtra?: React.ReactNode;
  /** False on a work queue ("Needs you"): its rows come first, with no stage band or company figures above them. */
  showStageBand?: boolean;
  /** Why a purchase waits, by id. It takes the place of the days in stage under the purchase name. */
  waitingReasons?: ReadonlyMap<string, string>;
  /**
   * Render the `?open=<id>` drawer and its dialogs only: no table, summary or toolbar (#2054). For a host that draws
   * `providedRows` itself (the Board and Grouped views) and has already narrowed them to what the person may list.
   */
  drawerOnly?: boolean;
}

const STAGE_ICON: Record<(typeof PROCUREMENT_STAGES)[number], { name: IconName; tone: Tone }> = {
  Request: { name: 'doc', tone: 'info' },
  Order: { name: 'cart', tone: 'accent' },
  Receive: { name: 'inbox', tone: 'warning' },
  Pay: { name: 'dollar', tone: 'positive' },
};

/** Stage figures and any additional figures share a single scrollable row. */
export const ProcurementStageBand: React.FC<React.PropsWithChildren<{ label: string; joined?: boolean }>> = ({ label, children, joined = false }) => (
  // Owner tidy ruling 2026-10-29: one surface level — the stage tiles are segments
  // of this band, not cards inside it (hairline gaps between the segments, the
  // panel edge closes the group; no nested rounded borders).
  <section aria-label={label} className={joined ? "min-w-0" : "panel-card overflow-hidden"}>
    <h2 className="sr-only">{label}</h2>
    <FigureBandGrid tabIndex={0} className="border-b gap-px bg-border [&>*]:bg-card">{children}</FigureBandGrid>
  </section>
);

type DistributiveOmit<T, Keys extends PropertyKey> = T extends unknown ? Omit<T, Keys> : never;
type ProcurementListTableProps = DistributiveOmit<
  DataTableProps<ProcurementWithRefs>,
  'rows' | 'columns' | 'rowKey' | 'tableId'
>;

export type ProcurementListProps = ProcurementListTableProps & {
  tableId: string;
  label: string;
  rows: ProcurementWithRefs[];
  columns: Column<ProcurementWithRefs>[];
  children: React.ReactNode;
  embedded?: boolean;
  /** N7: with nothing to list at all, the empty state stands alone — no column headers over a void. */
  bareEmpty?: boolean;
};

/** Shared list surface and DataTable contract, including its controlled selection and row menu. */
export const ProcurementList: React.FC<ProcurementListProps> = ({ label, rows, columns, children, embedded = false, bareEmpty = false, tableId, ...tableProps }) => (
  <section aria-label={label} className={embedded ? 'overflow-hidden' : 'panel-card overflow-hidden'}>
    {children}
    {bareEmpty && tableProps.state === 'empty'
      ? <ListState variant="empty" title={tableProps.emptyTitle} sub={tableProps.emptySub} action={tableProps.emptyAction} />
      : <DataTable embedded rows={rows} columns={columns} rowKey={(row) => row.id} {...tableProps} className="rounded-none border-0 bg-transparent" tableId={`procurement-block-${tableId}`} />}
  </section>
);

/** Rows per page on the company-wide list (pages over the whole set read in the browser, not a server page). */
export const COMPANY_LIST_PAGE_SIZE = 50;

type DecisionTarget = 'Requested' | 'Approved' | 'Rejected' | 'Cancelled';
type PendingDecision = { rows: ProcurementWithRefs[]; target: DecisionTarget };
type CurrencyTotal = { currency: string; value: number };
type ProcurementBudgetCategory = NonNullable<ProcurementWithRefs['budget_category']>;

const LIFECYCLE_RANK = new Map<string, number>(PROCUREMENT_LIFECYCLE_ORDER.map((status, index) => [status, index]));
const TERMINAL_STATUSES: ProcurementStatus[] = ['Paid', 'Rejected', 'Cancelled'];
const UNCATEGORIZED_FILTER = '__uncategorized__';
const UNASSIGNED_FILTER = '__unassigned__';

function stageText(stage: ProcurementStage | 'Invoiced' | 'Paid', t: (key: string, fallback: string) => string): string {
  switch (stage) {
    case 'Request': return t('projectDetail.procurement.stageBand.request', 'Request');
    case 'Order': return t('projectDetail.procurement.stageBand.order', 'Order');
    case 'Receive': return t('projectDetail.procurement.stageBand.receive', 'Receive');
    case 'Pay': return t('projectDetail.procurement.stageBand.pay', 'Pay');
    case 'Invoiced': return t('projectDetail.procurement.stageBand.invoiced', 'Invoiced');
    case 'Paid': return t('projectDetail.procurement.stageBand.paid', 'Paid');
  }
}


function moneyBasisText(kind: NonNullable<ProcurementMoneyResult['mostReal']>['kind'], t: (key: string, fallback: string) => string): string {
  switch (kind) {
    case 'paid': return t('procurement.moneyBasis.paid', 'Paid');
    case 'invoiced': return t('procurement.moneyBasis.invoiced', 'Invoiced');
    case 'ordered': return t('procurement.moneyBasis.ordered', 'Ordered');
    case 'requested': return t('procurement.moneyBasis.requested', 'Requested');
  }
}

function unpaidVisibleToRole(role: string | null | undefined): boolean {
  return role === 'Finance' || role === 'Admin';
}

/** The unpaid balance said once: never the shown amount again, never an unknown balance as a figure. */
function unpaidText(money: ProcurementMoneyResult, currency: string, t: (key: string, fallback: string, options?: Record<string, unknown>) => string): string | null {
  if (money.unpaid.unknown) return t('procurement.unpaidUnknown', 'Unpaid balance not recorded');
  const unpaid = money.unpaid.amount;
  if (unpaid === null || unpaid <= 0) return null;
  if (money.mostReal && unpaid === money.mostReal.amount) return t('procurement.unpaidInFull', 'Unpaid in full');
  return t('procurement.unpaidLine', 'Unpaid {{amount}}', { amount: formatCurrency(unpaid, currency) });
}

function stageTotals(
  rows: ProcurementWithRefs[],
  canSeeMoney: boolean,
  derivationFor: (row: ProcurementWithRefs) => ProcurementRowDerivation,
  defaultCurrency?: string | null,
): Map<ProcurementStage, CurrencyTotal[]> {
  const values = new Map<ProcurementStage, Map<string, number>>();
  for (const stage of PROCUREMENT_STAGES) values.set(stage, new Map());
  for (const row of rows) {
    const stage = stageForStatus(row.status);
    if (!canSeeMoney) continue;
    const amount = derivationFor(row).money.mostReal?.amount;
    if (amount === undefined) continue;
    const currency = row.currency || '—';
    const currencyTotals = values.get(stage)!;
    currencyTotals.set(currency, (currencyTotals.get(currency) ?? 0) + amount);
  }
  return new Map([...values].map(([stage, currencyTotals]) => {
    if (canSeeMoney && currencyTotals.size === 0 && defaultCurrency) currencyTotals.set(defaultCurrency, 0);
    return [stage, [...currencyTotals.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([currency, value]) => ({ currency, value }))];
  }));
}

function recordDocuments(detail: ProcurementDetail, t: (key: string, fallback: string) => string) {
  return [
    { label: t('projectDetail.procurement.document.purchaseRequest', 'Purchase request'), references: detail.purchase_requests.map((row) => row.pr_number ?? row.reference_number ?? row.external_ref) },
    { label: t('projectDetail.procurement.document.quotation', 'Quotation'), references: detail.quotations.map((row) => row.vq_number ?? row.reference) },
    { label: t('projectDetail.procurement.document.purchaseOrder', 'Purchase order'), references: detail.purchase_orders.map((row) => row.po_number ?? row.reference_number ?? row.external_ref) },
    { label: t('projectDetail.procurement.document.receipt', 'Receipt'), references: detail.receipts.map((row) => row.gr_number ?? row.reference_number) },
    { label: t('projectDetail.procurement.document.supplierInvoice', 'Supplier invoice'), references: detail.invoices.map((row) => row.vi_number ?? row.reference_number ?? row.external_ref) },
    { label: t('projectDetail.procurement.document.payment', 'Payment'), references: detail.payments.map((row) => row.pay_number ?? row.reference_number) },
  ].filter((document) => document.references.some(Boolean));
}

function ProcurementBudgetLeft({
  project,
  row,
  amount,
  t,
}: {
  project: NonNullable<ReturnType<typeof useProject>['data']>;
  row: ProcurementWithRefs;
  amount: number;
  t: (key: string, fallback: string, options?: Record<string, unknown>) => string;
}) {
  const position = useBudgetPosition(project);
  const category = row.budget_category;
  const categoryPosition = position.rows.find((item) => item.category === category);
  const available = Boolean(
    categoryPosition && position.hasBudget && categoryPosition.actual !== null && row.currency === project.currency,
  );
  const left = available
    ? categoryPosition!.budget - categoryPosition!.actual! - amount
    : null;
  const source = t(
    'projectDetail.procurement.detail.budgetLeftTooltip',
    'Active category budget minus mapped actual spending and this procurement value. Source: the active budget and project spending.',
  );
  const loading = position.isPending || position.actualsPending;
  // C4: an unknown category position is left out, never shown as a value.
  if (!loading && left === null) return null;
  const shown = loading
    ? t('projectDetail.procurement.detail.budgetLoading', 'Loading budget…')
    : formatCurrency(left!, project.currency);

  return (
    <div className="space-y-1">
      <div className="text-sm text-muted-foreground">
        {t('projectDetail.procurement.detail.budgetLeft', 'Budget left in category')}
      </div>
      <Tooltip content={source}>
        <span tabIndex={0} className="inline-flex rounded-sm text-sm font-medium tabular focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
          {shown}
        </span>
      </Tooltip>
    </div>
  );
}

/**
 * The company-wide procurement list also appears on the project detail page; both surfaces read their own
 * data (`useProcurements` / `useProjectProcurements` + `useErpPurchases`), so this block is memoised on its
 * PROPS only. A host page re-rendering for a reason the list does not care about (a reference-query settle,
 * a wizard opening) now skips the whole table, while a change to its own query data or a filter callback
 * still re-renders it — the queries and the store subscriptions trigger it directly.
 */
/** A request waiting over a month keeps its age highlighted, under the purchase name and on the phone card. */
const waitingLong = (row: { status: string }, days: number) => row.status === 'Requested' && days > 30;

/** Project and category open as columns only when a person turns them on; until then the purchase cell names them. */
const HIDDEN_BY_DEFAULT: ReadonlySet<string> = new Set(['project', 'category']);

/** The least width of each column, read by the table and by the check that drops the columns that do not fit. */
const MIN_WIDTH = { procurement: 260, project: 130, category: 128, value: 92, stage: 140, 'next-step': 150, owner: 56 };

/** The grey line under a purchase name: its number and supplier, then the project and category. Each is said once. */
const purchaseSubtitle = (row: ProcurementWithRefs, ownColumnProject: boolean, places: Array<string | null> = []): React.ReactNode => {
  const seen = new Set([row.title, ...(ownColumnProject && row.project ? [projectDisplayName(row.project)] : [])]
    .map((value) => value.trim().toLocaleLowerCase()));
  const once = (value: string | null | undefined) => {
    const text = value?.trim();
    if (!text || seen.has(text.toLocaleLowerCase())) return [];
    seen.add(text.toLocaleLowerCase());
    return [text];
  };
  const parts = [row.code || row.pr_number, row.vendor?.name].flatMap((value, index) => once(value).map((text) => ({ text, number: index === 0 })));
  const placeText = places.flatMap(once).join(' · ');
  if (parts.length === 0) return placeText || undefined;
  return <><span>{parts.map((part, index) => <React.Fragment key={part.text}>{index > 0 && ' · '}<span className={part.number ? 'record-id' : undefined}>{part.text}</span></React.Fragment>)}</span>{placeText && ` · ${placeText}`}</>;
};

/** The record's change history, the same one its full page shows, in a second drawer. Nothing is read before the press. */
const DrawerHistoryLink: React.FC<{ procurementId: string; hideAmounts: boolean }> = ({ procurementId, hideAmounts }) => {
  const { t } = useTranslation('procurementRecord');
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="hit-target touch-target mt-2 text-sm font-medium text-primary-text underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
        {t('timeline.fullHistory', 'Full history')}
      </button>
      {open && <RecordHistoryDrawer entityType="procurement" entityId={procurementId} includeChildren hideAmounts={hideAmounts} onClose={() => setOpen(false)} />}
    </>
  );
};

export const ProcurementBlock: React.FC<ProcurementBlockProps> = React.memo(function ProcurementBlock({ projectId, providedRows: hostRows, providedMayOrder, partialTotal, rowFilter, rowOrder, groupBy, groupOrder, groupLabel, showCreate = true, filtersOutside = false, hiddenColumns, groupHeader, onClearFilters, onCountChange, summaryExtra, showStageBand = true, waitingReasons, drawerOnly = false }) {
  const summaryTarget = React.useContext(ListSummaryTargetContext);
  const { t } = useTranslation('procurement');
  // The state main action reuses the record page's labels, which live in the common catalogue.
  const { t: tCommon } = useTranslation();
  const { currentUser, role } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const openId = searchParams.get('open');
  // The drawer alone works on the one open row, so a long list costs it nothing and a closed drawer reads nothing.
  const providedRows = useMemo(() => (drawerOnly ? (hostRows ?? []).filter((row) => row.id === openId) : hostRows), [drawerOnly, hostRows, openId]);
  // roles-that-decide FR-RTD-009: the database gate says whether this person orders by built-in role.
  const readsMayOrder = drawerOnly ? providedMayOrder === undefined && openId !== null : providedRows === undefined;
  const legacyMayOrder = useMayOrderPurchases(readsMayOrder);
  const mayOrderByRole = readsMayOrder ? legacyMayOrder : providedMayOrder === true;
  const { openRecord } = useListReturn({ list: 'procurement' });
  const may = usePermission();
  const { realRole } = useEffectiveRole();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { exportXlsx, busy: exportBusy } = useExport();
  // A project's own list is not narrowed by the Project Manager scope, so its two reads are not made there.
  const builtInRoleKey = useBuiltInRoleKey();
  const listScope = useProcurementListScope(providedRows === undefined && !projectId && listsOwnProjectsOnly(realRole, builtInRoleKey));
  const companyQuery = useProcurements({ withRefs: true, withSharedDetails: true, scopeUserId: listScope.scopeUserId, enabled: providedRows === undefined && !projectId && listScope.ready });
  const projectQuery = useProjectProcurements(drawerOnly ? undefined : projectId, { openCommitments: false });
  const procurementQuery = projectId ? projectQuery : companyQuery;
  const { data, isPending, isError, refetch } = providedRows === undefined ? procurementQuery : { data: providedRows, isPending: false, isError: false, refetch: procurementQuery.refetch };
  React.useEffect(() => {
    onCountChange?.(isPending || isError || data == null ? null : data.length);
  }, [data, isError, isPending, onCountChange]);
  // An equipment officer also reads the rental purchases others raised; the read policy returns no other rows to them.
  const ownScoped = !drawerOnly && !projectId && isDeliveryRole(role) && !mayOrderByRole && currentUser?.built_in_role !== 'equipment_officer';
  const scopedRows = useMemo(() => (data ?? []).filter((row) => !ownScoped || row.requested_by_id === currentUser?.id),
    [data, ownScoped, currentUser?.id]);
  const rows = useMemo(() => scopedRows
    .filter((row) => !rowFilter || rowFilter(row))
    .sort(rowOrder ?? ((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())),
  [scopedRows, rowFilter, rowOrder]);
  const maySeePrices = useMaySeePrices(); // #2699: false only when the server says this person may not see amounts
  const canSeeMoney = may('view', 'procurement') && maySeePrices;
  const canApprove = may('transition', 'procurement');
  const canCreate = may('create', 'procurement');
  const canAttachDocument = may('create', 'procDoc');
  const canDecideRow = useCallback((row: ProcurementWithRefs) => canApprove &&
    pendingProcurementApprovals([row], currentUser?.id, can('decide', 'procurement', { realRole: role })).length > 0,
  [canApprove, currentUser?.id, role]);
  const embeddedDocuments = useMemo(() => providedRows?.every(row => Array.isArray(row.linkedPurchaseDocuments))
    ? providedRows.flatMap(row => row.linkedPurchaseDocuments ?? []) : undefined, [providedRows]);
  const erp = useErpPurchases(projectId, { enabled: canSeeMoney && embeddedDocuments === undefined });
  // #2101: one grouping pass per ERP data change, then one derivation per row — read by cells,
  // export accessors, the value/age comparators and the stage totals instead of 17 rescans.
  const erpDocuments = embeddedDocuments ?? erp.data;
  const erpByProcurement = useMemo(() => groupErpDocumentsByProcurement(erpDocuments), [erpDocuments]);
  const derivations = useMemo(() => {
    const byId = new Map<string, ProcurementRowDerivation>();
    for (const row of scopedRows) byId.set(row.id, deriveProcurementRow(row, erpByProcurement.get(row.id) ?? []));
    return byId;
  }, [scopedRows, erpByProcurement]);
  const derivationFor = useCallback((row: ProcurementWithRefs): ProcurementRowDerivation => (
    derivations.get(row.id) ?? deriveProcurementRow(row, erpByProcurement.get(row.id) ?? [])
  ), [derivations, erpByProcurement]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  // Stage chips read and write `?stage=` — the key this list's other filters already use
  // (`stageFromSearch` / `matchesStage` on the procurement page) — so a reload, a shared link or
  // Back from a record restores the stage. The write follows the `?open=` setter below: preserve
  // every unrelated parameter, replace the history entry.
  const selectedStage = PROCUREMENT_STAGES.find((stage) => stage.toLowerCase() === searchParams.get('stage')) ?? null;
  const setSelectedStage = useCallback((stage: ProcurementStage | null) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (stage) next.set('stage', stage.toLowerCase());
      else next.delete('stage');
      return next;
    }, { replace: true });
  }, [setSearchParams]);
  const [search, setSearch] = useState('');
  // The input keeps the value the user just typed; the expensive filter/derive pass reads the
  // deferred copy, so a keystroke never waits on the 300-row recompute (#2101).
  const deferredSearch = useDeferredValue(search);
  const [categoryFilter, setCategoryFilter] = useState('');
  const [ownerFilter, setOwnerFilter] = useState('');
  const [sort, setSort] = useState<SortState>();
  const [pendingDecision, setPendingDecision] = useState<PendingDecision | null>(null);
  // A shared ?open= link opens its record even when the current tab or filter hides the row.
  const selected = scopedRows.find((row) => row.id === openId) ?? null;
  const focusRow = selected;
  const { data: project } = useProject((drawerOnly ? undefined : projectId) ?? focusRow?.project_id ?? undefined);
  const detailQuery = useProcurementDetail(selected?.id);
  const setSelected = useCallback((row: ProcurementWithRefs | null) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (row) next.set('open', row.id);
      else next.delete('open');
      return next;
    }, { replace: true });
  }, [setSearchParams]);
  const transition = useMutation({
    mutationFn: ({ id, to, notes }: { id: string; to: ProcurementStatus; notes?: string }) => (
      notes === undefined ? repositories.procurement.transition(id, to) : repositories.procurement.transition(id, to, notes)
    ),
    onSuccess: (_data, { to }) => {
      if (to === 'Approved') safeTrack(() => trackPurchaseApproved(realRole ?? 'unknown'));
      if (to === 'Approved' || to === 'Rejected') safeTrack(() => { trackJobDone('PM-2'); trackJobDone('CF-AP-6'); });
      if (to === 'Rejected') safeTrack(() => trackJobDone('PM-3'));
      if (to === 'Ordered') safeTrack(() => trackJobDone('PUR-3'));
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['procurements'] });
      void queryClient.invalidateQueries({ queryKey: ['procurement'] });
    },
  });

  const statusName = useProcurementStatusName();
  const categoryLabel = useCallback((category: string | null) => category
    ? budgetCategoryLabel(category, t)
    : t('projectDetail.procurement.uncategorized', 'Uncategorized'), [t]);
  const categories = useMemo(() => [...new Set(rows.map((row) => row.budget_category).filter((value): value is ProcurementBudgetCategory => value !== null))]
    .sort((a, b) => categoryLabel(a).localeCompare(categoryLabel(b))), [rows, categoryLabel]);
  const owners = useMemo(() => [...new Map(rows.filter((row) => row.requested_by_id).map((row) => [
    row.requested_by_id!,
    row.requested_by?.full_name ?? t('projectDetail.procurement.unassigned', 'Unassigned'),
  ])).entries()].sort(([, a], [, b]) => a.localeCompare(b)), [rows, t]);

  const blockFilters = useMemo<FilterBarFilter[]>(() => [
    ...(categories.length > 0 ? [{
      key: 'category', label: t('projectDetail.procurement.table.category', 'Category'), kind: 'select' as const,
      options: [
        ...(rows.some((row) => !row.budget_category) ? [{ value: UNCATEGORIZED_FILTER, label: t('projectDetail.procurement.uncategorized', 'Uncategorized') }] : []),
        ...categories.map((category) => ({ value: category, label: categoryLabel(category) })),
      ],
    }] : []),
    {
      key: 'owner', label: t('procurement.raisedBy', 'Raised by'), kind: 'select' as const,
      options: [
        ...(rows.some((row) => !row.requested_by_id) ? [{ value: UNASSIGNED_FILTER, label: t('projectDetail.procurement.unassigned', 'Unassigned') }] : []),
        ...owners.map(([id, name]) => ({ value: id, label: name })),
      ],
    },
  ], [categories, categoryLabel, owners, rows, t]);

  const filteredRows = useMemo(() => {
    const filtered = rows.filter((row) => {
      if (selectedStage && stageForStatus(row.status) !== selectedStage) return false;
      if (categoryFilter === UNCATEGORIZED_FILTER && row.budget_category) return false;
      if (categoryFilter && categoryFilter !== UNCATEGORIZED_FILTER && row.budget_category !== categoryFilter) return false;
      if (ownerFilter === UNASSIGNED_FILTER && row.requested_by_id) return false;
      if (ownerFilter && ownerFilter !== UNASSIGNED_FILTER && row.requested_by_id !== ownerFilter) return false;
        return matchesSearch(row, deferredSearch);
    });
    if (!sort) return filtered;
    const direction = sort.dir === 'asc' ? 1 : -1;
    // #1459/#2101: money and age-in-stage come from the row's cached derivation, never a rescan.
    const sortValue = (row: ProcurementWithRefs): number | string => {
      switch (sort.key) {
        case 'title': return row.title;
        case 'category': return categoryLabel(row.budget_category);
        case 'value': return derivationFor(row).money.mostReal?.amount ?? 0;
        // #2497: the status column carries the age too, so it sorts by lifecycle step, then by days in that step.
        case 'stage': return (LIFECYCLE_RANK.get(row.status) ?? 99) * 1_000_000 + derivationFor(row).age;
        case 'age': return derivationFor(row).age;
        case 'owner': return row.requested_by?.full_name ?? '';
        case 'project': return row.project ? projectDisplayName(row.project) : '';
        default: return row.updated_at;
      }
    };
    const values = new Map(filtered.map((row) => [row.id, sortValue(row)]));
    return filtered.sort((a, b) => {
      const left = values.get(a.id);
      const right = values.get(b.id);
      const comparison = typeof left === 'number' && typeof right === 'number'
        ? left - right
        : String(left).localeCompare(String(right));
      return comparison * direction;
    });
  }, [rows, selectedStage, categoryFilter, ownerFilter, deferredSearch, sort, categoryLabel, derivationFor]);

  // The company list is numbered pages of 50 over the whole set (screen rule 11): the page lives in the address
  // (`?page=`, replaced like `stage` and `open`, absent on page 1). Search, sort, select-all and the stage band
  // still read the whole set. Any other filter or sort change starts again at page 1.
  const [pageSize, setPageSize] = usePageSize(COMPANY_LIST_PAGE_SIZE);
  const pageCount = Math.max(1, Math.ceil((partialTotal ?? filteredRows.length) / pageSize));
  const requestedPage = Math.floor(Number(searchParams.get('page'))) || 1;
  const page = Math.min(Math.max(1, requestedPage), pageCount);
  const setPage = useCallback((next: number) => {
    setSearchParams((current) => {
      const params = new URLSearchParams(current);
      if (next > 1) params.set('page', String(next)); else params.delete('page');
      return params;
    }, { replace: true });
  }, [setSearchParams]);
  const viewKey = [...searchParams.entries()].filter(([key]) => key !== 'page' && key !== 'open').map(([key, value]) => `${key}=${value}`).join('&')
    + `|${categoryFilter}|${ownerFilter}|${deferredSearch}|${sort?.key}:${sort?.dir}`;
  const lastViewKey = React.useRef(viewKey);
  React.useEffect(() => {
    if (drawerOnly || lastViewKey.current === viewKey) return;
    lastViewKey.current = viewKey;
    if (searchParams.has('page')) setPage(1);
  }, [drawerOnly, viewKey, searchParams, setPage]);
  const paged = (partialTotal ?? filteredRows.length) > pageSize;
  const pageRows = useMemo(() => filteredRows.slice((page - 1) * pageSize, page * pageSize), [filteredRows, page, pageSize]);

  const selectedRows = rows.filter((row) => selectedIds.has(row.id));
  const visibleIds = filteredRows.map((row) => row.id);
  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id));
  const projectCurrency = project?.currency ?? rows[0]?.currency ?? null;
  const totalsByStage = useMemo(() => stageTotals(rows, canSeeMoney, derivationFor, projectCurrency), [rows, canSeeMoney, derivationFor, projectCurrency]);

  // The header checkbox acts on the rows the table was handed; with a window that is 50 of the matching set, so a
  // multi-row change (select all / clear all) is widened to every matching row, as it was before the window.
  const onSelectionChange = (next: Set<string>) => {
    if (!paged) return setSelectedIds(next);
    const drawnIds = pageRows.map((row) => row.id);
    const added = drawnIds.filter((id) => next.has(id) && !selectedIds.has(id));
    const removed = drawnIds.filter((id) => !next.has(id) && selectedIds.has(id));
    if (added.length > 1) return setSelectedIds(new Set([...next, ...visibleIds]));
    if (removed.length > 1) return setSelectedIds(new Set([...next].filter((id) => !visibleIds.includes(id))));
    setSelectedIds(next);
  };
  const toggleVisibleSelection = () => setSelectedIds((current) => {
    const next = new Set(current);
    if (allVisibleSelected) visibleIds.forEach((id) => next.delete(id));
    else visibleIds.forEach((id) => next.add(id));
    return next;
  });

  const runTransition = async (targets: ProcurementWithRefs[], to: DecisionTarget, notes?: string) => {
    const results = await Promise.allSettled(targets.map((row) => transition.mutateAsync({ id: row.id, to, notes })));
    const failedIds = targets.filter((_row, index) => results[index].status === 'rejected').map((row) => row.id);
    const successCount = targets.length - failedIds.length;
    setSelectedIds((current) => new Set([...current].filter((id) => failedIds.includes(id))));
    if (successCount > 0 && failedIds.length === 0) {
      toast(
        to === 'Requested'
          ? t('projectDetail.procurement.toast.submitted', 'Submitted for approval')
          : to === 'Approved'
          ? t('projectDetail.procurement.toast.approved', 'Procurement approved')
          : to === 'Rejected'
            ? t('projectDetail.procurement.toast.returned', 'Procurement returned')
            : t('projectDetail.procurement.toast.cancelled', 'Procurement cancelled'),
        targets.length > 1
          ? t('projectDetail.procurement.toast.completedMany', '{{count}} records updated.', { count: successCount })
          : targets[0]?.title,
        'success',
      );
      return;
    }
    if (failedIds.length > 0) {
      const firstFailure = results.find((result) => result.status === 'rejected');
      const error = firstFailure?.status === 'rejected' ? firstFailure.reason : undefined;
      const classified = classifyMutationError(error);
      toast(
        successCount > 0
          ? t('projectDetail.procurement.toast.partial', 'Some records were updated')
          : classified.headline,
        t('projectDetail.procurement.toast.partialDetail', '{{updated}} updated; {{failed}} need review.', {
          updated: successCount,
          failed: failedIds.length,
        }),
        'warning',
      );
    }
  };

  const decide = (rowsToChange: ProcurementWithRefs[], target: DecisionTarget) => {
    if (rowsToChange.length === 0) return;
    // Write policy (OD-UX-1): Approve is a money decision, so it confirms against the amount, as on the record page.
    setPendingDecision({ rows: rowsToChange, target });
  };

  const openFullRecord = (row: ProcurementWithRefs) => navigate(`/procurement/${row.id}`);
  // The drawer's Open full page carries the same list-return context a direct row open captures
  // (useListReturn → openRecord, as ProcurementListRow does), so the record's Back returns to the
  // list the buyer came from — query string included. Where no /procurement context can be
  // captured (the project page's block), openRecord declines and the plain navigation stands.
  const openFullPage = (row: ProcurementWithRefs) => {
    if (openRecord(`/procurement/${row.id}`)) return;
    openFullRecord(row);
  };
  const attachDocument = (row: ProcurementWithRefs) => navigate(`/procurement/${row.id}/documents`);
  const copyRecordLink = async (row: ProcurementWithRefs) => {
    const href = `${window.location.origin}/procurement/${row.id}`;
    try {
      await navigator.clipboard.writeText(href);
      toast(t('projectDetail.procurement.toast.linkCopied', 'Link copied'), row.title, 'success');
    } catch {
      toast(t('projectDetail.procurement.toast.linkCopyFailed', 'Could not copy link'), href, 'warning');
    }
  };

  /** Row actions; inside the drawer the header already shows Open full page and the main action. */
  const rowMenu = (row: ProcurementWithRefs, inDrawer = false): RowMenuItem[] => {
    const items: RowMenuItem[] = inDrawer ? [] : [
      { label: t('projectDetail.procurement.rowMenu.open', 'Open procurement'), onClick: () => openFullRecord(row) },
    ];
    items.push({ label: t('procurement.rowMenu.recordDocument', 'Record another document'), onClick: () => openFullRecord(row) });
    if (canDecideRow(row)) {
      if (!inDrawer) items.push({ label: t('projectDetail.procurement.rowMenu.approve', 'Approve'), onClick: () => decide([row], 'Approved') });
      // In the drawer Return is a visible header button beside Approve, not a menu entry.
      if (!inDrawer) items.push({ label: t('projectDetail.procurement.rowMenu.return', 'Return'), onClick: () => decide([row], 'Rejected') });
    }
    // #3135: a Draft goes for approval from the list too (requester or Admin; transition_procurement is the authority).
    if (row.status === 'Draft' && (row.requested_by_id === currentUser?.id || role === 'Admin')) {
      items.push({ label: t('procurement.rowMenu.submit', 'Submit for approval'), onClick: () => { void runTransition([row], 'Requested'); } });
    }
    if (canAttachDocument) {
      items.push({ label: t('procurement.rowMenu.linkFile', 'Link a file'), onClick: () => attachDocument(row) });
    }
    items.push({
      label: t('procurement.rowMenu.export', 'Export'),
      onClick: () => { void exportXlsx([row], exportColumns, t('projectDetail.procurement.exportEntity', 'Procurement')); },
      disabled: exportBusy,
    });
    items.push({ label: t('projectDetail.procurement.rowMenu.copyLink', 'Copy link'), onClick: () => { void copyRecordLink(row); } });
    if (canApprove && !TERMINAL_STATUSES.includes(row.status)) {
      items.push({
        label: t('projectDetail.procurement.rowMenu.cancel', 'Cancel procurement'),
        onClick: () => decide([row], 'Cancelled'),
        danger: true,
      });
    }
    return items;
  };

  const stageDateTooltip = useCallback((row: ProcurementWithRefs) => {
    const dates = derivationFor(row).dates;
    const linked = erpByProcurement.get(row.id) ?? [];
    const steps = [
      { key: 'Request' as const, date: dates.request },
      { key: 'Order' as const, date: dates.order },
      { key: 'Receive' as const, date: dates.receive },
      { key: payStepLabel(Boolean(row.payments?.some((payment) => payment.status === 'Paid')) || linked.some((document) => document.doctype === 'Payment Entry')), date: dates.pay },
    ];
    const done = steps.filter((step) => step.date);
    if (done.length === 0) return t('procurement.noStepDates', 'No step dates recorded yet.');
    return (
      <div className="space-y-1">
        {done.map((step) => (
          <div key={step.key} className="flex justify-between gap-4">
            <span>{stageText(step.key, t)}</span><span>{formatDay(step.date)}</span>
          </div>
        ))}
      </div>
    );
  }, [t, derivationFor, erpByProcurement]);

  /** One amount per row; the unpaid balance remains available in its tooltip. */
  const rowAmount = useCallback((row: ProcurementWithRefs, inline = false) => {
    const money = derivationFor(row).money;
    const amount = money.mostReal?.amount;
    const unpaid = unpaidVisibleToRole(role) ? unpaidText(money, row.currency, t) : null;
    const tip = [
      t('procurement.moneyTooltip', 'Most recorded amount: paid, invoiced, ordered, then requested. Source: procurement records.'),
      unpaid ? `${unpaid}. ${t('procurement.unpaidTooltip', 'Invoice amount less recorded payments, or the ERP outstanding balance.')}` : null,
    ].filter(Boolean).join(' ');
    if (amount === undefined) return <span className="text-sm text-muted-foreground">{t('procurement.moneyUnknown', 'Not recorded')}</span>;
    // Owner tidy ruling 2026-10-29: the stage word under the amount is gone — the
    // Stage pill in its own column already says it (the balance stays in the tooltip).
    return (
      <span className={inline ? 'inline-flex items-baseline gap-1.5' : 'block text-right'}>
        <Tooltip content={tip}>
          <span tabIndex={0} className="rounded-sm font-medium tabular focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
            {formatCurrency(amount, row.currency)}
          </span>
        </Tooltip>
      </span>
    );
  }, [derivationFor, role, t]);

  /** Days in the current stage, said as a person would: "today" rather than a column of zeros. */
  const ageText = useCallback((days: number) => (days === 0
    ? t('procurement.inStageToday', 'Today')
    : t('procurement.inStageDaysLong', { count: days, defaultValue_one: '{{count}} day in stage', defaultValue_other: '{{count}} days in stage' })), [t]);


  // The columns that do not fit leave first: Raised by, then Project. The width read is the list's own layout width,
  // so it already follows the person's text size.
  // The table waits for the first read, which runs before the first paint: without it every row is drawn once with all the
  // columns and at once again without those that do not fit.
  const [listWidth, setListWidth] = useState<number | null>(null);
  const listRef = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const read = () => setListWidth(el.clientWidth);
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  // Owner tidy ruling 2026-10-29: when every row in view is uncategorized the category carries no information. A project
  // tab then drops the column; the company list keeps offering it in the column menu.
  const showsCategoryColumn = !projectId || filteredRows.length === 0 || filteredRows.some((row) => row.budget_category);
  const shownHidden = useMemo(() => {
    const hidden = new Set<string>(hiddenColumns ?? (projectId ? [] : HIDDEN_BY_DEFAULT));
    if (!listWidth) return hidden;
    const present = (Object.keys(MIN_WIDTH) as Array<keyof typeof MIN_WIDTH>)
      .filter((key) => (key !== 'project' || !projectId) && (key !== 'category' || showsCategoryColumn) && (key !== 'value' || canSeeMoney));
    return hideColumnsThatDoNotFit(present.map((key) => ({ key, minSize: MIN_WIDTH[key] })), hidden, listWidth);
  }, [hiddenColumns, projectId, listWidth, showsCategoryColumn, canSeeMoney]);
  // The purchase cell names what has no column of its own in view. A project tab is one project, with a category column.
  const projectInCell = !projectId && shownHidden.has('project');
  const categoryInCell = !projectId && shownHidden.has('category');

  const columns = useMemo<Column<ProcurementWithRefs>[]>(() => {
    // #2497: one money column at 1440 — the amount in full, with how much of the invoiced amount is paid under it.
    const paidShare = (row: ProcurementWithRefs) => {
      const money = derivationFor(row).money;
      if (money.invoiced.unknown || money.paid.unknown || !money.invoiced.amount) return null;
      const paid = money.paid.amount ?? 0;
      return { paid, invoiced: money.invoiced.amount, percent: Math.max(0, Math.min(100, (paid / money.invoiced.amount) * 100)) };
    };
    const valueColumn: Column<ProcurementWithRefs> = {
      key: 'value',
      header: t('projectDetail.procurement.table.value', 'Value'),
      kind: 'money',
      align: 'num',
      size: 120,
      minSize: MIN_WIDTH.value,
      sortKey: 'value',
      cell: (row) => {
        const share = paidShare(row);
        return (
          <div className="flex flex-col items-end">
            {rowAmount(row)}
            {share && (
              <Tooltip content={t('procurement.settlementTooltip', 'Recorded paid amount compared with recorded invoices.')}>
                <span tabIndex={0} title={`${formatCurrency(share.paid, row.currency)} / ${formatCurrency(share.invoiced, row.currency)}`} className="whitespace-nowrap rounded-sm text-label tabular-nums text-muted-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
                  {/* #2089: the share is a locale-formatted percent, never a raw float. */}
                  {t('procurement.paidShare', '{{percent}} paid', { percent: formatPercent(share.percent / 100, 0) })}
                </span>
              </Tooltip>
            )}
          </div>
        );
      },
      exportValue: (row) => derivationFor(row).money.mostReal?.amount ?? '',
    };
    const exportOnly = (column: Column<ProcurementWithRefs>): Column<ProcurementWithRefs> => ({ ...column, exportOnly: true, cell: () => null });
    const tableColumns: Column<ProcurementWithRefs>[] = [
      {
        key: 'procurement',
        header: t('projectDetail.procurement.table.procurement', 'Procurement'),
        kind: 'text',
        rowHeader: true,
        // The name column takes the width the fixed columns leave, so the table fits 1440 without a sideways scroll (#2134).
        size: 300,
        minSize: MIN_WIDTH.procurement,
        sortKey: 'title',
        lead: () => <RecordHeaderIcon variant="quiet"><Icon name="procurement" /></RecordHeaderIcon>,
        cell: (row) => {
          const age = derivationFor(row).age;
          return (
            <div className="flex min-w-0 flex-col">
              <TwoLineCell
                // #2135: the title line clips, so it gets 4px of room each way (taken back by the margin) for the button's 24px hit area.
                // The grey line may take two lines, so a long supplier or project is not cut.
                className="[&>span:first-child]:-my-1 [&>span:first-child]:py-1 [&>span:nth-child(2)]:line-clamp-2"
                title={<button type="button" aria-label={t('table.openRow', 'Open {{name}}', { name: row.title })} onClick={() => setSelected(row)} title={row.title} className="hit-target max-w-full text-left font-medium text-foreground hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"><span className="line-clamp-2">{row.title}</span></button>}
                subtitle={purchaseSubtitle(row, !projectId && !projectInCell, [
                  projectInCell && row.project ? projectDisplayName(row.project) : null,
                  categoryInCell && row.budget_category ? categoryLabel(row.budget_category) : null,
                ])}
              />
              {!TERMINAL_STATUSES.includes(row.status) && <span className={`text-label leading-tight ${waitingLong(row, age) ? 'font-medium text-hl-badge-warning-ink' : 'text-muted-foreground'}`}>{waitingReasons?.get(row.id) ?? ageText(age)}</span>}
            </div>
          );
        },
        exportValue: (row) => row.title,
      },
      ...(projectId ? [] : [{
        key: 'project',
        header: t('procurement.projectColumn', 'Project'),
        kind: 'text' as const,
        defaultHidden: true,
        size: 190,
        minSize: MIN_WIDTH.project,
        sortKey: 'project',
        cell: (row: ProcurementWithRefs) => <span className="line-clamp-2 whitespace-normal break-words text-muted-foreground">{row.project ? projectDisplayName(row.project) : '—'}</span>,
        exportValue: (row: ProcurementWithRefs) => (row.project ? projectDisplayName(row.project) : ''),
      }]),
      ...(showsCategoryColumn ? [{
        key: 'category',
        header: t('projectDetail.procurement.table.category', 'Category'),
        kind: 'text' as const,
        defaultHidden: !projectId,
        // #1791: the longest category word stays whole in English and Bahasa ("Subkontraktor" is 80.1px at 14px).
        size: 128,
        minSize: MIN_WIDTH.category,
        sortKey: 'category',
        cell: (row: ProcurementWithRefs) => <span className="break-normal">{categoryLabel(row.budget_category)}</span>,
        exportValue: (row: ProcurementWithRefs) => categoryLabel(row.budget_category),
      }] : [exportOnly({ key: 'category', header: t('projectDetail.procurement.table.category', 'Category'), kind: 'text', cell: () => null, exportValue: (row) => categoryLabel(row.budget_category) })]),
      ...(canSeeMoney ? [valueColumn, exportOnly({
        key: 'settlement',
        header: t('procurement.settlement', 'Paid / invoiced'),
        kind: 'text',
        cell: () => null,
        exportValue: (row) => {
          const money = derivationFor(row).money;
          return money.invoiced.unknown || money.paid.unknown ? '' : `${money.paid.amount ?? 0} / ${money.invoiced.amount ?? 0}`;
        },
      })] : []),
      {
        key: 'stage',
        header: t('projectDetail.procurement.table.status', 'Status'),
        kind: 'text',
        size: 170,
        minSize: MIN_WIDTH.stage,
        maxSize: 170,
        sortKey: 'stage',
        // The pill ends in an ellipsis before it can touch the next step; its whole word is the title.
        cell: (row) => (
          <Tooltip content={stageDateTooltip(row)}>
            <span tabIndex={0} title={statusName(row.status)} className="inline-flex max-w-[150px] overflow-hidden text-ellipsis rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
              <StatusBadge tone={procurementTone(row.status)} className="min-w-0 max-w-full shrink"><span className="min-w-0 overflow-hidden text-ellipsis">{statusName(row.status)}</span></StatusBadge>
            </span>
          </Tooltip>
        ),
        exportValue: (row) => statusName(row.status),
      },
      {
        key: 'next-step',
        header: t('projectDetail.procurement.table.nextStep', 'Next step'),
        kind: 'text',
        // The step's words are long in Bahasa ("Minta penawaran atau pesan"): the column prefers room for one line, and
        // the button wraps to two lines rather than push the table past its card when the page is tight.
        size: 180,
        minSize: MIN_WIDTH['next-step'],
        maxSize: 180,
        cell: (row) => {
          const next = TERMINAL_STATUSES.includes(row.status) ? null : nextStepText(row.status, canDecideRow(row), t);
          if (!next) return <span className="text-muted-foreground">—</span>;
          const mine = canDecideRow(row);
          // The step this person takes is a button; a step that waits on someone else reads as grey text.
          return mine || row.status !== 'Requested'
            ? <Button variant="outline" size="sm" className="h-auto min-h-7 whitespace-normal py-1 text-left" onClick={() => navigate(`/procurement/${row.id}`)}>{next}</Button>
            : <span className="text-muted-foreground">{next}</span>;
        },
        exportValue: (row) => nextStepText(row.status, canDecideRow(row), t),
      },
      {
        key: 'owner',
        header: t('procurement.raisedBy', 'Raised by'),
        kind: 'text',
        // Initials only (#2134): the full name is the title and the accessible name.
        size: 56,
        minSize: MIN_WIDTH.owner,
        maxSize: 56,
        sortKey: 'owner',
        cell: (row) => (row.requested_by?.full_name
          ? <Avatar name={row.requested_by.full_name} />
          : <Avatar name={t('projectDetail.procurement.unassigned', 'Unassigned')} initials="—" />),
        exportValue: (row) => row.requested_by?.full_name ?? '',
      },
      exportOnly({ key: 'age', header: t('procurement.inStage', 'In stage'), kind: 'number', cell: () => null, exportValue: (row) => derivationFor(row).age }),
    ];
    return tableColumns;
  }, [canSeeMoney, t, statusName, categoryLabel, canDecideRow, stageDateTooltip, derivationFor, projectId, rowAmount, showsCategoryColumn, ageText, navigate, setSelected, projectInCell, categoryInCell, waitingReasons]);

  const exportColumns = columns;
  const selectedForExport = selectedRows;
  const onSort = (key: string) => setSort((current) => ({
    key,
    dir: current?.key === key && current.dir === 'asc' ? 'desc' : 'asc',
  }));

  const heading = t('projectDetail.procurement.title', 'Procurement');
  // A host page that filters outside hands over already-narrowed rows; an empty result is still "no match", not "none yet".
  const hasUnfilteredRows = (filtersOutside ? scopedRows : rows).length > 0;
  const hasVisibleErpPurchases = canSeeMoney && (
    erp.isError || (erp.data ?? []).some((row) => row.procurementId === null || Number(row.outstanding ?? 0) > 0)
  );
  const globalErrorSub = projectId
    ? t('projectDetail.procurement.error.sub', "Something went wrong fetching this project's procurement.")
    : t('procurement.error.sub', 'Something went wrong fetching procurement.');

  const runDecisionFromDialog = (reason?: string) => {
    if (!pendingDecision) return;
    const decision = pendingDecision;
    setPendingDecision(null);
    void runTransition(decision.rows, decision.target, decision.target === 'Rejected' ? reason : undefined);
  };

  const drawerDetails = detailQuery.data;
  const documents = drawerDetails ? recordDocuments(drawerDetails, t) : [];
  const drawerErpDocuments = selected ? erpByProcurement.get(selected.id) ?? [] : [];
  const drawerMoney = selected ? procurementMoney({
    total_value: selected.total_value,
    purchase_requests: drawerDetails?.purchase_requests ?? selected.purchase_requests,
    purchase_orders: drawerDetails?.purchase_orders ?? selected.purchase_orders,
    procurement_invoices: drawerDetails?.invoices ?? selected.procurement_invoices,
    payments: (drawerDetails?.payments ?? selected.payments ?? []).filter((payment) => payment.status === 'Paid'),
    erpDocuments: drawerErpDocuments.map((document) => ({ doctype: document.doctype, grand_total: document.grandTotal, outstanding_amount: document.outstanding })),
  }) : null;
  const dates = selected ? stageDates({
    purchase_requests: drawerDetails?.purchase_requests ?? selected.purchase_requests,
    purchase_orders: drawerDetails?.purchase_orders ?? selected.purchase_orders,
    receipts: drawerDetails?.receipts ?? selected.receipts,
    invoices: drawerDetails?.invoices ?? selected.procurement_invoices,
    payments: drawerDetails?.payments ?? selected.payments,
  }, drawerErpDocuments.map((document) => ({ doctype: document.doctype, docDate: document.docDate }))) : null;
  const hasPayment = Boolean((drawerDetails?.payments ?? selected?.payments ?? []).some((payment) => payment.status === 'Paid'))
    || drawerErpDocuments.some((document) => document.doctype === 'Payment Entry');
  const paymentDate = (drawerDetails?.payments ?? selected?.payments ?? [])
    .filter((payment) => payment.status === 'Paid')
    .map((payment) => payment.date ?? payment.created_at)
    .filter((date): date is string => Boolean(date))
    .sort()[0]
    ?? drawerErpDocuments.filter((document) => document.doctype === 'Payment Entry').map((document) => document.docDate).filter((date): date is string => Boolean(date)).sort()[0]
    ?? null;
  const invoiceDate = (drawerDetails?.invoices ?? selected?.procurement_invoices ?? [])
    .map((invoice) => invoice.invoice_date ?? invoice.created_at)
    .filter((date): date is string => Boolean(date))
    .sort()[0]
    ?? drawerErpDocuments.filter((document) => document.doctype === 'Purchase Invoice').map((document) => document.docDate).filter((date): date is string => Boolean(date)).sort()[0]
    ?? null;
  // L12: the Request step is dated by its purchase request document, the same source the record page reads.
  const timeline = selected ? [
    { key: 'Request' as const, date: dates?.request ?? null },
    { key: 'Order' as const, date: dates?.order ?? null },
    { key: 'Receive' as const, date: dates?.receive ?? null },
    { key: payStepLabel(hasPayment), date: hasPayment ? paymentDate : invoiceDate },
  ] : [];
  // B4: the drawer offers the record page's own main action for this state and viewer.
  const drawerDetailLoaded = Boolean(selected && drawerDetails && drawerDetails.id === selected.id);
  const drawerStepRecord = drawerDetails ? { project_id: drawerDetails.project_id, status: drawerDetails.status, approved_by_id: drawerDetails.approved_by_id,
    requested_by_id: drawerDetails.requested_by_id, has_bill: hasPayableBill(drawerDetails.invoices), invoiced_by_id: invoicedById(drawerDetails.statusEvents), viewOnly: role !== realRole } : undefined;
  const drawerMain = selected && drawerDetails && drawerDetailLoaded ? stateMainAction(
    drawerDetails.status,
    sortActions(allowedActions(
      drawerDetails.status,
      role ?? '',
      drawerDetails.requested_by_id === currentUser?.id,
      Boolean(currentUser?.id) && drawerDetails.approved_by_id === currentUser?.id,
      tCommon,
      mayDecideRoutedApproval(drawerDetails.approvalRoute ?? selected.approvalRoute, currentUser?.id, can('decide', 'procurement', { realRole: role })) && may('approve', 'procurement'),
      (drawerDetails.payments?.length ?? 0) > 0,
      purchaseHasValue(drawerDetails),
      mayOrderByRole,
      undefined,
      may('recordSteps', 'procurement', { record: drawerStepRecord }),
      may('recordPayment', 'procurement', { record: drawerStepRecord, currentUserId: currentUser?.id }),
      may('pay', 'procurement'),
    )),
    tCommon,
  ) : undefined;
  const runDrawerMain = () => {
    if (!selected || !drawerMain) return;
    if (drawerMain.transition.to === 'Approved') {
      decide([selected], 'Approved');
      return;
    }
    // The record page starts the same step on arrival (router state, so a shared link never starts it).
    navigate(`/procurement/${selected.id}`, { state: { runMainAction: drawerMain.transition.to } });
  };
  const drawerUnpaid = selected && drawerMoney && unpaidVisibleToRole(role) ? unpaidText(drawerMoney, selected.currency, t) : null;
  const stageStats = PROCUREMENT_STAGES.map((key) => {
    const stageRows = rows.filter((row) => stageForStatus(row.status) === key);
    return { key, rows: stageRows, currencyTotals: totalsByStage.get(key) ?? [] };
  });
  const moneyTooltip = t(
    'procurement.moneyTooltip',
    'Most recorded amount: paid, invoiced, ordered, then requested. Source: procurement records.',
  );

  const stageBand = isPending ? (
        <div className={projectId ? undefined : 'rounded-card border border-border bg-card'}><ListState variant="loading" rows={3} /></div>
      ) : !isError && data && (
        <ProcurementStageBand joined={Boolean(summaryTarget)} label={t('projectDetail.procurement.stageBand.label', 'Procurement stages')}>
          {stageStats.map(({ key, rows: stageRows, currencyTotals }) => {
            const stageLabel = stageText(key, t);
            const forYou = key === 'Request' && canApprove
              ? pendingProcurementApprovals(stageRows, currentUser?.id, can('decide', 'procurement', { realRole: role })).length
              : 0;
            const countTooltip = projectId
              ? t('projectDetail.procurement.stageCountTooltip', 'Count of procurements currently in {{stage}}. Source: project procurement cases.', { stage: stageLabel })
              : t('procurement.stageCountTooltip', 'Count of procurements currently in {{stage}}. Source: company procurement cases.', { stage: stageLabel });
            const source = canSeeMoney ? `${countTooltip} ${moneyTooltip}` : countTooltip;
            return (
              <Tooltip key={key} content={source} block>
                <button
                  type="button"
                  aria-pressed={selectedStage === key}
                  onClick={() => setSelectedStage(selectedStage === key ? null : key)}
                  className={`relative flex min-h-[55px] w-full min-w-0 flex-col items-start justify-center py-1.5 pl-12 pr-3 text-left transition-colors focus-visible:relative focus-visible:z-10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring ${selectedStage === key ? 'bg-accent outline outline-1 -outline-offset-1 outline-primary/30' : 'bg-card hover:bg-accent/40'}`}
                >
                  <span aria-hidden className={`absolute left-3 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-md text-card [&_svg]:size-4 ${ICON_TONE[STAGE_ICON[key].tone]}`}><Icon name={STAGE_ICON[key].name} /></span>
                  <span className="text-label font-normal text-muted-foreground">{stageLabel}</span>
                  <span className="flex min-w-0 w-full flex-wrap items-baseline gap-x-2">
                    <span className={LIST_BAND_VALUE_CLASS}>{stageRows.length}</span>
                    <span className="min-w-0 text-label tabular-nums text-muted-foreground">
                      {canSeeMoney && currencyTotals.length > 0 && currencyTotals.map((item, index) => <span key={item.currency} title={formatCurrency(item.value, item.currency, { precision: 'minor' })}>{index > 0 ? ' + ' : ''}{formatBandMoney(item.value, item.currency)}</span>)}
                      {canSeeMoney && currencyTotals.length > 0 && forYou > 0 && ' · '}
                      {forYou > 0 && <span className="font-medium text-primary-text">{t('projectDetail.procurement.forYou', '{{count}} for you', { count: forYou })}</span>}
                      {(!canSeeMoney || currencyTotals.length === 0) && forYou === 0 && t('procurement:stageCountContext', { count: rows.length, defaultValue_one: 'of {{count}} procurement', defaultValue_other: 'of {{count}} procurements' })}
                    </span>
                  </span>
                </button>
              </Tooltip>
            );
          })}
          {summaryExtra}
        </ProcurementStageBand>
      );

  return (
    <div className="space-y-4">
      {!drawerOnly && !maySeePrices && data && <WithheldPrice />}
      {!drawerOnly && showStageBand && partialTotal === undefined && (summaryTarget ? createPortal(stageBand, summaryTarget) : stageBand)}
      {!drawerOnly && <div ref={listRef} className="min-w-0">
      {listWidth !== null && <ProcurementList
        label={heading}
        rows={pageRows}
        total={partialTotal ?? filteredRows.length}
        pagination={{ page, pageSize, onPageChange: setPage, onPageSizeChange: setPageSize }}
        columns={columns}
        embedded={false}
        bareEmpty={!hasUnfilteredRows}
        accessibleName={projectId ? t('projectDetail.procurement.table.accessibleName', 'Project procurement') : t('procurement.table.accessibleName', 'Procurement')}
        rowMenu={(row) => rowMenu(row)}
        compactRows
        groupBy={groupBy}
        groupOrder={groupOrder}
        groupLabel={groupLabel}
        groupHeaderSpan={Boolean(groupBy)}
        groupHeader={groupBy ? groupHeader : undefined}
        hiddenColumns={shownHidden}
        // The phone card names the requester in its details, so its title carries no context line.
        mobileCardTitle={(row) => (
          <TwoLineCell
            titleLines={2}
            title={<button type="button" aria-label={t('table.openRow', 'Open {{name}}', { name: row.title })} onClick={() => setSelected(row)} className="max-w-full text-left font-medium text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">{row.title}</button>}
            subtitle={purchaseSubtitle(row, false)}
          />
        )}
        mobileCardDetails={(row) => {
          // L3: a phone row reads title · stage · one amount · next step; age and raiser ride along unlabelled.
          const next = TERMINAL_STATUSES.includes(row.status) ? null : nextStepText(row.status, canDecideRow(row), t);
          const owner = row.requested_by?.full_name ?? t('projectDetail.procurement.unassigned', 'Unassigned');
          const days = derivationFor(row).age;
          return (
            <div className="space-y-1.5">
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <StatusBadge tone={procurementTone(row.status)}>{statusName(row.status)}</StatusBadge>
                {canSeeMoney && rowAmount(row, true)}
              </div>
              {next && (
                <div className="flex min-w-0">
                  <Button variant="outline" size="sm" onClick={() => navigate(`/procurement/${row.id}`)}>{next}</Button>
                </div>
              )}
              {/* #2434: the owner takes its own line under the action, so a long Bahasa label never cuts the name. */}
              <span className="sr-only">{t('procurement.raisedBy', 'Raised by')}</span>
              <OwnerCell name={row.requested_by?.full_name} empty={owner} detail={TERMINAL_STATUSES.includes(row.status) ? undefined : ageText(days)} detailClassName={waitingLong(row, days) ? 'font-medium text-hl-badge-warning-ink' : undefined} />
            </div>
          );
        }}
        selectedKey={selected?.id}
        selection={{ selectedIds, onChange: onSelectionChange, rowLabel: (row) => t('projectDetail.procurement.selection.selectRow', 'Select {{name}}', { name: row.title }) }}
        sort={sort}
        onSort={partialTotal === undefined ? onSort : undefined}
        onSortChange={partialTotal === undefined ? setSort : undefined}
        tableId={projectId ? 'project-procurement' : 'company-procurement'}
        state={isPending ? 'loading' : isError ? 'error' : filteredRows.length === 0 ? 'empty' : undefined}
        recordName={t('recordPlural', 'procurements')}
        filteredEmpty={hasUnfilteredRows ? { onClearFilters: () => {
          setSearch(''); setCategoryFilter(''); setOwnerFilter(''); setSelectedStage(null); onClearFilters?.();
        } } : undefined}
        emptyTitle={projectId
          // N7: an engineer only ever sees the procurements they raised, so an empty project says exactly that.
          ? (isDeliveryRole(role)
            ? t('projectDetail.procurement.empty.engineerTitle', "You haven't raised a procurement on this project.")
            : t('projectDetail.procurement.empty.title', 'No procurement on this project yet.'))
          : t('procurement.empty.title', 'No procurement yet.')}
        emptySub={projectId && hasVisibleErpPurchases
          ? t('uxs19.projectEmptyScope', 'Purchases recorded in ERPNext appear below.')
          // The company list says what it leaves out, so an empty list is not read as "no purchases at all".
          : !projectId ? t('procurement.empty.scopeNote', 'Purchases recorded only in the accounting system are not listed here.') : undefined}
        errorTitle={projectId ? t('projectDetail.procurement.error.title', 'Procurement could not be loaded.') : t('procurement.error.title', 'Procurement could not be loaded.')}
        errorSub={globalErrorSub}
        onRetry={() => { void refetch(); }}
      >
        {(selectedRows.length > 0 || !filtersOutside) && <div className="flex min-h-[58px] flex-wrap items-center gap-2 border-b border-border px-3 py-2.5 sm:px-4">
          {selectedRows.length > 0 ? (
            <SelectionActionBar label={t('projectDetail.procurement.selection.count', '{{count}} selected', { count: selectedRows.length })} summary={t('projectDetail.procurement.selection.count', '{{count}} selected', { count: selectedRows.length })}>
              <Button variant="ghost" size="sm" onClick={toggleVisibleSelection}>
                {allVisibleSelected
                  ? t('projectDetail.procurement.selection.clearVisible', 'Clear visible')
                  : t('projectDetail.procurement.selection.selectVisible', 'Select visible')}
              </Button>
              {selectedRows.some((row) => canDecideRow(row)) && (
                <>
                  <Button variant="outline" size="sm" onClick={() => decide(selectedRows.filter(canDecideRow), 'Rejected')} disabled={transition.isPending}>
                    {t('projectDetail.procurement.bulk.return', 'Return')}
                  </Button>
                  <Button size="sm" onClick={() => decide(selectedRows.filter(canDecideRow), 'Approved')} disabled={transition.isPending}>
                    <Icon name="check" />{t('projectDetail.procurement.bulk.approve', 'Approve')}
                  </Button>
                </>
              )}
              <ExportButton
                rows={selectedForExport}
                columns={exportColumns}
                entity={t('projectDetail.procurement.exportEntity', 'Procurement')}
                label={t('projectDetail.procurement.bulk.export', 'Export')}
              />
              <Button variant="ghost" size="sm" onClick={() => setSelectedIds(new Set())}>
                {t('projectDetail.procurement.selection.clear', 'Clear selection')}
              </Button>
            </SelectionActionBar>
          ) : (
            <>
              {/* The host page that owns its filters (the purchases list) shows them above every view; a project tab keeps its own here. */}
              <FilterBar
                className="min-w-0 flex-1"
                searchKey="q"
                searchLabel={t('projectDetail.procurement.searchLabel', 'Search procurement')}
                searchPlaceholder={t('projectDetail.procurement.search', 'Search procurement…')}
                filters={blockFilters}
                values={{ q: search, category: categoryFilter, owner: ownerFilter }}
                onChange={(key, value) => {
                  if (key === 'q') setSearch(value);
                  else if (key === 'category') setCategoryFilter(value);
                  else setOwnerFilter(value);
                }}
                onClear={() => { setSearch(''); setCategoryFilter(''); setOwnerFilter(''); setSelectedStage(null); }}
                shown={filteredRows.length}
                total={paged ? undefined : rows.length}
              />
              {canCreate && showCreate && (
                <Button size="sm" onClick={() => { if (projectId) safeTrack(() => trackJobStarted('ENG-3', 'ENG-4')); navigate(projectId ? `/procurement/new?project=${encodeURIComponent(projectId)}` : '/procurement/new'); }}>
                  <Icon name="plus" />{t('projectDetail.procurement.newRequest', 'New procurement')}
                </Button>
              )}
            </>
          )}
        </div>}

      </ProcurementList>}
      </div>}

      <Drawer
        open={selected !== null}
        title={selected?.title ?? t('projectDetail.procurement.detail.title', 'Procurement details')}
        subtitle={selected ? [selected.code, selected.vendor?.name].filter(Boolean).join(' · ') || undefined : undefined}
        status={selected ? <ProcurementStatusPill status={selected.status} /> : undefined}
        width="lg"
        loading={transition.isPending}
        nestedOpen={pendingDecision !== null}
        onClose={() => setSelected(null)}
        headerActions={selected ? <>
          {drawerMain?.transition.to === 'Approved' && canDecideRow(selected) && (
            <Button size="sm" variant="outline" onClick={() => decide([selected], 'Rejected')} disabled={transition.isPending}>
              {t('projectDetail.procurement.rowMenu.return', 'Return')}
            </Button>
          )}
          {drawerMain && <Button size="sm" onClick={runDrawerMain} disabled={transition.isPending || (drawerMain.transition.to === 'Requested' && (drawerDetails?.items?.length ?? 0) === 0)}>
            {drawerMain.label}
          </Button>}
          <Link
            to={`/procurement/${selected.id}`}
            onClick={(event) => {
              // Modified / new-tab clicks keep the plain href (no return context crosses into
              // another browsing context); a plain left-click routes through the shared opener.
              if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
              event.preventDefault();
              openFullPage(selected);
            }}
            // Beside the step's own buttons it is the quiet way out; alone it keeps the outline so its text meets the edge.
            className={buttonClasses(drawerMain ? 'ghost' : 'outline', 'sm')}
          >
            {t('projectDetail.procurement.detail.openFullRecord', 'Open full page')}
          </Link>
          <MenuButton items={rowMenu(selected, true)} ariaLabel={t('procurement.moreActions', 'More procurement actions')} />
        </> : undefined}
      >
        {selected && (
          <div className="space-y-6">
            <section className="grid grid-cols-2 gap-x-5 gap-y-4 text-sm">
              <div className="space-y-1">
                <div className="text-sm text-muted-foreground">{t('projectDetail.procurement.detail.category', 'Category')}</div>
                <div className="font-medium">{categoryLabel(selected.budget_category)}</div>
              </div>
              {canSeeMoney && (
                <div className="space-y-1">
                  <div className="text-sm text-muted-foreground">{t('projectDetail.procurement.detail.value', 'Value')}</div>
                  <Tooltip content={moneyTooltip}>
                    <span tabIndex={0} className="inline-flex rounded-sm font-medium tabular focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
                      {drawerMoney?.mostReal ? formatCurrency(drawerMoney.mostReal.amount, selected.currency) : t('procurement.moneyUnknown', 'Not recorded')}
                    </span>
                  </Tooltip>
                  {drawerMoney?.mostReal && <div className="text-sm text-muted-foreground">{moneyBasisText(drawerMoney.mostReal.kind, t)}</div>}
                  {drawerUnpaid && (
                    <Tooltip content={t('procurement.unpaidTooltip', 'Invoice amount less recorded payments, or the ERP outstanding balance.')}>
                      <div tabIndex={0} className="rounded-sm text-sm font-medium text-warning-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
                        {drawerUnpaid}
                      </div>
                    </Tooltip>
                  )}
                </div>
              )}
              <div className="space-y-1">
                <div className="text-sm text-muted-foreground">{t('projectDetail.procurement.detail.owner', 'Owner')}</div>
                <div className="inline-flex min-w-0 items-center gap-2 font-medium">
                  <Avatar name={selected.requested_by?.full_name} decorative />
                  <span className="truncate">{selected.requested_by?.full_name ?? t('projectDetail.procurement.unassigned', 'Unassigned')}</span>
                </div>
              </div>
              <div className="space-y-1">
                <div className="text-sm text-muted-foreground">{t('procurement.ageInStage', 'Age in stage')}</div>
                <Tooltip content={t('procurement.ageInStageTooltip', 'Days since the current procurement stage was most recently entered.')}>
                  <span tabIndex={0} className="inline-flex rounded-sm tabular text-muted-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
                    {t('procurement.ageInStageDays', '{{count}}d', { count: selected ? derivationFor(selected).age : 0 })}
                  </span>
                </Tooltip>
              </div>
              {canSeeMoney && project && drawerMoney?.mostReal && (
                <ProcurementBudgetLeft project={project} row={selected} amount={drawerMoney.mostReal.amount} t={t} />
              )}
              {/* The header buttons already name the viewer's own next step; the line stays for anyone who cannot act. */}
              {!drawerMain && <div className="col-span-full space-y-1">
                <div className="text-sm text-muted-foreground">{t('projectDetail.procurement.table.nextStep', 'Next step')}</div>
                <div className={selected.status === 'Requested' && canApprove ? 'font-medium text-primary-text' : 'text-muted-foreground'}>
                  {nextStepText(selected.status, canDecideRow(selected), t)}
                </div>
              </div>}
            </section>

            {/* The request's budget evidence, the same block the record page shows (tinted when it waits on the viewer). */}
            {canSeeMoney && drawerDetailLoaded && drawerDetails && drawerDetails.project_id && stageForStatus(drawerDetails.status) === 'Request' && (
              // Tinted edge to edge when the decision waits on the viewer, its content on the drawer body's own inset.
              <div className={drawerMain?.transition.to === 'Approved' ? '-mx-[var(--space-content-inset)] border-y border-warning/25 bg-waiting-surface px-[var(--space-content-inset)] py-5' : 'empty:hidden'}>
                <DecisionSupportPanel
                  bare
                  projectId={drawerDetails.project_id}
                  totalValue={Number(drawerDetails.total_value)}
                  projectName={drawerDetails.project ? projectDisplayName(drawerDetails.project) : null}
                  projectLegalName={drawerDetails.project?.name}
                  projectStatus={drawerDetails.project?.status}
                  status={drawerDetails.status}
                  currency={drawerDetails.currency}
                />
              </div>
            )}

            <section aria-labelledby="procurement-drawer-timeline">
              <h2 id="procurement-drawer-timeline" className="mb-2 text-sm font-semibold">{t('projectDetail.procurement.detail.timeline', 'Step timeline')}</h2>
              <ol className="space-y-2 border-l border-border pl-4">
                {timeline.map((step) => (
                  <li key={step.key} className="relative flex flex-wrap items-center justify-between gap-x-4 gap-y-0.5 text-sm">
                    <span aria-hidden="true" className={`absolute -left-[21px] top-1.5 size-2.5 rounded-full border ${step.date ? 'border-success bg-success' : 'border-border bg-card'}`} />
                    <span className={step.date ? 'font-medium text-foreground' : 'text-muted-foreground'}>{stageText(step.key, t)}</span>
                    <time dateTime={step.date ?? undefined} className="text-sm tabular text-muted-foreground">
                      {step.date ? formatDay(step.date) : t('projectDetail.procurement.detail.notRecorded', 'Not recorded')}
                    </time>
                  </li>
                ))}
              </ol>
              <DrawerHistoryLink key={selected.id} procurementId={selected.id} hideAmounts={!maySeePrices} />
            </section>

            <section aria-labelledby="procurement-drawer-documents">
              <div className="mb-2 flex items-center justify-between gap-3">
                <h2 id="procurement-drawer-documents" className="text-sm font-semibold">{t('projectDetail.procurement.detail.documents', 'Documents')}</h2>
                {canAttachDocument && (
                  <Link to={`/procurement/${selected.id}/files`} className="text-sm font-medium text-primary-text underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
                    {t('procurement.rowMenu.linkFile', 'Link a file')}
                  </Link>
                )}
              </div>
              {detailQuery.isPending ? (
                <p className="text-sm text-muted-foreground">{t('projectDetail.procurement.detail.loadingDocuments', 'Loading linked documents…')}</p>
              ) : detailQuery.isError ? (
                <ListState
                  variant="error"
                  title={t('projectDetail.procurement.detail.documentsError', 'Linked documents could not be loaded.')}
                  retryLabel={t('common.retry', 'Retry')}
                  onRetry={() => { void detailQuery.refetch(); }}
                />
              ) : documents.length > 0 ? (
                <ul className="divide-y divide-border">
                  {documents.map((document) => (
                    <li key={document.label} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2 text-sm">
                      <span>{document.label}</span>
                      <span className="text-right text-muted-foreground">{document.references.filter(Boolean).join(', ')}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">{t('projectDetail.procurement.detail.noDocuments', 'No linked documents yet.')}</p>
              )}
            </section>

            <section aria-labelledby="procurement-drawer-items">
              <h2 id="procurement-drawer-items" className="mb-2 text-sm font-semibold">{t('procurement.lineItems', 'Line items')}</h2>
              {detailQuery.isPending ? (
                <p className="text-sm text-muted-foreground">{t('common.loading', 'Loading…')}</p>
              ) : detailQuery.isError ? (
                <ListState
                  variant="error"
                  title={t('procurement.lineItemsUnavailable', 'Line items could not be loaded.')}
                  retryLabel={t('common.retry', 'Retry')}
                  onRetry={() => { void detailQuery.refetch(); }}
                />
              ) : (drawerDetails?.items?.length ?? 0) > 0 ? (
                <ul className="divide-y divide-border">
                  {drawerDetails!.items.map((item) => (
                    <li key={item.id} className="flex items-baseline justify-between gap-x-4 py-2 text-sm">
                      <span className="min-w-0">
                        <span className="block text-foreground">{item.name}{item.description ? ` · ${item.description}` : ''}</span>
                        <span className="block tabular text-muted-foreground">
                          {canSeeMoney && item.rate != null
                            ? `${formatQuantity(String(item.quantity), getNumberLocale())} × ${formatCurrency(Number(item.rate), drawerDetails!.currency ?? selected.currency)}`
                            : formatQuantity(String(item.quantity), getNumberLocale())}
                        </span>
                      </span>
                      {canSeeMoney && (() => { const line = itemsNetTotal([{ quantity: item.quantity, rate: item.rate }]); return line === null ? null : <span className="shrink-0 whitespace-nowrap font-medium tabular text-foreground">{formatCurrency(line, drawerDetails!.currency ?? selected.currency)}</span>; })()}
                    </li>
                  ))}
                </ul>
              ) : (
                <ListState variant="empty" quiet title={t('procurement.noLineItems', 'No line items recorded.')} />
              )}
            </section>
          </div>
        )}
      </Drawer>

      <ConfirmDialog
        open={pendingDecision !== null && pendingDecision.target !== 'Rejected'}
        title={pendingDecision?.target === 'Approved'
          ? pendingDecision.rows.length > 1
            ? t('projectDetail.procurement.confirm.approveManyTitle', 'Approve {{count}} procurements?', { count: pendingDecision.rows.length })
            : t('projectDetail.procurement.confirm.approveTitle', 'Approve this procurement?')
          : pendingDecision && pendingDecision.rows.length > 1
            ? t('projectDetail.procurement.confirm.cancelManyTitle', 'Cancel these procurements?')
            : t('projectDetail.procurement.confirm.cancelTitle', 'Cancel this procurement?')}
        description={pendingDecision?.target === 'Approved'
          ? pendingDecision.rows.length === 1
            ? t('projectDetail.procurement.confirm.approveDescription', '{{title}} · {{amount}}. Approving lets the order go ahead.', { title: pendingDecision.rows[0]!.title, amount: formatCurrency(Number(pendingDecision.rows[0]!.total_value), pendingDecision.rows[0]!.currency) })
            : t('projectDetail.procurement.confirm.approveManyDescription', 'Approving lets each order go ahead.')
          : t('projectDetail.procurement.confirm.cancelDescription', 'This procurement will be marked as cancelled.')}
        confirmLabel={pendingDecision?.target === 'Approved'
          ? t('projectDetail.procurement.bulk.approve', 'Approve')
          : t('projectDetail.procurement.rowMenu.cancel', 'Cancel procurement')}
        tone={pendingDecision?.target === 'Cancelled' ? 'destructive' : 'default'}
        loading={transition.isPending}
        onConfirm={() => runDecisionFromDialog()}
        onCancel={() => setPendingDecision(null)}
      />
      <ReasonDialog
        open={pendingDecision?.target === 'Rejected'}
        kind="return"
        subject={pendingDecision && pendingDecision.rows.length > 1
          ? t('projectDetail.procurement.confirm.returnSubjectMany', '{{count}} procurements', { count: pendingDecision.rows.length })
          : t('projectDetail.procurement.confirm.returnSubject', 'procurement')}
        context={pendingDecision && pendingDecision.rows.length === 1 ? pendingDecision.rows[0]!.title : undefined}
        loading={transition.isPending}
        onConfirm={(reason) => runDecisionFromDialog(reason)}
        onCancel={() => setPendingDecision(null)}
      />
    </div>
  );
});

export default ProcurementBlock;
