import type { Role } from '@/src/auth/AuthContext';

const headlineRoles: ReadonlySet<Role> = new Set(['Admin', 'Executive', 'Finance']);
const filters = ['q', 'status', 'project', 'supplier', 'raisedBy', 'category', 'stage', 'next', 'create'];

/** Only the unfiltered organisation list has the same counts as the RLS-scoped table. */
export function canShowProcurementHeadline(role: Role | null | undefined, search: string): boolean {
  if (!role || !headlineRoles.has(role)) return false;
  const params = new URLSearchParams(search);
  if (params.get('tab') && params.get('tab') !== 'all') return false;
  return filters.every((key) => !params.get(key));
}

export const procurementHeadlineKey = (orgId: string | undefined) => ['procurements', orgId, 'headline'] as const;
