import React from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/src/components/shadcn/badge';
import { Button } from '@/src/components/blocks/ActionButton';
import { ListState } from '@/src/components/blocks/ListState';
import { useEquipmentMetrics } from '@/src/hooks/useEquipmentAvailability';
import { formatDay, formatWeekdayShort } from '@/src/lib/format';
import { daysInPeriod, fromIso } from './equipmentWeek';

/** The longest period `equipment_metrics` answers day by day. */
const MAX_DAYS = 93;

/** The days of a checked rental period that have no status, which the check counts as rented (#3862). Display only.
 *  A day still to come is left out: nobody can record its status yet. */
export function UnrecordedDays({ assetId, from, to, today, onOpenStatus }: { assetId: string; from: string; to: string; today: string; onOpenStatus?: (assetId: string) => void }) {
  const { t } = useTranslation();
  const headingId = React.useId();
  const tooLong = daysInPeriod(from, to) > MAX_DAYS;
  const metrics = useEquipmentMetrics(assetId ? [assetId] : [], from, to, 'day', !tooLong);
  if (tooLong) return <p className="mt-3 text-muted-foreground">{t('equipment:availability.unrecordedTooLong', 'The list of days without a status is shown for periods up to 93 days')}</p>;
  if (metrics.isError) return <ListState quiet variant="error" className="mt-3" title={t('equipment:availability.unrecordedError', 'The days without a status could not be loaded.')}
    retrying={metrics.isFetching} onRetry={() => void metrics.refetch()} />;
  const days = (metrics.data ?? []).filter((m) => m.unrecorded_days === 1 && m.bucket_start <= today).map((m) => m.bucket_start);
  if (days.length === 0) return null;
  return <div className="mt-4">
    <h3 id={headingId} className="font-semibold">{t('equipment:availability.unrecordedList', { count: days.length, defaultValue_one: '{{count}} day with no status, counted as a rented day', defaultValue_other: '{{count}} days with no status, counted as rented days' })}</h3>
    <p className="mt-0.5 mb-2 text-muted-foreground">{t('equipment:availability.unrecordedHint', 'Only recorded down days are deducted. Record the status if the machine was idle on these days.')}</p>
    <ul aria-labelledby={headingId} className="flex flex-wrap items-center gap-2">
      {days.map((d) => <li key={d}><Badge variant="outline" className="h-7 px-2.5 text-sm font-normal tabular-nums">{`${formatWeekdayShort(fromIso(d))} ${formatDay(d)}`}</Badge></li>)}
    </ul>
    {onOpenStatus && <Button variant="ghost" size="sm" className="mt-2 px-0 text-primary-text underline underline-offset-2" onClick={() => onOpenStatus(assetId)}>{t('equipment:availability.openStatus', 'Record status for this machine')}</Button>}
  </div>;
}
