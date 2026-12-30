import React, { useEffect, useRef, useState } from 'react';
import { safeTrack, trackFormOutcome, trackFormRetried, trackFormValidationFailed, trackJobStarted } from '@/src/lib/analytics';
import { Link, useNavigate, useParams } from 'react-router';
import { useReportDayHours } from '@/src/hooks/useAttendanceSecondRecords';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { MobileDecisionAction } from '@/src/components/templates/MobileDecisionBar';
import { RecordHolderLine, type RecordHolderLineProps } from '@/src/components/templates/RecordHolderLine';
import { RecordHeader } from '@/src/components/templates/RecordHeader';
import { RecordShell } from '@/src/components/templates/RecordShell';
import { ConfirmDialog, ReasonDialog } from '@/src/components/blocks/dialogs';
import { RecordSection, RecordStack } from '@/src/components/blocks/RecordSection';
import { Combobox, SelectField, TextArea, TextField, TimeField } from '@/src/components/blocks/fields';
import { MaterialItemCombobox } from '@/src/components/stock/MaterialItemCombobox';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon, type IconName } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { DecisionNotice } from '@/src/components/blocks/DecisionNotice';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { ListState } from '@/src/components/blocks/ListState';
import { BackBar } from '@/src/components/shell';
import { useAuth } from '@/src/auth/useAuth';
import { useProfileNames } from '@/src/hooks/useProfileNames';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { can } from '@/src/auth/policy';
import { useWorkOrderSectionRollup } from '@/src/hooks/useWorkOrderSections';
import {
  useDailySiteReport, useDailySiteReportMutations, useDailySiteReportRevenue, useDsrLineChanges, useDsrLookups, useMySupervisedWorkOrders, useWorkOrderValidatedRevenue,
} from '@/src/hooks/useDailySiteReports';
import { useDailyReportValidateRoles } from '@/src/hooks/useDailyReportValidateRoles';
import { useBuiltInRoleName } from '@/src/hooks/useOrgRoleNames';
import { repositories } from '@/src/lib/repositories';
import { classifyMutationError, joinSentences } from '@/src/lib/classifyMutationError';
import { formatCurrency, formatDay, formatWallTime } from '@/src/lib/format';
import { dsrReportRevenue } from '@/src/lib/dsrRevenue';
import { waitingRoleLabel } from '@/src/lib/approvals/waitingFor';
import { dsrWaitingForText, useDsrValidationRoute } from '@/src/hooks/useDsrValidationRoute';
import { useRoleLabels } from '@/src/hooks/useRoleLabels';
import type { UserRole } from '@/src/lib/db/adminUsers';
import type { DsrContractItem, DsrReportDetail } from '@/src/lib/db/dailySiteReports';
import {
  sameSiteReportContent, siteReportDiff, siteReportDraftInput, siteReportFormFromDetail, validateSiteReportForm, workingMinutes,
  type SiteReportDiffKey, type SiteReportForm,
} from './siteReportForm';
import { missingPartsFrom } from './emptyReport';
import { useSiteReportDraft } from './useSiteReportDraft';
import { dsrKeys } from '@/src/hooks/useDailySiteReports';
import { SiteReportPhotos } from './SiteReportPhotos';
import { SiteReportLines } from './SiteReportLines';
import { PaperFormLink, SiteReportPaperForm } from './SiteReportPaperForm';
import { lineLabel, lineLabelKey } from './lineLabel';
import { SiteReportWho } from './SiteReportWho';
import { SiteCheckpoints } from './SiteCheckpoints';
import SiteReportPeopleHours from './SiteReportPeopleHours';
import { SiteReportStock, SiteReportStockPreviewView } from './SiteReportStock';
import { useOrgSwitch } from '@/src/hooks/useOrgSwitch';
import { useDsrStockSettings, useDsrStockPreviewFacts } from '@/src/hooks/useDsrStockIssue';
import { useLineColumns } from '@/src/hooks/useLineColumns';
import { dropUnstoredArchived, lineSummary } from './lineFields';
import { parseRefusal } from '@/src/lib/refusals';
import { fieldExportColumns } from './progressExport';
import { previewDsrStock } from './stockPreview';
import { lookupRecovery } from '@/src/lib/lookupRecovery';
import { useSiteReportPickerPages, useSiteReportPickerSearch } from './useSiteReportPickerSearch';

import { DataTable, type Column } from '@/src/components/templates/table';
type Dialog = 'return' | 'correct' | null;

interface ProgressRow {
  key: string; code: string; name: string; quantity: string; unit: string; amount: string | null | undefined;
  /** The small line under the name (stage, sub area, scope of work, column values) and the line note, each its own line. The fields also travel as export-only columns. */
  summary: string; note: string; subArea: string; scope: string; remark: string; extra: Record<string, string>; stage: string; section: string;
}
type DsrReportDetailHours = { id: string; asset_name: string; quantity: number; unit: string };
const NO_HIDDEN_COLUMNS: ReadonlySet<string> = new Set();

const loadContractItems = (workOrderId: string, query: string, offset: number) =>
  repositories.dailySiteReport.searchContractItems({ workOrderId, query, offset });

function ContractItemPicker({ scope, workOrderId, kind, value, selected, loadingName, label, placeholder, disabled, error, onChange }: {
  scope: readonly unknown[];
  workOrderId: string;
  kind: 'progress' | 'consumable';
  value: string;
  selected?: DsrContractItem;
  loadingName: boolean;
  label: string;
  placeholder: string;
  disabled: boolean;
  error?: string;
  onChange: (item: DsrContractItem | null) => void;
}) {
  const { t } = useTranslation('siteReport');
  const { rows, ...search } = useSiteReportPickerSearch(scope, !disabled, (query, offset) => loadContractItems(workOrderId, query, offset));
  const unavailable = t('progress.itemUnavailable', 'Contract item unavailable');
  const option = (item: DsrContractItem) => ({
    value: item.id,
    label: [item.item_code, item.description].filter(Boolean).join(' · ') || unavailable,
  });
  const selectedOption = selected ? option(selected) : value
    ? { value, label: loadingName ? t('progress.loadingItem', 'Loading contract item…') : unavailable }
    : null;

  return (
    <Combobox
      searchSurface={kind === 'progress' ? 'site-report-progress-item-picker' : 'site-report-consumable-item-picker'}
      module="site-reports"
      label={label}
      required={kind === 'progress'}
      value={value || null}
      selectedOption={selectedOption}
      onChange={(id) => {
        const item = rows.find((row) => row.id === id);
        if (item) onChange(item);
      }}
      clearable
      onClear={() => onChange(null)}
      disabled={disabled}
      error={error}
      placeholder={placeholder}
      noun={t('progress.itemNoun', 'contract item')}
      searchPlaceholder={t('progress.searchItems', 'Search contract items')}
      serverSearch={{ ...search, options: rows.map(option), moreLabel: t('progress.moreItems', 'Show more contract items') }}
    />
  );
}

/** "1 day", "2 days", "6.5 hours": the unit says the amount in plain words. */
const equipmentUsed = (t: TFunction, quantity: number, unit: string): string =>
  t(`equipment.quantity.${unit}`, { defaultValue: `${quantity} ${unit}`, count: quantity });

const hours = (minutes: number | null) => (minutes === null ? '—' : `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`);

/**
 * #3270: decorative glyph for a header decision button. Keyed on `decisionActions[].key`,
 * the action's existing stable identity — never on the translated label. The label stays
 * the accessible name.
 */
const decisionIcon = (key: string): IconName => {
  switch (key) {
    case 'save': return 'check';
    case 'submit': return 'arrow-up';
    case 'withdraw': return 'back';
    case 'return': return 'back';
    case 'validate': return 'check';
    case 'correct': return 'pencil';
    default: return 'chev';
  }
};

/**
 * `/site-reports/:reportId` (#1522). Phone first: the day's sections in entry order, the decision bar in view.
 * Shows only what the server would allow (`can()` mirrors dsr_* RPCs; the RPCs decide). Money shows only to the
 * rate catalogue's readers; quantities show to everyone who can read the report.
 */
const SiteReportDetail: React.FC = () => {
  const { reportId } = useParams<{ reportId: string }>();
  const query = useDailySiteReport(reportId);
  // Both hours reads need only the URL id, so they start with the report instead of after it (#3757).
  // The record below asks for the same keys, so it reuses these answers.
  useDsrLookups(undefined, reportId, { idle: false, weather: false, items: false });
  useReportDayHours(reportId);
  // The name list and the organisation settings need nothing from the report, so they start with it too (#3019).
  // The three settings start together, because reads that start together share one request.
  useProfileNames();
  useDsrStockSettings(true, true);
  useOrgSwitch('qsReportRevenue');
  useDailyReportValidateRoles();
  useLineColumns(); // start the column read with the report, not when the record opens
  const { t } = useTranslation('siteReport');
  const navigate = useNavigate();
  const back = <div className="hidden max-[920px]:block"><BackBar label={t('title', 'Site reports')} onBack={() => navigate('/site-reports')} /></div>;
  if (query.isPending) return (<>{back}<ListState variant="loading" rows={6} /></>);
  // A report already read stays on the screen when a later read of it fails (#3904).
  if (query.isError && !query.data) return (<>{back}<ListState variant="error" title={t('detail.error', 'This report could not be loaded.')} onRetry={() => void query.refetch()} /></>);
  if (!query.data) return (<>{back}<ListState variant="empty" icon="reports" title={t('detail.notFound', 'Report not found')} /></>);
  return <SiteReportScope detail={query.data} />;
};

/** While a send is not confirmed, how often the report is read again when the browser gives no word that the connection is back. */
const SEND_CHECK_MS = 5_000;

/** No answer came from the server, so the work may or may not be done. A refusal is an answer. */
const isLostReply = (err: unknown) => classifyMutationError(err, undefined, { suppressCapture: true }).classification === 'timeout';

/** A new org, user or report remounts the record, so no page state (errors, dialogs, a conflict) crosses scopes. */
const SiteReportScope: React.FC<{ detail: DsrReportDetail }> = ({ detail }) => {
  const { currentUser } = useAuth();
  return <SiteReportRecord key={`${currentUser?.org_id ?? ''}:${currentUser?.id ?? ''}:${detail.report.id}`} detail={detail} />;
};

const isStaleRefusal = (err: unknown) => (err as { code?: unknown } | null)?.code === 'DS002';

const SiteReportRecord: React.FC<{ detail: DsrReportDetail }> = ({ detail }) => {
  const { t } = useTranslation(['siteReport', 'status', 'waitingList']);
  const navigate = useNavigate();
  const { toast } = useToast();
  const currentUser = useAuth().currentUser;
  const userId = currentUser?.id ?? null;
  const profileNames = useProfileNames();
  const builtInRoleKey = currentUser?.built_in_role ?? null;
  const dailyReportValidateRoles = useDailyReportValidateRoles().data;
  const { realRole } = useEffectiveRole();
  const roleLabels = useRoleLabels();
  const jobRoleLabel = useBuiltInRoleName();
  const { report } = detail;
  const project = detail.project ?? null;
  const qsReportRevenue = useOrgSwitch('qsReportRevenue').data === true;
  // 2886: a site supervisor validates by default only the reports of the work orders it supervises (unknown until read = no).
  const supervised = useMySupervisedWorkOrders(builtInRoleKey === 'site_supervisor');
  const supervisesWorkOrder = builtInRoleKey === 'site_supervisor' ? (supervised.data ?? []).includes(report.work_order_id) : undefined;
  const ctx = { realRole, builtInRoleKey, dailyReportValidateRoles, currentUserId: userId, record: { status: report.status, qs_report_revenue_enabled: qsReportRevenue, author_id: report.author_id, project_manager_id: project?.project_manager_id ?? null, supervisesWorkOrder } };
  const editable = (report.status === 'draft' || report.status === 'returned')
    && (report.author_id === userId || can('create', 'dailySiteReport', ctx));
  const showsSections = editable || detail.progress.length > 0;
  const sections = useWorkOrderSectionRollup(showsSections ? report.work_order_id : undefined, showsSections);
  const mayWithdraw = report.status === 'submitted' && report.author_id === userId;
  const mayDecide = report.status === 'submitted' && can('approve', 'dailySiteReport', ctx);
  // INV-3: the foreman named on the report never validates it. The database refuses both validating and returning; the screen offers neither and says why.
  // The foreman's own row is the only one the read returns for that person, so a match means the signed-in person is the named foreman.
  const isNamedForeman = detail.foremanProfileId != null && detail.foremanProfileId === userId;
  const mayValidate = mayDecide && !isNamedForeman;
  // CF-AP-5 starts once per mount: the report shows with validate rights.
  useEffect(() => {
    if (mayValidate) safeTrack(() => trackJobStarted('CF-AP-5'));
  }, [mayValidate]);
  const mayCorrect = report.status === 'validated' && !report.superseded_at && can('revise', 'dailySiteReport', ctx);
  const seeRevenue = can('view', 'dailySiteReportRevenue', ctx);
  const seeWorkOrderRevenue = can('view', 'dailySiteReportRevenue', { ...ctx, record: { ...ctx.record, qs_report_revenue_enabled: false } });

  // fix-waiting item 3: who the submitted report waits for, from the server's own route. The route is
  // SECURITY INVOKER over the existing report/project/profile policies and binds ONE visible Submitted
  // report; a draft/returned/validated report pays no read. While it loads, no name is claimed; a failed
  // read says so (with a retry); a proven empty route says nobody active can validate — a project with no
  // (eligible) PM never invents a project approver. The named person is spoken with the database's own
  // role word ("Project Manager") through the shared role-label seam.
  const route = useDsrValidationRoute(report.status === 'submitted' ? report.id : null);
  const waitingLabels = {
    role: (role: string) => roleLabels.label(role as UserRole),
    jobRole: jobRoleLabel,
    financeAdmin: waitingRoleLabel('roleFinanceAdmin', t),
    nobody: t('detail.nobodyCanValidate', 'Nobody active can validate this report right now.'),
    unavailable: t('common:uxs32.routeUnavailable', "Couldn't verify who can approve right now."),
  };
  // A known POSITIVE route (a named PM, or at least one eligible Admin/Finance) is still worth saying
  // while a background refresh fails. A known 'nobody' is NOT: it is a definitive statement that the
  // failed refresh may already have falsified, so the screen states the uncertainty instead.
  const knownRoute = route.data ?? null;
  const keepKnownRoute = knownRoute !== null
    && knownRoute.routeKind !== 'nobody'
    && knownRoute.routeKind !== 'unavailable';
  const waitingLine = report.status !== 'submitted'
    ? null
    : route.isError
      ? (keepKnownRoute && knownRoute ? dsrWaitingForText(knownRoute, t, waitingLabels) : waitingLabels.unavailable)
      : knownRoute
        ? dsrWaitingForText(knownRoute, t, waitingLabels)
        : null;

  // Held line: the author holds a draft or a returned report, the validators hold a submitted one, nobody holds a validated one.
  let holderProps: RecordHolderLineProps | null = null;
  // The author's name comes from the org name list; until it answers the line says "the author".
  const authorName = profileNames.data?.find((p) => p.id === report.author_id)?.full_name?.trim();
  const authorHolder = authorName ? { holder: authorName, role: t('holder.authorRole', 'author') } : { holder: t('holder.author', 'the author') };
  if (report.status === 'draft') holderProps = { ...authorHolder, next: t('holder.nextSend', 'send the report.') };
  else if (report.status === 'returned') holderProps = { ...authorHolder, next: t('holder.nextFix', 'fix the report and send it again.') };
  else if (report.status === 'submitted') holderProps = waitingLine ? { unavailable: /[.!?]$/.test(waitingLine) ? waitingLine : `${waitingLine}.`, next: t('holder.nextValidate', 'validate the report.') } : null;
  else if (report.status === 'validated') holderProps = {};

  // One filtered list read gives both the other reports of the work order and day and this report's own foreman name.
  const sameDay = useQuery({
    queryKey: ['daily-site-reports', currentUser?.org_id, 'same-day', report.work_order_id, report.work_date],
    queryFn: () => repositories.dailySiteReport.list({ workOrderId: report.work_order_id, from: report.work_date, to: report.work_date, pageSize: 20 }),
    staleTime: 30_000,
  });
  const foremanName = sameDay.data?.rows.find((o) => o.id === report.id)?.foreman_name ?? null;
  // Other reports of the day: not this report, and none of its own versions (the report it replaces, the correction that replaces it, any replaced version).
  const otherReports = (sameDay.data?.rows ?? []).filter((o) => o.id !== report.id && !o.superseded_at && o.id !== report.supersedes_id && o.supersedes_id !== report.id);
  const lookups = useDsrLookups(report.work_order_id, report.id, { idle: editable || detail.idle.length > 0, weather: editable || Boolean(report.weather_id), items: false });
  const revenue = useDailySiteReportRevenue(report.id, seeRevenue);
  const lineChanges = useDsrLineChanges(report.id, detail.progress.some((l) => Boolean(l.reported_at))).data ?? [];
  /** The organisation's own line columns (migration 3187). A failed read leaves the page without them: the standard fields still show. */
  const lineColumnsRead = useLineColumns();
  const lineColumns = lineColumnsRead.data ?? [];
  const woRevenue = useWorkOrderValidatedRevenue(report.work_order_id, seeWorkOrderRevenue);
  const m = useDailySiteReportMutations(report.project_id);
  const checkStock = mayValidate && detail.consumables.length > 0;
  // Always the strict read: one cached answer for every state of the page. A failed read still means "off" unless stock is being checked (#3757).
  const settingsRead = useDsrStockSettings(true, true);
  const stockSettings = settingsRead.data;
  const stockOn = stockSettings?.enabled === true;
  const stockPreviewOn = stockOn && checkStock;
  const stockFacts = useDsrStockPreviewFacts({
    projectId: report.project_id,
    workOrderId: report.work_order_id,
    itemIds: detail.consumables.map((c) => c.stock_item_id),
  }, stockPreviewOn);
  const readableItems = stockPreviewOn && stockFacts.data
    ? new Set(stockFacts.data.items.map((item) => item.id))
    : null;
  const stockUnavailable = checkStock && (settingsRead.isError || (stockOn && (
    !report.project_id || !report.work_order_id || stockFacts.isError ||
    (stockFacts.data && !stockFacts.data.project?.status) ||
    (readableItems && detail.consumables.some((line) => !readableItems.has(line.stock_item_id)))
  )));
  const stockPreview = stockPreviewOn && !stockUnavailable && stockFacts.data ? previewDsrStock({
    settings: { enabled: stockOn, items: stockSettings?.items === 'consumables' ? 'consumables' : 'all' },
    project: stockFacts.data.project,
    siteLocation: stockFacts.data.siteLocation,
    workOrderLines: stockFacts.data.workOrderLines,
    items: stockFacts.data.items,
    onHand: stockFacts.data.onHand,
    consumables: detail.consumables,
    // A line without a contract item or a quantity has no default item to choose, and a removed line counts for nothing.
    progress: detail.progress.filter((l): l is typeof l & { work_order_line_id: string } => l.work_order_line_id !== null && !l.removed),
  }) : null;

  const qc = useQueryClient();
  const { form: typed, update, dirty, restored, revision, markSaved, discard, rebase } = useSiteReportDraft({ orgId: currentUser?.org_id, userId, reportId: report.id, editable, detail });
  // A report that can no longer be edited shows what the server holds, never text typed on this device after it was sent.
  const form = editable ? typed : siteReportFormFromDetail(detail);
  const [showErrors, setShowErrors] = useState(false);
  const [saveFailed, setSaveFailed] = useState<string | null>(null);
  /** A save was asked for with no connection. It waits for the connection, so no reply or failure comes to say so. */
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const online = () => setOffline(false);
    window.addEventListener('online', online);
    return () => window.removeEventListener('online', online);
  }, []);
  /** The reply to a send was lost, and the report has not been read since: it may be sent or not (#3904). */
  const [sendUnconfirmed, setSendUnconfirmed] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  /** The server's newer version when a save was refused because the report changed since the draft began. */
  const [conflict, setConflict] = useState<{ theirs: SiteReportForm; revision: string | null; keys: SiteReportDiffKey[] } | null>(null);
  const inFlight = useRef<Promise<boolean> | null>(null);
  const lastFresh = useRef<DsrReportDetail | null>(null);
  const staleHit = useRef(false);
  const archivedHit = useRef(false);
  const formRef = useRef(typed);
  formRef.current = typed;
  const [focusInvalid, setFocusInvalid] = useState(0);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  // After a refused save the first marked field takes focus, so the correction starts where the problem is.
  useEffect(() => {
    if (focusInvalid > 0) document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [focusInvalid]);
  const errors = validateSiteReportForm(form, lineColumns);
  const errText = (key: string) => {
    if (!showErrors || !errors[key]) return undefined;
    if (errors[key] === 'long') return t('lines.tooLong', 'At most 500 characters');
    if (errors[key] === 'long200') return t('lines.tooLong200', 'At most 200 characters');
    if (errors[key] === 'number') return t('lines.numberOnly', 'Enter a number, for example 6 or 6.5');
    if (key.endsWith('.description') && errors[key] === 'required') return t('lines.describe', 'Say what the work is');
    return errors[key] === 'required' ? t('form.required', 'Required') : errors[key] === 'minutes' ? t('form.minutes', '1 to 1440 minutes') : t('form.positive', 'More than 0, up to 3 decimals');
  };

  const workOrderId = report.work_order_id;
  const itemScope = ['daily-site-reports', currentUser?.org_id, userId, 'contract-item-search', workOrderId] as const;
  const canReadItems = Boolean(currentUser?.org_id && workOrderId);
  const needsFirstPage = editable || (stockOn && form.consumables.length > 0);
  const firstPage = useSiteReportPickerPages(itemScope, '', canReadItems && needsFirstPage,
    (query, offset) => loadContractItems(workOrderId, query, offset));
  const firstItems = firstPage.data?.pages[0]?.rows;
  const hasItemChoices = (firstItems?.length ?? 0) > 1 || (editable && lookupRecovery(firstPage).visible);

  // Keep a picked item's label and unit as soon as it is selected, even when its search closes.
  const [picked, setPicked] = useState<{ workOrderId: string; items: DsrContractItem[] }>({ workOrderId, items: [] });
  const knownItems = new Map([
    ...(firstPage.data?.pages.flatMap(({ rows }) => rows) ?? []),
    ...(picked.workOrderId === workOrderId ? picked.items : []),
  ].map((item) => [item.id, item] as const));
  const selectedIds = [...new Set([
    ...form.progress.map((line) => line.workOrderLineId),
    ...(stockOn ? form.consumables.map((line) => line.workOrderLineId) : []),
  ].filter((id): id is string => typeof id === 'string' && id !== '' && !knownItems.has(id)))].sort();
  const selectedItems = useQuery({
    queryKey: [...itemScope, 'selected', selectedIds],
    queryFn: () => repositories.dailySiteReport.getContractItems(workOrderId, selectedIds),
    enabled: canReadItems && selectedIds.length > 0 && (!needsFirstPage || !firstPage.isPending),
    staleTime: 30_000,
    placeholderData: (previous, previousQuery) =>
      itemScope.every((part, index) => previousQuery?.queryKey[index] === part) ? previous : undefined,
  });
  const itemById = new Map([...(selectedItems.data ?? []).map((item) => [item.id, item] as const), ...knownItems]);
  const rememberItem = (item: DsrContractItem | null) => {
    if (item && !knownItems.has(item.id)) {
      setPicked((previous) => ({ workOrderId, items: [...(previous.workOrderId === workOrderId ? previous.items : []), item] }));
    }
  };
  const loadingItemName = canReadItems && (selectedItems.isPending || selectedItems.isPlaceholderData);
  const itemNameRetry = lookupRecovery(selectedItems);
  const currency = detail.workOrder?.currency ?? 'XXX';
  const money = (v: string | number) => formatCurrency(Number(v), currency, { precision: 'minor' });
  const ratesReady = !revenue.isPending && !revenue.isError && revenue.data !== undefined;
  const rateByLine = new Map((revenue.data ?? []).map((r) => [r.line_id, r]));
  // Saved lines carry the server's rate (live for a draft, frozen once validated); the exact total is summed here.
  const lineRevenue = dsrReportRevenue(detail.progress.map((l) => ({
    quantity: l.quantity ?? 0,
    // A line without a contract item, and a removed line, earn nothing and are not "without a rate".
    rate: l.work_order_line_id === null || l.removed ? 0 : (rateByLine.get(l.id)?.rate ?? null),
  })));

  const run = async (work: () => Promise<unknown>, success: string, recover?: (err: unknown) => Promise<boolean>) => {
    try { await work(); setConflict(null); toast(success, detail.workOrder?.label ?? '', 'success'); return true; } catch (err) {
      // The reply may have been lost after the server did the work: read the report before calling it a failure.
      if (recover && await recover(err)) { toast(success, detail.workOrder?.label ?? '', 'success'); return true; }
      if (isStaleRefusal(err)) {
        staleHit.current = true;
        const fresh = lastFresh.current ?? await readReport();
        if (fresh) {
          setConflict({ theirs: siteReportFormFromDetail(fresh), revision: fresh.report.updated_at ?? null, keys: siteReportDiff(form, siteReportFormFromDetail(fresh)) });
        }
        toast(t('conflict.toastTitle', 'Not saved: the report changed'), t('conflict.toastDetail', 'Someone saved a newer version. Your changes are kept. Choose what to do.'), 'warning');
        return false;
      }
      if (parseRefusal(err)?.code === 'DSR_EXTRA_ARCHIVED') {
        archivedHit.current = true;
        await settleArchivedColumn(parseRefusal(err)?.values.column);
        return false;
      }
      const missing = missingPartsFrom(err);
      if (missing) {
        const words = { progress: t('empty.progress', 'progress'), hours: t('empty.hours', 'start and end time'), photo: t('empty.photo', 'a photo') };
        const list = missing.map((part) => words[part]).join(', ');
        const headline = t('empty.headline', 'This report is empty');
        const d = t('empty.detail', { defaultValue: 'Add at least one of: {{list}}.', list });
        toast(headline, d, 'warning');
        setDialogError(joinSentences(headline, d));
        return false;
      }
      const { headline, detail: d } = classifyMutationError(err);
      toast(headline, d, 'warning');
      setDialogError(d ? joinSentences(headline, d) : headline);
      return false;
    }
  };
  const readReport = async () => {
    try {
      const fresh = await qc.fetchQuery({ queryKey: dsrKeys.detail(currentUser?.org_id, report.id), queryFn: () => repositories.dailySiteReport.get(report.id), staleTime: 0 });
      lastFresh.current = fresh;
      return fresh;
    } catch { return null; }
  };
  /**
   * A reply may be lost after the server did the work. The write counts as done only when the server's report holds
   * the contents this screen sent (and, for a send, is sent). A report someone else changed does not count.
   */
  const confirmWrite = (needSent: boolean) => async () => {
    const fresh = await readReport();
    if (!fresh) return false;
    if (needSent && fresh.report.status !== 'submitted') return false;
    return sameSiteReportContent(siteReportFormFromDetail(fresh), form);
  };
  /** As `confirmWrite`, for the send itself: until the report is read, the screen says that the send is not confirmed. */
  const confirmSend = async (err: unknown) => {
    const lost = isLostReply(err);
    // With no connection the read below waits for it, so the notice cannot wait for the read.
    if (lost && navigator.onLine === false) setSendUnconfirmed(true);
    lastFresh.current = null;
    const ok = await confirmWrite(true)();
    setSendUnconfirmed(lost && lastFresh.current === null);
    return ok;
  };
  /** Reads the report to settle an unconfirmed send. The answer is whether the server now shows it as sent, or null when it could not be read. */
  const checkSend = async (): Promise<boolean | null> => {
    const fresh = await readReport();
    if (!fresh) return null;
    setSendUnconfirmed(false);
    // Only a send moves a draft or returned report on.
    if (fresh.report.status === report.status) return false;
    if (fresh.report.status === 'submitted') toast(t('toast.submitted', 'Sent for validation'), detail.workOrder?.label ?? '', 'success');
    trackFormOutcome('site-report-detail', 'site-reports', 'completed');
    return true;
  };
  const settle = (fresh: DsrReportDetail, sent: SiteReportForm) => {
    // Typing that began while the save ran is not the saved text: keep it, based on the new revision.
    if (formRef.current !== sent) rebase(fresh.report.updated_at ?? null); else markSaved(fresh.report.updated_at ?? null);
  };
  const openConflict = (fresh: DsrReportDetail) => {
    const theirs = siteReportFormFromDetail(fresh);
    rebase(null);
    setConflict({ theirs, revision: fresh.report.updated_at ?? null, keys: siteReportDiff(formRef.current, theirs) });
  };
  /**
   * An Admin archived a column while the author typed a value in it. The database keeps the value it holds and refuses any other, so the save was refused.
   * Read the columns again, take out of the form only the values of archived columns that were never stored, keep every other typed value, and say which column it was.
   */
  const settleArchivedColumn = async (named?: string) => {
    let fresh = lineColumns;
    try { fresh = (await lineColumnsRead.refetch()).data ?? lineColumns; } catch { /* the name in the refusal still says which column */ }
    const known = named ? fresh.map((c) => (c.label === named && !c.archived_at ? { ...c, archived_at: 'archived' } : c)) : fresh;
    const { form: cleaned, dropped } = dropUnstoredArchived(formRef.current, detail.progress, known);
    if (dropped.length > 0) update({ progress: cleaned.progress });
    setSaveFailed(dropped.length > 0
      ? t('lines.archivedDropped', { defaultValue: 'The column "{{column}}" was archived while you were typing. Its value was not saved. Your other changes are kept: save again.', column: dropped.map((c) => c.label).join(', ') })
      : t('detail.saveFailed', 'Not saved. Your changes are kept on this device. Try again.'));
  };
  const saveNow = async (recover?: () => Promise<boolean>) => {
    setShowErrors(true);
    if (Object.keys(errors).length > 0) {
      toast(t('form.fixTitle', 'Check the marked fields'), t('form.fixDetail', 'Correct the fields marked in red, then save again.'), 'warning');
      setFocusInvalid((n) => n + 1);
      trackFormValidationFailed('site-report-detail', Object.keys(errors).length, 'validation', 'site-reports');
      return false;
    }
    setSaveFailed(null);
    setOffline(navigator.onLine === false);
    staleHit.current = false;
    archivedHit.current = false;
    const sent = form;
    // Without a known revision no write is made: read the report first. Contents equal to this form mean an earlier save already landed;
    // anything else is somebody's later version and goes to the compare choices. The draft stays until one of the two is settled.
    if (!revision) {
      const fresh = await readReport();
      if (!fresh) { setSaveFailed(t('detail.revisionUnknown', 'Not saved. This screen could not check the report for changes. Your changes are kept on this device. Try again.')); return false; }
      if (sameSiteReportContent(siteReportFormFromDetail(fresh), sent)) { toast(t('toast.saved', 'Draft saved'), detail.workOrder?.label ?? '', 'success'); settle(fresh, sent); return true; }
      openConflict(fresh);
      return false;
    }
    const ok = await run(() => m.save.mutateAsync(siteReportDraftInput(form, { id: report.id, workOrderId: report.work_order_id, workDate: report.work_date, variantId: report.variant_id, expectedRevision: revision }, lineColumns)), t('toast.saved', 'Draft saved'), recover ?? confirmWrite(false));
    if (ok) {
      const fresh = await readReport();
      if (!fresh) { rebase(null); setSaveFailed(t('detail.revisionUnknown', 'Not saved. This screen could not check the report for changes. Your changes are kept on this device. Try again.')); }
      else if (sameSiteReportContent(siteReportFormFromDetail(fresh), sent)) settle(fresh, sent);
      else openConflict(fresh);
    } else if (!staleHit.current && !archivedHit.current) setSaveFailed(t('detail.saveFailed', 'Not saved. Your changes are kept on this device. Try again.'));
    return ok;
  };
  const save = (recover?: () => Promise<boolean>, quiet = false) => {
    // A second tap while a save is in flight joins it: one write, one result.
    if (inFlight.current) return inFlight.current;
    if (saveFailed) trackFormRetried('site-report-detail', 'site-reports');
    // The server confirmed the save (written, or read back equal): only then a draft counts as saved. A submit's own save is not a second draft.
    const p = saveNow(recover).then((ok) => { if (ok && !quiet) trackFormOutcome('site-report-detail', 'site-reports', 'draft_saved'); return ok; }).finally(() => { inFlight.current = null; });
    inFlight.current = p;
    return p;
  };
  const submitting = useRef<Promise<void> | null>(null);
  const submit = () => {
    if (submitting.current) return submitting.current;
    const p = submitNow().finally(() => { submitting.current = null; });
    submitting.current = p;
    return p;
  };
  const submitNow = async () => {
    // An earlier send may have landed: nothing is written until the report has been read again.
    if (sendUnconfirmed) {
      const sent = await checkSend();
      if (sent === null) toast(t('detail.sendUnconfirmed', 'The send is not confirmed yet. The report may already be sent. This page checks again when the connection is back.'), '', 'warning');
      if (sent !== false) return;
    }
    // A sent report is locked, photos included, so a report without the paper-form photo is not sent: the author adds it first.
    if (!detail.photos.some((p) => p.kind === 'paper_form')) {
      toast(t('toast.needsPhotoFirst', 'Not sent: add a photo of the paper form first'), t('detail.needsPhotoAuthor', 'Add a photo of the paper form before you send. The validator cannot accept the report without it.'), 'warning');
      return;
    }
    if (!(await save(confirmWrite(true), true))) return;
    if (await run(() => m.submit.mutateAsync(report.id), t('toast.submitted', 'Sent for validation'), confirmSend)) trackFormOutcome('site-report-detail', 'site-reports', 'completed');
  };
  const settleSend = useRef<() => void>(() => undefined);
  settleSend.current = () => {
    // A send still running does its own check. A second one joins the first.
    if (submitting.current) return;
    submitting.current = checkSend().then((sent) => {
      if (sent === false) toast(t('toast.notSent', 'Not sent: the connection dropped first'), t('toast.notSentDetail', 'The report is still here. Submit it again.'), 'warning');
    }).finally(() => { submitting.current = null; });
  };
  useEffect(() => {
    if (!sendUnconfirmed) return undefined;
    const check = () => settleSend.current();
    const timer = window.setInterval(check, SEND_CHECK_MS);
    window.addEventListener('online', check);
    return () => { window.clearInterval(timer); window.removeEventListener('online', check); };
  }, [sendUnconfirmed]);
  const withdraw = () => run(() => m.withdraw.mutateAsync(report.id), t('toast.withdrawn', 'Report taken back. You can edit it again.'));
  const validate = () => run(() => m.validate.mutateAsync(report.id), t('toast.validated', 'Report validated'));
  const hasPaperForm = detail.photos.some((p) => p.kind === 'paper_form');

  const decisionActions: MobileDecisionAction[] = [
    ...(editable ? [
      { key: 'save', label: t('actions.save', 'Save draft'), variant: 'outline' as const, onSelect: () => void save(), loading: m.save.isPending },
      { key: 'submit', label: t('actions.submit', 'Submit'), onSelect: () => void submit(), loading: m.submit.isPending },
    ] : []),
    ...(mayWithdraw ? [{ key: 'withdraw', label: t('actions.withdraw', 'Withdraw'), variant: 'outline' as const, onSelect: () => void withdraw(), loading: m.withdraw.isPending }] : []),
    ...(mayValidate ? [
      { key: 'return', label: t('actions.return', 'Return'), variant: 'outline' as const, onSelect: () => { setDialogError(null); setDialog('return'); } },
      { key: 'validate', label: t('actions.validate', 'Validate'), onSelect: () => void validate(), loading: m.validate.isPending, disabled: !hasPaperForm },
    ] : []),
    ...(mayCorrect ? [{ key: 'correct', label: t('actions.correct', 'Correct'), variant: 'outline' as const, onSelect: () => { setDialogError(null); setDialog('correct'); } }] : []),
  ];

  const savedIndex = (line: { id?: string }) => (line.id ? detail.progress.findIndex((l) => l.id === line.id) : -1);
  const progressRows: ProgressRow[] = form.progress.map((line, i) => {
    const si = savedIndex(line);
    const saved = si >= 0 ? detail.progress[si] : undefined;
    const rated = ratesReady && saved && line.workOrderLineId !== '' && saved.work_order_line_id === line.workOrderLineId && !line.removed ? lineRevenue.lines[si] : undefined;
    const item = itemById.get(line.workOrderLineId);
    const sectionName = line.sectionId ? (sections.data?.find((sec) => sec.sectionId === line.sectionId)?.name ?? t('progress.section', 'Section')) : null;
    const tag = lineLabel(lineChanges, line, report.author_id === userId);
    const unit = saved?.unit ?? item?.unit ?? line.reportedUnit ?? '';
    const reported = line.reportedQuantity != null && line.reportedQuantity !== '' && line.quantity !== '' && Number(line.reportedQuantity) !== Number(line.quantity)
      ? t('lines.reportedWas', { defaultValue: 'Reported {{quantity}} {{unit}}', quantity: Number(line.reportedQuantity), unit }).trim() : null;
    const name = line.workOrderLineId
      ? (item?.description ?? '—')
      : ((line.description ?? '').trim() ? `“${(line.description ?? '').trim()}”` : '—');
    return {
      key: String(i),
      code: item?.item_code ?? '—',
      name: [name, reported, tag.key ? t(lineLabelKey(tag.key), tag.fallback) : (line.removed ? t('lines.removed', 'Removed') : null)].filter(Boolean).join(' · '),
      quantity: line.quantity === '' ? '—' : line.quantity,
      unit,
      amount: rated ? (rated.unrated ? null : money(rated.amount as string)) : undefined,
      summary: lineSummary(line, lineColumns, sectionName),
      note: (line.remark ?? '').trim(),
      stage: line.subStage.trim(),
      section: sectionName ?? '',
      subArea: (line.subArea ?? '').trim(),
      scope: (line.scopeOfWork ?? '').trim(),
      remark: (line.remark ?? '').trim(),
      extra: line.extra ?? {},
    };
  });
  // The fields show in the small line under the work name (as in the approved picture). The file of the table keeps each one as its own column.
  const fieldColumns = fieldExportColumns(progressRows, lineColumns, {
    stage: t('progress.stage', 'Sub-stage'), section: t('progress.section', 'Section'), subArea: t('lines.subArea', 'Sub area'),
    scope: t('lines.scopeOfWork', 'Scope of work'), remark: t('lines.remark', 'Line note'),
  });
  const progressColumns: Column<ProgressRow>[] = [
    { key: 'code', header: t('progress.code', 'Code'), cell: (r) => r.code, exportValue: (r) => r.code },
    {
      key: 'name', header: t('progress.name', 'Name'), exportValue: (r) => r.name,
      cell: (r) => (
        <div className="min-w-0 break-words whitespace-normal">
          <div>{r.name}</div>
          {r.summary && <div className="text-sm text-muted-foreground" data-testid={`dsr-line-summary-${r.key}`}>{r.summary}</div>}
          {r.note && <div className="text-sm text-muted-foreground" data-testid={`dsr-line-note-${r.key}`}>{r.note}</div>}
        </div>
      ),
    },
    { key: 'quantity', header: t('progress.quantity', 'Quantity done'), kind: 'number', cell: (r) => <span className="tabular-nums">{r.quantity}</span>, exportValue: (r) => r.quantity },
    { key: 'unit', header: t('progress.unit', 'Unit'), cell: (r) => r.unit || '—', exportValue: (r) => r.unit },
    ...fieldColumns,
    ...(seeRevenue ? [{
      key: 'amount', header: t('progress.amount', 'Amount'), kind: 'money' as const,
      cell: (r: ProgressRow) => r.amount === undefined ? '—' : (
        <span className="tabular-nums" data-testid="dsr-line-amount">
          {r.amount === null ? <StatusPill variant="warn">{t('progress.noRate', 'No rate')}</StatusPill> : r.amount}
        </span>
      ),
      exportValue: (r: ProgressRow) => r.amount ?? '',
    }] : []),
  ];
  const timeFacts = [
    { label: t('hours.workTime', 'Work time'), value: form.startTime && form.endTime ? `${formatWallTime(form.startTime)} – ${formatWallTime(form.endTime)}` : '—' },
    { label: t('hours.total', 'Total'), value: hours(workingMinutes(form.startTime, form.endTime)) },
    ...(form.idle.length > 0 ? [{
      label: t('hours.idle', 'Idle time'),
      value: form.idle.map((i) => `${t('hours.minutesShort', { defaultValue: '{{count}} min', count: Number(i.minutes) || 0 })} · ${(lookups.idle.data ?? []).find((o) => o.id === i.reasonId)?.label ?? '—'}`).join(', '),
    }] : []),
    {
      label: t('hours.weather', 'Weather'),
      value: [(lookups.weather.data ?? []).find((o) => o.id === form.weatherId)?.label ?? t('hours.pickWeather', 'Not recorded'), form.weatherNote].filter(Boolean).join(' · '),
    },
  ];
  const equipmentColumns: Column<DsrReportDetailHours>[] = [
    { key: 'asset', header: t('equipment.asset', 'Equipment'), cell: (e) => e.asset_name, exportValue: (e) => e.asset_name },
    { key: 'used', header: t('equipment.used', 'Used'), kind: 'number', cell: (e) => <span className="tabular-nums">{equipmentUsed(t, e.quantity, e.unit)}</span>, exportValue: (e) => e.quantity },
  ];

  const total = workingMinutes(form.startTime, form.endTime);
  const peopleHours = lookups.hours.data?.peopleHours ?? '0';
  const equipmentHours = lookups.hours.data?.equipment ?? [];
  const lastReturn = [...detail.events].reverse().find((e) => e.action === 'returned');

  const primaryDecision = decisionActions.find((a) => a.key === 'submit' || a.key === 'validate');
  const recordName = detail.workOrder?.label ?? t('detail.title', 'Site report');
  return (
    <RecordShell
      parentInBreadcrumb
      className="max-sm:pb-[var(--mobile-action-bar-height,0px)]"
      trail={[{ label: t('title', 'Site reports'), href: '/site-reports' }, { label: recordName }]}
      back={{ label: t('title', 'Site reports'), onBack: () => navigate('/site-reports'), testId: 'mobile-back-bar', className: 'hidden max-[920px]:block' }}
      items={[]} value="" onChange={() => undefined}
      ariaLabel={t('detail.sections', 'Report sections')} idBase="site-report"
      header={<RecordHeader
        panelInset
        actionsOnTitleRow
        clampNameOnMobile
        statusNoShrinkOnMobile
        name={recordName}
        status={<span data-testid="dsr-status" data-status={report.status}><StatusPill record="siteReport" state={report.status} /></span>}
        meta={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>{formatDay(report.work_date)}</span>
            {report.version > 1 && <span>{t('detail.version', { defaultValue: 'Version {{n}}', n: report.version })}</span>}
            {report.foreman_person_id && <span data-testid="dsr-foreman">{t('detail.foreman', { defaultValue: 'Foreman {{name}}', name: foremanName ?? t('detail.foremanLoading', '…') })}</span>}
            <span data-testid="dsr-typed-by">{t('detail.typedBy', { defaultValue: 'Typed by {{name}}', name: authorName ?? t('holder.author', 'the author') })}</span>
          </span>
        }
        leading={report.status === 'returned' ? <DecisionNotice tone="returned" data-testid="dsr-returned"
          title={<>{t('status:siteReport.returned', 'Returned')}{lastReturn ? ` · ${formatDay(lastReturn.at)}` : ''}</>}
          reason={report.returned_reason} /> : undefined}
        holder={holderProps ? <RecordHolderLine testId="dsr-waiting-for" {...holderProps} /> : undefined}
        hiddenFix={t('holder.hiddenFix', 'Ask an administrator for access')}
        showAllStats
        stats={[
          ...(project ? [{ label: t('holder.project', 'Project'), title: project.name, value: <Link to={`/projects/${project.id}`} className="text-primary-text hover:underline">{project.name}</Link> }] : []),
          seeRevenue
            ? ratesReady ? { label: t('revenue.day', "This report's revenue"), figure: true, value: <span data-testid="dsr-total">{money(lineRevenue.total)}</span> }
              : revenue.isError ? { label: t('revenue.day', "This report's revenue"), value: null, state: 'failed' as const, onRetry: () => void revenue.refetch() }
                : { label: t('revenue.day', "This report's revenue"), value: null, state: 'loading' as const }
            : { label: t('revenue.day', "This report's revenue"), value: null, state: 'hidden' as const },
          ...(detail.workOrder
            ? [seeWorkOrderRevenue
              ? woRevenue.data !== undefined
                ? { label: t('revenue.toDate', 'Validated to date'), figure: true, value: `${money(woRevenue.data)} / ${money(detail.workOrder.orderValue)}` }
                : null
              : { label: t('revenue.toDate', 'Validated to date'), value: null, state: 'hidden' as const }].filter((x): x is NonNullable<typeof x> => x !== null)
            : []),
        ]}
        dockPrimaryOnMobile mobilePrimaryHidden={dialog !== null || confirmDiscard}
        primaryAction={primaryDecision && <Button variant={primaryDecision.variant ?? 'primary'} onClick={primaryDecision.onSelect} loading={primaryDecision.loading} disabled={primaryDecision.disabled}><Icon name={decisionIcon(primaryDecision.key)} />{primaryDecision.label}</Button>}
        menuItems={decisionActions.filter((a) => a !== primaryDecision).map((a) => ({ key: a.key, label: a.label, onSelect: a.onSelect, disabled: a.disabled || a.loading }))}
        menuLabel={t('actions.label', 'Report actions')}
      >
        {stockUnavailable ? (
          <p role="alert" className="text-control text-warning-foreground">
            {t('stock.preview.unavailable', 'Stock could not be checked. You can still validate the report. Check Stock afterward to confirm any deductions.')}
          </p>
        ) : checkStock && (settingsRead.isPending || (stockOn && stockFacts.isPending)) ? (
          <p role="status">{t('stock.preview.checking', 'Checking stock before validation…')}</p>
        ) : null}
        {stockPreview && stockPreview.blocked.length > 0 && (
          <p className="font-medium text-foreground" role="status" data-testid="dsr-stock-preview-note">
            {t('stock.preview.validationNote', { count: stockPreview.blocked.length, defaultValue: '{{count}} material lines will not post a stock issue. You can still validate this report. See Stock for details.' })}
          </p>
        )}
        {report.status === 'submitted' && route.isError && (
          <Button variant="outline" size="sm" onClick={() => void route.refetch()}>{t('common:ui.listState.retry', 'Retry')}</Button>
        )}
        {otherReports.length > 0 && (
          <p className="text-sm" data-testid="dsr-other-reports">
            <span className="text-muted-foreground">{t('detail.otherReports', 'Other reports that day')}: </span>
            {otherReports.map((o, i) => (
              <React.Fragment key={o.id}>{i > 0 && ', '}<Link to={`/site-reports/${o.id}`} className="text-primary-text hover:underline">{o.foreman_name ?? t('detail.noForeman', 'No foreman')}</Link>{' · '}<span className="text-muted-foreground">{t(`status:siteReport.${o.status}`, o.status)}</span></React.Fragment>
            ))}
          </p>
        )}
        {editable && !hasPaperForm && <p className="text-sm text-muted-foreground" role="status" data-testid="dsr-author-needs-photo">{t('detail.needsPhotoAuthor', 'Add a photo of the paper form before you send. The validator cannot accept the report without it.')}</p>}
        {mayDecide && isNamedForeman && <p className="text-sm text-muted-foreground" data-testid="dsr-foreman-why">{t('detail.foremanCannotValidate', 'You are the foreman named on this report, so another person validates or returns it.')}</p>}
        {mayValidate && !hasPaperForm && <p className="text-sm text-muted-foreground" data-testid="dsr-validate-why">{t('detail.needsPhoto', 'A photo of the paper form is needed to validate')}</p>}
        {report.superseded_at && <p className="text-foreground">{t('detail.superseded', 'Replaced by a correction')}</p>}
        {report.correction_reason && <p className="text-foreground">{t('detail.correction', { defaultValue: 'Correction: {{reason}}', reason: report.correction_reason })}</p>}
      </RecordHeader>}>

      {seeRevenue && revenue.isError && <ListState variant="error" title={t("common:ui.errorBoundary.title", "Something went wrong")} onRetry={() => void revenue.refetch()} />}
      <RecordStack>
        {lineColumnsRead.isError && !lineColumnsRead.data && (editable || detail.progress.some((l) => Object.keys(l.extra ?? {}).length > 0)) && (
          <p role="alert" className="flex flex-wrap items-center gap-2 text-destructive-text" data-testid="dsr-columns-failed">
            <span>{t('lines.columnsFailed', 'The extra columns could not be read, so their values are hidden.')}</span>
            <Button variant="outline" size="sm" onClick={() => void lineColumnsRead.refetch()}>{t('detail.retrySave', 'Try again')}</Button>
          </p>
        )}
        {editable && (restored || saveFailed || dirty || conflict || offline || sendUnconfirmed) && (
          <div className="space-y-2" data-testid="dsr-draft-notice">
            {conflict && (
              <div role="alert" className="space-y-2" data-testid="dsr-conflict">
                <p className="font-medium text-foreground">{t('conflict.title', 'This report changed while you were editing')}</p>
                <p className="text-muted-foreground">{conflict.keys.length > 0
                  ? t('conflict.differs', { defaultValue: 'Different in the saved version: {{parts}}.', parts: conflict.keys.map((k) => t(`conflict.part.${k}`, k)).join(', ') })
                  : t('conflict.same', 'The saved version has the same content as yours.')}</p>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" onClick={() => { rebase(conflict.revision); setConflict(null); }} data-testid="dsr-conflict-keep">{t('conflict.keepMine', 'Keep mine, then save over theirs')}</Button>
                  <Button variant="outline" size="sm" onClick={() => { discard(); setConflict(null); setShowErrors(false); setSaveFailed(null); }} data-testid="dsr-conflict-theirs">{t('conflict.useTheirs', 'Use the saved version')}</Button>
                  <Button variant="ghost" size="sm" onClick={() => setConflict(null)}>{t('conflict.later', 'Decide later')}</Button>
                </div>
              </div>
            )}
            {restored && (
              <p role="status" className="text-foreground" data-testid="dsr-restored">
                {restored.stale
                  ? t('detail.restoredStale', 'Your unsaved changes were restored, but this report changed since you started. Check the values before you save.')
                  : t('detail.restored', 'Your unsaved changes were restored on this device.')}
              </p>
            )}
            {offline && (
              <StatusNotice tone="warning" role="status" data-testid="dsr-offline">
                {t('detail.offline', 'You are offline. Your changes are not on the server yet. They are kept on this device.')}
              </StatusNotice>
            )}
            {sendUnconfirmed && (
              <StatusNotice tone="warning" role="status" data-testid="dsr-send-unconfirmed">
                {t('detail.sendUnconfirmed', 'The send is not confirmed yet. The report may already be sent. This page checks again when the connection is back.')}
              </StatusNotice>
            )}
            {saveFailed && (
              <p role="alert" className="flex flex-wrap items-center gap-2 text-destructive-text" data-testid="dsr-save-failed">
                <span>{saveFailed}</span>
                <Button variant="outline" size="sm" onClick={() => void save()} loading={m.save.isPending}>{t('detail.retrySave', 'Try again')}</Button>
              </p>
            )}
            {dirty && <Button variant="ghost" size="sm" onClick={() => setConfirmDiscard(true)}>{t('detail.discard', 'Discard changes')}</Button>}
          </div>
        )}

        {selectedIds.length > 0 && itemNameRetry.visible && (
          <p role={itemNameRetry.retrying ? 'status' : 'alert'} className="flex flex-wrap items-center gap-x-2">
            {itemNameRetry.retrying
              ? t('progress.loadingItem', 'Loading contract item…')
              : t('progress.savedItemsError', 'Saved contract items could not be loaded.')}
            <Button variant="ghost" size="sm" {...itemNameRetry.button}>{t('common:ui.listState.retry', 'Retry')}</Button>
          </p>
        )}
        <div className={editable ? 'grid items-start gap-[var(--space-section)] lg:grid-cols-[minmax(0,1fr)_minmax(16rem,22rem)]' : undefined}>
        <RecordSection title={t('progress.title', 'Progress')} data-testid="dsr-progress">
          {editable && <div className="lg:hidden"><PaperFormLink photos={detail.photos} reportId={report.id} report={report} /></div>}
          {seeRevenue && ratesReady && lineRevenue.unratedCount > 0 && (
            <p className="text-foreground">{t('progress.unrated', { defaultValue: '{{count}} lines without a rate', count: lineRevenue.unratedCount })}</p>
          )}
          {form.progress.length === 0 && !editable && <p className="text-muted-foreground">{t('progress.none', 'No progress recorded')}</p>}
          {editable && firstItems?.length === 0 && (
            <p className="text-foreground" data-testid="dsr-no-items">
              {project?.pm?.full_name
                ? t('progress.noItemsAsk', { defaultValue: 'This work order has no items yet. Ask {{name}}.', name: project.pm.full_name })
                : t('progress.noItems', 'This work order has no items yet. Ask the project manager.')}
            </p>
          )}
          {editable && (
            <SiteReportLines
              lines={form.progress}
              onChange={(progress) => update({ progress })}
              errors={errors}
              errorText={(k) => errText(k)}
              itemById={itemById}
              savedUnit={(l) => { const i = savedIndex(l); return i >= 0 ? detail.progress[i].unit ?? undefined : undefined; }}
              sections={(sections.data ?? []).filter((s2) => s2.sectionId && (!s2.archivedAt || form.progress.some((l) => l.sectionId === s2.sectionId)))
                .map((s2) => ({ value: s2.sectionId as string, label: `${s2.code} · ${s2.name}` }))}
              hasSections={(sections.data ?? []).some((s2) => s2.sectionId) || form.progress.some((l) => Boolean(l.sectionId))}
              lineChanges={lineChanges}
              columns={lineColumns}
              viewerIsAuthor={report.author_id === userId}
              noItems={firstItems?.length === 0}
              renderItemPicker={(i, line) => (
                <ContractItemPicker scope={itemScope} workOrderId={workOrderId} kind="progress"
                  label={t('progress.item', 'Contract item')} placeholder={t('progress.pickItem', 'Choose an item')}
                  value={line.workOrderLineId} selected={itemById.get(line.workOrderLineId)} loadingName={loadingItemName} disabled={!canReadItems}
                  error={errText(`progress.${i}.item`)}
                  onChange={(pickedItem) => {
                    rememberItem(pickedItem);
                    update({ progress: form.progress.map((p, j) => j === i ? { ...p, workOrderLineId: pickedItem?.id ?? '' } : p) });
                  }} />
              )}
              amountNode={(i, line) => {
                const si = savedIndex(line);
                const saved = si >= 0 ? detail.progress[si] : undefined;
                const rated = ratesReady && saved && line.workOrderLineId !== '' && saved.work_order_line_id === line.workOrderLineId && !line.removed ? lineRevenue.lines[si] : undefined;
                return seeRevenue && rated ? (
                  <span className="tabular-nums text-foreground" data-testid="dsr-line-amount">
                    {rated.unrated ? <StatusPill variant="warn">{t('progress.noRate', 'No rate')}</StatusPill> : money(rated.amount as string)}
                  </span>
                ) : null;
              }}
            />
          )}
          {!editable && form.progress.length > 0 && (
            <DataTable
              tableId="site-report-progress"
              embedded
              compactRows
              sortable={false}
              hiddenColumns={NO_HIDDEN_COLUMNS}
              accessibleName={t('progress.title', 'Progress')}
              rows={progressRows}
              rowKey={(r) => r.key}
              columns={progressColumns}
            />
          )}
        </RecordSection>
        {editable && <SiteReportPaperForm photos={detail.photos} reportId={report.id} report={report} className="hidden lg:block" />}
        </div>

        <SiteReportWho form={form} editable={editable} onChange={update} />

        {!editable && (
          <RecordSection title={t('hours.summaryTitle', 'Work time and weather')} data-testid="dsr-time-weather">
            <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
              {timeFacts.map((f) => (
                <div key={f.label} className="flex gap-2"><dt className="text-muted-foreground">{f.label}</dt><dd className="tabular-nums text-foreground">{f.value}</dd></div>
              ))}
            </dl>
          </RecordSection>
        )}

        {editable && (<>
        <RecordSection title={t('hours.workTime', 'Work time')}>
          <div className="grid gap-3 sm:grid-cols-3">
            <TimeField label={t('hours.start', 'Start')} value={form.startTime} disabled={!editable} onChange={(v) => update({ startTime: v })} />
            <TimeField label={t('hours.end', 'End')} value={form.endTime} disabled={!editable} onChange={(v) => update({ endTime: v })} />
            <p className="self-end text-foreground"><span className="text-muted-foreground">{t('hours.total', 'Total')}</span> <span className="tabular-nums">{hours(total)}</span></p>
          </div>
          {form.idle.length > 0 && <ul className="mt-3 space-y-3">
            {form.idle.map((idle, i) => (
              <li key={i} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] sm:items-end">
                <TextField label={t('hours.idleMinutes', 'Idle minutes')} inputMode="numeric" value={idle.minutes} disabled={!editable} error={errText(`idle.${i}.minutes`)}
                  onChange={(v) => update({ idle: form.idle.map((p, j) => (j === i ? { ...p, minutes: v } : p)) })} />
                <SelectField label={t('hours.idleReason', 'Reason')} value={idle.reasonId} disabled={!editable} error={errText(`idle.${i}.reason`)}
                  onChange={(v) => update({ idle: form.idle.map((p, j) => (j === i ? { ...p, reasonId: v } : p)) })}
                  options={[{ value: '', label: t('hours.pickReason', 'Choose a reason') }, ...(lookups.idle.data ?? []).map((o) => ({ value: o.id, label: o.label }))]} />
                {editable && <Button variant="ghost" onClick={() => update({ idle: form.idle.filter((_, j) => j !== i) })}>{t('form.remove', 'Remove')}</Button>}
              </li>
            ))}
          </ul>}
          {editable && (
            <Button variant="outline" className="mt-3" onClick={() => update({ idle: [...form.idle, { minutes: '', reasonId: '' }] })}>{t('hours.addIdle', 'Add idle time')}</Button>
          )}
        </RecordSection>

        <RecordSection title={t('hours.weather', 'Weather')}>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <SelectField label={t('hours.weather', 'Weather')} value={form.weatherId} disabled={!editable} onChange={(v) => update({ weatherId: v })}
              options={[{ value: '', label: t('hours.pickWeather', 'Not recorded') }, ...(lookups.weather.data ?? []).map((o) => ({ value: o.id, label: o.label }))]} />
            <TextField label={t('hours.weatherNote', 'Weather note')} value={form.weatherNote} disabled={!editable} onChange={(v) => update({ weatherNote: v })} />
          </div>
        </RecordSection>
        </>)}

        {(editable || form.consumables.length > 0) && <RecordSection title={t('consumables.title', 'Consumables used')}>
          {form.consumables.length > 0 && <ul className="space-y-3">
            {form.consumables.map((c, i) => {
              const showItemPicker = stockOn && (hasItemChoices || Boolean(c.workOrderLineId));
              return (
                <li key={i} className={showItemPicker ? 'grid gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.5fr)_auto] sm:items-end' : 'grid gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] sm:items-end'}>
                  <MaterialItemCombobox label={t('consumables.item', 'Stock item')} mayAddMaterial={can('create', 'stockItem', ctx)} value={c.stockItemId || null} disabled={!editable} error={errText(`consumables.${i}.item`)}
                    onChange={(v) => update({ consumables: form.consumables.map((p, j) => (j === i ? { ...p, stockItemId: v } : p)) })} />
                  <TextField label={t('consumables.quantity', 'Quantity used')} inputMode="decimal" value={c.quantity} disabled={!editable} error={errText(`consumables.${i}.quantity`)}
                    onChange={(v) => update({ consumables: form.consumables.map((p, j) => (j === i ? { ...p, quantity: v } : p)) })} />
                  {showItemPicker && (
                    <ContractItemPicker scope={itemScope} workOrderId={workOrderId} kind="consumable"
                      label={t('consumables.workItem', 'Used on contract item')} placeholder={t('consumables.anyItem', 'Not named')}
                      value={c.workOrderLineId ?? ''} selected={itemById.get(c.workOrderLineId ?? '')}
                      loadingName={loadingItemName} disabled={!editable || !canReadItems}
                      onChange={(pickedItem) => {
                        rememberItem(pickedItem);
                        update({ consumables: form.consumables.map((p, j) => j === i ? { ...p, workOrderLineId: pickedItem?.id } : p) });
                      }} />
                  )}
                  {editable && <Button variant="ghost" onClick={() => update({ consumables: form.consumables.filter((_, j) => j !== i) })}>{t('form.remove', 'Remove')}</Button>}
                </li>
              );
            })}
          </ul>}
          {editable && (
            <Button variant="outline" className="mt-3" onClick={() => update({ consumables: [...form.consumables, { stockItemId: '', quantity: '' }] })}>{t('consumables.add', 'Add consumable')}</Button>
          )}
        </RecordSection>}

        {report.status === 'validated'
          ? <SiteReportStock reportId={report.id} workOrderId={report.work_order_id} enabled={stockOn} />
          : stockPreview && <SiteReportStockPreviewView preview={stockPreview} workOrderId={report.work_order_id} />}

        <RecordSection title={t('equipment.title', 'Equipment hours')} data-testid="dsr-equipment"
          actions={editable ? <Link to="/equipment" className="text-primary-text hover:underline">{t('equipment.add', 'Add usage')}</Link> : undefined}>
          {equipmentHours.length === 0 ? (
            <p className="text-muted-foreground">{t('equipment.none', 'No equipment usage on this work order and date')}</p>
          ) : (
            <DataTable
              tableId="site-report-equipment"
              embedded
              compactRows
              sortable={false}
              hiddenColumns={NO_HIDDEN_COLUMNS}
              accessibleName={t('equipment.title', 'Equipment hours')}
              rows={equipmentHours}
              rowKey={(e) => e.id}
              columns={equipmentColumns}
            />
          )}
          <p className="mt-3 text-sm text-muted-foreground" data-testid="dsr-hours-scope">{t('hours.scope', 'These hours count once for the work order and day, whatever the number of reports.')}</p>
          <p className="mt-3 text-foreground"><span className="text-muted-foreground">{t('people.dayTitle', 'People hours for the work order and day')}</span> <span className="tabular-nums">{peopleHours}</span></p>
        </RecordSection>

        <SiteReportPeopleHours reportId={report.id} workOrderId={report.work_order_id} workDate={report.work_date} />

        <SiteCheckpoints workOrderId={report.work_order_id} workDate={report.work_date} projectManagerId={project?.project_manager_id ?? null} canRecordDay />

        <SiteReportPhotos report={report} photos={detail.photos} canWrite={report.author_id === userId || can('create', 'dailySiteReport', ctx)} currentUserId={userId} isAdmin={can('delete', 'dailySiteReport', ctx)} />

        <RecordSection title={t('note.title', 'Note')}>
          <TextArea label={t('note.title', 'Note')} hideLabel value={form.note} disabled={!editable} onChange={(v) => update({ note: v })} maxLength={2000} />
        </RecordSection>

        <RecordSection title={t('history.title', 'History')}>
          <ol className="space-y-1">
            {detail.events.map((e) => (
              <li key={e.id} className="text-foreground">
                <span className="tabular-nums text-muted-foreground">{formatDay(e.at)}</span> {t(`history.${e.action}`, e.action)}{e.actor?.full_name ? ` · ${e.actor.full_name}` : ''}{e.reason ? ` · ${e.reason}` : ''}
              </li>
            ))}
          </ol>
        </RecordSection>
      </RecordStack>

      <ConfirmDialog
        open={confirmDiscard}
        title={t('detail.discardTitle', 'Discard unsaved changes')}
        description={t('detail.discardBody', 'The changes you made since the last save are removed from this device. The saved draft and its photos stay.')}
        confirmLabel={t('detail.discardConfirm', 'Discard')}
        tone="destructive"
        onConfirm={() => { discard(); setShowErrors(false); setSaveFailed(null); setOffline(false); setConfirmDiscard(false); }}
        onCancel={() => setConfirmDiscard(false)}
      />
      <ReasonDialog
        open={dialog === 'return'}
        kind="return"
        subject={t('detail.subject', 'site report')}
        maxLength={500}
        loading={m.returnReport.isPending}
        error={dialogError}
        onCancel={() => setDialog(null)}
        onConfirm={(reason) => void run(() => m.returnReport.mutateAsync({ id: report.id, reason }), t('toast.returned', 'Report returned')).then((ok) => ok && setDialog(null))}
      />
      <ReasonDialog
        open={dialog === 'correct'}
        kind="return"
        title={t('correct.title', 'Correct this report')}
        label={t('correct.label', 'Reason for the correction')}
        confirmLabel={t('correct.confirm', 'Start correction')}
        maxLength={500}
        loading={m.correct.isPending}
        error={dialogError}
        onCancel={() => setDialog(null)}
        onConfirm={(reason) => void (async () => {
          try {
            const id = await m.correct.mutateAsync({ id: report.id, reason });
            setDialog(null);
            navigate(`/site-reports/${id}`);
          } catch (err) {
            const { headline, detail: d } = classifyMutationError(err);
            setDialogError(d ? joinSentences(headline, d) : headline);
          }
        })()}
      />
    </RecordShell>
  );
};

export default SiteReportDetail;
