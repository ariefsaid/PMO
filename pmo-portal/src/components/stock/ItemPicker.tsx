import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Combobox, type ComboboxOption } from '@/src/components/blocks/fields';
import { useStockItems } from '@/src/hooks/useStock';
import { MissingItemHelp } from './MissingItemHelp';

export interface ItemPickerProps {
  label: React.ReactNode;
  value: string | null;
  onChange: (itemId: string) => void;
  error?: React.ReactNode;
  id?: string;
  required?: boolean;
  /** Keep the label as the accessible name only (a picker inside a table cell under its column header). */
  hideLabel?: boolean;
  /** The closed field shows the name first and the code after it in grey (the options show `name · code`). */
  nameFirst?: boolean;
  /** The error message is drawn elsewhere under `{id}-err`. */
  errorElsewhere?: boolean;
  errorId?: string;
  /** The caller's `can('create', 'stockItem')`. Pass it to help with an item that is not in the catalogue; without it a search with no match keeps the standard line. */
  mayAddMaterial?: boolean;
  /** Opens the caller's New item form with the searched name. The list is closed first and the field has focus, so the form gives focus back to it. */
  onAddNew?: (name: string) => void;
  /** What a request for a missing item is for, shown in its notice. */
  requestContext?: string;
}

/** The server takes a requested name of 2 to 200 characters (`request_missing_material`). */
const canRequest = (name: string) => name.length >= 2 && name.length <= 200;

/** Active items only; the search matches the code or the name (Combobox filters label and sub). */
export const ItemPicker: React.FC<ItemPickerProps> = ({ label, value, onChange, error, id, required, hideLabel, nameFirst, errorElsewhere, errorId, mayAddMaterial, onAddNew, requestContext }) => {
  const { t } = useTranslation('stock');
  const items = useStockItems(false);
  const load = useCallback(async (): Promise<ComboboxOption[]> => {
    if (items.error) throw items.error;
    return (items.data ?? []).filter((i) => !i.archived_at).sort((a, b) => a.name.localeCompare(b.name)).map((i) => ({ value: i.id, label: `${i.name} · ${i.code}` }));
  }, [items.data, items.error]);
  const picked = value ? (items.data ?? []).find((i) => i.id === value) : undefined;
  // Adding from the open list: the field is disabled for one render, which closes the list, then it takes focus and the caller's form opens.
  const ownId = useId();
  const fieldId = id ?? (onAddNew ? ownId : undefined);
  const [adding, setAdding] = useState<string | null>(null);
  const refocus = useRef(false);
  useEffect(() => {
    if (adding === null) return;
    refocus.current = true;
    setAdding(null);
    onAddNew?.(adding);
  }, [adding, onAddNew]);
  useLayoutEffect(() => {
    if (adding !== null || !refocus.current) return;
    refocus.current = false;
    if (fieldId) document.getElementById(fieldId)?.focus();
  }, [adding, fieldId]);
  // The list is one saved read, so an item that someone else adds after the request is not in it: reopening after a search that found nothing reads it again.
  const missed = useRef(false);
  const noteMissed = useCallback((shown: HTMLElement | null) => { if (shown) missed.current = true; }, []);
  const onOpenChange = (open: boolean) => {
    if (!open || !missed.current) return;
    missed.current = false;
    void items.refetch();
  };
  const emptyMessage = (query: string) => {
    const name = query.trim();
    if (!name) return t('empty.itemPicker', 'No stock items yet: add one in Stock setup.');
    if (mayAddMaterial === undefined) return undefined;
    return (
      // A long name wraps inside the list, and on a phone the button is a full touch target.
      <span ref={noteMissed} className="block break-words [&_button]:h-auto [&_button]:min-h-7 [&_button]:max-w-full [&_button]:whitespace-normal [&_button]:py-1 max-sm:[&_button]:min-h-11">
        <MissingItemHelp name={name} mayAddMaterial={mayAddMaterial} onAddNew={onAddNew && setAdding} requestContext={requestContext} mayRequest={canRequest(name)} />
      </span>
    );
  };
  return (
    <Combobox searchSurface="stock-item-picker" module="stock"
      selectedOption={picked ? (nameFirst ? { value: picked.id, label: picked.name, sub: picked.code, inlineSub: true } : { value: picked.id, label: `${picked.name} · ${picked.code}` }) : null}
      id={fieldId}
      disabled={adding !== null}
      label={label}
      hideLabel={hideLabel}
      required={required}
      value={value}
      onChange={(v) => onChange(v)}
      loadOptions={load}
      statusOverride={items.isPending ? 'loading' : items.isError ? 'error' : undefined}
      onRetry={() => void items.refetch()}
      onOpenChange={onOpenChange}
      placeholder={t('form.itemPlaceholder')}
      searchPlaceholder={t('form.itemSearch')}
      noun={t('form.itemNoun')}
      emptyMessage={emptyMessage}
      error={error}
      errorElsewhere={errorElsewhere}
      errorId={errorId}
    />
  );
};
