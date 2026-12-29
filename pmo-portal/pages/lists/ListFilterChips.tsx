import React, { useMemo } from 'react';
import { useListFilterCount } from '@/src/components/templates/table/ListFilterCountContext';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Filters } from '@/src/components/reui/filters/filters';
import type { FilterField, FilterLabels, FilterOption, FilterQuery, FilterRule } from '@/src/components/reui/filters/filters-types';

/**
 * The one `+ Add filter` chip builder every migrated list passes to `ListPage.filterBuilder`
 * (#3278). A page names its fields once and keeps its values in its own URL working set; the
 * chips, the "Add filter" control and "Clear all" sit in the block's toolbar row.
 *
 * The words come from `projects:filterBuilder.*` so every module reads identically (the same keys
 * the Projects reference uses); moving them to `ui:filterBuilder.*` is a follow-up for the block's
 * owner, not a per-module copy.
 */
export type ListFilterKind = 'select' | 'text' | 'date';

export interface ListFilterDef {
  /** The page's own key: the URL query parameter and the rule's field path. */
  key: string;
  label: string;
  kind: ListFilterKind;
  /** A select's choices; omit for a text or date field. */
  options?: FilterOption[];
  /** The search box text of a select's choices; the shared "Search…" when omitted. */
  placeholder?: string;
  /** A select whose choices are read only when its editor opens; `options` may hold the chosen one for its chip label. */
  loadOptions?: FilterField<string>['loadOptions'];
  /** Resolves a stored value the loader has not returned yet. */
  resolveValues?: FilterField<string>['resolveValues'];
  /** Optional date-input boundaries for an inclusive period filter. */
  min?: string;
  max?: string;
}

export type ListFilterValues = Record<string, string>;

const operatorFor = (kind: ListFilterKind, key: string): string => {
  if (kind === 'date') return key.startsWith('to') || key.endsWith('To') ? 'is_on_or_before' : 'is_on_or_after';
  return kind === 'text' ? 'contains' : 'is';
};

function listFilterFields(defs: readonly ListFilterDef[], t: TFunction): FilterField<string>[] {
  return defs.map((def) => {
    const operator = operatorFor(def.kind, def.key);
    if (def.kind === 'date') {
      return {
        // The number editor owns the shared date input branch and understands ISO-day values.
        id: def.key, label: def.label, type: 'number', data: { input: 'date', min: def.min, max: def.max },
        operators: [{ value: operator, label: operator === 'is_on_or_after' ? t('projects:filterBuilder.onOrAfter', 'is on or after') : t('projects:filterBuilder.onOrBefore', 'is on or before'), arity: 'one' }],
      };
    }
    if (def.kind === 'text') {
      return {
        id: def.key, label: def.label, type: 'text',
        operators: [{ value: 'contains', label: t('projects:filterBuilder.contains', 'contains'), arity: 'one' }],
      };
    }
    return {
      id: def.key, label: def.label, type: 'select', placeholder: def.placeholder,
      options: def.options ?? [],
      loadOptions: def.loadOptions,
      resolveValues: def.resolveValues,
      // Leave room for the chip menu. The filter button keeps its full accessible name.
      renderValue: ({ options, value, labels }) => {
        const option = options[0];
        const label = option?.label ?? (value || labels.selectPlaceholder);
        return <span className="flex min-w-0 items-center gap-1.5">
          {option?.icon}
          <span title={label} className="max-w-36 truncate">{label}</span>
        </span>;
      },
      operators: [{ value: 'is', label: t('projects:filterBuilder.is', 'is'), arity: 'one' }],
    };
  });
}

/** The chips the page's URL values describe, one rule per field that has a value. */
function filterQueryFromValues(defs: readonly ListFilterDef[], values: ListFilterValues): FilterQuery<string> {
  const rules = defs
    .filter((def) => Boolean(values[def.key]))
    .map<FilterRule<string>>((def) => ({
      id: `rule-${def.key}`, type: 'rule', path: [def.key], operator: operatorFor(def.kind, def.key), value: values[def.key],
    }));
  return { id: 'list-filters', type: 'group', combinator: 'and', rules };
}

/** The values a changed chip set describes: one value per field, an empty or missing rule clearing it. */
function valuesFromFilterQuery(defs: readonly ListFilterDef[], query: FilterQuery<string>): ListFilterValues {
  const next: ListFilterValues = {};
  const walk = (node: FilterQuery<string>) => {
    for (const entry of node.rules) {
      if (entry.type === 'group') { walk(entry); continue; }
      const key = entry.path[0];
      if (!key || !defs.some((def) => def.key === key)) continue;
      const value = entry.value;
      const text = Array.isArray(value) ? String(value[0] ?? '') : value == null ? '' : String(value);
      if (text) next[key] = text;
    }
  };
  walk(query);
  return next;
}

function sameFilterValues(left: ListFilterValues, right: ListFilterValues): boolean {
  const normalize = (values: ListFilterValues) => Object.entries(values)
    .filter(([, value]) => Boolean(value))
    .sort(([leftKey], [rightKey]) => leftKey.localeCompare(rightKey));
  return JSON.stringify(normalize(left)) === JSON.stringify(normalize(right));
}

function builderLabels(t: TFunction): Partial<FilterLabels> {
  return {
    addFilter: t('projects:filterBuilder.addFilter', 'Add filter'),
    clearAll: t('projects:filterBuilder.clearAll', 'Clear all'),
    searchFields: t('projects:filterBuilder.searchFields', 'Search filters…'),
    searchOperators: t('projects:filterBuilder.searchOperators', 'Search conditions…'),
    searchOptions: t('projects:filterBuilder.searchOptions', 'Search…'),
    back: t('projects:filterBuilder.back', 'Back'),
    clear: t('projects:filterBuilder.clear', 'Clear'),
    apply: t('projects:filterBuilder.apply', 'Apply'),
    discard: t('projects:filterBuilder.discard', 'Discard'),
    empty: t('projects:filterBuilder.empty', 'No results'),
    loading: t('projects:filterBuilder.loading', 'Loading…'),
    error: t('projects:filterBuilder.error', "Couldn't load"),
    retry: t('projects:filterBuilder.retry', 'Retry'),
    remove: t('projects:filterBuilder.remove', 'Remove filter'),
    filtersLabel: t('projects:filterBuilder.filtersLabel', 'Active filters'),
    selectCondition: t('projects:filterBuilder.selectCondition', 'Condition'),
    selectPlaceholder: t('projects:filterBuilder.selectPlaceholder', 'Select…'),
    valuePlaceholder: t('projects:filterBuilder.valuePlaceholder', 'Value'),
    noValue: t('projects:filterBuilder.noValue', 'Any'),
    incomplete: t('projects:filterBuilder.incomplete', 'Incomplete'),
    rangeSeparator: t('projects:filterBuilder.rangeSeparator', 'to'),
    rangeFrom: (field) => t('projects:filterBuilder.rangeFrom', '{{field}} from', { field }),
    rangeTo: (field) => t('projects:filterBuilder.rangeTo', '{{field}} to', { field }),
    valueRange: (from, to) => `${from} – ${to}`,
    valueCount: (count) => t('projects:filterBuilder.valueCount', '{{count}} selected', { count }),
    itemCount: (count) => t('projects:filterBuilder.itemCount', '{{count}} items', { count }),
  };
}

/** The chips builder: the page's fields, its URL values, and one callback that writes them back. */
export const ListFilterChips: React.FC<{
  defs: readonly ListFilterDef[];
  values: ListFilterValues;
  onChange: (next: ListFilterValues) => void;
  testId?: string;
}> = ({ defs, values, onChange, testId }) => {
  const { t } = useTranslation();
  const fields = useMemo(() => listFilterFields(defs, t), [defs, t]);
  const derivedQuery = useMemo(() => filterQueryFromValues(defs, values), [defs, values]);
  // #3381: the block's own Clear all. The builder's built-in Clear-all button renders once two or
  // more filters hold a value — several chips are exactly when removing them one by one stops
  // being reasonable — and `clearQuery` arrives here as an empty query, i.e. every value reset.
  const activeCount = useMemo(() => defs.filter(({ key }) => Boolean(values[key])).length, [defs, values]);
  useListFilterCount(activeCount);
  const [localQuery, setLocalQuery] = React.useState<FilterQuery<string> | null>(null);
  // An incomplete rule has no URL value yet. Keep the builder's draft while its values still
  // describe this URL; a Back/shared-link/Clear action that changes the working set wins.
  const query = localQuery && sameFilterValues(valuesFromFilterQuery(defs, localQuery), values)
    ? localQuery
    : derivedQuery;
  return (
    <div data-testid={testId ?? 'list-filter-chips'} className="min-w-0 max-w-full">
      <Filters<string>
        fields={fields}
        query={query}
        size="sm"
        labels={builderLabels(t)}
        showClear={activeCount >= 2}
        onBeforeQueryChange={(next) => {
          // One rule per field: a page's URL working set holds one value per key.
          const ids = next.rules.map((rule) => (rule.type === 'rule' ? rule.path[0] : ''));
          return new Set(ids).size === ids.length;
        }}
        onQueryChange={(next) => {
          setLocalQuery(next);
          onChange(valuesFromFilterQuery(defs, next));
        }}
      />
    </div>
  );
};
