import React from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/src/components/blocks/Icon';
import type { PendingPushState } from '@/src/lib/adapterSeam/pendingPush';

/**
 * ADR-0056 / AC-CUA-060 — the per-task pending-push badge for an externally-owned task write.
 * Renders nothing for `idle`, so PMO-owned surfaces stay byte-for-byte (AC-CUA-061 — TasksTab wires
 * this in only when `routeTaskWrite() === 'external'`). DESIGN.md tokens only; the distinct LABEL
 * always rides alongside the icon (never colour-only — DESIGN.md Tinted-Status / color-not-only).
 *
 * The three non-idle states map to the shared `PendingPushState` machine:
 *   pushing    → neutral muted pill + a spinning sync icon (the write is in-flight)
 *   pushed     → success pill + a check (the mirrored read-model has converged)
 *   push-failed → destructive pill + an alert, carrying the classified external-error headline
 *
 * Confinement (FR-CUA-012, review fix #6): the badge is a GENERIC task-surface molecule — no
 * external-system brand vocabulary lives here. The label/tooltip wording is generic 'external system'
 * to match the aria-labels (the tier is unnamed at this layer); the brand label is rendered only at
 * the Integrations view boundary, where it belongs.
 *
 * AA contrast (review fix #8): the pushed/push-failed text uses the AA-darkened tinted-status label
 * tokens (`--status-won-text` / `--status-lost-text`, the StatusPill `won`/`lost` idiom — ≥6:1 on the
 * canvas in both themes), NOT the raw `--success`/`--destructive` tokens (which failed AA at 4.17:1 on
 * the tinted fill). Text sits on the board 11.5px register.
 */
export interface TaskPushBadgeProps {
  state: PendingPushState;
}

export const TaskPushBadge: React.FC<TaskPushBadgeProps> = ({ state }) => {
  // `tasks` carries this badge's labels (both languages) — no hard-coded strings.
  const { t } = useTranslation(['common', 'procurement', 'tasks']);
  if (state.status === 'idle') return null;

  // FR-ECA-030: the purchase predates the ERP connection and finishes in PMO. Information, not a failure: neutral, no alert icon.
  // The reason is the translated line, not the server's English headline, so screen readers speak the user's language.
  if (state.status === 'not-sent') {
    const defaultReason = 'Not sent: this purchase started before the ERP connection';
    const reason = state.error?.headline && state.error.headline !== defaultReason
      ? state.error.headline
      : t('procurement:ledger.notSentReason', defaultReason);
    const detail = state.error?.headline && state.error.headline !== defaultReason
      ? state.error.detail
      : reason;
    return (
      <span
        role="status"
        aria-label={reason}
        title={detail}
        className="inline-flex items-center gap-1 rounded-full border border-border bg-secondary px-2 py-0.5 text-sm font-semibold text-muted-foreground"
      >
        <Icon name="info" className="size-3" />
        {t('procurement:ledger.notSent', 'Not sent')}
      </span>
    );
  }

  if (state.status === 'pushing') {
    return (
      <span
        role="status"
        aria-label={t('tasks:push.pushingAria', 'pushing to external system')}
        title={t('tasks:push.pushingTitle', 'Syncing to the external system')}
        className="inline-flex items-center gap-1 rounded-full border border-border bg-secondary px-2 py-0.5 text-sm font-semibold text-muted-foreground"
      >
        <Icon name="refresh" className="size-3 animate-spin" />
        {t('tasks:push.pushing', 'Pushing…')}
      </span>
    );
  }

  if (state.status === 'pushed') {
    return (
      <span
        role="status"
        aria-label={t('tasks:push.pushedAria', 'pushed to external system')}
        title={t('tasks:push.pushedTitle', 'Synced to the external system')}
        style={{ color: 'hsl(var(--status-won-text))' }}
        className="inline-flex items-center gap-1 rounded-full border border-success/30 bg-success/10 px-2 py-0.5 text-sm font-semibold"
      >
        <Icon name="check" className="size-3" />
        {t('tasks:push.pushed', 'Pushed')}
      </span>
    );
  }

  // push-failed — carries the classified external-error headline (AC-CUA-062).
  const headline = state.error?.headline ?? t('tasks:push.pushFailed', 'Push failed');
  // Review fix #8: avoid the duplicated 'push failed: Push failed' when the headline is the generic
  // default — the visible 'Push failed' label already conveys the state; the aria carries the reason
  // only when there IS a specific one.
  const ariaLabel = headline === t('tasks:push.pushFailed', 'Push failed')
    ? t('tasks:push.pushFailedAria', 'push failed')
    : t('tasks:push.pushFailedAriaWithReason', 'push failed: {{reason}}', { reason: headline });
  return (
    <span
      role="status"
      aria-label={ariaLabel}
      title={state.error?.detail ?? t('tasks:push.pushFailedTitle', 'The push to the external system failed')}
      style={{ color: 'hsl(var(--status-lost-text))' }}
      className="inline-flex items-center gap-1 rounded-full border border-destructive/30 bg-destructive/10 px-2 py-0.5 text-sm font-semibold"
    >
      <Icon name="alert" className="size-3" />
      {t('tasks:push.pushFailed', 'Push failed')}
    </span>
  );
};
