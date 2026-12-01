import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DataTable, ListPage, ListState, useColumnVisibility, type Column } from '@/src/components/ui';
import { ExportButton } from '@/src/components/export';
import { ListFilterChips, type ListFilterDef } from './ListFilterChips';

/**
 * A record's collection, on the shared list block (#3277 rules 2, 3, 6; #3278).
 *
 * The block owns the anatomy — header with title, count, Export & import and the primary action;
 * the optional summary strip; the toolbar with search, `+ Add filter`, Group, Columns and
 * "Showing n of N"; the table with its own sortable headers and pager. A record tab supplies only
 * what is true about its own rows: the columns, the filter fields, the group dimension and the search
 * text. There is no second list component here — every prop below lands on `ListPage`/`DataTable`
 * exactly as `docs/plans/2026-12-01-3278-list-block-config.md` maps it.
 *
 * Embedded mode keeps the whole block inside the record's section (compact heading, same controls).
 */
export interface RecordCollectionGroup<Row> {
  label: string;
  /** `none` is added by the adapter; options are the dimensions the rows can be grouped by. */
  options: { value: string; label: string }[];
  /** The group a row belongs to, or null for "none". */
  of: (row: Row) => string | null;
}

/** The page's own half of one collection: its columns, search text, filters and group dimension. */
export interface RecordCollectionConfig<Row> {
  search: (row: Row) => string;
  columns: Column<Row>[];
  filterDefs?: readonly ListFilterDef[];
  matches?: (row: Row, values: Readonly<Record<string, string>>) => boolean;
  group?: RecordCollectionGroup<Row>;
}

export interface RecordCollectionProps<Row> {
  /** Stable per-person, per-list identity for saved column choices and widths. */
  id: string;
  title: string;
  /** The scoped set (before the toolbar narrows it). */
  rows: readonly Row[];
  /** The text the one search box matches. */
  search: (row: Row) => string;
  filterDefs?: readonly ListFilterDef[];
  /** Does this row match the chosen values? Only non-empty values are passed. */
  matches?: (row: Row, values: Readonly<Record<string, string>>) => boolean;
  columns: Column<Row>[];
  group?: RecordCollectionGroup<Row>;
  /** Open on this dimension (a list whose whole point is grouping keeps it), otherwise none. */
  defaultGroup?: string;
  /** Wording for the loading state, where a section named it. */
  loadingLabel?: string;
  loadingAriaLabel?: string;
  /** The sheet name for the export (the module's own noun). */
  exportEntity: string;
  /** The collection's one create action (the block's New). */
  primaryAction?: React.ReactNode;
  /** Page-specific header controls before Export & import (a note, an extra menu). */
  headerSecondaryActions?: React.ReactNode;
  summary?: React.ReactNode;
  rowKey: (row: Row) => string;
  onActivate?: (row: Row) => void;
  rowLabel?: (row: Row) => string;
  selectedKey?: string;
  loading?: boolean;
  isError?: boolean;
  /** Required with the error state: every failed read says how to try again. */
  onRetry?: () => void;
  errorTitle: string;
  emptyTitle: string;
  emptySub?: string;
  emptyAction?: { label: string; onClick: () => void };
  /** Text under the table (a truncation note, a basis line). */
  footer?: React.ReactNode;
}

const GROUP_NONE = 'none';

export function RecordCollection<Row>({
  id,
  title,
  rows,
  search,
  filterDefs,
  matches,
  columns,
  group,
  defaultGroup,
  loadingLabel,
  loadingAriaLabel,
  exportEntity,
  primaryAction,
  headerSecondaryActions,
  summary,
  rowKey,
  onActivate,
  rowLabel,
  selectedKey,
  loading = false,
  isError = false,
  onRetry,
  errorTitle,
  emptyTitle,
  emptySub,
  emptyAction,
  footer,
}: RecordCollectionProps<Row>) {
  const { t } = useTranslation();
  const [searchText, setSearchText] = useState('');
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

  const groupBy = group && groupValue !== GROUP_NONE ? (row: Row) => group.of(row) ?? '' : undefined;
  const groupNoneLabel = t('ui:listPage.groupNone', 'No group');
  const groupLabel = group
    ? (key: string) => (key === '' ? groupNoneLabel : key)
    : undefined;

  return (
    <ListPage
      embedded
      title={title}
      count={rows.length}
      primaryAction={primaryAction}
      headerSecondaryActions={headerSecondaryActions}
      summary={summary}
      searchConfig={{
        value: searchText,
        onChange: setSearchText,
        placeholder: t('ui:listPage.searchPlaceholder', 'Search…'),
        ariaLabel: t('ui:listPage.searchAria', 'Search this list'),
        searchSurface: id,
        resultCount: narrowed.length,
      }}
      filterBuilder={filterDefs && filterDefs.length > 0 ? (
        <ListFilterChips
          defs={filterDefs}
          values={values}
          onChange={setValues}
          testId={`${id}-filter-chips`}
        />
      ) : undefined}
      groupConfig={group ? {
        label: group.label,
        value: groupValue,
        onChange: setGroupValue,
        options: [{ value: GROUP_NONE, label: groupNoneLabel }, ...group.options],
      } : undefined}
      columnsConfig={visibility.columnsConfig}
      showing={{ shown: narrowed.length, total: rows.length }}
      exportImport={{
        label: t('ui:table.exportImport', 'Export & import'),
        content: <ExportButton rows={narrowed} columns={columns} entity={exportEntity} size="sm" disabled={narrowed.length === 0} />,
      }}
      mobileOptionsLabel={t('ui:table.options', 'Options')}
      mobileToolbarTestId={`${id}-mobile-toolbar`}
      desktopToolbarTestId={`${id}-toolbar-row`}
      mobileCountTestId={`${id}-mobile-count`}
    >
      {loading ? <ListState variant="loading" shape="table" rows={4} loadingLabel={loadingLabel} loadingAriaLabel={loadingAriaLabel} loadingRole="status" />
        : isError ? <ListState variant="error" title={errorTitle} onRetry={onRetry ?? (() => undefined)} />
          : (
            <DataTable<Row>
              rows={narrowed}
              columns={columns}
              hiddenColumns={visibility.hiddenColumns}
              rowKey={rowKey}
              tableId={id}
              onActivate={onActivate}
              rowLabel={rowLabel}
              selectedKey={selectedKey}
              groupBy={groupBy}
              groupLabel={groupLabel}
              state={narrowed.length === 0 ? 'empty' : undefined}
              emptyTitle={emptyTitle}
              emptySub={emptySub}
              emptyAction={emptyAction}
            />
          )}
      {footer}
    </ListPage>
  );
}
