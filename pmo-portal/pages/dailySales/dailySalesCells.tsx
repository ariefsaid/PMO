import React from 'react';
import type { TFunction } from 'i18next';
import { Icon } from '@/src/components/blocks/Icon';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import type { DailySalesRow } from '@/src/lib/dailySales/contract';
import { amountOf, DASH, STATUS_KEY, timeRange } from './dailySalesWords';

/** The cells of the daily sales table. Money has three forms (contract.ts); a hidden cell is a lock, never empty, "No rate" or 0 (INV-4). */
const STATUS_VARIANT = { waiting_check: 'warn', submitted: 'warn', returned: 'neutral', validated: 'won' } as const;

export function LockedCell({ t }: { t: TFunction }) {
  return (
    <span className="inline-flex items-center justify-end gap-1 text-muted-foreground" data-testid="money-hidden">
      <Icon name="lock" className="size-4" aria-hidden="true" />
      <span className="sr-only">{t('figures.notShown')}</span>
    </span>
  );
}

export function RateCell({ row, t }: { row: DailySalesRow; t: TFunction }) {
  if (row.money_hidden) return <LockedCell t={t} />;
  if (row.no_rate) return <StatusPill variant="warn">{t('row.noRate')}</StatusPill>;
  return <>{row.rate == null ? DASH : amountOf(row, row.rate)}</>;
}

export function RevenueCell({ row, t }: { row: DailySalesRow; t: TFunction }) {
  if (row.money_hidden) return <LockedCell t={t} />;
  // Contract rule (contract.ts): a null revenue is a dash and a 0 revenue is "0", a line that earns nothing.
  if (row.revenue == null) return <>{DASH}</>;
  return <>{amountOf(row, row.revenue)}</>;
}

/** The primary cell: the contract item, or what a line without an item says about itself. */
export function ItemCell({ row, t }: { row: DailySalesRow; t: TFunction }) {
  const lineless = row.line_id === null;
  const title = lineless ? t('row.noLines') : row.contract_item_name ?? row.description ?? DASH;
  const sub: React.ReactNode = lineless
    ? [timeRange(row) || (row.hours != null ? t('row.hours', { hours: row.hours }) : ''), row.note].filter(Boolean).join(' · ') || null
    : row.removed ? <span className="text-destructive-text">{t('row.removed')}</span>
      : row.contract_item_name ? null
        : row.quantity == null ? t('row.noQuantity') : <span className="text-warning-text">{t('row.noItem')}</span>;
  return (
    <span className="flex min-w-0 flex-col">
      <span className={row.removed ? 'line-through' : undefined}>{title}</span>
      {sub && <span className="text-label text-muted-foreground">{sub}</span>}
    </span>
  );
}

export function StatusCell({ row, t }: { row: DailySalesRow; t: TFunction }) {
  return (
    <span className="flex flex-col items-start gap-1">
      <StatusPill variant={STATUS_VARIANT[row.status]}>{t(STATUS_KEY[row.status])}</StatusPill>
      {row.correction_waiting && <span className="text-label text-muted-foreground">{t('status.correctionWaiting')}</span>}
    </span>
  );
}
