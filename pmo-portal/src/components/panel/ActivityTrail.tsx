/**
 * ActivityTrail — a compact, persistent vertical checklist of what the agent has done
 * and is doing during a run. Surfaces the live step trail (useAssistantPanel's
 * `activityTrail`) so a slow or thrashing run is transparent, not a frozen mystery box.
 *
 * Each step is a task row: a numbered or completed marker, a friendly label, optional result
 * detail and a localized status badge. The list is not a second live region; Thinking owns the
 * single run status announcement.
 *
 * UX-only — driven by the SAME step/tool events the panel already consumes; no new event
 * type. Renders nothing when the trail is empty (the StreamingIndicator covers that case).
 */
import React from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import type { TrailStep } from '@/src/hooks/useAssistantPanel';
import { Crossfade } from '@/src/components/ui/Crossfade';
import { friendlyActivity } from '@/src/lib/agent/activityLabel';

interface ActivityTrailProps {
  items: TrailStep[];
}

function detailText(detail: string | undefined, t: TFunction<'assistantPanel'>): string | null {
  if (!detail) return null;
  const found = /^([0-9]+) found$/.exec(detail);
  return found
    ? t('activityRow.found', { count: Number(found[1]), defaultValue: '{{count}} results' })
    : detail;
}

export const ActivityTrail: React.FC<ActivityTrailProps> = ({ items }) => {
  const { t } = useTranslation('assistantPanel');
  if (items.length === 0) return null;

  return (
    <ul aria-label={t('activityLabel', 'Assistant activity')} className="mt-2 space-y-2 text-sm motion-reduce:animate-none">
      {items.map((step, index) => (
        <li
          key={step.id}
          className="flex min-h-12 items-center gap-3 rounded-lg border border-border bg-card px-3 py-2 motion-reduce:animate-none"
        >
          <Crossfade swapKey={step.failed ? 'failed' : step.done ? 'done' : 'busy'}>
            {step.failed ? (
              <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full bg-destructive/10 text-xs font-semibold text-destructive-text">
                !
              </span>
            ) : step.done ? (
              <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full bg-secondary text-xs font-semibold text-secondary-foreground">
                ✓
              </span>
            ) : (
              <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full bg-secondary text-xs font-semibold text-secondary-foreground">
                {index + 1}
              </span>
            )}
          </Crossfade>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm text-foreground">{friendlyActivity(step.label, t)}</p>
            {detailText(step.detail, t) && (
              <p className="mt-0.5 text-xs tabular-nums text-muted-foreground">
                {detailText(step.detail, t)}
              </p>
            )}
          </div>
          <span className="shrink-0 rounded-full bg-secondary px-2 py-1 text-sm text-secondary-foreground">
            {step.failed
              ? t('activityRow.failed', 'Failed')
              : step.done
                ? t('activityRow.done', 'Done')
                : t('activityRow.inProgress', 'In progress')}
          </span>
        </li>
      ))}
    </ul>
  );
};
