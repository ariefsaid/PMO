/**
 * cron.ts — a minimal standard 5-field cron expression matcher (min hour dom month dow), used by
 * the agent-dispatch edge fn's schedule selection (FR-AAN-011, AC-AAN-021). Supports `*`, single
 * values, comma lists, `*​/n` steps, and `a-b` ranges — enough for the schedules `create_automation`
 * produces. No external dependency (a mechanical implementation choice, spec Open Q).
 *
 * A schedule is written in the time zone of the organisation (#3804): "0 8 * * *" is 08:00 in Jakarta
 * for a Jakarta organisation. `cronMatches` takes the zone (UTC when none is given). Around a change of
 * clock (summer time) a schedule is never run twice and never skipped:
 *   - a wall time that happens twice (clocks go back) runs on its first pass only;
 *   - a wall time that does not exist (clocks go forward) runs at the first minute after the gap.
 * `latestDueSlot` finds the latest slot at or before now, so a tick that is late still runs it once.
 */

type Field = { min: number; max: number };

const FIELDS: Field[] = [
  { min: 0, max: 59 }, // minute
  { min: 0, max: 23 }, // hour
  { min: 1, max: 31 }, // day of month
  { min: 1, max: 12 }, // month
  { min: 0, max: 6 },  // day of week (0 = Sunday)
];

function parseField(raw: string, field: Field): Set<number> {
  const values = new Set<number>();
  for (const part of raw.split(',')) {
    const stepMatch = part.match(/^(\*|\d+(?:-\d+)?)\/(\d+)$/);
    if (stepMatch) {
      const [, range, stepStr] = stepMatch;
      const step = Number(stepStr);
      const [start, end] = range === '*' ? [field.min, field.max] : rangeBounds(range);
      for (let v = start; v <= end; v += step) values.add(v);
      continue;
    }
    if (part === '*') {
      for (let v = field.min; v <= field.max; v++) values.add(v);
      continue;
    }
    const rangeMatch = part.match(/^(\d+)-(\d+)$/);
    if (rangeMatch) {
      const [start, end] = rangeBounds(part);
      for (let v = start; v <= end; v++) values.add(v);
      continue;
    }
    const single = Number(part);
    if (!Number.isNaN(single)) values.add(single);
  }
  return values;
}

function rangeBounds(range: string): [number, number] {
  const [start, end] = range.split('-').map(Number);
  return [start, end];
}

type Sets = [Set<number>, Set<number>, Set<number>, Set<number>, Set<number>];

function parseExpr(expr: string): Sets | null {
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) return null;
  return parts.map((part, i) => parseField(part, FIELDS[i])) as Sets;
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatterFor(timezone: string): Intl.DateTimeFormat {
  let f = formatters.get(timezone);
  if (!f) {
    try {
      f = new Intl.DateTimeFormat('en-US', { timeZone: timezone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' });
    } catch {
      f = formatterFor('UTC');          // an unknown zone name reads as UTC, as the database does
    }
    formatters.set(timezone, f);
  }
  return f;
}

/** The wall clock of an instant in a zone, as whole minutes counted on a UTC calendar (so wall times can be compared and stepped). */
function wallMinutes(ms: number, timezone: string): number {
  if (timezone === 'UTC') return Math.floor(ms / 60_000);
  const p: Record<string, number> = {};
  for (const part of formatterFor(timezone).formatToParts(new Date(ms))) if (part.type !== 'literal') p[part.type] = Number(part.value);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute) / 60_000;
}

function matchesWall(sets: Sets, wall: number): boolean {
  const d = new Date(wall * 60_000);
  return sets[0].has(d.getUTCMinutes()) && sets[1].has(d.getUTCHours()) && sets[2].has(d.getUTCDate()) && sets[3].has(d.getUTCMonth() + 1) && sets[4].has(d.getUTCDay());
}

/** True when the minute at `ms` is a slot of the schedule in `timezone`: a repeated wall minute is skipped, a skipped one runs after the gap. */
function isSlot(sets: Sets, ms: number, timezone: string): boolean {
  const cur = wallMinutes(ms, timezone);
  if (timezone !== 'UTC' && (wallMinutes(ms - 3_600_000, timezone) === cur || wallMinutes(ms - 1_800_000, timezone) === cur)) return false;  // second pass of a repeated hour
  const prev = wallMinutes(ms - 60_000, timezone);
  const from = cur - prev > 1 && cur - prev <= 1440 ? prev + 1 : cur;                                                                           // a gap: the wall minutes that never showed
  for (let w = from; w <= cur; w++) if (matchesWall(sets, w)) return true;
  return false;
}

/**
 * cronMatches — true when `at` matches the standard 5-field cron expression `expr` on the wall clock of `timezone`
 * (UTC when omitted). Returns false for a malformed/unparseable expression (fail-closed: an unmatchable
 * schedule never fires).
 */
export function cronMatches(expr: string, at: Date, timezone = 'UTC'): boolean {
  const sets = parseExpr(expr);
  if (!sets) return false;
  return isSlot(sets, Math.floor(at.getTime() / 60_000) * 60_000, timezone || 'UTC');
}

/** How far back a missed slot is still run: a tick that was lost for up to a day catches up once. */
export const CATCH_UP_WINDOW_MS = 24 * 3_600_000;

/**
 * latestDueSlot — the latest slot of `expr` in `timezone` that is at or before `now`, later than `after`, and inside the
 * catch-up window; null when there is none. The caller claims the slot, so one slot runs once however many ticks see it.
 */
export function latestDueSlot(expr: string, now: Date, after: Date, timezone = 'UTC'): Date | null {
  const sets = parseExpr(expr);
  if (!sets) return null;
  const zone = timezone || 'UTC';
  const top = Math.floor(now.getTime() / 60_000) * 60_000;
  const bottom = Math.max(after.getTime(), top - CATCH_UP_WINDOW_MS);
  for (let t = top; t > bottom; t -= 60_000) if (isSlot(sets, t, zone)) return new Date(t);
  return null;
}
