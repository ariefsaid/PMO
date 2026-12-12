import React from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { statusVariantOf } from '@/src/lib/status/statusMap';
import { describePushError } from '@/src/lib/adapterSeam/pushErrorCopy';
import type { TimesheetPushState } from '@/src/lib/db/timesheetPush';

// Tone comes from the ONE status registry (F1a: push held = amber, failed = red, pushed = green on
// EVERY push surface — the badge previously showed pushed grey while expense postings showed green).
const stateVariant = (pushState: string) => statusVariantOf('push', pushState);

export interface PushStateBadgeProps {
  /** `null` ⇒ no mirror row exists (an unflipped org, or a sheet that hasn't reached the push path).
   *  FR-TSP-173: this renders NOTHING — the badge is supplementary and its absence never blocks the
   *  page's render. */
  state: TimesheetPushState | null;
  /** ADR-0016 UX gate result — `can('push_timesheet', 'timesheet', ctx)`. The Retry affordance is
   *  offered ONLY when true AND the state is `failed`/`held`; the RPC (`approved_timesheet_for_push`
   *  + `approvalGuard.ts`) is the real authority regardless of this flag. */
  canRetry: boolean;
  onRetry?: () => void;
  retryLoading?: boolean;
}

/**
 * P3b (FR-TSP-085, FR-TSP-173) — the ERP push-state badge. One of the four
 * `timesheet_erp_mirror.push_state` values, `DESIGN.md`-tokened via the shared `StatusPill` (the
 * Quiet-Status Rule — dot + label, never a loud filled slab). `failed`/`held` additionally surface the
 * classified `push_error` and, when the viewer is authorized AND a retry can actually work, a Retry
 * affordance.
 *
 * ⚑ I-14 / I-15 (rendered Discover pass, 2026-07-22). Two defects, one root: `push_error` is a MACHINE
 * token and this component treated it as prose. It PRINTED it (`activity-type-unconfigured: binding
 * config has no default_activity_type` on an operator surface) and it offered **Retry** regardless of
 * what it said — including for ERP-side configuration a retry can never supply. The budget surface
 * already gets exactly this contract right for `unstamped-activation`: explain the real route, and
 * offer no button that can only ever fail. `describePushError` decides both, once, for both surfaces.
 */
export const PushStateBadge: React.FC<PushStateBadgeProps> = ({
  state,
  canRetry,
  onRetry,
  retryLoading = false,
}) => {
  const { t } = useTranslation();
  if (!state) return null;
  // UX-084: accounting-update wording, secondary to the approval status pill beside it. Literal keys
  // (i18n completeness gate).
  const label: Record<TimesheetPushState['push_state'], string> = {
    pending: t('uxs28.push.pending', 'Accounting update waiting'),
    pushing: t('uxs28.push.pushing', 'Updating accounting…'),
    pushed: t('uxs28.push.pushed', 'Accounting up to date'),
    failed: t('uxs28.push.failed', 'Accounting update needs attention'),
    held: t('uxs28.push.held', 'Accounting update on hold'),
  };
  const needsAttention = state.push_state === 'failed' || state.push_state === 'held';
  const copy = describePushError(state.push_error);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <StatusPill variant={stateVariant(state.push_state)}>
        {label[state.push_state] ?? state.push_state}
      </StatusPill>
      {state.push_state === 'pushed' && state.ts_number && (
        <span className="text-control text-muted-foreground">{state.ts_number}</span>
      )}
      {needsAttention && state.push_error && (
        <span className="text-control text-muted-foreground">{copy.message}</span>
      )}
      {/* A withheld Retry must never be a silent withholding: the operator's next act IS the remedy,
          so it takes the button's place rather than leaving a gap where an affordance used to be.
          A Retry that waits on a setting (no ERP company) shows its remedy beside the button. */}
      {needsAttention && copy.remedy && (
        <span data-testid="push-error-remedy" className="text-control text-muted-foreground">
          {copy.remedy}
        </span>
      )}
      {needsAttention && copy.retryable && canRetry && onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry} loading={retryLoading} disabled={retryLoading}>
          {t('ui.listState.retry', 'Retry')}
        </Button>
      )}
    </div>
  );
};
