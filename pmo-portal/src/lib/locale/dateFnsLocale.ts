import { enUS } from 'date-fns/locale/en-US';
import { id as idLocale } from 'date-fns/locale/id';
import type { Locale } from 'date-fns';
import { getActiveLocale } from './activeLocale';

// The date-fns objects are needed only by calendars and relative-time labels.
const locales: Record<string, Locale> = { en: enUS, id: idLocale };
export function getDateFnsLocale(): Locale {
  return locales[getActiveLocale().locale.split('-')[0]] ?? enUS;
}
