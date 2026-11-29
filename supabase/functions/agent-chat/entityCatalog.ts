import { CATALOG } from './catalog/catalog.generated.ts';

/** Normalized entry the read path + prompt both consume. */
export interface AgentEntityEntry {
  /** Caller-JWT table or masked view the read uses. */
  table: string;
  /** The only columns a query may SELECT or FILTER on (org_id never included). */
  allowedColumns: ReadonlySet<string>;
  numericColumns: ReadonlySet<string>;
  groupableColumns?: ReadonlySet<string>;
  /** When set, a filter on this column (eq or in) is mandatory (e.g. tasks.project_id). */
  requiredFilter?: string;
  /**
   * An internal hard filter ALWAYS applied by `runQueryEntity` before any user/model-supplied
   * filter — never surfaced as a whitelisted column, never overridable (AC-CUA-002, C5d). Today
   * only `tasks` carries one: a ClickUp-native delete tombstones the mirror (C3) rather than
   * removing it, so the agent's own `tasks` read must exclude tombstoned rows the same way
   * `listTasks`/`getTask`/`listMyTasks` do (C5/C5b/C5c).
   */
  internalFilters?: readonly { column: string; value: null }[];
}

export function resolveAgentEntity(entityKey: string): AgentEntityEntry | undefined {
  const entity = CATALOG.entities.find((item) => item.kind === 'table' && item.key === entityKey);
  if (!entity) return undefined;
  return {
    table: entity.table,
    allowedColumns: new Set(entity.columns.map((column) => column.name)),
    numericColumns: new Set(entity.columns.filter((column) => column.numeric).map((column) => column.name)),
    ...(!entity.groupUnrestricted ? { groupableColumns: new Set(entity.columns.filter((column) => column.groupable).map((column) => column.name)) } : {}),
    ...(entity.requiredFilter ? { requiredFilter: entity.requiredFilter } : {}),
    ...(entity.internalFilters ? { internalFilters: entity.internalFilters } : {}),
  };
}
