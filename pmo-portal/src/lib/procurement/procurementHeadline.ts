import type { Role } from '@/src/auth/AuthContext';

const headlineRoles: ReadonlySet<Role> = new Set(['Admin', 'Executive', 'Finance']);
const filters = ['q', 'status', 'project', 'supplier', 'raisedBy', 'category', 'stage', 'next', 'create'];

/** Only the unfiltered organisation list has the same counts as the RLS-scoped table. */
export function canShowProcurementHeadline(role: Role | null | undefined, search: string): boolean {
  if (!role || !headlineRoles.has(role)) return false;
  const params = new URLSearchParams(search);
  const tab = params.get('tab');
  // The Executive is not offered the orphans tab: that address shows them the full list.
  if (tab && tab !== 'all' && !(tab === 'orphans' && role === 'Executive')) return false;
  return filters.every((key) => !params.get(key));
}

export const procurementHeadlineKey = (orgId: string | undefined) => ['procurements', orgId, 'headline'] as const;
