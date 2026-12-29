/** Shared coarse UI and agent preflight roles; server checks remain authoritative. */
export const ALL_ROLES = ['Admin', 'Executive', 'Project Manager', 'Finance', 'Engineer'] as const;
export const MASTER_DATA_ROLES = ['Admin', 'Executive', 'Project Manager', 'Finance'] as const;
export const REVENUE_WRITE_ROLES = ['Admin', 'Finance'] as const;

/** For a "Held by" line only, never a permission: an Admin may do nearly everything, so the Admin is named only when nobody else can act. */
export const holdersBeforeAdmin = <T extends { role: string | null }>(holders: readonly T[]): T[] => {
  const others = holders.filter((holder) => holder.role !== 'Admin');
  return others.length ? others : [...holders];
};
