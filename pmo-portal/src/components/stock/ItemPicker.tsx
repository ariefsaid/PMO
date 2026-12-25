import React, { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Combobox, type ComboboxOption } from '@/src/components/blocks/fields';
import { useStockItems } from '@/src/hooks/useStock';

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
}

/** Active items only; the search matches the code or the name (Combobox filters label and sub). */
export const ItemPicker: React.FC<ItemPickerProps> = ({ label, value, onChange, error, id, required, hideLabel, nameFirst, errorElsewhere, errorId }) => {
  const { t } = useTranslation('stock');
  const items = useStockItems(false);
  const load = useCallback(async (): Promise<ComboboxOption[]> => {
    if (items.error) throw items.error;
    return (items.data ?? []).filter((i) => !i.archived_at).sort((a, b) => a.name.localeCompare(b.name)).map((i) => ({ value: i.id, label: `${i.name} · ${i.code}` }));
  }, [items.data, items.error]);
  const picked = value ? (items.data ?? []).find((i) => i.id === value) : undefined;
  return (
    <Combobox searchSurface="stock-item-picker" module="stock"
      selectedOption={picked ? (nameFirst ? { value: picked.id, label: picked.name, sub: picked.code, inlineSub: true } : { value: picked.id, label: `${picked.name} · ${picked.code}` }) : null}
      id={id}
      label={label}
      hideLabel={hideLabel}
      required={required}
      value={value}
      onChange={(v) => onChange(v)}
      loadOptions={load}
      statusOverride={items.isPending ? 'loading' : items.isError ? 'error' : undefined}
      onRetry={() => void items.refetch()}
      placeholder={t('form.itemPlaceholder')}
      searchPlaceholder={t('form.itemSearch')}
      noun={t('form.itemNoun')}
      emptyMessage={(query) => query ? undefined : t('empty.itemPicker', 'No stock items yet: add one in Stock setup.')}
      error={error}
      errorElsewhere={errorElsewhere}
      errorId={errorId}
    />
  );
};
