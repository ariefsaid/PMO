import { DisclosurePanel } from '@/src/components/blocks/DisclosurePanel';
import { AttentionRow } from '@/src/components/blocks/AttentionRow';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { describePushMutationError } from '@/src/lib/adapterSeam/pushErrorCopy';
import { usePermission } from '@/src/auth/usePermission';
import { usePushesNeedingAttention } from '@/src/hooks/useTimesheetApproval';
import { useAuth } from '@/src/auth/useAuth';
import { weekLabel } from '../timesheets/TimesheetBulkApprove';
import { PushStateBadge } from '@/src/components/timesheets/PushStateBadge';

/**
 * P3b (FR-TSP-085) — the "needs attention" ERP-push queue. Every `failed`/`held` push visible to the
 * caller (RLS is the only scoping authority, task 4.x). NOTHING renders when the list is empty — an
 * unflipped org, or one with no failures, sees no trace of this section (FR-TSP-173).
 */
/** The count at the closed card's right: failed pushes in red text, held ones in muted text. Nothing when zero. */
function PushCount({ rows }: { rows: Array<{ push_state: string }> }) {
  const { t } = useTranslation();
  const failed = rows.filter((row) => row.push_state === 'failed').length;
  const held = rows.length - failed;
  return (
    <>
      {held > 0 && <span data-testid="push-held-count" className="text-control font-normal tabular-nums text-muted-foreground">{t('approvals.pushAttention.heldCount', '{{count}} held', { count: held })}</span>}
      {failed > 0 && <span data-testid="push-failed-count" className="text-control font-medium tabular-nums text-destructive-text">{t('approvals.pushAttention.failedCount', '{{count}} failed', { count: failed })}</span>}
    </>
  );
}

export function PushAttentionSection() {
  const { t } = useTranslation();
  const { currentUser } = useAuth();
  const may = usePermission();
  const { toast } = useToast();
  const { data, isPending, isError, refetch, retry: retryMutation } = usePushesNeedingAttention();
  const [retryingId, setRetryingId] = useState<string | null>(null);

  if (isError) {
    return (
      <section
        className="mb-4"
        aria-label={t('approvals.pushAttention.title', 'ERP pushes needing attention')}
      >
        <h2 className="mb-2 text-control font-semibold text-muted-foreground">
          {t('approvals.pushAttention.title', 'ERP pushes needing attention')}
        </h2>
        <ListState
          variant="error"
          title={t('approvals.queue.loadError', "Couldn't load {{queue}}", {
            queue: t('approvals.pushAttention.title', 'ERP pushes needing attention').toLowerCase(),
          })}
          sub={t('approvals.queue.loadErrorSub', 'Try again to refresh this queue.')}
          onRetry={() => {
            void refetch();
          }}
        />
      </section>
    );
  }

  if (isPending || !data || data.length === 0) return null;

  return (
    <section
      className="mb-4"
      aria-label={t('approvals.pushAttention.title', 'ERP pushes needing attention')}
    >
      <DisclosurePanel endArrow label={t('approvals.pushAttention.title', 'ERP pushes needing attention')} trailing={<PushCount rows={data} />}>
      <div className="mt-2 space-y-1.5">
        {data.map((row) => {
          const canRetry = may('push_timesheet', 'timesheet', {
            currentUserId: currentUser?.id,
            record: { approved_by: row.approved_by },
          });
          return (
            <AttentionRow
              key={row.timesheet_id}
            >
              <div className="min-w-0">
                <div className="text-sm font-medium">{row.owner_name}</div>
                <div className="mt-0.5 text-control text-muted-foreground">
                  {weekLabel(row.week_start_date, t)}
                </div>
              </div>
              <PushStateBadge
                state={{ push_state: row.push_state, push_error: row.push_error, ts_number: row.ts_number }}
                canRetry={canRetry}
                retryLoading={retryingId === row.timesheet_id && retryMutation.isPending}
                // ⚑ I-13 (rendered Discover pass, 2026-07-22) — this Retry gave ZERO feedback: no
                // toast, no state change, no console error, while the budget surface's Retry two
                // screens away toasts both outcomes. A silent retry is indistinguishable from a dead
                // button, so an operator either gives up or clicks it repeatedly. BOTH outcomes are
                // now stated, at the call site that knows which row they belong to.
                onRetry={() => {
                  setRetryingId(row.timesheet_id);
                  retryMutation.mutate(
                    { timesheetId: row.timesheet_id },
                    {
                      onSuccess: () =>
                        toast(
                          t('approvals.pushAttention.retrySuccess', 'Timesheet pushed to ERPNext'),
                          `${row.owner_name} · ${weekLabel(row.week_start_date, t)}`,
                          'success',
                        ),
                      // ⚑ NEW-2 (rendered re-verification, 2026-07-22) — I-13 gave this Retry a
                      // voice and gave it the WRONG one. `classifyMutationError` is the generic CRUD
                      // classifier: it passes the server's message through as `detail`, so the toast
                      // read "That timesheet could not be pushed — timesheet-not-approved (status
                      // Submitted)" — a raw adapter token on an operator surface, the precise thing
                      // `pushErrorCopy` exists to prevent and which the badge two lines above already
                      // obeys. A push failure is translated by the push vocabulary, on EVERY path.
                      onError: (err) => {
                        const copy = describePushMutationError(err);
                        toast(
                          t(
                            'approvals.pushAttention.retryFailure',
                            'That timesheet could not be pushed',
                          ),
                          copy.remedy ? `${copy.message} ${copy.remedy}` : copy.message,
                          'warning',
                        );
                      },
                      onSettled: () => setRetryingId(null),
                    },
                  );
                }}
              />
            </AttentionRow>
          );
        })}
      </div>
      </DisclosurePanel>
    </section>
  );
}
