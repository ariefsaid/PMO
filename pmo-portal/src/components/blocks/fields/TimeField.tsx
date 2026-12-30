import React from 'react';
import { useTranslation } from 'react-i18next';
import { formatWallTime } from '@/src/lib/format';
import { WALL_TIME, parseTimeInput } from '@/src/lib/parseDayInput';
import { PickerField, type PickerFieldBaseProps } from './PickerField';
import { PickerGrid } from './PickerGrid';

// The one time field. Value contract: a 24-hour `HH:mm` string in and out ('' = no time).
// Desktop: a typed field ("07:00", "07.00" in Indonesian) with a clock popover. Phone: the system's own time picker.

export type TimeFieldProps = PickerFieldBaseProps;

const two = (n: number) => ({ value: String(n).padStart(2, '0'), label: String(n).padStart(2, '0') });
const HOURS = Array.from({ length: 24 }, (_, i) => two(i));
// Five-minute steps; any other minute is typed.
const MINUTES = Array.from({ length: 12 }, (_, i) => two(i * 5));

export const TimeField: React.FC<TimeFieldProps> = (props) => {
  const { t } = useTranslation();
  const [hour, minute] = WALL_TIME.test(props.value) ? props.value.split(':') : [];
  const hourLabel = t('ui:timeField.hour', 'Hour');
  const minuteLabel = t('ui:timeField.minute', 'Minute');

  return (
    <PickerField
      {...props}
      nativeType="time"
      canonical={WALL_TIME}
      parse={parseTimeInput}
      format={formatWallTime}
      invalidMessage={t('ui:timeField.invalid', { defaultValue: 'Enter a time like {{time}}', time: formatWallTime('07:30') })}
      icon="clock"
      openLabel={t('ui:timeField.open', 'Open clock')}
      panelLabel={t('ui:timeField.panel', 'Clock')}
      panelFocus={'button[tabindex="0"]'}
      panel={(pick) => (
        <div className="flex w-64 flex-col gap-2 p-3">
          <p aria-hidden="true" className="text-control text-muted-foreground">{hourLabel}</p>
          <PickerGrid label={hourLabel} columns={6} options={HOURS} selected={hour} onPick={(h) => pick(`${h}:${minute ?? '00'}`, true)} />
          <p aria-hidden="true" className="text-control text-muted-foreground">{minuteLabel}</p>
          <PickerGrid label={minuteLabel} columns={6} options={hour ? MINUTES : MINUTES.map((m) => ({ ...m, disabled: true }))} selected={minute} onPick={(m) => pick(`${hour}:${m}`)} />
        </div>
      )}
    />
  );
};
