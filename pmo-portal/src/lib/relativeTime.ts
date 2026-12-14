import { parseISO } from 'date-fns/parseISO';
import { formatDistanceToNow } from 'date-fns/formatDistanceToNow';
import { getDateFnsLocale } from '@/src/lib/locale/dateFnsLocale';

/** Human relative timestamp; missing or invalid input renders an em dash. */
export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso || typeof iso !== 'string') return '—';
  const parsed = parseISO(iso);
  if (Number.isNaN(parsed.getTime())) return '—';
  return formatDistanceToNow(parsed, { addSuffix: true, locale: getDateFnsLocale() });
}
