import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AuthContext } from '@/src/auth/AuthContext';
import type { Column } from './DataTable';
import { extractNodeText } from './dataTableSort';

export interface ColumnChooserItem {
  key: string;
  label: string;
  /** Primary / identity columns stay visible and cannot be unchecked. */
  locked?: boolean;
  /** Heading of the group this column is listed under. Columns of one group must follow each other. */
  group?: string;
}

export interface ListColumnsConfig {
  /** Stable identifier for per-person, per-list persistence. */
  listId: string;
  columns: ColumnChooserItem[];
  hiddenKeys: ReadonlySet<string>;
  onChange: (nextHidden: Set<string>) => void;
  onReset?: () => void;
  /** Hide the chooser when the active layout does not render a table (e.g. calendar or board). */
  hidden?: boolean;
  /** Keep the chooser present but inert while list data is loading. */
  pending?: boolean;
  /** A line under the "n of m columns" count, for a list whose export uses the chosen columns. Setting it adds the count header. */
  note?: string;
}

function storageKey(listId: string, userId: string | undefined, version = 1): string {
  return `pmo.table.${listId}.columns.v${version}:${userId ?? 'anon'}`;
}

export function isColumnHideable<Row>(column: Column<Row>, index: number): boolean {
  if (column.hideable === false) return false;
  if (index === 0 || column.kind === 'primary' || column.rowHeader || column.stickyLeft) return false;
  if (column.kind === 'actions' || column.kind === 'select') return false;
  return true;
}

export function columnChooserLabel<Row>(column: Column<Row>): string {
  if (column.label) return column.label;
  if (typeof column.header === 'string') return column.header;
  const text = extractNodeText(column.header);
  return text || column.key;
}

function defaultHiddenKeys<Row>(columns: Column<Row>[]): Set<string> {
  const hidden = new Set<string>();
  columns.forEach((col, index) => {
    if (!col.exportOnly && col.defaultHidden && isColumnHideable(col, index)) {
      hidden.add(col.key);
    }
  });
  return hidden;
}

export function readHiddenColumns<Row>(
  listId: string | undefined,
  userId: string | undefined,
  columns: Column<Row>[],
  addedKeys?: readonly string[],
): Set<string> {
  const defaults = defaultHiddenKeys(columns);
  if (!listId || typeof window === 'undefined') return defaults;
  try {
    // A v1 array only records hidden keys. An absent, newly introduced key
    // was never offered to this user. Only an explicit v2 choice can reveal it.
    const current = addedKeys && window.localStorage.getItem(storageKey(listId, userId, 2));
    const raw = current ?? window.localStorage.getItem(storageKey(listId, userId));
    if (!raw) return defaults;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return defaults;
    const hideableKeys = new Set(
      columns
        .map((col, idx) => (!col.exportOnly && isColumnHideable(col, idx) ? col.key : null))
        .filter((k): k is string => k !== null),
    );
    const next = new Set<string>();
    if (addedKeys && current == null) {
      for (const key of addedKeys) if (defaults.has(key)) next.add(key);
    }
    for (const item of parsed) {
      if (typeof item === 'string' && hideableKeys.has(item)) {
        next.add(item);
      }
    }
    return next;
  } catch {
    return defaults;
  }
}

export function writeHiddenColumns(
  listId: string | undefined,
  userId: string | undefined,
  hidden: ReadonlySet<string>,
  version = 1,
): void {
  if (!listId || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey(listId, userId, version), JSON.stringify([...hidden]));
  } catch {
    // Storage is an enhancement; column toggles still work in-session when denied.
  }
}

/**
 * Per-person, per-list column visibility persisted to localStorage (v1).
 * Returns `hiddenColumns` for `DataTable` and `columnsConfig` for `ListPage` / `ColumnChooser`.
 */
export function useColumnVisibility<Row>(
  listId: string | undefined,
  columns: Column<Row>[],
  userIdOverride?: string,
  /** Newly added default-hidden columns absent from legacy preferences. */
  addedKeys?: readonly string[],
) {
  const version = addedKeys ? 2 : 1;
  const authUserId = useContext(AuthContext)?.currentUser?.id;
  const userId = userIdOverride ?? authUserId;
  const displayColumns = useMemo(() => columns.filter((col) => !col.exportOnly), [columns]);
  const [hiddenColumns, setHiddenState] = useState<Set<string>>(() =>
    readHiddenColumns(listId, userId, displayColumns, addedKeys),
  );

  const identity = `${version}:${listId ?? ''}:${userId ?? 'anon'}`;
  const prevIdentity = useRef(identity);
  useEffect(() => {
    if (prevIdentity.current === identity) return;
    prevIdentity.current = identity;
    setHiddenState(readHiddenColumns(listId, userId, displayColumns, addedKeys));
  }, [identity, listId, userId, displayColumns, addedKeys]);

  const setHiddenColumns = useCallback((next: Set<string>) => {
    setHiddenState(next);
    writeHiddenColumns(listId, userId, next, version);
  }, [listId, userId, version]);

  const toggleColumn = useCallback((key: string) => {
    setHiddenState((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      writeHiddenColumns(listId, userId, next, version);
      return next;
    });
  }, [listId, userId, version]);

  const resetColumns = useCallback(() => {
    const defaults = defaultHiddenKeys(displayColumns);
    setHiddenState(defaults);
    if (listId && typeof window !== 'undefined') {
      try {
        if (version === 2) writeHiddenColumns(listId, userId, defaults, version);
        else window.localStorage.removeItem(storageKey(listId, userId));
      } catch {
        // ignore
      }
    }
  }, [displayColumns, listId, userId, version]);

  const chooserItems = useMemo<ColumnChooserItem[]>(
    () =>
      displayColumns.map((col, index) => ({
        key: col.key,
        label: columnChooserLabel(col),
        locked: !isColumnHideable(col, index),
        ...(col.group ? { group: col.group } : {}),
      })),
    [displayColumns],
  );

  const columnsConfig = useMemo<ListColumnsConfig>(
    () => ({
      listId: listId ?? '',
      columns: chooserItems,
      hiddenKeys: hiddenColumns,
      onChange: setHiddenColumns,
      onReset: resetColumns,
    }),
    [listId, chooserItems, hiddenColumns, setHiddenColumns, resetColumns],
  );

  return {
    hiddenColumns,
    setHiddenColumns,
    toggleColumn,
    resetColumns,
    columnsConfig,
  };
}
