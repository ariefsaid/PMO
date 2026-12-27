/**
 * TranscriptItem — renders one AgentEvent entry in the transcript.
 * Switches on event.type to choose the right visual treatment.
 * FR-AP-013/014/017; assistant text → safe <Markdown> (ADR-0054, supersedes D-A2-8).
 * A3: status{needs-approval} → <ApprovalChip>; system{write_resolved} → inline notice.
 */
import React from 'react';
import { useTranslation } from 'react-i18next';
import type { NeedsApprovalPayload, WriteResolvedPayload, QuestionPayload } from '@/src/lib/agent/runtime/port';
import type { DownvoteReason } from '@/src/lib/db/agentEvents';
import { StreamingText } from './StreamingText';
import { Icon } from '@/src/components/blocks/Icon';
import { ApprovalChip } from './ApprovalChip';
import { ArtifactSlot } from './ArtifactSlot';
import type { ArtifactSlotPayload } from './ArtifactSlot';
import { FeedbackControl } from './FeedbackControl';
import { ToolChips } from './ToolChips';
import { AnswerSources } from './SourceChips';
import { WidgetSlot } from './widgets/WidgetSlot';
import { QuestionChips } from './QuestionChips';
import type { TranscriptEntry, ChipStateMap, ChipMessageMap, AnsweredMap, RunPhase } from '@/src/hooks/useAssistantPanel';
import { isFeatureEnabled } from '@/src/lib/features';

// Module-level empty defaults: a fresh `{}` per render would defeat the memo below.
const NO_CHIPS: ChipStateMap = {};
const NO_CHIP_MESSAGES: ChipMessageMap = {};
const NO_ANSWERS: AnsweredMap = {};

interface TranscriptItemProps {
  entry: TranscriptEntry;
  /** Summary for a tool run immediately before this assistant turn. */
  toolCount?: number;
  toolLabel?: string;
  toolPayloads?: unknown[];
  durationSeconds?: number;
  /** True for the assistant row whose answer is still arriving (shows the caret). */
  streaming?: boolean;
  /**
   * A3: chip state keyed by pendingId (Blocker-8: not a single global).
   * Each needs-approval chip looks up its own state by pendingId.
   */
  chipStateMap?: ChipStateMap;
  chipMessageMap?: ChipMessageMap;
  /**
   * Review-remediation item 3 (F3): resolved ask-user answers keyed by questionId.
   * A question whose id is present renders its chips disabled with the chosen
   * option/free-text indicated, instead of looking perpetually re-clickable.
   */
  answeredMap?: AnsweredMap;
  /**
   * Review-remediation item 3 (F3): the panel's run phase. When 'out-of-credits'
   * a pending question's chips are hard-disabled (mirrors the composer's
   * disabled state) — the run can't continue, so the control must not look live.
   */
  phase?: RunPhase;
  /** A3: called when user clicks Approve. */
  onApprove?: () => void;
  /** A3: called when user clicks Deny. */
  onDeny?: () => void;
  /**
   * ADR-0045 §2: called with (questionId, optionId?, freeText?) when the user
   * resolves a pending ask-user question via QuestionChips.
   */
  onAnswer?: (questionId: string, optionId?: string, freeText?: string) => void;
  /**
   * ADR-0043 (FR-AGP-024/025): called with (eventId, rating, reason?) when the
   * user rates an assistant event. Thumbs render only when this is provided.
   */
  onRate?: (eventId: string, rating: 'up' | 'down', reason?: DownvoteReason) => void;
  onRetry?: () => void;
}

/** Memoised (#2047 performance audit): a streamed frame re-renders only the row that changed. */
export const TranscriptItem: React.FC<TranscriptItemProps> = React.memo(({
  entry,
  toolCount,
  toolLabel,
  toolPayloads = [],
  durationSeconds,
  streaming = false,
  chipStateMap = NO_CHIPS,
  chipMessageMap = NO_CHIP_MESSAGES,
  answeredMap = NO_ANSWERS,
  phase,
  onApprove,
  onDeny,
  onAnswer,
  onRate,
  onRetry,
}) => {
  const { t } = useTranslation('assistantPanel');
  const { event } = entry;
  const summarySourceKey = toolLabel === 'query_entity' || toolLabel === 'read'
    ? 'record'
    : toolLabel === 'find'
      ? 'catalog'
      : toolLabel === 'act'
        ? 'change'
        : toolLabel ?? '';
  const firstPayload = toolPayloads[0] && typeof toolPayloads[0] === 'object' ? toolPayloads[0] as Record<string, unknown> : {};
  const firstResult = firstPayload.result && typeof firstPayload.result === 'object' ? firstPayload.result as Record<string, unknown> : {};
  const summaryRowCount = typeof firstPayload.rowCount === 'number' ? firstPayload.rowCount : typeof firstResult.rowCount === 'number' ? firstResult.rowCount : undefined;
  const rawToolName = firstPayload.toolName ?? firstPayload.name;
  const toolVerbKey = rawToolName === 'find' ? 'searching' : rawToolName === 'read' || rawToolName === 'query_entity' ? 'reading' : rawToolName === 'act' ? 'preparing' : 'lookingUp';

  switch (event.type) {
    case 'user':
      // The user's own message: plain text, never markdown-parsed (ADR-0054 §3, D-A2-8; NOT
      // primary blue, One-Blue rule). break-words so a long unbroken string wraps, not overflows.
      return (
        <div className="flex justify-end pl-14">
            <div className="break-words rounded-xl bg-muted px-3 py-1.5 text-panel leading-[1.4] text-foreground">
            <span className="sr-only">{t('youSaid', 'You said: ')}</span>
            {event.text ?? ''}
          </div>
        </div>
      );

    case 'assistant':
      return (
        <div data-transcript-item className="flex flex-col gap-1.5 motion-safe:animate-[fade-up-8_400ms_ease-out_both]">
          {toolCount !== undefined && (
            <details data-testid="turn-summary" className="group">
              <summary className="flex min-h-5 cursor-pointer list-none items-center gap-1 text-xs leading-[1.3] text-muted-foreground hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                <Icon name="chev" aria-hidden="true" className="size-3.5 text-muted-foreground transition-transform group-open:rotate-90 motion-reduce:transition-none" />
                <span className="font-medium capitalize text-foreground">{toolLabel ? t(`entities.${summarySourceKey}`, { defaultValue: summarySourceKey.replace(/_/g, ' ') }) : t('turnSummary.toolCalls', { count: toolCount, defaultValue: '{{count}} tool calls' })}</span>
                {toolLabel && <span>{t(`toolChips.${toolVerbKey}`, { defaultValue: toolVerbKey })}{summaryRowCount !== undefined ? ` · ${t('toolChips.rowCount', { count: summaryRowCount, defaultValue: '{{count}} rows' })}` : ''}</span>}
                {durationSeconds !== undefined && <span className="tabular-nums text-foreground">{t('reasoning.forSeconds', { count: durationSeconds, defaultValue: 'for {{count}}s' })}</span>}
              </summary>
              <div className="pl-2"><ToolChips payloads={toolPayloads} compact /></div>
            </details>
          )}
          <div data-testid="assistant-bubble" className="text-panel leading-[1.5] text-foreground">
            <span className="sr-only">{t('assistantSaid', 'Assistant: ')}</span>
            <StreamingText text={event.text ?? ''} streaming={streaming} />
          </div>
          {!streaming && <AnswerSources sources={event.sources} />}
          {onRate && <FeedbackControl eventId={event.id} runId={event.runId} text={event.text ?? ''} onRate={onRate} onRetry={onRetry} />}
        </div>
      );

    case 'status': {
      const payload = event.payload as { status?: string; error?: string; kind?: string } | undefined;
      if (!payload) return null;

      if (payload.kind === 'question') {
        // ADR-0045 §2: render the ask-user chips for this pending question.
        // Flag guard (FR-ATC-020): silently skip if agentAssistant is off.
        if (!isFeatureEnabled('agentAssistant')) return null;
        const q = event.payload as QuestionPayload;
        // Item 3 (F3): a resolved question (already in answeredMap) renders its
        // chips disabled with the chosen option/free-text indicated. A LIVE
        // question is hard-disabled while phase==='out-of-credits' — the run
        // can't continue, so the chip must not look re-clickable (dishonest
        // dead-end fix). Item 6: labeled "Answer needed" header, DESIGN.md
        // overline voice, matching ApprovalChip's "Decision required" header.
        const answered = answeredMap[q.questionId];
        return (
          <div>
            <p className="mb-1 text-label font-semibold text-muted-foreground">
              {t('answerNeeded', 'Answer needed')}
            </p>
            <QuestionChips
              prompt={q.prompt}
              options={q.options}
              allowFreeText={q.allowFreeText}
              stepNumber={q.stepNumber}
              stepCount={q.stepCount}
              onAnswer={({ optionId, freeText }) => onAnswer?.(q.questionId, optionId, freeText)}
              disabled={phase === 'out-of-credits'}
              selectedOptionId={answered?.optionId}
              resolvedText={answered?.freeText}
            />
          </div>
        );
      }

      if (payload.status === 'completed') {
        // Terminal completion is signalled by the composer re-enabling; no extra line.
        return null;
      }

      if (payload.status === 'needs-approval') {
        // A3: render the approve/deny chip for this pending write action.
        // Look up chip state by pendingId so each chip has independent state (Blocker-8).
        const naPayload = event.payload as NeedsApprovalPayload;
        const chipState = chipStateMap[naPayload.pendingId] ?? 'pending';
        return (
          <ApprovalChip
            humanSummary={naPayload.humanSummary}
            state={chipState}
            structuredArgs={naPayload.structuredArgs}
            refusalMessage={chipMessageMap[naPayload.pendingId]}
            onApprove={onApprove ?? (() => {})}
            onDeny={onDeny ?? (() => {})}
          />
        );
      }

      if (payload.status === 'errored' && payload.error === 'TURN_CAP') {
        // Step-limit notice — informational, not an error card (FR-AP-016 / AC-AP-014).
        return (
          <div
            role="status"
            className="rounded-md border border-border bg-secondary/40 px-3 py-2 text-panel text-muted-foreground"
          >
            {t('stepLimit', "I've reached my step limit for this question — you can follow up to continue.")}
          </div>
        );
      }

      if (payload.status === 'errored') {
        // Other errors are rendered by the panel's error-state UI (phase='error').
        // A bare status item here would duplicate the error card — return null.
        return null;
      }

      return null;
    }

    case 'system': {
      // A3: write_resolved system events render as inline notices (FR-AW-013).
      const sysPayload = event.payload as WriteResolvedPayload | undefined;
      if (sysPayload?.event === 'write_resolved') {
        const label =
          sysPayload.decision !== 'approved' ? t('writeDenied', 'Write denied')
            : sysPayload.unsure ? t('writeUnsure', 'Approved, but it is not certain what was saved. Check the record before you ask again.')
            : sysPayload.done === false ? t('writeNotDone', 'Approved, but the change was not made')
              : t('writeApproved', 'Write approved ✓');
        return (
          <div className="text-center text-panel text-muted-foreground">{label}</div>
        );
      }
      return (
        <div className="text-center text-panel text-muted-foreground">{event.text}</div>
      );
    }

    case 'artifact': {
      const artifactPayload = event.payload as { kind?: string; widget?: unknown } | undefined;

      if (artifactPayload?.kind === 'widget') {
        // ADR-0045 §1: route validated widget results to WidgetSlot (FR-ATC-002).
        // Flag guard (FR-ATC-020): silently skip if agentAssistant is off.
        if (!isFeatureEnabled('agentAssistant')) return null;
        return <WidgetSlot widget={artifactPayload.widget} />;
      }

      // A4: route compose_view artifacts to ArtifactSlot (FR-CV-013/025) — unchanged (OBS-ATC-001).
      if (artifactPayload?.kind !== 'compose_view') return null;
      // Flag guard (FR-CV-025): both flags must be on; silently skip if either is off.
      if (!isFeatureEnabled('agentAssistant') || !isFeatureEnabled('aiComposer')) return null;
      return <ArtifactSlot payload={event.payload as ArtifactSlotPayload} runId={event.runId} />;
    }

    default:
      // 'tool' events render as ToolChips runs in Chat, not here.
      return null;
  }
});
TranscriptItem.displayName = 'TranscriptItem';
