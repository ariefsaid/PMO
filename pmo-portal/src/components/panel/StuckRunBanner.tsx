/**
 * StuckRunBanner — surfaces when an active run's heartbeat has gone stale
 * (FR-AGP-022/023, AC-AGP-020/021, NFR-AGP-A11Y-001/002). Keyed purely on
 * `now - lastProgressAt > STUCK_RUN_STALE_MS` while `status` is an active state
 * ('running'/'paused'/'needs-approval') — independent of SSE liveness: a live
 * SSE can be silently wedged, a dropped SSE can be genuinely still working
 * server-side (the server-side heartbeat is the source of truth).
 *
 * Copy posture: a slow-but-working run reads as REASSURANCE, not alarm. When the
 * panel can share how much the agent has already done (doneCount/lastActivity from
 * the persistent activity trail), the banner frames the wait as "this is a bigger
 * question, N steps done so far" with a clear way to stop. Reuses the ErrorCard's
 * role="status"/card token treatment (AssistantPanel.tsx).
 */
import React from 'react';
import { useTranslation } from 'react-i18next';
import type { AgentRunStatus } from '@/src/lib/agent/runtime/port';
import { STUCK_RUN_STALE_MS } from './stuckRun.constants';

const ACTIVE_STATUSES: readonly AgentRunStatus[] = ['running', 'paused', 'needs-approval'];

interface StuckRunBannerProps {
  status: AgentRunStatus;
  lastProgressAt: string | null;
  /** How many activity-trail steps have completed so far (optional, from the panel). */
  doneCount?: number;
  /** Friendly label of the most recently completed step (optional, from the panel). */
  lastActivity?: string;
  onRetry: () => void;
  onCancel: () => void;
}

export const StuckRunBanner: React.FC<StuckRunBannerProps> = ({
  status,
  lastProgressAt,
  doneCount,
  lastActivity,
  onRetry,
  onCancel,
}) => {
  const { t } = useTranslation('assistantPanel');
  if (!ACTIVE_STATUSES.includes(status)) return null;
  if (lastProgressAt === null) return null;

  const elapsed = Date.now() - new Date(lastProgressAt).getTime();
  if (elapsed <= STUCK_RUN_STALE_MS) return null;

  const completedSteps = doneCount ?? 0;
  const body =
    completedSteps > 0
      ? lastActivity
        ? t('stuck.biggerLast', { count: completedSteps, last: lastActivity, defaultValue_one: 'This is a bigger question — {{count}} step done so far (last: {{last}}). You can keep waiting or stop.', defaultValue_other: 'This is a bigger question — {{count}} steps done so far (last: {{last}}). You can keep waiting or stop.' })
        : t('stuck.bigger', { count: completedSteps, defaultValue_one: 'This is a bigger question — {{count}} step done so far. You can keep waiting or stop.', defaultValue_other: 'This is a bigger question — {{count}} steps done so far. You can keep waiting or stop.' })
      : t('stuck.slower', 'This is taking a little longer than usual — you can keep waiting, or stop and try again.');

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={t('stuck.label', 'Still working')}
      className="mx-3 my-2 shrink-0 overflow-hidden rounded-xl border border-border bg-muted text-panel"
    >
      <div className="px-3 py-1.5 text-xs font-medium text-muted-foreground">{t('stuck.title', 'Still working…')}</div>
      <div className="border-t border-border bg-card p-3">
        <p className="text-panel text-muted-foreground">{body}</p>
        <div className="mt-2 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            aria-label={t('stop', 'Stop')}
            className="h-7 rounded-sm border border-transparent bg-primary px-2.5 py-0 text-xs font-medium text-primary-foreground hover:bg-primary/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring max-sm:h-11"
          >
            {t('stop', 'Stop')}
          </button>
          <button
            type="button"
            onClick={onRetry}
            aria-label={t('retry', 'Retry')}
            className="h-7 rounded-sm border border-border px-2.5 py-0 text-xs font-medium text-foreground hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring max-sm:h-11"
          >
            {t('retry', 'Retry')}
          </button>
        </div>
      </div>
    </div>
  );
};
