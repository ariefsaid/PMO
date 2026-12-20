import React, { useState } from 'react';
import { sumDecimal } from '@/src/lib/exactDecimal';
import { formatQuantity } from '@/src/lib/stockFormat';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import { DataTable, type Column } from '@/src/components/templates/table';

interface BreakdownRow { key: string; head: React.ReactNode; quantity: React.ReactNode; actual?: React.ReactNode }

export interface BreakdownItem {
  key: string;
  label: React.ReactNode;
  quantity: React.ReactNode;
  actual?: React.ReactNode;
  lines?: ReadonlyArray<{ key: string; content: React.ReactNode }>;
  detail?: React.ReactNode;
}

/** Totals use only complete authoritative rows and never combine unlike units. */
export function breakdownTotals(rows: ReadonlyArray<{ unit: string; value: string | number | null | undefined }>, complete = true): Array<{ unit: string; value: string }> | null {
  if (!complete || rows.some((row) => !row.unit || row.value == null || !/^-?\d+(?:\.\d+)?$/.test(String(row.value)))) return null;
  const grouped = new Map<string, string[]>();
  for (const row of rows) {
    const values = grouped.get(row.unit) ?? [];
    values.push(String(row.value));
    grouped.set(row.unit, values);
  }
  return [...grouped].map(([unit, values]) => ({ unit, value: sumDecimal(values, values.reduce((scale, v) => Math.max(scale, (v.split('.')[1] ?? '').length), 0)) }));
}

export function BreakdownQuantity({ rows, complete = true }: { rows: ReadonlyArray<{ unit: string; value: string | number | null | undefined }>; complete?: boolean }) {
  const totals = breakdownTotals(rows, complete);
  return totals ? <span>{totals.map(({ unit, value }) => <span className="block whitespace-nowrap" key={unit}>{formatQuantity(value, getNumberLocale())} {unit}</span>)}</span> : <span>—</span>;
}

/** A category opens to items and each item to its source lines. Quantities with different units stay separate. */
export const ExpandableBreakdown: React.FC<{
  title: string;
  itemLabel: string;
  quantityLabel: string;
  actualLabel?: string;
  categoryQuantity: React.ReactNode;
  categoryActual?: React.ReactNode;
  showAllLabel: string;
  items: ReadonlyArray<BreakdownItem>;
  testId?: string;
}> = ({ title, itemLabel, quantityLabel, actualLabel, categoryQuantity, categoryActual, showAllLabel, items, testId }) => {
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [openItems, setOpenItems] = useState<string[]>([]);
  const [showAll, setShowAll] = useState<string[]>([]);
  const toggle = (key: string, setter: React.Dispatch<React.SetStateAction<string[]>>) =>
    setter((old) => old.includes(key) ? old.filter((value) => value !== key) : [...old, key]);
  const rows: BreakdownRow[] = [{ key: 'category', head: <button type="button" className="min-h-11 text-left" aria-expanded={categoryOpen} onClick={() => setCategoryOpen(!categoryOpen)}><span aria-hidden="true">{categoryOpen ? '▾' : '▸'} </span>{title}</button>, quantity: categoryQuantity, actual: categoryActual }];
  if (categoryOpen) for (const item of items) {
    const open = openItems.includes(item.key);
    rows.push({ key: item.key, head: <button type="button" className="min-h-11 pl-4 text-left" aria-expanded={open} onClick={() => toggle(item.key, setOpenItems)}><span aria-hidden="true">{open ? '▾' : '▸'} </span>{item.label}</button>, quantity: item.quantity, actual: item.actual });
    if (open) {
      const allLines = item.lines ?? [];
      const lines = showAll.includes(item.key) ? allLines : allLines.slice(0, 4);
      if (item.detail) rows.push({ key: `${item.key}:detail`, head: <div className="pl-8">{item.detail}</div>, quantity: null });
      rows.push(...lines.map((line) => ({ key: `${item.key}:${line.key}`, head: <span className="block pl-8">{line.content}</span>, quantity: null })));
      if (allLines.length > 4 && !showAll.includes(item.key)) rows.push({ key: `${item.key}:more`, head: <button type="button" className="min-h-11 pl-8 text-left text-primary-text underline" onClick={() => toggle(item.key, setShowAll)}>{showAllLabel}</button>, quantity: null });
    }
  }
  const columns: Column<BreakdownRow>[] = [
    { key: 'head', header: itemLabel, rowHeader: true, cell: (row) => row.head },
    { key: 'quantity', header: quantityLabel, align: 'num', cell: (row) => row.quantity },
    ...(actualLabel ? [{ key: 'actual', header: actualLabel, keepWhenBlank: true, align: 'num' as const, cell: (row: BreakdownRow) => row.actual ?? null }] : []),
  ];
  return <div data-testid={testId}><DataTable<BreakdownRow> embedded sortable={false} compactRows rows={rows} columns={columns} rowKey={(row) => row.key} tableId={testId ?? 'expandable-breakdown'} accessibleName={title} /></div>;
};
