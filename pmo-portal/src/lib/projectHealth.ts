/**
 * The health pill of the project header (#2133): the worst proven fact, from the rows "Needs attention" already derives.
 * It never claims more than those facts: "on track" needs all three checks to have run and found nothing.
 */

/** What the page knows about one read. `unread`: this page has not asked for it, and the pill never asks itself. */
export type ReadState = 'known' | 'loading' | 'failed' | 'unread' | 'unknown';
export type HealthMissing = 'today' | 'phases' | 'budget' | 'spending' | 'receivables';
/** One check: whether it could be made, and the fact to name when it could not. */
export interface HealthSource { read: ReadState; missing: HealthMissing }
export type HealthSources = Record<'spending' | 'phases' | 'receivables', HealthSource>;
export interface HealthItem { key: string; what: string; size?: string }
export interface ProjectHealth {
  verdict: 'over' | 'behind' | 'invoice' | 'onTrack' | 'unknown' | 'loading';
  /** How many proven facts the pill does not name. */
  more: number;
  facts: HealthItem[];
  missing: HealthMissing[];
}

/** The checks, worst first. */
const CHECKS = [
  { source: 'spending', key: 'budget', verdict: 'over' },
  { source: 'phases', key: 'phases', verdict: 'behind' },
  { source: 'receivables', key: 'ar', verdict: 'invoice' },
] as const;

/** The state of a set of reads that are needed together. */
export function combinedRead(...states: ReadState[]): ReadState {
  return (['loading', 'failed', 'unread', 'unknown'] as const).find((state) => states.includes(state)) ?? 'known';
}

export function readState(query: { isError: boolean; isPending: boolean; fetchStatus?: string }): ReadState {
  if (query.isError) return 'failed';
  if (!query.isPending) return 'known';
  return query.fetchStatus === 'idle' ? 'unread' : 'loading';
}

export function projectHealth(items: readonly HealthItem[], sources: HealthSources): ProjectHealth {
  if (CHECKS.some((check) => sources[check.source].read === 'loading')) return { verdict: 'loading', more: 0, facts: [], missing: [] };
  const proven = CHECKS.flatMap((check) => {
    const item = sources[check.source].read === 'known' ? items.find((row) => row.key === check.key) : undefined;
    return item ? [{ verdict: check.verdict, item }] : [];
  });
  const missing = [...new Set(CHECKS.filter((check) => sources[check.source].read !== 'known').map((check) => sources[check.source].missing))];
  return {
    verdict: proven[0]?.verdict ?? (missing.length > 0 ? 'unknown' : 'onTrack'),
    more: Math.max(0, proven.length - 1),
    facts: proven.map((fact) => fact.item),
    missing,
  };
}
