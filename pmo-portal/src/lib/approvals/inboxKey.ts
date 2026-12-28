import type { Role } from '@/src/auth/AuthContext';
export const inboxKey = (orgId: string | undefined, userId: string | undefined, role: Role | null) => ['approvals-inbox', orgId, userId, role] as const;

/** `approvals_inbox()` (migration 2911) lists 200 waiting expense claims, 200 site-cash plans and 200 replenishments, and does not say that it stopped. A list of 200 may be cut, so the page reads that list again in full. `my_home_needs()` has no limit since migration 3118. */
export const INBOX_ROW_CAP = 200;
