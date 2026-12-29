import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { stockUnitCode } from '@/src/lib/i18n/stockUnitLabel';
import { Combobox, type ComboboxOption } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { MissingMaterialRequest } from './MissingMaterialRequest';
import { useStockItemSearch, useStockItemsByIds, useStockUnits } from '@/src/hooks/useStock';

export interface MaterialItem { id: string; code: string; name: string; description?: string | null; unit: string }

/** One option per material: the name leads, and the code, unit and description (the specification) sit under it so similar items differ at a glance. */
// eslint-disable-next-line react-refresh/only-export-components -- the option shape is shared with other pickers
export const materialItemOption = (i: MaterialItem): ComboboxOption => ({
  value: i.id,
  label: i.name,
  sub: [i.code, i.unit, i.description?.trim()].filter(Boolean).join(' · '),
  wrapLabel: true,
});

/** Who may be offered: tags limit the search to an eligible set (zero-cost client material), excluded items are never listed (already allocated). */
export interface MaterialScope {
  tagIds?: string[];
  excludeIds?: string[];
  /**
   * Whether the parent knows the eligibility yet. `loading` or `error` means the lists above are not final: the picker offers nothing
   * and never searches without them. An empty `tagIds` once `ready` is a real empty result, never an unrestricted search.
   */
  status?: 'loading' | 'ready' | 'error';
  onRetry?: () => void;
}

interface Props {
  label: React.ReactNode;
  value: string | null;
  /** A label already returned with this saved line, retained while its identity read recovers. */
  selectedLabel?: string;
  onChange: (itemId: string) => void;
  scope?: MaterialScope;
  error?: React.ReactNode;
  id?: string;
  required?: boolean;
  disabled?: boolean;
  /** Keep the label as the accessible name only (a picker in a grid row under its column head). */
  hideLabel?: boolean;
  /** The closed field is one line: the name, then ` · code` in grey (the options keep their two lines). */
  compactSelected?: boolean;
  /** The caller's `can('create', 'stockItem')`. Only then a missing item gets a link to the Materials screen; otherwise the person is told who to ask. Default: not permitted. */
  mayAddMaterial?: boolean;
}

const DEBOUNCE_MS = 250;

/**
 * Find a material by name, code or specification and store its id. The server searches and pages (20 a time, more on demand),
 * only while the list is open, so no screen downloads the catalogue. The chosen item's label comes from a read of that one id.
 */
export const MaterialItemCombobox: React.FC<Props> = ({ label, value, selectedLabel, onChange, scope, error, id, required, disabled, hideLabel, compactSelected, mayAddMaterial = false }) => {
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
  // The unit tells two similar items apart, so it never silently drops out: a marker holds its place until the unit is known.
  const unitOf = (unitId: string) => (unitCode.has(unitId) ? stockUnitCode(unitCode.get(unitId)!, t) : undefined) ?? (units.isError ? t('form.unitUnavailable', 'unit unavailable') : '…');
  const emptyScope = scope?.tagIds?.length === 0;
  const scopeKnown = scope?.status === undefined || scope.status === 'ready';
  // An empty tag set, or an eligibility that is not final, is never searched: the hook is off and cannot fall back to every item.
  const found = useStockItemSearch({ search, tagIds: scope?.tagIds, excludeIds: scope?.excludeIds }, open && scopeKnown && !emptyScope);
  const toOption = (r: { id: string; code: string; name: string; description: string | null; unit_id: string }) =>
    materialItemOption({ id: r.id, code: r.code, name: r.name, description: r.description, unit: unitOf(r.unit_id) });
  const offered = scopeKnown && !emptyScope; // nothing is offered from an eligibility that is empty or not final
  const options = useMemo(() => (offered ? found.data?.pages.flatMap((p) => p.rows) ?? [] : []).map(toOption), [found.data, unitCode, units.isError, offered, t]); // eslint-disable-line react-hooks/exhaustive-deps -- toOption reads unitOf, which reads unitCode and units.isError, and both are listed
  // The picked item keeps its label while the list changes under a new search.
  const [picked, setPicked] = useState<ComboboxOption | null>(null);
  const chosen = useStockItemsByIds(value && picked?.value !== value ? [value] : []);
  const row = chosen.data?.find((r) => r.id === value);
  const chosenOption = !value ? null : picked?.value === value ? picked : row ? toOption(row)
    : { value, label: selectedLabel || (chosen.isError ? t('form.itemLoadFailed', 'This item could not be loaded.')
      : chosen.isPending || chosen.isFetching ? t('form.itemLoading', 'Loading item…') : t('form.itemMissing', 'This item is no longer available')) };
  const selectedOption = chosenOption && compactSelected && chosenOption.wrapLabel && chosenOption.sub
    ? { ...chosenOption, wrapLabel: false, inlineSub: true, sub: chosenOption.sub.split(' · ')[0] } : chosenOption;
  // The saved item has no label yet: say why and, for a failed read, offer a retry that cannot stack.
  const showRetry = Boolean(value) && picked?.value !== value && chosen.isError;
  const listStatus: 'loading' | 'error' | 'ready' = scope?.status === 'error' || units.isError || found.isError ? 'error'
    : scope?.status === 'loading' || units.isPending || (!emptyScope && (found.isPending || search !== typed.trim())) ? 'loading' : 'ready';
  const retryList = () => {
    if (scope?.status === 'error') scope.onRetry?.();
    else if (units.isError) { if (!units.isFetching) void units.refetch(); }
    else if (found.isError && !found.isFetching) void found.refetch();
  };

  return (
    <div>
    <Combobox searchSurface="material-item-picker" module="stock" id={id} label={label} hideLabel={hideLabel} required={required} disabled={disabled} value={value} error={error} selectedOption={selectedOption}
      placeholder={t('form.itemPlaceholder')} searchPlaceholder={t('form.itemSearch')} noun={t('form.itemNoun')}
      onChange={(v, o) => { setPicked(o); onChange(v); }}
      serverSearch={{
        options,
        status: listStatus,
        onQueryChange: setTyped,
        onOpenChange: setOpen,
        onRetry: retryList,
        hasMore: found.hasNextPage,
        onLoadMore: () => { if (!found.isFetchingNextPage) void found.fetchNextPage(); },
        moreLabel: t('form.itemMore', 'Show more'),
      }}
      emptyMessage={(query) => {
        if (emptyScope && !query) return t('form.itemNoneEligible', 'No items are eligible here.');
        // An empty catalogue and a search with no match are different: say which, then the way forward that this person is allowed.
        // The Materials screen opens in a new tab, so this form and its typed values stay as they are; the item is picked from the list afterwards.
        const lead = query ? t('form.itemNoMatch', { defaultValue: 'No item matches "{{query}}".', query }) : t('form.itemNoneYet', 'No items have been added yet.');
        return (
          <span className="flex flex-col items-center gap-1" data-testid="material-missing-help">
            <span>{lead}</span>
            {mayAddMaterial
              ? <a className="font-semibold text-primary-text underline" href="/stock/materials" target="_blank" rel="noreferrer" data-testid="material-add-link">{t('form.itemAddLink', 'Add it on the Materials screen (opens in a new tab), then search again')}</a>
              : <>
                  <span data-testid="material-ask-help">{t('form.itemAskToAdd', 'You cannot add items. Ask someone who manages materials to add it. This form stays as it is.')}</span>
                  <MissingMaterialRequest name={query} />
                </>}
          </span>
        );
      }} />
    {showRetry && (
      <p role="alert" className="mt-1 text-control text-muted-foreground" data-testid="material-item-retry">
        {t('form.itemLoadFailedHelp', 'The saved item is kept. ')}
        <Button type="button" variant="ghost" size="sm" aria-label={t('form.itemRetryLabel', 'Retry saved item')} aria-disabled={chosen.isFetching} onClick={() => { if (!chosen.isFetching) void chosen.refetch(); }}>
          {chosen.isFetching ? t('form.itemLoading', 'Loading item…') : t('form.itemRetry', 'Try again')}
        </Button>
      </p>
    )}
    </div>
  );
};
