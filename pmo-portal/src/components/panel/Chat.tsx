/**
 * Chat — the scrollable conversation: user messages, assistant rows and runs of tool chips.
 * role="log" aria-live="polite": AT announces new additions without refocusing.
 * Auto-scrolls to the latest entry unless the user has scrolled up.
 * NFR-AP-PERF-002: keyed entries prevent full-list re-render on each token; each row is memoised
 * (#2047 performance audit), so a streamed frame re-renders only the streaming row.
 * Adapted from MIT-licensed sources; notice in ./THIRD_PARTY_NOTICE.md.
 * NFR-AP-PERF-003: capped at TRANSCRIPT_CAP visible entries; a "Show earlier"
 *   affordance expands to show all when the cap is exceeded.
 * FR-AP-013.
 */
import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import type { TranscriptEntry, ChipStateMap, ChipMessageMap, AnsweredMap, RunPhase } from '@/src/hooks/useAssistantPanel';
import type { DownvoteReason } from '@/src/lib/db/agentEvents';
import { TranscriptItem } from './TranscriptItem';
import { ToolChips } from './ToolChips';

/** NFR-AP-PERF-003: maximum number of visible transcript entries before the cap kicks in. */
const TRANSCRIPT_CAP = 200;

interface ChatProps {
  transcript: TranscriptEntry[];
  /**
   * Optional slot rendered when transcript is empty (e.g. EmptyState).
   * Lives inside the role="log" container so the live region is always present
   * in the DOM regardless of transcript state (AC-AP-021).
   */
  emptySlot?: React.ReactNode;
  /**
   * A3: chip state keyed by pendingId — each needs-approval chip has its own state.
   * Blocker-8 fix: not a single global atom; supports sequential proposals in one run.
   */
  chipStateMap?: ChipStateMap;
  chipMessageMap?: ChipMessageMap;
  /**
   * Review-remediation item 3 (F3): resolved ask-user answers keyed by
   * questionId, threaded down to TranscriptItem/QuestionChips.
   */
  answeredMap?: AnsweredMap;
  /**
   * Review-remediation item 3 (F3): the panel's run phase — threaded down so a
   * pending question can hard-disable itself while phase==='out-of-credits'.
   */
  phase?: RunPhase;
  /** A3: approve callback threaded down. */
  onApprove?: () => void;
  /** A3: deny callback threaded down. */
  onDeny?: () => void;
  /**
   * ADR-0045 §2: called with (questionId, optionId?, freeText?) when the user
   * resolves a pending ask-user question via QuestionChips.
   */
  onAnswer?: (questionId: string, optionId?: string, freeText?: string) => void;
  /**
   * ADR-0043 (FR-AGP-024/025): rate-feedback callback threaded down to
   * assistant rows. Thumbs render only when this is provided.
   */
  onRate?: (eventId: string, rating: 'up' | 'down', reason?: DownvoteReason) => void;
  onRetry?: () => void;
  /**
   * Rows that belong under the newest message while a run is live or has failed (working cue,
   * activity trail, error card). They sit after every message inside the scroll area, so the
   * user's eye never has to leave the question to see what the assistant is doing. Outside the
   * log region on purpose: the cue carries its own live region and must not announce twice.
   */
  trailing?: React.ReactNode;
}

/** Consecutive tool events read as one run of chips, not a stack of separate rows. */
type Row = { key: string; entry: TranscriptEntry } | { key: string; tools: TranscriptEntry[] };

const toolPayloadCache = new WeakMap<TranscriptEntry, { entries: TranscriptEntry[]; payloads: unknown[] }>();

function payloadsForTools(entries: TranscriptEntry[]): unknown[] {
  const first = entries[0];
  if (!first) return [];
  const cached = toolPayloadCache.get(first);
  if (cached && cached.entries.length === entries.length && cached.entries.every((entry, index) => entry === entries[index])) {
    return cached.payloads;
  }
  const payloads = entries.map((entry) => entry.event.payload);
  toolPayloadCache.set(first, { entries: [...entries], payloads });
  return payloads;
}

function toRows(entries: TranscriptEntry[]): Row[] {
  const rows: Row[] = [];
  for (const entry of entries) {
    const last = rows[rows.length - 1];
    if (entry.event.type !== 'tool') rows.push({ key: entry.key, entry });
    else if (last && 'tools' in last) last.tools.push(entry);
    else rows.push({ key: entry.key, tools: [entry] });
  }
  return rows;
}

// A row re-renders only when one of its entries changed identity (the streaming one does).
const ToolRun = React.memo(
  ({ tools }: { tools: TranscriptEntry[] }) => <ToolChips payloads={tools.map((t) => t.event.payload)} />,
  (a, b) => a.tools.length === b.tools.length && a.tools.every((t, i) => t === b.tools[i]),
);
ToolRun.displayName = 'ToolRun';

export const Chat: React.FC<ChatProps> = ({ transcript, emptySlot, chipStateMap, chipMessageMap, answeredMap, phase, onApprove, onDeny, onAnswer, onRate, onRetry, trailing }) => {
  const bottomRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [atBottom, setAtBottom] = useState(true);
  // NFR-AP-PERF-003: when true, all entries are shown (user clicked "Show earlier")
  const { t } = useTranslation('assistantPanel');
  const [showAll, setShowAll] = useState(false);

  // Reset showAll when a new conversation clears the transcript
  useEffect(() => {
    if (transcript.length === 0) setShowAll(false);
  }, [transcript.length]);

  // Track whether the user has scrolled up manually
  const handleScroll = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setAtBottom(distanceFromBottom < 40);
  }, []);

  // Auto-scroll to bottom when new entries arrive (unless user scrolled up).
  // 'instant', deliberately (#2126): a new chunk used to re-start a smooth tween that
  // interrupted the previous one, so the panel kept moving for the whole response.
  useEffect(() => {
    if (atBottom) {
      bottomRef.current?.scrollIntoView({ behavior: 'instant', block: 'end' });
    }
  }, [transcript, atBottom, trailing]);

  // NFR-AP-PERF-003: apply the cap unless the user has expanded ("Show earlier")
  const isCapped = !showAll && transcript.length > TRANSCRIPT_CAP;
  const visibleEntries = useMemo(
    () => (isCapped ? transcript.slice(-TRANSCRIPT_CAP) : transcript),
    [isCapped, transcript],
  );
  const hiddenCount = transcript.length - visibleEntries.length;
  const rows = useMemo(() => toRows(visibleEntries), [visibleEntries]);
  const finalAssistantKeys = useMemo(() => {
    const finalKeys = new Set<string>();
    let candidate: string | undefined;
    for (const entry of transcript) {
      if (entry.event.type === 'user') {
        if (candidate) finalKeys.add(candidate);
        candidate = undefined;
      } else if (entry.event.type === 'tool') {
        candidate = undefined;
      } else if (entry.event.type === 'assistant') {
        candidate = entry.key;
      } else if (entry.event.type === 'status') {
        const payload = entry.event.payload as { status?: string } | undefined;
        if (payload?.status === 'completed') {
          if (candidate) finalKeys.add(candidate);
          candidate = undefined;
        } else if (payload?.status === 'needs-approval' || payload?.status === 'errored') {
          candidate = undefined;
        }
      }
    }
    if (candidate) finalKeys.add(candidate);
    return finalKeys;
  }, [transcript]);
  // The answer is streaming while the run is live and the newest entry is assistant text.
  const newest = transcript[transcript.length - 1];
  const streamingKey = phase === 'running' && newest?.event.type === 'assistant' ? newest.key : null;

  return (
    <div
      ref={containerRef}
      data-testid="chat-scroll"
      className="flex flex-1 flex-col gap-2.5 overflow-y-auto px-3 pb-1 pt-2.5 text-panel"
      onScroll={handleScroll}
    >
      <div
        role="log"
        aria-label={t('conversation', 'Conversation')}
        aria-live="polite"
        aria-relevant="additions"
        className={`flex flex-col gap-2.5 ${transcript.length === 0 ? 'min-h-full justify-end' : ''}`}
      >
        {transcript.length === 0 && emptySlot}

        {/* "Show earlier" affordance — appears at the top when entries are hidden */}
        {isCapped && (
          <div className="text-center text-panel text-muted-foreground">
            <button
              type="button"
              onClick={() => setShowAll(true)}
              className="rounded px-2 py-1 underline hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t('showEarlier', 'Show earlier ({{count}} hidden)', { count: hiddenCount })}
            </button>
          </div>
        )}

        {rows.map((row, index) => {
          if ('tools' in row) {
            const next = rows[index + 1];
            if (next && 'entry' in next && next.entry.event.type === 'assistant') return null;
            return <ToolRun key={row.key} tools={row.tools} />;
          }
          const previous = rows[index - 1];
          const isSettledFinalAnswer = row.entry.event.type === 'assistant'
            && finalAssistantKeys.has(row.entry.key)
            && !streamingKey
            && phase !== 'running'
            && phase !== 'needs-approval'
            && phase !== 'error'
            && phase !== 'out-of-credits';
          const precedingTools = row.entry.event.type === 'assistant' && previous && 'tools' in previous ? previous.tools : undefined;
          const turnStart = precedingTools ? precedingUser(rows, index) ?? precedingTools[0] : undefined;
          const toolLabel = precedingTools ? firstToolSource(precedingTools[0]) : undefined;
          return (
            <TranscriptItem
              key={row.key}
              entry={row.entry}
              toolCount={precedingTools?.length}
              toolLabel={toolLabel}
              toolPayloads={precedingTools ? payloadsForTools(precedingTools) : undefined}
              durationSeconds={turnStart ? turnDurationSeconds(turnStart, row.entry) : undefined}
              streaming={row.key === streamingKey}
              chipStateMap={chipStateMap}
              chipMessageMap={chipMessageMap}
              answeredMap={answeredMap}
              phase={phase}
              onApprove={onApprove}
              onDeny={onDeny}
              onAnswer={onAnswer}
              onRate={isSettledFinalAnswer ? onRate : undefined}
              onRetry={isSettledFinalAnswer ? onRetry : undefined}
            />
          );
        })}
      </div>
      {trailing}
      <div ref={bottomRef} aria-hidden />
    </div>
  );
};

function turnDurationSeconds(start: TranscriptEntry, answer: TranscriptEntry): number | undefined {
  const startedAt = Date.parse(start.event.createdAt);
  const finishedAt = Date.parse(answer.event.createdAt);
  if (!Number.isFinite(startedAt) || !Number.isFinite(finishedAt) || finishedAt < startedAt) return undefined;
  return Math.round((finishedAt - startedAt) / 1000);
}

function precedingUser(rows: Row[], assistantIndex: number): TranscriptEntry | undefined {
  for (let index = assistantIndex - 1; index >= 0; index -= 1) {
    const row = rows[index];
    if (!('entry' in row)) continue;
    if (row.entry.event.type === 'assistant') return undefined;
    if (row.entry.event.type === 'user') return row.entry;
  }
  return undefined;
}

function firstToolSource(entry: TranscriptEntry): string | undefined {
  const payload = entry.event.payload;
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) return undefined;
  const tool = payload as { entity?: unknown; input?: unknown; name?: unknown };
  if (typeof tool.entity === 'string') return tool.entity;
  if (tool.input !== null && typeof tool.input === 'object' && !Array.isArray(tool.input)) {
    const entity = (tool.input as Record<string, unknown>).entity;
    if (typeof entity === 'string') return entity;
  }
  return typeof tool.name === 'string' ? tool.name : undefined;
}
