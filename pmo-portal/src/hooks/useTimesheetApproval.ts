import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import type { TimesheetAwaitingApproval, ReopenableApprovedTimesheet } from '@/src/lib/db/timesheetTransition';
import { repositories } from '@/src/lib/repositories';
import { awaitingApprovalKey } from './approvalsQueryKeys';
import { timesheetApprovalRouteScope } from './useTimesheetApprovalRoute';
import { POLLED_META, pollWhileActive } from '@/src/lib/activePolling';

export { awaitingApprovalKey } from './approvalsQueryKeys';
import type { PushNeedingAttention, TimesheetPushState } from '@/src/lib/db/timesheetPush';
import { listEmployeeMatchReview } from '@/src/lib/repositories/employeeMatchReview';
import { useInboxQueryFn } from './useApprovalsInbox';
import { pushesNeedingAttentionOf, reopenableOf, timesheetsAwaitingOf } from '@/src/lib/approvals/inboxMappers';

/**
 * P3b (FR-TSP-006, ADR-0059 §3.2): the ERP push is a CONSEQUENCE of approval, dispatched via the
 * repository seam (ADR-0017) in its OWN try/catch, AFTER `transition_timesheet` has already committed
 * — never a step inside it. Its failure NEVER fails/rolls back/retry-loops the approval: PMO is the
 * SoT for the approval decision and must not depend on ERP liveness. The durable failure state lives
 * server-side in `timesheet_erp_mirror.push_state='failed'` (surfaced to Admins) and the sweep
 * backstop re-drives it — an approval that "fails" because ERP happens to be down would be a
 * regression for every client that has flipped `timesheets` to ERPNext.
 */
async function pushAfterApprove(timesheetId: string): Promise<void> {
  try {
    await repositories.timesheet.pushApproved(timesheetId);
  } catch {
    // Swallowed deliberately — see the docstring above. Durable state is written server-side.
  }
}

// ---------------------------------------------------------------------------
// Query key factories — org+user-scoped (mirrors useTimesheets pattern)
// ---------------------------------------------------------------------------

// Assignment changes can happen in another session while these observers remain mounted.
const ELIGIBILITY_REFRESH_MS = 60_000;

/** Cache key for the signed-in user's own timesheet list (same key as useTimesheets). */
const ownTimesheetsKey = (orgId: string | undefined, userId: string | undefined) =>
  ['timesheets', orgId, userId] as const;

/** Cache key for the Slice-A re-openable Approved queue (AC-TSC-R3). */
const reopenableApprovedKey = (orgId: string | undefined, userId: string | undefined, role: string | null) =>
  ['timesheets-reopenable-approved', orgId, userId, role] as const;

/** Cache key for the P3b Approvals "needs attention" ERP-push surface (FR-TSP-085). */
const pushesAttentionKey = (orgId: string | undefined) => ['timesheet-pushes-attention', orgId] as const;

/** Cache key for the P3b proposed Employee→PMO-user link queue (OQ-TSP-10(C)). */
const proposedLinksKey = (orgId: string | undefined) => ['erp-employee-links-proposed', orgId] as const;

// ---------------------------------------------------------------------------
// Read hook — timesheets awaiting approval (C1)
// ---------------------------------------------------------------------------

/**
 * Returns Submitted timesheets the signed-in user may approve (manager queue).
 * Cache key: ['timesheets-awaiting', orgId, userId] (AC-911 hook, FR-TS-011).
 * Disabled when orgId or userId are absent.
 */
/** `enabled`: a screen that shows nothing from the list for this login (the timesheet page's count for a non-approver) skips it. */
export function useTimesheetsAwaitingApproval(enabled = true) {
  const { currentUser, role } = useAuth();
  const orgId = currentUser?.org_id;
  const userId = currentUser?.id;

  const queryFn = useInboxQueryFn(() => repositories.timesheet.listAwaitingApproval(userId!, role), (inbox) => timesheetsAwaitingOf(inbox, userId!, role), true);
  return useQuery<TimesheetAwaitingApproval[]>({
    queryKey: awaitingApprovalKey(orgId, userId, role),
    queryFn,
    refetchInterval: pollWhileActive(ELIGIBILITY_REFRESH_MS),
    meta: POLLED_META,
    enabled: Boolean(orgId && userId) && enabled,
  });
}

/**
 * Does the signed-in user have any timesheet to approve or re-open? One narrow row per half, for the
 * rail and phone bar; the approvals page reads the full lists above (#2111).
 */
export function useHasTimesheetApprovalWork(enabled = true) {
  const { currentUser, role } = useAuth();
  const orgId = currentUser?.org_id;
  const userId = currentUser?.id;

  return useQuery<boolean>({
    queryKey: ['timesheet-approval-work', orgId, userId, role],
    queryFn: () => repositories.timesheet.hasApprovalWork(userId!, role),
    refetchInterval: pollWhileActive(ELIGIBILITY_REFRESH_MS),
    meta: POLLED_META,
    enabled: Boolean(orgId && userId) && enabled,
  });
}

// ---------------------------------------------------------------------------
// Slice A — re-openable Approved timesheets (AC-TSC-R3 / F5 surface honesty)
// ---------------------------------------------------------------------------

/**
 * Returns other users' APPROVED timesheets joined to their ERP mirror, so an approver can see which
 * are re-openable now (no ERP document) vs pushed/in-flight (honest note, not a disabled button).
 * Cache key includes org, user and real role. RLS scopes both halves; disabled when
 * orgId/userId are absent. (FR-TSC-060 / F5.)
 */
export function useReopenableApprovedTimesheets() {
  const { currentUser, role } = useAuth();
  const orgId = currentUser?.org_id;
  const userId = currentUser?.id;

  const queryFn = useInboxQueryFn(() => repositories.timesheet.listReopenableApproved(userId!, role), (inbox) => reopenableOf(inbox, userId!, role), true);
  return useQuery<ReopenableApprovedTimesheet[]>({
    queryKey: reopenableApprovedKey(orgId, userId, role),
    queryFn,
    refetchInterval: pollWhileActive(ELIGIBILITY_REFRESH_MS),
    meta: POLLED_META,
    enabled: Boolean(orgId && userId),
  });
}

// ---------------------------------------------------------------------------
// Mutation hook — submit / approve / reject (C2)
// Invalidates both the own-sheets key and the awaiting-approval key on success.
// ---------------------------------------------------------------------------

/**
 * All timesheet transition mutations for the signed-in user.
 * Each mutation invalidates ['timesheets', orgId, userId] and
 * ['timesheets-awaiting', orgId, userId] on success (AC-911 hook).
 */
export function useTimesheetMutations() {
  const queryClient = useQueryClient();
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  const userId = currentUser?.id;

  const invalidateBoth = () => {
    queryClient.invalidateQueries({ queryKey: ownTimesheetsKey(orgId, userId) });
    queryClient.invalidateQueries({ queryKey: ['timesheets-awaiting', orgId, userId] });
    queryClient.invalidateQueries({ queryKey: ['timesheet-approval-work', orgId, userId] });
    // fix-waiting item 3: every transition changes who a Submitted week waits for (submit enters the
    // route, approve/reject/reopen leaves it), so the open route read is refreshed with the same moves.
    queryClient.invalidateQueries({ queryKey: timesheetApprovalRouteScope(orgId, userId) });
  };

  const submit = useMutation<void, Error, { id: string }>({
    mutationFn: ({ id }) => repositories.timesheet.submit(id),
    onSuccess: invalidateBoth,
  });

  // Approval-side caches shared by every approved sheet (invalidated once per batch)...
  const refreshApprovedShared = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ['timesheets-reopenable-approved', orgId, userId] }),
    queryClient.invalidateQueries({ queryKey: ['timesheet-approval-work', orgId, userId] }),
    queryClient.invalidateQueries({ queryKey: pushesAttentionKey(orgId) }),
  ]);
  // ...and the per-sheet push state.
  const refreshPushState = (id: string) =>
    queryClient.invalidateQueries({ queryKey: ['timesheet-push-state', id], exact: true });

  // `batch: true` defers cache refresh to one `settleBatch` call after the whole batch.
  const approve = useMutation<void, Error, { id: string; notes?: string; batch?: boolean }>({
    mutationFn: async ({ id, notes }) => {
      await repositories.timesheet.approve(id, notes);
      await pushAfterApprove(id);
    },
    onSettled: async (_data, error, { id, batch }) => {
      if (batch) return;
      // Refresh history before the pending row disappears, keeping the correction path reachable.
      await Promise.all([refreshApprovedShared(), refreshPushState(id)]);
      if (!error) invalidateBoth();
    },
  });

  /** Once per batch, also after a partial failure so persisted approvals leave the queue. */
  const settleBatch = async (approvedIds: string[]) => {
    await Promise.all([refreshApprovedShared(), ...approvedIds.map(refreshPushState)]);
    // Also when every row failed: stale rows (e.g. approved elsewhere) must leave the queue.
    invalidateBoth();
  };

  const reject = useMutation<void, Error, { id: string; notes?: string }>({
    mutationFn: ({ id, notes }) => repositories.timesheet.reject(id, notes),
    onSuccess: invalidateBoth,
  });

  const reopen = useMutation<void, Error, { id: string }>({
    mutationFn: ({ id }) => repositories.timesheet.reopen(id),
    onSuccess: invalidateBoth,
  });

  // Slice A (AC-TSC-012, FR-TSC-060): re-open an APPROVED sheet to Draft — a pure PMO transition
  // (no ERP call). See ReopenableApprovedSection (Approvals.tsx) for the honest error classification.
  //
  // ⚑ SHOULD-FIX 4 (Luna code review): it must also invalidate the queue it was clicked in AND the
  // push-attention queue. Invalidating only own/awaiting left the re-opened week sitting in the
  // "Approved — re-open for correction" list, and left a Retry offered for a week that is now Draft
  // (a Retry the server will refuse) — both stale until something unrelated happened to refetch them.
  const reopenApproved = useMutation<void, Error, { id: string }>({
    mutationFn: ({ id }) => repositories.timesheet.reopen(id),
    onSuccess: () => {
      invalidateBoth();
      queryClient.invalidateQueries({ queryKey: ['timesheets-reopenable-approved', orgId, userId] });
      queryClient.invalidateQueries({ queryKey: pushesAttentionKey(orgId) });
    },
  });

  // Slice A (AC-TSC-R12, Luna FU-1a round-12 SHOULD-FIX 1): the ONLY in-product route out of a
  // post-submit ERP unknown. An Admin certifies "ERPNext holds no Timesheet for this week", which
  // clears the witness AND releases the held mirror (mig 0159), so the week becomes re-openable. It
  // invalidates the re-open queue (the row leaves the `outcomeUnknown` state) and the push-attention
  // queue (the mirror moved held → failed and carries a new classified reason).
  const attestNoErpDocument = useMutation<void, Error, { id: string; reason: string }>({
    mutationFn: ({ id, reason }) => repositories.timesheet.attestNoErpDocument(id, reason),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['timesheets-reopenable-approved', orgId, userId] });
      queryClient.invalidateQueries({ queryKey: pushesAttentionKey(orgId) });
    },
  });

  return { submit, approve, settleBatch, reject, reopen, reopenApproved, attestNoErpDocument };
}

// ---------------------------------------------------------------------------
// P3b — the Approvals operator surfaces (FR-TSP-085, OQ-TSP-10(C))
// ---------------------------------------------------------------------------

/**
 * The Approvals "needs attention" ERP-push queue (P3b, FR-TSP-085): every `failed`/`held` push
 * visible to the signed-in user. `timesheet_erp_mirror_select` RLS (migration 0136) is the ONLY
 * scoping authority — this hook adds none of its own, matching the RBAC-transparent posture every
 * other timesheet read hook in this file follows.
 */
export function usePushesNeedingAttention() {
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  const userId = currentUser?.id;
  const queryClient = useQueryClient();

  const queryFn = useInboxQueryFn(() => repositories.timesheet.listPushesNeedingAttention(), pushesNeedingAttentionOf);
  const query = useQuery<PushNeedingAttention[]>({
    queryKey: pushesAttentionKey(orgId),
    queryFn,
    enabled: Boolean(orgId),
  });

  // The Retry affordance (`can('push_timesheet', 'timesheet', ctx)` gates it at the call-site) — the
  // SAME repository seam the approve path uses (ADR-0017), never a bespoke second push mechanism.
  const retry = useMutation<void, Error, { timesheetId: string }>({
    mutationFn: ({ timesheetId }) => repositories.timesheet.pushApproved(timesheetId),
    onSettled: (_data, _error, { timesheetId }) => Promise.all([
      queryClient.invalidateQueries({ queryKey: pushesAttentionKey(orgId) }),
      queryClient.invalidateQueries({ queryKey: ['timesheets-reopenable-approved', orgId, userId] }),
      queryClient.invalidateQueries({ queryKey: ['timesheet-push-state', timesheetId], exact: true }),
    ]).then(() => undefined),
  });

  return { ...query, retry };
}

/**
 * The Employee-adopt-link Admin queue + its confirm mutation (P3b, OQ-TSP-10(C) — the owner ruling:
 * adopt-then-CONFIRM, never auto-confirmed). `can('confirm_employee_link', 'employeeLink', ctx)` is
 * the UX gate at the call-site (ADR-0016); `confirm_erp_employee_link` is the enforcement authority.
 */
export function useEmployeeLinkConfirm() {
  const queryClient = useQueryClient();
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;

  const review = useQuery({
    queryKey: proposedLinksKey(orgId),
    queryFn: () => listEmployeeMatchReview({ skipChoicesWhenEmpty: true }),
    enabled: Boolean(orgId),
  });
  // Preserve the existing queue-query shape for its only UI consumer, while supplying the active,
  // same-org identity choices from the same read model.
  const links = { ...review, data: review.data?.links };
  const profiles = review.data?.profiles ?? [];

  const confirm = useMutation<void, Error, { erpEmployeeId: string; profileId: string }>({
    mutationFn: ({ erpEmployeeId, profileId }) => repositories.timesheet.confirmEmployeeLink(erpEmployeeId, profileId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: proposedLinksKey(orgId) });
      // A confirm may unblock an already-failed push (self-heal, FR-TSP-092) — refresh that queue too.
      queryClient.invalidateQueries({ queryKey: pushesAttentionKey(orgId) });
    },
  });

  return { links, profiles, confirm };
}


/**
 * ⚑ I-16 / I-17 (rendered Discover pass, 2026-07-22) — the sheet OWNER'S view of their own push.
 *
 * `getPushState` shipped with ZERO consumers, even though `timesheet_erp_mirror_select` (0136)
 * DELIBERATELY grants the sheet's owner that read: the capability was built, granted, and never wired
 * to a surface. So the person whose week it is — the one who has to re-do it if the hours never reach
 * payroll costing — was the one person who could not find out.
 *
 * It also closes I-16: the ONLY other consumer of push state is the Approvals queue, which by
 * construction lists `failed`/`held` only, so `pending`, `pushing` and `pushed` were unreachable in
 * the running app. On the owner's own week they are the ordinary case.
 *
 * `null` (no mirror row: an unflipped org, or a sheet that has not reached the push path) is a NORMAL
 * state and renders nothing — the badge is supplementary and never gates the page (FR-TSP-173).
 */
export function useOwnTimesheetPushState(timesheetId: string | undefined) {
  return useQuery<TimesheetPushState | null>({
    queryKey: ['timesheet-push-state', timesheetId],
    queryFn: () => repositories.timesheet.getPushState(timesheetId!),
    enabled: Boolean(timesheetId),
  });
}
