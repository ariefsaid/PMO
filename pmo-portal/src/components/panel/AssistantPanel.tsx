/**
 * AssistantPanel — the persistent in-app agent drawer (ADR-0040 Option A).
 *
 * DUAL FOCUS CONTRACT (D-A2-1):
 *   Desktop (≥1024px): role="complementary", NON-modal, NO focus-trap, NO background inert,
 *     Tab exits freely to <main>. Keep-mounted, root inert when closed (D-A2-6).
 *   Mobile (<1024px): role="dialog" aria-modal, full focus-trap + background inert + scrim +
 *     body-scroll-lock (mirrors AppShell mobile drawer).
 *
 * Esc CLOSES the panel (D-A2-4; never cancels). Stop button cancels via runtime.control.
 * Mounted + inert when closed (no unmount) so transcript state survives close→open.
 * Assistant text renders as SAFE markdown (react-markdown + remark-gfm, no rehype-raw) — NEVER
 * dangerouslySetInnerHTML / raw HTML (ADR-0054 supersedes D-A2-8; NFR-AP-SEC-002).
 *
 * FR-AP-002/004/006/007/008..023; NFR-AP-A11Y-001/002/003/005.
 */
import React, { useEffect, useRef, useCallback, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/src/components/blocks/Icon';
import { useFocusTrap } from '@/src/hooks/useFocusTrap';
import { useAssistantPanel, type TranscriptEntry, type TrailStep } from '@/src/hooks/useAssistantPanel';
import { useAgentAttachments } from '@/src/hooks/useAgentAttachments';
import type { AgentThreadListItem } from '@/src/lib/db/agentThreads';
import { AGENT_THREADS_PAGE_SIZE } from '@/src/lib/agentThreadsPage';
import type { DownvoteReason } from '@/src/lib/db/agentEvents';
import { repositories } from '@/src/lib/repositories';
import type { AgentRunStatus } from '@/src/lib/agent/runtime/port';
import { useAgentRuntimeContext } from '@/src/lib/agent/runtime/AgentRuntimeContext';
import { Chat } from './Chat';
import { PromptBar } from './PromptBar';
import { LoadingState } from './LoadingState';
import { EmptyState } from './EmptyState';
import { ThreadList } from './ThreadList';
import { StuckRunBanner } from './StuckRunBanner';
import { Thinking } from './Thinking';
import { ActivityTrail } from './ActivityTrail';
import { friendlyActivity } from '@/src/lib/agent/activityLabel';
import {
  clampPanelWidth,
  readPanelMode,
  readPanelWidth,
  writePanelMode,
  writePanelWidth,
  PANEL_WIDTH_MIN,
  PANEL_WIDTH_MAX,
  type PanelMode,
  PANEL_DOCK_MIN_WIDTH,
} from '@/src/lib/panel/panelPrefs';

// ── Desktop/mobile breakpoint ─────────────────────────────────────────────────
// The panel goes modal-sheet below the dock width: a 400px column beside the rail would squeeze the page.
const DESKTOP_QUERY = `(min-width: ${PANEL_DOCK_MIN_WIDTH}px)`;

function useIsDesktop(): boolean {
  const [isDesktop, setIsDesktop] = React.useState(() => {
    // In jsdom, matchMedia is not implemented — default to desktop (true).
    if (typeof window === 'undefined' || typeof window.matchMedia === 'undefined') {
      return true;
    }
    return window.matchMedia(DESKTOP_QUERY).matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia === 'undefined') return;
    const mql = window.matchMedia(DESKTOP_QUERY);
    const handler = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    mql.addEventListener('change', handler);
    return () => mql.removeEventListener('change', handler);
  }, []);

  return isDesktop;
}

// ── Error card ────────────────────────────────────────────────────────────────
interface ErrorCardProps {
  onRetry: () => void;
  reason?: string;
  activityTrail?: TrailStep[];
}

const ErrorCard: React.FC<ErrorCardProps> = ({ onRetry, reason, activityTrail = [] }) => {
  const { t } = useTranslation('assistantPanel');
  return (
    <div role="alert" aria-live="assertive" className="shrink-0 overflow-hidden rounded-xl border border-border bg-card text-panel">
      <div className="bg-status-danger-surface px-3 py-1.5 text-xs font-medium text-destructive-text">{t('errorTitle', 'Something went wrong')}</div>
      <div className="p-3">
      <div className="flex items-start gap-2.5">
        <Icon name="alert" aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-destructive-text" />
        <div className="min-w-0 flex-1">
          <p className="text-panel text-muted-foreground">
            {reason || t('errorBody', "Couldn't get an answer. Retry sends your question again.")}
          </p>
          <button
            type="button"
            onClick={onRetry}
            aria-label={t('retry', "Retry")}
            className="mt-2 min-h-8 rounded-md border border-border px-3 py-1 text-panel font-medium text-foreground hover:bg-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-ring max-sm:min-h-11"
          >
            {t('retry', "Retry")}
          </button>
        </div>
      </div>
      {activityTrail.length > 0 && (
        <details className="group mt-2 border-t border-border pt-2">
          <summary className="flex min-h-9 cursor-pointer list-none items-center gap-2 text-panel text-muted-foreground hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
            <Icon name="chev" aria-hidden="true" className="size-3.5 transition-transform group-open:rotate-90 motion-reduce:transition-none" />
            {t('error.showSteps', 'Show steps')}
          </summary>
          <ActivityTrail items={activityTrail} />
        </details>
      )}
      </div>
    </div>
  );
};

/** Localised text for an attachment error. Lib messages (English, by type) are mapped by type; a message
 * already localised at the source (PromptBar's transcode failure) passes through untouched. */
function attachmentErrorText(
  error: { type: string; message: string },
  t: (key: string, options: Record<string, unknown>) => string,
): string {
  const m = error.message;
  if (error.type === 'oversize') {
    const max = m.match(/^File exceeds (\d+) MB limit$/)?.[1] ?? '';
    return t('attachError.oversize', { max, defaultValue: m });
  }
  // A 'type' error is either the lib's English message (keyed here) or PromptBar's already-localised
  // transcode failure, which passes through untouched.
  if (error.type === 'type') return m === 'File type not allowed' ? t('attachError.type', { defaultValue: m }) : m;
  const key = ['network', 'timeout', 'cancel'].includes(error.type) ? error.type : 'server';
  return t(`attachError.${key}`, { defaultValue: m });
}

function lastErrorMessage(entries: TranscriptEntry[]): string | undefined {
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const event = entries[index].event;
    if (event.type !== 'status') continue;
    const payload = event.payload as { status?: string; message?: unknown } | undefined;
    if (payload?.status === 'errored' && typeof payload.message === 'string' && payload.message.trim()) {
      return payload.message;
    }
  }
  return undefined;
}

// ── Out-of-credits card (FR-AUC-016, NFR-AUC-A11Y-001/002) ─────────────────────
const OutOfCreditsCard: React.FC = () => {
  const { t } = useTranslation('assistantPanel');
  return (
  <div
    role="status"
    aria-live="polite"
    className="mx-3 my-2 shrink-0 overflow-hidden rounded-xl border border-border bg-muted text-panel"
  >
    <div className="border-t border-border bg-card p-3 text-panel text-muted-foreground">
      {t('outOfCredits', "You've used up your assistant credits for now — contact your admin to request more.")}
    </div>
  </div>
  );
};

// ── Main panel component ──────────────────────────────────────────────────────

export const AssistantPanel: React.FC<{ openerRef?: React.RefObject<HTMLElement | null> }> = ({ openerRef }) => {
  const { t } = useTranslation('assistantPanel');
  const {
    pendingPrefill,
    clearPrefill,
    open,
    transcript,
    phase,
    runId,
    currentStep,
    activityTrail,
    closePanel,
    send,
    stop,
    retry,
    newConversation,
    approve,
    deny,
    answerQuestion,
    chipStateMap,
    chipMessageMap,
    answeredMap,
    isStuck,
    lastProgressAt,
    hasPendingQuestion,
    openThread,
  } = useAssistantPanel();

  const { pendingRunId, clearPendingRun } = useAgentRuntimeContext();
  // A run requested from outside the panel (the bell) is resumed here, where the thread state lives.
  useEffect(() => {
    if (!pendingRunId) return;
    void openThread(pendingRunId);
    clearPendingRun?.();
  }, [pendingRunId, openThread, clearPendingRun]);

  const isDesktop = useIsDesktop();
  const panelRef = useRef<HTMLElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const [composerValue, setComposerValue] = React.useState(pendingPrefill ?? '');
  const [pendingAttachmentIds, setPendingAttachmentIds] = React.useState<string[]>([]);
  const titleId = useId();
  const attachments = useAgentAttachments(null);

  useEffect(() => {
    if (!open) return;
    // The draft is held in the runtime context, so it survives the lazy chunk mounting after openPanel(prefill).
    if (!pendingPrefill) return;
    setComposerValue(pendingPrefill);
    const textarea = panelRef.current?.querySelector<HTMLTextAreaElement>('textarea');
    textarea?.focus();
  }, [open, pendingPrefill]);

  // ── Drawer UX (Track D, §2.5) — resizable width + dock/overlay mode ─────
  // Desktop-only (D1/D3 guard via isDesktop below); per-device localStorage
  // prefs (DEC-6), not server-persisted. FR-AXP-024/025/026.
  const [width, setWidth] = useState<number>(() => readPanelWidth());
  const [mode, setMode] = useState<PanelMode>(() => readPanelMode());
  const resizeStateRef = useRef<{ startX: number; startWidth: number } | null>(null);

  const handleResizeKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      const STEP = 16;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setWidth((prev) => {
          const next = clampPanelWidth(prev - STEP);
          writePanelWidth(next);
          return next;
        });
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setWidth((prev) => {
          const next = clampPanelWidth(prev + STEP);
          writePanelWidth(next);
          return next;
        });
      }
    },
    [],
  );

  // Pointer-drag resize. The panel is anchored right, so dragging the left
  // edge LEFT (negative deltaX) widens it; dragging right narrows it.
  const handleResizePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      resizeStateRef.current = { startX: e.clientX, startWidth: width };
      const target = e.currentTarget;
      target.setPointerCapture(e.pointerId);
    },
    [width],
  );

  const handleResizePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const state = resizeStateRef.current;
      if (!state) return;
      const deltaX = e.clientX - state.startX;
      setWidth(clampPanelWidth(state.startWidth - deltaX));
    },
    [],
  );

  const handleResizePointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!resizeStateRef.current) return;
      resizeStateRef.current = null;
      setWidth((current) => {
        writePanelWidth(current);
        return current;
      });
      e.currentTarget.releasePointerCapture(e.pointerId);
    },
    [],
  );

  const handleToggleMode = useCallback(() => {
    setMode((prev) => {
      const next: PanelMode = prev === 'overlay' ? 'docked' : 'overlay';
      writePanelMode(next);
      return next;
    });
  }, []);

  // ── ThreadList — collapsible History region (FR-AGP-020, AC-AGP-019) ─────
  // Lazily fetched: listAgentThreads() only fires once the region is expanded,
  // so the DAL never runs while the panel is merely open/idle.
  const [historyOpen, setHistoryOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [threads, setThreads] = useState<AgentThreadListItem[]>([]);
  const [threadsLoading, setThreadsLoading] = useState(false);
  const [threadsError, setThreadsError] = useState(false);
  const [threadsHaveMore, setThreadsHaveMore] = useState(false);
  const [threadsLoadingMore, setThreadsLoadingMore] = useState(false);
  const [threadsMoreError, setThreadsMoreError] = useState(false);
  const historyRequest = useRef(0);

  const toggleHistory = useCallback(() => {
    const next = !historyOpen;
    const request = ++historyRequest.current;
    setHistoryOpen(next);
    if (next) {
      setThreadsLoading(true);
      setThreadsError(false);
      setThreadsLoadingMore(false);
      setThreadsMoreError(false);
      void repositories.agentRun.listThreads(0)
        .then((rows) => {
          if (request !== historyRequest.current) return;
          setThreads(rows);
          setThreadsHaveMore(rows.length === AGENT_THREADS_PAGE_SIZE);
          setActiveThreadId(runId ? rows.find((thread) => thread.latestRunId === runId)?.id ?? null : null);
        })
        .catch(() => { if (request === historyRequest.current) setThreadsError(true); })
        .finally(() => { if (request === historyRequest.current) setThreadsLoading(false); });
    }
  }, [historyOpen, runId]);

  const loadOlderThreads = useCallback(() => {
    if (threadsLoadingMore || !threadsHaveMore) return;
    const request = historyRequest.current;
    setThreadsLoadingMore(true);
    setThreadsMoreError(false);
    void repositories.agentRun.listThreads(threads.length)
      .then((rows) => {
        if (request !== historyRequest.current) return;
        setThreads((previous) => [...previous, ...rows]);
        setThreadsHaveMore(rows.length === AGENT_THREADS_PAGE_SIZE);
        if (runId) setActiveThreadId((previous) => previous ?? rows.find((thread) => thread.latestRunId === runId)?.id ?? null);
      })
      .catch(() => { if (request === historyRequest.current) setThreadsMoreError(true); })
      .finally(() => { if (request === historyRequest.current) setThreadsLoadingMore(false); });
  }, [runId, threads.length, threadsHaveMore, threadsLoadingMore]);

  const handleOpenThread = useCallback(
    (threadId: string, latestRunId: string | null) => {
      setActiveThreadId(threadId);
      // ADR-0043 (FR-AGP-021): resume-on-open. listAgentThreads() now returns each
      // thread's latestRunId (a PostgREST embed on agent_runs, agentThreads.ts) so we
      // can resume its most recent run directly. A thread with no runs yet
      // (latestRunId null — created but never sent) has nothing to fetch: just close
      // History and let the panel show its current (empty) transcript state, no crash.
      // threadId is forwarded to openThread solely to populate agent_thread_resumed's
      // thread_id analytics property (FR-APH-010) — the DB query itself is still scoped
      // by runId alone (RLS scopes ownership; review round item 6, dead param dropped).
      if (latestRunId !== null) {
        void openThread(latestRunId, threadId);
      }
      ++historyRequest.current;
      setHistoryOpen(false);
    },
    [openThread],
  );

  // ── StuckRunBanner status mapping ────────────────────────────────────────
  // RunPhase (hook-level) -> AgentRunStatus (StuckRunBanner's active-state check).
  const bannerStatus: AgentRunStatus =
    phase === 'running' ? 'running' : phase === 'needs-approval' ? 'needs-approval' : 'completed';

  // ── Activity trail → reassuring long-run copy (FR-AGP-022) ────────────────
  // The stuck-run banner reads as reassurance, not alarm, when the panel can share how much
  // the agent has already done. doneCount = completed trail steps; lastActivity = the friendly
  // label of the most recent completed step. Derived from the same activityTrail the
  // ActivityTrail component renders, so the banner and the trail stay in sync.
  const doneSteps = activityTrail.filter((s) => s.done);
  const doneCount = doneSteps.length;
  const lastDoneStep = doneSteps[doneSteps.length - 1];
  const lastActivity = lastDoneStep ? friendlyActivity(lastDoneStep.label, t) : undefined;

  // ── Staleness re-render tick (FR-AGP-022) ────────────────────────────────
  // isStuck is a point-in-time derivation (now - lastProgressAt). The hook's own 5s server-
  // heartbeat poll (useAssistantPanel.ts, review round item 2) already forces a re-render on
  // this same cadence by updating `lastProgressAt` state — so the banner surfaces without a
  // second, purely-local tick here (this component previously owned that timer as a bare
  // force-rerender; it moved into the hook so the SAME tick can also poll the server).

  // Stable identities: Chat's memoised rows would re-render every frame on a fresh arrow (#2047).
  const focusComposer = useCallback(() => {
    requestAnimationFrame(() => {
      const textarea = panelRef.current?.querySelector<HTMLTextAreaElement>('textarea');
      if (textarea && !textarea.disabled) textarea.focus();
    });
  }, []);
  const handleApprove = useCallback(() => {
    void approve();
    focusComposer();
  }, [approve, focusComposer]);
  const handleDeny = useCallback(() => {
    void deny();
    focusComposer();
  }, [deny, focusComposer]);
  const handleAnswer = useCallback(
    (qid: string, optionId?: string, freeText?: string) => {
      void answerQuestion(qid, optionId, freeText);
      focusComposer();
    },
    [answerQuestion, focusComposer],
  );

  const handleRate = useCallback(
    (eventId: string, rating: 'up' | 'down', reason?: DownvoteReason) => {
      // Fire-and-forget, same as before #534: a denied/not-found rating is not worth a toast
      // over a thumbs-up/down click, but the rejection must be caught explicitly now that
      // rateEvent throws on a silent RLS no-op instead of resolving.
      repositories.agentRun.rateEvent(eventId, rating, reason).catch(() => {});
    },
    [],
  );

  // ── Focus-trap (mobile only) ─────────────────────────────────────────────
  const onTrapKeyDown = useFocusTrap(panelRef, isDesktop /* suspended on desktop */);

  // ── Focus management (D-A2-1, NFR-AP-A11Y-002) ──────────────────────────
  useEffect(() => {
    if (open) {
      // Capture the trigger element before we move focus
      // A lazily mounted panel can land after focus left the opener; the slot remembers it.
      const active = document.activeElement as HTMLElement | null;
      triggerRef.current = active && active !== document.body ? active : (openerRef?.current ?? active);
      // Defer past the render commit so the DOM is committed (AppShell pattern)
      const t = setTimeout(() => {
        const root = panelRef.current;
        if (!root) return;
        // Focus the composer textarea (primary action) — but only if it can actually receive
        // focus. FR-AUC-016 (F2, Discover finding): when out-of-credits, the textarea is
        // disabled and `.focus()` on a disabled control is a silent no-op, leaving focus
        // stranded on <body>. Fall through to the first non-disabled focusable control instead.
        const textarea = root.querySelector<HTMLTextAreaElement>('textarea');
        if (textarea && !textarea.disabled) {
          textarea.focus();
        } else {
          // Fall back to first focusable in the panel
          const first = root.querySelector<HTMLElement>(
            'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
          );
          (first ?? root).focus();
        }
      }, 0);
      return () => clearTimeout(t);
    } else if (triggerRef.current) {
      triggerRef.current.focus();
      triggerRef.current = null;
    }
  }, [open, openerRef]);

  // ── Esc closes the panel (D-A2-4 — never cancels) ───────────────────────
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && open) {
        e.preventDefault();
        closePanel();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, closePanel]);

  // ── Body scroll-lock on mobile while open ────────────────────────────────
  useEffect(() => {
    if (!isDesktop && open) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [open, isDesktop]);

  // ── Background inert on mobile while open ────────────────────────────────
  useEffect(() => {
    if (!isDesktop && open) {
      // Make the background inert on mobile (the panel is modal)
      const main = document.getElementById('main');
      const skipLink = document.querySelector('.shell-skip');
      const railPersistent = document.querySelector('.rail-persistent');
      const header = document.querySelector('.shell-header') || document.querySelector('header');
      if (main) main.setAttribute('inert', '');
      if (skipLink) skipLink.setAttribute('inert', '');
      if (railPersistent) railPersistent.setAttribute('inert', '');
      if (header) header.setAttribute('inert', '');
      return () => {
        if (main) main.removeAttribute('inert');
        if (skipLink) skipLink.removeAttribute('inert');
        if (railPersistent) railPersistent.removeAttribute('inert');
        if (header) header.removeAttribute('inert');
      };
    }
  }, [open, isDesktop]);

  // ── Callbacks ─────────────────────────────────────────────────────────────
  const handleSend = useCallback((message?: string) => {
    // Block send while running, awaiting an approval decision (A3), or out of credits
    // (FR-AUC-016) — the PromptBar's disabled prop already hard-blocks the UI, this guard
    // is defense-in-depth against a programmatic/Enter-key send bypassing the disabled DOM.
    const text = message ?? composerValue;
    if (attachments.isUploading || !text.trim() || phase === 'running' || phase === 'needs-approval' || phase === 'out-of-credits') return;
    const attachmentIds = pendingAttachmentIds;
    setComposerValue('');
    clearPrefill();
    setPendingAttachmentIds([]);
    void send(text, {
      attachmentIds,
      threadId: attachments.threadId ?? undefined,
    });
  }, [attachments.isUploading, attachments.threadId, clearPrefill, composerValue, pendingAttachmentIds, phase, send]);

  const handleStop = useCallback(() => {
    void stop();
  }, [stop]);

  const handleRetry = useCallback(() => {
    void retry();
  }, [retry]);

  const handleChipPick = useCallback((question: string) => {
    handleSend(question);
  }, [handleSend]);

  const handleNewConversation = useCallback(() => {
    newConversation();
    setHistoryOpen(false);
    setActiveThreadId(null);
    setComposerValue('');
    setPendingAttachmentIds([]);
    attachments.clearError();
    // CRITICAL-1 (review): clear the sticky prepared thread so an attachment uploaded
    // after "New conversation" binds to a fresh thread, not the previous conversation's.
    attachments.resetThread();
  }, [attachments, newConversation]);

  const handleAttachFile = useCallback(
    async (file: File) => {
      const attachmentId = await attachments.uploadAttachment(file);
      setPendingAttachmentIds((prev) => [...prev, attachmentId]);
    },
    [attachments],
  );

  // ── Determine if we show the empty state ─────────────────────────────────
  const isEmpty = transcript.length === 0;

  // ── Desktop non-modal vs mobile modal role/attributes ────────────────────
  const desktopProps = {
    role: 'complementary' as const,
    'aria-label': t('panelLabel', 'Agent assistant'),
  };

  const mobileProps = {
    role: 'dialog' as const,
    'aria-modal': true as const,
    'aria-labelledby': titleId,
  };

  const roleProps = isDesktop ? desktopProps : mobileProps;

  // ── Panel element — keep-mounted, inert when closed (D-A2-6) ─────────────
  // On desktop: fixed right overlay (z-[40]) in 'overlay' mode (default), or an
  // in-flow sibling (no `fixed`/inset positioning) in 'docked' mode (Task D4,
  // FR-AXP-025) — the layout host (AppShell) reserves the equivalent space so
  // <main> reflows beside it. Width is inline style, not a class (Task D2,
  // FR-AXP-024 — resizable, no longer the fixed w-[400px]).
  // On mobile: full-screen modal sheet (z-[60]), mode is irrelevant (FR-AXP-025).
  const panelClasses = isDesktop
    ? mode === 'overlay'
      ? [
          'fixed right-2 top-2 bottom-2 z-[40] flex flex-col rounded-card border border-border bg-card shadow-lg',
        ].join(' ')
      : [
          // Docked: in-flow sibling, no fixed/inset overlay positioning.
          'relative flex flex-col rounded-card border border-border bg-card shadow-xs',
          'h-full',
        ].join(' ')
    : [
        'fixed inset-0 z-[60] flex flex-col bg-card pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]',
      ].join(' ');

  const panelStyle: React.CSSProperties | undefined = isDesktop ? { width } : undefined;

  // The panel + its mobile scrim wrapper must apply the onKeyDown for focus trap
  // Rows that belong directly under the newest message (#2047): the live step trail + working cue
  // while a run is going, the error card when it failed.
  const trailing =
    (phase === 'running' && !hasPendingQuestion) || phase === 'error' ? (
      <>
        {phase === 'running' && !hasPendingQuestion && (
          <Thinking label={currentStep} items={activityTrail} />
        )}
        {phase === 'error' && <ErrorCard onRetry={handleRetry} reason={lastErrorMessage(transcript)} activityTrail={activityTrail} />}
      </>
    ) : null;

  const panelContent = (
    <>
      {/* Mobile scrim — only rendered on mobile when open */}
      {!isDesktop && open && (
        <div
          aria-hidden
          className="fixed inset-0 bg-foreground/40"
          onClick={closePanel}
        />
      )}

      <section
        ref={panelRef}
        {...roleProps}
        data-testid="assistant-panel"
        // inert when closed (D-A2-6). React 19 maps boolean true → bare `inert`.
        inert={open ? undefined : true}
        onKeyDown={!isDesktop ? onTrapKeyDown : undefined}
        // Keep-mounted (D-A2-6) but VISUALLY hidden when closed: `inert` alone only
        // removes interactivity — the fixed 400px (desktop) / full-screen (mobile)
        // overlay would otherwise stay on screen after close. `hidden` (display:none)
        // removes it from layout + the a11y tree while preserving the mounted React
        // tree (transcript state). Closed-state unit tests query via querySelector, so
        // display:none does not hide it from them.
        className={open ? panelClasses : `${panelClasses} hidden`}
        style={panelStyle}
        // Task D4 (FR-AXP-025): the host reads this to reserve <main> space when
        // docked. Desktop-only — mobile is always the full-screen sheet.
        data-panel-mode={isDesktop ? mode : undefined}
      >
        {/* Resize handle (Task D2, FR-AXP-024/026) — desktop-only, left edge.
            A sibling control, not part of the focus-trap cycle (trap is
            mobile-only, see onTrapKeyDown above) — Escape/focus-trap behavior
            is unchanged. Keyboard: ArrowLeft/Right adjust by 16px, clamped
            [320,720]. Pointer-drag adjusts the same way. */}
        {isDesktop && (
          <div
            role="slider"
            aria-label={t('resize', 'Resize assistant panel')}
            aria-valuemin={PANEL_WIDTH_MIN}
            aria-valuemax={PANEL_WIDTH_MAX}
            aria-valuenow={width}
            tabIndex={0}
            onKeyDown={handleResizeKeyDown}
            onPointerDown={handleResizePointerDown}
            onPointerMove={handleResizePointerMove}
            onPointerUp={handleResizePointerUp}
            className="absolute left-0 top-0 z-10 h-full w-1.5 -translate-x-1/2 cursor-ew-resize touch-none rounded-full bg-transparent hover:bg-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        )}

        {/* ── Header ───────────────────────────────────────────────────── */}
        <div className="flex h-[39px] flex-shrink-0 items-center justify-between border-b border-border p-1.5 max-[1279px]:h-12">
          <div className="flex items-center gap-1">
            <h2 id={titleId} className="sr-only">{t('panelTitle', 'Assistant')}</h2>
            <div className="flex items-center" role="tablist" aria-label={t('panelTabs', 'Assistant views')} onKeyDown={(event) => {
              if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
              event.preventDefault();
              const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]'));
              const current = tabs.indexOf(event.target as HTMLElement);
              const next = tabs[(current + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
              next?.focus();
              next?.click();
            }}>
            <button id="assistant-chat-tab" type="button" role="tab" aria-controls="assistant-chat-panel" tabIndex={historyOpen ? -1 : 0} aria-selected={!historyOpen} onClick={() => setHistoryOpen(false)} className={`min-h-[26px] rounded-badge px-2 py-[3px] text-panel font-medium max-sm:px-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring max-sm:min-h-11 ${!historyOpen ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
              {t('chat', 'Chat')}
            </button>
            <button
              type="button"
              id="assistant-history-tab"
              role="tab"
              aria-controls="assistant-history-panel"
              tabIndex={historyOpen ? 0 : -1}
              aria-selected={historyOpen}
              onClick={() => { if (!historyOpen) toggleHistory(); }}
              aria-label={t('history', 'History')}
              data-testid="assistant-history"
              aria-expanded={historyOpen}
              className={`min-h-[26px] rounded-badge px-2 py-[3px] text-panel font-medium max-sm:px-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring max-sm:min-h-11 ${historyOpen ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
            >
              {t('history', 'History')}
            </button>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button type="button" onClick={handleNewConversation} aria-label={t('newConversation', 'New conversation')} title={t('newConversation', 'New conversation')} className="grid size-6 place-items-center rounded-badge text-muted-foreground hover:bg-muted hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring max-sm:size-11">
              <Icon name="plus" />
            </button>
            <div
              className="relative"
              onBlurCapture={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOptionsOpen(false);
              }}
            >
              <button type="button" onClick={() => setOptionsOpen((value) => !value)} aria-label={t('options', 'Options')} aria-expanded={optionsOpen} aria-controls="assistant-panel-options" className="grid size-6 place-items-center rounded-badge text-panel text-muted-foreground hover:bg-muted hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring max-sm:size-11">···</button>
              {optionsOpen && (
                <div id="assistant-panel-options" role="group" aria-label={t('panelOptions', 'Assistant options')} className="absolute right-0 top-full z-20 mt-1 min-w-44 rounded-md border border-border bg-card p-1 shadow-sm">
                  {isDesktop && <button type="button" onClick={() => { handleToggleMode(); setOptionsOpen(false); }} aria-pressed={mode === 'docked'} className="flex min-h-10 w-full items-center rounded px-2 text-left text-panel text-foreground hover:bg-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">{mode === 'overlay' ? t('dock', 'Dock') : t('overlay', 'Overlay')}</button>}
                  <button type="button" onClick={() => { setOptionsOpen(false); closePanel(); }} className="flex min-h-10 w-full items-center rounded px-2 text-left text-panel text-foreground hover:bg-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">{t('close', 'Close assistant')}</button>
                </div>
              )}
            </div>
            <button type="button" onClick={closePanel} aria-label={t('close', 'Close assistant')} title={t('close', 'Close assistant')} className="grid size-6 place-items-center rounded-badge text-muted-foreground hover:bg-muted hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring max-sm:size-11"><Icon name="x" aria-hidden="true" /></button>
          </div>
        </div>
        {/* ── History region (collapsible ThreadList, FR-AGP-020/AC-AGP-019) ── */}
        {historyOpen && (
          <div id="assistant-history-panel" role="tabpanel" aria-labelledby="assistant-history-tab" className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          <>
            {threadsLoading && (
              <div className="border-b border-border px-4 py-2">
                <LoadingState label={t('loadingConversations', 'Loading conversations…')} />
              </div>
            )}
            {threadsError && (
              <p role="alert" className="border-b border-border px-4 py-2 text-panel text-destructive-text">
                {t('loadConversationsError', 'Your conversations could not be loaded.')}
              </p>
            )}
            {!threadsLoading && !threadsError && (
              <>
                <ThreadList threads={threads} activeThreadId={activeThreadId} onOpen={handleOpenThread} />
                {threadsMoreError && <p role="alert" className="px-4 py-2 text-panel text-destructive-text">{t('loadConversationsError', 'Your conversations could not be loaded.')}</p>}
                {threadsHaveMore && (
                  <button type="button" onClick={loadOlderThreads} disabled={threadsLoadingMore} className="min-h-10 rounded-sm px-2.5 py-1.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50 max-sm:min-h-11">
                    {threadsLoadingMore ? t('loadingConversations', 'Loading conversations…') : t('loadOlderConversations', 'Load older conversations')}
                  </button>
                )}
              </>
            )}
          </>
          </div>
        )}

        {/* ── Chat region ────────────────────────────────────────── */}
        {/* The Chat always renders its role="log" aria-live="polite" container so
            the live region is always present in the DOM (AC-AP-021; NFR-AP-A11Y-003).
            EmptyState is rendered inside Chat when transcript is empty. */}
        <div id="assistant-chat-panel" role="tabpanel" aria-labelledby="assistant-chat-tab" className={`min-h-0 flex-1 flex-col overflow-hidden ${historyOpen ? 'hidden' : 'flex'}`}>
          {/* ADR-0043 (FR-AGP-022): stuck-run banner, keyed on the hook's heartbeat-
              staleness derivation — independent of SSE liveness. */}
          {isStuck && runId && (
            <StuckRunBanner
              status={bannerStatus}
              lastProgressAt={lastProgressAt}
              doneCount={doneCount}
              lastActivity={lastActivity}
              onRetry={handleRetry}
              onCancel={handleStop}
            />
          )}
          <Chat
            transcript={transcript}
            emptySlot={isEmpty ? <EmptyState onPick={handleChipPick} /> : null}
            chipStateMap={chipStateMap}
            chipMessageMap={chipMessageMap}
            answeredMap={answeredMap}
            phase={phase}
            onApprove={handleApprove}
            onDeny={handleDeny}
            onAnswer={handleAnswer}
            onRate={handleRate}
            onRetry={handleRetry}
            trailing={trailing}
          />

          {/* NFR-AW-A11Y-003: approval-awaiting status announcement, distinct from the
              streaming "Working…" indicator. SR users learn WHY input is blocked. */}
          {phase === 'needs-approval' && (
            <div
              role="status"
              aria-live="polite"
              aria-atomic="true"
              className="px-3 pb-1.5 text-xs text-muted-foreground"
            >
              {t('approvalAwaiting', 'A write action awaits your decision.')}
            </div>
          )}

          {/* Item 6: pending-question announcement — mirrors the approval
              announcement above (NFR-AW-A11Y-003's pattern extended to the
              question interaction family, ADR-0045 §2). */}
          {hasPendingQuestion && (
            <div
              role="status"
              aria-live="polite"
              aria-atomic="true"
              className="px-4 py-1 text-panel text-muted-foreground"
            >
              {t('questionAwaiting', 'A question awaits your answer')}
            </div>
          )}

          {/* Out-of-credits card (FR-AUC-016) — distinct from the generic ErrorCard */}
          {phase === 'out-of-credits' && <OutOfCreditsCard />}
        </div>

        {(attachments.error || pendingAttachmentIds.length > 0 || Object.keys(attachments.progress).length > 0) && (
          <div
            role={attachments.error ? 'alert' : 'status'}
            aria-live={attachments.error ? 'assertive' : 'polite'}
            className="shrink-0 border-t border-border px-3 py-2 text-panel text-muted-foreground"
          >
            {attachments.error
              ? attachmentErrorText(attachments.error, t)
              : Object.keys(attachments.progress).length > 0
                ? t('uploadingAttachment', 'Uploading attachment…')
                : t('attachmentsReady', { count: pendingAttachmentIds.length, defaultValue_one: '{{count}} attachment ready', defaultValue_other: '{{count}} attachments ready' })}
          </div>
        )}

        {/* ── Prompt bar ─────────────────────────────────────────────────── */}
        <PromptBar
          value={composerValue}
          onChange={setComposerValue}
          onSend={handleSend}
          onStop={handleStop}
          running={phase === 'running'}
          needsApproval={phase === 'needs-approval'}
          disabled={phase === 'out-of-credits'}
          onAttachFile={handleAttachFile}
          uploading={attachments.isUploading}
          onAttachmentError={attachments.reportError}
        />
      </section>
    </>
  );

  // On mobile, render inside a container so the trap keyDown reaches the scrim too
  if (!isDesktop) {
    return (
      <div
        className={`fixed inset-0 z-[60] ${open ? 'block' : 'hidden'}`}
        onKeyDown={onTrapKeyDown}
      >
        {panelContent}
      </div>
    );
  }

  return panelContent;
};
