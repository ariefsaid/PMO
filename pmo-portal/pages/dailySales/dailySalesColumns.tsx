import React from 'react';
import type { TFunction } from 'i18next';
import type { Column } from '@/src/components/templates/table';
import { withCurrencyColumn } from '@/src/components/export/withCurrencyColumn';
import { formatDay, formatNumberExact } from '@/src/lib/format';
import { ItemCell, RateCell, RevenueCell, StatusCell } from './dailySalesCells';
import { DASH, STATUS_KEY, timeRange, unitLabel } from './dailySalesWords';
import type { DailySalesColumnDef, DailySalesMoneyAccess, DailySalesRow } from '@/src/lib/dailySales/contract';

/**
 * The columns of the daily sales table AND its file (REQ-35, REQ-36): one description, so the screen and the export
 * cannot drift. Money has three forms (contract.ts). A hidden cell is a lock with the words "Not shown" for a screen
 * reader and the text "Not shown" in the file. It is never empty, never "No rate" and never 0 (INV-4).
 */

export type DailySalesColumnGroup = 'org' | 'item' | 'money' | 'report';
/** Organisation columns come first in the chooser, then the item and quantity, the money and the report. */
const GROUP_KEY: Record<DailySalesColumnGroup, string> = { org: 'columns.groupOrg', item: 'columns.groupItem', money: 'columns.groupMoney', report: 'columns.groupReport' };
export const columnGroupOrder = (t: TFunction): string[] => (['org', 'item', 'money', 'report'] as const).map((g) => t(GROUP_KEY[g]));

export interface DailySalesColumnOptions {
  /** `none`: the money columns do not exist (INV-4). */
  moneyAccess: DailySalesMoneyAccess;
  /** The list covers several projects: the project column shows, with the work order below it (REQ-35). */
  showProject: boolean;
  /** The table is not grouped by day: the date shows as a column. */
  showDate: boolean;
  definitions: readonly DailySalesColumnDef[];
}

/** The file's text for a money cell. A hidden cell is "Not shown", never empty. Numbers stay numbers, and 0 stays 0. */
export function rateExport(row: DailySalesRow, t: TFunction): string | number {
  if (row.money_hidden) return t('figures.notShown');
  if (row.no_rate) return t('row.noRate');
  return row.rate ?? DASH;
}
export function revenueExport(row: DailySalesRow, t: TFunction): string | number {
  if (row.money_hidden) return t('figures.notShown');
  return row.revenue ?? DASH;
}

const stageText = (row: DailySalesRow) => [row.stage_label, row.stage_weight_pct != null ? `${row.stage_weight_pct}%` : null].filter(Boolean).join(' ');
const quantityOf = (row: DailySalesRow) => (row.quantity == null ? DASH : formatNumberExact(row.quantity));

export function dailySalesColumns(t: TFunction, opts: DailySalesColumnOptions): Column<DailySalesRow>[] {
  const group = (g: DailySalesColumnGroup): Pick<Column<DailySalesRow>, 'group'> => ({ group: t(GROUP_KEY[g]) });
  // A column a person chose stays on screen even when every loaded row is blank in it (a stage, a remark, an organisation column).
  const plain = { sortable: false, keepWhenBlank: true } as const;
  const orgColumns: Column<DailySalesRow>[] = opts.definitions.map((definition) => ({
    key: `extra:${definition.id}`, header: definition.label, label: definition.label, defaultHidden: true, ...plain, ...group('org'),
    align: definition.kind === 'number' ? 'num' : undefined,
    cell: (r) => r.extra?.[definition.id] ?? DASH,
    exportValue: (r) => r.extra?.[definition.id] ?? '',
  }));
  const money: Column<DailySalesRow>[] = opts.moneyAccess === 'none' ? [] : [
    { key: 'rate', header: t('columns.rate'), kind: 'money', ...plain, ...group('money'), cell: (r) => <RateCell row={r} t={t} />, exportValue: (r) => rateExport(r, t) },
    { key: 'revenue', header: t('columns.revenue'), kind: 'money', ...plain, ...group('money'), cell: (r) => <RevenueCell row={r} t={t} />, exportValue: (r) => revenueExport(r, t) },
  ];
  const place: Column<DailySalesRow>[] = opts.showProject
    ? [{
      key: 'project', header: t('columns.project'), label: t('columns.project'), size: 220, minSize: 200, ...plain, ...group('report'),
      cell: (r) => (<span className="flex min-w-0 flex-col"><span>{r.project_name}</span><span className="text-label text-muted-foreground">{r.work_order_label}</span></span>),
      exportValue: (r) => r.project_name,
    }, {
      key: 'workOrder', header: t('columns.workOrder'), exportOnly: true, exportValue: (r) => r.work_order_label,
      cell: (r) => r.work_order_label,
    }]
    : [{ key: 'workOrder', header: t('columns.workOrder'), ...plain, ...group('report'), cell: (r) => r.work_order_label, exportValue: (r) => r.work_order_label }];

  return [
    ...(opts.showDate ? [{ key: 'date', header: t('columns.date'), kind: 'date' as const, ...plain, hideable: false, cell: (r: DailySalesRow) => formatDay(r.work_date), exportValue: (r: DailySalesRow) => r.work_date }] : []),
    { key: 'item', header: t('columns.item'), label: t('columns.item'), kind: 'primary', size: 260, ...plain, ...group('item'), cell: (r) => <ItemCell row={r} t={t} />, primaryTitle: (r) => r.contract_item_name ?? r.description ?? '', exportValue: (r) => r.line_id === null ? [t('row.noLines'), timeRange(r), r.note].filter(Boolean).join(' · ') : r.contract_item_name ?? r.description ?? '' },
    { key: 'code', header: t('columns.code'), defaultHidden: true, ...plain, ...group('item'), cell: (r) => r.contract_item_code ?? DASH, exportValue: (r) => r.contract_item_code ?? '' },
    { key: 'stage', header: t('columns.stage'), ...plain, ...group('item'), cell: (r) => stageText(r) || '', exportValue: (r) => stageText(r) },
    ...place,
    { key: 'foreman', header: t('columns.foreman'), ...plain, ...group('report'), cell: (r) => r.foreman_name ?? DASH, exportValue: (r) => r.foreman_name ?? '' },
    { key: 'crew', header: t('columns.crew'), defaultHidden: true, ...plain, ...group('report'), cell: (r) => r.crew_name ?? DASH, exportValue: (r) => r.crew_name ?? '' },
    { key: 'times', header: t('columns.times'), defaultHidden: true, ...plain, ...group('report'), cell: (r) => timeRange(r) || DASH, exportValue: (r) => timeRange(r) },
    { key: 'reported', header: t('columns.reported'), kind: 'number', defaultHidden: opts.moneyAccess !== 'none', ...plain, ...group('item'), cell: (r) => (r.reported_quantity == null ? DASH : formatNumberExact(r.reported_quantity)), exportValue: (r) => r.reported_quantity ?? '' },
    { key: 'quantity', header: t('columns.quantity'), kind: 'number', ...plain, ...group('item'), cell: (r) => quantityOf(r), exportValue: (r) => r.quantity ?? '' },
    { key: 'unit', header: t('columns.unit'), ...plain, ...group('item'), cell: (r) => unitLabel(r.unit), exportValue: (r) => r.unit ?? '' },
    { key: 'subArea', header: t('columns.subArea'), defaultHidden: true, ...plain, ...group('item'), cell: (r) => r.sub_area ?? DASH, exportValue: (r) => r.sub_area ?? '' },
    { key: 'scope', header: t('columns.scope'), defaultHidden: true, ...plain, ...group('item'), cell: (r) => r.scope_of_work ?? DASH, exportValue: (r) => r.scope_of_work ?? '' },
    { key: 'remark', header: t('columns.remark'), defaultHidden: true, ...plain, ...group('item'), cell: (r) => r.remark ?? DASH, exportValue: (r) => r.remark ?? '' },
    ...money,
    ...orgColumns,
    { key: 'status', header: t('columns.status'), kind: 'status', size: 170, minSize: 170, ...plain, ...group('report'), cell: (r) => <StatusCell row={r} t={t} />, exportValue: (r) => `${t(STATUS_KEY[r.status])}${r.correction_waiting ? ` · ${t('status.correctionWaiting')}` : ''}` },
  ];
}

/** The date column of the file: it leads every row, shown or not (REQ-36). */
export function dateExportColumn(t: TFunction): Column<DailySalesRow> {
  return { key: 'date', header: t('columns.date'), exportOnly: true, cell: (r) => r.work_date, exportValue: (r) => r.work_date, exportType: 'date' };
}

/** The columns of the file: the date first, then the columns the person has on screen, in screen order. */
export function exportColumnsOf(columns: Column<DailySalesRow>[], hidden: ReadonlySet<string>, t: TFunction): Column<DailySalesRow>[] {
  const withCurrency = (shown: Column<DailySalesRow>[]) => {
    // FR-L10N-052: money in a file carries the currency of its own row beside it, so a sum never adds two currencies.
    // A hidden row says "Not shown" there, since a currency is a fact about money the person may not see.
    const currencyOf = (row: DailySalesRow) => (row.money_hidden ? t('figures.notShown') : row.currency ?? '');
    const after = shown.some((c) => c.key === 'revenue') ? 'revenue' : 'rate';
    return withCurrencyColumn(shown, after, currencyOf);
  };
  // The work order of a multi-project list is written beside the project, so it follows the project column.
  const shown = columns.filter((c) => c.key !== 'date' && (c.exportOnly ? !hidden.has('project') : !hidden.has(c.key)));
  return [dateExportColumn(t), ...withCurrency(shown)];
}
