import React from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { DateField } from '@/src/components/blocks/fields';
import { ButtonGroup } from '@/src/components/shadcn/button-group';
import { Popover, PopoverContent, PopoverTrigger } from '@/src/components/shadcn/popover';
import { formatDay, formatMonthYear } from '@/src/lib/format';
import { monthStart, shiftMonth } from '@/src/lib/reports/months';
import { monthEnd, wholeMonthOf } from './periodMath';

const localDate = (iso: string) => new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));

/** The period of the list: arrows move one month, and the calendar takes any range (REQ-31). */
export const PeriodControl: React.FC<{ from: string; to: string; onChange: (from: string, to: string) => void }> = ({ from, to, onChange }) => {
  const { t } = useTranslation('dailySales');
  const whole = wholeMonthOf(from, to);
  const label = whole ? formatMonthYear(localDate(from)) : `${formatDay(from)} – ${formatDay(to)}`;
  const move = (by: number) => {
    const first = shiftMonth(whole ? from : monthStart(from), by);
    onChange(first, monthEnd(first));
  };
  return (
    <ButtonGroup aria-label={t('period.label')} data-testid="daily-sales-period">
      <Button type="button" variant="outline" size="sm" aria-label={t('period.previous')} onClick={() => move(-1)}><Icon name="chev" className="size-4 rotate-180" /></Button>
      <Popover>
        <PopoverTrigger render={<Button type="button" variant="outline" size="sm" className="h-8" data-testid="daily-sales-period-label" />}>
          <Icon name="cal" className="size-4" />
          <span>{label}</span>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-72 space-y-3 p-3">
          <DateField label={t('period.from')} value={from} max={to} onChange={(next) => next && onChange(next, to)} />
          <DateField label={t('period.to')} value={to} min={from} onChange={(next) => next && onChange(from, next)} />
        </PopoverContent>
      </Popover>
      <Button type="button" variant="outline" size="sm" aria-label={t('period.next')} onClick={() => move(1)}><Icon name="chev" className="size-4" /></Button>
    </ButtonGroup>
  );
};
