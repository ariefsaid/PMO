import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Combobox, type ComboboxOption } from '@/src/components/blocks/fields';
import { useEquipmentAssetSearch } from '@/src/hooks/useEquipmentAssetSearch';
import { useEquipmentAssetIdentityById } from '@/src/hooks/useEquipmentAssetIdentities';
import { useOrgId } from '@/src/hooks/useOrgId';

/** The machine a picker names: id always, code and name once known. */
export type AssetChoice = { id: string; code: string; name: string };

const toOption = (a: AssetChoice, sub?: string): ComboboxOption =>
  ({ value: a.id, label: `${a.code} · ${a.name}`, ...(sub ? { sub } : {}) });

export interface AssetSearchFieldProps {
  label: React.ReactNode;
  id?: string;
  /** Saved machine id, or null for none. Only an id the search returned (or the saved `selected`) is ever reported. */
  value: string | null;
  /** The saved machine as already loaded; no extra read. */
  selected?: AssetChoice | null;
  /** Called with the chosen machine id, or null when cleared. */
  onChange: (assetId: string | null, asset: AssetChoice | null) => void;
  /** The analytics module this picker sits in ('equipment' or 'workOrders'); the surface is registered finitely. */
  module: 'equipment' | 'workOrders';
  /** Text of the optional empty choice, shown as the placeholder and the clear label. A required picker needs none. */
  noneLabel?: string;
  /** A required picker has no empty choice: no clear button. */
  required?: boolean;
  /** Only rented machines are searched (the rental invoice check's subset of the register). */
  rentedOnly?: boolean;
  /** Ids never offered (a machine already on this work order). Excluded at the bounded search, before pagination. */
  excludeIds?: readonly string[];
  /** Extra secondary line per machine (e.g. its live down status), resolved from data the caller holds. */
  subFor?: (asset: AssetChoice) => string | undefined;
  disabled?: boolean;
  /** Use the compact 30px control when this picker sits beside other compact controls (a filter bar). */
  compact?: boolean;
  /** Keep the label for assistive tech only (a filter bar). */
  hideLabel?: boolean;
  error?: React.ReactNode;
}

/**
 * Searchable machine picker for the register (ux3551): the typed text narrows on the server, so a machine past any page
 * count of the loaded register is reachable without a Load more click. The one binding the work-order picker, the usage
 * filter, the usage add-row and the rental invoice check share — same permitted assets, stored ids and clear semantics.
 */
export const AssetSearchField: React.FC<AssetSearchFieldProps> = ({ label, id, value, selected, onChange, module, noneLabel, required, rentedOnly, excludeIds, subFor, disabled, compact, hideLabel, error }) => {
  const { t } = useTranslation('equipment');
  const orgId = useOrgId();
  const search = useEquipmentAssetSearch({ rentedOnly, excludeIds });
  // The choice just made is remembered here (per org and id), so a parent that keeps only the id never shows it blank
  // and never needs a second read to name it. It survives search text changes because it is not read from the list.
  const [remembered, setRemembered] = useState<{ orgId: string | undefined; choice: AssetChoice } | null>(null);
  const mine = remembered && remembered.orgId === orgId && remembered.choice.id === value ? remembered.choice : null;
  const saved = value && selected && selected.id === value ? selected : null;
  const known = saved ?? mine;
  // Only a value nobody has named yet (a saved record handed over as an id) is looked up: one bounded read of that machine's name.
  const lookup = useEquipmentAssetIdentityById(value || undefined, Boolean(value) && !known);
  const named = known ?? lookup.data ?? null;
  const lookupState = !value || named ? null : lookup.isError ? 'error' : lookup.data === null ? 'missing' : 'pending';
  const selectedOption: ComboboxOption | null = named ? toOption(named)
    : lookupState && value ? { value, label: lookupState === 'pending' ? t('assetSearch.loadingName', 'Loading machine…') : lookupState === 'missing' ? t('assetSearch.missing', 'Machine not available') : t('assetSearch.nameError', 'Machine name not loaded') }
    : null;
  const retry = lookupState === 'error'
    ? <span role="status">{t('assetSearch.nameErrorHelp', "This machine's name could not be loaded.")}{' '}
        <button type="button" disabled={lookup.isFetching} onClick={() => { if (!lookup.isFetching) void lookup.refetch(); }} className="font-semibold text-primary-text">{t('assetSearch.retry', 'Retry')}</button></span>
    : undefined;
  // Excluded machines never reach the page (the search drops them before pagination); per-machine sub lines stay
  // the caller's data, kept in a ref so the option list keeps a stable identity across renders that do not change rows.
  const subRef = React.useRef(subFor);
  subRef.current = subFor;
  const options = useMemo(() => search.rows.map((r) => toOption(r, subRef.current?.(r))), [search.rows]);
  return (
    <Combobox
      id={id}
      label={label}
      searchSurface="equipment-asset-picker"
      module={module}
      value={value || null}
      selectedOption={selectedOption}
      onChange={(v) => { const row = search.rows.find((r) => r.id === v) ?? null; if (row) setRemembered({ orgId, choice: row }); onChange(v, row); }}
      required={required}
      hideLabel={hideLabel}
      compact={compact}
      clearable={!required}
      onClear={() => { setRemembered(null); onChange(null, null); }}
      disabled={disabled}
      error={error}
      helper={retry}
      placeholder={noneLabel}
      searchPlaceholder={t('assetSearch.placeholder', 'Search by name or code…')}
      noun={t('assetSearch.noun', 'machine')}
      serverSearch={{
        options,
        status: search.status,
        onQueryChange: search.onQueryChange,
        onOpenChange: search.onOpenChange,
        onRetry: search.onRetry,
        hasMore: search.hasMore,
        onLoadMore: search.onLoadMore,
        moreLabel: t('assetSearch.more', 'Show more machines'),
        announcement: search.status === 'ready'
          ? t('assetSearch.found', { count: options.length, defaultValue_one: '{{count}} machine found', defaultValue_other: '{{count}} machines found' })
          : undefined,
      }}
    />
  );
};
