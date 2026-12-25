import React, { useState } from 'react';
import { breakdownTotals } from '@/src/lib/breakdownTotals';
import { formatQuantity } from '@/src/lib/stockFormat';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import { Button } from '@/src/components/blocks/ActionButton';
import { BreakdownTable, type BreakdownTableRow } from '@/src/components/blocks/BreakdownTable';

export interface BreakdownItem {
  key: string;
  label: React.ReactNode;
  quantity: React.ReactNode;
  actual?: React.ReactNode;
  lines?: ReadonlyArray<{ key: string; content: React.ReactNode }>;
  detail?: React.ReactNode;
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
  /** Called when the category opens, so a page can read the lines it shows only then. */
  onOpen?: () => void;
}> = ({ title, itemLabel, quantityLabel, actualLabel, categoryQuantity, categoryActual, showAllLabel, items, testId, onOpen }) => {
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [openItems, setOpenItems] = useState<string[]>([]);
  const [showAll, setShowAll] = useState<string[]>([]);
  const toggle = (key: string, setter: React.Dispatch<React.SetStateAction<string[]>>) =>
    setter((old) => old.includes(key) ? old.filter((value) => value !== key) : [...old, key]);
  const rows: BreakdownTableRow[] = [{ key: 'category', label: title, expandable: true, expanded: categoryOpen, onToggle: () => { if (!categoryOpen) onOpen?.(); setCategoryOpen(!categoryOpen); }, cells: { quantity: categoryQuantity, actual: categoryActual } }];
  if (categoryOpen) for (const item of items) {
    const open = openItems.includes(item.key);
    rows.push({ key: item.key, depth: 1, label: item.label, expandable: true, expanded: open, onToggle: () => toggle(item.key, setOpenItems), cells: { quantity: item.quantity, actual: item.actual } });
    if (open) {
      const allLines = item.lines ?? [];
      const lines = showAll.includes(item.key) ? allLines : allLines.slice(0, 4);
      if (item.detail) rows.push({ key: `${item.key}:detail`, depth: 2, label: item.detail, cells: {} });
      rows.push(...lines.map((line): BreakdownTableRow => ({ key: `${item.key}:${line.key}`, depth: 2, label: line.content, cells: {} })));
      if (allLines.length > 4 && !showAll.includes(item.key)) rows.push({ key: `${item.key}:more`, depth: 2, label: <Button variant="ghost" className="h-auto min-h-11 justify-start px-0 text-left text-primary-text underline" onClick={() => toggle(item.key, setShowAll)}>{showAllLabel}</Button>, cells: {} });
    }
  }
  return <BreakdownTable testId={testId} tableId={testId ?? 'expandable-breakdown'} caption={title} firstColumn={itemLabel}
    columns={actualLabel ? ['quantity', 'actual'] : ['quantity']}
    columnLabels={{ plan: '', difference: '', status: '', quantity: quantityLabel, actual: actualLabel ?? '' }} rows={rows} />;
};
