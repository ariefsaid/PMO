import type { Role } from '@/src/auth/AuthContext';
export const inboxKey = (orgId: string | undefined, userId: string | undefined, role: Role | null) => ['approvals-inbox', orgId, userId, role] as const;
