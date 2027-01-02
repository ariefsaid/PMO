import type { ApprovalPopulationEntry, ApprovalScope } from '@/src/lib/selectors/approvals';
import { isDatabaseListedKind, WAITING_KIND_META, type DatabaseListedKind, type WaitingKind } from '@/src/lib/approvals/waitingKinds';
import { ageInDays, urgencyOf, type Urgency } from '@/src/lib/selectors/approvalUrgency';
import type { ProcurementWithRefs } from '@/src/lib/db/procurements';
import type { TimesheetAwaitingApproval } from '@/src/lib/db/timesheetTransition';
import type { ExpenseClaimAwaiting } from '@/src/hooks/useExpenseClaims';
import type { SalesInvoiceRow } from '@/src/lib/db/revenue';
import type { MaterialRequestHeaderRow, WaitingStep } from '@/src/lib/repositories/materialRequests';
import type { LeaveRequestRow } from '@/src/lib/db/leave';
import type { AwaitingPlan, AwaitingReplenishment } from '@/src/lib/db/imprest';
import type { AcceptanceAwaitingConfirmationRow } from '@/src/lib/db/workOrderAcceptances';
import type { WaitingDecisionRow } from '@/src/lib/db/waitingDecisions';
import { formatCurrency, formatDay, formatDayRange, formatDayYear, formatMonthYearShort, formatNumberMax2, formatTableMoney } from '@/src/lib/format';
import { invoiceGross, invoiceNumber } from '@/src/lib/revenue/nativeInvoice';
import { budgetCategoryLabel } from '@/src/lib/i18n/budgetCategoryLabel';
import { nextAfterApproval, type NextAfterApproval, type NextApprovalNames } from '@/src/lib/approvals/nextAfterApproval';
import { matchesApprovalSearch } from './approvalSearch';

/** Number of decision rows per page in the unified Approvals queue. */
export const DECISION_QUEUE_PAGE_SIZE = 25;

/** All waiting kinds that belong in the unified decision queue (medical releases remain a lower section). */
export type DecisionQueueKind = Exclude<WaitingKind, 'medical_release'>;

export type DecisionQueuePayload =
  | { kind: 'procurement'; row: ProcurementWithRefs }
  | { kind: 'timesheets'; row: TimesheetAwaitingApproval }
  | { kind: 'expense'; row: ExpenseClaimAwaiting }
  | { kind: 'invoice'; row: SalesInvoiceRow }
  | { kind: 'material'; row: WaitingStep; header?: MaterialRequestHeaderRow }
  | { kind: 'leave'; row: LeaveRequestRow }
  | { kind: 'imprest'; row: AwaitingPlan | AwaitingReplenishment; subtype: 'plan' | 'replenishment' }
  | { kind: 'work_order_acceptance'; row: AcceptanceAwaitingConfirmationRow }
  | { kind: DatabaseListedKind; row: WaitingDecisionRow };

/** The budget a purchase or an expense claim uses (#3568). `known` = the label is a category, else it states what is missing. */
export interface DecisionQueueBudget {
  label: string;
  known: boolean;
}

export interface DecisionQueueItem {
  key: string;
  kind: DecisionQueueKind;
  kindLabel: string;
  title: string;
  requester: string | null;
  code: string | null;
  projectName: string | null;
  /** Numeric monetary value used for oldest-then-largest sorting; null for non-money kinds. */
  amount: number | null;
  currency: string | null;
  /** Formatted amount (or hours for timesheets) rendered on the row; null degrades to "—". */
  amountLabel: string | null;
  createdAt: string;
  createdAtMs: number | null;
  ageDays: number | null;
  urgency: Urgency;
  href: string | null;
  searchValues: Array<string | number | null | undefined>;
  payload: DecisionQueuePayload;
  /** Purchases and expense claims only. */
  budget?: DecisionQueueBudget;
  /** Who receives the item after this approval; null or absent = not known, so no line is drawn. */
  next?: NextAfterApproval;
  /** The person's own claim, listed locked after the items that wait for them. It is never counted, selected or opened by itself. */
  own?: boolean;
}

export interface PaginatedDecisionQueue {
  page: number;
  pageSize: number;
  pageCount: number;
  total: number;
  from: number;
  to: number;
  items: DecisionQueueItem[];
}

export type QueueTranslate = (key: string, defaultValue: string, options?: Record<string, unknown>) => string;

export interface BuildDecisionQueueOptions {
  entries: readonly ApprovalPopulationEntry[];
  scope: ApprovalScope;
  allowedKinds: readonly ApprovalScope[];
  search: string;
  scopeLabels: Record<ApprovalScope, string>;
  t: QueueTranslate;
  now?: Date;
  excludeKinds?: readonly WaitingKind[];
  materialHeadersById?: ReadonlyMap<string, MaterialRequestHeaderRow>;
  invoiceProjectNames?: ReadonlyMap<string, string>;
  /** Author id to name, for the ids that were read. A null means the read found no such person. */
  invoiceAuthorNames?: ReadonlyMap<string, string | null>;
  /** Work order id to number, for the orders this reader may see. */
  invoiceWorkOrderNumbers?: ReadonlyMap<string, string>;
  /** The role names that word the next recipient. Without them no recipient is named. */
  nextNames?: NextApprovalNames;
}

/** The people who prepared the invoice. While any of their names is unread the project name stands in, as it did before. */
function invoiceRequester(row: SalesInvoiceRow, names: BuildDecisionQueueOptions['invoiceAuthorNames'], projectName: string | null): string | null {
  if (!names) return projectName;
  const ids = [...new Set([...(row.author_user_ids ?? []), row.author_user_id])].filter((id): id is string => Boolean(id));
  if (ids.some((id) => !names.has(id))) return projectName;
  return ids.map((id) => names.get(id)).filter(Boolean).join(', ') || '—';
}

export function isDecisionQueueKind(kind: WaitingKind): kind is DecisionQueueKind {
  return kind !== 'medical_release';
}

export function parseCreatedAtMs(iso: string | null | undefined): number | null {
  if (!iso || typeof iso !== 'string') return null;
  const trimmed = iso.trim();
  if (!trimmed || !/^\d{4}-\d{2}-\d{2}(?:$|[T\s])/.test(trimmed)) return null;
  const ms = new Date(trimmed).getTime();
  return Number.isFinite(ms) ? ms : null;
}

function parseFiniteNumber(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

function formatMoneySafe(amount: number | null, currency: string | null | undefined): string | null {
  if (amount === null || !currency) return null;
  return formatTableMoney(amount, currency);
}

/** A claim's amount at the precision its record shows (#3568). Null when the amount or the currency is unknown. */
export function claimAmountLabel(claim: Pick<ExpenseClaimAwaiting['claim'], 'amount' | 'currency' | 'float'> | null | undefined): string | null {
  const amount = parseFiniteNumber(claim?.amount);
  const currency = claim?.float?.currency ?? claim?.currency;
  if (amount === null || !currency || !/^[A-Z]{3}$/.test(currency)) return null;
  return formatCurrency(amount, currency, { precision: 'minor' });
}

export function formatWeekLabel(weekStart: string | null | undefined, t: QueueTranslate): string {
  if (!weekStart) return t('approvals.weekOf', 'Week of');
  return `${t('approvals.weekOf', 'Week of')} ${formatDay(weekStart)}`;
}

function sumSheetHours(sheet: TimesheetAwaitingApproval): number {
  return (sheet.entries ?? []).reduce((sum, entry) => sum + (Number.isFinite(entry?.hours) ? entry.hours : 0), 0);
}

function isImprestPlan(entry: ApprovalPopulationEntry, row: AwaitingPlan | AwaitingReplenishment): row is AwaitingPlan {
  return entry.key.startsWith('imprest:plan:') || ('month' in row && !('number' in row));
}

function budgetOf(row: { budget_category?: string | null; project_id?: string | null; project?: { name: string } | null }, noActiveBudget: boolean, t: QueueTranslate): DecisionQueueBudget {
  if (!row.project_id && !row.project) return { label: t('approvalInbox:row.noProjectBudget', 'No project budget'), known: false };
  if (noActiveBudget) return { label: t('common:uxs02.noActiveBudget', 'No active budget'), known: false };
  if (!row.budget_category) return { label: t('approvalInbox:row.noBudgetCategory', 'No budget category'), known: false };
  return { label: budgetCategoryLabel(row.budget_category, t), known: true };
}

type MapOptions = Pick<BuildDecisionQueueOptions, 'scopeLabels' | 't' | 'now' | 'materialHeadersById' | 'invoiceProjectNames' | 'invoiceAuthorNames' | 'invoiceWorkOrderNumbers' | 'nextNames'>;

export function mapEntryToDecisionQueueItem(entry: ApprovalPopulationEntry, options: MapOptions): DecisionQueueItem | null {
  const item = mapEntryFacts(entry, options);
  return item && options.nextNames ? { ...item, next: nextAfterApproval(item.payload, options.nextNames, options.t) } : item;
}

function mapEntryFacts(
  entry: ApprovalPopulationEntry,
  {
    scopeLabels,
    t,
    now = new Date(),
    materialHeadersById,
    invoiceProjectNames,
    invoiceAuthorNames,
    invoiceWorkOrderNumbers,
  }: MapOptions,
): DecisionQueueItem | null {
  if (!isDecisionQueueKind(entry.kind)) return null;
  const kind = entry.kind;
  const kindLabel = scopeLabels[kind] ?? WAITING_KIND_META[kind].scopeLabel;

  const buildTiming = (rawCreatedAt: string | null | undefined) => {
    const createdAt = typeof rawCreatedAt === 'string' ? rawCreatedAt : '';
    const createdAtMs = parseCreatedAtMs(createdAt);
    const ageDays = createdAtMs !== null ? ageInDays(createdAt, now) : null;
    const urgency: Urgency = createdAtMs !== null ? urgencyOf(createdAt, now) : 'later';
    return { createdAt, createdAtMs, ageDays, urgency };
  };

  switch (kind) {
    case 'procurement': {
      const row = entry.row as ProcurementWithRefs;
      const amount = parseFiniteNumber(row.total_value);
      const currency = row.currency ?? null;
      const code = row.code ?? row.pr_number ?? null;
      const projectName = row.project?.name ?? null;
      const requester = row.requested_by?.full_name ?? null;
      const timing = buildTiming(entry.createdAt || row.created_at);
      return {
        key: entry.key,
        kind,
        kindLabel,
        title: row.title || code || kindLabel,
        requester,
        code,
        projectName,
        amount,
        currency,
        amountLabel: formatMoneySafe(amount, currency),
        ...timing,
        href: `/procurement/${row.id}`,
        searchValues: [row.title, row.code, row.pr_number, requester, projectName, kindLabel],
        payload: { kind, row },
        budget: budgetOf(row, row.approvalRoute?.reason === 'no_active_budget', t),
      };
    }
    case 'timesheets': {
      const row = entry.row as TimesheetAwaitingApproval;
      const owner = row.owner?.full_name ?? null;
      const week = formatWeekLabel(row.week_start_date, t);
      const entries = row.entries ?? [];
      const totalHours = sumSheetHours(row);
      const projectName = entries[0]?.project?.name ?? null;
      const woCode = entries.find((e) => e.work_order?.wo_number)?.work_order?.wo_number ?? null;
      const timing = buildTiming(entry.createdAt || row.week_start_date);
      return {
        key: entry.key,
        kind,
        kindLabel,
        title: owner ?? t('approvals.unknownOwner', 'Unknown'),
        requester: week,
        code: woCode,
        projectName,
        amount: null,
        currency: null,
        amountLabel: t('timesheets:hoursTotal', '{{formatted}} hours', {
          count: totalHours,
          formatted: formatNumberMax2(totalHours),
        }),
        ...timing,
        href: null,
        searchValues: [
          owner,
          row.week_start_date,
          week,
          ...entries.flatMap((e) => [e.project?.name, e.work_order?.wo_number, e.work_order?.title]),
          kindLabel,
        ],
        payload: { kind, row },
      };
    }
    case 'expense': {
      const row = entry.row as ExpenseClaimAwaiting;
      const claim = row.claim;
      const amount = parseFiniteNumber(claim?.amount);
      const currency = claim?.float?.currency ?? claim?.currency ?? null;
      const code = claim?.claim_number ?? null;
      const requester = claim?.claimant?.full_name ?? null;
      const projectName = claim?.project?.name ?? null;
      const timing = buildTiming(entry.createdAt || claim?.created_at);
      return {
        key: entry.key,
        kind,
        kindLabel,
        title: claim?.title || code || kindLabel,
        requester,
        code,
        projectName,
        amount,
        currency,
        amountLabel: claimAmountLabel(claim),
        ...timing,
        href: claim?.id ? `/expenses/${claim.id}` : null,
        searchValues: [code, claim?.title, requester, projectName, kindLabel],
        payload: { kind, row },
        budget: budgetOf(claim, false, t),
      };
    }
    case 'invoice': {
      const row = entry.row as SalesInvoiceRow;
      const parsedAmount = parseFiniteNumber(row.amount);
      const gross = parseFiniteNumber(
        invoiceGross({
          amount: parsedAmount,
          tax_amount: parseFiniteNumber(row.tax_amount) ?? 0,
          tax_treatment: row.tax_treatment ?? 'exclusive',
        }),
      );
      const amount = gross ?? parsedAmount;
      const currency = row.currency ?? null;
      const workOrderNumber = (row.work_order_id && invoiceWorkOrderNumbers?.get(row.work_order_id)) || null;
      const code = workOrderNumber ?? invoiceNumber({
        si_number: row.si_number?.trim() || null,
        pmo_number: row.pmo_number?.trim() || null,
      }) ?? (row.reference_number?.trim() || null);
      const projectName = (row.project_id && invoiceProjectNames?.get(row.project_id)) || null;
      const requester = invoiceRequester(row, invoiceAuthorNames, projectName);
      const timing = buildTiming(entry.createdAt || row.created_at);
      return {
        key: entry.key,
        kind,
        kindLabel,
        title: row.customer_name || code || t('approvalInbox:row.invoiceFallback', 'Customer invoice'),
        requester,
        code,
        projectName,
        amount,
        currency,
        amountLabel: formatMoneySafe(amount, currency),
        ...timing,
        href: `/sales-invoices/${row.id}`,
        searchValues: [workOrderNumber, row.si_number, row.pmo_number, row.customer_name, row.reference_number, requester, projectName, kindLabel],
        payload: { kind, row },
      };
    }
    case 'material': {
      const row = entry.row as WaitingStep;
      const header = materialHeadersById?.get(row.requestId);
      const code = header?.number ?? null;
      const stepTitle = t('materialRequests:inbox.step', 'Step {{n}}: {{label}}', {
        n: row.stepPosition,
        label: row.label,
      });
      const projectName = header?.workOrder
        ? [header.workOrder.wo_number, header.workOrder.title].filter(Boolean).join(' · ')
        : null;
      const timing = buildTiming(entry.createdAt || row.submittedAt);
      return {
        key: entry.key,
        kind,
        kindLabel,
        title: stepTitle,
        requester: row.actingFor ? t('materialRequests:inbox.standingIn', 'standing in') : null,
        code,
        projectName,
        amount: null,
        currency: null,
        amountLabel: null,
        ...timing,
        href: `/material-requests/${row.requestId}`,
        searchValues: [code, header?.workOrder?.wo_number, header?.workOrder?.title, row.label, row.stepPosition, kindLabel],
        payload: { kind, row, header },
      };
    }
    case 'leave': {
      const row = entry.row as LeaveRequestRow;
      const dateRange = row.start_date === row.end_date
        ? formatDay(row.start_date)
        : formatDayRange(row.start_date, row.end_date);
      const title = [row.type_name, dateRange].filter(Boolean).join(' · ') || kindLabel;
      const timing = buildTiming(entry.createdAt || row.start_date);
      return {
        key: entry.key,
        kind,
        kindLabel,
        title,
        requester: row.person_name ?? null,
        code: null,
        projectName: null,
        amount: null,
        currency: null,
        amountLabel: null,
        ...timing,
        href: null,
        searchValues: [
          row.person_name,
          row.type_name,
          row.reason,
          row.status,
          row.start_date,
          row.end_date,
          ...(row.waiting_for_names ?? []),
          kindLabel,
        ],
        payload: { kind, row },
      };
    }
    case 'imprest': {
      const row = entry.row as AwaitingPlan | AwaitingReplenishment;
      const isPlan = isImprestPlan(entry, row);
      const currency = row.float?.currency ?? null;
      const projectName = row.float?.project?.name ?? null;
      if (isPlan) {
        const amount = parseFiniteNumber(row.total);
        const title = t('imprest:approvals.plan', 'Plan {{month}}', {
          month: formatMonthYearShort(row.month),
        });
        const timing = buildTiming(entry.createdAt || row.submitted_at);
        return {
          key: entry.key,
          kind,
          kindLabel,
          title,
          requester: projectName,
          code: null,
          projectName,
          amount,
          currency,
          amountLabel: formatMoneySafe(amount, currency),
          ...timing,
          href: `/imprest/${row.float_id}`,
          searchValues: [title, projectName, t('imprest:approvals.planKind', 'Site cash plan'), kindLabel],
          payload: { kind, row, subtype: 'plan' },
        };
      }
      const amount = parseFiniteNumber(row.amount);
      const code = row.number ?? null;
      const title = row.status === 'Approved'
        ? t('imprest:approvals.toPay', 'Top-up to pay')
        : t('imprest:approvals.toApprove', 'Top-up to approve');
      const timing = buildTiming(entry.createdAt || row.requested_at);
      return {
        key: entry.key,
        kind,
        kindLabel,
        title,
        requester: projectName,
        code,
        projectName,
        amount,
        currency,
        amountLabel: formatMoneySafe(amount, currency),
        ...timing,
        href: `/imprest/${row.float_id}`,
        searchValues: [code, title, projectName, kindLabel],
        payload: { kind, row, subtype: 'replenishment' },
      };
    }
    case 'work_order_acceptance': {
      const row = entry.row as AcceptanceAwaitingConfirmationRow;
      const acceptanceKind = row.is_final
        ? t('waitingList:bast.final', 'final')
        : t('waitingList:bast.stage', 'stage');
      const title = t('waitingList:bast.row', 'Client acceptance ({{kind}}) of {{date}}', {
        kind: acceptanceKind,
        date: formatDay(row.acceptance_date),
      });
      const timing = buildTiming(entry.createdAt || row.prepared_at);
      return {
        key: entry.key,
        kind,
        kindLabel,
        title,
        requester: null,
        code: null,
        projectName: null,
        amount: null,
        currency: null,
        amountLabel: null,
        ...timing,
        href: `/work-orders/${row.work_order_id}`,
        searchValues: [title, row.work_order_id, row.acceptance_date, row.prepared_at, row.is_final ? 'final' : 'stage', kindLabel],
        payload: { kind, row },
      };
    }
    default: {
      if (!isDatabaseListedKind(kind)) return null;
      const row = entry.row as WaitingDecisionRow;
      const amount = parseFiniteNumber(row.amount);
      const meta = WAITING_KIND_META[kind];
      const timing = buildTiming(entry.createdAt || row.createdAt);
      return {
        key: entry.key,
        kind,
        kindLabel,
        title: readableDates(row.title) || kindLabel,
        requester: row.requesterName ?? null,
        code: null,
        projectName: row.projectName ?? null,
        amount,
        currency: row.currency ?? null,
        amountLabel: formatMoneySafe(amount, row.currency),
        ...timing,
        href: meta.href ? meta.href(row.recordId) : null,
        searchValues: [row.title, row.createdAt, row.requesterName, row.projectName, kindLabel],
        payload: { kind, row },
      };
    }
  }
}

/** A database-listed title may end in a plain ISO day, such as "2026-12-20". It reads as "20 Dec 2026". */
const readableDates = (title: string | null | undefined): string => (title ?? '').replace(/\b\d{4}-\d{2}-\d{2}\b/g, (day) => { const text = formatDayYear(day); return text === '—' ? day : text; });

/**
 * Unified decision-queue order (E06-REQ-03):
 *   1. Dated items before missing/invalid `createdAt`
 *   2. Older waiting age (days) descending
 *   3. Money items before non-money items, larger numeric amount descending
 *   4. Earlier `createdAt` timestamp ascending
 *   5. `key` ascending (deterministic tie-break)
 */
export function compareDecisionQueueItems(a: DecisionQueueItem, b: DecisionQueueItem): number {
  const aDated = a.createdAtMs !== null;
  const bDated = b.createdAtMs !== null;
  if (aDated !== bDated) return aDated ? -1 : 1;

  if (aDated && bDated && a.ageDays !== b.ageDays) {
    return (b.ageDays ?? 0) - (a.ageDays ?? 0);
  }

  const aHasMoney = a.amount !== null;
  const bHasMoney = b.amount !== null;
  if (aHasMoney !== bHasMoney) return aHasMoney ? -1 : 1;
  if (aHasMoney && bHasMoney && a.amount !== b.amount) {
    return (b.amount as number) - (a.amount as number);
  }

  if (aDated && bDated && a.createdAtMs !== b.createdAtMs) {
    return (a.createdAtMs as number) - (b.createdAtMs as number);
  }

  return a.key.localeCompare(b.key);
}

export function matchesDecisionQueueItem(item: DecisionQueueItem, query: string): boolean {
  return matchesApprovalSearch(
    query,
    item.title,
    item.requester,
    item.code,
    item.kindLabel,
    item.projectName,
    ...item.searchValues,
  );
}

export function buildDecisionQueueItems(options: BuildDecisionQueueOptions): DecisionQueueItem[] {
  const allowed = new Set<ApprovalScope>(options.allowedKinds);
  const excluded = new Set<WaitingKind>(options.excludeKinds ?? []);
  const items: DecisionQueueItem[] = [];

  for (const entry of options.entries) {
    if (!isDecisionQueueKind(entry.kind)) continue;
    if (excluded.has(entry.kind)) continue;
    if (!allowed.has(entry.kind)) continue;
    if (options.scope !== 'all' && entry.kind !== options.scope) continue;

    const mapped = mapEntryToDecisionQueueItem(entry, options);
    if (!mapped) continue;
    if (!matchesDecisionQueueItem(mapped, options.search)) continue;
    items.push(mapped);
  }

  return items.sort(compareDecisionQueueItems);
}

/** The viewer's own submitted claims as locked rows, in the queue's order, for the all view or the expense view. */
export function buildOwnClaimQueueItems(
  rows: readonly ExpenseClaimAwaiting[],
  options: Pick<BuildDecisionQueueOptions, 'scope' | 'search' | 'scopeLabels' | 't' | 'now' | 'nextNames'>,
): DecisionQueueItem[] {
  if (options.scope !== 'all' && options.scope !== 'expense') return [];
  const items: DecisionQueueItem[] = [];
  for (const row of rows) {
    const mapped = mapEntryToDecisionQueueItem({ key: `expense:${row.claim.id}`, kind: 'expense', createdAt: row.claim.created_at, row }, options);
    if (mapped && matchesDecisionQueueItem(mapped, options.search)) items.push({ ...mapped, own: true, requester: options.t('approvalInbox:row.you', 'You') });
  }
  return items.sort(compareDecisionQueueItems);
}

export function paginateDecisionQueueItems(
  items: readonly DecisionQueueItem[],
  requestedPage: number,
  pageSize = DECISION_QUEUE_PAGE_SIZE,
): PaginatedDecisionQueue {
  const total = items.length;
  const safeSize = Math.max(1, Math.floor(pageSize) || DECISION_QUEUE_PAGE_SIZE);
  const pageCount = Math.max(1, Math.ceil(total / safeSize));
  const safePage = Number.isFinite(requestedPage) ? Math.floor(requestedPage) : 1;
  const page = Math.min(Math.max(1, safePage), pageCount);
  const start = (page - 1) * safeSize;
  const slice = items.slice(start, start + safeSize);
  const from = slice.length === 0 ? 0 : start + 1;
  const to = slice.length === 0 ? 0 : start + slice.length;
  return { page, pageSize: safeSize, pageCount, total, from, to, items: slice };
}

export interface DecisionQueueGroup {
  /** Null for the person's own claims, which follow the groups under no line. */
  urgency: Urgency | null;
  items: DecisionQueueItem[];
  /** Every item of this urgency in the filtered list, on any page. */
  total: number;
  /** The page starts inside this group. */
  continued: boolean;
}

/** The page's rows cut at each change of urgency. The order is the queue's own, so each urgency is one run. */
export function groupDecisionQueuePage(page: readonly DecisionQueueItem[], all: readonly DecisionQueueItem[]): DecisionQueueGroup[] {
  const groups: DecisionQueueGroup[] = [];
  for (const item of page) {
    const urgency = item.own ? null : item.urgency;
    const current = groups[groups.length - 1];
    if (current && current.urgency === urgency) { current.items.push(item); continue; }
    const same = urgency === null ? [] : all.filter((entry) => !entry.own && entry.urgency === urgency);
    groups.push({ urgency, items: [item], total: same.length, continued: same.length > 0 && same[0].key !== item.key });
  }
  return groups;
}
