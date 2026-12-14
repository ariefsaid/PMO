import type { Role } from '@/src/auth/AuthContext';
import { homeNeedsKey } from '../homeQueryKeys';
import { readHomeNeeds } from '@/src/lib/db/homeNeeds';

export const homeNeedsQuery = (orgId: string | undefined, userId: string | undefined, role: Role | null, waitsOnly = false) => ({
  queryKey: homeNeedsKey(orgId, userId, role, waitsOnly),
  queryFn: () => waitsOnly ? readHomeNeeds(role ?? undefined, true) : readHomeNeeds(role ?? undefined),
  enabled: Boolean(orgId && userId && role),
  ...(waitsOnly ? { refetchOnMount: 'always' as const } : {}),
});
