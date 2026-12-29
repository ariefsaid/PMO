import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMoneyInputMask } from '@/src/components/blocks/fields';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { Card, CardHead, CardPad } from '@/src/components/blocks/Card';
import { FieldError } from '@/src/components/blocks/form';
import { Combobox } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useMaySeePrices } from '@/src/hooks/useHidePrices';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import {
  currencySymbol, formatCurrency, formatCurrencyCents, formatMoneyInputValue, moneyInputErrorKind, numberSymbols, parseMoneyInputAtScale,
} from '@/src/lib/format';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import { itemsNetTotal } from '@/src/lib/itemsNet';
import type { ProcurementItemRow } from '@/src/lib/db/procurementCrud';
import type { ComboboxOption } from '@/src/components/blocks/fields';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { Input } from '@/src/components/shadcn/input';
import { matchStockItems, type StockItemOption } from '@/src/lib/stockItemMatch';

import { DataTable, type Column } from '@/src/components/templates/table';
export interface ItemDraft { name: string; description?: string; quantity: string; rate: string; stockItemId?: string | null }
const EMPTY_DRAFT: ItemDraft = { name: '', quantity: '', rate: '' };
function num(v: string): number { return parseMoneyInputAtScale(v, 2) ?? 0; }
function describeFormatError(label: string, locale = getNumberLocale()): string {
  const { decimal, group } = numberSymbols(locale);
  const example = formatMoneyInputValue(1234.56, locale);
  return `${label} must use “${group}” to group thousands and “${decimal}” for decimals — for example ${example}.`;
}
interface LineNumMessages {
  required: (label: string) => string;
  positive: (label: string) => string;
  nonnegative: (label: string) => string;
  format: (label: string) => string;
}
function validateLineNum(raw: string, label: string, messages?: LineNumMessages): string | undefined {
  if (!raw.trim()) return messages?.required(label) ?? `${label} is required.`;
  const n = parseMoneyInputAtScale(raw, 2);
  if (n !== null && n > 0) return undefined;
  if (moneyInputErrorKind(raw, 2) === 'format') return messages?.format(label) ?? describeFormatError(label);
  return messages?.positive(label) ?? `${label} must be greater than 0 with no more than 2 decimal places.`;
}
function parseRate(raw: string): number | null {
  const n = parseMoneyInputAtScale(raw, 2);
  return n !== null && n >= 0 ? n : null;
}
function validateOptionalRate(raw: string, label: string, messages?: LineNumMessages): string | undefined {
  if (!raw.trim() || parseRate(raw) !== null) return undefined;
  if (moneyInputErrorKind(raw, 2) === 'format') return messages?.format(label) ?? describeFormatError(label);
  return messages?.nonnegative(label) ?? `${label} cannot be negative and must have no more than 2 decimal places.`;
}
interface LineItemErrors { name?: string; quantity?: string; rate?: string }
export type PendingRowCommit =
  | { status: 'empty' }
  | { status: 'invalid' }
  | { status: 'committed'; input: { name: string; quantity: number; rate: number | null; description?: string; stockItemId?: string | null } };
export interface LineItemsSectionHandle {
  commitPendingRow(): PendingRowCommit;
}
export interface LineItemsSectionProps {
  items: ProcurementItemRow[];
  editable: boolean;
  /** Create-form presentation keeps its editable row inside the table. */
  createFormLayout?: boolean;
  /** Reports whether the create-form add row contains any typed input to the parent leave guard. */
  onAddRowInputChange?: (hasInput: boolean) => void;
  /** Lets the parent focus the entry row when a form submit is blocked. */
  addRowDescriptionRef?: React.Ref<HTMLInputElement>;
  valuesEditable?: boolean;
  /** Starting values for the create-form entry row (a typed line that is not yet added). */
  initialDraft?: Partial<ItemDraft>;
  onAdd: (input: { name: string; quantity: number; rate: number | null; description?: string; stockItemId?: string | null }) => Promise<unknown>;
  onUpdate: (id: string, patch: { name: string; quantity?: number; rate?: number; description?: string; stockItemId?: string | null }) => Promise<unknown>;
  stockItems?: StockItemOption[];
  erpItems?: { loadOptions: () => Promise<ComboboxOption[]> };
  onDelete: (id: string) => Promise<unknown>;
  onError: (err: unknown) => void;
  busy?: boolean;
  currency: string;
  currencyKnown?: boolean;
}
const CellInput: React.FC<React.ComponentPropsWithRef<'input'> & { numeric?: boolean; createForm?: boolean }> = ({ numeric, createForm, className = '', ...rest }) => (
  <Input {...rest} type="text" inputMode={numeric ? 'decimal' : undefined}
    className={(createForm ? 'max-sm:min-h-11 max-sm:text-base ' : '') + (numeric ? 'tabular text-right ' : '') + className} />
);

const CREATE_ADD_ROW_ID = '__create_line_item__' as const;
type LineTableRow =
  | { id: string; kind: 'item'; item: ProcurementItemRow }
  | { id: typeof CREATE_ADD_ROW_ID; kind: 'add' };

export const LineItemsSection = React.forwardRef<LineItemsSectionHandle, LineItemsSectionProps>(function LineItemsSection({ items, editable, createFormLayout = false, onAddRowInputChange, addRowDescriptionRef, valuesEditable = true, initialDraft, onAdd, onUpdate, onDelete, onError, busy, currency, currencyKnown = true, erpItems, stockItems }, ref) {
  const { t } = useTranslation('procurement');
  const maySeePrices = useMaySeePrices(); // #2699: false only when the server says this person may not see amounts
  const isDesktop = useIsDesktop();
  const [browseStock, setBrowseStock] = useState(false);
  const [draft, setDraft] = useState<ItemDraft>(() => ({ ...EMPTY_DRAFT, ...initialDraft }));
  const draftRef = useRef(draft);
  const [addErrors, setAddErrors] = useState<LineItemErrors>({});
  const [addMutationError, setAddMutationError] = useState<{ headline: string; detail: string } | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<ItemDraft>(EMPTY_DRAFT);
  const [editErrors, setEditErrors] = useState<LineItemErrors>({});
  const [editMutationError, setEditMutationError] = useState<{ headline: string; detail: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProcurementItemRow | null>(null);
  const [deleteMutationError, setDeleteMutationError] = useState<{ headline: string; detail: string } | null>(null);
  const hasAddRowInput = (value: ItemDraft) => value.name.length > 0 || value.quantity.length > 0 || value.rate.length > 0;
  const updateAddDraft = (patch: Partial<ItemDraft>) => {
    const next = { ...draftRef.current, ...patch };
    draftRef.current = next;
    setDraft(next);
    if (createFormLayout) onAddRowInputChange?.(hasAddRowInput(next));
  };
  const updateAddName = (patch: Partial<ItemDraft>) => { updateAddDraft(patch); setAddErrors((p) => ({ ...p, name: undefined })); };
  const updateEditName = (patch: Partial<ItemDraft>) => { setEditDraft((d) => ({ ...d, ...patch })); setEditErrors((p) => ({ ...p, name: undefined })); };
  const sectionRef = useRef<HTMLDivElement>(null);
  const savingEdit = useRef(false);
  // Runs after the render that shows the message. Looks in one row only: the other row can hold its own error.
  const focusFirstWrong = (row: 'add' | 'edit') => window.setTimeout(() => {
    sectionRef.current?.querySelector<HTMLElement>(`[data-line-row="${row}"] [aria-invalid="true"]`)?.focus();
  }, 0);
  const addRateMask = useMoneyInputMask(draft.rate, (rate) => {
    updateAddDraft({ rate });
    setAddErrors((prev) => ({ ...prev, rate: undefined }));
  });
  const editRateMask = useMoneyInputMask(editDraft.rate, (rate) => { setEditDraft((d) => ({ ...d, rate })); setEditErrors((prev) => ({ ...prev, rate: undefined })); });
  const total = itemsNetTotal(items);
  const unknownAmount = t('lineItems.unknownCurrencyAmount', 'Unknown');
  const addRowInTable = createFormLayout && editable;
  useEffect(() => () => {
    if (createFormLayout) onAddRowInputChange?.(false);
  }, [createFormLayout, onAddRowInputChange]);
  const tableRows: LineTableRow[] = [
    ...items.map((item) => ({ id: item.id, kind: 'item' as const, item })),
  ];
  if (addRowInTable) tableRows.push({ id: CREATE_ADD_ROW_ID, kind: 'add' });

  const submitAdd = async () => {
    const pending = draftRef.current;
    if (!hasAddRowInput(pending) && !pending.description) return;
    setAddMutationError(null);
    const nameError = pending.name.trim() ? undefined : t('lineItems.validation.itemRequired', 'Item is required.');
    const quantityError = validateLineNum(pending.quantity, 'Quantity');
    const rateError = maySeePrices ? validateOptionalRate(pending.rate, 'Unit price') : undefined;
    const rate = maySeePrices ? parseRate(pending.rate) : null;
    if (nameError || quantityError || rateError || (maySeePrices && pending.rate.trim() !== '' && rate === null)) { setAddErrors({ name: nameError, quantity: quantityError, rate: rateError }); focusFirstWrong('add'); return; }
    setAddErrors({});
    // The parent owns the new row once its add begins. Clearing the event-time mirror here
    // prevents a same-tick Save from committing the same row a second time.
    draftRef.current = EMPTY_DRAFT;
    try {
      const addResult = onAdd({ name: pending.name.trim(), quantity: num(pending.quantity), rate, ...(erpItems ? { description: pending.description?.trim() ?? '' } : {}), ...(pending.stockItemId ? { stockItemId: pending.stockItemId } : {}) });
      // The create form adds locally: once onAdd starts, that typed line belongs to saved form
      // state. Clear the parent's pending-input flag now; the row itself clears after the promise.
      if (createFormLayout) onAddRowInputChange?.(false);
      await addResult;
      setDraft(EMPTY_DRAFT);
      if (createFormLayout) onAddRowInputChange?.(false);
    } catch (err) {
      draftRef.current = pending;
      if (createFormLayout) onAddRowInputChange?.(hasAddRowInput(pending));
      setAddMutationError(classifyMutationError(err, undefined, { suppressCapture: true }));
      onError(err);
    }
  };

  const commitPendingRow = (): PendingRowCommit => {
    const pending = draftRef.current;
    if (pending.name === '' && pending.quantity === '' && pending.rate === '' && (pending.description ?? '') === '') return { status: 'empty' };
    setAddMutationError(null);
    const pendingMessages: LineNumMessages = {
      required: (label) => t('lineItems.validation.required', '{{label}} is required.', { label }),
      positive: (label) => t('lineItems.validation.positive', '{{label}} must be greater than 0 with no more than 2 decimal places.', { label }),
      nonnegative: (label) => t('lineItems.validation.nonnegative', '{{label}} cannot be negative and must have no more than 2 decimal places.', { label }),
      format: (label) => {
        const { decimal, group } = numberSymbols(getNumberLocale());
        const example = formatMoneyInputValue(1234.56, getNumberLocale());
        return t('lineItems.validation.format', '{{label}} must use “{{group}}” to group thousands and “{{decimal}}” for decimals — for example {{example}}.', { label, group, decimal, example });
      },
    };
    const nameError = pending.name.trim() ? undefined : t('lineItems.validation.itemRequired', 'Item is required.');
    const quantityError = validateLineNum(pending.quantity, t('lineItems.validation.quantityLabel', 'Quantity'), pendingMessages);
    const rateError = maySeePrices ? validateOptionalRate(pending.rate, t('lineItems.validation.unitPriceLabel', 'Unit price'), pendingMessages) : undefined;
    const rate = parseRate(pending.rate);
    if (nameError || quantityError || rateError || (maySeePrices && pending.rate.trim() !== '' && rate === null)) {
      setAddErrors({ name: nameError, quantity: quantityError, rate: rateError });
      focusFirstWrong('add');
      return { status: 'invalid' };
    }
    setAddErrors({});
    draftRef.current = EMPTY_DRAFT;
    setDraft(EMPTY_DRAFT);
    if (createFormLayout) onAddRowInputChange?.(false);
    return {
      status: 'committed',
      input: { name: pending.name.trim(), quantity: num(pending.quantity), rate: maySeePrices ? rate : null, ...(erpItems ? { description: pending.description?.trim() ?? '' } : {}), ...(pending.stockItemId ? { stockItemId: pending.stockItemId } : {}) },
    };
  };
  useImperativeHandle(ref, () => ({ commitPendingRow }));
  const draftQuantity = parseMoneyInputAtScale(draft.quantity, 2);
  const draftRate = parseRate(draft.rate);
  const pendingRowComplete = Boolean(draft.name.trim()) && draftQuantity !== null && draftQuantity > 0 && (maySeePrices ? (draft.rate.trim() === '' || draftRate !== null) : true);
  const pendingRowHasInput = hasAddRowInput(draft) || Boolean(draft.description);
  const addLineAmount = pendingRowComplete
    ? itemsNetTotal([{ quantity: draftQuantity, rate: draftRate }])
    : null;
  const estimatedTotal = createFormLayout && pendingRowHasInput
    ? pendingRowComplete
      ? itemsNetTotal([...items, { quantity: draftQuantity, rate: draftRate }])
      : null
    : total;
  const addLineAmountLabel = addLineAmount === null
    ? '—'
    : currencyKnown
      // Cents only when the line has them; a whole amount reads like the rows and the total below it.
      ? Number.isInteger(addLineAmount) ? formatCurrency(addLineAmount, currency) : formatCurrencyCents(addLineAmount, currency)
      : unknownAmount;
  const cancelAdd = () => {
    // Empty also while an add is running: that line already belongs to the parent.
    if (!hasAddRowInput(draftRef.current) && !draftRef.current.description) return;
    draftRef.current = EMPTY_DRAFT;
    setDraft(EMPTY_DRAFT);
    setAddErrors({});
    setAddMutationError(null);
    setBrowseStock(false);
    if (createFormLayout) onAddRowInputChange?.(false);
  };
  const closeEdit = (id: string) => {
    setEditingId(null);
    setEditMutationError(null);
    // The focused field leaves the page with the edit row, so the keyboard goes back to the row's Edit button.
    window.setTimeout(() => {
      if (document.activeElement === document.body) sectionRef.current?.querySelector<HTMLElement>(`[data-edit-line="${id}"]`)?.focus();
    }, 0);
  };
  // Enter saves and Esc cancels in both rows. This is not a nested form: the create page is already a form around this section.
  const handleRowKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Enter' && event.key !== 'Escape') return;
    // A pop-up list of the item search is outside the row in the page, so its own Enter and Esc stay with it.
    const target = event.target as HTMLElement;
    const row = target.closest<HTMLElement>('[data-line-row]')?.dataset.lineRow;
    if (!row || event.nativeEvent.isComposing) return;
    if (event.key === 'Enter' && target.tagName !== 'INPUT') return; // a button keeps its own Enter
    event.preventDefault();
    if (busy || savingEdit.current || event.repeat) return;
    if (row === 'add') { if (event.key === 'Enter') void submitAdd(); else cancelAdd(); }
    else if (editingId) { if (event.key === 'Enter') void submitEdit(editingId); else closeEdit(editingId); }
  };
  const startEdit = (it: ProcurementItemRow) => {
    setEditingId(it.id);
    setEditDraft({ name: it.name, description: it.description ?? '', quantity: formatMoneyInputValue(Number(it.quantity)), rate: maySeePrices ? formatMoneyInputValue(Number(it.rate)) : '', stockItemId: it.stock_item_id ?? null });
    setEditErrors({});
    setEditMutationError(null);
  };
  const submitEdit = async (id: string) => {
    if (savingEdit.current) return;
    setEditMutationError(null);
    const nameError = editDraft.name.trim() ? undefined : t('lineItems.validation.itemRequired', 'Item is required.');
    const quantityError = valuesEditable ? validateLineNum(editDraft.quantity, 'Quantity') : undefined;
    // #2788: with prices hidden the stored price is unknown here, so an empty price box keeps it (nothing is sent back).
    const keepHiddenRate = !maySeePrices && editDraft.rate.trim() === '';
    const rateError = valuesEditable && !keepHiddenRate ? validateLineNum(editDraft.rate, 'Unit price') : undefined;
    const rate = valuesEditable && !keepHiddenRate ? parseRate(editDraft.rate) : null;
    if (nameError || quantityError || rateError || (valuesEditable && !keepHiddenRate && rate === null)) { setEditErrors({ name: nameError, quantity: quantityError, rate: rateError }); focusFirstWrong('edit'); return; }
    setEditErrors({});
    savingEdit.current = true;
    try {
      await onUpdate(id, { name: editDraft.name.trim(), ...(valuesEditable && (rate !== null || keepHiddenRate) ? { quantity: num(editDraft.quantity), ...(rate !== null ? { rate } : {}) } : {}), ...(erpItems ? { description: editDraft.description?.trim() ?? '' } : {}), ...(stockItems ? { stockItemId: editDraft.stockItemId ?? null } : {}) });
      closeEdit(id);
    } catch (err) {
      setEditMutationError(classifyMutationError(err, undefined, { suppressCapture: true }));
      onError(err);
    } finally {
      savingEdit.current = false;
    }
  };
  const confirmDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteMutationError(null);
    try { await onDelete(target.id); setDeleteTarget(null); }
    catch (err) {
      setDeleteMutationError(classifyMutationError(err, undefined, { suppressCapture: true }));
      onError(err);
    }
  };

  const standardPicker = (value: ItemDraft, update: (patch: Partial<ItemDraft>) => void, label: string, error?: string, inputRef?: React.Ref<HTMLInputElement>, createForm = false) => {
    const selected = stockItems?.find((item) => item.id === value.stockItemId);
    const suggestions = stockItems && !selected && (value.name.trim() || browseStock) ? matchStockItems(stockItems, value.name) : [];
    return <div className="space-y-1">
      <CellInput createForm={createForm} ref={inputRef} aria-label={label} aria-invalid={error ? true : undefined} value={value.name}
        onChange={(e) => update({ name: e.target.value, stockItemId: null })} />
      {stockItems && !selected && <Button type="button" size="sm" variant="ghost" aria-expanded={browseStock} onClick={() => setBrowseStock((open) => !open)}>{t('lineItems.showStandardItems', 'Browse standard items')}</Button>}
      {selected && <div className="flex items-center gap-2"><span>{selected.code}</span><Button type="button" size="sm" variant="ghost" aria-label={t('lineItems.clearStandardItem', 'Clear standard item link')} onClick={() => update({ stockItemId: null })}>×</Button></div>}
      {suggestions.length > 0 && <div role="listbox" aria-label={t('lineItems.standardItemsList', 'Standard item suggestions')} className="rounded border border-border bg-background">
        {suggestions.map((item) => <button type="button" role="option" aria-selected={false} key={item.id} className="block w-full px-2 py-1 text-left hover:bg-muted" onClick={() => { update({ name: item.name, stockItemId: item.id }); setBrowseStock(false); }}>{item.name} <span className="text-muted-foreground">{item.code}</span></button>)}
      </div>}
    </div>;
  };

  const columns: Column<LineTableRow>[] = [
    {
      key: 'description', header: erpItems ? t('lineItems.itemDescription', 'Item / description') : t('lineItems.description', 'Description'), kind: 'primary', size: createFormLayout ? 240 : 320, minSize: 200,
      cell: (row) => {
        if (row.kind === 'add') return <div className="space-y-1" data-add-cell data-line-row="add">
          <span className={isDesktop ? 'sr-only' : 'block text-control font-medium text-foreground'}>{t('lineItems.addRowLabel', 'New line')}</span>
          {standardPicker(draft, updateAddName, t('lineItems.newItemDescription', 'New item description'), addErrors.name, addRowDescriptionRef, true)}
          <FieldError>{addErrors.name}</FieldError>
        </div>;
        const it = row.item;
        if (editable && editingId === it.id) return erpItems ? <div className="space-y-2" data-line-row="edit">
          <Combobox searchSurface="erp-item-picker" module="procurement" label={t('lineItems.erpItem', 'ERP item')} value={editDraft.name || null} selectedOption={editDraft.name ? { value: editDraft.name, label: editDraft.name } : null} onChange={(name) => updateEditName({ name })} loadOptions={erpItems.loadOptions} noun="ERP item" searchPlaceholder={t('lineItems.searchItem', 'Search item code or name…')} compact error={editErrors.name} />
          <CellInput aria-label={`Edit description for ${it.name}`} value={editDraft.description ?? ''} onChange={(e) => setEditDraft((d) => ({ ...d, description: e.target.value }))} />
        </div> : <div className="space-y-1" data-line-row="edit">{standardPicker(editDraft, updateEditName, `Edit description for ${it.name}`, editErrors.name)}<FieldError>{editErrors.name}</FieldError></div>;
        return <span className="font-medium">{it.name}{stockItems?.find((item) => item.id === it.stock_item_id) && <span className="block font-normal text-muted-foreground">{stockItems.find((item) => item.id === it.stock_item_id)?.code}</span>}{it.description && <span className="mt-1 block font-normal text-muted-foreground">{it.description}</span>}</span>;
      },
    },
    { key: 'quantity', header: t('lineItems.quantity', 'Qty'), kind: 'number', align: 'num', size: createFormLayout ? 80 : 88, cell: (row) => {
      if (row.kind === 'add') return <div className="space-y-1" data-add-cell data-line-row="add"><CellInput createForm numeric aria-invalid={addErrors.quantity ? true : undefined} aria-label={t('lineItems.newItemQuantity', 'New item quantity')} placeholder="0" value={draft.quantity} onChange={(e) => { updateAddDraft({ quantity: e.target.value }); setAddErrors((p) => ({ ...p, quantity: undefined })); }} /><FieldError>{addErrors.quantity}</FieldError></div>;
      const it = row.item;
      return editable && editingId === it.id ? <div className="space-y-1" data-line-row="edit"><CellInput disabled={!valuesEditable} numeric aria-invalid={editErrors.quantity ? true : undefined} aria-label={`Edit quantity for ${it.name}`} value={editDraft.quantity} onChange={(e) => { setEditDraft((d) => ({ ...d, quantity: e.target.value })); setEditErrors((p) => ({ ...p, quantity: undefined })); }} /><FieldError>{editErrors.quantity}</FieldError></div> : Number(it.quantity);
    } },
    // #2485: a rupiah price needs 13 characters (1.380.000.000) beside its prefix, so the create form gives the price
    // column that room and pads the input only as far as the currency symbol is wide. The create form's columns sum to
    // 750px (the description keeps the primary column's 240px floor), the form's width at a 1024 screen, so it never
    // scrolls sideways; wider screens scale them evenly.
    // Requesters whose prices are hidden never receive a price editor or price-bearing column.
    ...(!maySeePrices ? [] : [
    { key: 'rate', header: t('lineItems.unitPrice', 'Unit price'), kind: 'money', align: 'num', size: createFormLayout ? 164 : 150, cell: (row) => {
      if (row.kind === 'add') return <div className="space-y-1" data-add-cell data-line-row="add">
        <div className="relative">
          {currencyKnown && <span aria-hidden="true" className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-control text-muted-foreground">{currencySymbol(currency)}</span>}
          <CellInput createForm numeric aria-invalid={addErrors.rate ? true : undefined} aria-label={t('lineItems.newItemUnitPrice', 'New item unit price')} placeholder="0" ref={addRateMask.ref} value={draft.rate} onChange={addRateMask.onChange} className={currencyKnown ? (currencySymbol(currency).length <= 2 ? 'pl-8' : 'pl-11') : undefined} />
        </div>
        <FieldError>{addErrors.rate}</FieldError>
      </div>;
      const it = row.item;
      return editable && editingId === it.id ? <div className="space-y-1" data-line-row="edit"><CellInput disabled={!valuesEditable} numeric aria-invalid={editErrors.rate ? true : undefined} aria-label={`Edit unit price for ${it.name}`} ref={editRateMask.ref} value={editDraft.rate} onChange={editRateMask.onChange} /><FieldError>{editErrors.rate}</FieldError></div> : !maySeePrices ? unknownAmount : it.rate == null ? '—' : currencyKnown ? formatCurrency(Number(it.rate), currency) : unknownAmount;
    } }] as Column<LineTableRow>[]),
    ...(!maySeePrices ? [] : [{ key: 'amount', header: t('lineItems.lineTotal', 'Line total'), kind: 'money', keepWhenBlank: true, align: 'num', size: createFormLayout ? 146 : 150, cell: (row) => {
      if (row.kind === 'add') return <span data-add-cell role="group" aria-label={t('lineItems.newLineTotal', 'New line total')} className="tabular inline-flex h-[var(--control-height)] items-center text-muted-foreground">{addLineAmountLabel}</span>;
      const it = row.item;
      const amount = editable && editingId === it.id
        ? itemsNetTotal([{ quantity: parseMoneyInputAtScale(editDraft.quantity, 2), rate: parseMoneyInputAtScale(editDraft.rate, 2) }])
        : itemsNetTotal([{ quantity: it.quantity, rate: it.rate }]);
      return <span className="font-medium">{amount === null ? '—' : !currencyKnown ? unknownAmount : formatCurrency(amount, currency)}</span>;
    } }] as Column<LineTableRow>[]),
  ];
  if (editable) columns.push({ key: 'actions', header: createFormLayout ? <span className="sr-only">{t('lineItems.rowActions', 'Row actions')}</span> : t('lineItems.rowActions', 'Row actions'), kind: 'actions', size: createFormLayout ? 120 : 150, cell: (row) => {
    if (row.kind === 'add') return <div className="flex flex-col gap-1" data-add-cell data-line-row="add"><div className="flex h-[var(--control-height)] items-center"><Button size="sm" variant="outline" aria-label={t('lineItems.addLineItem', 'Add line item')} disabled={!draft.name.trim()} loading={busy} onClick={() => void submitAdd()}><Icon name="plus" />{t('lineItems.add', 'Add')}</Button></div>{addMutationError && <p role="alert" className="text-sm text-destructive-text">{addMutationError.headline}. {addMutationError.detail}</p>}</div>;
    const it = row.item;
    return editingId === it.id ? <div className="flex flex-col gap-1" data-line-row="edit"><div className="flex gap-1"><Button size="sm" variant="primary" loading={busy} onClick={() => void submitEdit(it.id)}>{t('lineItems.save', 'Save')}</Button><Button size="sm" variant="ghost" onClick={() => closeEdit(it.id)}>{t('lineItems.cancel', 'Cancel')}</Button></div>{editMutationError && <p role="alert" className="text-sm text-destructive-text">{editMutationError.headline}. {editMutationError.detail}</p>}</div> : <div className="flex gap-1"><Button size="sm" variant="ghost" data-edit-line={it.id} aria-label={`Edit ${it.name}`} onClick={() => startEdit(it)}>{t('lineItems.edit', 'Edit')}</Button><Button size="sm" variant="ghost" iconOnly aria-label={`Remove ${it.name}`} onClick={() => { setDeleteMutationError(null); setDeleteTarget(it); }}><Icon name="x" /></Button></div>;
  } });
  const estimatedTotalValue = !currencyKnown ? unknownAmount : estimatedTotal === null ? '—' : formatCurrency(estimatedTotal, currency);
  const columnsTotal = { amount: estimatedTotalValue };
  const mobileCardDetails = createFormLayout ? (row: LineTableRow) => {
    const detailColumns = columns.filter((column) => column.key !== 'description' && column.key !== 'actions');
    const actionsColumn = columns.find((column) => column.key === 'actions');
    return <>
      <dl className="grid grid-cols-[minmax(6.5rem,auto)_minmax(0,1fr)] gap-x-3 gap-y-1.5">
        {detailColumns.map((column) => {
          const content = column.cell(row);
          if (content == null || content === false) return null;
          return <React.Fragment key={column.key}>
            <dt className="self-start text-control font-semibold text-muted-foreground">{column.header}</dt>
            <dd className={`min-w-0 break-words text-control text-foreground [&>div]:items-start${column.key === 'amount' ? ' flex justify-end text-right' : ''}`}>{content}</dd>
          </React.Fragment>;
        })}
      </dl>
      {actionsColumn && <div className="w-full">{actionsColumn.cell(row)}</div>}
    </>;
  } : undefined;
  return <Card ref={sectionRef} onKeyDown={handleRowKeyDown} className={'mb-4' + (createFormLayout ? ' [&_td:has([data-add-cell])]:align-top' : '')} data-testid="line-items-section">
    <CardHead className={createFormLayout && isDesktop ? 'px-[var(--table-cell-inset)]!' : undefined}>{t('lineItems.heading', 'Line items')}</CardHead>
    <DataTable embedded rows={tableRows} columns={columns} rowKey={(row) => row.id} tableId="procurement-line-items" accessibleName={t('lineItems.heading', 'Line items')}
      state={items.length === 0 && !addRowInTable ? 'empty' : undefined} emptyTitle={editable ? t('lineItems.emptyEditable', 'No line items yet. Add one below.') : t('lineItems.empty', 'No line items yet.')}
      totals={isDesktop && maySeePrices ? [{ key: 'estimated', label: t('lineItems.estimatedTotal', 'Estimated total'), values: columnsTotal }] : undefined}
      mobileCardDetails={mobileCardDetails} />
    {!isDesktop && maySeePrices && <div role="group" aria-label={t('lineItems.estimatedTotal', 'Estimated total')} className="flex min-h-[var(--table-row-min-height)] items-center justify-between border-t-[1.5px] border-border bg-secondary/40 px-[var(--table-cell-inset)] py-3 text-control font-semibold tabular">
      <span className="text-muted-foreground">{t('lineItems.estimatedTotal', 'Estimated total')}</span>
      <span className="text-right">{estimatedTotalValue}</span>
    </div>}
    {editable && !addRowInTable && <CardPad>
      <div className={`grid grid-cols-1 gap-3 ${maySeePrices ? 'sm:grid-cols-[minmax(180px,1fr)_100px_150px_auto]' : 'sm:grid-cols-[minmax(180px,1fr)_100px_auto]'} sm:items-start`} data-testid="line-item-add-row" data-line-row="add">
        <div>{erpItems ? <div className="space-y-2"><Combobox searchSurface="erp-item-picker" module="procurement" label={t('lineItems.erpItem', 'ERP item')} value={draft.name || null} selectedOption={draft.name ? { value: draft.name, label: draft.name } : null} onChange={(name) => updateAddName({ name })} loadOptions={erpItems.loadOptions} noun="ERP item" placeholder={t('lineItems.selectItem', 'Select or search item…')} searchPlaceholder={t('lineItems.searchItem', 'Search item code or name…')} required compact error={addErrors.name} /><CellInput aria-label={t('lineItems.newItemDescription', 'New item description')} placeholder={t('lineItems.describeItem', 'Describe the work or goods…')} value={draft.description ?? ''} onChange={(e) => updateAddDraft({ description: e.target.value })} /></div> : <div className="space-y-1">{standardPicker(draft, updateAddName, t('lineItems.newItemDescription', 'New item description'), addErrors.name)}<FieldError>{addErrors.name}</FieldError></div>}</div>
        <div><CellInput numeric aria-invalid={addErrors.quantity ? true : undefined} aria-label={t('lineItems.newItemQuantity', 'New item quantity')} placeholder="0" value={draft.quantity} onChange={(e) => { updateAddDraft({ quantity: e.target.value }); setAddErrors((p) => ({ ...p, quantity: undefined })); }} /><FieldError>{addErrors.quantity}</FieldError></div>
        {maySeePrices && <div><CellInput numeric aria-invalid={addErrors.rate ? true : undefined} aria-label={t('lineItems.newItemUnitPrice', 'New item unit price')} placeholder="0" ref={addRateMask.ref} value={draft.rate} onChange={addRateMask.onChange} /><FieldError>{addErrors.rate}</FieldError></div>}
        <div className="flex items-center gap-3"><span role="group" aria-label={t('lineItems.newLineTotal', 'New line total')} className="tabular text-muted-foreground">{(() => { const qty = parseMoneyInputAtScale(draft.quantity, 2); const rate = parseMoneyInputAtScale(draft.rate, 2); const amount = itemsNetTotal([{ quantity: qty, rate }]); return amount === null ? '—' : currencyKnown ? formatCurrencyCents(amount, currency) : unknownAmount; })()}</span><Button size="sm" variant="outline" aria-label={t('lineItems.addLineItem', 'Add line item')} disabled={!draft.name.trim()} loading={busy} onClick={() => void submitAdd()}><Icon name="plus" />{t('lineItems.add', 'Add')}</Button></div>
      </div>
      {addMutationError && <p role="alert" className="mt-2 text-sm text-destructive-text">{addMutationError.headline}. {addMutationError.detail}</p>}
    </CardPad>}
    <ConfirmDialog open={!!deleteTarget} tone="destructive" title={deleteTarget ? `Remove ${deleteTarget.name}?` : 'Remove line item?'} description={<div className="space-y-2"><p>{t('lineItems.removeDescription', 'This removes the line item from procurement. You can add it again while the procurement is a draft.')}</p>{deleteMutationError && <StatusNotice tone="error" subtle role="alert">{deleteMutationError.headline}. {deleteMutationError.detail}</StatusNotice>}</div>} confirmLabel={t('lineItems.removeItem', 'Remove item')} loading={busy} onConfirm={confirmDelete} onCancel={() => { setDeleteTarget(null); setDeleteMutationError(null); }} />
  </Card>;
});
LineItemsSection.displayName = 'LineItemsSection';
