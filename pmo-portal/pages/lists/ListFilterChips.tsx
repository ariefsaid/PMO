import React, { useEffect, useMemo, useState } from 'react';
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
        id: def.key, label: def.label, type: 'text', data: { input: 'date' },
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
      id: def.key, label: def.label, type: 'select',
      options: def.options ?? [],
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
  // Pages pass a fresh `values` object each render; key the query on what it holds so an open
  // popover is not reset by a re-render that changed nothing.
  const valuesKey = JSON.stringify(defs.map((def) => values[def.key] ?? ''));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `values` is read through `valuesKey`
  const fromValues = useMemo(() => filterQueryFromValues(defs, values), [defs, valuesKey]);
  // A chip is born without a value (field picked, value still to choose). The page's URL holds only
  // valued fields, so that half-made chip lives here until a value lands or the page's values change.
  const [draft, setDraft] = useState<FilterQuery<string> | null>(null);
  useEffect(() => { setDraft(null); }, [valuesKey]);
  const query = draft ?? fromValues;
  return (
    <div data-testid={testId ?? 'list-filter-chips'} className="min-w-0 max-w-full">
      <Filters<string>
        fields={fields}
        query={query}
        size="sm"
        labels={builderLabels(t)}
        onBeforeQueryChange={(next) => {
          // One rule per field: a page's URL working set holds one value per key.
          const ids = next.rules.map((rule) => (rule.type === 'rule' ? rule.path[0] : ''));
          return new Set(ids).size === ids.length;
        }}
        onQueryChange={(next) => { setDraft(next); onChange(valuesFromFilterQuery(defs, next)); }}
      />
    </div>
  );
};
