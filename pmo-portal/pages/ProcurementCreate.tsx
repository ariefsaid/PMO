import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { useStockItems } from "@/src/hooks/useStock";
import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { AuthContext } from '@/src/auth/AuthContext';
import { FORM_DRAFTS } from '@/src/lib/formDraft/store';
import { useFormDraft } from '@/src/lib/formDraft/useFormDraft';
import { DraftRestoredNotice } from '@/src/components/blocks/form/DraftRestoredNotice';
import { useOptionalRealRole } from '@/src/auth/impersonation';
import { CreateShell } from '@/src/components/templates/CreateShell';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { UnsavedChangesDialog } from '@/src/components/blocks/dialogs';
import { Card, CardHead, CardPad } from '@/src/components/blocks/Card';
import { FormBar, FormGrid } from '@/src/components/blocks/form';
import { focusFirstInvalid } from '@/src/components/blocks/form/focusFirstInvalid';
import { Combobox, SelectField, TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import type { IconName } from '@/src/components/blocks/Icon';
import { CostAttributionFields } from '@/src/components/workOrders/CostAttributionFields';
import { useSoleWorkOrder } from '@/src/hooks/useSoleWorkOrder';
import { NO_ATTRIBUTION, type CostAttribution } from '@/src/lib/repositories/workOrderCosts';
import { useUnsavedChangesGuard } from '@/src/hooks/useUnsavedChangesGuard';
import { usePermission } from '@/src/auth/usePermission';
import { useOrgCurrencyState } from '@/src/hooks/useOrgCurrency';
import { useOrgFxContext } from '@/src/hooks/useOrgFxContext';
import { useProjectOptions, useVendorOptions } from '@/src/hooks/useFkOptions';
import { useCreateProcurementWithItems } from '@/src/hooks/useProcurementCrud';
import type { AtomicProcurementInput, ProcurementItemRow } from '@/src/lib/db/procurementCrud';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { itemsNetTotal } from '@/src/lib/itemsNet';
import { BudgetCategoryHelp } from './procurement/BudgetCategoryHelp';
import { LineItemsSection, type ItemDraft, type LineItemsSectionHandle } from './procurement/LineItemsSection';
import { LinePlanTable } from './procurement/LinePlanTable';
import { EMPTY_PLANNING, type LinePlanningValue } from './procurement/linePlanningValue';
import { ownAttributionByLine, type LineAttributionValue } from './procurement/lineWorkOrderValue';
import { useCostDisciplines } from '@/src/hooks/useWorkOrderCosts';
import { useProjectWorkOrders } from '@/src/hooks/useWorkOrders';
import { AttributionRefusedError, workOrderCostRepository } from '@/src/lib/repositories/workOrderCosts';
import { useRefusalLine } from '@/src/lib/refusals';
import { useLinePlanningEnabled, useLineCategories } from '@/src/hooks/usePurchaseLinePlanning';
import { setProcurementLinePlanning } from '@/src/lib/db/procurementLinePlanning';
import { readOrigin, readRestockLine, resolveFormOrigin } from '@/src/lib/stockRequestPurchase';
import PurchaseTypeFields from '@/src/components/procurement/PurchaseTypeFields';
import { NO_PURCHASE_TYPE, purchaseTypePeriodErrors, type PurchaseTypeValue } from '@/src/components/procurement/purchaseTypeValue';
import { useBudgetCategoryOptions } from './procurement/budgetCategoryOptions';
import type { BudgetCategory } from '@/src/lib/budget/categoryAccountMap';
import { safeTrack, trackJobStarted, trackJobDone } from '@/src/lib/analytics';

type ProcurementHave = 'need' | 'order' | 'invoice' | 'payment';

interface DraftLine {
  id: string;
  name: string;
  quantity: number;
  rate: number | null;
  amount: number | null;
  description: string | null;
  stockItemId?: string | null;
  stock_item_id?: string | null;
}

/** What the device keeps of an unsaved purchase request (#3570). `attemptId` is the id of a save whose answer never came. */
interface PurchaseDraft {
  title: string; projectId: string | null; supplierId: string | null; budgetCategory: string;
  attribution: CostAttribution; attributionTouched: boolean; purchaseType: PurchaseTypeValue; subcontract: boolean;
  lines: DraftLine[]; planning: Record<string, LinePlanningValue>; lineWorkOrders: Record<string, LineAttributionValue>;
  entryRow: ItemDraft; attemptId: string | null;
}
const EMPTY_ENTRY_ROW: ItemDraft = { name: '', quantity: '', rate: '' };
const isPurchaseDraft = (d: unknown): d is PurchaseDraft => {
  const x = d as Partial<PurchaseDraft> | null;
  return !!x && typeof x.title === 'string' && typeof x.budgetCategory === 'string' && !!x.attribution && !!x.purchaseType && !!x.planning && !!x.lineWorkOrders
    && typeof x.entryRow?.name === 'string' && typeof x.entryRow.quantity === 'string' && typeof x.entryRow.rate === 'string'
    && Array.isArray(x.lines) && x.lines.every((l) => !!l && typeof l.id === 'string' && typeof l.name === 'string' && typeof l.quantity === 'number');
};

interface IntakeChoice {
  value: ProcurementHave | 'accounting';
  icon: IconName;
  title: string;
  description: string;
}

const HAVE_VALUES: ProcurementHave[] = ['need', 'order', 'invoice', 'payment'];
const RECORD_KIND: Record<Exclude<ProcurementHave, 'need'>, 'po' | 'invoice' | 'payment'> = {
  order: 'po',
  invoice: 'invoice',
  payment: 'payment',
};

function isDefinitiveRefusal(code: unknown): boolean {
  return typeof code === 'string' && code !== '23505' && /^(22|23|42|P0)[0-9A-Z]{3}$/.test(code);
}

function parseHave(value: string | null): ProcurementHave | null {
  return HAVE_VALUES.includes(value as ProcurementHave) ? value as ProcurementHave : null;
}

function ProcurementIntake({
  choices,
  onChoose,
  lockedChoice = null,
}: {
  choices: IntakeChoice[];
  onChoose: (choice: IntakeChoice['value']) => void;
  lockedChoice?: ProcurementHave | null;
}) {
  const { t } = useTranslation('procurementCreate');

  return (
    <section aria-labelledby="procurement-create-question">
      <h1 id="procurement-create-question" className="text-page font-bold tracking-[-0.02em]">
        {t('question', 'What do you have?')}
      </h1>
      {lockedChoice && (
        <p role="status" className="mt-4 text-control text-muted-foreground">
          {t('continueAttempt', 'The save may have completed. Continue with the same choice to retry.')}
        </p>
      )}
      <div className="mt-6 divide-y divide-border">
        {choices.map((choice) => (
          <button
            key={choice.value}
            type="button"
            disabled={lockedChoice !== null && choice.value !== lockedChoice}
            onClick={() => onChoose(choice.value)}
            className="group flex min-h-[68px] w-full items-center gap-3 py-3 text-left transition-colors hover:bg-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Icon name={choice.icon} className="size-5 shrink-0 text-muted-foreground group-hover:text-foreground" />
            <span className="min-w-0 flex-1">
              <span className="block text-control font-medium text-foreground">{choice.title}</span>
              <span className="mt-0.5 block text-control text-muted-foreground">{choice.description}</span>
            </span>
            <Icon name="chev" className="size-4 shrink-0 text-muted-foreground" />
          </button>
        ))}
      </div>
    </section>
  );
}

export default function ProcurementCreate() {
  const { t } = useTranslation('procurementCreate');
  const budgetCategoryOptions = useBudgetCategoryOptions();
  const location = useLocation();
  const navigate = useNavigate();
  const may = usePermission();
  const realRole = useOptionalRealRole();
  const { toast } = useToast();
  const create = useCreateProcurementWithItems();
  const orgCurrencyState = useOrgCurrencyState();
  const currencyKnown = orgCurrencyState.isResolved;
  const orgCurrency = orgCurrencyState.currency;
  const params = new URLSearchParams(location.search);
  const [projectId] = useState(() => params.get('project'));
  // Recording an existing order, supplier invoice or payment is for roles that may capture those documents;
  // everyone else raises a plain request.
  const canCaptureDocuments = may('create', 'procDoc');
  const [haveChoice, setHave] = useState<ProcurementHave | null>(() => parseHave(params.get('have')));
  // B3: a role that can only raise a need has one choice, so it starts straight on that form.
  const have: ProcurementHave | null = canCaptureDocuments ? haveChoice : 'need';
  // Until a type is chosen the screen is the choice list, which shows none of the form's pickers: their lists start with the form.
  const formOpen = have !== null;
  const needFormOpen = have === 'need';
  const orgFxContext = useOrgFxContext(needFormOpen);
  const projectQuery = useProjectOptions({ enabled: formOpen });
  const supplierQuery = useVendorOptions({ enabled: formOpen });
  const { data: projects = [] } = projectQuery;
  const { data: suppliers = [] } = supplierQuery;
  // The page the request was started from (explicit `from`); a pre-filled line when started from Stock.
  const [origin] = useState(() => resolveFormOrigin(location.search));
  const [restock] = useState(() => readRestockLine(location.search));
  const [initialTitle] = useState(() => (restock ? params.get('title') ?? '' : ''));
  // A known average unit value pre-fills the line; unknown leaves the price empty, as a typed line starts.
  // PM-4 start: the form opens (once per mount). PUR-8 starts with it when the stock route pre-filled a restock line.
  useEffect(() => {
    if (!formOpen) return;
    safeTrack(() => {
      trackJobStarted('PM-4');
      if (restock !== null) trackJobStarted('PUR-8');
    });
  }, [formOpen, restock]);
  const restockPriced = restock !== null && restock.rate !== null;
  const initialLineCount = restockPriced ? 1 : 0;
  const [title, setTitle] = useState(initialTitle);
  const [selectedProject, setSelectedProject] = useState<string | null>(projectId);
  // Where the cost goes, asked here at the request. Starts on the project's only open work order when it has just one.
  const [attribution, setAttribution] = useState<CostAttribution>(NO_ATTRIBUTION);
  const attributionTouched = useRef(false);
  const soleWorkOrder = useSoleWorkOrder(needFormOpen ? selectedProject : null);
  useEffect(() => {
    if (attributionTouched.current) return;
    setAttribution((current) => (current.workOrderId === soleWorkOrder ? current : { ...current, workOrderId: soleWorkOrder }));
  }, [soleWorkOrder]);
  const [supplierId, setSupplierId] = useState<string | null>(null);
  const [budgetCategory, setBudgetCategory] = useState('');
  // #2697: the purchase type and rental period; the fields appear only where the organisation turned purchase types on.
  const [purchaseType, setPurchaseType] = useState<PurchaseTypeValue>(NO_PURCHASE_TYPE);
  const [subcontract, setSubcontract] = useState(false);
  const [periodTouched, setPeriodTouched] = useState(false);
  const { t: tTypes } = useTranslation('purchaseTypes');
  const periodErrors = purchaseTypePeriodErrors(purchaseType, (key, fallback) => tTypes(key, fallback));
  const startingLines = (): DraftLine[] => restock && restock.rate !== null
    ? [{ id: crypto.randomUUID(), name: restock.name, quantity: restock.quantity, rate: restock.rate, amount: itemsNetTotal([{ quantity: restock.quantity, rate: restock.rate }]), description: null }]
    : [];
  const [lines, setLines] = useState<DraftLine[]>(startingLines);
  // A pre-filled unpriced restock row is pending input but is not user-edited until changed.
  const [addRowEdited, setAddRowEdited] = useState(false);
  const addRowDescriptionRef = useRef<HTMLInputElement>(null);
  const lineItemsRef = useRef<LineItemsSectionHandle | null>(null);
  // #2696 — off unless the organisation turned line planning on; then each line may carry a category and a needed-by date.
  const linePlanningOn = useLinePlanningEnabled(needFormOpen);
  const lineCategories = useLineCategories(linePlanningOn);
  const [planning, setPlanning] = useState<Record<string, LinePlanningValue>>({});
  // A work order per line (wo-per-purchase-line): '' = same as the request. A work order belongs to one project, so a project change clears the picks.
  const [lineWorkOrders, setLineWorkOrders] = useState<Record<string, LineAttributionValue>>({});
  const projectWorkOrders = useProjectWorkOrders(needFormOpen ? selectedProject ?? '' : '');
  const woOptions = (projectWorkOrders.data ?? []).map((wo) => ({ id: wo.id, label: wo.wo_number ?? wo.title, cancelled: wo.status === 'Cancelled' }));
  // Disciplines serve the work-order columns, which show when the chosen project has work orders.
  const lineDisciplines = useCostDisciplines(needFormOpen && Boolean(selectedProject) && !projectWorkOrders.isLoading && woOptions.length > 0);
  const stockItems = useStockItems(true, { enabled: needFormOpen });
  const { t: tp } = useTranslation('procurement');
  const refusalLine = useRefusalLine();
  const chooseProject = (next: string | null) => { setSelectedProject(next); if (next !== selectedProject) setLineWorkOrders({}); };
  const [errors, setErrors] = useState<{ title?: string; save?: { headline: string; detail: string }; conflict?: boolean }>({});
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [attempt, setAttempt] = useState<{ input: AtomicProcurementInput; have: ProcurementHave } | null>(null);

  const [pendingLeave, setPendingLeave] = useState<(() => void) | null>(null);
  const saveNeedsAttention = saving || attempt !== null;
  const leaveTitle = saveNeedsAttention ? t('unsaved.title', 'Unsaved procurement') : undefined;
  const leaveDescription = saveNeedsAttention
    ? saving
      ? t('unsaved.saving', 'Saving is in progress. Please wait until it finishes.')
      : t('unsaved.uncertain', 'The save may have completed. Leave this page?')
    : undefined;
  const leaveLabel = saveNeedsAttention ? t('unsaved.leave', 'Leave') : undefined;
  const stayLabel = saveNeedsAttention ? t('unsaved.stay', 'Stay') : undefined;
  const dirty = saving || attempt !== null || (
    (attributionTouched.current && (attribution.workOrderId !== soleWorkOrder || attribution.disciplineId !== null)) ||
    lines.some((line) => Boolean(planning[line.id]?.categoryId || planning[line.id]?.neededBy || lineWorkOrders[line.id]?.workOrderId || lineWorkOrders[line.id]?.disciplineId)) ||
    title !== initialTitle || supplierId !== null || budgetCategory !== '' || purchaseType.id !== '' || subcontract || lines.length > initialLineCount || addRowEdited || selectedProject !== projectId
  );
  const holdLeave = useCallback((leave: () => void) => setPendingLeave(() => leave), []);
  const updateAddRowDirty = useCallback((hasInput: boolean) => {
    setAddRowEdited(hasInput);
  }, []);
  const guardLeave = useUnsavedChangesGuard({ dirty, guardHistory: true, onBlocked: holdLeave });
  // Leaving unsaved returns to where the form was started: the project's procurement tab when the
  // link carried `?project=`, the Procurement list otherwise (an Engineer has no list in the menu).
  const originPath = origin.path;
  const backLabel = origin.kind === 'stock' ? t('backToStock', 'Stock') : origin.kind === 'project' ? t('backToProject', 'project') : t('backToProcurement', 'Procurement');
  const backToProcurement = () => {
    guardLeave(() => {
      if (origin.kind === 'project') safeTrack(() => trackJobDone('ENG-4'));
      navigate(originPath);
    });
  };
  // An unsaved request survives an interruption (#3570). A link that starts the form with a project or a stock item keeps its own copy.
  const [entryRow, setEntryRow] = useState<ItemDraft>(EMPTY_ENTRY_ROW);
  // The entry row owns its text, so a restored or emptied one is a new row.
  const startingRow: Partial<ItemDraft> | undefined = restock && !restockPriced ? { name: restock.name, quantity: String(restock.quantity) } : undefined;
  const [entrySeed, setEntrySeed] = useState({ key: 0, row: startingRow });
  const [keptAttemptId, setKeptAttemptId] = useState<string | null>(null);
  // null puts the form back to what the link started it with: typed input goes, the preselected project or stock item stays (C7).
  const applyDraft = (d: PurchaseDraft | null) => {
    setTitle(d?.title ?? initialTitle);
    setSelectedProject(d ? d.projectId : projectId);
    setSupplierId(d?.supplierId ?? null);
    setBudgetCategory(d?.budgetCategory ?? '');
    attributionTouched.current = d?.attributionTouched ?? false;
    setAttribution(d?.attribution ?? { ...NO_ATTRIBUTION, workOrderId: selectedProject === projectId ? soleWorkOrder : null });
    setPurchaseType(d?.purchaseType ?? NO_PURCHASE_TYPE); setPeriodTouched(false);
    setSubcontract(d?.subcontract ?? false);
    setLines(d?.lines ?? startingLines());
    setPlanning(d?.planning ?? {}); setLineWorkOrders(d?.lineWorkOrders ?? {});
    setAddRowEdited(Boolean(d && (d.entryRow.name || d.entryRow.quantity || d.entryRow.rate)));
    setEntrySeed((seed) => ({ key: seed.key + 1, row: d ? d.entryRow : startingRow }));
    setKeptAttemptId(d?.attemptId ?? null);
    setErrors({});
  };
  const draft = useFormDraft<PurchaseDraft>({
    who: useContext(AuthContext),
    form: [FORM_DRAFTS.purchaseRequest, projectId, restock?.name].filter(Boolean).join('/'),
    enabled: needFormOpen, isDraft: isPurchaseDraft, apply: applyDraft,
    value: dirty ? {
      title, projectId: selectedProject, supplierId, budgetCategory, attribution, attributionTouched: attributionTouched.current, purchaseType, subcontract,
      lines, planning, lineWorkOrders, entryRow, attemptId: attempt?.input.id ?? keptAttemptId,
    } : null,
  });
  const startOver = () => { draft.clear(); applyDraft(null); };
  // Leaving with typed input is a discard: the device copy goes too. An unanswered save keeps it, so a later retry uses the same request.
  const leaveForm = () => {
    if (!saveNeedsAttention) draft.clear();
    const leave = pendingLeave; setPendingLeave(null); leave?.();
  };

  const projectOption = projects.find((option) => option.value === selectedProject) ?? null;

  const choices = useMemo<IntakeChoice[]>(() => {
    const standardChoices: IntakeChoice[] = [
      {
        value: 'need',
        icon: 'plus',
        title: t('choices.need.title', 'A new need'),
        description: t('choices.need.description', 'Raise a purchase request'),
      },
    ];
    if (!canCaptureDocuments) return standardChoices;
    standardChoices.push(
      {
        value: 'order',
        icon: 'cart',
        title: t('choices.order.title', 'An order'),
        description: t('choices.order.description', 'Record an order you already have'),
      },
      {
        value: 'invoice',
        icon: 'invoices',
        title: t('choices.invoice.title', 'A supplier invoice'),
        description: t('choices.invoice.description', 'Track a supplier invoice'),
      },
      {
        value: 'payment',
        icon: 'payments',
        title: t('choices.payment.title', 'A scheduled payment'),
        description: t('choices.payment.description', 'Schedule a supplier payment'),
      },
    );

    if (realRole === 'Admin' || realRole === 'Finance') {
      standardChoices.push({
        value: 'accounting',
        icon: 'file',
        title: t('choices.accounting.title', 'A document already in the accounting system'),
        description: t('choices.accounting.description', 'Find documents outside a procurement'),
      });
    }
    return standardChoices;
  }, [canCaptureDocuments, realRole, t]);

  const makeDraftLine = (line: { name: string; quantity: number; rate: number | null; description?: string; stockItemId?: string | null }): DraftLine => ({
    ...line,
    stock_item_id: line.stockItemId ?? null,
    id: crypto.randomUUID(),
    amount: line.rate === null ? null : itemsNetTotal([{ quantity: line.quantity, rate: line.rate }]),
    description: line.description ?? null,
  });
  const addLine = async (line: { name: string; quantity: number; rate: number | null; description?: string; stockItemId?: string | null }) => {
    const row = makeDraftLine(line);
    setLines((current) => [...current, row]);
    return row;
  };
  const updateLine = async (id: string, patch: { name: string; quantity?: number; rate?: number; description?: string; stockItemId?: string | null }) => {
    setLines((current) => current.map((line) => {
      if (line.id !== id) return line;
      const updated = { ...line, ...patch, ...(patch.stockItemId !== undefined ? { stock_item_id: patch.stockItemId } : {}), quantity: patch.quantity ?? line.quantity, rate: patch.rate ?? line.rate };
      return { ...updated, amount: updated.rate === null ? null : itemsNetTotal([{ quantity: updated.quantity, rate: updated.rate }]) };
    }));
  };
  const removeLine = async (id: string) => setLines((current) => current.filter((line) => line.id !== id));

  const choose = (choice: IntakeChoice['value']) => {
    if (choice === 'accounting') {
      navigate('/procurement?tab=orphans');
      return;
    }
    setHave(choice);
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!have || savingRef.current) return;
    if (!title.trim()) {
      setErrors({ title: t('titleRequired', 'A procurement title is required.') });
      focusFirstInvalid(event.currentTarget);
      return;
    }
    if (have === 'need' && (periodErrors.from || periodErrors.to)) {
      setPeriodTouched(true);
      focusFirstInvalid(event.currentTarget);
      return;
    }
    setErrors({});

    let pendingLine: DraftLine | null = null;
    if (have === 'need') {
      const pendingRow = lineItemsRef.current?.commitPendingRow();
      if (pendingRow?.status === 'invalid') {
        addRowDescriptionRef.current?.focus();
        return;
      }
      if (pendingRow?.status === 'committed') {
        const committedLine = makeDraftLine(pendingRow.input);
        pendingLine = committedLine;
        setLines((current) => [...current, committedLine]);
      }
    }

    savingRef.current = true;
    setSaving(true);

    const input: AtomicProcurementInput = attempt?.input ?? {
      id: keptAttemptId ?? crypto.randomUUID(),
      header: {
        title: title.trim(), projectId: selectedProject, vendorId: supplierId,
        ...(have === 'need' && budgetCategory ? { budgetCategory: budgetCategory as BudgetCategory } : {}),
        ...(have === 'need' && attribution.workOrderId ? { workOrderId: attribution.workOrderId } : {}),
        ...(have === 'need' && attribution.disciplineId ? { disciplineId: attribution.disciplineId } : {}),
        ...(have === 'need' && subcontract ? { isSubcontract: true } : {}),
        ...(have === 'need' && purchaseType.id ? { purchaseTypeId: purchaseType.id, ...(purchaseType.isRental ? { rentalFrom: purchaseType.from, rentalTo: purchaseType.to } : {}) } : {}),
      },
      lines: have === 'need' ? (pendingLine ? [...lines, pendingLine] : lines).map(({ id, name, quantity, rate, description, stockItemId }) => ({ id, name, quantity, rate, description, ...(stockItemId ? { stockItemId } : {}) })) : [],
    };
    const attemptHave = attempt?.have ?? have;
    setAttempt({ input, have: attemptHave });
    try {
      const procurement = await create.mutateAsync(input);
      draft.clear(); // the request now exists on the server
      safeTrack(() => {
        trackJobDone('PM-4');
        if (restock !== null) trackJobDone('PUR-8');
      });
      if (origin.kind === 'stock') safeTrack(() => trackJobDone('ENG-6', 'STO-5', 'CF-SK-5'));
      if (linePlanningOn && attemptHave === 'need') {
        // The draft exists; set category and date per filled line. A failure leaves the request saved and is reported once.
        const filled = input.lines.filter((line) => planning[line.id]?.categoryId || planning[line.id]?.neededBy);
        const results = await Promise.allSettled(filled.map((line) =>
          setProcurementLinePlanning(line.id, planning[line.id].categoryId || null, planning[line.id].neededBy || null)));
        if (results.some((r) => r.status === 'rejected')) {
          toast(t('procurement:linePlanning.saveFailed', 'The category and date could not be saved for some lines. Open the request to set them.'), '', 'warning');
        }
      }
      if (attemptHave === 'need') {
        // The draft exists; put each line that names its own work order on it. A refusal leaves the request saved and is reported once.
        const own = ownAttributionByLine(lineWorkOrders, input.lines.map((line) => line.id));
        if (Object.keys(own).length > 0) {
          try { await workOrderCostRepository.attributeLines(procurement.id, own); }
          catch (err) {
            toast(t('procurement:lineWorkOrders.saveFailed', 'The request is saved, but the work order of some lines was not set.'),
              refusalLine(err instanceof AttributionRefusedError ? err.refusal : err) || t('procurement:lineWorkOrders.saveFailedNext', 'Open the request and set them on the Items tab.'), 'warning');
          }
        }
      }
      if (attemptHave !== 'need') {
        navigate(`/procurement/${procurement.id}/timeline?record=${RECORD_KIND[attemptHave]}`, { replace: true });
      } else {
        navigate(`/procurement/${procurement.id}`, { replace: true });
      }
    } catch (error) {
      const classified = classifyMutationError(error);
      const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
      const conflict = code === '23505';
      const definitive = !attempt && isDefinitiveRefusal(code);
      if (definitive) setAttempt(null);
      const detail = conflict
        ? t('reconcile', 'Open the saved request to reconcile it before retrying.')
        : definitive ? classified.detail : `${classified.detail} ${t('uncertainSave', 'The save may have completed. Check its status before starting a new request; retrying here uses the same request.')}`;
      const saveDetail = code === '42501' && detail === 'Request refused' ? '' : detail;
      setErrors({ save: { headline: classified.headline, detail: saveDetail }, conflict });
      savingRef.current = false;
      setSaving(false);
    }
  };

  if (!may('create', 'procurement')) {
    return <div className="p-6"><h1>{t('denied', 'You do not have permission to create procurements.')}</h1></div>;
  }

  if (!have) {
    return (
      <CreateShell backLabel={backLabel} onBack={backToProcurement}>
        <ProcurementIntake
          choices={choices}
          onChoose={choose}
          lockedChoice={attempt?.have ?? null}
        />
        <UnsavedChangesDialog
          open={pendingLeave !== null}
          title={leaveTitle}
          description={leaveDescription}
          discardDisabled={saving}
          discardLabel={leaveLabel}
          keepEditingLabel={stayLabel}
          onDiscard={leaveForm}
          onKeepEditing={() => setPendingLeave(null)}
        />
      </CreateShell>
    );
  }

  const needForm = have === 'need';
  // The consequence of saving sits on the button: a request saves as a draft, a document goes on to record it.
  const submitLabels: Record<ProcurementHave, string> = {
    need: t('saveLabel.need', 'Save draft'),
    order: t('saveLabel.order', 'Save and record order'),
    invoice: t('saveLabel.invoice', 'Save and record invoice'),
    payment: t('saveLabel.payment', 'Save and record payment'),
  };
  const submitLabel = submitLabels[have];
  const submitBusy = saving || create.isPending;
  const barReason = !title.trim()
    ? t('bar.enterTitle', 'Enter a title first')
    : needForm && purchaseType.isRental && (!purchaseType.from || !purchaseType.to)
      ? t('bar.enterRentalPeriod', 'Enter the rental period first')
      : undefined;
  // A browser ignores Enter while the save button is off (#2081). Send it to the same check, which shows the missing field and moves there.
  const showMissingOnEnter = (event: React.KeyboardEvent<HTMLFormElement>) => {
    const target = event.target as HTMLElement;
    if (event.key !== 'Enter' || !barReason || submitBusy || event.defaultPrevented || event.repeat || event.nativeEvent.isComposing) return;
    // A picker's search box keeps its own Enter.
    if (target.tagName !== 'INPUT' || target.getAttribute('role') === 'combobox' || !event.currentTarget.contains(target)) return;
    event.preventDefault();
    event.currentTarget.requestSubmit();
  };
  const changeType = () => {
    // An uncertain attempt stays intact in the chooser, with its original type locked for retry.
    if (attempt && !saving) {
      setHave(null);
      return;
    }
    if (dirty) {
      guardLeave(() => { applyDraft(null); setHave(null); });
      return;
    }
    setHave(null);
  };
  // Footer Cancel mirrors Change type for capture roles and the list exit for need-only roles.
  const cancelCreate = canCaptureDocuments && !readOrigin(location.search) ? changeType : backToProcurement;

  return (
    <CreateShell
      backLabel={backLabel}
      onBack={backToProcurement}
      title={t('heading', 'New procurement')}
      action={canCaptureDocuments ? <Button type="button" variant="outline" onClick={changeType}>{t('changeType', 'Change type')}</Button> : undefined}
    >
      {needForm && <DraftRestoredNotice restoredAt={draft.restoredAt} onStartOver={startOver} startOverLabel={t('startOver', 'Start over')}
        text={(time) => t('restored', 'Your unsaved request from {{time}} is back.', { time })} />}
      <form id="procurement-create-form" onSubmit={submit} onKeyDown={showMissingOnEnter} noValidate>
        {/* Both panels share the item table's cell inset, so every field, heading and cell starts on one edge. */}
        <Card className="mb-4 md:mb-6">
          <CardHead className="px-[var(--table-cell-inset)]!">{t('details', 'Procurement details')}</CardHead>
          <CardPad className="px-[var(--table-cell-inset)]!">
          {errors.save && (
            <StatusNotice tone="error" subtle role="alert" className="mb-4">
              <p className="font-semibold">{errors.save.headline}</p>
              {errors.save.detail && <p>{errors.save.detail}</p>}
            </StatusNotice>
          )}
            <fieldset disabled={Boolean(attempt) || saving}>
              <FormGrid>
              <TextField
                id="procurement-create-title"
                label={t('titleField', 'Title')}
                required
                value={title}
                onChange={(value) => { setTitle(value); setErrors((current) => ({ ...current, title: undefined })); }}
                error={errors.title}
                fullWidth
              />
              <Combobox searchSurface="project-picker" module="procurement"
                label={t('project', 'Project')}
                noun="project"
                emptyMessage={(query) => query ? undefined : t('references.noProjects', 'No projects available. You can continue without a project or ask an administrator to add one.')}
                placeholder={t('selectProject', 'Select a project…')}
                value={selectedProject}
                selectedOption={projectOption}
                onChange={chooseProject}
                loadOptions={async () => projects}
                disabled={saving || Boolean(attempt) || projectQuery.isPending || projectQuery.isError || projectQuery.data === undefined}
              />
              <Combobox searchSurface="vendor-picker" module="procurement"
                label={t('supplier', 'Supplier')}
                noun="supplier"
                emptyMessage={(query) => query ? undefined : t('references.noSuppliers', 'No suppliers available. A supplier is optional; ask an administrator to add one if needed.')}
                placeholder={t('selectSupplier', 'Optional: select a supplier…')}
                value={supplierId}
                selectedOption={suppliers.find((option) => option.value === supplierId) ?? null}
                onChange={setSupplierId}
                loadOptions={async () => suppliers}
                disabled={saving || Boolean(attempt) || supplierQuery.isPending || supplierQuery.isError || supplierQuery.data === undefined}
              />
              {(projectQuery.isPending || projectQuery.isError || projectQuery.data === undefined) && <div role="status">{projectQuery.isPending ? t('references.loadingProjects', 'Loading projects…') : <>{t('references.projectsError', 'Projects could not be loaded.')} <Button type="button" variant="outline" onClick={() => void projectQuery.refetch()}>{t('references.retryProjects', 'Retry projects')}</Button></>}</div>}
              {(supplierQuery.isPending || supplierQuery.isError || supplierQuery.data === undefined) && <div role="status">{supplierQuery.isPending ? t('references.loadingSuppliers', 'Loading suppliers…') : <>{t('references.suppliersError', 'Suppliers could not be loaded.')} <Button type="button" variant="outline" onClick={() => void supplierQuery.refetch()}>{t('references.retrySuppliers', 'Retry suppliers')}</Button></>}</div>}
              {needForm && (
                <CostAttributionFields idPrefix="procurement-create" projectId={selectedProject} value={attribution}
                  onChange={(next) => { attributionTouched.current = true; setAttribution(next); }} disabled={saving || Boolean(attempt)} />
              )}
              {needForm && (
                <SelectField
                  id="procurement-create-budget-category"
                  label={t('budgetCategory', 'Budget category')}
                  value={budgetCategory}
                  onChange={setBudgetCategory}
                  options={budgetCategoryOptions}
                  helper={<BudgetCategoryHelp />}
                />
              )}
              {needForm && <PurchaseTypeFields value={purchaseType} onChange={setPurchaseType} showErrors={periodTouched} disabled={saving || Boolean(attempt)} />}
              {needForm && <Checkbox checked={subcontract} onChange={setSubcontract} disabled={saving || Boolean(attempt)}
                label={t('subcontract', 'Subcontract work: billed through progress certificates')}>
                {t('subcontract', 'Subcontract work: billed through progress certificates')}
              </Checkbox>}
              </FormGrid>
            </fieldset>
          </CardPad>
        </Card>
        {attempt && errors.save && <Button type="button" variant="outline" onClick={() => guardLeave(() => navigate(`/procurement/${attempt.input.id}`))}>{errors.conflict ? t('openSavedRequest', 'Open saved request') : t('checkSaveStatus', 'Check request status')}</Button>}
        {needForm && (
          <>
          {orgFxContext.isError
            ? <ListState variant="error" title={t('currencyError', "Your organisation's currency could not be loaded.")} onRetry={() => void orgFxContext.refetch()} />
            : !currencyKnown && <p role="status" className="text-sm text-muted-foreground">{t('currencyLoading', 'Loading organisation currency…')}</p>}
          <fieldset disabled={saving || Boolean(attempt)} className="contents">
            <LineItemsSection
              key={entrySeed.key}
              ref={lineItemsRef}
              items={lines as unknown as ProcurementItemRow[]}
              stockItems={(stockItems.data ?? []).map((item) => ({ id: item.id, code: item.code, name: item.name, archived: Boolean(item.archived_at) }))}
              editable
              createFormLayout
              busy={saving || Boolean(attempt)}
              initialDraft={entrySeed.row}
              onAddRowDraftChange={setEntryRow}
              onAdd={addLine}
              onUpdate={updateLine}
              onDelete={removeLine}
              onAddRowInputChange={updateAddRowDirty}
              addRowDescriptionRef={addRowDescriptionRef}
              onError={(error) => { const classified = classifyMutationError(error); toast(classified.headline, classified.detail, 'warning'); }}
              currency={orgCurrency}
              currencyKnown={currencyKnown}
            />
          </fieldset>
          {/* One table plans every line (category, needed by, work order), under the money table. */}
          {(() => {
            const showWorkOrders = have === 'need' && Boolean(selectedProject) && !projectWorkOrders.isLoading && woOptions.length > 0;
            const messages = [
              have === 'need' && !selectedProject && <p key="no-project" data-testid="line-work-orders-empty" className="text-control text-muted-foreground">{tp('lineWorkOrders.noProject', 'Choose a project first: work orders belong to a project, and each line can then be given one.')}</p>,
              have === 'need' && selectedProject && !projectWorkOrders.isLoading && woOptions.length === 0 && <p key="no-wo" data-testid="line-work-orders-empty" className="text-control text-muted-foreground">{tp('linePlan.noWorkOrders', 'No work orders on this project yet, so lines take none. A project manager adds them on the project’s Work orders tab.')}</p>,
              linePlanningOn && (lineCategories.data ?? []).filter((c) => !c.archived_at).length === 0 && <p key="no-cats" data-testid="line-planning-no-categories" className="text-control text-muted-foreground">{tp('linePlanning.noCategoriesHere', 'No categories yet. An Admin adds them under Line planning in Accounting setup.')}</p>,
            ].filter(Boolean);
            if (lines.length === 0 || (!linePlanningOn && !showWorkOrders && messages.length === 0)) return null;
            const requestWo = attribution.workOrderId ? woOptions.find((wo) => wo.id === attribution.workOrderId) : undefined;
            return (
              <Card data-testid="line-plan-section" className="mb-4 md:mt-6">
                <CardHead>{tp('linePlanning.heading', 'Line planning')}</CardHead>
                <LinePlanTable
                  lines={lines}
                  busy={saving || Boolean(attempt)}
                  category={linePlanningOn ? { values: Object.fromEntries(lines.map((l) => [l.id, planning[l.id]?.categoryId ?? ''])), categories: lineCategories.data ?? [], editable: true,
                    onChange: (lineId, categoryId) => setPlanning((current) => ({ ...current, [lineId]: { ...(current[lineId] ?? EMPTY_PLANNING), categoryId } })) } : undefined}
                  neededBy={linePlanningOn ? { values: Object.fromEntries(lines.map((l) => [l.id, planning[l.id]?.neededBy ?? ''])), editable: true,
                    onChange: (lineId, neededBy) => setPlanning((current) => ({ ...current, [lineId]: { ...(current[lineId] ?? EMPTY_PLANNING), neededBy } })) } : undefined}
                  workOrders={showWorkOrders ? {
                    values: lineWorkOrders, options: woOptions, editable: true,
                    requestWorkOrder: attribution.workOrderId ? { id: attribution.workOrderId, label: requestWo?.label ?? '' } : null,
                    disciplines: (lineDisciplines.data ?? []).map((d) => ({ id: d.id, label: d.name })),
                    onChange: (lineId, next) => setLineWorkOrders((current) => ({ ...current, [lineId]: next })),
                  } : undefined}
                />
                {messages.length > 0 && <CardPad className="flex flex-col gap-2">{messages}</CardPad>}
              </Card>
            );
          })()}
          </>
        )}
        {/* The ONE place for the primary action: shared form bar, ghost Cancel left of the primary. */}
        <FormBar
          submitLabel={submitLabel}
          cancelLabel={t('actions.cancel', 'Cancel')}
          onCancel={cancelCreate}
          disabled={Boolean(barReason)}
          loading={submitBusy}
          reason={submitBusy ? undefined : barReason}
        />
      </form>
      <UnsavedChangesDialog
        open={pendingLeave !== null}
        title={leaveTitle}
        description={leaveDescription}
        discardDisabled={saving}
        discardLabel={leaveLabel}
        keepEditingLabel={stayLabel}
        onDiscard={leaveForm}
        onKeepEditing={() => setPendingLeave(null)}
      />
    </CreateShell>
  );
}
