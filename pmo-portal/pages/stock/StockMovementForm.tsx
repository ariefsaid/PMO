import { isNoReplyError } from '@/src/lib/classifyMutationError';
import React, { Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { safeTrack, trackJobDone, trackJobStarted, type JobId } from '@/src/lib/analytics';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { formatNumberExact } from '@/src/lib/format';
import { typedMatch } from '@/src/lib/typedMatch';
import { useAuth } from '@/src/auth/useAuth';
import { FORM_DRAFTS } from '@/src/lib/formDraft/store';
import { useFormDraft } from '@/src/lib/formDraft/useFormDraft';
import { DraftRestoredNotice } from '@/src/components/blocks/form/DraftRestoredNotice';
import { focusFirstInvalid } from '@/src/components/blocks/form/focusFirstInvalid';
import { stockUnitCode } from '@/src/lib/i18n/stockUnitLabel';
import { FormBar, FormCardTitle } from '@/src/components/blocks/form/FormBar';
import { ConfirmDialog, UnsavedChangesDialog } from '@/src/components/blocks/dialogs';
import { FormGrid, FormLine, FormSection } from '@/src/components/blocks/form';
import { NumberField, TextArea } from '@/src/components/blocks/fields';
import { ProjectSearchField, type ProjectChoice } from '@/src/components/projects/ProjectSearchField';
import type { IssueLineRow } from '@/src/lib/db/stockDocuments';
import { StockReturnSourcePicker } from './StockReturnSourcePicker';
import { WarehouseField } from '@/src/components/stock/WarehouseField';
import { StoreKeptBy } from '@/src/components/stock/StoreKeptBy';
import { WorkItemSelect } from '@/src/components/stock/WorkItemSelect';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { ItemPicker } from '@/src/components/stock/ItemPicker';
import { StockLinesLoading } from '@/src/components/stock/LinesLoading';
import { ReceiptQualityFields } from '@/src/components/stock/ReceiptQualityFields';
import { NO_QUALITY, qualityProblem, qualityWire, type QualityProblem, type QualityValue } from '@/src/lib/receiptQuality';
import { MOVEMENT_LINES_RESERVE } from '@/src/components/stock/linesLoadingHeights';
import { useStockErrorText, useStockFailureNotice } from '@/src/components/stock/useStockErrorText';
import { StockDispatchError } from '@/src/lib/stockDispatchError';
import { FormErrorStrip } from '@/src/components/blocks/form';
import { useFxOrgDay } from '@/src/hooks/useFxOrgDay';
import { usePermission } from '@/src/auth/usePermission';
import { useGoverningCurrency } from '@/src/hooks/useGoverningCurrency';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useIsTwoStep } from '@/src/hooks/useStockTransfers';
import { useStockTags } from '@/src/hooks/useStockSiteWork';
import { useProjectWorkOrders } from '@/src/hooks/useWorkOrders';
import { useUnsavedChangesGuard } from '@/src/hooks/useUnsavedChangesGuard';
import {
  useProjectIssueLinesByIds, useStockDocumentMutations, useStockItems, useMyStockLocations, useStockKeepers, useStockUnits, useStockWarehouses,
} from '@/src/hooks/useStock';
import { parseRefusal } from '@/src/lib/refusals';
import { AppError } from '@/src/lib/appError';
import { isPositiveDecimal, isWholeQuantity, quantityText, readQuantity, parseUnitCost, typedQuantityText } from '@/src/lib/stockFormat';
import type { StockDocumentInput, StockDocumentKind, StockLineInput } from '@/src/lib/db/stockDocuments';
import StockCount from './StockCount';
import { isOwnershipCacheSynced, routeDomainWrite, subscribeOwnershipCache } from '@/src/lib/adapterSeam/ownershipCache';
import { lazyWithPreload } from '@/src/lib/lazyWithPreload';
import { DateField } from '@/src/components/blocks/fields';
import { CostAttributionFields } from '@/src/components/workOrders/CostAttributionFields';
import { useAttributionErrorText } from '@/src/components/workOrders/costAttributionError';
import { AttributionRefusedError, NO_ATTRIBUTION, type CostAttribution } from '@/src/lib/repositories/workOrderCosts';

const MaterialForm = lazyWithPreload(() => import('./MaterialForm')); // read only when a missing item is added

const KINDS = ['receive', 'transfer', 'issue', 'return'] as const;
type MovementKind = (typeof KINDS)[number];
/** Jobs of docs/jtbd.md §6 that each movement kind starts when its form opens and finishes when it posts. */
const MOVEMENT_JOBS: Partial<Record<string, JobId[]>> = {
  issue: ['ENG-7', 'STO-2', 'CF-SK-2'],
  transfer: ['STO-3', 'CF-SK-2'],
  receive: ['CF-SK-1'],
};
const isMovement = (k: string | undefined): k is MovementKind => (KINDS as readonly string[]).includes(k ?? '');

/** What the device keeps of an unsaved movement (#3570). `requestId` goes with it, so a retry after a lost answer returns the same document. */
interface MovementDraft {
  warehouseId: string; toWarehouseId: string; projectId: string; attribution: CostAttribution; occurredOn: string; note: string;
  lines: Omit<LineState, 'key'>[]; requestId: string;
}
const isMovementDraft = (d: unknown): d is MovementDraft => {
  const x = d as Partial<MovementDraft> | null;
  return !!x && [x.warehouseId, x.toWarehouseId, x.projectId, x.occurredOn, x.note, x.requestId].every((v) => typeof v === 'string') && !!x.attribution
    && Array.isArray(x.lines) && x.lines.every((l) => !!l && [l.quantity, l.unitCost, l.boqItemId, l.sourceLineId, l.quality?.passed].every((v) => typeof v === 'string'));
};

interface LineState { key: number; itemId: string | null; quantity: string; unitCost: string; boqItemId: string; sourceLineId: string; quality: QualityValue }
const blankLine = (key: number): LineState => ({ key, itemId: null, quantity: '', unitCost: '', boqItemId: '', sourceLineId: '', quality: NO_QUALITY });

/** `aboveLines` is a receive-only setting row shown inside the form, above the Lines section. */
const StockMovementForm: React.FC<{ aboveLines?: React.ReactNode }> = ({ aboveLines }) => {
  const { t } = useTranslation('stock');
  const attributionError = useAttributionErrorText();
  const { kind: kindParam } = useParams<{ kind: string }>();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  const may = usePermission();
  const governing = useGoverningCurrency({});
  const currency = governing.status === 'ready' ? governing.currency : undefined;
  const { realRole, effectiveRole } = useEffectiveRole();
  const errorText = useStockErrorText();
  const notify = useStockFailureNotice();
  const today = useFxOrgDay(true).day; // org-timezone today: the server refuses a later date (stock_assert_dates)
  const { create } = useStockDocumentMutations();
  const twoStep = useIsTwoStep(kindParam === 'transfer'); // #2690: a two-step organisation sends a transfer instead of posting it

  const warehouses = useStockWarehouses(false);
  const everyWarehouse = useStockWarehouses(true); // the same read, archived kept: material may have been issued from one since archived
  const items = useStockItems(false);
  const units = useStockUnits(true);
  // Only a receipt prices its lines (a zero-cost tag fixes the cost), and only an issue or a return picks a project.
  const kindNow = isMovement(kindParam) ? kindParam : null;
  const tags = useStockTags(true, kindNow === 'receive');
  // The unit cost shows its thousands separators while it is not being edited; the typed text itself is never changed.
  const [editingCost, setEditingCost] = useState<number | null>(null);
  // Left alone, the field shows the number the posting will use: the same parser reads it. Unreadable text stays as typed.
  const shownUnitCost = (text: string) => { const posted = parseUnitCost(text); return posted ? formatNumberExact(Number(posted)) : text; };
  const [pickedProject, setPickedProject] = useState<ProjectChoice | null>(null);

  const [requestId, setRequestId] = useState<string>(() => crypto.randomUUID()); // stable across retries of one submit (FR-STK-015)
  const submitting = useRef(false);
  const failedSnapshot = useRef<string | null>(null);
  const nextKey = useRef(2);
  const [warehouseId, setWarehouseId] = useState('');
  const [toWarehouseId, setToWarehouseId] = useState('');
  const [projectId, setProjectId] = useState(params.get('project') ?? '');
  const [lines, setLines] = useState<LineState[]>([blankLine(1)]);
  const [occurredOn, setOccurredOn] = useState('');
  const [note, setNote] = useState('');
  const [attribution, setAttribution] = useState<CostAttribution>(NO_ATTRIBUTION);
  // The same read as the work-order picker, so the message after an issue can name the order it went to (#3854).
  const issuedOrders = useProjectWorkOrders(projectId, kindNow === 'issue' && Boolean(attribution.workOrderId));
  const [submitError, setSubmitError] = useState<unknown>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [pendingLeave, setPendingLeave] = useState<{ leave: () => void; stay: () => void } | null>(null);
  const initialSnapshot = useRef(JSON.stringify({ warehouseId, toWarehouseId, projectId: params.get('project') ?? '', occurredOn, note, lines: [] }));

  // #2793: the line whose missing item is being added, and the name that was searched for.
  const [newItem, setNewItem] = useState<{ line: number; name: string } | null>(null);
  const tagsEnabled = useSyncExternalStore(subscribeOwnershipCache, () => isOwnershipCacheSynced() ? routeDomainWrite('inventory') : 'unknown') === 'pmo';

  const kind = kindNow;
  useEffect(() => {
    const ids = kind ? MOVEMENT_JOBS[kind] : undefined;
    if (ids) safeTrack(() => trackJobStarted(...ids));
  }, [kind]);
  const snapshot = JSON.stringify({ warehouseId, toWarehouseId, projectId, occurredOn, note, lines: lines.filter((l) => l.itemId || l.quantity || l.unitCost || l.boqItemId || l.sourceLineId).map(({ itemId, quantity, unitCost, boqItemId, sourceLineId, quality }) => ({ itemId, quantity, unitCost, boqItemId, sourceLineId, quality })) });
  const dirty = !saved && snapshot !== initialSnapshot.current;
  const guardLeave = useUnsavedChangesGuard({ dirty, guardHistory: true, onBlocked: (leave, stay) => setPendingLeave({ leave, stay }) });
  // Only the lines already chosen are read (to confirm they are still eligible); the picker searches the rest a page at a time.
  const [pickedSources, setPickedSources] = useState<Record<string, IssueLineRow>>({});
  const chosenSources = useProjectIssueLinesByIds(kind === 'return' ? projectId || undefined : undefined, lines.map((l) => l.sourceLineId));

  const viewOnly = realRole !== effectiveRole; // view-as shares the real login, so the page stays read-only (FR-STK-064)
  // An unsaved movement survives an interruption (#3570). Each kind, and each project a link starts it for, keeps its own copy.
  const startProject = params.get('project') ?? '';
  const applyDraft = (d: MovementDraft | null) => {
    setWarehouseId(d?.warehouseId ?? ''); setToWarehouseId(d?.toWarehouseId ?? ''); setPickedProject(null); setProjectId(d?.projectId ?? startProject);
    setAttribution(d?.attribution ?? NO_ATTRIBUTION); setOccurredOn(d?.occurredOn ?? ''); setNote(d?.note ?? '');
    const kept = d?.lines.length ? d.lines.map((l, i) => ({ ...l, key: i + 1 })) : [blankLine(1)];
    nextKey.current = kept.length + 1;
    setLines(kept); setRequestId(d?.requestId ?? crypto.randomUUID());
    setFieldErrors({}); setSubmitError(null);
  };
  const draft = useFormDraft<MovementDraft>({
    who: useAuth(), form: [FORM_DRAFTS.stockMovement, kind, startProject].filter(Boolean).join('/'), enabled: Boolean(kind) && !viewOnly,
    isDraft: isMovementDraft, apply: applyDraft,
    value: dirty ? { warehouseId, toWarehouseId, projectId, attribution, occurredOn, note, requestId, lines: lines.map(({ itemId, quantity, unitCost, boqItemId, sourceLineId, quality }) => ({ itemId, quantity, unitCost, boqItemId, sourceLineId, quality })) } : null,
  });
  const startOver = () => { draft.clear(); applyDraft(null); };
  const markSaved = () => { setSaved(true); draft.clear(); };
  const isAdmin = realRole === 'Admin';
  const canSeeCost = may('create', 'stockItem'); // rank >= 20 reads cost back (FR-STK-063)
  const mine = useMyStockLocations(true, { skipAdmin: true });
  const keepers = useStockKeepers(!isAdmin); // the read `mine` already makes, not a second one
  const usable = useMemo(() => (warehouses.data ?? []).filter((w) => isAdmin || mine.keeps(w.id)), [warehouses.data, isAdmin, mine]);
  // A receipt helps with an item that is not in the catalogue; view-as is read-only, so it neither asks nor adds.
  const missingItem = (line: number) => kind === 'receive' && !viewOnly
    ? { mayAddMaterial: may('create', 'stockItem', { record: { viewOnly } }), onAddNew: (name: string) => setNewItem({ line, name }), requestContext: t('form.itemRequestContext', 'Receive goods') } : undefined;
  // #3845: typing a store that somebody else keeps says who. A store with no keeper keeps the standard text.
  const storeKeptBy = (query: string) => {
    const typed = kindNow !== 'receive' || isAdmin ? undefined
      : typedMatch((warehouses.data ?? []).filter((w) => !mine.keeps(w.id) && (keepers.data ?? []).some((k) => k.warehouse_id === w.id)), query, (w) => [w.name, w.code]);
    return typed ? <StoreKeptBy store={typed.name} warehouseId={typed.id} /> : undefined;
  };
  const itemById = useMemo(() => new Map((items.data ?? []).map((i) => [i.id, i])), [items.data]);
  // Client-supplied material carries a zero-cost tag: it is marked on the line and its cost is fixed at zero, never asked.
  const clientTag = (l: LineState) => { const tagId = l.itemId ? itemById.get(l.itemId)?.tag_id : null; return tagId ? (tags.data ?? []).find((g) => g.id === tagId && g.zero_cost) : undefined; };
  // D4: a receipt of an item flagged for a quality check carries how many passed and how many were rejected.
  const needsCheck = (l: LineState) => kind === 'receive' && !!l.itemId && itemById.get(l.itemId)?.needs_quality_check === true;
  const wholeByUnit = useMemo(() => new Map((units.data ?? []).map((u) => [u.id, u.whole_only])), [units.data]);

  if (kind === 'transfer' && twoStep) return <Navigate to="/stock/transfers/new" replace />;
  if (!kind) {
    return <div className="p-4"><ListState variant="empty" icon="folder" title={t('form.unknownKind')} sub={t('form.unknownKindSub')} /></div>;
  }
  // AC-NBR-033: the header needs warehouses + keepers (+ projects where the kind picks one); the line editor needs
  // items + units. Submit waits for all four.
  const headerError = warehouses.isError || mine.isError;
  const headerPending = warehouses.isPending || mine.isPending;
  // A receipt also needs the tags: without them client-supplied material would be asked for a cost (#3630). Other kinds never read them.
  const lineReads = kind === 'receive' ? [items, units, tags] : [items, units];
  const linesError = lineReads.some((q) => q.isError);
  const linesPending = lineReads.some((q) => q.isPending);
  const linesSettled = !linesPending && !linesError;
  // Only the tag read failed: say so, not that the item list failed (#3630). A failed item or unit read keeps its own text.
  const onlyTagsFailed = kind === 'receive' && tags.isError && !items.isError && !units.isError;
  const retryHeader = () => { for (const q of [warehouses, mine]) if (q.isError) void q.refetch(); };
  const retryLines = () => { for (const q of lineReads) if (q.isError) void q.refetch(); };
  const canSubmit = may('create', 'stockDocument', { record: { isKeeper: mine.keeps(warehouseId), viewOnly } });
  const needsProject = kind === 'issue' || kind === 'return';
  // #2517: an issue goes to its project's work order; a transfer to a site goes to the work order of that site's project.
  const destination = (warehouses.data ?? []).find((w) => w.id === toWarehouseId);
  const attributionProject = needsProject ? projectId : kind === 'transfer' && destination && ['site', 'yard', 'staging'].includes(destination.kind) ? destination.project_id : null;
  const offersAttribution = needsProject || kind === 'transfer';
  const heading = t(`kinds.${kind}`);

  // E07: one docked bottom bar from the first paint for a receipt. The reason names the next
  // missing step, in this order, and disables the primary only on EMPTY required fields — a
  // format error never disables it, so a press still shows the inline field errors.
  const receiveMissingStep = (): string | undefined => {
    for (const l of lines) {
      if (!l.itemId) return t('form.receiveBar.pickItem');
      if (l.quantity.trim() === '') return t('form.receiveBar.enterQuantity');
      if (!clientTag(l) && l.unitCost.trim() === '') return t('form.receiveBar.enterUnitCost');
    }
    return undefined;
  };
  const receiveReason = kind !== 'receive' || create.isPending
    ? undefined
    : viewOnly ? t('form.viewOnly')
      : !warehouseId ? t('form.receiveBar.pickWarehouse')
        : !canSubmit ? t('form.receiveBar.notKeeper')
          : linesPending ? t('form.receiveBar.linesLoading')
            : linesError ? (onlyTagsFailed ? t('form.receiveBar.tagsFailed', 'Stock tags have not loaded') : t('form.receiveBar.linesFailed'))
              : receiveMissingStep();
  const movementReason = viewOnly ? t('form.viewOnly')
    : !warehouseId ? t('form.receiveBar.pickWarehouse')
      : !canSubmit ? t('form.receiveBar.notKeeper')
        : kind === 'transfer' && !toWarehouseId ? t('form.bar.pickDestinationWarehouse')
          : needsProject && !projectId ? t('form.bar.pickProject')
            : linesPending ? t('form.receiveBar.linesLoading')
              : linesError ? (onlyTagsFailed ? t('form.receiveBar.tagsFailed', 'Stock tags have not loaded') : t('form.receiveBar.linesFailed'))
                : lines.map((line) => kind === 'return' && !line.sourceLineId ? t('form.bar.pickIssueLine')
                  : kind !== 'return' && !line.itemId ? t('form.receiveBar.pickItem')
                    : kind === 'issue' && !line.boqItemId ? t('form.bar.pickWorkItem')
                      : !line.quantity.trim() ? t('form.receiveBar.enterQuantity') : undefined).find(Boolean);
  const receiveSubmitLabel = kind !== 'receive'
    ? undefined
    : receiveReason ? t('form.receiveBar.disabled') : t('form.receiveBar.submit', { count: lines.length });

  const setLine = (key: number, patch: Partial<LineState>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  function validate(): { input: StockDocumentInput | null; errors: Record<string, string> } {
    const e: Record<string, string> = {};
    if (!warehouseId) e.warehouse = t('form.errors.warehouse');
    if (kind === 'transfer' && (!toWarehouseId || toWarehouseId === warehouseId)) e.toWarehouse = t('form.errors.toWarehouse');
    if (needsProject && !projectId) e.project = t('form.errors.project');
    const out: StockLineInput[] = lines.map((l) => {
      const q = readQuantity(l.quantity);
      if (kind === 'return') { if (!l.sourceLineId) e[`source${l.key}`] = t('form.errors.source'); else if (staleSource(l.sourceLineId)) e[`source${l.key}`] = t('form.sourceStale', 'This issue line is no longer available to return. Choose another.'); }
      else if (!l.itemId) e[`item${l.key}`] = t('form.errors.item');
      if (!isPositiveDecimal(q)) e[`qty${l.key}`] = t('form.errors.quantity');
      else if (wholeOnlyItem(l) && !isWholeQuantity(q)) e[`qty${l.key}`] = t('errors.STK_FRACTION');
      if (kind === 'issue' && !l.boqItemId) e[`boq${l.key}`] = t('form.errors.workItem');
      const parsedCost = clientTag(l) ? '0' : parseUnitCost(l.unitCost);
      const cost = parsedCost ?? '';
      if (kind === 'receive' && !/^\d+(\.\d{1,4})?$/.test(cost)) e[`cost${l.key}`] = t('form.errors.unitCost');
      const problem = needsCheck(l) && isPositiveDecimal(q) ? qualityProblem(l.quantity, l.quality) : null;   // the typed text: it is read once, inside
      if (problem) e[`quality${l.key}`] = problem;
      return {
        itemId: l.itemId ?? '', quantity: q,
        ...(kind === 'receive' ? { unitCost: cost } : {}),
        ...(needsCheck(l) ? qualityWire(l.quality) : {}),
        ...(kind === 'issue' ? { boqItemId: l.boqItemId } : {}),
        ...(kind === 'return' ? { sourceLineId: l.sourceLineId } : {}),
      };
    });
    if (Object.keys(e).length) return { input: null, errors: e };
    return {
      errors: e,
      input: {
        kind: kind as StockDocumentKind, warehouseId,
        ...(kind === 'transfer' ? { toWarehouseId } : {}),
        ...(kind === 'issue' ? { projectId } : {}),
        ...(occurredOn ? { occurredOn } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
        lines: out,
      },
    };
  }
  function wholeOnlyItem(l: LineState): boolean {
    const item = l.itemId ? itemById.get(l.itemId) : undefined;
    return item ? (wholeByUnit.get(item.unit_id) ?? false) : false;
  }
  /** The item's own unit code, so the quantity field can say what its number is measured in (C16). */
  function unitCodeOfLine(l: LineState): string {
    const item = l.itemId ? itemById.get(l.itemId) : undefined;
    return item ? (units.data ?? []).find((u) => u.id === item.unit_id)?.code ?? '' : '';
  }

  /** One guard before any posting: it names the item, the quantity and the place, so a wrong entry is caught before it reaches the ledger. */
  function askToPost() {
    const { input, errors } = validate();
    setFieldErrors(errors);
    if (input) setConfirming(true); else focusFirstInvalid();
  }
  const placeName = (id: string) => { const w = (warehouses.data ?? []).find((x) => x.id === id); return w ? `${w.name} · ${w.code}` : ''; };
  // #2656: a return follows the warehouse its material was issued from; when the two differ, the form and the confirm dialog say so.
  const sourceOf = (l: LineState) => pickedSources[l.sourceLineId] ?? (chosenSources.data ?? []).find((r) => r.id === l.sourceLineId);
  const otherSources = kind === 'return' && warehouseId ? [...new Set(lines.map((l) => sourceOf(l)?.document.warehouse_id).filter((id): id is string => Boolean(id) && id !== warehouseId))] : [];
  const issuedFrom = (id: string) => { const w = (everyWarehouse.data ?? []).find((x) => x.id === id); return w ? `${w.name} · ${w.code}` : t('warehouseField.unlisted', 'Location not in this list'); };
  const warehouseDiffers = otherSources.length ? t('form.returnWarehouseDiffers', { from: otherSources.map(issuedFrom).join(', '), to: issuedFrom(warehouseId) }) : null;
  const summary = lines.map((l) => {
    const item = l.itemId ? itemById.get(l.itemId) : undefined;
    const check = needsCheck(l) ? ` (${t('quality.summary', { passed: typedQuantityText(l.quality.passed), rejected: typedQuantityText(l.quality.rejected) })})` : '';
    return `${item ? `${item.name} · ${item.code}` : ''}: ${typedQuantityText(l.quantity)} ${stockUnitCode(unitCodeOfLine(l), t)}${check}`.trim();
  });

  async function submit(post = true) {
    if (submitting.current) return;
    const { input, errors } = validate();
    setFieldErrors(errors);
    if (!input) { focusFirstInvalid(); return; }
    submitting.current = true;
    setSubmitError(null);
    try {
      const id = await create.mutateAsync({ input, post, clientRequestId: requestId, ...(offersAttribution ? { attribution } : {}) });
      setRequestId(crypto.randomUUID()); // a success mints the next submit's id; a failure keeps it for the retry
      const order = post ? issuedOrders.data?.find((w) => w.id === attribution.workOrderId) : undefined;
      toast(post ? t('form.posted') : t('form.draftSaved'), order
        ? t('form.issuedTo', 'Issued to {{order}}', { order: [order.wo_number, order.title].filter(Boolean).join(' - ') }) : heading, 'success');
      markSaved();
      const doneIds = post && kind ? MOVEMENT_JOBS[kind] : undefined;
      if (doneIds) safeTrack(() => trackJobDone(...doneIds));
      navigate(`/stock/documents/${id}`);
    } catch (err) {
      // The Draft was saved and the post did not go through: open it (its page says where it stands) rather than create it again.
      if (err instanceof StockDispatchError) { notify(err); markSaved(); navigate(`/stock/documents/${err.documentId}`, parseRefusal(err)?.code === 'STK_PAPER_REQUIRED' ? { state: { openFiles: true } } : undefined); return; }
      // Posted, but the work order / discipline was refused: open the movement and say why (it is not created again).
      if (err instanceof AttributionRefusedError) {
        const d = attributionError(err.refusal);
        setRequestId(crypto.randomUUID());
        toast(d.headline, d.detail, 'warning');
        markSaved();
        navigate(`/stock/documents/${err.recordId}`);
        return;
      }
      failedSnapshot.current = snapshot;
      setSubmitError(err);
      const s = parseRefusal(err);
      if (s?.code === 'STK_INSUFFICIENT') {
        const hit = lines.find((l) => { const c = l.itemId ? itemById.get(l.itemId)?.code : undefined; return c && s.text.includes(`${c} `); }) ?? lines[0];
        setFieldErrors({ [`qty${hit.key}`]: errorText(err) });
      }
    } finally {
      submitting.current = false;
    }
  }

  // A chosen line the server no longer lists as eligible (returned in full, cancelled, another project) blocks the save and says why.
  const staleSource = (id: string) => Boolean(id) && chosenSources.isSuccess && !chosenSources.isFetching && !chosenSources.isPlaceholderData && !(chosenSources.data ?? []).some((r) => r.id === id);
  const receiptConnectionLost = kind === 'receive' && (isNoReplyError(submitError)
    || (submitError instanceof Error && /^connection lost$/i.test(submitError.message)));
  // A receipt that failed with no named reason: say it was not saved, that the input stays, and where the fault probably is.
  const receiveUnnamedFailure = kind === 'receive' && Boolean(submitError) && !receiptConnectionLost && !parseRefusal(submitError)
    && !(submitError instanceof AppError && submitError.code);
  const insufficient = parseRefusal(submitError)?.code === 'STK_INSUFFICIENT';

  return (
    <div>
      <div className="max-w-5xl">
      <DraftRestoredNotice restoredAt={draft.restoredAt} onStartOver={startOver} startOverLabel={t('form.startOver', 'Start over')}
        text={(time) => t('form.restored', 'Your unsaved entry from {{time}} is back.', { time })} />

      {(headerPending || headerError || usable.length === 0) && <div data-testid="stock-form-card" className="rounded-card border border-border bg-surface-canvas"><div className="p-4 sm:p-6">
      {headerPending && <ListState variant="loading" rows={4} frameTestId="stock-header-region" />}
      {!headerPending && headerError && <ListState variant="error" title={t('states.errorTitle')} sub={t('states.errorSub')} retryLabel={t('actions.retry')} onRetry={retryHeader} />}
      {!headerPending && !headerError && usable.length === 0 && (
        <ListState variant="empty" icon="folder" title={t('form.noWarehouse.title')} sub={t('form.noWarehouse.sub')} />
      )}
      </div><FormBar
        placement="card"
        submitLabel={kind === 'receive' ? t('form.receiveBar.disabled') : t(`form.submit.${kind}`)} cancelLabel={t('actions.cancel')}
        onCancel={() => guardLeave(() => navigate('/stock/documents'))} onSubmit={() => {}} disabled
        reason={viewOnly ? t('form.viewOnly') : headerPending ? t('form.bar.loadDetails') : headerError ? t('form.bar.retryDetails') : t('form.noWarehouse.sub')}
      /></div>}
      {!headerPending && !headerError && usable.length > 0 && (
        <form
          data-testid="stock-movement-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (kind === 'receive') { if (canSubmit && linesSettled && !create.isPending && !receiveReason) askToPost(); }
            else if (canSubmit && linesSettled && !create.isPending && !movementReason) askToPost();
          }}
          noValidate
          className={kind === 'receive' ? 'max-sm:[&_button]:min-h-11' : undefined}
        >
          <div data-testid="stock-form-card" className="rounded-card border border-border bg-surface-canvas">
          <div className="space-y-6 p-4 sm:p-6">
      <FormCardTitle>{heading}</FormCardTitle>
          {viewOnly && <p className="text-sm text-muted-foreground">{t('form.viewOnly')}</p>}
          {!insufficient && <FormErrorStrip
            action={kind === 'receive' && submitError ? <Button type="button" variant="outline" disabled={create.isPending || Boolean(receiveReason)} onClick={() => {
              if (!canSubmit || !linesSettled || receiveReason) return;
              // Only the original details have already been confirmed.
              if (failedSnapshot.current !== snapshot) askToPost();
              else void submit();
            }}>{t('actions.retry')}</Button> : undefined}
          >{submitError ? (receiveUnnamedFailure ? <><strong className="font-semibold">{t('form.receiveBar.notSaved')}</strong>{' '}{`${t('form.receiveBar.inputKept')} ${t('form.receiveBar.cause')}`}</> : `${receiptConnectionLost ? t('form.receiveBar.connectionLost') : errorText(submitError)}${kind === 'receive' ? ` ${t('form.receiveBar.inputKept')}` : ''}`) : null}</FormErrorStrip>}
          <div data-testid="stock-movement-header">
          <FormSection legend={t('form.sections.where')}>
            <FormGrid className={kind === 'receive' || (kind === 'issue' && !needsProject) ? 'sm:max-w-[40%] sm:grid-cols-[minmax(0,1fr)]!' : undefined}>
              <div className="min-w-0">
                <WarehouseField
                  label={kind === 'transfer' ? t('form.fromWarehouse') : t('form.warehouse')}
                  required
                  value={warehouseId}
                  onChange={(v) => { setWarehouseId(v); if (v && v === toWarehouseId) setToWarehouseId(''); }}
                  warehouses={usable}
                  placeholder={t('form.warehousePlaceholder')}
                  error={fieldErrors.warehouse}
                  emptyMessage={storeKeptBy}
                />
                {warehouseDiffers && <p role="status" className="mt-1 text-control" data-testid="return-warehouse-differs">{warehouseDiffers}</p>}
              </div>
              {kind === 'transfer' && (
                <WarehouseField
                  label={t('form.toWarehouse')}
                  required
                  value={toWarehouseId}
                  onChange={setToWarehouseId}
                  warehouses={warehouses.data ?? []}
                  excludeId={warehouseId}
                  placeholder={t('form.warehousePlaceholder')}
                  error={fieldErrors.toWarehouse}
                />
              )}
              {needsProject && (
                <ProjectSearchField
                  label={t('form.project')}
                  required
                  statuses={['Ongoing Project']}
                  value={projectId}
                  selected={pickedProject}
                  onChange={(v, picked) => { setPickedProject(picked); setProjectId(v); setLines((ls) => ls.map((l) => ({ ...l, boqItemId: '', sourceLineId: '' }))); }}
                  noneLabel={t('form.projectPlaceholder')}
                  error={fieldErrors.project}
                />
              )}
              {offersAttribution && (
                <CostAttributionFields idPrefix="stock-movement" projectId={attributionProject} value={attribution} onChange={setAttribution} disabled={viewOnly} />
              )}
            </FormGrid>
          </FormSection>
          </div>

          {kind === 'receive' && aboveLines && <div data-testid="stock-receive-above-lines">{aboveLines}</div>}
          <FormSection legend={t('form.sections.lines')}>
            <div data-testid="stock-lines-region">
            {linesPending && <StockLinesLoading reserve={MOVEMENT_LINES_RESERVE[kind] ?? MOVEMENT_LINES_RESERVE.receive} section={t('form.sections.linesName')} />}
            {!linesPending && linesError && <ListState variant="error" section={onlyTagsFailed ? t('form.sections.tagsName', 'the stock tags') : t('form.sections.linesName')} title={onlyTagsFailed ? t('form.sections.tagsFailed', 'The stock tags could not be loaded.') : t('form.sections.linesFailed')} retryLabel={t('actions.retry')} onRetry={retryLines} />}
            {linesSettled && <div className="space-y-4">
              {lines.map((l, idx) => {
                const n = lines.length > 1 ? ` ${idx + 1}` : '';
                const src = sourceOf(l);
                return (
                  <FormLine key={l.key} surface="card" className="relative">
                    <FormGrid className="grid-cols-2 gap-x-3 sm:gap-x-4 sm:grid-cols-[repeat(2,minmax(0,1fr))]!">
                      {kind === 'return' ? (
                        <div className="col-span-full"><StockReturnSourcePicker
                          key={projectId}
                          label={`${t('form.cite')}${n}`}
                          projectId={projectId}
                          value={l.sourceLineId}
                          disabled={!projectId}
                          stale={staleSource(l.sourceLineId)}
                          onChange={(v, s) => { setPickedSources((m) => ({ ...m, [v]: s })); setLine(l.key, { sourceLineId: v, itemId: s.item_id }); setWarehouseId(s.document.warehouse_id); if (s.document.work_order_id && !attribution.workOrderId) setAttribution({ ...attribution, workOrderId: s.document.work_order_id }); }}
                          error={fieldErrors[`source${l.key}`]}
                        /></div>
                      ) : (
                        <div className="col-span-full"><ItemPicker label={`${t('form.item')}${n}`} required value={l.itemId} onChange={(v) => setLine(l.key, { itemId: v })} error={fieldErrors[`item${l.key}`]} {...missingItem(l.key)} /></div>
                      )}
                      {kind === 'issue' && (
                        <div className="col-span-full"><WorkItemSelect projectId={projectId} value={l.boqItemId} onChange={(v) => setLine(l.key, { boqItemId: v })} label={`${t('form.workItem')}${n}`} error={fieldErrors[`boq${l.key}`]} /></div>
                      )}
                      <NumberField
                        suffix={unitCodeOfLine(l) ? stockUnitCode(unitCodeOfLine(l), t) : t('form.unitPlaceholder')}
                        label={<>{t('form.quantity')}{n && <span className="sr-only">{n}</span>}</>}
                        required
                        inputMode="decimal"
                        autoComplete="off"
                        value={l.quantity}
                        onChange={(v) => setLine(l.key, { quantity: v })}
                        hideHelper={!(kind === 'return' && src)}
                        helper={kind === 'return' && src ? t('form.issuedHelper', { qty: quantityText(src.quantity), unit: stockUnitCode(src.item?.unit.code ?? '', t) }) : unitCodeOfLine(l) ? t('form.qtyUnitHelp', 'Enter the quantity in {{unit}}.', { unit: stockUnitCode(unitCodeOfLine(l), t) }) : undefined}
                        error={fieldErrors[`qty${l.key}`]}
                      />
                      {kind === 'receive' && clientTag(l) && (
                        <p className="self-end text-control" data-testid={`client-material-${l.key}`}>
                          <span className="mr-2 rounded border border-border px-1.5 py-0.5 text-sm font-medium">{clientTag(l)!.name}</span>
                          {t('form.clientMaterialCost')}{' '}
                          {/* Walk W1: a client's material collected for a work order is received there (Material → Client material). */}
                          <Link to="/work-orders" className="font-medium text-primary-text hover:underline" data-testid={`client-material-wo-${l.key}`}>{t('form.clientMaterialWorkOrder', 'For a work order? Record the pickup on the work order.')}</Link>
                        </p>
                      )}
                      {kind === 'receive' && !clientTag(l) && (
                        <NumberField
                          label={<>{t('form.unitCost')}{n && <span className="sr-only">{n}</span>}</>}
                          helper={!canSeeCost ? t('form.unitCostBlindHelper') : undefined}
                          required
                          prefix={currency}
                          inputMode="decimal"
                          autoComplete="off"
                          value={editingCost === l.key ? l.unitCost : shownUnitCost(l.unitCost)}
                          onFocus={() => setEditingCost(l.key)}
                          onBlur={() => setEditingCost(null)}
                          onChange={(v) => setLine(l.key, { unitCost: v })}
                          error={fieldErrors[`cost${l.key}`]}
                        />
                      )}
                    </FormGrid>
                    {needsCheck(l) && (
                      <div className="mt-3">
                        <ReceiptQualityFields idPrefix={`line-${l.key}`} suffix={n} value={l.quality} onChange={(quality) => setLine(l.key, { quality })} problem={fieldErrors[`quality${l.key}`] as QualityProblem | undefined} />
                      </div>
                    )}
                    {lines.length > 1 && (
                      <Button type="button" variant="ghost" size="sm" className="absolute end-2 top-1.5 max-sm:min-h-11" aria-label={`${t('form.removeLine')}${n}`} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>
                        <Icon name="trash" />
                        {t('form.removeLine')}
                      </Button>
                    )}
                  </FormLine>
                );
              })}
              <Button type="button" variant="outline" size="sm" onClick={() => setLines((ls) => [...ls, blankLine(nextKey.current++)])}>
                <Icon name="plus" />
                {t('form.addLine')}
              </Button>
            </div>}
            </div>
          </FormSection>

          <FormSection legend={t('form.sections.details')}>
            <FormGrid className="sm:grid-cols-[minmax(0,260px)_minmax(0,24rem)]!">
              <DateField label={t('form.occurredOn')} value={occurredOn} onChange={setOccurredOn} helper={t('form.occurredOnHelp')} max={today ?? undefined} />
              <TextArea label={t('form.note')} value={note} onChange={setNote} rows={2} />
            </FormGrid>
          </FormSection>


          </div>
          {kind === 'receive' ? (
            <FormBar
              placement="card"
              submitLabel={receiveSubmitLabel ?? t('form.receiveBar.disabled')}
              cancelLabel={t('actions.cancel')}
              reason={receiveReason}
              disabled={Boolean(receiveReason)}
              loading={create.isPending}
              onCancel={() => guardLeave(() => navigate('/stock/documents'))}
            />
          ) : (
            <FormBar placement="card" submitLabel={canSubmit && linesSettled && !movementReason ? t(`form.submitCount.${kind}`, { count: lines.length }) : t(`form.submit.${kind}`)} cancelLabel={t('actions.cancel')} onCancel={() => guardLeave(() => navigate('/stock/documents'))} loading={create.isPending} disabled={!canSubmit || !linesSettled || Boolean(movementReason)} reason={movementReason} extraActions={kind === 'transfer' && canSubmit ? <Button type="button" variant="outline" disabled={!linesSettled || create.isPending} onClick={() => void submit(false)}>{t('form.saveDraft')}</Button> : undefined} />
          )}
          </div>
        </form>
      )}
      {/* Outside the receipt's own <form>: a submit in this dialog must not reach it. */}
      {newItem && <Suspense fallback={null}>
        <MaterialForm initialName={newItem.name} tagsEnabled={tagsEnabled} onClose={() => setNewItem(null)}
          onDone={(_isEdit, createdId) => { if (createdId) setLine(newItem.line, { itemId: createdId }); setNewItem(null); }} />
      </Suspense>}
      <ConfirmDialog
        open={confirming}
        title={t(`form.confirmPost.title.${kind}`)}
        description={<><span className="block">{t(`form.confirmPost.where.${kind}`, { from: placeName(warehouseId), to: placeName(toWarehouseId) })}</span>{warehouseDiffers && <span className="mt-2 block">{warehouseDiffers}</span>}<ul className="mt-2 list-disc pl-5">{summary.map((x, i) => <li key={i}>{x}</li>)}</ul><span className="mt-2 block">{t('form.confirmPost.undo')}</span></>}
        confirmLabel={t('form.confirmPost.confirm')}
        loading={create.isPending}
        onConfirm={() => { setConfirming(false); void submit(); }}
        onCancel={() => setConfirming(false)}
      />
      <UnsavedChangesDialog
        open={pendingLeave !== null}
        onDiscard={() => { const pending = pendingLeave; setPendingLeave(null); draft.clear(); pending?.leave(); }}
        onKeepEditing={() => { const pending = pendingLeave; setPendingLeave(null); pending?.stay(); }}
      />
      </div>
    </div>
  );
};

/** /stock/new/:kind - adjustment and count have their own Draft-first form (#1512 S4). */
const StockNewDocument: React.FC<{ aboveLines?: React.ReactNode }> = ({ aboveLines }) => {
  const { kind } = useParams<{ kind: string }>();
  return kind === 'adjustment' || kind === 'count' ? <StockCount /> : <StockMovementForm aboveLines={aboveLines} />;
};

export default StockNewDocument;
