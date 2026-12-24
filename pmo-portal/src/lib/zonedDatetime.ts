import { getActiveLocale } from '@/src/lib/locale/activeLocale';
import { dateFormatterFor } from '@/src/lib/formatterCache';

// Wall-clock reading of an instant, moved unchanged from `format.ts` so the analytics code does not load the whole formatter file.

export interface WallTimeParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export function readWallTimeParts(instant: Date, timeZone: string, withSeconds: boolean): WallTimeParts {
  const parts = dateFormatterFor(withSeconds ? 'wallTimeSec' : 'wallTime', 'en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    ...(withSeconds ? { second: '2-digit' as const } : {}),
  }).formatToParts(instant);
  const map: Record<string, string> = {};
  for (const part of parts) if (part.type !== 'literal') map[part.type] = part.value;
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(map.hour),
    minute: Number(map.minute),
    second: withSeconds ? Number(map.second) : 0,
  };
}

/** Format an instant as the wall-clock value a `datetime-local` input shows, in `timeZone`. */
export function instantToZonedDatetimeLocal(instant: Date, timeZone = getActiveLocale().timezone): string {
  const p = readWallTimeParts(instant, timeZone, false);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

