import { focusFirstInvalid } from '@/src/components/blocks/form/focusFirstInvalid';
import { preventImplicitApproval } from '@/src/components/blocks/form/preventImplicitApproval';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { safeTrack, trackJobStarted } from '@/src/lib/analytics';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { NumberField } from '@/src/components/blocks/fields/NumberField';
import { GateNotice } from '@/src/components/blocks/GateNotice';
import { UnsavedChangesDialog } from '@/src/components/blocks/dialogs';
import { FormBar, FormErrorStrip, FormGrid, FormSection } from '@/src/components/blocks/form';
import { Card, CardPad } from '@/src/components/blocks/Card';
import { CreateShell } from '@/src/components/templates/CreateShell';
import { Combobox, SelectField, TextField, type ComboboxOption } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { Figure } from '@/src/components/blocks/figures';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { FileInput } from '@/src/components/blocks/FileInput';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { usePermission } from '@/src/auth/usePermission';
import { useAuth } from '@/src/auth/useAuth';
import { FORM_DRAFTS } from '@/src/lib/formDraft/store';
import { useFormDraft } from '@/src/lib/formDraft/useFormDraft';
import { DraftRestoredNotice } from '@/src/components/blocks/form/DraftRestoredNotice';
import { useExpenseClaimMutations, useExpenseClaims } from '@/src/hooks/useExpenseClaims';
import { useExpenseCapture } from '@/src/hooks/useExpenseCapture';
import { useImprestProcurementLimit, useSetClaimFloat } from '@/src/hooks/useImprest';
import { useOrgCurrencyState } from '@/src/hooks/useOrgCurrency';
import { isPlanException, toCents } from '@/src/lib/imprest/imprestRules';
import { useUnsavedChangesGuard } from '@/src/hooks/useUnsavedChangesGuard';
import { Constants } from '@/src/lib/supabase/database.types';
import { budgetCategoryLabel } from '@/src/lib/i18n/budgetCategoryLabel';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { formatCurrency, parseMoneyInputAtScale } from '@/src/lib/format';
import type { BudgetCategory, ExpenseLineInput, ExpenseType } from '@/src/lib/db/expenseClaims';
import { RECEIPT_INPUT_ACCEPT } from '@/src/lib/db/expenseReceipts';
import { BackBar } from '@/src/components/shell';
import { CostAttributionFields } from '@/src/components/workOrders/CostAttributionFields';
import { useAttributionErrorText } from '@/src/components/workOrders/costAttributionError';
import { AttributionRefusedError, NO_ATTRIBUTION, workOrderCostRepository, type CostAttribution } from '@/src/lib/repositories/workOrderCosts';
import { ExpenseFloatCombobox } from './expenses/ExpenseFloatField';
import { useExpenseFloatSearch } from './expenses/useExpenseFloatSearch';
import { expenseTypeLabel } from './expenses/expenseLabels';
import { ExpensePurchaseField } from './expenses/ExpensePurchaseField';
import { PostingReadinessNote } from './expenses/ExpenseClaimFormModal';
import { useOwnAdvanceOptions } from './expenses/useOwnAdvanceOptions';
import { AdvanceSearchPicker } from './expenses/ExpenseClaimFormWithChoices';
import { AdvanceLoadNotice } from './expenses/AdvanceLoadNotice';
import { ProjectSearchField } from '@/src/components/projects/ProjectSearchField';
import { BudgetCategoryHelp } from './procurement/BudgetCategoryHelp';
import { DateField } from '@/src/components/blocks/fields';

/** The chosen purchase keeps its project, so a later change of the claim's project shows the line that no longer fits. */
type LinePurchaseChoice = { id: string; label: string; projectId: string };
type DraftLine = { date: string; type: string; description: string; amount: string; purchase?: LinePurchaseChoice | null };
const blankLine = (): DraftLine => ({ date: '', type: '', description: '', amount: '' });
const lineStarted = (line: DraftLine) => Boolean(line.date || line.type || line.description || line.amount || line.purchase);
const isPurchaseChoice = (p: LinePurchaseChoice | null | undefined) => p == null || [p.id, p.label, p.projectId].every((v) => typeof v === 'string');
/** The ids of the last save, reused only while the claim still reads the same: a retry after a lost answer is the same claim. */
interface SaveAttempt { claimId: string; lineId: string | null; content: string }
/** What the device keeps of an unsaved claim (#3570). The receipt file is not part of it. */
interface ClaimDraft {
  title: string; titleEdited: boolean; projectId: string; category: string; categoryEdited: boolean; purpose: string;
  advanceId: string; pickedAdvance: ComboboxOption | null; floatId: string; attribution: CostAttribution; lines: DraftLine[]; attempt: SaveAttempt | null;
}
const isClaimDraft = (d: unknown): d is ClaimDraft => {
  const x = d as Partial<ClaimDraft> | null;
  return !!x && [x.title, x.projectId, x.category, x.purpose, x.advanceId, x.floatId].every((v) => typeof v === 'string') && !!x.attribution
    && Array.isArray(x.lines) && x.lines.every((l) => !!l && [l.date, l.type, l.description, l.amount].every((v) => typeof v === 'string') && isPurchaseChoice(l.purchase));
};
// Date · type · description · amount · remove: one small grid inside the 880px form.
const LINE_GRID = 'grid grid-cols-[9rem_11.5rem_minmax(0,1fr)_8.5rem_2.75rem] gap-x-2';

/** One-page, unsaved claim capture. The parent + initial child use the recoverable capture repository. */
const ExpenseClaimNew: React.FC = () => {
  const { t } = useTranslation();
  const attributionError = useAttributionErrorText();
  const navigate = useNavigate();
  const { toast } = useToast();
  const may = usePermission();
  const canCreate = may('create', 'expenseClaim');
  const auth = useAuth();
  const currentUserId = auth.currentUser?.id;
  // Every claim of the caller, not only the newest 200: an older project still gets its category suggestion.
  const { data: ownRecords } = useExpenseClaims({ claimantId: currentUserId, kind: 'claim' }, { every: true });
  const capture = useExpenseCapture();
  const { transition } = useExpenseClaimMutations();
  const isDesktop = useIsDesktop();
  const receiptInput = useRef<HTMLInputElement>(null);
  const saveInFlight = useRef(false);
  useEffect(() => { safeTrack(() => trackJobStarted('ENG-8')); }, []);
  const [title, setTitle] = useState('');
  const [titleEdited, setTitleEdited] = useState(false);
  const [projectId, setProjectId] = useState('');
  const [category, setCategory] = useState('');
  const [categoryEdited, setCategoryEdited] = useState(false);
  const [purpose, setPurpose] = useState('');
  const [advanceId, setAdvanceId] = useState('');
  const [floatId, setFloatId] = useState('');
  const [attribution, setAttribution] = useState<CostAttribution>(NO_ATTRIBUTION);
  // Each advance's float comes from the advance record itself, never from the claim list above.
  const ownAdvances = useOwnAdvanceOptions(null, { withFloat: true });
  const [pickedAdvance, setPickedAdvance] = useState<ComboboxOption | null>(null);
  // An unloaded list is "unknown", never "no advance": a new claim is not saved until it has loaded.
  const advancesNotReady = ownAdvances.isPending || ownAdvances.isError;
  const orgCurrency = useOrgCurrencyState();
  const currency = orgCurrency.currency;
  const setClaimFloat = useSetClaimFloat();
  const floatSearch = useExpenseFloatSearch(projectId, (category || null) as BudgetCategory | null, floatId);
  const procurementLimit = useImprestProcurementLimit().data ?? null;
  const [lines, setLines] = useState<DraftLine[]>([blankLine()]);
  const [receipt, setReceipt] = useState<File | null>(null);
  // Which footer action is in flight: a draft save, or save-then-submit.
  const [saving, setSaving] = useState<'draft' | 'submit' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [blockedLeave, setBlockedLeave] = useState<(() => void) | null>(null);
  const dirty = Boolean(attribution.workOrderId || attribution.disciplineId || title || advanceId || floatId || projectId || category || purpose || receipt || lines.some(lineStarted));
  // An unsaved claim survives an interruption (#3570).
  const [attempt, setAttempt] = useState<SaveAttempt | null>(null);
  const applyDraft = (d: ClaimDraft | null) => {
    setTitle(d?.title ?? ''); setTitleEdited(d?.titleEdited ?? false); setProjectId(d?.projectId ?? '');
    setCategory(d?.category ?? ''); setCategoryEdited(d?.categoryEdited ?? false); setPurpose(d?.purpose ?? '');
    setAdvanceId(d?.advanceId ?? ''); setPickedAdvance(d?.pickedAdvance ?? null); setFloatId(d?.floatId ?? ''); setAttribution(d?.attribution ?? NO_ATTRIBUTION);
    setLines(d?.lines.length ? d.lines : [blankLine()]); setAttempt(d?.attempt ?? null);
    setReceipt(null); setSubmitted(false); setError(null);
  };
  const worthKeeping = Boolean(attribution.workOrderId || attribution.disciplineId || title || advanceId || floatId || projectId || category || purpose || lines.some(lineStarted));
  const draft = useFormDraft<ClaimDraft>({
    who: auth, form: FORM_DRAFTS.expenseClaim, isDraft: isClaimDraft, apply: applyDraft,
    value: worthKeeping ? { title, titleEdited, projectId, category, categoryEdited, purpose, advanceId, pickedAdvance: pickedAdvance && { value: pickedAdvance.value, label: pickedAdvance.label, sub: pickedAdvance.sub }, floatId, attribution, lines, attempt } : null,
  });
  const startOver = () => { draft.clear(); applyDraft(null); if (receiptInput.current) receiptInput.current.value = ''; };
  const guardLeave = useUnsavedChangesGuard({ dirty, guardHistory: true, onBlocked: (leave) => setBlockedLeave(() => leave) });
  const categoryPrecedents = useMemo(() => {
    const newestByProject = new Map<string, { budgetCategory: BudgetCategory; sourceTitle: string }>();
    const ordered = [...(ownRecords?.rows ?? []).filter((row) => row.kind === 'claim')].sort((left, right) =>
      right.created_at.localeCompare(left.created_at) || right.id.localeCompare(left.id),
    );
    for (const row of ordered) {
      if (row.claimant_id !== currentUserId || !row.project_id || !row.budget_category || newestByProject.has(row.project_id)) continue;
      newestByProject.set(row.project_id, { budgetCategory: row.budget_category, sourceTitle: row.title });
    }
    return newestByProject;
  }, [ownRecords?.rows, currentUserId]);
  const categories = [{ value: '', label: t('expenses.form.category.none', 'No category') }, ...Constants.public.Enums.budget_category.map((value) => ({ value, label: budgetCategoryLabel(value, t) }))];
  const lineInputs: ExpenseLineInput[] = lines.filter(lineStarted).map((line) => ({
    expenseDate: line.date, expenseType: line.type as ExpenseType, description: line.description.trim(), amount: parseMoneyInputAtScale(line.amount, 2) ?? 0,
    ...(line.purchase ? { procurementId: line.purchase.id } : {}),
  }));
  const purchaseElsewhere = (line: DraftLine) => Boolean(line.purchase && line.purchase.projectId !== projectId);
  const chosenFloat = floatSearch.selectedFloat;
  const chargedFloatId = floatSearch.eligibleFloatId;
  const unknownCurrency = t('imprest:form.unknownCurrency', 'Unknown');
  // PQ-7: a claim settles only an advance on its own float (or an off-float advance when it is off-float).
  // An advance whose float is unknown is never offered: absent is not off-float.
  const advanceOptions = useMemo(
    () => ownAdvances.options.filter((option) => option.floatId !== undefined && (option.floatId ?? '') === chargedFloatId),
    [ownAdvances.options, chargedFloatId],
  );
  const loadAdvances = useCallback(async () => advanceOptions, [advanceOptions]);
  // Past the list's cap the choices come from a narrowed, paged search over the same advances (AdvanceSearchPicker).
  const totalCents = toCents(lineInputs.reduce((sum, line) => sum + line.amount, 0));
  const floatHint = chosenFloat && totalCents > 0 ? {
    remaining: category && chosenFloat.remaining != null
      ? chosenFloat.currency
        ? formatCurrency(Number(chosenFloat.remaining), chosenFloat.currency)
        : orgCurrency.isResolved ? formatCurrency(Number(chosenFloat.remaining), currency) : unknownCurrency
      : null,
    exception: Boolean(category) && isPlanException(totalCents / 100, chosenFloat.remaining),
    overLimit: procurementLimit !== null && totalCents > toCents(procurementLimit),
  } : null;
  const invalidLine = lineInputs.some((line) => !line.expenseDate || !line.expenseType || !line.description || !(line.amount > 0)) || lines.some(purchaseElsewhere);
  const startedLines = lines.filter(lineStarted);
  const lineMissingReason = startedLines.map((line) => !line.date ? t('expenseClaims:new.bar.date', 'Choose a date on every line.')
    : !line.type ? t('expenseClaims:new.bar.type', 'Choose a type on every line.')
    : !line.description.trim() ? t('expenseClaims:new.bar.description', 'Enter a description on every line.')
    : !line.amount.trim() ? t('expenseClaims:new.bar.amount', 'Enter an amount on every line.')
    : undefined).find(Boolean);

  const busy = saving !== null || advancesNotReady;
  // E07: one docked bottom bar from the first paint. Disable Submit claim only when advances are unsettled or a
  // required field is empty; non-empty invalid amounts keep Submit claim enabled so pressing it shows inline errors.
  const barReason = saving !== null ? undefined
    : ownAdvances.isPending ? t('expenseClaims:new.bar.advancesLoading', 'Waiting for your advances to load.')
    : ownAdvances.isError ? t('expenseClaims:new.bar.advancesFailed', "Advances didn't load. Retry above.")
    : !title.trim() ? t('expenseClaims:new.bar.title', 'Enter a title first.')
    : startedLines.length === 0 ? t('expenseClaims:actions.submitNeedsLine', 'Add a line first')
    : lineMissingReason;

  const save = async (event: React.FormEvent | React.MouseEvent, mode: 'draft' | 'submit' = 'draft') => {
    event.preventDefault();
    if (saveInFlight.current || advancesNotReady) return;
    setSubmitted(true);
    if (!title.trim() || invalidLine) {
      // Every fault here has its own message at its field, so no strip repeats it. The strip is for a failure with no field.
      setError(null);
      focusFirstInvalid();
      return;
    }
    saveInFlight.current = true;
    setError(null); setSaving(mode);
    const header = { kind: 'claim' as const, title: title.trim(), projectId: projectId || null, budgetCategory: (category || null) as BudgetCategory | null, purpose: purpose.trim() || null, advanceId: advanceId || null };
    let createdClaimId: string | null = null;
    const firstLine = lineInputs[0] ?? null;
    const content = JSON.stringify([header, lineInputs]);
    const ids = attempt?.content === content ? attempt : { claimId: crypto.randomUUID(), lineId: firstLine ? crypto.randomUUID() : null, content };
    setAttempt(ids);
    try {
      const claimId = await capture.capture({
        header,
        firstLine,
        additionalLines: firstLine ? lineInputs.slice(1) : lineInputs,
        receiptFile: receipt,
        claimId: ids.claimId,
        lineId: ids.lineId,
        onDraftSaved: draft.clear,
      });
      createdClaimId = claimId;
      if (chargedFloatId) {
        // The capture RPC does not carry the float; link it now. A refusal leaves the saved draft (the same recovery as a later line failure).
        try { await setClaimFloat.mutateAsync({ claimId, floatId: chargedFloatId }); } catch (reason) {
          const { headline, detail } = classifyMutationError(reason);
          toast(t('imprest:form.linkFailed', 'Saved, but not charged to the site cash'), `${headline}: ${detail}`, 'warning');
          navigate(`/expenses/${claimId}`, { replace: true });
          return;
        }
      }
      // #2732: name the work order and discipline once the claim exists (ADR-0104: one write path). A refusal leaves the saved draft.
      try { await workOrderCostRepository.attributeOrRefuse('expense_claim', claimId, attribution); } catch (reason) {
        const refusal = reason instanceof AttributionRefusedError ? reason.refusal : reason;
        const d = attributionError(refusal);
        toast(d.headline, d.detail, 'warning');
        navigate(`/expenses/${claimId}`, { replace: true });
        return;
      }
      if (mode === 'submit') {
        // The same transition the saved claim's Submit button runs; a refusal leaves the saved draft open with the reason.
        try { await transition.mutateAsync({ id: claimId, to: 'Submitted' }); } catch (reason) {
          const { headline, detail } = classifyMutationError(reason);
          toast(t('expenseClaims:new.submitFailed', 'Saved as a draft, not submitted'), `${headline}: ${detail}`, 'warning');
          navigate(`/expenses/${claimId}`, { replace: true });
          return;
        }
        toast(t('expenses.toast.submitted', 'Submitted for approval'), title.trim(), 'success');
        navigate(`/expenses/${claimId}`, { replace: true });
        return;
      }
      toast(t('expenses.toast.created', 'Created'), title.trim(), 'success');
      navigate(`/expenses/${claimId}`, { replace: true });
    } catch (reason) {
      const failure = reason as { claimId?: string; draftSaved?: boolean };
      const savedId = failure.claimId ?? createdClaimId ?? capture.recovery?.claimId;
      const { headline, detail } = classifyMutationError(reason);
      if (savedId && (failure.draftSaved || createdClaimId || capture.recovery?.draftSaved)) {
        createdClaimId = savedId;
        if (receipt) {
          void capture.cleanupUnlinkedAttachment({ beforeConfirmationOnly: true }).catch(() => undefined);
        }
        toast(headline, detail, 'warning');
        navigate(`/expenses/${savedId}`, { replace: true });
      } else setError(`${headline}: ${detail}`);
    } finally {
      if (!createdClaimId) { saveInFlight.current = false; setSaving(null); }
    }
  };

  if (!canCreate) return <><BackBar label={t('expenses.title', 'Expenses')} onBack={() => navigate('/expenses')} /><GateNotice variant="blocked">{t('expenseClaims:new.noPermission', 'You do not have permission to create expense claims.')}</GateNotice></>;

  return <CreateShell title={t('expenses.form.claimTitle', 'New expense claim')} backLabel={t('expenses.title', 'Expenses')} onBack={() => guardLeave(() => navigate('/expenses'))}>
    <FormErrorStrip className="mb-3">{error || undefined}</FormErrorStrip>
    <DraftRestoredNotice restoredAt={draft.restoredAt} onStartOver={startOver} startOverLabel={t('expenseClaims:new.startOver', 'Start over')}
      text={(time) => t('expenseClaims:new.restored', 'Your unsaved claim from {{time}} is back.', { time })} />
    <form className="w-full" onKeyDown={preventImplicitApproval} onSubmit={(event) => { event.preventDefault(); if (!busy && !barReason) void save(event, 'submit'); }} noValidate>
      <Card><CardPad className="space-y-6">
      <PostingReadinessNote />
      <FormSection legend={t('expenses.form.sections.details', 'Details')}>
        <FormGrid>
          <TextField label={t('expenses.form.title.label', 'Title')} required error={submitted && !title.trim() ? t('expenseClaims:new.required', 'Required') : undefined} value={title} onChange={(value) => { setTitle(value); setTitleEdited(true); }} fullWidth />
          <div className="col-span-full grid grid-cols-1 gap-x-4 gap-y-3.5 sm:grid-cols-2">
            <ProjectSearchField label={t('expenses.form.project.label', 'Project')} value={projectId} noneLabel={t('expenses.form.project.none', 'Overhead (no project)')}
              onChange={(value) => {
                if (value === projectId) return;
                setProjectId(value);
                if (floatId) setAdvanceId('');
                setFloatId('');
                if (!categoryEdited) setCategory(categoryPrecedents.get(value)?.budgetCategory ?? '');
              }} />
            <SelectField label={t('expenses.form.category.label', 'Budget category')} value={category} onChange={(value) => { setCategory(value); setCategoryEdited(true); }} options={categories} helper={<BudgetCategoryHelp />} />
          </div>
          {!categoryEdited && categoryPrecedents.get(projectId) && <p className="col-span-full text-control text-muted-foreground" role="note">{t('uxs29.expenseCapture.categorySource', 'Suggested from your most recent same-project claim: {{title}}.', { title: categoryPrecedents.get(projectId)?.sourceTitle })}</p>}
          {projectId && (
            <div className="col-span-full grid grid-cols-1 gap-x-4 gap-y-3.5 sm:grid-cols-2">
              <CostAttributionFields idPrefix="expense-claim" projectId={projectId} value={attribution} onChange={setAttribution} />
            </div>
          )}
          <TextField label={t('expenses.form.purpose.label', 'Purpose')} value={purpose} onChange={setPurpose} fullWidth />
          <ExpenseFloatCombobox
            key={projectId}
            value={floatId}
            onChange={(value) => {
              if (value !== floatId) {
                setFloatId(value);
                setAdvanceId('');
              }
            }}
            className="col-span-full"
            search={floatSearch}
          />
          {floatHint && <div className="col-span-full space-y-1 text-control text-muted-foreground" role="note">
            {floatHint.remaining && <p>{t('imprest:form.remainingHint', 'Remaining this month for this category: {{amount}}.', { amount: floatHint.remaining })}</p>}
            {floatHint.exception && <p>{t('imprest:form.exceptionHint', "This is above this month's plan: it goes to a senior approver as an out-of-plan item.")}</p>}
            {floatHint.overLimit && <p>{t('imprest:form.limitHint', 'Above the procurement limit ({{limit}}): site cash will refuse this. Raise it as a procurement request.', { limit: orgCurrency.isResolved ? formatCurrency(procurementLimit as number, currency) : unknownCurrency })}</p>}
          </div>}
          <AdvanceLoadNotice advances={ownAdvances} />
          {ownAdvances.truncated ? (
            <AdvanceSearchPicker floatId={chargedFloatId} value={advanceId} selected={pickedAdvance}
              onChange={(value, option) => { setAdvanceId(value); setPickedAdvance(option); }} />
          ) : advanceOptions.length > 0 && (
            // A complete list is searched in place (no further read); a cut-off one is searched on the server above.
            <Combobox label={t('expenses.form.advance.label', 'Settle against advance')}
              value={advanceId || null} selectedOption={advanceOptions.find((o) => o.value === advanceId) ?? null} loadOptions={loadAdvances}
              placeholder={t('expenses.form.advance.none', 'No advance')} searchPlaceholder={t('expenseClaims:advances.search', 'Search by advance number')}
              noun={t('expenseClaims:advances.noun', 'advance')} nounPlural={t('expenseClaims:advances.nounPlural', 'advances')}
              clearable onClear={() => setAdvanceId('')} onChange={(value) => setAdvanceId(value)} />
          )}
        </FormGrid>
      </FormSection>
      <FormSection legend={t('expenses.lines.title', 'Lines')}>
        {/* One header row over the line grid on wide screens (each column keeps its required mark); each phone line carries its own labels. */}
        {isDesktop && <div aria-hidden className={`${LINE_GRID} items-end mb-1 text-control font-medium text-foreground`}>
          <span>{t('expenses.lines.date', 'Date')}<span aria-hidden className="ml-0.5 text-destructive">*</span></span>
          <span>{t('expenses.lines.type', 'Type')}<span aria-hidden className="ml-0.5 text-destructive">*</span></span>
          <span>{t('expenses.lines.description', 'Description')}<span aria-hidden className="ml-0.5 text-destructive">*</span></span>
          <span className="text-right">{t('expenses.lines.amount', 'Amount')}<span aria-hidden className="ml-0.5 text-destructive">*</span></span>
          <span />
        </div>}
        {lines.map((line, index) => {
          const amount = parseMoneyInputAtScale(line.amount, 2);
          const setLine = (patch: Partial<DraftLine>) => setLines((rows) => rows.map((row, i) => i === index ? { ...row, ...patch } : row));
          const removeLabel = t('expenseClaims:new.removeLine', 'Remove line {{number}}', { number: index + 1 });
          const dateField = <DateField key="date" label={t('expenses.lines.date', 'Date')} hideLabel={isDesktop} required error={submitted && lineStarted(line) && !line.date ? t('expenseClaims:new.required', 'Required') : undefined} value={line.date} onChange={(value) => setLine({ date: value })} />;
          const typeField = <SelectField key="type" label={t('expenses.lines.type', 'Type')} hideLabel={isDesktop} required error={submitted && lineStarted(line) && !line.type ? t('expenseClaims:new.required', 'Required') : undefined} value={line.type} onChange={(value) => setLine({ type: value })} options={[{ value: '', label: t('uxs29.expenseCapture.expenseTypePlaceholder', 'Choose a type') }, ...Constants.public.Enums.expense_type.map((value) => ({ value, label: expenseTypeLabel(value, t) }))]} />;
          const descriptionField = <TextField key="description" label={t('expenses.lines.description', 'Description')} hideLabel={isDesktop} wrapperClassName={isDesktop ? undefined : 'col-span-2'} required error={submitted && lineStarted(line) && !line.description.trim() ? t('expenseClaims:new.required', 'Required') : undefined} value={line.description} onChange={(value) => { setLine({ description: value }); if (index === 0 && !titleEdited) setTitle(value); }} />;
          const amountFault = submitted && lineStarted(line) && !(amount !== null && amount > 0);
          const amountNode = <NumberField
            key="amount"
            label={t('expenses.lines.amount', 'Amount')}
            hideLabel={isDesktop}
            prefix={orgCurrency.isResolved ? currency : unknownCurrency}
            required
            error={submitted && lineStarted(line) && !(amount !== null && amount > 0)
              ? line.amount.trim()
                ? t('expenseClaims:new.amountInvalid', 'Enter an amount greater than zero.')
                : t('expenseClaims:new.required', 'Required')
              : undefined}
            value={line.amount}
            onChange={(value) => setLine({ amount: value })}
          />;
          // 1440: the amount column is narrow, so its message runs to the left under the line instead of wrapping to three lines.
          const amountField = isDesktop
            ? <div className="relative [&_[id$='-err']]:absolute [&_[id$='-err']]:end-0 [&_[id$='-err']]:top-full [&_[id$='-err']]:mt-1 [&_[id$='-err']]:w-max [&_[id$='-err']]:max-w-[26rem] [&_[id$='-err']]:whitespace-nowrap">{amountNode}</div>
            : amountNode;
          const purchaseField = (projectId || line.purchase) && <ExpensePurchaseField key="purchase" projectId={projectId} value={line.purchase?.id ?? ''} selectedLabel={line.purchase?.label}
            onChange={(id, label) => setLine({ purchase: id ? { id, label, projectId } : null })}
            error={purchaseElsewhere(line) ? t('expenseClaims:purchase.otherProject', 'This purchase belongs to another project. Choose a purchase of this project, or remove it.') : undefined}
            className={isDesktop ? `col-start-2 col-span-3 ${amountFault ? 'mt-8' : 'mt-2'}` : 'col-span-2'} />;
          const removeButton = lines.length > 1
            ? <Button type="button" variant="ghost" size="icon" className="touch-target shrink-0" aria-label={removeLabel} title={removeLabel} onClick={() => setLines((rows) => rows.filter((_, i) => i !== index))}><Icon name="x" aria-hidden /></Button>
            : null;
          return (
            <div key={index} role="group" aria-label={t('expenseClaims:new.lineGroup', 'Expense line {{number}}', { number: index + 1 })}
              className={isDesktop ? `${LINE_GRID} items-start py-1.5${amountFault && !purchaseField ? ' pb-8' : ''}` : 'grid grid-cols-2 gap-x-3 gap-y-3 border-b border-border py-3'}>
              {isDesktop
                ? <>{dateField}{typeField}{descriptionField}{amountField}{removeButton ?? <span />}{purchaseField}</>
                // Phone: Date and Amount share a row; Type gets the full width so a long Bahasa type is never cut.
                : <>{dateField}{amountField}
                  <div className="col-span-2 flex items-end gap-2"><div className="min-w-0 flex-1">{typeField}</div>{removeButton}</div>
                  {descriptionField}{purchaseField}</>}
            </div>
          );
        })}
        <div className={isDesktop ? `${LINE_GRID} mt-2 items-center border-t border-border pt-3` : 'mt-3 flex flex-wrap items-center justify-between gap-3'}>
          <Button type="button" variant="outline" className={isDesktop ? 'col-span-2 justify-self-start' : 'touch-target'} onClick={() => setLines((rows) => [...rows, blankLine()])}><Icon name="plus" aria-hidden />{t('expenses.lines.add', 'Add line')}</Button>
          <span className={isDesktop ? 'text-right text-control font-medium' : 'ml-auto text-control font-medium'}>{t('expenseClaims:new.total', 'Total')}</span>
          <Figure className="text-right text-foreground">{orgCurrency.isResolved ? formatCurrency(totalCents / 100, currency, { precision: 'minor' }) : unknownCurrency}</Figure>
          {isDesktop && <span />}
        </div>
      </FormSection>
      <FormSection legend={t('uxs29.expenseCapture.receipt', 'Receipt (optional)')}>
        {/* The app's attach pattern (as on the saved claim): a labelled hidden chooser behind one Attach button. */}
        <FileInput ref={receiptInput} id="new-expense-receipt" accept={RECEIPT_INPUT_ACCEPT} className="sr-only" tabIndex={-1}
          aria-label={t('uxs29.expenseCapture.receipt', 'Receipt (optional)')}
          onChange={(event) => { const file = event.target.files?.[0] ?? null; setReceipt(file); if (file && !titleEdited && !lines[0]?.description.trim()) setTitle(file.name.replace(/\.[^.]+$/, '')); }} />
        {receipt
          ? <div className="flex min-w-0 items-center gap-2 text-control">
              <Icon name="file" className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0 truncate" title={receipt.name}>{receipt.name}</span>
              <Button type="button" variant="ghost" size="icon" className="touch-target shrink-0"
                aria-label={t('expenses.receipts.remove', 'Remove {{name}}', { name: receipt.name })}
                onClick={() => { setReceipt(null); if (receiptInput.current) receiptInput.current.value = ''; }}><Icon name="x" aria-hidden /></Button>
            </div>
          : <Button type="button" variant="outline" className="touch-target" onClick={() => receiptInput.current?.click()}><Icon name="upload" aria-hidden />{t('expenses.receipts.attach', 'Attach receipt')}</Button>}
      </FormSection>
      </CardPad></Card>
      <FormBar
        submitLabel={t('expenseClaims:new.submit', 'Submit claim')}
        cancelLabel={t('common:entityForm.cancel', 'Cancel')}
        onCancel={() => guardLeave(() => navigate('/expenses'))}
        disabled={busy || Boolean(barReason)}
        loading={saving !== null}
        reason={barReason}
        extraActions={
          <Button type="button" variant="outline" disabled={busy} onClick={(event) => void save(event, 'draft')}>
            {t('expenseClaims:new.saveDraft', 'Save draft')}
          </Button>
        }
      />
    </form>
    <UnsavedChangesDialog open={blockedLeave !== null} onKeepEditing={() => setBlockedLeave(null)} onDiscard={() => { const leave = blockedLeave; setBlockedLeave(null); draft.clear(); leave?.(); }} />
  </CreateShell>;
};
export default ExpenseClaimNew;
