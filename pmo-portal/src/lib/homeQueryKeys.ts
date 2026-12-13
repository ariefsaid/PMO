import type { Role } from '@/src/auth/AuthContext';

export const dashboardKey = (orgId: string | undefined) => ['dashboard', orgId] as const;
export const homeNeedsKey = (orgId: string | undefined, userId: string | undefined, role: Role | null, waitsOnly = false) =>
  ['home-needs', orgId, userId, role, waitsOnly] as const;
