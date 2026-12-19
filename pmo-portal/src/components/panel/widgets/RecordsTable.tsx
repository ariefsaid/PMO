import React, { useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { DataTable, type Column, type SortState } from '@/src/components/templates/table/DataTable';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import type { RecordsTableWidget as RecordsTablePayload } from '@/src/lib/agent/widgets/schema';

type NumberedRow = Record<string, unknown> & { __assistantRowNumber: number };

function safeInternalHref(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length === 0 || value.startsWith('//')) return undefined;
  try {
    const url = new URL(value, window.location.origin);
    return url.origin === window.location.origin && (value.startsWith('/') || !/^[a-z][a-z\d+.-]*:/i.test(value))
      ? value
      : undefined;
  } catch {
    return undefined;
  }
}

function rowIdentity(row: NumberedRow): string {
  return typeof row.id === 'string' || typeof row.id === 'number'
    ? String(row.id)
    : JSON.stringify(row);
}

export function RecordsTable({ widget }: { widget: RecordsTablePayload }): React.ReactElement {
  const { t } = useTranslation('assistantPanel');
  const navigate = useNavigate();
  const id = useId().replace(/:/g, '');
  const [sort, setSort] = useState<SortState | undefined>();
  const [isOverflowing, setIsOverflowing] = useState(false);
  const rows = useMemo<NumberedRow[]>(
    () => widget.rows.map((row, index) => ({ ...row, __assistantRowNumber: index + 1 })),
    [widget.rows],
  );
  const sortedRows = useMemo(() => {
    const ordered = sort ? [...rows].sort((left, right) => {
      const leftValue = left[sort.key];
      const rightValue = right[sort.key];
      const comparison = typeof leftValue === 'number' && typeof rightValue === 'number'
        ? leftValue - rightValue
        : String(leftValue ?? '').localeCompare(String(rightValue ?? ''), undefined, { numeric: true, sensitivity: 'base' });
      return sort.dir === 'asc' ? comparison : -comparison;
    }) : rows;
    return ordered.map((row, index) => ({ ...row, __assistantRowNumber: index + 1 }));
  }, [rows, sort]);
  const columns = useMemo<Column<NumberedRow>[]>(
    () => widget.columns.map((column, index) => ({
        key: column.key,
        header: column.label,
        cell: (row: NumberedRow) => {
          const value = row[column.key];
          if (value === null || value === undefined) return <span className="text-muted-foreground">—</span>;
          const text = typeof value === 'string' || typeof value === 'number' ? String(value) : t('recordsTable.value', 'Record');
          const content = column.key.toLowerCase() === 'status'
            ? <StatusPill variant="neutral">{text}</StatusPill>
            : <span className="break-words">{text}</span>;
          if (index === 0) {
            return (
              <span className="flex items-baseline gap-2">
                <span aria-hidden className="shrink-0 text-xs tabular-nums text-muted-foreground">{row.__assistantRowNumber}</span>
                {content}
              </span>
            );
          }
          return content;
        },
        ...(column.key.toLowerCase() === 'status' ? { kind: 'status' as const } : { kind: index === 0 ? 'primary' as const : 'text' as const }),
        ...(index === 0 ? { rowHeader: true } : {}),
        sortKey: column.key,
      })),
    [t, widget.columns],
  );

  const hrefKey = widget.hrefKey ?? 'href';
  const rowLabelKey = widget.columns[0]?.key;
  const rowLabel = (row: NumberedRow) => {
    const href = safeInternalHref(row[hrefKey]);
    return href ? `Open ${String(row[rowLabelKey ?? ''] ?? t('recordsTable.value', 'Record'))}` : '';
  };

  return (
    <section aria-label={widget.caption ?? t('recordsTable.label', 'Records table')}>
      {widget.caption && <h3 className="mb-1 text-panel font-semibold text-muted-foreground">{widget.caption}</h3>}
      <div className="relative">
        <DataTable
          rows={sortedRows}
          columns={columns}
          rowKey={rowIdentity}
          onActivate={(row: NumberedRow) => {
            const href = safeInternalHref(row[hrefKey]);
            if (href) navigate(href);
          }}
          rowLabel={rowLabel}
          rowHref={(row: NumberedRow) => safeInternalHref(row[hrefKey])}
          sort={sort}
          onSort={(key) => setSort((current) => ({ key, dir: current?.key === key && current.dir === 'asc' ? 'desc' : 'asc' }))}
          tableId={`assistant-records-table-${id}`}
          accessibleName={widget.caption ?? t('recordsTable.label', 'Records table')}
          onOverflowChange={setIsOverflowing}
          embedded
          compactRows
        />
        {isOverflowing && (
          <div
            data-testid="data-table-widget-scroll-mask"
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-r from-transparent to-card"
          />
        )}
      </div>
    </section>
  );
}
