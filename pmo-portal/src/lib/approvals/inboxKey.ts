import type { Role } from '@/src/auth/AuthContext';
export const inboxKey = (orgId: string | undefined, userId: string | undefined, role: Role | null) => ['approvals-inbox', orgId, userId, role] as const;

/** `approvals_inbox()` (migration 2911) and `my_home_needs()` (migration 3018) list the newest 200 waiting expense claims and do not say that they stopped. A list of 200 may be cut. */
export const INBOX_EXPENSE_CAP = 200;
