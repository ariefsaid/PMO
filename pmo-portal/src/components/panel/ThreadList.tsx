/**
 * ThreadList — the caller's own recent conversation threads (FR-AGP-020, AC-AGP-019).
 * Semantic vertical tab list with a keyboard-operable <button role="tab"> per conversation
 * (NFR-AGP-A11Y-003). Props arrive already ordered (pinned-first, then
 * recency — DAL owns the order, listAgentThreads) — this component renders as given.
 * Scope safety: the DAL only returns the caller's own live rows (RLS) — this
 * component never receives another user's thread.
 */
import React from 'react';
import { useTranslation } from 'react-i18next';
import type { AgentThreadListItem } from '@/src/lib/db/agentThreads';

interface ThreadListProps {
  threads: AgentThreadListItem[];
  activeThreadId?: string | null;
  /** ADR-0043 (FR-AGP-021): resume-on-open needs the thread's latest run id (null when
   * the thread has no runs yet). */
  onOpen: (threadId: string, latestRunId: string | null) => void;
}

/** Shape of `agent_threads.scope` (ADR-0043 §1) — `{type, id, label}`, a UI-only hint
 * (FR-AGP-002), never an authorization input. `scope` is untyped jsonb on the DB row, so
 * this narrows defensively rather than trusting the column's static type. */
function scopeLabel(scope: AgentThreadListItem['scope']): string | null {
  if (scope !== null && typeof scope === 'object' && !Array.isArray(scope)) {
    const label = (scope as Record<string, unknown>).label;
    if (typeof label === 'string' && label.length > 0) {
      return label;
    }
  }
  return null;
}

export const ThreadList: React.FC<ThreadListProps> = ({ threads, activeThreadId, onOpen }) => {
  const { t } = useTranslation('assistantPanel');
  return (
    <div className="p-2">
      <ul role="tablist" aria-label={t('recentConversations', 'Recent conversations')} className="flex flex-col gap-0.5">
        {threads.map((thread, index) => {
          const label = scopeLabel(thread.scope);
          const active = activeThreadId === undefined ? index === 0 : thread.id === activeThreadId;
          return (
            <li key={thread.id} role="presentation">
              <button
                type="button"
                onClick={() => onOpen(thread.id, thread.latestRunId)}
                role="tab"
                aria-selected={active}
                tabIndex={active || (activeThreadId === null && index === 0) ? 0 : -1}
                onKeyDown={(event) => {
                  const lastIndex = threads.length - 1;
                  const nextIndex = event.key === 'ArrowRight' || event.key === 'ArrowDown'
                    ? (index + 1) % threads.length
                    : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
                      ? (index - 1 + threads.length) % threads.length
                      : event.key === 'Home'
                        ? 0
                        : event.key === 'End'
                          ? lastIndex
                          : index;
                  if (nextIndex === index) return;
                  event.preventDefault();
                  event.currentTarget.closest('[role="tablist"]')
                    ?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[nextIndex]
                    ?.focus();
                }}
                className={`flex min-h-10 w-full items-center justify-between gap-2 rounded-sm px-2.5 py-2 text-left text-panel text-foreground hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring ${active ? 'bg-muted font-medium' : ''}`}
              >
                {thread.pinned_at !== null && (
                  <span
                    data-pinned-marker
                    className="order-1 shrink-0 rounded-badge border border-border bg-card px-1.5 py-0.5 text-xs text-muted-foreground"
                  >
                    {t('pinned', 'Pinned')}
                    {/* Separator so the accessible name reads "Pinned. <title>" instead of
                        concatenating directly onto the title (F2, NFR-AGP-A11Y-003). */}
                    <span className="sr-only">. </span>
                  </span>
                )}
                <span className="order-none flex min-w-0 flex-1 flex-col">
                  <span className="truncate">{thread.title}</span>
                  {label !== null && (
                    <span className="truncate text-xs text-muted-foreground">{label}</span>
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {threads.length === 0 && <p className="px-2 py-1.5 text-panel text-muted-foreground">{t('noConversations', 'No conversations yet.')}</p>}
    </div>
  );
};
