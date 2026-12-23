/**
 * FeedbackControl — thumbs up/down + downvote-reason picker for one assistant
 * transcript event (FR-AGP-024/025, AC-AGP-022, NFR-AGP-A11Y-002).
 * Thumbs are keyboard-operable with programmatic aria-labels ("Good response" /
 * "Bad response") — the icon-less text-button treatment keeps the locked
 * monoline icon set unchanged (no icon exists for thumbs; DESIGN.md "text, not
 * color alone" is satisfied by the label itself). Thumbs-down reveals a
 * downvote-reason picker with the four token-styled reason buttons.
 * Optimistic UI: local rating state updates on click; the DB row (via onRate)
 * is the durable record — a denied UPDATE (non-owner) simply leaves the row
 * unchanged server-side (Error-Handling table), no destructive client effect.
 */
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { DownvoteReason } from '@/src/lib/db/agentEvents';
import { askWhatWentWrong, trackAgentFeedbackRated } from '@/src/lib/analytics';
import { safeTrack } from '@/src/lib/analytics/safeTrack';

const DOWNVOTE_REASONS: { value: DownvoteReason; label: string }[] = [
  { value: 'inaccurate', label: 'Inaccurate' },
  { value: 'not_helpful', label: 'Not helpful' },
  { value: 'wrong_tool', label: 'Wrong tool' },
  { value: 'too_slow', label: 'Too slow' },
]; // English defaults; rendered through feedback.<value>

interface FeedbackControlProps {
  eventId: string;
  /** The run this response belongs to; joins the rating to its AI trace (FR-PHO-005). */
  runId: string;
  onRate: (eventId: string, rating: 'up' | 'down', reason?: DownvoteReason) => void;
  text?: string;
  onRetry?: () => void;
}

const thumbButtonClasses =
  'grid size-6 place-items-center rounded-badge text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring max-sm:size-11';

export const FeedbackControl: React.FC<FeedbackControlProps> = ({ eventId, runId, onRate, text = '', onRetry }) => {
  const { t } = useTranslation('assistantPanel');
  const [rating, setRating] = useState<'up' | 'down' | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const anchorId = eventId.replace(/[^\w-]/g, '');

  const handleUp = () => {
    setRating('up');
    setPickerOpen(false);
    onRate(eventId, 'up', undefined);
    safeTrack(() => trackAgentFeedbackRated('up', undefined, runId));
  };

  const handleDown = () => {
    setRating('down');
    setPickerOpen(true);
  };

  const handleReason = (reason: DownvoteReason) => {
    setPickerOpen(false);
    onRate(eventId, 'down', reason);
    safeTrack(() => trackAgentFeedbackRated('down', reason, runId));
    // #1532 S9: one optional "what went wrong?" beside this answer (gated + published check inside).
    safeTrack(() => askWhatWentWrong(runId, `[data-feedback-event="${anchorId}"]`));
  };

  const handleCopy = () => {
    if (navigator.clipboard?.writeText) void navigator.clipboard.writeText(text).catch(() => {});
  };

  return (
    <div className="flex flex-col gap-1" data-feedback-event={anchorId}>
      <div className="-ml-1.5 flex items-center gap-0.5 max-sm:-ml-2.5">
        <button type="button" onClick={handleCopy} aria-label={t('copy', 'Copy')} title={t('copy', 'Copy')} className={thumbButtonClasses}>
          <svg aria-hidden="true" viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></svg>
        </button>
        {onRetry && <button type="button" onClick={onRetry} aria-label={t('retry', 'Retry')} title={t('retry', 'Retry')} className={thumbButtonClasses}><svg aria-hidden="true" viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg></button>}
        <button
          type="button"
          onClick={handleUp}
          aria-label={t('goodLabel', 'Good response')}
          aria-pressed={rating === 'up'}
          className={thumbButtonClasses}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M7 10v12M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z" /></svg>
        </button>
        <button
          type="button"
          onClick={handleDown}
          aria-label={t('badLabel', 'Bad response')}
          aria-pressed={rating === 'down'}
          className={thumbButtonClasses}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M17 14V2M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z" /></svg>
        </button>
      </div>

      {pickerOpen && (
        <div role="group" aria-label={t('feedback.whatWentWrong', 'What went wrong?')} className="flex flex-wrap gap-1">
          {DOWNVOTE_REASONS.map((r) => (
            <button
              key={r.value}
              type="button"
              onClick={() => handleReason(r.value)}
              className="rounded-md border border-border px-2 py-0.5 text-panel text-foreground hover:bg-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t(`feedback.${r.value}`, r.label)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
