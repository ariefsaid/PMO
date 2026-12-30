import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { budgetCategoryLabel } from '@/src/lib/i18n/budgetCategoryLabel';
import { formatCurrency, formatCurrencyCents, formatMoneyInputValue, parseMoneyInputAtScale } from '@/src/lib/format';
import { NumberField } from '@/src/components/blocks/fields/NumberField';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { Button } from '@/src/components/blocks/ActionButton';
import { focusAfterRow, focusWrongInRow, handleInlineRowKeys } from '@/src/components/blocks/form/inlineRow';
import type { BudgetLineItemRow, NewLineItem, BudgetVersionMode } from '@/src/lib/db/budgets';
import { Constants, type Enums } from '@/src/lib/supabase/database.types';

import { DataTable, type Column } from '@/src/components/templates/table';
import BudgetStarterRows, { type BudgetStarter } from './BudgetStarterRows';
const BUDGET_CATEGORIES = Constants.public.Enums.budget_category;

// ---------------------------------------------------------------------------
// Line-item editor (for Draft versions)
// ---------------------------------------------------------------------------
interface LineItemEditorProps {
  lineItems: BudgetLineItemRow[];
  /** The parent budget version's currency (the record's own — every line item shares it). */
  currency: string;
  onCreateLineItem: (item: NewLineItem) => Promise<unknown>;
  /** Stages a destructive confirm at the page level — does not delete on click. */
  onDeleteLineItem: (id: string) => void;
  /** Routine inline update (OD-UX-1: single-click + toast, no confirm). */
  onUpdateLineItem: (id: string, patch: Partial<Pick<BudgetLineItemRow, 'category' | 'description' | 'budgeted_amount' | 'fiscal_year'>>) => Promise<unknown>;
  onSaveSuccess: () => void;
  onOpenBuffersChange: (open: boolean) => void;
  onDirtyChange: (dirty: boolean) => void;
  /** B-0.7: isPending flags from the parent mutation (createLineItem / updateLineItem).
   *  Disables Save while a write is in-flight — prevents double-submit duplication. */
  createIsPending?: boolean;
  updateIsPending?: boolean;
  /** B-0.6: called when a line-item write fails so the page-level toast fires. */
  onSaveError?: (err: unknown) => void;
  fiscalYearNames?: string[] | null;
  /** #1472 FR-001/FR-002: a whole-project Draft's source lines carry NO fiscal year — the yearly
   *  timing is one distribution decision, not a per-line phase. Defaults to the historic per_year. */
  budgetMode?: BudgetVersionMode;
  /** #2426: a whole-project draft without a line starts with one row for each category. */
  starter?: BudgetStarter;
}

/** One DataTable row of the editor: an existing line, or the single in-progress new line. */
type EditorRow = { kind: 'item'; li: BudgetLineItemRow } | { kind: 'new' };

/** Per-row inline edit state: `null` = reading, `string` = that row's id is open. */
type EditingId = string | null;
type EditDraft = { category: Enums<'budget_category'>; description: string; amount: string; fiscalYear: string; amountError: string | null; fiscalYearError: string | null };

/** The inline-input class shared by every editor field. Hoisted (#2104) so the memoised column
 *  definitions close over a constant. */
const FIELD_CLS =
  'h-8 rounded-md border border-border bg-background px-2.5 text-sm outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

const BudgetLineItemEditor: React.FC<LineItemEditorProps> = ({
  lineItems,
  currency,
  onCreateLineItem,
  onDeleteLineItem,
  onUpdateLineItem,
  onSaveSuccess,
  onOpenBuffersChange,
  onDirtyChange,
  createIsPending = false,
  updateIsPending = false,
  onSaveError,
  fiscalYearNames = null,
  budgetMode = 'per_year',
  starter,
}) => {
  const { t } = useTranslation('finance');
  const wholeProject = budgetMode === 'whole_project';
  const [adding, setAdding] = useState(false);
  const [newCategory, setNewCategory] = useState<Enums<'budget_category'>>('Labor');
  const [newDesc, setNewDesc] = useState('');
  const [newAmount, setNewAmount] = useState('');
  const [newAmountError, setNewAmountError] = useState<string | null>(null);
  const [newFiscalYearError, setNewFiscalYearError] = useState<string | null>(null);
  // Fiscal-year names come from the read-only Draft precheck when ERPNext is reachable. Keep this as
  // text input because customer calendars use their own names; the live list is suggestions, not a select.
  const [newFiscalYear, setNewFiscalYear] = useState('');

  // Inline edit state
  const [editDrafts, setEditDrafts] = useState<Record<string, EditDraft>>({});
  const [editingId, setEditingId] = useState<EditingId>(null);
  const [editCategory, setEditCategory] = useState<Enums<'budget_category'>>('Labor');
  const [editDesc, setEditDesc] = useState('');
  const [editAmount, setEditAmount] = useState('');
  const [editFiscalYear, setEditFiscalYear] = useState('');
  const [editAmountError, setEditAmountError] = useState<string | null>(null);
  const [editFiscalYearError, setEditFiscalYearError] = useState<string | null>(null);
  const [discardBuffer, setDiscardBuffer] = useState<'new' | 'edit' | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  /** Set at once, before `isPending` comes back from the parent, so a second Enter cannot save the row again (#2081). */
  const saving = useRef({ new: false, edit: false });
  /** The button that opened the row closed last: the focus goes back to it. */
  const openerSelector = useRef('[data-add-line]');
  const findOpener = () => rootRef.current?.querySelector<HTMLElement>(openerSelector.current) ?? null;
  const focusFirstWrong = useCallback((row: 'new' | 'edit') => focusWrongInRow(() => rootRef.current, row), []);
  const [starterInput, setStarterInput] = useState(false);
  const onStarterInput = starter?.onInputChange;
  const reportStarterInput = useCallback((input: boolean) => { setStarterInput(input); onStarterInput?.(input); }, [onStarterInput]);
  const starterOffered = Boolean(starter && starter.canCreate && starter.canEdit && wholeProject && lineItems.length === 0);
  const starterShown = starterInput || (starterOffered && !adding);
  const hasOpenBuffers = starterInput || adding || editingId !== null || Object.keys(editDrafts).length > 0;
  useEffect(() => { onOpenBuffersChange(hasOpenBuffers); }, [hasOpenBuffers, onOpenBuffersChange]);
  useEffect(() => () => onOpenBuffersChange(false), [onOpenBuffersChange]);
  const isEditDraftDirty = (id: string, draft: EditDraft) => {
    const line = lineItems.find((item) => item.id === id);
    return Boolean(line && (
      draft.category !== line.category ||
      draft.description !== (line.description ?? '') ||
      draft.amount !== formatMoneyInputValue(Number(line.budgeted_amount)) ||
      draft.fiscalYear !== (line.fiscal_year ?? '')
    ));
  };
  const activeEditDirty = editingId ? isEditDraftDirty(editingId, {
    category: editCategory, description: editDesc, amount: editAmount, fiscalYear: editFiscalYear,
    amountError: editAmountError, fiscalYearError: editFiscalYearError,
  }) : false;
  const hasDirtyBuffers = (adding && (newCategory !== 'Labor' || newDesc !== '' || newAmount !== '' || newFiscalYear !== '')) ||
    starterInput || activeEditDirty || Object.entries(editDrafts).some(([id, draft]) => isEditDraftDirty(id, draft));
  useEffect(() => { onDirtyChange(hasDirtyBuffers); }, [hasDirtyBuffers, onDirtyChange]);
  /** The years this project's own lines already name — suggestions, never a constraint. */
  const knownFiscalYears = useMemo(
    () => [...new Set([
      ...lineItems.map((li) => li.fiscal_year).filter((y): y is string => !!y),
      ...(fiscalYearNames ?? []),
    ])].sort(),
    [lineItems, fiscalYearNames],
  );

  const validateFiscalYear = useCallback((value: string): boolean => {
    const fiscalYear = value.trim();
    if (!fiscalYear) return true;
    // ERPNext's exact names are authoritative when available. During an outage, reject obviously
    // numeric typos like "202" while preserving arbitrary client labels until the next live check.
    return fiscalYearNames === null
      ? !/^\d+$/.test(fiscalYear) || /^\d{4}$/.test(fiscalYear)
      : fiscalYearNames.includes(fiscalYear);
  }, [fiscalYearNames]);

  const openEdit = useCallback((li: BudgetLineItemRow) => {
    if (editingId) {
      setEditDrafts((drafts) => ({ ...drafts, [editingId]: { category: editCategory, description: editDesc, amount: editAmount, fiscalYear: editFiscalYear, amountError: editAmountError, fiscalYearError: editFiscalYearError } }));
    }
    const draft = editDrafts[li.id];
    setEditingId(li.id);
    setEditCategory(draft?.category ?? li.category as Enums<'budget_category'>);
    setEditDesc(draft?.description ?? li.description ?? '');
    setEditAmount(draft?.amount ?? formatMoneyInputValue(Number(li.budgeted_amount)));
    setEditFiscalYear(draft?.fiscalYear ?? li.fiscal_year ?? '');
    setEditAmountError(draft?.amountError ?? null);
    setEditFiscalYearError(draft?.fiscalYearError ?? null);
  }, [editAmount, editAmountError, editCategory, editDesc, editDrafts, editFiscalYear, editFiscalYearError, editingId]);

  const closeEdit = useCallback(() => {
    if (editingId) setEditDrafts((drafts) => {
      const next = { ...drafts };
      delete next[editingId];
      return next;
    });
    setEditingId(null);
    setEditAmountError(null);
    setEditFiscalYearError(null);
    openerSelector.current = `[data-edit-line="${editingId}"]`;
    focusAfterRow(findOpener);
  }, [editingId]);
  const resetNewLine = useCallback(() => {
    setAdding(false);
    setNewCategory('Labor');
    setNewDesc('');
    setNewAmount('');
    setNewFiscalYear('');
    setNewFiscalYearError(null);
    setNewAmountError(null);
    openerSelector.current = '[data-add-line]';
    focusAfterRow(findOpener);
  }, []);
  const requestCloseNew = useCallback(() => {
    if (newCategory !== 'Labor' || newDesc !== '' || newAmount !== '' || newFiscalYear !== '') setDiscardBuffer('new');
    else resetNewLine();
  }, [newAmount, newCategory, newDesc, newFiscalYear, resetNewLine]);
  const requestCloseEdit = useCallback(() => {
    if (activeEditDirty) setDiscardBuffer('edit');
    else closeEdit();
  }, [activeEditDirty, closeEdit]);

  const validate = useCallback((fiscalYear: string, amount: string) => {
    if (!validateFiscalYear(fiscalYear)) return { fiscalYearError: t('finance:budgetActivation.invalidFiscalYearName', 'Choose a fiscal year from ERPNext, or leave it blank.'), amountError: null, amount: null };
    const parsed = parseMoneyInputAtScale(amount, 2);
    if (parsed === null) return { fiscalYearError: null, amountError: 'Enter a valid amount with no more than 2 decimal places', amount: null };
    if (parsed <= 0) return { fiscalYearError: null, amountError: t('financeCopy.amountMustBeGreaterThanZero', 'Amount must be greater than 0'), amount: null };
    return { fiscalYearError: null, amountError: null, amount: parsed };
  }, [t, validateFiscalYear]);

  const handleSaveEdit = useCallback(async (li: BudgetLineItemRow) => {
    const validation = validate(editFiscalYear, editAmount);
    setEditFiscalYearError(validation.fiscalYearError);
    setEditAmountError(validation.amountError);
    const parsed = validation.amount;
    if (parsed === null) { focusFirstWrong('edit'); return; }
    if (saving.current.edit) return;
    saving.current.edit = true;
    // B-0.6: wrap in try/catch → surface failure via onSaveError (no silent no-op).
    try {
      await onUpdateLineItem(li.id, {
        category: editCategory,
        description: editDesc || null,
        budgeted_amount: parsed,
        // An emptied field UN-phases the line (NULL), which is a real, deliberate state — never ''.
        // ⚠ #1472: a whole-project line has no year at all — the patch omits the column entirely
        // (the 0576 trigger refuses a non-null year on a whole_project version).
        ...(wholeProject ? {} : { fiscal_year: editFiscalYear.trim() || null }),
      });
      closeEdit();
      onSaveSuccess();
    } catch (err) {
      onSaveError?.(err);
    } finally {
      saving.current.edit = false;
    }
  }, [closeEdit, editAmount, editCategory, editDesc, editFiscalYear, focusFirstWrong, onSaveError, onSaveSuccess, onUpdateLineItem, validate, wholeProject]);

  const handleAdd = useCallback(async () => {
    const validation = validate(newFiscalYear, newAmount);
    setNewFiscalYearError(validation.fiscalYearError);
    setNewAmountError(validation.amountError);
    const amount = validation.amount;
    if (!newCategory || amount === null) { focusFirstWrong('new'); return; }
    if (saving.current.new) return;
    saving.current.new = true;
    // B-0.6: wrap in try/catch → surface failure via onSaveError (no silent no-op).
    try {
      await onCreateLineItem({
        category: newCategory,
        description: newDesc || null,
        budgeted_amount: amount,
        // #1472: a whole-project line is created with fiscal_year null (matching #1473's DAL
        // default); a per-year line keeps the entered year, blank = un-phased.
        fiscal_year: wholeProject ? null : (newFiscalYear.trim() || null),
      });
      setAdding(false);
      setNewDesc('');
      setNewAmount('');
      setNewAmountError(null);
      setNewFiscalYearError(null);
      setNewFiscalYear('');
      openerSelector.current = '[data-add-line]';
      focusAfterRow(findOpener);
    } catch (err) {
      onSaveError?.(err);
    } finally {
      saving.current.new = false;
    }
  }, [focusFirstWrong, newAmount, newCategory, newDesc, newFiscalYear, onCreateLineItem, onSaveError, validate, wholeProject]);

  const total = useMemo(
    () => lineItems.reduce((sum, li) => sum + Number(li.budgeted_amount), 0),
    [lineItems],
  );
  const rows = useMemo<EditorRow[]>(() => [
    ...lineItems.map((li): EditorRow => ({ kind: 'item', li })),
    ...(adding ? [{ kind: 'new' } as EditorRow] : []),
  ], [adding, lineItems]);

  const fiscalYearDatalist = useMemo(() => (
    // ⚑ A datalist, not a <select>: the valid values are the CLIENT's own ERPNext Fiscal
    // Year names, which this write path cannot read (FR-BFY-022). The years the project
    // already uses are offered; a year it is only now moving into stays typeable.
    <datalist id="budget-fiscal-year-options">
      {knownFiscalYears.map((y) => (
        <option key={y} value={y} />
      ))}
    </datalist>
  ), [knownFiscalYears]);

  const categorySelect = useCallback((props: { id?: string; label: string; value: Enums<'budget_category'>; onChange: (v: Enums<'budget_category'>) => void; autoFocus?: boolean; disabled?: boolean }) => (
    <select
      id={props.id}
      aria-label={props.label}
      value={props.value}
      onChange={(e) => props.onChange(e.target.value as Enums<'budget_category'>)}
      className={`${FIELD_CLS} max-w-full`}
      autoFocus={props.autoFocus}
      disabled={props.disabled}
    >
      {BUDGET_CATEGORIES.map((c) => (
        <option key={c} value={c}>
          {budgetCategoryLabel(c, t)}
        </option>
      ))}
    </select>
  ), [t]);

  // #2104: the column definitions are rebuilt only when the state they close over changes. Every
  // keystroke in a field re-rendered the editor, and the fresh `columns` array made DataTable's row
  // memo repaint a list that had not changed.
  const allColumns: Column<EditorRow>[] = useMemo(() => [
    {
      key: 'category',
      header: t('financeCopy.category', "Category"),
      kind: 'text',
      size: 170,
      cell: (row) => {
        if (row.kind === 'new') {
          return categorySelect({ label: t('financeCopy.lineItemCategory', "Line item category"), value: newCategory, onChange: setNewCategory, disabled: createIsPending });
        }
        const li = row.li;
        return editingId === li.id
          ? categorySelect({ id: `edit-category-${li.id}`, label: t('financeCopy.category', "Category"), value: editCategory, onChange: setEditCategory, autoFocus: true, disabled: updateIsPending })
          : budgetCategoryLabel(li.category as Enums<'budget_category'>, t);
      },
    },
    {
      key: 'description',
      header: t('financeCopy.description', "Description"),
      kind: 'meta',
      size: 260,
      cell: (row) => {
        if (row.kind === 'new') {
          return (
            <input
              type="text"
              aria-label={t('financeCopy.lineItemDescription', "Line item description")}
              placeholder={t('financeCopy.description', "Description")}
              value={newDesc}
              disabled={createIsPending}
              onChange={(e) => setNewDesc(e.target.value)}
              className={`${FIELD_CLS} w-full`}
            />
          );
        }
        const li = row.li;
        return editingId === li.id ? (
          <input
            type="text"
            aria-label={t('financeCopy.description', "Description")}
            placeholder={t('financeCopy.description', "Description")}
            value={editDesc}
            disabled={updateIsPending}
            onChange={(e) => setEditDesc(e.target.value)}
            className={`${FIELD_CLS} w-full`}
          />
        ) : (
          <span className="text-muted-foreground">{li.description ?? '—'}</span>
        );
      },
    },
    // ⚑ FR-BFY-060: which fiscal year this line belongs to. A multi-fiscal-year project cannot
    // reach ERPNext at all until every line names one (the gate refuses an un-phased line
    // rather than inventing a split), so the column is not an advanced option — it is the
    // control that makes the capability reachable.
    {
      key: 'fiscal_year',
      header: t('financeCopy.fiscalYear', "Fiscal year"),
      kind: 'text',
      size: 150,
      cell: (row) => {
        if (row.kind === 'new') {
          return (
            <>
              <input
                type="text"
                aria-label={t('financeCopy.lineItemFiscalYear', "Line item fiscal year")}
                placeholder={t('financeCopy.unPhased', "Un-phased")}
                list="budget-fiscal-year-options"
                value={newFiscalYear}
                disabled={createIsPending}
                aria-invalid={newFiscalYearError ? true : undefined}
                aria-describedby={newFiscalYearError ? 'new-fy-err' : undefined}
                onChange={(e) => {
                  setNewFiscalYear(e.target.value);
                  setNewFiscalYearError(null);
                }}
                className={`${FIELD_CLS} w-32`}
              />
              {newFiscalYearError && <p id="new-fy-err" role="alert" className="text-sm text-destructive-text">{newFiscalYearError}</p>}
              {fiscalYearDatalist}
            </>
          );
        }
        const li = row.li;
        // ⚑ An un-phased line SAYS SO. A blank cell would read as "we forgot"; un-phased is a
        // real, deliberate state with a consequence (a multi-fiscal-year project cannot push
        // until it is resolved), so it is stated rather than left empty.
        return editingId === li.id ? (
          <>
            <label htmlFor={`edit-fy-${li.id}`} className="sr-only">
              {t('financeCopy.fiscalYear', "Fiscal year")}</label>
            <input
              id={`edit-fy-${li.id}`}
              type="text"
              aria-label={t('financeCopy.fiscalYear', "Fiscal year")}
              placeholder={t('financeCopy.unPhased', "Un-phased")}
              list="budget-fiscal-year-options"
              value={editFiscalYear}
              disabled={updateIsPending}
              aria-invalid={editFiscalYearError ? true : undefined}
              aria-describedby={editFiscalYearError ? `edit-fy-${li.id}-err` : undefined}
              onChange={(e) => {
                setEditFiscalYear(e.target.value);
                setEditFiscalYearError(null);
              }}
              className={`${FIELD_CLS} w-32`}
            />
            {editFiscalYearError && <p id={`edit-fy-${li.id}-err`} role="alert" className="text-sm text-destructive-text">{editFiscalYearError}</p>}
            {fiscalYearDatalist}
          </>
        ) : (
          <span className="text-muted-foreground">
            {li.fiscal_year ?? <span className="italic">{t('financeCopy.unPhased', "Un-phased")}</span>}
          </span>
        );
      },
    },
    {
      key: 'amount',
      header: t('financeCopy.budgeted', "Budgeted"),
      kind: 'money',
      align: 'num',
      size: 184,
      cell: (row) => {
        if (row.kind === 'new') {
          return (
            <NumberField
              label={t('financeCopy.lineItemAmount', "Line item amount")}
              hideLabel
              placeholder={t('financeCopy.amount', "Amount")}
              value={newAmount}
              disabled={createIsPending}
              onChange={(value) => {
                setNewAmount(value);
                setNewAmountError(null);
              }}
              error={newAmountError ?? undefined}
              localeAware
              className="w-28"
            />
          );
        }
        const li = row.li;
        return editingId === li.id ? (
          <div className="flex flex-col items-end gap-0.5">
            {/* NumberField owns the (visually hidden) label — a second <label> here doubled
                the accessible name to "Amount Amount". */}
            <NumberField
              id={`edit-amount-${li.id}`}
              label={t('financeCopy.amount', "Amount")}
              hideLabel
              value={editAmount}
              disabled={updateIsPending}
              onChange={(value) => {
                setEditAmount(value);
                setEditAmountError(null);
              }}
              error={editAmountError ?? undefined}
              localeAware
              className="w-28"
            />
          </div>
        ) : (
          <span className="font-medium">{formatCurrency(Number(li.budgeted_amount), currency)}</span>
        );
      },
    },
    {
      key: 'actions',
      header: <span className="sr-only">{t('table.actions', 'Actions')}</span>,
      kind: 'actions',
      align: 'num',
      size: 230,
      minSize: 230,
      maxSize: 230,
      cell: (row) => {
        if (row.kind === 'new') {
          return (
            <div className="space-x-1">
              {/* B-0.7: loading/disabled while createIsPending — prevents double-submit. */}
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void handleAdd()}
                className="text-primary-text"
                loading={createIsPending}
                disabled={createIsPending}
              >
                {t('financeCopy.save', "Save")}</Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={requestCloseNew}
                disabled={createIsPending}
              >
                {t('financeCopy.cancel', "Cancel")}</Button>
            </div>
          );
        }
        const li = row.li;
        const deleteLabel = t('financeCopy.deleteBudgetLineItemNamed', 'Delete line item {{category}}', { category: budgetCategoryLabel(li.category, t) });
        return editingId === li.id ? (
          <div className="space-x-1">
            {/* B-0.7: loading/disabled while updateIsPending — prevents double-submit. */}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void handleSaveEdit(li)}
              className="text-primary-text"
              aria-label={t('financeCopy.save', "Save")}
              loading={updateIsPending}
              disabled={updateIsPending}
            >
              {t('financeCopy.save', "Save")}</Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={requestCloseEdit}
              aria-label={t('financeCopy.cancel', "Cancel")}
              disabled={updateIsPending}
            >
              {t('financeCopy.cancel', "Cancel")}</Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onDeleteLineItem(li.id)}
              className="text-destructive-text hover:bg-destructive/10"
              aria-label={deleteLabel}
              disabled={updateIsPending}
            >
              {t('financeCopy.delete', "Delete")}</Button>
          </div>
        ) : (
          <div className="space-x-1">
            <Button
              variant="ghost"
              size="sm"
              data-edit-line={li.id}
              onClick={() => openEdit(li)}
              disabled={updateIsPending && editingId !== null}
              className="text-primary-text hover:bg-primary/10"
              aria-label={t('financeCopy.editBudgetLineItemNamed', 'Edit line item {{category}}', { category: budgetCategoryLabel(li.category, t) })}
            >
              {t('financeCopy.edit', "Edit")}</Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onDeleteLineItem(li.id)}
              className="text-destructive-text hover:bg-destructive/10"
              aria-label={deleteLabel}
            >
              {t('financeCopy.delete', "Delete")}</Button>
          </div>
        );
      },
    },
  ], [
    categorySelect, createIsPending, currency, editAmount, editAmountError, editCategory,
    editDesc, editFiscalYear, editFiscalYearError, editingId, fiscalYearDatalist, handleAdd,
    handleSaveEdit, newAmount, newAmountError, newCategory, newDesc, newFiscalYear,
    newFiscalYearError, onDeleteLineItem, openEdit, requestCloseEdit, requestCloseNew, t, updateIsPending,
  ]);

  // #1472 FR-001: a whole-project source editor has NO fiscal-year control — the column, its
  // input and its per-line validation belong to the per-year mode only.
  const columns = useMemo<Column<EditorRow>[]>(
    () => (wholeProject ? allColumns.filter((column) => column.key !== 'fiscal_year') : allColumns).map((column) => ({
      ...column,
      // #2081: names the open row on each of its cells, so Enter and Esc know which row they act on.
      cell: (row: EditorRow) => {
        const open = row.kind === 'new' ? 'new' : row.li.id === editingId ? 'edit' : null;
        return open ? <div className="contents" data-line-row={open}>{column.cell(row)}</div> : column.cell(row);
      },
    })),
    [allColumns, editingId, wholeProject],
  );
  const handleRowKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => handleInlineRowKeys(event, {
    busy: (row) => (row === 'new' ? createIsPending || saving.current.new : updateIsPending || saving.current.edit),
    onSave: (row) => {
      const li = lineItems.find((item) => item.id === editingId);
      if (row === 'new') void handleAdd();
      else if (li) void handleSaveEdit(li);
    },
    onCancel: (row) => { if (row === 'new') requestCloseNew(); else requestCloseEdit(); },
  });

  // The starter rows carry the total while they are shown.
  const table = (
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(row) => (row.kind === 'new' ? '__new__' : row.li.id)}
        tableId="budget-line-items-editor"
        accessibleName={t('financeCopy.lineItemsSection', 'Line items')}
        className="rounded-none border-0 bg-transparent"
        totals={starterShown ? undefined : [{
          key: 'total',
          label: t('financeCopy.total', "Total"),
          values: {
            amount: <span data-testid="budget-edit-total" className="font-bold">{formatCurrencyCents(total, currency)}</span>,
          },
        }]}
      />
  );
  const addControl = !adding && (
        <Button
          variant="ghost"
          size="sm"
          data-add-line
          onClick={() => {
            setNewAmountError(null);
            setAdding(true);
          }}
          className="mt-2 text-primary-text"
        >
          {t('financeCopy.addBudgetLineItem', "+ Add line item")}</Button>
  );
  const tableBelowStarter = starterShown && lineItems.length === 0;

  return (
    <div ref={rootRef} onKeyDown={handleRowKeyDown} className="relative mt-4">
      {wholeProject && (
        <p data-testid="budget-whole-project-editor-hint" className="mb-2 text-sm text-muted-foreground">
          {t('financeCopy.wholeProjectEditorHint', 'Whole-project budget: enter each category total once — no fiscal year per line.')}
        </p>
      )}
      {!tableBelowStarter && table}
      {starter ? (
        <BudgetStarterRows
          key={`${starter.targetId}:${starter.generation}`}
          projectId={starter.projectId}
          targetId={starter.targetId}
          selectedId={starter.selectedId}
          isDraft={starter.isDraft}
          canCreate={starter.canCreate}
          canEdit={starter.canEdit}
          onInputChange={reportStarterInput}
          offered={starterOffered}
          adding={adding}
          lineCount={lineItems.length}
          savedTotal={total}
          currency={currency}
        >
          {tableBelowStarter && adding && table}
          {addControl}
        </BudgetStarterRows>
      ) : addControl}
      <ConfirmDialog
        open={discardBuffer !== null}
        tone="default"
        title={t('common:entityForm.discardTitle', 'Discard your changes?')}
        description={t('common:entityForm.discardBody', 'This form has unsaved changes. Discarding will lose them.')}
        confirmLabel={t('common:entityForm.discard', 'Discard')}
        cancelLabel={t('common:entityForm.keepEditing', 'Keep editing')}
        onConfirm={() => {
          const pending = discardBuffer;
          setDiscardBuffer(null);
          if (pending === 'new') resetNewLine();
          if (pending === 'edit') closeEdit();
        }}
        onCancel={() => setDiscardBuffer(null)}
        restoreFocusFallback={findOpener}
      />
    </div>
  );
};

export default BudgetLineItemEditor;
