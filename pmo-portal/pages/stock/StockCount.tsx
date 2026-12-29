import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { safeTrack, trackJobDone, trackJobStarted } from '@/src/lib/analytics';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { StockLinesLoading } from '@/src/components/stock/LinesLoading';
import { writeOffLinesReserve } from '@/src/components/stock/linesLoadingHeights';
import { focusFirstInvalid } from '@/src/components/blocks/form/focusFirstInvalid';
import { FormBar, FormCardTitle } from '@/src/components/blocks/form/FormBar';
import { PageHeader } from '@/src/components/templates/PageHeader';
import { ConfirmDialog, UnsavedChangesDialog } from '@/src/components/blocks/dialogs';
import { FieldError, FormGrid, FormSection } from '@/src/components/blocks/form';
import { SheetFigure, SheetLine, SheetLines } from '@/src/components/templates/FormLines';
import { useSheetLayout } from '@/src/components/templates/sheetLayout';
import { Card, CardHead, CardPad } from '@/src/components/blocks/Card';
import { WarehouseField } from '@/src/components/stock/WarehouseField';
import { Combobox, NumberField, SelectField, TextArea, TextField, type ComboboxOption } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { FileInput } from '@/src/components/blocks/FileInput';
import { stockSiteWorkRepository } from '@/src/lib/repositories/stockSiteWork';
import { StockTabs } from '@/src/components/stock/StockTabs';
import { ItemPicker } from '@/src/components/stock/ItemPicker';
import { StockError } from '@/src/components/stock/StockError';
import { useGateRoles } from '@/src/hooks/useGateRoles';
import { usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useAuth } from '@/src/auth/useAuth';
import { useGoverningCurrency } from '@/src/hooks/useGoverningCurrency';
import { useUnsavedChangesGuard } from '@/src/hooks/useUnsavedChangesGuard';
import { useStockDocument, useStockDocumentCosts, useStockDocumentMutations, useStockItems, useMyStockLocations, useStockOnHand, useStockUnits, useStockWarehouses } from '@/src/hooks/useStock';
import { useProjectWorkOrders } from '@/src/hooks/useWorkOrders';
import { stockUnitCode } from '@/src/lib/i18n/stockUnitLabel';
import { isPositiveDecimal, isWholeQuantity, quantityText, readQuantity, parseUnitCost, subtractDecimal, unitCostFieldText } from '@/src/lib/stockFormat';
import type { StockDocumentDetail, StockDocumentInput, StockLineCost, StockLineInput } from '@/src/lib/db/stockDocuments';

type WriteOffKind = 'adjustment' | 'count';
// costOnFile: a reopened line whose stored cost this user may not read (rank < 20); left empty, the server keeps it (0416).
interface Line { key: number; itemId: string | null; counted: string; quantity: string; direction: 'in' | 'out'; unitCost: string; costOnFile?: boolean }
const blank = (key: number, itemId: string | null = null): Line => ({ key, itemId, counted: '', quantity: '', direction: 'out', unitCost: '' });
const COUNTED = /^\d+(\.\d{1,3})?$/;

// #3362: one sheet for the lines. A grid when the sheet's own card is wide enough for a real Item column: # · Item · In system ·
// Counted (Quantity) · Difference (Direction) · Unit cost · Remove. Below that every line is a card (see useSheetLayout).
const SHEET_COLUMNS = '2rem minmax(0,1fr) 6.5rem 9rem 7.5rem 9rem 2.75rem';
// An adjustment has a choice (Add stock, Remove stock) where a count has a figure: that column takes room from the two before it.
const ADJUST_COLUMNS = '2rem minmax(0,1fr) 5.5rem 8rem 9.5rem 9rem 2.75rem';
// The number box stops at 10rem, so it does not stretch on a wide card; the last column takes the rest.
const SHEET_CARD_COLUMNS = '4rem minmax(0,10rem) minmax(4.75rem,1fr)';
const FINE_POINTER_HEIGHT = '[@media(pointer:fine)]:sheet-grid:min-h-[calc(var(--control-height)-2px)]!';
/** The loading block holds the height of the layout the sheet will have: a wide window can still show cards. */
const reserveFor = (grid: boolean, o: Parameters<typeof writeOffLinesReserve>[0]) => {
  const r = writeOffLinesReserve(o);
  return grid ? r : { phone: r.phone, md: r.phone };
};
const ROW_ERROR = 'items-start [&>svg]:mt-0.5';

/**
 * One count/adjustment line. Memoised on primitives (#2103): a 500-line count used to re-render every
 * line card — and re-scan the whole on-hand list twice per line — on each quantity keystroke. The
 * stable `onPatch`/`onRemove` callbacks and primitive props mean typing in one line re-renders only
 * that line's row. In the grid the heads are aria-hidden: each input keeps its own accessible name. The cells are in the
 * order a keyboard walks them: on a card Remove comes right after the line label, in the grid it is the last column.
 * A row's messages are drawn together under the row (each field keeps `aria-describedby` to its message).
 */
const CountLineCard = React.memo(function CountLineCard({
  line, number, index, kind, canSeeCost, showRemove, grid, system, variance, unitCode, currency,
  itemError, qtyError, costError, onPatch, onRemove,
}: {
  line: Line;
  /** Row suffix for field labels (' 3'), empty when the count has one line. */
  number: string;
  index: number;
  kind: WriteOffKind;
  canSeeCost: boolean;
  currency?: string;
  showRemove: boolean;
  /** The sheet is a grid: the labels are the column heads and stay only as accessible names. */
  grid: boolean;
  system: string | undefined;
  variance: string | undefined;
  unitCode: string;
  itemError?: string;
  qtyError?: string;
  costError?: string;
  onPatch: (key: number, patch: Partial<Line>) => void;
  onRemove: (key: number) => void;
}) {
  const { t } = useTranslation('stock');
  const needsCost = kind === 'count' ? system === '0' && variance !== undefined && variance !== '0' : line.direction === 'in';
  const costLabel = canSeeCost ? t('form.unitCost') : t('form.unitCostBlind');
  const unitShown = unitCode ? stockUnitCode(unitCode, t) : '';
  const unitText = unitShown ? <span className="text-muted-foreground"> {unitShown}</span> : null;
  const varianceText = variance === undefined ? undefined : variance === '0' || variance.startsWith('-') ? quantityText(variance) : `+${quantityText(variance)}`;
  const base = `count-line-${line.key}`;
  const qtyName = `${t(kind === 'count' ? 'count.counted' : 'form.quantity')}${number}`;
  const removeButton = showRemove ? (
    <Button type="button" variant="ghost" iconOnly className="size-11 sheet-card:col-start-3 sheet-card:-my-3.5 sheet-card:-mr-2 sheet-card:justify-self-end sheet-grid:justify-self-center [@media(pointer:fine)]:sheet-grid:size-8"
      aria-label={`${t('form.removeLine')}${number}`} onClick={() => onRemove(line.key)}>
      <Icon name="trash" />
    </Button>
  ) : null;
  const rowErrors = (
    <>
      {itemError && <FieldError id={`${base}-item-err`} className={ROW_ERROR}>{itemError}</FieldError>}
      {qtyError && <FieldError id={`${base}-qty-err`} className={ROW_ERROR}>{qtyError}</FieldError>}
    </>
  );
  const directionField = (
    <div className="min-w-0 sheet-card:col-span-full sheet-card:max-w-xs">
      <SelectField label={`${t('count.direction')}${number}`} required hideLabel={grid} value={line.direction} onChange={(d) => onPatch(line.key, { direction: d as 'in' | 'out' })}
        options={[{ value: 'out', label: t('count.out') }, { value: 'in', label: t('count.in') }]} />
    </div>
  );
  return (
    <SheetLine data-testid={`count-line-${index}`}>
      <span className="text-control text-muted-foreground sheet-card:col-span-2 sheet-grid:flex sheet-grid:min-h-[var(--control-height)] sheet-grid:items-center sheet-grid:tabular-nums">
        <span className="sheet-grid:hidden">{t('count.lineNumber', 'Line {{n}}', { n: index })}</span>
        <span className="sheet-card:hidden">{index}</span>
      </span>
      {!grid && removeButton}
      <div className="min-w-0 sheet-card:col-span-full">
        <ItemPicker id={`${base}-item`} errorElsewhere errorId={`${base}-item-err`} label={`${t('form.item')}${number}`} required hideLabel nameFirst value={line.itemId} onChange={(id) => onPatch(line.key, { itemId: id })} error={itemError} />
      </div>
      <SheetFigure label={t('count.inSystem', 'In system')}>
        {system !== undefined ? <span data-testid={`system-${index}`}>{quantityText(system)}{unitText}</span> : '—'}
      </SheetFigure>
      <div className="flex min-w-0 flex-col gap-1">
        {/* On a card the plain word and the unit stand above the box; the field's own label (with the line number) stays its accessible name. */}
        <span aria-hidden className="whitespace-nowrap text-control text-muted-foreground sheet-grid:hidden">{t(kind === 'count' ? 'count.counted' : 'form.quantity')}{unitShown ? ` (${unitShown})` : ''}</span>
        <NumberField id={`${base}-qty`} errorElsewhere label={qtyName} required hideLabel autoComplete="off" className={FINE_POINTER_HEIGHT}
          suffix={grid ? unitShown || undefined : undefined} hideHelper
          value={kind === 'count' ? line.counted : line.quantity} onChange={(x) => onPatch(line.key, kind === 'count' ? { counted: x } : { quantity: x })} error={qtyError}
          helper={unitCode ? t('form.qtyUnitHelp', 'Enter the quantity in {{unit}}.', { unit: unitShown }) : undefined} />
      </div>
      {kind === 'count' ? (
        <SheetFigure label={t('count.variance')}>
          {varianceText !== undefined ? <span className="font-semibold" data-testid={`variance-${index}`}>{varianceText}<span className="sheet-card:sr-only">{unitText}</span></span> : '—'}
        </SheetFigure>
      ) : null}
      {(itemError || qtyError) && (
        <div data-testid={`count-line-${index}-errors`} className="min-w-0 space-y-1 sheet-card:col-span-full sheet-grid:order-[99] sheet-grid:col-span-full">{rowErrors}</div>
      )}
      {kind !== 'count' && directionField}
      {needsCost ? (
        <div className="min-w-0 sheet-card:col-span-full sheet-card:max-w-xs">
          <NumberField id={`${base}-cost`} errorElsewhere label={<>{costLabel}<span className="sr-only">{number}</span></>} required={system === '0' && !line.costOnFile} hideLabel={grid} hideHelper={grid && system === '0' && !line.costOnFile} prefix={currency} autoComplete="off" value={line.unitCost} onChange={(x) => onPatch(line.key, { unitCost: x })}
            helper={line.costOnFile ? t('count.costOnFile') : system === '0' ? t('count.costNeededBecause', 'Needed because the book shows none.') : t('count.costDefault')} error={costError} />
        </div>
      ) : line.costOnFile ? (
        <span className="text-control text-muted-foreground sheet-card:col-span-full sheet-grid:flex sheet-grid:min-h-[var(--control-height)] sheet-grid:items-center sheet-grid:justify-end">{t('count.costOnFileShort', 'cost on file')}</span>
      ) : (
        <span aria-hidden className="text-control text-muted-foreground sheet-card:hidden sheet-grid:flex sheet-grid:min-h-[var(--control-height)] sheet-grid:items-center sheet-grid:justify-end">—</span>
      )}
      {grid && removeButton}
      {costError && (
        <div data-testid={`count-line-${index}-cost-errors`} className="min-w-0 sheet-card:col-span-full sheet-grid:order-[100] sheet-grid:col-span-full">
          <FieldError id={`${base}-cost-err`} className={ROW_ERROR}>{costError}</FieldError>
        </div>
      )}
    </SheetLine>
  );
});

/**
 * Adjustment and Count (#1512 S4, FR-STK-024/025/062). New at /stock/new/:kind, or a Draft reopened at
 * /stock/documents/:documentId/edit. A write-off is posted by someone else (rank >= 20): its author saves a Draft;
 * only a count with no variance may be posted by its author. The server re-checks all of it.
 */
const StockCount: React.FC = () => {
  const { t } = useTranslation('stock');
  const { kind: kindParam, documentId } = useParams<{ kind: string; documentId: string }>();
  const existing = useStockDocument(documentId);
  const costs = useStockDocumentCosts(documentId);
  // The currency, warehouse, unit and keeper reads do not use the draft: they start with it, and the form
  // finds them already read (same keys, #3757). The item catalogue read stays in the form.
  useGoverningCurrency({});
  useStockWarehouses(false);
  useStockUnits(true);
  useMyStockLocations(true, { skipAdmin: true });
  if (documentId) {
    if (existing.isPending || costs.isPending) return <Shell title={t('kinds.count')}><ListState variant="loading" rows={4} framed /></Shell>;
    if (existing.isError || costs.isError) return <Shell title={t('kinds.count')}><ListState variant="error" title={t('states.errorTitle')} sub={t('states.errorSub')} retryLabel={t('actions.retry')} onRetry={() => { void existing.refetch(); void costs.refetch(); }} /></Shell>;
    const d = existing.data;
    if (!d || d.status !== 'Draft' || (d.kind !== 'adjustment' && d.kind !== 'count')) {
      return <Shell title={t('kinds.count')}><ListState variant="empty" icon="folder" title={t('count.notEditable.title')} sub={t('count.notEditable.sub')} /></Shell>;
    }
    return <WriteOffForm kind={d.kind} draft={d} costs={costs.data} />;
  }
  return kindParam === 'adjustment' || kindParam === 'count' ? <WriteOffForm kind={kindParam} /> : null;
};

const Shell: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div>
    <PageHeader title={title} />
    <StockTabs />
    <div className="max-w-5xl">{children}</div>
  </div>
);

const WriteOffForm: React.FC<{ kind: WriteOffKind; draft?: StockDocumentDetail; costs?: StockLineCost[] }> = ({ kind, draft, costs }) => {
  const { t } = useTranslation('stock');
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { toast } = useToast();
  const may = usePermission();
  const { realRole, effectiveRole } = useEffectiveRole();
  const me = useAuth().currentUser?.id;
  const currentOrgId = useAuth().currentUser?.org_id;
  const m = useStockDocumentMutations();
  const governing = useGoverningCurrency({});
  const currency = governing.status === 'ready' ? governing.currency : undefined;

  const warehouses = useStockWarehouses(false);
  const items = useStockItems(false);
  const units = useStockUnits(true);

  const requestId = useRef<string>(crypto.randomUUID()); // FR-STK-015
  const nextKey = useRef(2);
  const [warehouseId, setWarehouseId] = useState(draft?.warehouse_id ?? params.get('warehouse') ?? '');
  const [workOrderId, setWorkOrderId] = useState(draft?.work_order_id ?? params.get('workOrder') ?? '');
  const [reason, setReason] = useState(draft?.reason ?? '');
  const [note, setNote] = useState(draft?.note ?? '');
  const [externalRef, setExternalRef] = useState(draft?.external_ref ?? '');
  const [signedCopy, setSignedCopy] = useState<File | null>(null);
  const [lines, setLines] = useState<Line[]>(() => draft?.lines.length
    ? draft.lines.map((l, i) => {
      const c = costs?.find((x) => x.lineId === l.id);
      return { key: i + 1, itemId: l.item_id, counted: l.counted_quantity ? unitCostFieldText(l.counted_quantity) : '', quantity: l.quantity ? unitCostFieldText(l.quantity) : '', direction: l.direction ?? 'out', unitCost: c?.unitCost ? unitCostFieldText(c.unitCost) : '', costOnFile: Boolean(c?.hasCost && !c.unitCost) };
    })
    : [blank(1)]);
  const [submitError, setSubmitError] = useState<unknown>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);
  const [confirmFillOpen, setConfirmFillOpen] = useState(false);
  const [pendingLeave, setPendingLeave] = useState<{ leave: () => void; stay: () => void } | null>(null);
  const initialSnapshot = useRef(JSON.stringify({ warehouseId, workOrderId, reason, note, externalRef, signedCopy: signedCopy?.name ?? null, lines: lines.filter((l) => l.itemId || l.counted || l.quantity || l.unitCost).map(({ itemId, counted, quantity, direction, unitCost }) => ({ itemId, counted, quantity, direction, unitCost })) }));
  const snapshot = JSON.stringify({ warehouseId, workOrderId, reason, note, externalRef, signedCopy: signedCopy?.name ?? null, lines: lines.filter((l) => l.itemId || l.counted || l.quantity || l.unitCost).map(({ itemId, counted, quantity, direction, unitCost }) => ({ itemId, counted, quantity, direction, unitCost })) });
  const dirty = !saved && snapshot !== initialSnapshot.current;
  const guardLeave = useUnsavedChangesGuard({ dirty, guardHistory: true, onBlocked: (leave, stay) => setPendingLeave({ leave, stay }) });
  useEffect(() => { if (draft) nextKey.current = draft.lines.length + 1; }, [draft]);
  useEffect(() => { if (kind === 'count') safeTrack(() => trackJobStarted('STO-4', 'CF-SK-6')); }, [kind]);

  const selectedWarehouse = useMemo(() => (warehouses.data ?? []).find((w) => w.id === warehouseId), [warehouses.data, warehouseId]);
  const countProjectId = kind === 'count' && selectedWarehouse && ['site', 'yard', 'staging'].includes(selectedWarehouse.kind) ? selectedWarehouse.project_id : null;
  const projectWorkOrders = useProjectWorkOrders(countProjectId ?? '');
  const workOrderOptions: ComboboxOption[] = useMemo(
    () => (projectWorkOrders.data ?? [])
      .filter((wo) => wo.status !== 'Cancelled')
      .map((wo) => ({ value: wo.id, label: wo.wo_number ?? wo.title, sub: wo.wo_number ? wo.title : undefined, searchTerms: [wo.title, wo.client_po_number ?? ''] })),
    [projectWorkOrders.data],
  );
  const loadWorkOrders = useCallback(async () => workOrderOptions, [workOrderOptions]);
  const handleWarehouseChange = (nextId: string) => {
    setWarehouseId(nextId);
    const nextWh = (warehouses.data ?? []).find((w) => w.id === nextId);
    const nextProject = kind === 'count' && nextWh && ['site', 'yard', 'staging'].includes(nextWh.kind) ? nextWh.project_id : null;
    if (nextProject !== countProjectId) setWorkOrderId('');
  };

  const onHand = useStockOnHand({ warehouseId, includeZero: true }, Boolean(warehouseId));
  const viewOnly = realRole !== effectiveRole;
  const isAdmin = realRole === 'Admin';
  const canSeeCost = may('create', 'stockItem'); // FR-STK-063
  const mine = useMyStockLocations(true, { skipAdmin: true });
  const usable = useMemo(() => (warehouses.data ?? []).filter((w) => isAdmin || mine.keeps(w.id)), [warehouses.data, isAdmin, mine]);
  const itemById = useMemo(() => new Map((items.data ?? []).map((i) => [i.id, i])), [items.data]);
  const wholeByUnit = useMemo(() => new Map((units.data ?? []).map((u) => [u.id, u.whole_only])), [units.data]);
  const unitCodeById = useMemo(() => new Map((units.data ?? []).map((u) => [u.id, u.code])), [units.data]);
  // #2103: the on-hand read is indexed once per data change. `systemOf` used to scan every on-hand row
  // on every call — twice per line per render — so a 500-item count compared ~500k rows per keystroke.
  const onHandByItem = useMemo(() => {
    const index = new Map<string, string>();
    if (!warehouseId) return index;
    for (const row of onHand.data ?? []) {
      if (row.warehouseId !== warehouseId || index.has(row.itemId)) continue;
      index.set(row.itemId, row.qtyOnHand);
    }
    return index;
  }, [onHand.data, warehouseId]);
  // System quantity per item at the chosen warehouse; undefined while unknown (never a fabricated zero).
  const systemOf = (itemId: string | null): string | undefined => {
    if (!itemId || !warehouseId || !onHand.data) return undefined;
    return onHandByItem.get(itemId) ?? '0';
  };
  const varianceOf = (l: Line): string | undefined => {
    const c = readQuantity(l.counted); const s = systemOf(l.itemId);
    return s !== undefined && COUNTED.test(c) ? subtractDecimal(c, s) : undefined;
  };

  // AC-NBR-032: the header needs warehouses + keepers; the line editor needs items + units. Submit waits for all four.
  const headerError = warehouses.isError || mine.isError;
  const headerPending = warehouses.isPending || mine.isPending;
  const linesError = items.isError || units.isError;
  const linesPending = items.isPending || units.isPending;
  const retryHeader = () => { for (const q of [warehouses, mine]) if (q.isError) void q.refetch(); };
  const retryLines = () => { for (const q of [items, units]) if (q.isError) void q.refetch(); };
  const linesSettled = !linesPending && !linesError;
  const canAuthor = may('create', 'stockDocument', { record: { isKeeper: mine.keeps(warehouseId), viewOnly } });
  const variances = lines.map(varianceOf);
  // FR-STK-062: a count whose every line is known and zero may be posted by its author; anything else goes to another person.
  const hasDifference = kind === 'count' && variances.some((v) => v !== undefined && v !== '0');
  const selfPostable = kind === 'count' && variances.every((v) => v === '0');
  // A nonempty malformed count still submits to inline validation; only a valid variance
  // requires another person to post, and submit validates before any write.
  const countHasFormatError = kind === 'count' && lines.some((line) => {
    const count = readQuantity(line.counted);
    const item = line.itemId ? itemById.get(line.itemId) : undefined;
    return Boolean(line.itemId && line.counted.trim()) && (!COUNTED.test(count)
      || (item && wholeByUnit.get(item.unit_id) && !isWholeQuantity(count)));
  });
  // Who posts a difference is asked of the gate that shows Post (#3852).
  const posters = useGateRoles()('post', 'stockDocument', { kind });
  const anotherPerson = t('count.anotherPerson', { who: posters });
  const canTryCountPost = selfPostable || countHasFormatError;
  const busy = m.create.isPending || m.saveDraft.isPending || m.post.isPending;
  const heading = draft ? draft.number : t(`kinds.${kind}`);
  const sheetColumns = kind === 'count' ? SHEET_COLUMNS : ADJUST_COLUMNS;
  const sheet = useSheetLayout(sheetColumns);
  const differingLines = variances.filter((v) => v !== undefined && v !== '0').length;
  const knownLines = variances.filter((v) => v !== undefined).length;
  const sheetSummary = [
    t('count.sheet.lines', { count: lines.length, defaultValue: '{{count}} lines' }),
    kind === 'count' && knownLines > 0 ? (differingLines > 0 ? t('count.sheet.differ', { count: differingLines, defaultValue: '{{count}} differ from the book' }) : t('count.sheet.noneDiffer', 'none differ from the book')) : null,
  ].filter(Boolean).join(' · ');
  const countMissingReason = viewOnly ? t('form.viewOnly')
    : !warehouseId ? t('form.receiveBar.pickWarehouse')
    : !canAuthor ? t('form.receiveBar.notKeeper')
      : linesPending ? t('form.receiveBar.linesLoading')
        : linesError ? t('form.receiveBar.linesFailed')
          : onHand.isError ? t('form.bar.retryDetails')
            : !onHand.data && onHand.isPending ? t('form.bar.loadDetails')
              : (kind === 'adjustment' || (hasDifference && !countHasFormatError)) && !reason.trim() ? t('form.bar.enterReason')
            : lines.map((line) => !line.itemId ? t('form.receiveBar.pickItem')
              : kind === 'count' && !line.counted.trim() ? t('form.bar.enterCount')
                : kind !== 'count' && !line.quantity.trim() ? t('form.receiveBar.enterQuantity')
                  : systemOf(line.itemId) === '0' && !line.unitCost.trim() && !line.costOnFile
                    && (kind === 'count' ? COUNTED.test(readQuantity(line.counted)) && /[1-9]/.test(readQuantity(line.counted)) : line.direction === 'in')
                    ? t('form.receiveBar.enterUnitCost') : undefined).find(Boolean);
  const countBarReason = countMissingReason ?? (!canTryCountPost ? anotherPerson : undefined);


  const setLine = useCallback((key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l))), []);
  const removeLine = useCallback((key: number) => setLines((ls) => ls.filter((x) => x.key !== key)), []);
  const whole = (l: Line) => { const i = l.itemId ? itemById.get(l.itemId) : undefined; return i ? (wholeByUnit.get(i.unit_id) ?? false) : false; };

  function validate(): StockDocumentInput | null {
    const e: Record<string, string> = {};
    if (!warehouseId) e.warehouse = t('form.errors.warehouse');
    if ((kind === 'adjustment' || hasDifference) && !reason.trim()) e.reason = t('count.errors.reason');
    const seen = new Set<string>();
    const out: StockLineInput[] = lines.map((l) => {
      if (!l.itemId) e[`item${l.key}`] = t('form.errors.item');
      else if (kind === 'count' && seen.has(l.itemId)) e[`item${l.key}`] = t('count.errors.duplicate');
      if (l.itemId) seen.add(l.itemId);
      const parsedCost = parseUnitCost(l.unitCost);
      const cost = parsedCost ?? '';
      const sys = systemOf(l.itemId);
      if (parsedCost === null) e[`cost${l.key}`] = t('form.errors.unitCost');
      if (kind === 'count') {
        const c = readQuantity(l.counted);
        if (!COUNTED.test(c)) e[`qty${l.key}`] = t('count.errors.counted');
        else if (whole(l) && !isWholeQuantity(c)) e[`qty${l.key}`] = t('errors.STK_FRACTION');
        else if (sys === '0' && c !== '0' && /[1-9]/.test(c) && !cost && !l.costOnFile) e[`cost${l.key}`] = t('count.errors.costNeeded');
        return { itemId: l.itemId ?? '', countedQuantity: c, ...(cost ? { unitCost: cost } : {}) };
      }
      const q = readQuantity(l.quantity);
      if (!isPositiveDecimal(q)) e[`qty${l.key}`] = t('form.errors.quantity');
      else if (whole(l) && !isWholeQuantity(q)) e[`qty${l.key}`] = t('errors.STK_FRACTION');
      if (l.direction === 'in' && sys === '0' && !cost && !l.costOnFile) e[`cost${l.key}`] = t('count.errors.costNeeded');
      return { itemId: l.itemId ?? '', quantity: q, direction: l.direction, ...(l.direction === 'in' && cost ? { unitCost: cost } : {}) };
    });
    setErrors(e);
    if (Object.keys(e).length) return null;
    const woPatch = kind !== 'count' ? {}
      : countProjectId && workOrderId ? { workOrderId }
      : draft?.work_order_id ? { workOrderId: null }
      : {};
    return {
      kind, warehouseId,
      ...woPatch,
      ...(kind === 'adjustment' || hasDifference ? { reason: reason.trim() } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
      ...(kind === 'count' && (externalRef.trim() || draft?.external_ref) ? { externalRef: externalRef.trim() } : {}),
      lines: out,
    };
  }

  async function submit(post: boolean) {
    const input = validate();
    if (!input) { focusFirstInvalid(); return; } // the message is at the field; nothing is sent
    setSubmitError(null);
    try {
      let id = draft?.id;
      if (id) {
        await m.saveDraft.mutateAsync({ id, input });
        if (post) await m.post.mutateAsync({ id, revision: draft ? draft.revision + 1 : undefined });   // the revision this save made
      } else {
        id = await m.create.mutateAsync({ input, post, clientRequestId: requestId.current });
        requestId.current = crypto.randomUUID();
      }
      // #3140: the signed copy goes up once the document exists; a failed upload must not undo the saved count.
      if (signedCopy && id && currentOrgId) {
        try { await stockSiteWorkRepository.files.upload(currentOrgId, id, signedCopy, null); } catch { toast(t('count.signedCopyFailed'), '', 'error'); }
      }
      toast(t(post ? 'form.posted' : 'count.saved'), t(`kinds.${kind}`), 'success');
      // A count is done when posted or when its difference waits for the approver.
      if (kind === 'count' && (post || hasDifference)) safeTrack(() => trackJobDone('STO-4', 'CF-SK-6'));
      setSaved(true);
      navigate(`/stock/documents/${id}`);
    } catch (err) {
      setSubmitError(err);
    }
  }

  function fillFromOnHand() {
    const rows = (onHand.data ?? []).filter((r) => r.warehouseId === warehouseId && Number(r.qtyOnHand) > 0);
    if (!rows.length) return;
    setConfirmFillOpen(true);
  }

  function confirmFillFromOnHand() {
    const rows = (onHand.data ?? []).filter((r) => r.warehouseId === warehouseId && Number(r.qtyOnHand) > 0);
    if (!rows.length) {
      setConfirmFillOpen(false);
      return;
    }
    setLines(rows.map((r, i) => blank(i + 1, r.itemId)));
    nextKey.current = rows.length + 1;
    setConfirmFillOpen(false);
  }

  return (
    <div>
      <StockTabs />
      <div className="max-w-5xl">
      {draft && <p className="mb-4 text-control text-muted-foreground">{t('count.editingDraft', 'Editing a saved draft: nothing changes in stock until you post it.')}</p>}
      {draft && draft.created_by !== me && <p className="mb-3 text-sm text-muted-foreground">{t('count.otherAuthorDraft', 'This draft was created by {{name}}. Only its author can save changes.', { name: draft.author?.full_name || t('count.anotherPersonName', 'another person') })}</p>}

      {headerPending && <ListState variant="loading" rows={4} framed frameTestId="stock-header-region" />}
      {!headerPending && headerError && <ListState variant="error" title={t('states.errorTitle')} sub={t('states.errorSub')} retryLabel={t('actions.retry')} onRetry={retryHeader} />}
      {!headerPending && !headerError && usable.length === 0 && <ListState variant="empty" icon="folder" title={t('form.noWarehouse.title')} sub={t('form.noWarehouse.sub')} />}
      {(headerPending || headerError || usable.length === 0) && <FormCardTitle>{heading}</FormCardTitle>}
      {(headerPending || headerError || usable.length === 0) && <FormBar
        submitLabel={t(kind === 'count' ? 'count.post' : 'count.saveDraft')} cancelLabel={t('actions.cancel')}
        onCancel={() => guardLeave(() => navigate('/stock/documents'))} onSubmit={() => {}} disabled
        reason={viewOnly ? t('form.viewOnly') : headerPending ? t('form.bar.loadDetails') : headerError ? t('form.bar.retryDetails') : t('form.noWarehouse.sub')}
      />}
      {!headerPending && !headerError && usable.length > 0 && (
        <form data-testid="stock-count-form" onSubmit={(e) => { e.preventDefault(); if (canAuthor && linesSettled && (kind !== 'count' || (canTryCountPost && !countMissingReason))) void submit(kind === 'count'); }} noValidate className="space-y-4">
      <div className="rounded-card border border-border bg-surface-canvas"><div className="space-y-6 p-4 sm:p-6">
      <FormCardTitle>{heading}</FormCardTitle>
          {viewOnly && <p className="text-sm text-muted-foreground">{t('form.viewOnly')}</p>}
          <div data-testid="stock-count-header">
          <FormSection legend={t('form.sections.where')}>
            <FormGrid>
              <WarehouseField label={t('form.warehouse')} required value={warehouseId} onChange={handleWarehouseChange}
                warehouses={usable} placeholder={t('form.warehousePlaceholder')} error={errors.warehouse} />
              {kind === 'count' && countProjectId && (
                <Combobox searchSurface="work-order-picker" module="stock"
                  id="stock-count-work-order"
                  label={t('count.workOrder')}
                  value={workOrderId || null}
                  selectedOption={workOrderOptions.find((o) => o.value === workOrderId) ?? null}
                  loadOptions={loadWorkOrders}
                  statusOverride={projectWorkOrders.isLoading ? 'loading' : projectWorkOrders.isError ? 'error' : undefined}
                  onRetry={() => void projectWorkOrders.refetch()}
                  onChange={(v) => setWorkOrderId(v || '')}
                  clearable
                  onClear={() => setWorkOrderId('')}
                  placeholder={t('count.workOrderPlaceholder')}
                  searchPlaceholder={t('count.workOrderSearch')}
                  noun={t('count.workOrderNoun')}
                  nounPlural={t('count.workOrderNounPlural')}
                  emptyMessage={t('count.workOrderEmpty')}
                  helper={t('count.workOrderHelp')}
                  disabled={viewOnly}
                />
              )}
            </FormGrid>
          </FormSection>
          </div>

          <Card data-testid="count-sheet">
            <CardHead level={2} className="flex-nowrap" subline={sheetSummary}
              actions={kind === 'count' && linesSettled && warehouseId && onHand.data ? (
                <Button type="button" variant="outline" size="sm" aria-label={t('count.fill')} onClick={fillFromOnHand}>
                  <span className="max-md:hidden">{t('count.fill')}</span>
                  <span aria-hidden className="md:hidden">{t('count.fillShort', 'Fill from stock')}</span>
                </Button>
              ) : undefined}>
              {t(kind === 'count' ? 'count.sections.sheet' : 'form.sections.lines')}
            </CardHead>
            <CardPad flush data-testid="stock-lines-region">
            {linesPending && <div ref={sheet.ref} className="px-4 pb-4"><StockLinesLoading reserve={reserveFor(sheet.grid, { kind, hasWarehouse: !!warehouseId, draftLines: draft ? lines.length : undefined, inDirectionLines: lines.filter((l) => l.direction === 'in').length })} /></div>}
            {!linesPending && linesError && <div className="px-4 pb-4"><ListState variant="error" title={t('states.errorTitle')} sub={t('states.errorSub')} retryLabel={t('actions.retry')} onRetry={retryLines} /></div>}
            {linesSettled && (<>
            {warehouseId && onHand.isError && (
              <div className="px-4 pb-3"><ListState variant="error" title={t('count.onHandFailed')} sub={t('states.errorSub')} retryLabel={t('actions.retry')} onRetry={() => void onHand.refetch()} /></div>
            )}
            <SheetLines layout={sheet} columns={sheetColumns} cardColumns={SHEET_CARD_COLUMNS}
              heads={[
                { label: '#' },
                { label: t('form.item') },
                { label: t('count.inSystem', 'In system'), numeric: true },
                { label: t(kind === 'count' ? 'count.counted' : 'form.quantity'), numeric: true },
                { label: t(kind === 'count' ? 'count.variance' : 'count.direction'), numeric: kind === 'count' },
                { label: canSeeCost ? t('form.unitCost') : t('count.unitCostEnterOnly', 'Unit cost (enter only)'), numeric: true },
                { label: '' },
              ]}>
              {lines.map((l, idx) => {
                const n = lines.length > 1 ? ` ${idx + 1}` : '';
                const sys = systemOf(l.itemId);
                const unit = l.itemId ? itemById.get(l.itemId) : undefined;
                return (
                  <CountLineCard
                    key={l.key}
                    line={l}
                    number={n}
                    index={idx + 1}
                    kind={kind}
                    canSeeCost={canSeeCost}
                    currency={currency}
                    showRemove={lines.length > 1}
                    grid={sheet.grid}
                    system={sys}
                    variance={variances[idx]}
                    unitCode={unit ? unitCodeById.get(unit.unit_id) ?? '' : ''}
                    itemError={errors[`item${l.key}`]}
                    qtyError={errors[`qty${l.key}`]}
                    costError={errors[`cost${l.key}`]}
                    onPatch={setLine}
                    onRemove={removeLine}
                  />
                );
              })}
            </SheetLines>
            <div className="flex flex-wrap items-center gap-3 px-4 py-4">
              <Button type="button" variant="outline" size="sm" onClick={() => setLines((ls) => [...ls, blank(nextKey.current++)])}>
                <Icon name="plus" />
                {t('form.addLine')}
              </Button>
              {!warehouseId && (
                <p className="flex items-center gap-1.5 text-control text-muted-foreground"><Icon name="info" aria-hidden="true" className="size-3.5" />{t('form.receiveBar.pickWarehouse')}</p>
              )}
            </div>
            </>)}
            </CardPad>
          </Card>

          {kind === 'count' && <StatusNotice tone="plain" density="inset" flow role="note" data-testid="stock-count-who-posts">{t('count.whoPosts', { who: posters })}</StatusNotice>}

          {(kind === 'adjustment' || hasDifference) && (
            <TextField label={kind === 'count' ? t('count.reasonForDifference') : t('count.reason')} required value={reason} onChange={setReason} error={errors.reason}
              placeholder={kind === 'count' ? t('count.reasonPlaceholder', 'Why do the counts differ from the book?') : undefined}
              helper={kind === 'count' ? `${t('count.reasonNeeded', { count: differingLines, defaultValue: 'Needed because {{count}} lines differ.' })} ${t('count.reasonHelp')}` : t('count.reasonHelp')} />
          )}

          <FormSection legend={t('form.sections.details')} className="space-y-3.5">
            {kind === 'count' && (
              <FormGrid>
                <TextField label={t('count.externalRef')} helper={t('count.externalRefHelp')} value={externalRef} onChange={setExternalRef} maxLength={80} autoComplete="off" />
                <div data-slot="field" className="flex flex-col gap-2">
                  <label htmlFor="count-signed-copy" className="text-control font-semibold text-foreground">{t('count.signedCopy')}</label>
                  <FileInput id="count-signed-copy" accept="application/pdf,image/png,image/jpeg,image/webp" onChange={(e) => setSignedCopy(e.currentTarget.files?.[0] ?? null)} />
                  <span className="text-control text-muted-foreground">{t('count.signedCopyHelp')}</span>
                </div>
              </FormGrid>
            )}
            <TextArea label={t('form.note')} value={note} onChange={setNote} rows={2} />
          </FormSection>

          <StockError error={submitError} />

          {canAuthor && !selfPostable && !countHasFormatError && countBarReason !== anotherPerson && <p className="text-sm text-muted-foreground">{anotherPerson}</p>}
      </div>
          <FormBar placement="card"
            submitLabel={kind !== 'count' ? t('count.saveDraft') : canAuthor && linesSettled && canTryCountPost && !countMissingReason ? t('count.postCount', { count: lines.length }) : t('count.post')}
            cancelLabel={t('actions.cancel')}
            onCancel={() => guardLeave(() => navigate('/stock/documents'))}
            disabled={!canAuthor || !linesSettled || (kind === 'count' ? (!canTryCountPost || Boolean(countMissingReason)) : !warehouseId)}
            loading={busy}
            reason={countBarReason}
            extraActions={canAuthor && kind === 'count' ? <Button type="button" variant="outline" disabled={!linesSettled || busy} onClick={() => void submit(false)}>{t('count.saveDraft')}</Button> : undefined}
          />
      </div>
        </form>
      )}
      <UnsavedChangesDialog
        open={pendingLeave !== null}
        onDiscard={() => { const pending = pendingLeave; setPendingLeave(null); pending?.leave(); }}
        onKeepEditing={() => { const pending = pendingLeave; setPendingLeave(null); pending?.stay(); }}
      />
      <ConfirmDialog
        open={confirmFillOpen}
        tone="destructive"
        title={t('count.fillConfirm.title', 'Replace the count lines?')}
        description={t('count.fillConfirm.description', 'All current lines and entered counts will be replaced by the positive stock-on-hand items.')}
        confirmLabel={t('count.fillConfirm.confirm', 'Replace lines')}
        onConfirm={confirmFillFromOnHand}
        onCancel={() => setConfirmFillOpen(false)}
      />
      </div>
    </div>
  );
};

export default StockCount;
