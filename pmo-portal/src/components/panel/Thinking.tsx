/**
 * Thinking — the in-conversation "the assistant is working" presence: where the answer will
 * appear, a pixel-grid loader with the live step label and, after a few seconds, a ticking
 * elapsed counter so a slow run is visibly alive. UX-only; driven by the step events the panel
 * already consumes. Strictly DESIGN.md tokens.
 *
 * Announcement: the status region holds the step label only, so a screen reader hears "working"
 * once per label change. The elapsed counter ticks every second OUTSIDE the live region and is
 * hidden from assistive tech (#2047 accessibility audit).
 * Adapted from MIT-licensed sources; notice in ./THIRD_PARTY_NOTICE.md.
 */
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { friendlyActivity } from '@/src/lib/agent/activityLabel';
import type { TrailStep } from '@/src/hooks/useAssistantPanel';
import { Icon } from '@/src/components/blocks/Icon';
import { ActivityTrail } from './ActivityTrail';
import { LoadingState } from './LoadingState';

const EMPTY_STEPS: TrailStep[] = [];

export const Thinking: React.FC<{ label?: string | null; items?: TrailStep[] }> = ({ label, items = EMPTY_STEPS }) => {
  const { t } = useTranslation('assistantPanel');
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, []);

  const text = label ? friendlyActivity(label, t) : t('working', "Working on your answer");

  return (
    <div className="space-y-1 py-1">
      <div className="flex items-center gap-2.5">
        <div role="status" aria-live="polite" aria-atomic="true" className="flex">
          <LoadingState label={text} />
        </div>
        {/* Only after a few seconds: no clutter on a fast reply, reassurance on a slow one. */}
        {elapsed >= 3 && (
          <span aria-hidden="true" className="text-sm tabular-nums text-muted-foreground">
            {t('elapsedSeconds', { count: elapsed, defaultValue: '{{count}}s' })}
          </span>
        )}
      </div>
      {items.length > 0 && (
        <details className="group max-w-full">
          <summary className="flex min-h-9 w-fit cursor-pointer list-none items-center gap-2 rounded-md px-1 text-sm text-muted-foreground hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
            <span aria-hidden="true" className="text-foreground">✦</span>
            <span>{t('thinking.thoughtFor', { count: elapsed, defaultValue: 'Thought for {{count}} seconds' })}</span>
            <Icon name="chev" aria-hidden="true" className="size-3.5 transition-transform group-open:rotate-90 motion-reduce:transition-none" />
          </summary>
          <ActivityTrail items={items} />
        </details>
      )}
    </div>
  );
};
