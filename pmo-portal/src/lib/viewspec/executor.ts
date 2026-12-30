/**
 * View-renderer executor (ADR-0036 §4c, ADR-0038, I3).
 *
 * Dispatches a CompiledQuery to the Supabase PostgREST client (the same RLS-scoped
 * singleton the rest of the DAL uses — src/lib/supabase/client). Never imports a
 * service-role key or bypass-RLS path (NFR-VR-SEC-003).
 *
 * Allowed imports (NFR-VR-LAYER-001):
 *   - src/lib/supabase/client  (the viewer-scoped Supabase client)
 *   - src/lib/viewspec/types.ts (CompiledQuery, ENTITY_WHITELIST, VALID_FILTER_OPS)
 *   - src/lib/appError.ts      (AppError for error normalization, FR-VR-024)
 *   - src/lib/pagedRead.ts     (whole-set reads for totals)
 * No page, hook, or repository import is allowed here.
 */
import { supabase } from '@/src/lib/supabase/client';
import { toAppError } from '@/src/lib/appError';
import { fetchAllRowsByKeyset } from '@/src/lib/pagedRead';
import { ENTITY_WHITELIST } from './types';
import type { CompiledQuery, ResolvedFilter } from './types';

// ── In-memory aggregation helpers (OD-3 from ADR-0037, FR-VR-022) ────────────

type Row = Record<string, unknown>;

/** The most rows a list panel reads. */
const ROW_CAP = 500;

/** A query's rows. `total` is set only when the row cap left rows out (#2480), so the panel can say so. */
export type ViewRows = unknown[] & { total?: number };

/**
 * Applies in-memory groupBy + aggregate to a flat result set.
 * Returns one object per group (or one object for an ungrouped aggregate).
 */
function applyGroupByAggregate(
  rows: Row[],
  groupBy: string | undefined,
  aggregate: { fn: string; column: string; alias: string } | undefined,
): Row[] {
  if (!aggregate) return rows;

  // Ungrouped aggregate: reduce all rows to a single metric.
  if (!groupBy) {
    const value = reduceAggregate(rows, aggregate);
    return [{ [aggregate.alias]: value }];
  }

  // Grouped aggregate: partition rows by groupBy column, then reduce each group.
  const groups = new Map<unknown, Row[]>();
  for (const row of rows) {
    const key = row[groupBy];
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(row);
  }
  return Array.from(groups.entries()).map(([key, groupRows]) => ({
    [groupBy]: key,
    [aggregate.alias]: reduceAggregate(groupRows, aggregate),
  }));
}

/** The pages arrive in id order, so the author's order (it sets the order of the groups) is applied here. Empty values sort as in the database. */
function sortRows(rows: Row[], orderBy: CompiledQuery['resolvedOrderBy']): Row[] {
  if (!orderBy) return rows;
  const { column, dir } = orderBy;
  const compare = (a: unknown, b: unknown): number => {
    if (a == null || b == null) return Number(a == null) - Number(b == null);
    return typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b));
  };
  return [...rows].sort((a, b) => (dir === 'asc' ? 1 : -1) * compare(a[column], b[column]));
}

function reduceAggregate(
  rows: Row[],
  agg: { fn: string; column: string; alias: string },
): number {
  const vals = rows.map((r) => Number(r[agg.column] ?? 0));
  switch (agg.fn) {
    case 'count': return rows.length;
    case 'sum':   return vals.reduce((a, b) => a + b, 0);
    case 'avg':   return vals.length === 0 ? 0 : vals.reduce((a, b) => a + b, 0) / vals.length;
    case 'min':   return vals.length === 0 ? 0 : Math.min(...vals);
    case 'max':   return vals.length === 0 ? 0 : Math.max(...vals);
    default:      return 0;
  }
}

// ── Filter chaining (FR-VR-023) ───────────────────────────────────────────────

/**
 * Applies a single ResolvedFilter to a Supabase PostgREST query chain.
 * Returns the updated chain. `between` and `date-range` both expand to
 * .gte(col, v[0]).lte(col, v[1]) (ADR-0038: PostgREST has no native between).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function applyFilter(chain: any, filter: ResolvedFilter): any {
  const { column, op, value } = filter;
  switch (op) {
    case 'eq':     return chain.eq(column, value);
    case 'neq':    return chain.neq(column, value);
    case 'in':     return chain.in(column, value as (string | number)[]);
    case 'gt':     return chain.gt(column, value);
    case 'gte':    return chain.gte(column, value);
    case 'lt':     return chain.lt(column, value);
    case 'lte':    return chain.lte(column, value);
    case 'between':
    case 'date-range': {
      const [from, to] = value as [string | number, string | number];
      return chain.gte(column, from).lte(column, to);
    }
    default:
      // Unrecognised op — filtered out at compile time; this branch is unreachable.
      return chain;
  }
}

// ── Main executor (FR-VR-020..024) ───────────────────────────────────────────

/**
 * Executes a CompiledQuery under the current viewer's JWT (RLS-scoped Supabase client).
 * Returns the result rows as plain objects. Applies in-memory groupBy/aggregate when
 * present (OD-3). Throws AppError on Supabase client errors (FR-VR-024).
 *
 * Security: uses only src/lib/supabase/client (anon + viewer JWT). No service_role.
 * Row cap: the compiled.limit field (≤ 500, enforced by the compiler) is applied
 * as .limit(n) before the Supabase call, bounding memory use (OD-3). A total with no
 * limit of its own reads every row instead: a cap there would give a wrong total.
 */
export async function executeCompiledQuery(compiled: CompiledQuery): Promise<ViewRows> {
  const entityEntry = ENTITY_WHITELIST[compiled.entity];
  const tableName = entityEntry.table;

  // Build the PostgREST query chain.
  // Cast to bypass the typed table-name union: tableName is validated against
  // ENTITY_WHITELIST at compile time (compileCompositionSpec), so the cast is safe.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = supabase as unknown as { from: (t: string) => any };
  const fetchColumns = new Set(compiled.resolvedSelect);
  if (compiled.resolvedAggregate) {
    fetchColumns.add(compiled.resolvedAggregate.column);
    if (compiled.resolvedGroupBy) fetchColumns.add(compiled.resolvedGroupBy);
  }
  const wholeSet = compiled.resolvedAggregate !== undefined && compiled.limit === undefined;
  if (wholeSet) {
    fetchColumns.add('id');
    if (compiled.resolvedOrderBy) fetchColumns.add(compiled.resolvedOrderBy.column);
  }
  // Apply filters (FR-VR-023)
  const columns = [...fetchColumns].join(',');
  const limit = compiled.limit ?? ROW_CAP;
  // A list at the cap asks for its exact total in the same request; a smaller limit is the author's own choice.
  const countsRows = !compiled.resolvedAggregate && limit >= ROW_CAP;
  const filtered = () => compiled.resolvedFilters.reduce(
    applyFilter,
    countsRows ? db.from(tableName).select(columns, { count: 'exact' }) : db.from(tableName).select(columns),
  );

  if (wholeSet) {
    const all = await fetchAllRowsByKeyset<Row & { id: string }>((afterId, limit) => {
      const page = filtered().order('id', { ascending: true });
      return (afterId === null ? page : page.gt('id', afterId)).limit(limit);
    });
    return applyGroupByAggregate(sortRows(all, compiled.resolvedOrderBy), compiled.resolvedGroupBy, compiled.resolvedAggregate);
  }

  let chain = filtered();

  // Apply orderBy (FR-VR-023)
  if (compiled.resolvedOrderBy) {
    chain = chain.order(compiled.resolvedOrderBy.column, {
      ascending: compiled.resolvedOrderBy.dir === 'asc',
    });
  }

  // Apply limit (FR-VR-023). The compiler enforces 1–500; default to 500 as a
  // belt-and-suspenders guard so no call ever issues an unbounded PostgREST scan
  // regardless of what the compiler did (OD-3, FR-VR-022).
  chain = chain.limit(limit);

  const { data, error, count } = await chain;
  if (error) {
    throw toAppError(error);
  }

  const rows: Row[] = (data as Row[]) ?? [];

  // In-memory groupBy + aggregate (FR-VR-022, OD-3). A groupBy without an aggregate lists its rows as they are.
  if (compiled.resolvedAggregate) {
    return applyGroupByAggregate(rows, compiled.resolvedGroupBy, compiled.resolvedAggregate);
  }

  return countsRows && typeof count === 'number' && count > rows.length ? Object.assign(rows, { total: count }) : rows;
}
