import React, { Suspense } from 'react';
import { lazyWithPreload } from '@/src/lib/lazyWithPreload';
import { useTranslation } from 'react-i18next';
import { formatIsoDay } from '@/src/lib/format';
import { getDateFnsLocale } from '@/src/lib/locale/dateFnsLocale';
import { ISO_DAY, parseDayInput, toIsoDay } from '@/src/lib/parseDayInput';
import { PickerField, type PickerFieldBaseProps } from './PickerField';

// The calendar (and react-day-picker) loads when a popover first opens, not with every form page.
const Calendar = lazyWithPreload(() => import('./DateFieldCalendar'));

// Same box as a month grid (7 day cells of 1.75rem + padding), so the popover does not jump when the calendar arrives.
const CalendarPlaceholder = () => <div data-testid="date-field-calendar-loading" className="h-[17.5rem] w-[13.25rem]" aria-hidden="true" />;

// The one date field. Value contract: an ISO `yyyy-mm-dd` string in and out ('' = no date).
// Desktop: a typed field ("16 Nov 2026") with a calendar popover. Phone: the system's own date picker.

const localDay = (iso: string): Date | undefined => {
  if (!ISO_DAY.test(iso)) return undefined;
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export interface DateFieldProps extends PickerFieldBaseProps {
  /** ISO bounds: days outside are disabled in the calendar (a typed date is still the caller's to validate). */
  min?: string;
  max?: string;
}

export const DateField: React.FC<DateFieldProps> = ({ min, max, ...props }) => {
  const { t } = useTranslation();
  const { value } = props;

  // The rule a caller gave with min/max also holds for a typed date: say so when the caller has no message of its own.
  const rangeMessage = ISO_DAY.test(value ?? '')
    ? min && value < min
      ? t('dateField.beforeMin', { defaultValue: 'Choose a date on or after {{date}}', date: formatIsoDay(min) })
      : max && value > max
        ? t('dateField.afterMax', { defaultValue: 'Choose a date on or before {{date}}', date: formatIsoDay(max) })
        : undefined
    : undefined;

  const minDay = min ? localDay(min) : undefined;
  const maxDay = max ? localDay(max) : undefined;
  const selected = localDay(value);
  const today = new Date();
  const defaultMonth = selected ?? (maxDay && maxDay < today ? maxDay : minDay && minDay > today ? minDay : undefined);
  const disabled = [minDay && { before: minDay }, maxDay && { after: maxDay }].filter((m): m is { before: Date } | { after: Date } => !!m);

  return (
    <PickerField
      {...props}
      nativeType="date"
      min={min}
      max={max}
      canonical={ISO_DAY}
      parse={parseDayInput}
      format={formatIsoDay}
      invalidMessage={t('dateField.invalid', { defaultValue: 'Enter a date like 16 Nov 2026' })}
      rangeMessage={rangeMessage}
      icon="cal"
      openLabel={t('dateField.open', { defaultValue: 'Open calendar' })}
      panelLabel={t('dateField.calendar', { defaultValue: 'Calendar' })}
      // Open on the selected day (or today): the calendar's own roving tab stop.
      panelFocus={'button[data-day][tabindex="0"]'}
      panel={(pick) => (
        <Suspense fallback={<CalendarPlaceholder />}>
          <Calendar
            mode="single"
            autoFocus
            selected={selected}
            defaultMonth={defaultMonth}
            locale={getDateFnsLocale()}
            weekStartsOn={1}
            disabled={disabled.length ? disabled : undefined}
            onSelect={(day) => {
              if (!day) return;
              const iso = toIsoDay(day.getFullYear(), day.getMonth() + 1, day.getDate());
              pick(iso ?? value);
            }}
          />
        </Suspense>
      )}
    />
  );
};
