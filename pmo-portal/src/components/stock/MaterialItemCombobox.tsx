import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Combobox, type ComboboxOption } from '@/src/components/blocks/fields';
import { useStockItemSearch, useStockItemsByIds, useStockUnits } from '@/src/hooks/useStock';

export interface MaterialItem { id: string; code: string; name: string; description?: string | null; unit: string }

/** One option per material: the name leads, and the code, unit and description (the specification) sit under it so similar items differ at a glance. */
export const materialItemOption = (i: MaterialItem): ComboboxOption => ({
  value: i.id,
  label: i.name,
  sub: [i.code, i.unit, i.description?.trim()].filter(Boolean).join(' · '),
  wrapLabel: true,
});

/** Who may be offered: tags limit the search to an eligible set (zero-cost client material), excluded items are never listed (already allocated). */
export interface MaterialScope { tagIds?: string[]; excludeIds?: string[] }

interface Props {
  label: React.ReactNode;
  value: string | null;
  onChange: (itemId: string) => void;
  scope?: MaterialScope;
  error?: React.ReactNode;
  id?: string;
  required?: boolean;
  disabled?: boolean;
}

const DEBOUNCE_MS = 250;

/**
 * Find a material by name, code or specification and store its id. The server searches and pages (20 a time, more on demand),
 * only while the list is open, so no screen downloads the catalogue. The chosen item's label comes from a read of that one id.
 */
export const MaterialItemCombobox: React.FC<Props> = ({ label, value, onChange, scope, error, id, required, disabled }) => {
  const { t } = useTranslation('stock');
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed.trim()), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [typed]);

  const units = useStockUnits(true);
  const unitCode = useMemo(() => new Map((units.data ?? []).map((u) => [u.id, u.code])), [units.data]);
  const found = useStockItemSearch({ search, tagIds: scope?.tagIds, excludeIds: scope?.excludeIds }, open);
  const toOption = (r: { id: string; code: string; name: string; description: string | null; unit_id: string }) =>
    materialItemOption({ id: r.id, code: r.code, name: r.name, description: r.description, unit: unitCode.get(r.unit_id) ?? '' });
  const options = useMemo(() => (found.data?.pages.flatMap((p) => p.rows) ?? []).map(toOption), [found.data, unitCode]); // eslint-disable-line react-hooks/exhaustive-deps
  // The picked item keeps its label while the list changes under a new search.
  const [picked, setPicked] = useState<ComboboxOption | null>(null);
  const chosen = useStockItemsByIds(value && picked?.value !== value ? [value] : []);
  const row = chosen.data?.find((r) => r.id === value);
  const selectedOption = !value ? null : picked?.value === value ? picked : row ? toOption(row) : { value, label: '…' };

  return (
    <Combobox id={id} label={label} required={required} disabled={disabled} value={value} error={error} selectedOption={selectedOption}
      placeholder={t('form.itemPlaceholder')} searchPlaceholder={t('form.itemSearch')} noun={t('form.itemNoun')}
      onChange={(v, o) => { setPicked(o); onChange(v); }}
      serverSearch={{
        options,
        status: found.isError ? 'error' : found.isPending || search !== typed.trim() ? 'loading' : 'ready',
        onQueryChange: setTyped,
        onOpenChange: setOpen,
        onRetry: () => void found.refetch(),
        hasMore: found.hasNextPage,
        onLoadMore: () => { if (!found.isFetchingNextPage) void found.fetchNextPage(); },
        moreLabel: t('form.itemMore', 'Show more'),
      }} />
  );
};
