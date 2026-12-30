import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/shadcn/button';
import { Icon } from '@/src/components/blocks/Icon';
import { formatMonthShort, formatMonthYear } from '@/src/lib/format';
import { ISO_MONTH, parseMonthInput } from '@/src/lib/parseDayInput';
import { PickerField, type PickerFieldBaseProps } from './PickerField';
import { PickerGrid } from './PickerGrid';

// The one month field. Value contract: a `yyyy-mm` string in and out ('' = no month).
// Desktop: a typed field ("November 2026") with a month popover. Phone: the system's own month picker.

export interface MonthFieldProps extends PickerFieldBaseProps {
  /** `yyyy-mm` bounds: months outside are disabled in the popover (a typed month is still the caller's to validate). */
  min?: string;
  max?: string;
}

const showMonth = (value: string) => formatMonthYear(new Date(+value.slice(0, 4), +value.slice(5, 7) - 1, 1));

const MonthPanel: React.FC<{ value: string; min?: string; max?: string; onPick: (value: string) => void }> = ({ value, min, max, onPick }) => {
  const { t } = useTranslation();
  const thisMonth = `${new Date().getFullYear()}-01`;
  const [year, setYear] = useState(() => +(value || (max && max < thisMonth ? max : min && min > thisMonth ? min : thisMonth)).slice(0, 4));
  const months = Array.from({ length: 12 }, (_, i) => {
    const month = `${year}-${String(i + 1).padStart(2, '0')}`;
    return { value: month, label: formatMonthShort(new Date(year, i, 1)), disabled: Boolean((min && month < min) || (max && month > max)) };
  });
  return (
    <div className="flex w-56 flex-col gap-2 p-3">
      <div className="flex items-center justify-between">
        <Button type="button" variant="ghost" size="icon-sm" aria-label={t('ui:monthField.previousYear', 'Previous year')} disabled={Boolean(min && year <= +min.slice(0, 4))} onClick={() => setYear(year - 1)}><Icon name="chev" className="rotate-180" /></Button>
        <span aria-live="polite" className="text-control font-medium tabular-nums">{year}</span>
        <Button type="button" variant="ghost" size="icon-sm" aria-label={t('ui:monthField.nextYear', 'Next year')} disabled={Boolean(max && year >= +max.slice(0, 4))} onClick={() => setYear(year + 1)}><Icon name="chev" /></Button>
      </div>
      <PickerGrid label={String(year)} columns={3} options={months} selected={value} onPick={onPick} />
    </div>
  );
};

export const MonthField: React.FC<MonthFieldProps> = ({ min, max, ...props }) => {
  const { t } = useTranslation();
  const value = parseMonthInput(props.value) === props.value ? props.value : '';
  const rangeMessage = value && min && value < min
    ? t('ui:monthField.beforeMin', { defaultValue: 'Choose {{month}} or a later month', month: showMonth(min) })
    : value && max && value > max
      ? t('ui:monthField.afterMax', { defaultValue: 'Choose {{month}} or an earlier month', month: showMonth(max) })
      : undefined;

  return (
    <PickerField
      {...props}
      nativeType="month"
      min={min}
      max={max}
      canonical={ISO_MONTH}
      parse={parseMonthInput}
      format={showMonth}
      invalidMessage={t('ui:monthField.invalid', { defaultValue: 'Enter a month like {{month}}', month: showMonth('2026-11') })}
      rangeMessage={rangeMessage}
      icon="cal"
      openLabel={t('dateField.open', { defaultValue: 'Open calendar' })}
      panelLabel={t('ui:monthField.panel', 'Months')}
      panelFocus={'[role="group"] button[tabindex="0"]'}
      panel={(pick) => <MonthPanel value={value} min={min} max={max} onPick={pick} />}
    />
  );
};
