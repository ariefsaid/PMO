/**
 * HydratedPrimitive — extracted from UserViewRenderer (D5, CV-OD-003).
 *
 * Resolves the kit primitive component and hydrates it with data + static props.
 * Defensive: unknown props are silently ignored; missing required props use defaults.
 *
 * Shared between:
 *   - UserViewRenderer (I3 route page)
 *   - ArtifactSlot (A4 panel artifact — FR-CV-013)
 *
 * Behavior-preserving extraction — no logic changes from UserViewRenderer.
 * NFR-CV-LAYER: imports only from src/lib/viewspec/ and src/components/ui/.
 */
import React from 'react';
import { useProjectStatusLabel } from '@/src/hooks/useProjectStatusLabel';
import { useTranslation } from 'react-i18next';
import { KPITile } from '@/src/components/blocks/figures';
import { DataTable, type Column } from '@/src/components/templates/table/DataTable';
import { AutoPagedDataTable } from '@/src/components/templates/table/AutoPagedDataTable';
import { ListPage } from '@/src/components/templates/ListPage';
import { StatTiles } from '@/src/components/blocks/figures';
import { Funnel } from '@/src/components/blocks/Funnel';
import { ProgressBar, type ProgressTone } from '@/src/components/blocks/figures';
import { Card } from '@/src/components/blocks/Card';
import { StatusBarChart } from '@/src/components/dashboard/StatusBarChart';
import { chartTheme } from '@/src/components/blocks/figures';
import { registry } from '@/src/lib/viewspec/registry';
import type { ViewRows } from '@/src/lib/viewspec/executor';
import type { CompiledPanel } from '@/src/lib/viewspec/types';
import type { IconName } from '@/src/components/blocks/Icon';
import { formatDateOnly, formatNumber } from '@/src/lib/format';

/** A date-only ISO string — the one string shape a built view renders as a date. */
const ISO_DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * #2089 (WIG, Locale & i18n) — a built view's values go through the app's formatters: a number
 * renders grouped in the viewer's locale, a date-only ISO string renders as a date, and anything
 * else (names, codes, numeric-looking code strings) stays verbatim — a code like `4100` must
 * never be regrouped into `4,100` by a value-shape guess.
 */
function formatPrimitiveCellValue(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'number' && Number.isFinite(value)) return formatNumber(value);
  if (typeof value === 'string' && ISO_DATE_ONLY.test(value)) return formatDateOnly(value);
  return String(value);
}

/** #2089: a DB column name is not a heading — `total_value` reads "total value". */
function humaniseColumnHeader(column: string): string {
  return column.replace(/_/g, ' ');
}

/**
 * Derives the category (label) and metric (value) columns from the compiled query.
 * The group-by is the category; the aggregate alias (or the first non-category select)
 * is the metric. Scalar primitives (ProgressBar) read the metric column from the first row.
 */
function categoryMetricCols(panel: CompiledPanel): { labelCol: string; valueCol: string } {
  const q = panel.compiledQuery;
  const labelCol = q.resolvedGroupBy ?? q.resolvedSelect[0];
  const valueCol =
    q.resolvedAggregate?.alias ??
    q.resolvedSelect.find((c) => c !== labelCol) ??
    q.resolvedSelect[0];
  return { labelCol, valueCol };
}

/**
 * Renders a CompiledPanel with its hydrated data as the appropriate kit primitive.
 * Should only be called after compileCompositionSpec has validated the spec.
 */
export function HydratedPrimitive({
  panel,
  data,
  listFrame,
}: {
  panel: CompiledPanel;
  data: ViewRows;
  listFrame?: { title: string; description?: string; action?: React.ReactNode; emptyTitle?: string };
}): React.ReactElement | null {
  const { t } = useTranslation();
  const statusLabel = useProjectStatusLabel();
  const descriptor = registry.get(panel.primitive);
  if (!descriptor) {
    // Should never happen: compileCompositionSpec already validated the primitive.
    return null;
  }

  const props = panel.props ?? {};

  switch (panel.primitive) {
    case 'KPITile': {
      const row = data[0] as Record<string, unknown> | undefined;
      const alias = panel.compiledQuery.resolvedAggregate?.alias;
      const value = alias != null ? row?.[alias] : row?.[panel.compiledQuery.resolvedSelect[0]];
      return (
        <KPITile
          icon={((props.icon as IconName | undefined) ?? 'doc') as IconName}
          tone={(props.tone as 'blue' | 'violet' | 'amber' | 'red' | 'green' | undefined) ?? 'blue'}
          label={(props.label as string | undefined) ?? panel.id}
          value={value as React.ReactNode}
          negative={props.negative as boolean | undefined}
          help={props.help as string | undefined}
          vs={props.vs as string | undefined}
        />
      );
    }
    case 'DataTable': {
      const rows = data as Record<string, unknown>[];
      const columns: Column<Record<string, unknown>>[] =
        panel.compiledQuery.resolvedSelect.map((col) => ({
          key: col,
          // A saved view has no column kinds: the name column is the one that takes the free width.
          ...(/^(name|title)$/i.test(col) ? { kind: 'primary' as const } : {}),
          header: t(`viewBuilder:fieldLabels.${col}`, humaniseColumnHeader(col).replace(/^./, (letter) => letter.toUpperCase())),
          cell: (row) => formatPrimitiveCellValue(row[col]),
        }));
      // The table stops at the row cap. Say so with the words the capped lists use (`ListPage`, #2480).
      const cutNotice = data.total === undefined ? null : (
        <p role="status" className="mb-2 text-control text-muted-foreground">
          {t('common:ui.listPage.showingOf', 'Showing {{count}} of {{total}}', { count: rows.length, total: data.total })}
        </p>
      );
      if (listFrame) return <SavedViewTable rows={rows} columns={columns} panelId={panel.id} notice={cutNotice} {...listFrame} />;
      return (
        <>
        {cutNotice}
        <DataTable
          rows={rows}
          columns={columns}
          rowKey={(row) => String(row.id ?? JSON.stringify(row))}
        tableId={`dashboard-${panel.id.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-table`} />
        </>
      );
    }
    case 'StatTiles': {
      const { labelCol, valueCol } = categoryMetricCols(panel);
      const tiles = (data as Record<string, unknown>[]).map((row) => ({
        label: panel.compiledQuery.entity === 'projects' && labelCol === 'status' ? statusLabel(String(row[labelCol]) as Parameters<typeof statusLabel>[0]) : String(row[labelCol] ?? ''),
        value: formatPrimitiveCellValue(row[valueCol]),
      }));
      return <StatTiles tiles={tiles} columns={(props.columns as number | undefined) ?? (tiles.length % 4 === 0 ? 4 : tiles.length % 3 === 0 ? 3 : 2)} />;
    }
    case 'Funnel': {
      const { labelCol, valueCol } = categoryMetricCols(panel);
      const rows = data as Record<string, unknown>[];
      const nums = rows.map((r) => Number(r[valueCol])).filter((n) => Number.isFinite(n));
      const max = nums.length ? Math.max(...nums) : 0;
      const stages = rows.map((row) => {
        const n = Number(row[valueCol]);
        return {
          name: String(row[labelCol] ?? ''),
          value: String(row[valueCol] ?? ''),
          barPct: max > 0 && Number.isFinite(n) ? Math.round((n / max) * 100) : undefined,
        };
      });
      return <Funnel stages={stages} selectedIndex={props.selectedIndex as number | undefined} />;
    }
    case 'StatusBarChart': {
      const { labelCol, valueCol } = categoryMetricCols(panel);
      const rows = data as Record<string, unknown>[];
      const known = rows.filter((row) => row[valueCol] != null && row[valueCol] !== '' && Number.isFinite(Number(row[valueCol])));
      const unknown = rows.length - known.length;
      if (rows.length === 0) return <span aria-label={t('dashboard:valueUnknown', 'Value unknown')}>—</span>;
      const chartData = known.map((row) => ({
        status: String(row[labelCol] ?? ''),
        count: Number(row[valueCol]),
      }));
      // Deterministic status→series-token tone — cycles the DESIGN.md chart palette
      // (never a raw hex); the same status maps to the same tone across renders.
      const seriesTokens = Object.values(chartTheme.series);
      const statuses = Array.from(new Set(chartData.map((d) => d.status)));
      const toneFor = (status: string) =>
        seriesTokens[Math.max(0, statuses.indexOf(status)) % seriesTokens.length];
      return (
        <>
        {chartData.length > 0 && <StatusBarChart
          data={chartData}
          toneFor={toneFor}
          label={(props.label as string | undefined) ?? panel.compiledQuery.entity}
          noun={(props.noun as string | undefined) ?? 'records'}
          height={props.height as number | undefined}
        />}
        {unknown > 0 && <p>{t('dashboard:unknownValues', { defaultValue: '{{count}} values unknown', count: unknown })}</p>}
        </>
      );
    }
    case 'ProgressBar': {
      const { valueCol } = categoryMetricCols(panel);
      const first = (data as Record<string, unknown>[])[0];
      const raw = first?.[valueCol];
      if (raw == null || raw === '' || !Number.isFinite(Number(raw))) return <span aria-label={t('dashboard:valueUnknown', 'Value unknown')}>—</span>;
      const value = Number(raw);
      return (
        <ProgressBar
          value={value}
          tone={props.tone as ProgressTone | undefined}
          showValue={(props.showValue as boolean | undefined) ?? true}
          aria-label={(props['aria-label'] as string | undefined) ?? panel.id}
        />
      );
    }
    case 'Card': {
      const first = (data as Record<string, unknown>[])[0] ?? {};
      const title = props.title as string | undefined;
      return (
        <Card>
          {title && <div className="mb-2 text-[13px] font-semibold text-foreground">{title}</div>}
          <dl className="flex flex-col gap-1 text-[13px]">
            {panel.compiledQuery.resolvedSelect.map((col) => (
              <div key={col} className="flex justify-between gap-3">
                <dt className="text-muted-foreground">{humaniseColumnHeader(col)}</dt>
                <dd className="font-medium text-foreground">{formatPrimitiveCellValue(first[col])}</dd>
              </div>
            ))}
          </dl>
        </Card>
      );
    }
    default:
      // Interim JSON fallback for any primitive not yet given a hydration case.
      // (All registry primitives are now wired; this guards future additions.)
      return (
        <pre role="region" tabIndex={0} aria-label={(props['aria-label'] as string | undefined) ?? panel.id} className="overflow-auto rounded p-3 text-[12px]">
          {JSON.stringify(data, null, 2)}
        </pre>
      );
  }
}

function SavedViewTable({ rows, columns, panelId, notice, title, description, action, emptyTitle }: {
  rows: Record<string, unknown>[];
  columns: Column<Record<string, unknown>>[];
  panelId: string;
  notice: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  emptyTitle?: string;
}) {
  const { t } = useTranslation();
  const [search, setSearch] = React.useState('');
  const query = search.trim().toLocaleLowerCase();
  const filtered = query ? rows.filter((row) => columns.some((column) => formatPrimitiveCellValue(row[column.key]).toLocaleLowerCase().includes(query))) : rows;
  const label = t('viewBuilder:renderer.searchRows', 'Search results');
  return <ListPage title={title} count={filtered.length} countLine={t('viewBuilder:renderer.resultCount', { count: filtered.length })} headerSubtitle={description} primaryAction={action} banner={notice}
    searchConfig={{ value: search, onChange: setSearch, ariaLabel: label, placeholder: label }}>
    <AutoPagedDataTable rows={filtered} columns={columns} state={rows.length === 0 ? 'empty' : undefined} emptyTitle={emptyTitle} rowKey={(row) => String(row.id ?? JSON.stringify(row))}
      tableId={`dashboard-${panelId.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-table`} />
  </ListPage>;
}
