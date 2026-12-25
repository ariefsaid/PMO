/**
 * AgentRuntimeProvider — the SOLE importer of PmoNativeRuntime (D-A2-5, AC-AP-024).
 * Constructs one PmoNativeRuntime when the agentAssistant flag is on.
 * Provides runtime + panel open state to all consumers via AgentRuntimeContext.
 *
 * NFR-AP-SEC-001: only the session JWT is forwarded; never service-role/provider API key.
 * FR-AP-024/025.
 */
import { agentAnalyticsFlag } from '@/src/lib/analytics/agentAnalyticsFlag';
import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { AgentRuntimeContext } from './AgentRuntimeContext';
import type { AgentRuntime } from './port';
import { useAuth } from '@/src/auth/useAuth';
import { useAfterFirstData } from '@/src/components/shell/afterFirstDataContext';
import { isFeatureEnabled } from '@/src/lib/features';
import { trackAgentPanelOpened } from '@/src/lib/analytics';
import { safeTrack } from '@/src/lib/analytics/safeTrack';

interface AgentRuntimeProviderProps {
  children: React.ReactNode;
}

export const AgentRuntimeProvider: React.FC<AgentRuntimeProviderProps> = ({ children }) => {
  const { session } = useAuth();
  const [open, setOpen] = useState(false);
  const [pendingPrefill, setPendingPrefill] = useState<string | null>(null);
  const [edgeVersion, setEdgeVersion] = useState<string | null>(null);

  // Keep a mutable ref to the current session so getJwt always reads the latest
  // token even after Supabase silently refreshes it (~55 min interval).
  // Standard React pattern for stable callbacks that need the latest state
  // without the callback itself being re-created (see useAssistantPanel runIdRef).
  const sessionRef = useRef(session);
  sessionRef.current = session; // updated every render — no dep-array issue

  // Construct the runtime once, only when the flag is on. #3617: it is not in the startup
  // files, so a flag-off deployment never downloads it. #3745: it waits for the opening screen's content, unless the
  // panel opens first. Consumers already treat a null runtime as "not ready".
  // This is the ONLY place in the SPA that imports PmoNativeRuntime (port isolation).
  const [runtime, setRuntime] = useState<AgentRuntime | null>(null);
  const wanted = useAfterFirstData() || open;
  useEffect(() => {
    if (!wanted || !isFeatureEnabled('agentAssistant')) return;
    let live = true;
    void import('./pmoNativeRuntime').then(({ PmoNativeRuntime }) => {
      if (!live) return;
      setRuntime((current) => current ?? new PmoNativeRuntime({
        // Read via the ref: always returns the current session token, never a
        // stale closure value from the first render (NFR-AP-SEC-001, FR-AP-025).
        getJwt: () => sessionRef.current?.access_token ?? '',
        fnUrl: `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/agent-chat`,
        // setEdgeVersion is a stable useState setter.
        onDeployVersion: setEdgeVersion,
        getAnalytics: agentAnalyticsFlag,
      }));
    }, () => undefined);
    return () => { live = false; };
  }, [wanted]);

  const openPanel = useCallback((prefill?: string) => {
    const nextPrefill = typeof prefill === 'string' ? prefill.trim() : '';
    setPendingPrefill(nextPrefill || null);
    setOpen(true);
    // GAP-1 (agent-posthog-events plan (2026-07-03, in git history) §0): no scope-binding UI
    // entry point exists in this codebase yet — every real call site opens unscoped.
    safeTrack(() => trackAgentPanelOpened(false));
  }, []);
  const [pendingRunId, setPendingRunId] = useState<string | null>(null);
  const openRun = useCallback((runId: string) => {
    setPendingRunId(runId);
    setPendingPrefill(null);
    setOpen(true);
    safeTrack(() => trackAgentPanelOpened(false));
  }, []);
  const clearPendingRun = useCallback(() => setPendingRunId(null), []);
  const clearPrefill = useCallback(() => setPendingPrefill(null), []);
  const closePanel = useCallback(() => {
    setOpen(false);
    setPendingPrefill(null);
    setPendingRunId(null);
  }, []);
  const togglePanel = useCallback(() => setOpen((o) => !o), []);

  const ctxValue = useMemo(
    () => ({ runtime, open, openPanel, closePanel, togglePanel, pendingPrefill, clearPrefill, openRun, pendingRunId, clearPendingRun, edgeVersion }),
    [runtime, open, openPanel, closePanel, togglePanel, pendingPrefill, clearPrefill, openRun, pendingRunId, clearPendingRun, edgeVersion],
  );

  return (
    <AgentRuntimeContext.Provider value={ctxValue}>
      {children}
    </AgentRuntimeContext.Provider>
  );
};
