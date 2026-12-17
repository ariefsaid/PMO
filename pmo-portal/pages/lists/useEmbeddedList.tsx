import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useOptionalPageParam } from '@/src/hooks/usePageParam';
import type { ListPageProps } from '@/src/components/templates/ListPage';
import { ExportButton } from '@/src/components/export';
import { ListFilterChips, type ListFilterDef } from './ListFilterChips';

import { useColumnVisibility, type Column } from '@/src/components/templates/table';
/**
 * State for a list inside a record tab: the search text, `+ Add filter` values and Group choice, the
 * narrowed rows, and the block's own props for them. The caller renders `ListPage embedded` and
 * `DataTable` directly and spreads `pageProps` / `tableProps` — nothing here is a second list component.
 * The spec is the page's own half: its columns, search text, filter fields and group dimension.
 */
export interface EmbeddedListGroup<Row> {
  label: string;
  options: { value: string; label: string }[];
  /** The group a row belongs to, or null for "none". */
  of: (row: Row) => string | null;
}

export interface EmbeddedListSpec<Row> {
  search: (row: Row) => string;
  columns: Column<Row>[];
  filterDefs?: readonly ListFilterDef[];
  matches?: (row: Row, values: Readonly<Record<string, string>>) => boolean;
  group?: EmbeddedListGroup<Row>;
}

const GROUP_NONE = 'none';

export function useEmbeddedList<Row>({
  id, rows, exportEntity, defaultGroup, search, filterDefs, matches, columns, group, known = true, partial = false,
}: EmbeddedListSpec<Row> & {
  /** Stable per-person, per-list identity for saved column choices and widths. */
  id: string;
  rows: readonly Row[];
  /** The sheet name for the export (the module's own noun). */
  exportEntity: string;
  /** Whether the underlying read succeeded and its count is known. */
  known?: boolean;
  /** The bounded read may contain only part of the collection. */
  partial?: boolean;
  /** Open on this dimension, otherwise none. */
  defaultGroup?: string;
}) {
  const { t } = useTranslation();
  const [searchText, setSearchText] = useState('');
  const [requestedPage, setPage] = useOptionalPageParam(`page-${id}`);
  const [pageSize, setPageSize] = useState(50);
  const [values, setValues] = useState<Record<string, string>>({});
  const [groupValue, setGroupValue] = useState<string>(defaultGroup ?? GROUP_NONE);
  const visibility = useColumnVisibility(id, columns);

  const narrowed = useMemo(() => {
    const needle = searchText.trim().toLowerCase();
    return rows.filter((row) => {
      if (needle && !search(row).toLowerCase().includes(needle)) return false;
      if (matches && Object.values(values).some(Boolean) && !matches(row, values)) return false;
      return true;
    });
  }, [rows, search, matches, searchText, values]);

  const page = Math.min(requestedPage, Math.max(1, Math.ceil(narrowed.length / pageSize)));
  const groupNoneLabel = t('ui:listPage.groupNone', 'No group');

  const pageProps = {
    count: known ? rows.length : undefined,
    countLine: known && partial ? t('ui:listPage.loadedEntityCount', { count: rows.length, entity: exportEntity.toLocaleLowerCase(), defaultValue: '{{count}} {{entity}} loaded, more available' }) : undefined,
    searchConfig: {
      value: searchText,
      onChange: setSearchText,
      placeholder: t('ui:listPage.searchPlaceholder', 'Search…'),
      ariaLabel: t('ui:listPage.searchAria', 'Search this list'),
      searchSurface: id,
      resultCount: known ? narrowed.length : undefined,
    },
    filterBuilder: filterDefs && filterDefs.length > 0 ? (
      <ListFilterChips defs={filterDefs} values={values} onChange={setValues} testId={`${id}-filter-chips`} />
    ) : undefined,
    groupConfig: group ? {
      label: group.label,
      value: groupValue,
      onChange: setGroupValue,
      options: [{ value: GROUP_NONE, label: groupNoneLabel }, ...group.options],
    } : undefined,
    columnsConfig: visibility.columnsConfig,
    showing: known ? {
      shown: narrowed.length,
      total: rows.length,
      label: !partial && searchText.trim() && narrowed.length !== rows.length
        ? t('ui:listPage.matchesOf', {
          count: narrowed.length, total: rows.length,
          defaultValue_one: '{{count}} match out of {{total}}',
          defaultValue_other: '{{count}} matches out of {{total}}',
        })
        : undefined,
    } : undefined,
    exportImport: {
      label: t('ui:table.exportImport', 'Export & import'),
      content: <ExportButton rows={narrowed} columns={columns} entity={exportEntity} size="sm" disabled={narrowed.length === 0} />,
    },
    mobileOptionsLabel: t('ui:table.options', 'Options'),
    mobileToolbarTestId: `${id}-mobile-toolbar`,
    desktopToolbarTestId: `${id}-toolbar-row`,
    mobileCountTestId: `${id}-mobile-count`,
  } satisfies Partial<ListPageProps>;

  const tableProps = {
    rows: narrowed,
    total: narrowed.length,
    paginateRows: true,
    pagination: { page, pageSize, onPageChange: setPage, onPageSizeChange: (size: number) => { setPageSize(size); setPage(1); },
      rangeLabel: partial ? (range: { from: string; to: string; total: string }) => t('ui:listPage.showingLoaded', { ...range, defaultValue: 'Showing {{from}} to {{to}} of {{total}} loaded' }) : undefined },
    footerNote: partial ? t('ui:listPage.moreAvailable', 'More entries are available') : undefined,
    columns,
    hiddenColumns: visibility.hiddenColumns,
    tableId: id,
    groupBy: group && groupValue !== GROUP_NONE ? (row: Row) => group.of(row) ?? '' : undefined,
    groupLabel: group ? (key: string) => (key === '' ? groupNoneLabel : key) : undefined,
    state: narrowed.length === 0 ? ('empty' as const) : undefined,
  };

  // A known, non-empty set that the search or filters narrowed to zero. Spread on `DataTable` by the lists
  // that opt in; the table then explains the miss instead of showing the confirmed-empty advice.
  const missProps = known && !partial && rows.length > 0 && narrowed.length === 0 ? {
    filteredEmpty: {
      message: t('ui:listPage.noMatches', 'No matches for the current search or filters.'),
      clearFiltersLabel: t('ui:listPage.clearSearchAndFilters', 'Clear search and filters'),
      onClearFilters: () => { setSearchText(''); setValues({}); },
    },
  } : {};

  return { pageProps, tableProps, missProps };
}
