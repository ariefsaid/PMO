/**
 * The organisation's calendar day for a document that carries no date of its own (#3804).
 * Why: a purchase made at 06:00 in Jakarta is still the day before in UTC, so a UTC fallback put the wrong
 * date on an accounting document. Pure, with the instant and the zone passed in; `readOrgDay` reads the zone.
 */
import { dateFormatterFor } from '../formatterCache.ts';

export function orgDayIso(timezone: string | null | undefined, now: Date = new Date(), plusDays = 0): string {
  const parts = dateFormatterFor('orgDayIso', 'en-CA', { timeZone: timezone || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  if (plusDays === 0) return parts;
  const d = new Date(`${parts}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + plusDays);
  return d.toISOString().slice(0, 10);
}

interface OrgTimezoneClient {
  from(table: string): { select(cols: string): { eq(col: string, value: string): { maybeSingle(): PromiseLike<{ data: unknown; error: unknown }> } } };
}

/** The organisation's day (plus `plusDays`) from `organizations.default_timezone`. A failed read throws: a wrong day is worse than a retry. */
export async function readOrgDay(client: unknown, orgId: string, plusDays = 0, now: Date = new Date()): Promise<string> {
  const { data, error } = await (client as OrgTimezoneClient).from('organizations').select('default_timezone').eq('id', orgId).maybeSingle();
  if (error) throw new Error('The organisation time zone could not be read');
  return orgDayIso((data as { default_timezone?: string | null } | null)?.default_timezone, now, plusDays);
}
