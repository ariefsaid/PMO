import type { Role } from '@/src/auth/AuthContext';

const headlineRoles: ReadonlySet<Role> = new Set(['Admin', 'Executive', 'Finance']);
/** The roles that are offered the tab for accounting documents without a purchase. */
export const orphanTabRoles: ReadonlySet<Role> = new Set(['Admin', 'Finance']);
const filters = ['q', 'status', 'project', 'supplier', 'raisedBy', 'category', 'stage', 'next', 'create'];

/** Only the unfiltered organisation list has the same counts as the RLS-scoped table. */
export function canShowProcurementHeadline(role: Role | null | undefined, search: string): boolean {
  if (!role || !headlineRoles.has(role)) return false;
  const params = new URLSearchParams(search);
  const tab = params.get('tab');
  // A role that is not offered the orphans tab gets the full list at that address.
  if (tab && tab !== 'all' && !(tab === 'orphans' && !orphanTabRoles.has(role))) return false;
  return filters.every((key) => !params.get(key));
}

export const procurementHeadlineKey = (orgId: string | undefined) => ['procurements', orgId, 'headline'] as const;
