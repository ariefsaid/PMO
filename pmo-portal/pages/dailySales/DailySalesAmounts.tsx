import React from 'react';
import type { TFunction } from 'i18next';
import { Icon } from '@/src/components/blocks/Icon';
import { formatCurrency } from '@/src/lib/format';
import type { DailySalesAmount, DailySalesDay } from '@/src/lib/dailySales/contract';

const joinAmounts = (amounts: readonly DailySalesAmount[]) => amounts.map((a) => formatCurrency(a.amount, a.currency)).join(' + ');

export function NotShown({ t, className }: { t: TFunction; className?: string }) {
  return (
    <span className={className ?? 'inline-flex items-center gap-1 text-muted-foreground'} data-testid="money-hidden">
      <Icon name="lock" className="size-4" aria-hidden="true" />
      <span>{t('figures.notShown')}</span>
    </span>
  );
}

export type DayState = 'validated' | 'in_process';

/**
 * The day heading's right side: money of the day, over readable lines only. A day with only hidden lines shows the lock.
 * Under a status view only the amount of that state shows (`only`). On a phone the heading shows the validated amount
 * and the words "Your projects only" below it, as the picture has it.
 */
export function DayAmounts({ t, day, only, phone = false }: { t: TFunction; day: DailySalesDay | undefined; only?: DayState; phone?: boolean }) {
  if (!day || day.lines_readable === undefined) return null;
  const hidden = (day.lines_hidden ?? 0) > 0;
  if (day.lines_readable === 0 && day.lines_all > 0) return <NotShown t={t} />;
  const validated = day.validated ?? [];
  const inProcess = day.in_process ?? [];
  const zero = (other: readonly DailySalesAmount[]) => (other[0] ? [{ currency: other[0].currency, amount: 0, lines: 0 }] : []);
  const validatedText = joinAmounts(validated.length ? validated : zero(inProcess)) || '0';
  if (phone) {
    // Phone heading (picture ds-phone): one grey line, the validated amount only.
    return (
      <span className="flex flex-col items-end text-control font-normal text-muted-foreground" data-testid="daily-sales-day-amounts">
        <span>{t('day.validated')} {validatedText}</span>
        {hidden && <span className="text-label">{t('day.yourProjectsOnly')}</span>}
      </span>
    );
  }
  return (
    <span className="flex flex-wrap items-baseline justify-end gap-x-4 text-control font-normal" data-testid="daily-sales-day-amounts">
      {hidden && <span className="flex-none text-label text-muted-foreground">{t('day.yourProjectsOnly')}</span>}
      {only !== 'validated' && inProcess.length > 0 && <span className="text-muted-foreground">{t('day.inProcess')} {joinAmounts(inProcess)}</span>}
      {only !== 'in_process' && <span>{t('day.validated')} <strong className="font-semibold">{validatedText}</strong></span>}
    </span>
  );
}
