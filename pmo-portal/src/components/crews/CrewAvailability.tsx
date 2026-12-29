import React from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/src/lib/ui/cn';
import { formatDay } from '@/src/lib/format';
import type { CrewAvailabilityRow } from '@/src/lib/repositories/crews';

/** Free, or busy with the work order and its end date. The words carry the meaning; the dot and colour repeat it. */
export const CrewBusy: React.FC<{ busy: CrewAvailabilityRow['busy'] }> = ({ busy }) => {
  const { t } = useTranslation('crews');
  const name = busy?.name ?? t('crews:anotherWorkOrder', 'another work order');
  return (
    <span className={cn('inline-flex items-baseline gap-1.5', busy ? 'text-warning-foreground' : 'text-success-text')}>
      <span aria-hidden="true" className="size-1.5 shrink-0 self-center rounded-full bg-current" />
      <span className="min-w-0">
        {!busy ? t('crews:availability.free', 'Free')
          : busy.until ? t('crews:availability.busyTo', 'Busy on {{name}} to {{date}}', { name, date: formatDay(busy.until) })
          : t('crews:availability.busyOpen', 'Busy on {{name}}, no end date', { name })}
      </span>
    </span>
  );
};

export const NoPeoplePlaced: React.FC = () => {
  const { t } = useTranslation('crews');
  return <span className="text-warning-foreground">{t('crews:availability.noPeople', 'No people placed')}</span>;
};

export const AvailabilityUnknown: React.FC = () => {
  const { t } = useTranslation('crews');
  return <span className="text-muted-foreground">{t('crews:availability.unknown', 'Availability unknown')}</span>;
};
